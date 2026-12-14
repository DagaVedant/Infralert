import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { HazardGlyph } from '../components/HazardGlyph';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { hazards } from '../data/mock';
import type { HazardCategory, HazardStatus, Severity } from '../data/types';
import { backendConfigured, fetchHazards } from '../lib/backend';
import { isEmpty, isError, isLoading, isOffline, useDemoState, isLive } from '../lib/demoState';
import { formatDistance, formatRelativeDate } from '../lib/format';
import { severityLabel, strings } from '../strings';

type Filters = {
  category: HazardCategory | 'all';
  severity: Severity | 'all';
  status: HazardStatus | 'all';
  recency: 'all' | '7d' | '30d';
};

const INITIAL: Filters = {
  category: 'all',
  severity: 'all',
  status: 'all',
  recency: 'all',
};

function statusLabel(status: HazardStatus, mine?: boolean): string {
  if (mine && status === 'candidate') return `${strings.status.candidate} (yours)`;
  if (status === 'candidate') return strings.status.candidate;
  return strings.status[status];
}

export function ListScreen() {
  const state = useDemoState();
  const live = isLive(state);
  const backendUnavailable = live && !backendConfigured;
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>(INITIAL);
  const [remoteHazards, setRemoteHazards] = useState<typeof hazards | null>(null);
  const [remoteError, setRemoteError] = useState(false);

  useEffect(() => {
    if (!backendConfigured || !live) return;
    let active = true;
    fetchHazards().then((items) => {
      if (active) {
        setRemoteHazards(items);
        setRemoteError(false);
      }
    }).catch(() => {
      if (active) setRemoteError(true);
    });
    return () => {
      active = false;
    };
  }, [live]);

  const loading = isLoading(state) ||
    (backendConfigured && live && remoteHazards === null && !remoteError);
  const empty = isEmpty(state);
  const error = isError(state) || remoteError || backendUnavailable;
  const offline = isOffline(state);
  const data = live ? remoteHazards ?? [] : hazards;

  const rows = useMemo(() => {
    if (empty) return [];
    const now = Date.now();
    return [...data]
      .filter((h) => {
        if (filters.category !== 'all' && h.category !== filters.category) return false;
        if (filters.severity !== 'all' && h.severity !== filters.severity) return false;
        if (filters.status !== 'all' && h.status !== filters.status) return false;
        if (filters.recency === '7d') {
          if (now - new Date(h.last_seen).getTime() > 7 * 86400000) return false;
        }
        if (filters.recency === '30d') {
          if (now - new Date(h.last_seen).getTime() > 30 * 86400000) return false;
        }
        return true;
      })
      .sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity));
  }, [filters, empty, data]);

  return (
    <div className="screen">
      <AppBar title={strings.list.title} centerTitle />
      <div className="screen-scroll">
        <Segmented
          label="View"
          value="list"
          options={[
            { value: 'map', label: strings.map.segmentMap },
            { value: 'list', label: strings.map.segmentList },
          ]}
          onChange={(v) => {
            if (v === 'map') navigate('/map');
          }}
        />

        <div className="chip-row" role="toolbar" aria-label="Filters">
          {(
            [
              ['category', 'all', strings.list.filterCategory],
              ['category', 'pothole', strings.category.pothole],
              ['category', 'crack', strings.category.crack],
              ['severity', 'all', strings.list.filterSeverity],
              ['severity', 'high', strings.severity.high],
              ['severity', 'medium', strings.severity.medium],
              ['severity', 'low', strings.severity.low],
              ['status', 'all', strings.list.filterStatus],
              ['status', 'confirmed', strings.status.confirmed],
              ['status', 'possibly_fixed', strings.status.possibly_fixed],
              ['status', 'candidate', strings.status.candidate],
              ['recency', 'all', strings.list.filterRecency],
              ['recency', '7d', '7 days'],
              ['recency', '30d', '30 days'],
            ] as const
          ).map(([key, value, label]) => {
            const pressed = filters[key] === value;
            return (
              <button
                key={`${key}-${value}`}
                type="button"
                className="chip"
                aria-pressed={pressed}
                onClick={() => setFilters((f) => ({ ...f, [key]: value }))}
              >
                {label}
              </button>
            );
          })}
        </div>

        {!backendConfigured || data.every((hazard) => hazard.distance_m !== undefined) ? (
          <p className="map-sheet__note">{strings.list.sortDistance}</p>
        ) : null}
        <p className="map-sheet__note">{strings.app.communityNote}</p>

        {offline ? (
          <Banner variant="offline">
            <strong>{strings.list.offlineTitle}</strong>
            <div>{strings.list.offlineBody}</div>
          </Banner>
        ) : null}

        {loading ? <Skeleton rows={8} /> : null}

        {error ? (
          <EmptyState
            icon="error"
            title={strings.list.errorTitle}
            body={backendUnavailable ? strings.common.backendUnavailableBody : strings.list.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate('/list')}
          />
        ) : null}

        {!loading && !error && rows.length === 0 ? (
          <EmptyState
            icon="filter_list"
            title={strings.list.emptyTitle}
            body={strings.list.emptyBody}
            actionLabel={strings.common.emptyAction}
            onAction={() => navigate('/map')}
          />
        ) : null}

        {!loading && !error && rows.length > 0 ? (
          <Group>
            {rows.map((h) => (
              <Row
                key={h.id}
                to={`/hazard/${h.id}`}
                chevron
                leading={<HazardGlyph category={h.category} status={h.status} severity={h.severity} />}
                title={`${strings.category[h.category]}, ${severityLabel(h.severity)}`}
                subtitle={
                  <>
                    {statusLabel(h.status, h.mine)}
                    {' - '}
                    <span className="row__date">last seen {formatRelativeDate(h.last_seen)}</span>
                  </>
                }
                trailing={h.distance_m === undefined ? undefined : formatDistance(h.distance_m)}
              />
            ))}
          </Group>
        ) : null}
      </div>
    </div>
  );
}
