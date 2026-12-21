import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../../components/AppBar';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { hazards as demoHazards } from '../../data/mock';
import type { Hazard, Severity } from '../../data/types';
import { backendConfigured, fetchHazards } from '../../lib/backend';
import { isLive, useDemoState } from '../../lib/demoState';
import type { LatLon } from '../../lib/geo';
import { neighborhoodSummary, rankHazards, roadKey } from '../../lib/priority';
import { formatRadius, localDay } from '../../lib/format';
import { useRoadNames } from '../../lib/roadNames';
import { LocationPicker } from '../report/LocationPicker';
import { severityLabel, strings } from '../../strings';
import { SampleNote } from '../../components/SampleNote';
import './NeighborhoodReportScreen.css';

const n = strings.neighborhood;
const RADII = [1, 5] as const;
const SEVERITIES: Severity[] = ['high', 'medium', 'low'];
const WORST_COUNT = 8;

export function NeighborhoodReportScreen() {
  const navigate = useNavigate();
  const demo = useDemoState();
  const live = isLive(demo) && backendConfigured;
  const [remote, setRemote] = useState<Hazard[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [center, setCenter] = useState<LatLon | null>(null);
  const [radiusKm, setRadiusKm] = useState<number>(RADII[0]);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const snapshotRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!live) return;
    let active = true;
    fetchHazards()
      .then((items) => {
        if (active) setRemote(items);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [live]);

  const all = useMemo(() => rankHazards(live ? remote ?? [] : demoHazards), [live, remote]);
  const focus: LatLon | null = center ?? (all[0] ? { lat: all[0].hazard.lat, lon: all[0].hazard.lon } : null);
  const summary = useMemo(
    () => (focus ? neighborhoodSummary(all, focus, radiusKm, WORST_COUNT) : null),
    [all, center, radiusKm],
  );
  const roads = useRoadNames(summary ? summary.worst.map(({ hazard }) => roadKey(hazard)) : []);

  // WebGL canvases print blank, so the map is copied to an image first.
  // LocationPicker keeps its drawing buffer for this (preserveDrawing).
  const printReport = () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.report-area-map canvas');
    if (!canvas) {
      window.print();
      return;
    }
    flushSync(() => setSnapshot(canvas.toDataURL('image/png')));
    const ready = snapshotRef.current ? snapshotRef.current.decode().catch(() => undefined) : Promise.resolve();
    void ready.then(() => window.print());
  };

  return (
    <div className="screen">
      <AppBar title={n.title} showBack onBack={() => navigate(-1)} />
      <div className="screen-scroll">
        <SampleNote />
        {failed ? (
          <EmptyState
            icon="error"
            title={strings.priority.errorTitle}
            body={strings.priority.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        ) : !summary || !focus ? (
          <EmptyState icon="checklist" title={n.noHazards} body={n.noHazardsBody} />
        ) : (
          <>
            <p className="priority-note">{n.intro}</p>
            <div className="report-area-map">
              <LocationPicker
                lat={focus.lat}
                lon={focus.lon}
                onMove={(lat, lon) => setCenter({ lat, lon })}
                preserveDrawing
              />
            </div>
            <div className="chip-row" role="toolbar" aria-label={n.radius}>
              {RADII.map((km) => (
                <button
                  key={km}
                  type="button"
                  className="chip"
                  aria-pressed={radiusKm === km}
                  onClick={() => setRadiusKm(km)}
                >
                  {formatRadius(km)}
                </button>
              ))}
            </div>
            <div className="report-actions">
              <Button variant="primary" onClick={printReport}>
                {n.print}
              </Button>
              <p className="priority-note">{n.printHint}</p>
            </div>

            <article className="report-sheet">
              <h2 className="report-sheet__title">{n.sheetTitle}</h2>
              <p className="report-sheet__meta">
                {n.area(focus.lat.toFixed(4), focus.lon.toFixed(4), formatRadius(radiusKm))}
              </p>
              <p className="report-sheet__meta">{n.generated(localDay())}</p>
              {live ? null : (
                <p className="report-sheet__simulated">
                  <strong>{n.simulated}.</strong> {n.simulatedNotice}
                </p>
              )}
              {snapshot ? (
                <img ref={snapshotRef} className="report-snapshot" src={snapshot} alt={n.mapTitle} />
              ) : null}

              <h2 className="report-sheet__heading">{n.countsTitle}</h2>
              <dl className="report-counts">
                <div>
                  <dt>{n.total}</dt>
                  <dd>{summary.total}</dd>
                </div>
                {SEVERITIES.map((severity) => (
                  <div key={severity}>
                    <dt>{strings.severity[severity]}</dt>
                    <dd>{summary.bySeverity[severity]}</dd>
                  </div>
                ))}
              </dl>

              <h2 className="report-sheet__heading">{n.worstTitle}</h2>
              {summary.worst.length === 0 ? (
                <p className="report-sheet__meta">{n.noHazards}</p>
              ) : (
                <ul className="report-worst">
                  {summary.worst.map(({ hazard }, i) => {
                    const key = roadKey(hazard);
                    const road = key in roads ? roads[key] ?? strings.priority.roadUnknown : strings.priority.roadLooking;
                    return (
                      <li key={hazard.id}>
                        <span>{n.worstRow(i + 1, strings.category[hazard.category], severityLabel(hazard.severity))}</span>
                        <span>{n.worstDetail(road, hazard.trips)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="report-sheet__notice">{n.communityNotice}</p>
            </article>
          </>
        )}
      </div>
    </div>
  );
}
