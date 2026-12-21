import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { AppBar } from '../components/AppBar';
import { ArcGauge } from '../components/ArcGauge';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Icon } from '../components/Icon';
import { Skeleton } from '../components/Skeleton';
import { demoDefaults, demoRoute, ORIGIN } from '../data/mock';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { severityLabel, strings } from '../strings';
import { CrowdSim, type SimLogEntry, type SimTally, type SimVehicleState } from '../lib/sim/crowdSim';
import { formatDuration } from '../lib/format';
import { GUIDED_STEPS, GUIDED_STEP_MS, nextGuidedStep, type GuidedStep } from '../lib/guidedDemo';
import { AlertPill } from '../components/AlertPill';
import { toSimHazards, type SimHazard } from './dev/demoSim';
import './DemoScreen.css';

function statusText(h: SimHazard): string {
  if (h.status === 'confirmed') return strings.crowdDemo.statusConfirmed;
  if (h.status === 'possibly_fixed') return strings.crowdDemo.statusFixed;
  return strings.crowdDemo.statusCandidate;
}

export function DemoScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<maplibregl.Map | null>(null);
  const vehicleMarkers = useRef<maplibregl.Marker[]>([]);
  const hazardMarkers = useRef<maplibregl.Marker[]>([]);
  const routeSourceReady = useRef(false);

  const [seed, setSeed] = useState(demoDefaults.seed);
  const [vehicleCount, setVehicleCount] = useState(demoDefaults.vehicles);
  const [speedMul, setSpeedMul] = useState(demoDefaults.speed_multiplier);
  const [running, setRunning] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [, setVehicles] = useState<SimVehicleState[]>([]);
  const [hazards, setHazards] = useState<SimHazard[]>([]);
  const [log, setLog] = useState<SimLogEntry[]>([]);
  const [tally, setTally] = useState<SimTally | null>(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [guided, setGuided] = useState<GuidedStep | null>(null);
  const simRef = useRef<CrowdSim | null>(null);
  const vehiclesRef = useRef<SimVehicleState[]>([]);
  const hazardsRef = useRef<SimHazard[]>([]);
  const runningRef = useRef(false);
  const speedRef = useRef(speedMul);
  const seedRef = useRef(seed);
  const lastTs = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);

  const resetSim = (nextSeed = seed, nextVehicles = vehicleCount) => {
    const sim = new CrowdSim({ seed: nextSeed, vehiclesPerRoute: nextVehicles, route: demoRoute });
    simRef.current = sim;
    publish(sim);
    setRunning(false);
    runningRef.current = false;
  };

  /** Copies the simulator's state into React for the map, list, log and tally. */
  function publish(sim: CrowdSim) {
    vehiclesRef.current = sim.vehicleStates;
    hazardsRef.current = toSimHazards(sim);
    setVehicles(vehiclesRef.current);
    setHazards(hazardsRef.current);
    setLog(sim.log.slice(0, 40));
    setTally({ ...sim.tally });
  }

  useEffect(() => {
    resetSim(seed, vehicleCount);
    // initial only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  // Guided demo: only the crowd step runs the simulator.
  useEffect(() => {
    setRunning(guided === 'crowd');
    if (!guided) return;
    const timer = window.setTimeout(() => setGuided(nextGuidedStep(guided)), GUIDED_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [guided]);

  useEffect(() => {
    speedRef.current = speedMul;
  }, [speedMul]);

  useEffect(() => {
    seedRef.current = seed;
  }, [seed]);

  useEffect(() => {
    if (loading || empty || error || !mapRef.current || mapInstance.current) return;

    const container = mapRef.current;
    const style = 'https://tiles.openfreemap.org/styles/liberty';
    const signColor =
      getComputedStyle(document.documentElement).getPropertyValue('--sign').trim() ||
      getComputedStyle(document.documentElement).getPropertyValue('--green').trim();

    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    try {
      const map = new maplibregl.Map({
        container,
        style,
        center: [ORIGIN.lon, ORIGIN.lat],
        zoom: 14,
        attributionControl: { compact: true },
      });
      mapInstance.current = map;

      const resizeMap = () => {
        if (cancelled || !mapInstance.current) return;
        map.resize();
      };

      resizeObserver = new ResizeObserver(() => {
        resizeMap();
      });
      resizeObserver.observe(container);
      requestAnimationFrame(resizeMap);

      // one tile or icon that fails leaves a working map, only a missing style does not
      let styleLoaded = false;
      map.on('style.load', () => {
        styleLoaded = true;
      });
      map.on('error', () => {
        if (!cancelled && !styleLoaded) setMapFailed(true);
      });

      map.on('load', () => {
        if (cancelled) return;
        map.resize();
        map.addSource('demo-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: demoRoute.map((p) => [p.lon, p.lat]),
            },
          },
        });
        map.addLayer({
          id: 'demo-route-line',
          type: 'line',
          source: 'demo-route',
          paint: {
            'line-color': signColor || 'green',
            'line-width': 4,
            'line-opacity': 0.85,
          },
        });
        routeSourceReady.current = true;
        syncMarkers();
        requestAnimationFrame(resizeMap);
      });
    } catch {
      setMapFailed(true);
    }

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      vehicleMarkers.current.forEach((m) => m.remove());
      hazardMarkers.current.forEach((m) => m.remove());
      vehicleMarkers.current = [];
      hazardMarkers.current = [];
      mapInstance.current?.remove();
      mapInstance.current = null;
      routeSourceReady.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, empty, error]);

  const syncMarkers = () => {
    const map = mapInstance.current;
    if (!map) return;

    vehicleMarkers.current.forEach((m) => m.remove());
    vehicleMarkers.current = vehiclesRef.current.map((v) => {
      const p = v.position;
      const el = document.createElement('div');
      el.className = 'demo-vehicle';
      el.setAttribute('aria-label', strings.crowdDemo.vehicleLabel(v.id));
      el.textContent = String(v.id);
      return new maplibregl.Marker({ element: el }).setLngLat([p.lon, p.lat]).addTo(map);
    });

    hazardMarkers.current.forEach((m) => m.remove());
    hazardMarkers.current = hazardsRef.current.map((h) => {
      const el = document.createElement('div');
      el.className = `demo-hazard demo-hazard--${h.status}`;
      el.title = `${h.title}, ${statusText(h)}`;
      return new maplibregl.Marker({ element: el }).setLngLat([h.lon, h.lat]).addTo(map);
    });
  };

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
        lastTs.current = null;
      } else if (runningRef.current) {
        lastTs.current = null;
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tick = (now: number) => {
    if (!runningRef.current || document.hidden) {
      rafRef.current = null;
      return;
    }
    if (lastTs.current == null) lastTs.current = now;
    const dt = Math.min(0.1, (now - lastTs.current) / 1000);
    lastTs.current = now;

    const sim = simRef.current;
    if (sim) {
      sim.advance(dt * speedRef.current);
      publish(sim);
    }
    syncMarkers();
    rafRef.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    if (!running) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTs.current = null;
      return;
    }
    lastTs.current = null;
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  if (loading) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.crowdDemo.title} />
        <div className="screen-scroll">
          <Skeleton rows={6} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.crowdDemo.title} />
        <div className="screen-scroll">
          <Banner variant="error">
            <strong>{strings.crowdDemo.errorTitle}</strong>
            <div>{strings.crowdDemo.errorBody}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={strings.crowdDemo.errorTitle}
            body={strings.crowdDemo.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.crowdDemo.title} />
        <div className="screen-scroll">
          <EmptyState
            icon="groups"
            title={strings.crowdDemo.emptyTitle}
            body={strings.crowdDemo.emptyBody}
            actionLabel={strings.crowdDemo.run}
            onAction={() => {
              resetSim(seed, Math.max(1, vehicleCount));
              setRunning(true);
            }}
          />
        </div>
      </div>
    );
  }

  const hazardList = (
    <div className="demo-list">
      <div className="demo-list__head">
        <h2>{strings.crowdDemo.hazardsTitle}</h2>
        <button
          type="button"
          className="icon-btn demo-list__close"
          aria-label={strings.crowdDemo.closeList}
          onClick={() => setListOpen(false)}
        >
          <Icon name="close" />
        </button>
      </div>
      {tally ? (
        <dl className="demo-tally" aria-label={strings.crowdDemo.tallyTitle}>
          {([
            [strings.crowdDemo.tallyJolts, strings.crowdDemo.tallyJoltsValue(tally.rocks, tally.bumps)],
            [strings.crowdDemo.tallyNew, tally.newSpots],
            [strings.crowdDemo.tallyConfirmed, tally.confirmed],
            [strings.crowdDemo.tallyMerged, tally.merged],
            [strings.crowdDemo.tallyFixed, tally.possiblyFixed],
          ] as const).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {hazards.length === 0 ? <p className="demo-log__empty">{strings.crowdDemo.noHazardsYet}</p> : null}
      <ul className="demo-list__items">
        {hazards.map((h) => (
          <li key={h.id} className="demo-list__item">
            <div className="demo-list__meta">
              <strong>{h.title}</strong>
              <span>
                {strings.hazard.severityOnly(severityLabel(h.severity))}, {statusText(h)}
              </span>
              <span>
                {strings.crowdDemo.tripCount(h.trips)}
              </span>
            </div>
            <ArcGauge
              value={h.score}
              label={strings.crowdDemo.scoreLabel}
              explanation={strings.crowdDemo.scoreExpl}
            />
          </li>
        ))}
      </ul>
      <h2 className="demo-log__title">{strings.crowdDemo.logTitle}</h2>
      <ol className="demo-log" aria-live="polite">
        {log.map((entry, i) => (
          <li key={`${entry.t}-${i}`}>
            <span className="demo-log__time">{formatDuration(entry.t)}</span> {entry.text}
          </li>
        ))}
      </ol>
    </div>
  );

  return (
    <div className="screen demo-screen">
      <AppBar
        showBack
        title={strings.crowdDemo.title}
        trailing={
          <button
            type="button"
            className="icon-btn"
            aria-label={strings.crowdDemo.hazardsTitle}
            onClick={() => setListOpen(true)}
          >
            <Icon name="list" />
          </button>
        }
      />

      <p className="demo-sim-label" role="status">
        {strings.crowdDemo.simulated}
      </p>
      <p className="demo-sim-disclaimer">{strings.crowdDemo.simulatedDisclaimer}</p>

      <div className="demo-banner-wrap">
        <Button
          variant={guided ? 'secondary' : 'primary'}
          size="sm"
          onClick={() => {
            if (guided) {
              setGuided(null);
            } else {
              resetSim(seed, vehicleCount);
              setGuided(nextGuidedStep(null));
            }
          }}
        >
          {guided ? strings.guidedDemo.stop : strings.guidedDemo.start}
        </Button>
        {guided ? (
          <section className="demo-guided" aria-live="polite">
            <p className="demo-sim-label">{strings.guidedDemo.simulatedTag}</p>
            <h2>{strings.guidedDemo.steps[guided].title}</h2>
            <p className="demo-guided__progress">
              {strings.guidedDemo.progress(GUIDED_STEPS.indexOf(guided) + 1, GUIDED_STEPS.length)}
            </p>
            <p>{strings.guidedDemo.steps[guided].body}</p>
            {guided === 'alert' ? <AlertPill {...strings.guidedDemo.alert} autoExpandSignal={1} /> : null}
            {guided === 'route' || guided === 'incident' ? (
              <dl className="demo-guided__facts">
                {strings.guidedDemo.facts[guided].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <Button variant="primary" size="sm" onClick={() => setGuided(nextGuidedStep(guided))}>
              {nextGuidedStep(guided) ? strings.guidedDemo.next : strings.guidedDemo.done}
            </Button>
          </section>
        ) : null}
      </div>

      {(offline || mapFailed) && (
        <div className="demo-banner-wrap">
          <Banner variant={offline ? 'offline' : 'error'}>
            {offline ? (
              <>
                <strong>{strings.crowdDemo.offlineTitle}</strong>
                <div>{strings.crowdDemo.offlineBody}</div>
              </>
            ) : (
              strings.map.mapFailed
            )}
          </Banner>
        </div>
      )}

      <div className="demo-body">
        <div className="demo-map-pane">
          <div
            ref={mapRef}
            className="demo-map"
            role="application"
            aria-label={strings.crowdDemo.mapLabel}
          />

          <div className="demo-controls">
            <label className="demo-field">
              <span>{strings.crowdDemo.seed}</span>
              <input
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value) || 0)}
              />
            </label>
            <label className="demo-field">
              <span>{strings.crowdDemo.vehicles}</span>
              <input
                type="number"
                min={1}
                max={12}
                value={vehicleCount}
                onChange={(e) =>
                  setVehicleCount(Math.max(1, Math.min(12, Number(e.target.value) || 1)))
                }
              />
            </label>
            <label className="demo-field demo-field--speed">
              <span className="demo-field__row">
                <span>{strings.crowdDemo.speed}</span>
                <span className="demo-field__val">{speedMul}x</span>
              </span>
              <input
                type="range"
                min={1}
                max={30}
                value={speedMul}
                onChange={(e) => setSpeedMul(Number(e.target.value))}
              />
            </label>
            <div className="demo-controls__actions">
              <Button
                variant="primary"
                size="sm"
                onClick={() => setRunning(true)}
                disabled={running}
              >
                {strings.crowdDemo.run}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setRunning(false)}
                disabled={!running}
              >
                {strings.crowdDemo.pause}
              </Button>
              <Button
                variant="plain"
                size="sm"
                onClick={() => resetSim(seed, vehicleCount)}
              >
                {strings.crowdDemo.reset}
              </Button>
              <Button
                variant="plain"
                size="sm"
                onClick={() => {
                  if (!simRef.current) return;
                  simRef.current.repairNow();
                  publish(simRef.current);
                }}
              >
                {strings.crowdDemo.repairNow}
              </Button>
            </div>
          </div>
        </div>

        <aside className={`demo-aside${listOpen ? ' open' : ''}`}>{hazardList}</aside>
      </div>

      {listOpen ? (
        <button
          type="button"
          className="demo-sheet-backdrop"
          aria-label={strings.crowdDemo.closeList}
          onClick={() => setListOpen(false)}
        />
      ) : null}
    </div>
  );
}
