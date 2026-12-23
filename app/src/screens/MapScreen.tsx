import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import maplibregl, { type GeoJSONSource } from 'maplibre-gl';
import { Banner } from '../components/Banner';
import { SampleNote } from '../components/SampleNote';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { FilterChips } from '../components/FilterChips';
import { HazardGlyph } from '../components/HazardGlyph';
import { hazardBadgeSvg } from '../components/hazardIcons';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { Toggle } from '../components/Toggle';
import { PageTitle } from '../components/PageTitle';
import { isAreaSample, withAreaSamples } from '../data/areaSamples';
import { hazards, ORIGIN } from '../data/mock';
import { withSampleCells } from '../data/sampleRoadCells';
import type { Hazard } from '../data/types';
import { backendConfigured, fetchRoadCells } from '../lib/backend';
import { isEmpty, isError, isLoading, isOffline, useDemoState, isLive } from '../lib/demoState';
import { formatDistance } from '../lib/format';
import {
  activeFilterCount,
  filterHazards,
  getHazardFilters,
  RECENCY_CHIPS,
  saveHazardFilters,
  SEVERITY_CHIPS,
  STATUS_CHIPS,
  TYPE_CHIPS,
  NO_FILTERS,
  type HazardFilters,
} from '../lib/hazardFilters';
import { loadStreets } from '../lib/mapStyle';
import { searchPlaces } from '../lib/photon';
import { CELL_DEG, roadLineFeatures, type RoadCell } from '../lib/roadSegments';
import { byDistance, minutesAgo, useLiveHazards, useMyLocation, withDistances } from '../lib/useHazards';
import { severityLabel, strings } from '../strings';

function statusLabel(h: Hazard): string {
  if (h.mine && h.status === 'candidate') return `${strings.status.candidate} (${strings.list.yours})`;
  if (h.status === 'candidate') return strings.status.candidate;
  return strings.status[h.status];
}

function markerLabel(h: Hazard): string {
  return `${strings.category[h.category]}, ${severityLabel(h.severity)}, ${statusLabel(h)}`;
}

/** Severity in words under the marker, plus the status when it is not confirmed (spec 13.2). */
function markerText(h: Hazard): string {
  const severity = severityLabel(h.severity);
  return h.status === 'confirmed' ? severity : `${severity}, ${statusLabel(h).toLowerCase()}`;
}


/** Where most hazards are (median), so one far off report cannot move the view away from the rest. */
export /** Drivable road lines in the loaded map tiles. */
function visibleRoads(map: maplibregl.Map): [number, number][][] {
  const drivable = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'];
  return map
    .querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })
    .filter((feature) => drivable.includes(String(feature.properties?.class)))
    .flatMap(({ geometry }) =>
      geometry.type === 'LineString'
        ? [geometry.coordinates as [number, number][]]
        : geometry.type === 'MultiLineString'
          ? (geometry.coordinates as [number, number][][])
          : [],
    );
}

export function crowdCenter(items: { lat: number; lon: number }[]): [number, number] {
  if (items.length === 0) return [ORIGIN.lon, ORIGIN.lat];
  const middle = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
  return [middle(items.map((h) => h.lon)), middle(items.map((h) => h.lat))];
}

export function MapScreen() {
  const state = useDemoState();
  const live = isLive(state) && backendConfigured;
  const navigate = useNavigate();
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const seenMarkers = useRef(new Set<string>());
  const [mapFailed, setMapFailed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  // a failed search or location, shown until the next try
  const [notice, setNotice] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [filters, setFiltersState] = useState<HazardFilters>(getHazardFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true);
  const [showRoads, setShowRoads] = useState(true);
  // a swipe on the handle ends in a click that must not toggle it back
  // closed at first, so the map has the whole screen
  const [sheetOpen, setSheetOpen] = useState(false);
  const dragFrom = useRef<number | null>(null);
  const swiped = useRef(false);
  const remote = useLiveHazards(live);
  const here = useMyLocation(live);

  const setFilters = (next: HazardFilters) => {
    setFiltersState(next);
    saveHazardFilters(next);
  };

  const loading = isLoading(state) ||
    (live && remote.hazards === null && !remote.error);
  const empty = isEmpty(state) ||
    (live && remote.hazards !== null && remote.hazards.length === 0);
  const error = isError(state) || remote.error;
  const offline = isOffline(state) || remote.cachedAt !== null;
  const data = useMemo(
    () => (empty ? [] : live ? withDistances(withAreaSamples(remote.hazards ?? [], here), here) : hazards),
    [empty, live, remote.hazards, here],
  );
  const visible = useMemo(() => filterHazards(data, filters), [data, filters]);
  const nearest = [...visible].sort(byDistance).slice(0, 3);
  const filterCount = activeFilterCount(filters);

  const showMyLocation = () => {
    if (!navigator.geolocation) {
      setNotice(strings.map.locationError);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setNotice(null);
        mapInstance.current?.flyTo({
          center: [coords.longitude, coords.latitude],
          zoom: 14,
        });
      },
      () => setNotice(strings.map.locationError),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
  };

  // moves the map to the best match near the area in view
  const search = async (event: FormEvent) => {
    event.preventDefault();
    const map = mapInstance.current;
    const text = searchText.trim();
    if (!map || !text) return;
    setNotice(null);
    try {
      const center = map.getCenter();
      const [place] = await searchPlaces(text, { lat: center.lat, lon: center.lng });
      if (place) mapInstance.current?.flyTo({ center: [place.lon, place.lat], zoom: 14 });
      else setNotice(strings.navigate.noResults);
    } catch {
      setNotice(strings.navigate.searchFailed);
    }
  };

  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    if (loading || empty || error || !mapRef.current || mapInstance.current) return;

    let cancelled = false;
    try {
      const map = new maplibregl.Map({
        container: mapRef.current,
        center: crowdCenter(dataRef.current.filter((h) => !isAreaSample(h.id))),
        zoom: 13.2,
        attributionControl: { compact: true },
      });
      mapInstance.current = map;
      loadStreets(map);

      // zoomed out, the words under neighbouring markers pile up, so only the signs show
      const showLabels = () => map.getContainer().classList.toggle('map-canvas--labels', map.getZoom() >= 15);
      map.on('zoom', showLabels);
      showLabels();

      // one tile or icon that fails leaves a working map, only a missing style does not
      let styleLoaded = false;
      map.on('error', () => {
        if (!cancelled && !styleLoaded) setMapFailed(true);
      });

      // not 'load', which also waits for every tile and left the map without markers on a slow network
      map.on('style.load', () => {
        styleLoaded = true;
        if (!cancelled) setMapReady(true);
      });
    } catch {
      setMapFailed(true);
    }

    return () => {
      cancelled = true;
      setMapReady(false);
      mapInstance.current?.remove();
      mapInstance.current = null;
    };
  }, [loading, empty, error]);

  // open where the phone is, once, when that is known
  const centered = useRef(false);
  useEffect(() => {
    if (!mapReady || !here || centered.current) return;
    centered.current = true;
    mapInstance.current?.jumpTo({ center: [here.lon, here.lat] });
  }, [mapReady, here]);

  // Road smoothness: road lines colored from server totals, redrawn when the view stops moving.
  useEffect(() => {
    const map = mapInstance.current;
    if (!mapReady || !map || !backendConfigured) return;
    const sourceId = 'road-smoothness';
    if (!map.getSource(sourceId)) {
      map.addSource(sourceId, { type: 'geojson', data: roadLineFeatures([], []) });
      map.addLayer({
        id: 'road-smoothness-line',
        type: 'line',
        source: sourceId,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-opacity': 0.8 },
      });
    }
    const source = map.getSource<GeoJSONSource>(sourceId);
    let latest = 0;
    const draw = (cells: RoadCell[]) => {
      source?.setData(roadLineFeatures(cells, map.getSource('openmaptiles') ? visibleRoads(map) : []));
    };
    const refresh = () => {
      const request = ++latest;
      // minor streets are only in the tiles from here in
      if (map.getZoom() < 12) {
        source?.setData(roadLineFeatures([], []));
        return;
      }
      const bounds = map.getBounds();
      const range = {
        minLatIdx: Math.floor(bounds.getSouth() / CELL_DEG),
        maxLatIdx: Math.floor(bounds.getNorth() / CELL_DEG),
        minLonIdx: Math.floor(bounds.getWest() / CELL_DEG),
        maxLonIdx: Math.floor(bounds.getEast() / CELL_DEG),
      };
      fetchRoadCells(range)
        .catch((): RoadCell[] => [])
        .then((real) => {
          const cells = withSampleCells(real, range);
          if (request !== latest) return;
          // drawn now from the tiles in hand, and again once the rest of the view has arrived
          draw(cells);
          void map.once('idle', () => request === latest && draw(cells));
        });
    };
    refresh();
    map.on('moveend', refresh);
    return () => {
      map.off('moveend', refresh);
      latest += 1;
    };
  }, [mapReady]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!mapReady || !map || !backendConfigured) return;
    map.setLayoutProperty('road-smoothness-line', 'visibility', showRoads ? 'visible' : 'none');
  }, [mapReady, showRoads]);

  // Markers follow the filters without rebuilding the map.
  useEffect(() => {
    const map = mapInstance.current;
    if (!mapReady || !map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = (showMarkers ? visible : []).map((h) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `map-marker map-marker--${h.severity ?? 'unrated'}`;
      el.dataset.status = h.status;
      if (!seenMarkers.current.has(h.id)) el.classList.add('map-marker--new');
      el.addEventListener('click', () => navigate(`/hazard/${h.id}`));

      el.innerHTML = hazardBadgeSvg(h.category, h.status, h.severity);

      const label = document.createElement('span');
      label.className = 'map-marker__label';
      label.textContent = markerText(h);
      el.appendChild(label);

      const marker = new maplibregl.Marker({ element: el }).setLngLat([h.lon, h.lat]).addTo(map);
      // maplibre sets a generic 'Map marker' label on addTo; restore ours
      el.setAttribute('aria-label', markerLabel(h));
      return marker;
    });
    seenMarkers.current = new Set(showMarkers ? visible.map((h) => h.id) : []);
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
    };
  }, [mapReady, visible, showMarkers, navigate]);

  if (loading) {
    return (
      <div className="screen screen-pad">
        <Skeleton rows={6} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen screen-pad">
        <PageTitle className="sr-only">{strings.tabs.map}</PageTitle>
        <EmptyState
          icon="error"
          title={strings.map.errorTitle}
          body={strings.map.errorBody}
          actionLabel={strings.common.showList}
          onAction={() => navigate('/list')}
        />
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen screen-pad">
        <PageTitle className="sr-only">{strings.tabs.map}</PageTitle>
        <EmptyState
          icon="map"
          title={strings.map.emptyTitle}
          body={strings.map.emptyBody}
          actionLabel={strings.common.showList}
          onAction={() => navigate('/list')}
        />
      </div>
    );
  }

  return (
    <div className="screen map-screen">
      <PageTitle className="sr-only">{strings.tabs.map}</PageTitle>
      <div ref={mapRef} className="map-canvas" role="application" aria-label={strings.map.interactiveMap} />

      <div className="map-overlay">
        {!mapFailed ? (
          <form className="map-search" role="search" onSubmit={(event) => void search(event)}>
            <Icon name="search" size={22} />
            <input
              type="search"
              className="map-search__label"
              enterKeyHint="search"
              aria-label={strings.map.search}
              placeholder={strings.map.search}
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
            />
            <button
              type="button"
              className="icon-btn map-search__filter"
              aria-label={filterCount ? strings.map.filterCount(filterCount) : strings.map.filter}
              aria-expanded={filtersOpen}
              aria-controls="map-filters"
              onClick={() => {
                setLayersOpen(false);
                setFiltersOpen((open) => !open);
              }}
            >
              <Icon name="tune" />
              {filterCount ? <span className="map-search__badge" aria-hidden="true">{filterCount}</span> : null}
            </button>
          </form>
        ) : null}

        {(mapFailed || offline || notice) && (
          <Banner
            variant={notice && !mapFailed ? 'info' : offline ? 'offline' : 'error'}
            action={
              <Button variant="secondary" size="sm" onClick={() => navigate('/list')}>
                {strings.common.showList}
              </Button>
            }
          >
            {notice && !mapFailed
              ? notice
              : offline
                ? remote.cachedAt
                  ? `${strings.map.offlineTitle}. ${strings.map.cachedAge(minutesAgo(remote.cachedAt))}`
                  : mapFailed ? strings.map.mapOffline : strings.map.offlineTitle
                : strings.map.mapFailed}
          </Banner>
        )}

        {mapFailed || offline || notice ? null : <SampleNote />}

        {!mapFailed ? (
          <div className="map-overlay__tools">
            {filtersOpen ? (
              <div className="map-filters" id="map-filters">
                <FilterChips label={strings.list.filterCategory} chips={TYPE_CHIPS} filters={filters} onChange={setFilters} />
                <FilterChips label={strings.list.filterSeverity} chips={SEVERITY_CHIPS} filters={filters} onChange={setFilters} />
                <FilterChips label={strings.list.filterStatus} chips={STATUS_CHIPS} filters={filters} onChange={setFilters} />
                <FilterChips label={strings.list.filterRecency} chips={RECENCY_CHIPS} filters={filters} onChange={setFilters} />
                <div className="map-filters__actions">
                  <Button variant="plain" size="sm" disabled={!filterCount} onClick={() => setFilters(NO_FILTERS)}>
                    {strings.map.clearFilters}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setFiltersOpen(false)}>
                    {strings.map.showResults(visible.length)}
                  </Button>
                </div>
              </div>
            ) : null}

            {layersOpen ? (
              <div className="map-filters" id="map-layers" role="group" aria-label={strings.map.layers}>
                <div className="map-layers__row">
                  <span>{strings.map.layerHazards}</span>
                  <Toggle checked={showMarkers} onChange={setShowMarkers} label={strings.map.layerHazards} />
                </div>
                {backendConfigured ? (
                  <div className="map-layers__row">
                    <span>{strings.map.layerRoads}</span>
                    <Toggle checked={showRoads} onChange={setShowRoads} label={strings.map.layerRoads} />
                  </div>
                ) : null}
                <div className="map-filters__actions">
                  <Button variant="secondary" size="sm" onClick={() => setLayersOpen(false)}>
                    {strings.common.done}
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="map-top-controls">
              <Segmented
                label={strings.app.viewLabel}
                value="map"
                options={[
                  { value: 'map', label: strings.map.segmentMap },
                  { value: 'list', label: strings.map.segmentList },
                ]}
                onChange={(v) => {
                  if (v === 'list') navigate('/list');
                }}
              />
              <div className="map-fabs">
                <button
                  type="button"
                  className="fab"
                  aria-label={strings.map.layers}
                  aria-expanded={layersOpen}
                  aria-controls="map-layers"
                  onClick={() => {
                    setFiltersOpen(false);
                    setLayersOpen((open) => !open);
                  }}
                >
                  <Icon name="layers" size={22} />
                </button>
                <button
                  type="button"
                  className="fab"
                  aria-label={strings.navigate.open}
                  onClick={() => navigate('/navigate')}
                >
                  <Icon name="directions" size={22} />
                </button>
                <button type="button" className="fab" aria-label={strings.map.myLocation} onClick={showMyLocation}>
                  <Icon name="my_location" size={22} />
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {!mapFailed && backendConfigured && showRoads ? <p className="map-road-legend">{strings.map.roadLegend}</p> : null}
      </div>

      <div className={sheetOpen ? 'map-sheet' : 'map-sheet map-sheet--min'}>
        <h2 className="map-sheet__title">
          <button
            type="button"
            className="map-sheet__toggle"
            aria-expanded={sheetOpen}
            aria-controls="map-sheet-body"
            onPointerDown={(event) => {
              swiped.current = false;
              dragFrom.current = event.clientY;
              event.currentTarget.setPointerCapture?.(event.pointerId);
            }}
            onPointerUp={(event) => {
              const moved = dragFrom.current === null ? 0 : event.clientY - dragFrom.current;
              dragFrom.current = null;
              if (Math.abs(moved) < 24) return;
              swiped.current = true;
              setSheetOpen(moved < 0);
            }}
            onClick={() => {
              if (!swiped.current) setSheetOpen(!sheetOpen);
              swiped.current = false;
            }}
          >
            <span className="map-sheet__grab" aria-hidden="true" />
            {live ? strings.map.communityHazards : strings.map.nearest}
            <Icon name={sheetOpen ? 'expand_more' : 'expand_less'} />
          </button>
        </h2>
        <div id="map-sheet-body" className="map-sheet__body" hidden={!sheetOpen}>
          {visible.length === 0 ? (
            <p className="map-sheet__note">{strings.list.emptyTitle}. {strings.list.emptyBody}</p>
          ) : null}
          {nearest.map((h) => (
            <Row
              key={h.id}
              to={`/hazard/${h.id}`}
              leading={<HazardGlyph category={h.category} status={h.status} severity={h.severity} />}
              title={`${strings.category[h.category]}, ${severityLabel(h.severity)}`}
              subtitle={statusLabel(h)}
              trailing={h.distance_m === undefined ? undefined : formatDistance(h.distance_m)}
            />
          ))}
          {offline ? (
            <p className="map-sheet__note">
              {strings.map.offlineTitle}. {remote.cachedAt ? `${strings.map.cachedAge(minutesAgo(remote.cachedAt))}. ` : ''}
              {strings.map.offlineBody}
            </p>
          ) : null}
          <Link to="/list" className="map-sheet__list-btn">
            {strings.map.showAllAsList}
          </Link>
        </div>
      </div>
    </div>
  );
}
