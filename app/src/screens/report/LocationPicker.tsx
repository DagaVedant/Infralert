import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import { strings } from '../../strings';

type LocationPickerProps = {
  lat: number;
  lon: number;
  onMove: (lat: number, lon: number) => void;
};

export function LocationPicker({ lat, lon, onMove }: LocationPickerProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstance = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    if (!mapRef.current || mapInstance.current) return;

    const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const style = dark
      ? 'https://tiles.openfreemap.org/styles/dark'
      : 'https://tiles.openfreemap.org/styles/liberty';

    const map = new maplibregl.Map({
      container: mapRef.current,
      style,
      center: [lon, lat],
      zoom: 15,
      attributionControl: { compact: true },
    });
    mapInstance.current = map;

    const el = document.createElement('div');
    el.className = 'report-pin';
    el.setAttribute('aria-hidden', 'true');

    const marker = new maplibregl.Marker({ element: el, draggable: true })
      .setLngLat([lon, lat])
      .addTo(map);
    markerRef.current = marker;

    marker.on('dragend', () => {
      const pos = marker.getLngLat();
      onMoveRef.current(pos.lat, pos.lng);
    });

    return () => {
      marker.remove();
      markerRef.current = null;
      map.remove();
      mapInstance.current = null;
    };
    // Mount once; pin updates happen in the effect below.
  }, []);

  useEffect(() => {
    const marker = markerRef.current;
    const map = mapInstance.current;
    if (!marker || !map) return;
    const cur = marker.getLngLat();
    if (Math.abs(cur.lat - lat) < 1e-7 && Math.abs(cur.lng - lon) < 1e-7) return;
    marker.setLngLat([lon, lat]);
    map.easeTo({ center: [lon, lat], duration: 240 });
  }, [lat, lon]);

  return (
    <div
      ref={mapRef}
      className="report-map"
      role="application"
      aria-label={strings.report.mapLabel}
    />
  );
}
