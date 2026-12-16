import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import maplibregl from 'maplibre-gl';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { HazardGlyph } from '../components/HazardGlyph';
import { hazardBadgeSvg } from '../components/hazardIcons';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { hazards, ORIGIN } from '../data/mock';
import type { Hazard } from '../data/types';
import { backendConfigured, fetchHazards } from '../lib/backend';
import { isEmpty, isError, isLoading, isOffline, useDemoState, isLive } from '../lib/demoState';
import { formatDistance } from '../lib/format';
import { severityLabel, strings } from '../strings';

function statusLabel(h: Hazard): string {
  if (h.mine && h.status === 'candidate') return `${strings.status.candidate} (yours)`;
  if (h.status === 'candidate') return strings.status.candidate;
  return strings.status[h.status];
}

function markerLabel(h: Hazard): string {
  return `${strings.category[h.category]}, ${severityLabel(h.severity)}`;
}


export function MapScreen() {
  const state = useDemoState();
  const live = isLive(state);
  const backendUnavailable = live && !backendConfigured;
  const navigate = useNavigate();
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [mapFailed, setMapFailed] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);
  const [remoteHazards, setRemoteHazards] = useState<Hazard[] | null>(null);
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
  const empty = isEmpty(state) ||
    (backendConfigured && live && remoteHazards !== null && remoteHazards.length === 0);
  const error = isError(state) || remoteError || backendUnavailable;
  const offline = isOffline(state);
  const data = empty ? [] : live ? remoteHazards ?? [] : hazards;
  const nearest = [...data].sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity)).slice(0, 3);

  const showMyLocation = () => {
    if (!navigator.geolocation) {
      setLocationFailed(true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocationFailed(false);
        mapInstance.current?.flyTo({
          center: [coords.longitude, coords.latitude],
          zoom: 14,
        });
      },
      () => setLocationFailed(true),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
  };

  useEffect(() => {
    if (loading || empty || error || !mapRef.current || mapInstance.current) return;

    const style = 'https://tiles.openfreemap.org/styles/liberty';

    let cancelled = false;
    try {
      const map = new maplibregl.Map({
        container: mapRef.current,
        style,
        center: data.length ? [data[0]!.lon, data[0]!.lat] : [ORIGIN.lon, ORIGIN.lat],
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

          el.innerHTML = hazardBadgeSvg(h.category, h.status, h.severity);

          const label = document.createElement('span');
          label.className = 'map-marker__label';
          label.textContent = severityLabel(h.severity);
          el.appendChild(label);

          const marker = new maplibregl.Marker({ element: el }).setLngLat([h.lon, h.lat]).addTo(map);
          // maplibre sets a generic 'Map marker' label on addTo; restore ours
          el.setAttribute('aria-label', markerLabel(h));
          return marker;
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
          <strong>{backendUnavailable ? strings.common.backendUnavailableTitle : strings.map.errorTitle}</strong>
          <div>{backendUnavailable ? strings.common.backendUnavailableBody : strings.map.errorBody}</div>
        </Banner>
        <EmptyState
          icon="error"
          title={backendUnavailable ? strings.common.backendUnavailableTitle : strings.map.errorTitle}
          body={backendUnavailable ? strings.common.backendUnavailableBody : strings.map.errorBody}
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

      {(mapFailed || offline || locationFailed) && (
        <div className="map-banner-slot">
          <Banner
            variant={locationFailed && !mapFailed && !offline ? 'info' : offline ? 'offline' : 'error'}
            action={
              <Button variant="secondary" size="sm" onClick={() => navigate('/list')}>
                {strings.common.showList}
              </Button>
            }
          >
            {locationFailed && !mapFailed && !offline
              ? strings.map.locationError
              : offline ? strings.map.mapOffline : strings.map.mapFailed}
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
        </>
      )}

      <div className="map-sheet">
        <div className="map-sheet__grab" aria-hidden="true" />
        <h2 className="map-sheet__title">
          {backendConfigured && live ? strings.map.communityHazards : strings.map.nearest}
        </h2>
        {nearest.map((h) => (
          <Row
            key={h.id}
            to={`/hazard/${h.id}`}
            leading={<HazardGlyph category={h.category} status={h.status} severity={h.severity} />}
            title={`${strings.category[h.category]}, ${severityLabel(h.severity)}, ${statusLabel(h)}${h.distance_m === undefined ? '' : `, ${formatDistance(h.distance_m)}`}`}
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
