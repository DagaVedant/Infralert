import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import type { LatLon } from '../../lib/geo';
import type { RouteHazard } from '../../lib/navigation/routeHazards';
import type { Route } from '../../lib/navigation/valhalla';

type RouteMapProps = {
  routes: Route[];
  selectedId: string | null;
  hazards: RouteHazard[];
  position: LatLon | null;
  follow: boolean;
  label: string;
};

const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

function lineFeatures(routes: Route[], selectedId: string | null) {
  return {
    type: 'FeatureCollection' as const,
    features: [...routes]
      .sort((a) => (a.id === selectedId ? 1 : -1))
      .map((route) => ({
        type: 'Feature' as const,
        properties: { selected: route.id === selectedId },
        geometry: { type: 'LineString' as const, coordinates: route.points.map((p) => [p.lon, p.lat]) },
      })),
  };
}

function pointFeatures(hazards: RouteHazard[], position: LatLon | null) {
  return {
    type: 'FeatureCollection' as const,
    features: [
      ...hazards.map(({ hazard }) => ({
        type: 'Feature' as const,
        properties: { kind: 'hazard', severity: hazard.severity ?? 'low' },
        geometry: { type: 'Point' as const, coordinates: [hazard.lon, hazard.lat] },
      })),
      ...(position
        ? [{
            type: 'Feature' as const,
            properties: { kind: 'me', severity: '' },
            geometry: { type: 'Point' as const, coordinates: [position.lon, position.lat] },
          }]
        : []),
    ],
  };
}

/** Map with the route lines, hazards on the route and the driver's position. */
export function RouteMap({ routes, selectedId, hazards, position, follow, label }: RouteMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!container.current || map.current) return;
    try {
      const instance = new maplibregl.Map({
        container: container.current,
        style: STYLE,
        center: position ? [position.lon, position.lat] : [0, 0],
        zoom: position ? 13 : 1,
        attributionControl: { compact: true },
      });
      map.current = instance;
      // one tile or icon that fails leaves a working map, only a missing style does not
      let styleLoaded = false;
      instance.on('style.load', () => {
        styleLoaded = true;
      });
      instance.on('error', () => {
        if (!styleLoaded) setFailed(true);
      });
      instance.on('load', () => {
        instance.addSource('routes', { type: 'geojson', data: EMPTY });
        instance.addSource('points', { type: 'geojson', data: EMPTY });
        instance.addLayer({
          id: 'routes',
          type: 'line',
          source: 'routes',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['case', ['get', 'selected'], '#2b5a9b', '#8a97a8'],
            'line-width': ['case', ['get', 'selected'], 7, 4],
          },
        });
        instance.addLayer({
          id: 'points',
          type: 'circle',
          source: 'points',
          paint: {
            'circle-radius': ['case', ['==', ['get', 'kind'], 'me'], 8, 6],
            'circle-color': [
              'match', ['get', 'severity'],
              'high', '#b4373f',
              'medium', '#f2b705',
              'low', '#9a6200',
              '#2b5a9b',
            ],
            'circle-stroke-width': 2,
            'circle-stroke-color': '#ffffff',
          },
        });
        setReady(true);
      });
    } catch {
      setFailed(true);
    }
    return () => {
      map.current?.remove();
      map.current = null;
    };
    // the map is created once, later props are applied by the effects below
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    (instance.getSource('routes') as maplibregl.GeoJSONSource | undefined)?.setData(lineFeatures(routes, selectedId));
    if (!follow && routes.length > 0) {
      const bounds = new maplibregl.LngLatBounds();
      for (const route of routes) for (const p of route.points) bounds.extend([p.lon, p.lat]);
      instance.fitBounds(bounds, { padding: 40, duration: 0 });
    }
  }, [ready, routes, selectedId, follow]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    (instance.getSource('points') as maplibregl.GeoJSONSource | undefined)?.setData(pointFeatures(hazards, position));
    if (follow && position) instance.easeTo({ center: [position.lon, position.lat], zoom: 16, duration: 500 });
  }, [ready, hazards, position, follow]);

  if (failed) return null;
  return <div ref={container} className="nav-map" role="img" aria-label={label} />;
}
