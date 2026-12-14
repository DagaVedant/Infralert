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
import {
  advanceHazards,
  pointOnRoute,
  seedSimulation,
  type SimHazard,
  type SimVehicle,
} from './dev/demoSim';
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
  const [, setVehicles] = useState<SimVehicle[]>([]);
  const [hazards, setHazards] = useState<SimHazard[]>([]);
  const [mapFailed, setMapFailed] = useState(false);
  const stepRef = useRef(0);
  const vehiclesRef = useRef<SimVehicle[]>([]);
  const hazardsRef = useRef<SimHazard[]>([]);
  const runningRef = useRef(false);
  const speedRef = useRef(speedMul);
  const seedRef = useRef(seed);
  const lastTs = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const passAcc = useRef(0);

  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);

  const resetSim = (nextSeed = seed, nextVehicles = vehicleCount) => {
    const sim = seedSimulation(nextSeed, nextVehicles, demoRoute);
    vehiclesRef.current = sim.vehicles;
    hazardsRef.current = sim.hazards;
    setVehicles(sim.vehicles);
    setHazards(sim.hazards);
    stepRef.current = 0;
    passAcc.current = 0;
    setRunning(false);
    runningRef.current = false;
  };

  useEffect(() => {
    resetSim(seed, vehicleCount);
    // initial only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    runningRef.current = running;
  }, [running]);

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

      map.on('error', () => {
        if (!cancelled) setMapFailed(true);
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
      const p = pointOnRoute(demoRoute, v.progress);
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

    const mul = speedRef.current;
    vehiclesRef.current = vehiclesRef.current.map((v) => {
      const distKm = (v.speedKmh * mul * dt) / 3600;
      // route length approx 1.2 km for progress units
      const dProg = distKm / 1.2;
      return { ...v, progress: (v.progress + dProg) % 1 };
    });

    passAcc.current += dt * mul;
    if (passAcc.current >= 1.2) {
      passAcc.current = 0;
      stepRef.current += 1;
      hazardsRef.current = advanceHazards(
        hazardsRef.current,
        seedRef.current,
        stepRef.current,
      );
      setHazards(hazardsRef.current.slice());
    }

    setVehicles(vehiclesRef.current.slice());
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
      <ul className="demo-list__items">
        {hazards.map((h) => (
          <li key={h.id} className="demo-list__item">
            <div className="demo-list__meta">
              <strong>{h.title}</strong>
              <span>
                {severityLabel(h.severity)} severity, {statusText(h)}
              </span>
              <span>
                {h.trips} trip{h.trips === 1 ? '' : 's'}
              </span>
            </div>
            <ArcGauge
              value={h.score}
              label="Score"
              explanation={strings.crowdDemo.scoreExpl}
            />
          </li>
        ))}
      </ul>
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
