import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AppBar } from '../../components/AppBar';
import { Banner } from '../../components/Banner';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Group } from '../../components/Group';
import { HazardGlyph } from '../../components/HazardGlyph';
import { Row } from '../../components/Row';
import { Segmented } from '../../components/Segmented';
import { Skeleton } from '../../components/Skeleton';
import { hazards as demoHazards } from '../../data/mock';
import type { Hazard, Severity } from '../../data/types';
import { backendConfigured, fetchCrewPhotos, fetchFixedDays, fetchHazards } from '../../lib/backend';
import { isLive, useDemoState } from '../../lib/demoState';
import { formatRelativeDate } from '../../lib/format';
import type { LatLon } from '../../lib/geo';
import {
  crewStats,
  downloadText,
  filterPriority,
  mapLink,
  priorityCsv,
  priorityGeoJson,
  rankHazards,
  rankStreets,
  roadKey,
  type PriorityRow,
  type StreetRow,
} from '../../lib/priority';
import { tileKey, useNearbyPlaces } from '../../lib/places';
import { planRoute } from '../../lib/routePlan';
import { useRoadNames } from '../../lib/roadNames';
import { severityLabel, strings } from '../../strings';
import './PriorityListScreen.css';

const p = strings.priority;
const AREAS = [5, 25] as const;
const ROUTE_STOPS = 12;
type Area = 'all' | (typeof AREAS)[number];

function StreetList({ streets }: { streets: StreetRow[] }) {
  if (streets.length === 0) {
    return <EmptyState icon="checklist" title={p.streetsEmptyTitle} body={p.streetsEmptyBody} />;
  }
  return (
    <Group>
      {streets.map((street) => (
        <Row
          key={street.road}
          title={p.streetRowTitle(street.rank, street.road)}
          subtitle={
            <>
              <span>{p.streetRowDetail(street.hazards.length, street.score)}</span>
              <span className="priority-street-links">
                {street.hazards.map(({ hazard, rank }: PriorityRow) => (
                  <a
                    key={hazard.id}
                    className="priority-map-link"
                    href={mapLink(hazard)}
                    target="_blank"
                    rel="noopener"
                    aria-label={p.mapLinkLabel(rank)}
                  >
                    {p.mapLink} {rank}
                  </a>
                ))}
              </span>
            </>
          }
        />
      ))}
    </Group>
  );
}

export function PriorityListScreen() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'streets' ? 'streets' : 'hazards';
  const demo = useDemoState();
  const live = isLive(demo);
  const backendUnavailable = live && !backendConfigured;
  const [remote, setRemote] = useState<Hazard[] | null>(null);
  const [fixedDays, setFixedDays] = useState<number[]>([]);
  const [error, setError] = useState(false);
  const [severity, setSeverity] = useState<Severity | 'all'>('all');
  const [area, setArea] = useState<Area>('all');
  const [here, setHere] = useState<LatLon | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);
  const [showRoute, setShowRoute] = useState(false);
  const [photos, setPhotos] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!live || !backendConfigured) return;
    let active = true;
    Promise.all([fetchHazards(), fetchFixedDays()])
      .then(([items, days]) => {
        if (!active) return;
        setRemote(items);
        setFixedDays(days);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [live]);

  const pickArea = (next: Area) => {
    setArea(next);
    setLocationFailed(false);
    if (next === 'all' || here) return;
    if (!navigator.geolocation) {
      setLocationFailed(true);
      setArea('all');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setHere({ lat: coords.latitude, lon: coords.longitude });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setLocationFailed(true);
        setArea('all');
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 10_000 },
    );
  };

  const hazardList = useMemo(() => (live ? remote ?? [] : demoHazards), [live, remote]);
  const tiles = useMemo(() => [...new Set(hazardList.map(tileKey))], [hazardList]);
  const places = useNearbyPlaces(tiles);
  const all = useMemo(
    () => rankHazards(hazardList, (hazard) => places[tileKey(hazard)] ?? []),
    [hazardList, places],
  );
  const rows = useMemo(
    () =>
      filterPriority(all, {
        severity,
        area: area !== 'all' && here ? { center: here, radiusKm: area } : null,
      }),
    [all, severity, area, here],
  );
  // Blurred photos, for moderator accounts only (issue #6). Everyone else gets none.
  const topIds = useMemo(() => all.slice(0, 100).map(({ hazard }) => Number(hazard.id)), [all]);
  useEffect(() => {
    if (!live || !backendConfigured || topIds.length === 0) return;
    let active = true;
    void fetchCrewPhotos(topIds).then((found) => {
      if (active) setPhotos(found);
    });
    return () => {
      active = false;
    };
  }, [live, topIds]);
  const stats = useMemo(() => crewStats(all.length, live ? fixedDays : []), [all, live, fixedDays]);
  const route = useMemo(
    () => (showRoute ? planRoute(rows.slice(0, ROUTE_STOPS).map(({ hazard }) => hazard), here) : null),
    [showRoute, rows, here],
  );
  const roads = useRoadNames(rows.map(({ hazard }) => roadKey(hazard)));
  const streets = useMemo(() => rankStreets(rows, roads), [rows, roads]);
  const loading = live && backendConfigured && remote === null && !error;

  return (
    <div className="screen">
      <AppBar title={p.title} showBack onBack={() => navigate(-1)} />
      <div className="screen-scroll">
        <p className="priority-note">{view === 'streets' ? p.streetsIntro : p.intro}</p>
        <Banner variant="info">{p.notice}</Banner>
        {live ? null : (
          <Banner variant="info">
            <strong>{p.simulatedLabel}</strong> {p.simulatedNote}
          </Banner>
        )}

        {backendUnavailable || error ? (
          <EmptyState
            icon="error"
            title={backendUnavailable ? strings.common.backendUnavailableTitle : p.errorTitle}
            body={backendUnavailable ? strings.common.backendUnavailableBody : p.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        ) : loading ? (
          <Skeleton rows={6} />
        ) : (
          <>
            <Segmented
              label={p.viewLabel}
              value={view}
              onChange={(next) => setParams(next === 'streets' ? { view: 'streets' } : {}, { replace: true })}
              options={[
                { value: 'hazards', label: p.viewHazards },
                { value: 'streets', label: p.viewStreets },
              ]}
            />
            <div className="priority-filters">
              <span className="priority-filters__label">{p.filterSeverity}</span>
              <div className="chip-row" role="toolbar" aria-label={p.filterSeverity}>
                {(['all', 'high', 'medium', 'low'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="chip"
                    aria-pressed={severity === value}
                    onClick={() => setSeverity(value)}
                  >
                    {value === 'all' ? p.allSeverities : strings.severity[value]}
                  </button>
                ))}
              </div>
              <span className="priority-filters__label">{p.filterArea}</span>
              <div className="chip-row" role="toolbar" aria-label={p.filterArea}>
                {(['all', ...AREAS] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className="chip"
                    aria-pressed={area === value}
                    onClick={() => pickArea(value)}
                  >
                    {value === 'all' ? p.allAreas : p.within(value)}
                  </button>
                ))}
              </div>
            </div>
            {locating ? <p className="priority-note" role="status">{p.locating}</p> : null}
            {locationFailed ? <Banner variant="info">{p.locationFailed}</Banner> : null}

            <dl className="priority-stats" aria-label={p.statsLabel}>
              <div>
                <dt>{p.statsOpen}</dt>
                <dd>{stats.open}</dd>
              </div>
              <div>
                <dt>{p.statsFixed}</dt>
                <dd>{stats.fixed}</dd>
              </div>
              <div>
                <dt>{p.statsMedian}</dt>
                <dd>{p.medianDays(stats.medianDaysToFix)}</dd>
              </div>
            </dl>
            {live ? null : <p className="priority-note">{p.statsSimulated}</p>}

            <p className="priority-count">{p.count(rows.length, all.length)}</p>

            {view === 'streets' ? (
              <StreetList streets={streets} />
            ) : rows.length === 0 ? (
              <EmptyState icon="checklist" title={p.emptyTitle} body={p.emptyBody} />
            ) : (
              <Group>
                {rows.map((row) => {
                  const { hazard } = row;
                  const key = roadKey(hazard);
                  const road = key in roads ? roads[key] ?? p.roadUnknown : p.roadLooking;
                  return (
                    <Row
                      key={hazard.id}
                      leading={<HazardGlyph category={hazard.category} status={hazard.status} severity={hazard.severity} />}
                      title={p.rowTitle(row.rank, strings.category[hazard.category], severityLabel(hazard.severity))}
                      subtitle={
                        <>
                          <span>{road}</span>
                          <br />
                          <span>{p.rowDetail(hazard.trips, formatRelativeDate(hazard.first_seen))}</span>
                          {row.reasons.map((reason) => (
                            <span key={reason.kind} className="priority-reason">
                              <br />
                              {reason.kind === 'school'
                                ? p.reasonSchool(reason.distanceM)
                                : p.reasonBikeLane(reason.distanceM)}
                            </span>
                          ))}
                          {photos[hazard.id] ? (
                            <img className="priority-photo" src={photos[hazard.id]} alt={p.crewPhotoAlt} loading="lazy" />
                          ) : null}
                        </>
                      }
                      trailing={
                        <a
                          className="priority-map-link"
                          href={mapLink(hazard)}
                          target="_blank"
                          rel="noopener"
                          aria-label={p.mapLinkLabel(row.rank)}
                        >
                          {p.mapLink}
                        </a>
                      }
                    />
                  );
                })}
              </Group>
            )}

            <Button
              variant="secondary"
              size="sm"
              className="priority-route-toggle"
              disabled={rows.length === 0}
              onClick={() => setShowRoute((on) => !on)}
            >
              {showRoute ? p.routeHide : p.routeShow}
            </Button>

            {route ? (
              <>
                <p className="priority-count">{p.routeTitle}</p>
                <p className="priority-note">{p.routeNote(route.order.length, route.lengthM / 1000, here !== null)}</p>
                <Group>
                  {route.order.map((index, stop) => {
                    const { hazard, rank } = rows[index]!;
                    const key = roadKey(hazard);
                    return (
                      <Row
                        key={hazard.id}
                        leading={<HazardGlyph category={hazard.category} status={hazard.status} severity={hazard.severity} />}
                        title={p.routeStop(stop + 1, rank, strings.category[hazard.category])}
                        subtitle={key in roads ? roads[key] ?? p.roadUnknown : p.roadLooking}
                        trailing={
                          <a
                            className="priority-map-link"
                            href={mapLink(hazard)}
                            target="_blank"
                            rel="noopener"
                            aria-label={p.mapLinkLabel(rank)}
                          >
                            {p.mapLink}
                          </a>
                        }
                      />
                    );
                  })}
                </Group>
              </>
            ) : null}

            <div className="priority-downloads">
              <Button
                variant="secondary"
                size="sm"
                disabled={rows.length === 0}
                onClick={() => downloadText(priorityCsv(rows, roads), 'infralert-priority.csv', 'text/csv;charset=utf-8')}
              >
                {p.downloadCsv}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={rows.length === 0}
                onClick={() =>
                  downloadText(priorityGeoJson(rows, roads), 'infralert-priority.geojson', 'application/geo+json')
                }
              >
                {p.downloadGeoJson}
              </Button>
            </div>
            <Button variant="secondary" size="sm" onClick={() => navigate('/priority/report')}>
              {p.reportLink}
            </Button>
            <p className="priority-note">
              {p.roadNote} {p.placesNote} {Object.keys(photos).length > 0 ? p.photosNote : ''}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
