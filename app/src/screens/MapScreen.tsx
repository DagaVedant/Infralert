import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { HazardGlyph } from '../components/HazardGlyph';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { hazards, ORIGIN } from '../data/mock';
import type { Hazard } from '../data/types';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatDistance } from '../lib/format';
import { strings } from '../strings';

function statusLabel(h: Hazard): string {
  if (h.mine && h.status === 'candidate') return `${strings.status.candidate} (yours)`;
  if (h.status === 'candidate') return strings.status.candidate;
  return strings.status[h.status];
}

function markerLabel(h: Hazard): string {
  return `${strings.category[h.category]}, ${strings.severity[h.severity]}`;
}

function paintMarkerDiamond(h: Hazard, svg: SVGSVGElement) {
  const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  const outlined = h.status === 'possibly_fixed';
  const dashed = h.status === 'candidate';
  poly.setAttribute('points', '9,1.5 16.5,9 9,16.5 1.5,9');
  poly.setAttribute('fill', outlined ? 'none' : 'var(--warn)');
  if (dashed) poly.setAttribute('fill-opacity', '0.4');
  poly.setAttribute('stroke', outlined || dashed ? 'var(--warn)' : 'var(--ink)');
  poly.setAttribute('stroke-width', dashed ? '2' : '1.5');
  poly.setAttribute('stroke-linejoin', 'round');
  if (dashed) poly.setAttribute('stroke-dasharray', '3 2');
  svg.appendChild(poly);
}

export function MapScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapFailed, setMapFailed] = useState(false);

  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);
  const data = empty ? [] : hazards;
  const nearest = [...data].sort((a, b) => a.distance_m - b.distance_m).slice(0, 3);

  useEffect(() => {
    if (loading || empty || error || !mapRef.current || mapInstance.current) return;

    const style = 'https://tiles.openfreemap.org/styles/liberty';

    let cancelled = false;
    try {
      const map = new maplibregl.Map({
        container: mapRef.current,
        style,
        center: [ORIGIN.lon, ORIGIN.lat],
        zoom: 13.2,
        attributionControl: { compact: true },
      });
      mapInstance.current = map;

      map.on('error', () => {
        if (!cancelled) setMapFailed(true);
      });

      map.on('load', () => {
        if (cancelled) return;
        markersRef.current.forEach((m) => m.remove());
        markersRef.current = data.map((h) => {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'map-marker';
          el.setAttribute('aria-label', markerLabel(h));
          el.addEventListener('click', () => navigate(`/hazard/${h.id}`));

          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('width', '100%');
          svg.setAttribute('height', '100%');
          svg.setAttribute('viewBox', '0 0 18 18');
          paintMarkerDiamond(h, svg);
          el.appendChild(svg);

          const label = document.createElement('span');
          label.className = 'map-marker__label';
          label.textContent = strings.severity[h.severity];
          el.appendChild(label);

          return new maplibregl.Marker({ element: el }).setLngLat([h.lon, h.lat]).addTo(map);
        });
      });
    } catch {
      setMapFailed(true);
    }

    return () => {
      cancelled = true;
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      mapInstance.current?.remove();
      mapInstance.current = null;
    };
  }, [loading, empty, error, data, navigate]);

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
        <Banner variant="error">
          <strong>{strings.map.errorTitle}</strong>
          <div>{strings.map.errorBody}</div>
        </Banner>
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
      <div ref={mapRef} className="map-canvas" role="application" aria-label="Interactive street map" />

      {(mapFailed || offline) && (
        <div className="map-banner-slot">
          <Banner
            variant={offline ? 'offline' : 'error'}
            action={
              <Button variant="secondary" size="sm" onClick={() => navigate('/list')}>
                {strings.common.showList}
              </Button>
            }
          >
            {offline ? strings.map.mapOffline : strings.map.mapFailed}
          </Banner>
        </div>
      )}

      {!mapFailed && (
        <>
          <div className="map-search">
            <Icon name="search" size={22} />
            <span className="map-search__label">{strings.map.search}</span>
            <button type="button" className="icon-btn" aria-label={strings.map.filter}>
              <Icon name="tune" />
            </button>
          </div>

          <div className="map-top-controls map-top-controls--below-search">
            <Segmented
              label="View"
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
              <button type="button" className="fab" aria-label={strings.map.layers}>
                <Icon name="layers" size={22} />
              </button>
              <button type="button" className="fab" aria-label={strings.map.myLocation}>
                <Icon name="my_location" size={22} />
              </button>
            </div>
          </div>
        </>
      )}

      <div className="map-sheet">
        <div className="map-sheet__grab" aria-hidden="true" />
        <h2 className="map-sheet__title">{strings.map.nearest}</h2>
        {nearest.map((h) => (
          <Row
            key={h.id}
            to={`/hazard/${h.id}`}
            leading={<HazardGlyph status={h.status} severity={h.severity} size={24} />}
            title={`${strings.category[h.category]}, ${strings.severity[h.severity]}, ${statusLabel(h)}, ${formatDistance(h.distance_m)}`}
          />
        ))}
        <p className="map-sheet__note">{strings.app.communityNote}</p>
        {offline ? (
          <p className="map-sheet__note">
            {strings.map.offlineTitle}. {strings.map.offlineBody}
          </p>
        ) : null}
        <Link to="/list" className="map-sheet__list-btn">
          Show all as list
        </Link>
      </div>
    </div>
  );
}
