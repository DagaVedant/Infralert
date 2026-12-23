import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { SampleNote } from '../components/SampleNote';
import { EmptyState } from '../components/EmptyState';
import { FilterChips } from '../components/FilterChips';
import { Group } from '../components/Group';
import { HazardGlyph } from '../components/HazardGlyph';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { withAreaSamples } from '../data/areaSamples';
import { hazards } from '../data/mock';
import type { HazardStatus } from '../data/types';
import { backendConfigured } from '../lib/backend';
import { isEmpty, isError, isLoading, isOffline, useDemoState, isLive } from '../lib/demoState';
import { formatDistance, formatRelativeDate } from '../lib/format';
import {
  activeFilterCount,
  filterHazards,
  getHazardFilters,
  RECENCY_CHIPS,
  saveHazardFilters,
  SEVERITY_CHIPS,
  STATUS_CHIPS,
  TYPE_CHIPS,
  type HazardFilters,
} from '../lib/hazardFilters';
import { byDistance, minutesAgo, useLiveHazards, useMyLocation, withDistances } from '../lib/useHazards';
import { severityLabel, strings } from '../strings';

function statusLabel(status: HazardStatus, mine?: boolean): string {
  if (mine && status === 'candidate') return `${strings.status.candidate} (${strings.list.yours})`;
  if (status === 'candidate') return strings.status.candidate;
  return strings.status[status];
}

export function ListScreen() {
  const state = useDemoState();
  const live = isLive(state) && backendConfigured;
  const navigate = useNavigate();
  const [filters, setFiltersState] = useState<HazardFilters>(getHazardFilters);
  // closed at first, the rows of chips take over half of a phone screen
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = activeFilterCount(filters);
  const remote = useLiveHazards(live);
  const here = useMyLocation(live);

  const setFilters = (next: HazardFilters) => {
    setFiltersState(next);
    saveHazardFilters(next);
  };

  const loading = isLoading(state) ||
    (live && remote.hazards === null && !remote.error);
  const empty = isEmpty(state);
  const error = isError(state) || remote.error;
  const offline = isOffline(state) || remote.cachedAt !== null;
  const data = useMemo(
    () => (live ? withDistances(withAreaSamples(remote.hazards ?? [], here), here) : hazards),
    [live, remote.hazards, here],
  );
  const sortedByDistance = data.every((hazard) => hazard.distance_m !== undefined);

  const rows = useMemo(() => {
    if (empty) return [];
    return filterHazards(data, filters).sort(byDistance);
  }, [filters, empty, data]);

  return (
    <div className="screen">
      <AppBar title={strings.list.title} centerTitle />
      <div className="screen-scroll">
        <SampleNote />
        <Segmented
          label={strings.app.viewLabel}
          value="list"
          options={[
            { value: 'map', label: strings.map.segmentMap },
            { value: 'list', label: strings.map.segmentList },
          ]}
          onChange={(v) => {
            if (v === 'map') navigate('/map');
          }}
        />

        <button
          type="button"
          className="chip list-filter-btn"
          aria-expanded={filtersOpen}
          aria-controls="list-filters"
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <Icon name="tune" size={18} />
          {filterCount ? strings.map.filterCount(filterCount) : strings.map.filter}
        </button>
        {filtersOpen ? (
          <div id="list-filters">
            <FilterChips label={strings.list.filterCategory} chips={TYPE_CHIPS} filters={filters} onChange={setFilters} />
            <FilterChips label={strings.list.filterSeverity} chips={SEVERITY_CHIPS} filters={filters} onChange={setFilters} />
            <FilterChips label={strings.list.filterStatus} chips={STATUS_CHIPS} filters={filters} onChange={setFilters} />
            <FilterChips label={strings.list.filterRecency} chips={RECENCY_CHIPS} filters={filters} onChange={setFilters} />
          </div>
        ) : null}

        {!loading && !error ? (
          <p className="map-sheet__note">{sortedByDistance ? strings.list.sortDistance : strings.list.noLocation}</p>
        ) : null}

        {offline ? (
          <Banner variant="offline">
            <strong>{strings.list.offlineTitle}</strong>
            <div>
              {remote.cachedAt ? `${strings.map.cachedAge(minutesAgo(remote.cachedAt))}. ` : ''}
              {strings.list.offlineBody}
            </div>
          </Banner>
        ) : null}

        {loading ? <Skeleton rows={8} /> : null}

        {error ? (
          <EmptyState
            icon="error"
            title={strings.list.errorTitle}
            body={strings.list.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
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
                    <span className="row__date">{strings.list.lastSeen(formatRelativeDate(h.last_seen))}</span>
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
