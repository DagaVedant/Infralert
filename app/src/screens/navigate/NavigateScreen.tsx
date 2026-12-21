import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../../components/AppBar';
import { Banner } from '../../components/Banner';
import { Button } from '../../components/Button';
import { Group } from '../../components/Group';
import { HazardGlyph } from '../../components/HazardGlyph';
import { Icon } from '../../components/Icon';
import { PageTitle } from '../../components/PageTitle';
import { Row } from '../../components/Row';
import { hazards as demoHazards } from '../../data/mock';
import { sampleDestination, sampleOrigin, sampleRoutes } from '../../data/sampleRoutes';
import type { Hazard } from '../../data/types';
import { backendConfigured, fetchHazards } from '../../lib/backend';
import { isLive, useDemoState } from '../../lib/demoState';
import { bearingDeg, haversineM, type LatLon } from '../../lib/geo';
import {
  hasArrived,
  nextManeuver,
  OffRouteDetector,
  routeProgress,
  TurnPrompter,
  type NextManeuver,
  type RouteProgress,
} from '../../lib/navigation/guidance';
import { HazardAlerter } from '../../lib/navigation/hazardAlerts';
import {
  formatArrival,
  formatRouteDistance,
  formatRouteTime,
  maneuverIcon,
  spokenDistance,
} from '../../lib/navigation/format';
import { clearRoute, loadRoute, saveRoute } from '../../lib/navigation/routeCache';
import { rankRoutes, type RankedRoutes, type RouteReason } from '../../lib/navigation/routeChoice';
import { hazardsOnRoute, summarizeRoute, type RouteHazard } from '../../lib/navigation/routeHazards';
import {
  addSavedRoute,
  loadSavedRoutes,
  markSavedRouteSeen,
  newHazardIds,
  removeSavedRoute,
  samePlace,
  type SavedRoute,
} from '../../lib/navigation/savedRoutes';
import { SpeechQueue } from '../../lib/navigation/speech';
import { useRainWarning } from '../../lib/weather';
import { keepScreenOn } from '../../lib/wakeLock';
import { fetchRoutes, type Route } from '../../lib/navigation/valhalla';
import { formatDistance } from '../../lib/format';
import { searchPlaces, type PhotonPlace } from '../../lib/photon';
import { getVehicleType } from '../../lib/vehicleProfile';
import { getSettings } from '../../lib/settings';
import { severityLabel, strings } from '../../strings';
import { RouteMap } from './RouteMap';
import './NavigateScreen.css';

const t = strings.navigate;
const SEARCH_DEBOUNCE_MS = 400;
const HOLD_MS = 1000;
const REROUTE_COOLDOWN_MS = 15_000;
const SIM_SPEED_KMH = 40;
const MIN_HEADING_SPEED_KMH = 5;
/** Valhalla destination maneuvers */
const ARRIVAL_TYPES = new Set([4, 5, 6]);

type Phase = 'search' | 'choosing' | 'guiding' | 'arrived';

function reasonText(reason: RouteReason): string {
  if (reason.kind === 'fewer_hazards') return t.reasonFewer(reason.fewerHazards, reason.extraMinutes);
  if (reason.kind === 'fastest_and_fewest') return t.reasonFastestAndFewest;
  return t.reasonFastest;
}

function turnSpeech(next: NextManeuver, stage: number): string {
  const verbal = next.maneuver.verbal || next.maneuver.instruction;
  return stage <= 40 ? verbal : t.inDistance(spokenDistance(next.distanceM), verbal);
}

/** The point on the route at a distance from its start, and the travel direction there. */
function pointAlong(route: Route, alongM: number): { position: LatLon; heading: number } {
  const { points, cumulativeM } = route;
  for (let i = 1; i < points.length; i += 1) {
    if (cumulativeM[i]! >= alongM) {
      const a = points[i - 1]!;
      const b = points[i]!;
      const span = cumulativeM[i]! - cumulativeM[i - 1]!;
      const f = span > 0 ? (alongM - cumulativeM[i - 1]!) / span : 0;
      return {
        position: { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f },
        heading: bearingDeg(a, b),
      };
    }
  }
  const last = points[points.length - 1]!;
  return { position: last, heading: bearingDeg(points[points.length - 2] ?? last, last) };
}

function useOnline(): boolean {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  return online;
}

export function NavigateScreen() {
  const navigate = useNavigate();
  const demo = useDemoState();
  const live = isLive(demo) && backendConfigured;
  const online = useOnline();
  const vehicle = useMemo(getVehicleType, []);
  const canSimulate = import.meta.env.DEV || !live;

  const [phase, setPhase] = useState<Phase>('search');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PhotonPlace[]>([]);
  const [searchState, setSearchState] = useState<'idle' | 'loading' | 'error' | 'done'>('idle');
  const [origin, setOrigin] = useState<LatLon | null>(null);
  const [locationError, setLocationError] = useState(false);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [destination, setDestination] = useState<PhotonPlace | null>(null);
  const [ranked, setRanked] = useState<RankedRoutes | null>(null);
  const [routesLoading, setRoutesLoading] = useState(false);
  const [routesError, setRoutesError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeRoute, setActiveRoute] = useState<Route | null>(null);
  const [position, setPosition] = useState<LatLon | null>(null);
  const [progress, setProgress] = useState<RouteProgress | null>(null);
  const [next, setNext] = useState<NextManeuver | null>(null);
  const [rerouting, setRerouting] = useState(false);
  const [rerouteError, setRerouteError] = useState(false);
  const [simulated, setSimulated] = useState(false);
  const [holdPct, setHoldPct] = useState(0);
  const [announce, setAnnounce] = useState('');
  const raining = useRainWarning(() => position, phase === 'guiding');
  const [cached] = useState(loadRoute);
  const [saved, setSaved] = useState<SavedRoute[]>(loadSavedRoutes);
  const [savedEntry, setSavedEntry] = useState<SavedRoute | null>(null);
  const [newSaved, setNewSaved] = useState(0);
  const [saveError, setSaveError] = useState(false);

  const speech = useRef<SpeechQueue | null>(null);
  const alerter = useRef(new HazardAlerter());
  const prompter = useRef(new TurnPrompter());
  const offRoute = useRef(new OffRouteDetector());
  const routeRef = useRef<Route | null>(null);
  const destinationRef = useRef<PhotonPlace | null>(null);
  const routeRequest = useRef(0);
  const routeHazardsRef = useRef<RouteHazard[]>([]);
  const lastAlong = useRef(0);
  const lastFix = useRef<LatLon | null>(null);
  const heading = useRef<number | null>(null);
  const lastReroute = useRef(0);
  const reroutingRef = useRef(false);
  const watchId = useRef<number | null>(null);
  const simTimer = useRef<number | null>(null);
  const simAlong = useRef(0);
  const wakeLock = useRef<(() => void) | null>(null);
  const tracking = useRef(false);
  const holdRaf = useRef<number | null>(null);
  const holdStart = useRef<number | null>(null);

  const say = useCallback((text: string, kind: 'turn' | 'hazard' | 'info') => {
    setAnnounce(text);
    if (!getSettings().spokenAlerts) return;
    speech.current ??= new SpeechQueue();
    speech.current.say(text, kind);
  }, []);

  // hazards for route choice and alerts: live data, or the demo set in a preview
  useEffect(() => {
    if (!live) {
      setHazards(demoHazards);
      return;
    }
    let active = true;
    fetchHazards()
      .then((items) => {
        if (active) setHazards(items);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [live]);

  // starting point for search bias and routing
  useEffect(() => {
    // the no-server demo still needs a start point when the browser gives none
    const noLocation = () => {
      if (backendConfigured) setLocationError(true);
      else setOrigin(sampleOrigin);
    };
    if (!navigator.geolocation) {
      noLocation();
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setOrigin({ lat: coords.latitude, lon: coords.longitude });
        setLocationError(false);
      },
      noLocation,
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 10_000 },
    );
  }, []);

  // place search, debounced
  useEffect(() => {
    if (phase !== 'search') return;
    const text = query.trim();
    if (text.length < 3) {
      setResults([]);
      setSearchState('idle');
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchState('loading');
      searchPlaces(text, origin, controller.signal)
        .then((places) => {
          if (controller.signal.aborted) return;
          setResults(places);
          setSearchState('done');
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          if (backendConfigured) {
            setSearchState('error');
            return;
          }
          setResults([sampleDestination]);
          setSearchState('done');
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query, origin, phase]);

  const loadRoutes = useCallback(
    (place: PhotonPlace) => {
      // a slower answer for an earlier destination must not replace this one
      const request = ++routeRequest.current;
      setRoutesLoading(false);
      setDestination(place);
      destinationRef.current = place;
      setPhase('choosing');
      setRanked(null);
      setRoutesError(false);
      setSaveError(false);
      // a saved commute: count what is new on it, then mark it as looked at
      const entry = saved.find((item) => samePlace(item.destination, place)) ?? null;
      setSavedEntry(entry);
      if (entry) {
        setNewSaved(newHazardIds(entry.route, hazards, entry.seenHazardIds).length);
        if (hazards.length > 0) markSavedRouteSeen(entry.id, hazards);
        setSaved(loadSavedRoutes());
      }
      if (!origin) {
        setLocationError(true);
        return;
      }
      setRoutesLoading(true);
      fetchRoutes(origin, place, vehicle)
        .catch((error: unknown) => {
          if (backendConfigured || !samePlace(place, sampleDestination)) throw error;
          return sampleRoutes;
        })
        .then((routes) => {
          if (request !== routeRequest.current) return;
          const result = rankRoutes(routes.map((route) => summarizeRoute(route, hazards, vehicle)));
          setRanked(result);
          setSelectedId(result.routes[0]?.route.id ?? null);
        })
        .catch(() => {
          if (request === routeRequest.current) setRoutesError(true);
        })
        .finally(() => {
          if (request === routeRequest.current) setRoutesLoading(false);
        });
    },
    [origin, hazards, vehicle, saved],
  );

  const toggleSaved = useCallback(
    (destinationPlace: PhotonPlace, route: Route) => {
      try {
        if (savedEntry) removeSavedRoute(savedEntry.id);
        setSavedEntry(savedEntry ? null : addSavedRoute(destinationPlace, route, hazards));
        setSaved(loadSavedRoutes());
      } catch {
        // storage full or blocked: nothing saved or removed, the list is unchanged
        setSaveError(true);
      }
    },
    [savedEntry, hazards],
  );

  const stopTracking = useCallback(() => {
    if (watchId.current !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    if (simTimer.current !== null) window.clearInterval(simTimer.current);
    simTimer.current = null;
    wakeLock.current?.();
    wakeLock.current = null;
    tracking.current = false;
    routeRef.current = null;
  }, []);

  useEffect(
    () => () => {
      stopTracking();
      speech.current?.clear();
    },
    [stopTracking],
  );

  const applyRoute = useCallback(
    (route: Route) => {
      routeRef.current = route;
      routeHazardsRef.current = hazardsOnRoute(route, hazards);
      lastAlong.current = 0;
      prompter.current.reset();
      offRoute.current.reset();
      setActiveRoute(route);
      if (destinationRef.current) saveRoute(destinationRef.current, route);
    },
    [hazards],
  );

  const reroute = useCallback(
    (from: LatLon) => {
      const target = destinationRef.current;
      if (!target || reroutingRef.current) return;
      if (Date.now() - lastReroute.current < REROUTE_COOLDOWN_MS) return;
      lastReroute.current = Date.now();
      reroutingRef.current = true;
      setRerouting(true);
      setRerouteError(false);
      say(t.recalculating, 'turn');
      const left = routeRef.current;
      fetchRoutes(from, target, vehicle, { alternates: 0, heading: heading.current })
        .then(([route]) => {
          // guidance may have ended, or started on another route, while this was loading
          if (route && routeRef.current === left) applyRoute(route);
        })
        .catch(() => setRerouteError(true))
        .finally(() => {
          reroutingRef.current = false;
          setRerouting(false);
          offRoute.current.reset();
        });
    },
    [say, applyRoute, vehicle],
  );

  const onFix = useCallback(
    (here: LatLon, speedKmh: number | null, rawHeading: number | null, accuracyM: number | null) => {
      const route = routeRef.current;
      if (!route) return;
      setPosition(here);

      // GPS course is noise when slow (spec 7.2); otherwise use it, or the bearing between fixes
      if (speedKmh !== null && speedKmh >= MIN_HEADING_SPEED_KMH && rawHeading !== null && Number.isFinite(rawHeading)) {
        heading.current = rawHeading;
        lastFix.current = here;
      } else if (!lastFix.current) {
        lastFix.current = here;
      } else if (haversineM(lastFix.current, here) >= 10) {
        heading.current = bearingDeg(lastFix.current, here);
        lastFix.current = here;
      } else if (speedKmh !== null && speedKmh < MIN_HEADING_SPEED_KMH) {
        heading.current = null;
      }

      const current = routeProgress(route, here, lastAlong.current);
      lastAlong.current = current.alongM;
      setProgress(current);

      if (hasArrived(current, accuracyM)) {
        say(t.arrivedSpoken, 'turn');
        stopTracking();
        clearRoute();
        setPhase('arrived');
        return;
      }

      if (offRoute.current.update(current.offRouteM, accuracyM)) {
        reroute(here);
        return;
      }

      const upcoming = nextManeuver(route, current.alongM);
      setNext(upcoming);
      const prompt = prompter.current.check(upcoming);
      // arrival is spoken once, when the driver actually gets there
      if (prompt && upcoming && !ARRIVAL_TYPES.has(upcoming.maneuver.type)) {
        say(turnSpeech(upcoming, prompt.stage), 'turn');
      }

      const alerts = alerter.current.check(
        here,
        heading.current,
        speedKmh,
        routeHazardsRef.current.map((h) => h.hazard),
        vehicle,
      );
      for (const alert of alerts) {
        const { category, lane } = alert.hazard;
        say(strings.drive.aheadSpoken(strings.category[category], spokenDistance(alert.distanceM), lane), 'hazard');
      }
    },
    [reroute, say, stopTracking, vehicle],
  );

  const startGuidance = useCallback(
    async (route: Route, simulate: boolean) => {
      applyRoute(route);
      alerter.current.reset();
      lastFix.current = null;
      heading.current = null;
      setSimulated(simulate);
      setPhase('guiding');
      tracking.current = true;
      setRerouteError(false);
      say(route.maneuvers[0]?.verbal ?? t.start, 'turn');

      if (simulate) {
        simAlong.current = 0;
        simTimer.current = window.setInterval(() => {
          const active = routeRef.current;
          if (!active) return;
          simAlong.current += SIM_SPEED_KMH / 3.6;
          const along = Math.min(simAlong.current, active.cumulativeM[active.cumulativeM.length - 1]!);
          const { position: p, heading: h } = pointAlong(active, along);
          onFix(p, SIM_SPEED_KMH, h, 5);
        }, 1000);
      } else if (navigator.geolocation) {
        watchId.current = navigator.geolocation.watchPosition(
          ({ coords }) =>
            onFix(
              { lat: coords.latitude, lon: coords.longitude },
              coords.speed === null ? null : coords.speed * 3.6,
              coords.heading,
              coords.accuracy,
            ),
          () => setLocationError(true),
          { enableHighAccuracy: true, maximumAge: 1_000 },
        );
      }

      try {
        const letScreenSleep = await keepScreenOn();
        // guidance can end while the phone is still answering
        if (tracking.current) wakeLock.current = letScreenSleep;
        else letScreenSleep();
      } catch {
        // guidance works without it
      }
    },
    [onFix, say, applyRoute],
  );

  const endGuidance = useCallback(() => {
    stopTracking();
    speech.current?.clear();
    clearRoute();
    setActiveRoute(null);
    setProgress(null);
    setNext(null);
    setPhase('search');
  }, [stopTracking]);

  const clearHold = useCallback(() => {
    if (holdRaf.current !== null) cancelAnimationFrame(holdRaf.current);
    holdRaf.current = null;
    holdStart.current = null;
    setHoldPct(0);
  }, []);

  const startHold = useCallback(() => {
    clearHold();
    holdStart.current = performance.now();
    const tick = (now: number) => {
      if (holdStart.current === null) return;
      const pct = Math.min(100, ((now - holdStart.current) / HOLD_MS) * 100);
      setHoldPct(pct);
      if (pct >= 100) {
        clearHold();
        endGuidance();
        return;
      }
      holdRaf.current = requestAnimationFrame(tick);
    };
    holdRaf.current = requestAnimationFrame(tick);
  }, [clearHold, endGuidance]);

  const selected = ranked?.routes.find((s) => s.route.id === selectedId) ?? null;
  const routeHazardsAhead = activeRoute && progress
    ? routeHazardsRef.current.filter((h) => h.alongM > progress.alongM).length
    : 0;

  if (phase === 'guiding' && activeRoute) {
    const following = next ? routeHazardsRef.current : [];
    return (
      <div className="screen nav-screen nav-screen--guiding">
        <PageTitle className="sr-only">{t.title}</PageTitle>
        <div className="nav-turn" role="status">
          <Icon name={maneuverIcon(next?.maneuver.type ?? 0)} size={40} />
          <div className="nav-turn__text">
            <span className="nav-turn__distance">{next ? formatRouteDistance(next.distanceM) : ''}</span>
            <span className="nav-turn__instruction">
              {rerouting ? t.recalculating : next?.maneuver.instruction ?? activeRoute.maneuvers[0]?.instruction}
            </span>
          </div>
        </div>
        <div className="sr-only" aria-live="polite">{announce}</div>

        {!online ? <Banner variant="offline">{t.offlineGuidance}</Banner> : null}
        {rerouteError ? <Banner variant="error">{t.rerouteFailed}</Banner> : null}
        {raining ? (
          <Banner variant="info">
            <strong>{strings.weather.rainTitle}</strong>
            <div>{strings.weather.rainBody}</div>
          </Banner>
        ) : null}
        {simulated ? <p className="nav-note">{t.simulatedNote}</p> : null}

        <RouteMap
          routes={[activeRoute]}
          selectedId={activeRoute.id}
          hazards={following}
          position={position}
          follow
          label={t.title}
        />

        <div className="nav-stats">
          <div>
            <span className="nav-stats__num">{formatRouteDistance(progress?.remainingM ?? activeRoute.distanceM)}</span>
            <span className="nav-stats__label">{t.remaining}</span>
          </div>
          <div>
            <span className="nav-stats__num">{formatArrival(progress?.remainingS ?? activeRoute.durationS)}</span>
            <span className="nav-stats__label">{t.arrival}</span>
          </div>
          <div>
            <span className="nav-stats__num">{progress ? routeHazardsAhead : routeHazardsRef.current.length}</span>
            <span className="nav-stats__label">{t.hazardsAhead}</span>
          </div>
        </div>

        <button
          type="button"
          className="hold-stop"
          aria-label={t.holdToEnd}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            startHold();
          }}
          onPointerUp={clearHold}
          onPointerCancel={clearHold}
          onKeyDown={(e) => {
            if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) startHold();
          }}
          onKeyUp={clearHold}
          onContextMenu={(e) => e.preventDefault()}
        >
          <span className="hold-stop__fill" style={{ width: `${holdPct}%` }} aria-hidden="true" />
          <span className="hold-stop__label">{t.holdToEnd}</span>
        </button>
      </div>
    );
  }

  if (phase === 'arrived') {
    return (
      <div className="screen nav-screen">
        <AppBar title={t.title} showBack onBack={() => navigate('/map')} />
        <div className="screen-scroll">
          <div className="nav-arrived" role="status">
            <Icon name="flag" size={40} />
            <h2>{t.arrivedTitle}</h2>
            {destination ? <p>{destination.name}</p> : null}
          </div>
          <Button variant="primary" onClick={() => navigate('/map')}>{t.done}</Button>
        </div>
      </div>
    );
  }

  if (phase === 'choosing') {
    return (
      <div className="screen nav-screen">
        <AppBar title={t.chooseTitle} showBack onBack={() => setPhase('search')} />
        <div className="screen-scroll">
          {destination ? <p className="nav-destination">{t.destinationLabel(destination.name)}</p> : null}
          {locationError ? <Banner variant="error">{t.needLocation}</Banner> : null}
          {routesError ? <Banner variant="error">{t.routesFailed}</Banner> : null}
          {routesLoading ? <p className="nav-note" role="status">{t.findingRoutes}</p> : null}

          {ranked && ranked.routes.length > 0 ? (
            <>
              <RouteMap
                routes={ranked.routes.map((s) => s.route)}
                selectedId={selectedId}
                hazards={selected?.hazards ?? []}
                position={origin}
                follow={false}
                label={t.chooseTitle}
              />
              <div className="nav-routes" role="radiogroup" aria-label={t.chooseTitle}>
                {ranked.routes.map((summary, i) => (
                  <label key={summary.route.id} className="nav-route">
                    <input
                      type="radio"
                      name="route"
                      checked={selectedId === summary.route.id}
                      onChange={() => setSelectedId(summary.route.id)}
                    />
                    <span className="nav-route__body">
                      <span className="nav-route__title">
                        {t.routeLabel(i + 1)}
                        {i === 0 ? <span className="nav-badge">{t.recommended}</span> : null}
                      </span>
                      <span className="nav-route__summary">
                        {t.routeSummary(formatRouteTime(summary.route.durationS), formatRouteDistance(summary.route.distanceM))}
                      </span>
                      <span className="nav-route__hazards">{t.hazardCount(summary.hazards.length)}</span>
                      {i === 0 ? <span className="nav-route__reason">{reasonText(ranked.reason)}</span> : null}
                    </span>
                  </label>
                ))}
              </div>
              <p className="nav-note">{t.hazardsWeighted(strings.vehicle.types[vehicle])}</p>
              {savedEntry ? <p className="nav-note" role="status">{t.newSinceLast(newSaved)}</p> : null}
              {saveError ? <Banner variant="error">{t.saveFailed}</Banner> : null}

              {selected && selected.hazards.length > 0 ? (
                <Group heading={t.hazardsOnRoute}>
                  {selected.hazards.map(({ hazard, alongM }) => (
                    <Row
                      key={hazard.id}
                      leading={<HazardGlyph category={hazard.category} status={hazard.status} severity={hazard.severity} />}
                      title={`${strings.category[hazard.category]}, ${severityLabel(hazard.severity)}`}
                      subtitle={alongM < 10 ? formatDistance(alongM) : formatRouteDistance(alongM)}
                    />
                  ))}
                </Group>
              ) : null}

              <p className="nav-note">{getSettings().spokenAlerts ? t.screenOn : t.screenOnSilent} {t.noTraffic}</p>
              <div className="nav-actions">
                <Button
                  variant="primary"
                  disabled={!selected}
                  onClick={() => selected && void startGuidance(selected.route, false)}
                >
                  {t.start}
                </Button>
                {canSimulate ? (
                  <Button
                    variant="secondary"
                    disabled={!selected}
                    onClick={() => selected && void startGuidance(selected.route, true)}
                  >
                    {t.simulate}
                  </Button>
                ) : null}
                {destination ? (
                  <Button
                    variant="secondary"
                    disabled={!selected}
                    onClick={() => selected && destination && toggleSaved(destination, selected.route)}
                  >
                    {savedEntry ? t.removeSavedRoute : t.saveRoute}
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="screen nav-screen">
      <AppBar title={t.title} showBack onBack={() => navigate('/map')} />
      <div className="screen-scroll">
        <label className="nav-search">
          <span className="nav-search__label">{t.searchLabel}</span>
          <span className="nav-search__field">
            <Icon name="search" size={22} />
            <input
              type="search"
              value={query}
              placeholder={t.searchPlaceholder}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
            />
          </span>
        </label>

        {locationError ? <Banner variant="info">{t.needLocation}</Banner> : null}
        {searchState === 'error' ? <Banner variant="error">{t.searchFailed}</Banner> : null}
        {searchState === 'loading' ? <p className="nav-note" role="status">{t.searching}</p> : null}
        {searchState === 'done' && results.length === 0 ? <p className="nav-note">{t.noResults}</p> : null}

        {cached && query.trim().length === 0 ? (
          <Group>
            <Row
              leading={<Icon name="navigation" />}
              title={t.resume(cached.destination.name)}
              chevron
              onClick={() => {
                setDestination(cached.destination);
                destinationRef.current = cached.destination;
                void startGuidance(cached.route, false);
              }}
            />
          </Group>
        ) : null}

        {saved.length > 0 && query.trim().length === 0 ? (
          <Group heading={t.savedHeading}>
            {saved.map((entry) => (
              <Row
                key={entry.id}
                leading={<Icon name="navigation" />}
                title={entry.destination.name}
                subtitle={t.newHazardsRow(newHazardIds(entry.route, hazards, entry.seenHazardIds).length)}
                chevron
                onClick={() => loadRoutes(entry.destination)}
              />
            ))}
          </Group>
        ) : null}

        {results.length > 0 ? (
          <Group>
            {results.map((place) => (
              <Row
                key={`${place.lat},${place.lon},${place.name}`}
                leading={<Icon name="place" />}
                title={place.name}
                subtitle={place.detail || undefined}
                chevron
                onClick={() => loadRoutes(place)}
              />
            ))}
          </Group>
        ) : null}

        <p className="nav-note">{t.privacyNote}</p>
      </div>
    </div>
  );
}
