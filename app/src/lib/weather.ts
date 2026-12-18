import { useEffect, useRef, useState } from 'react';
import type { LatLon } from './geo';
import type { IncidentWeather } from './incidentReports';

const RAIN_CHECK_MS = 15 * 60_000;
const RAIN_POLL_MS = 30_000;

/**
 * Open-Meteo (open-meteo.com): free weather for a place and hour, no API key.
 * Recent days come from the forecast API, older days from the archive API.
 */
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const FORECAST_PAST_DAYS = 80;
const TIMEOUT_MS = 10_000;

const WEATHER_CODES: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Freezing fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Heavy freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Heavy freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Light showers',
  81: 'Showers',
  82: 'Violent showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Thunderstorm with heavy hail',
};

export function weatherCodeText(code: number | null | undefined): string {
  if (code === null || code === undefined) return 'unknown';
  return WEATHER_CODES[code] ?? 'unknown';
}

type HourlyResponse = {
  hourly?: {
    time?: string[];
    temperature_2m?: (number | null)[];
    precipitation?: (number | null)[];
    weather_code?: (number | null)[];
    wind_speed_10m?: (number | null)[];
  };
};

export function weatherUrl(lat: number, lon: number, when: Date, now = new Date()): string {
  const day = when.toISOString().slice(0, 10);
  const ageDays = (now.getTime() - when.getTime()) / 86_400_000;
  const base = ageDays > FORECAST_PAST_DAYS ? ARCHIVE_URL : FORECAST_URL;
  const params = new URLSearchParams({
    latitude: lat.toFixed(4),
    longitude: lon.toFixed(4),
    hourly: 'temperature_2m,precipitation,weather_code,wind_speed_10m',
    start_date: day,
    end_date: day,
    timezone: 'GMT',
  });
  return `${base}?${params.toString()}`;
}

export function pickHour(body: HourlyResponse, when: Date): IncidentWeather | null {
  const hourly = body.hourly;
  if (!hourly?.time) return null;
  const hour = `${when.toISOString().slice(0, 13)}:00`;
  const index = hourly.time.indexOf(hour);
  if (index < 0) return null;
  return {
    summary: weatherCodeText(hourly.weather_code?.[index]),
    temperatureC: hourly.temperature_2m?.[index] ?? null,
    precipitationMm: hourly.precipitation?.[index] ?? null,
    windKmh: hourly.wind_speed_10m?.[index] ?? null,
  };
}

export async function weatherAt(
  lat: number,
  lon: number,
  whenIso: string,
  signal?: AbortSignal,
): Promise<IncidentWeather | null> {
  const when = new Date(whenIso);
  if (Number.isNaN(when.getTime())) return null;
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), TIMEOUT_MS);
  signal?.addEventListener('abort', () => controller.abort(), { once: true });
  try {
    const response = await fetch(weatherUrl(lat, lon, when), { signal: controller.signal });
    if (!response.ok) throw new Error(`Weather lookup failed (${response.status})`);
    return pickHour((await response.json()) as HourlyResponse, when);
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** Rain hides hazards under water. Any measurable precipitation this hour counts. */
export function isRainy(weather: IncidentWeather | null): boolean {
  return (weather?.precipitationMm ?? 0) > 0;
}

/**
 * True while it is raining at the point from getPoint. Checks about every 15 minutes
 * in the background and never throws; a failed or slow lookup just leaves the warning off.
 */
export function useRainWarning(getPoint: () => LatLon | null, enabled: boolean): boolean {
  const [raining, setRaining] = useState(false);
  const getPointRef = useRef(getPoint);
  getPointRef.current = getPoint;
  useEffect(() => {
    if (!enabled) return;
    let lastAt = 0;
    const controller = new AbortController();
    const check = () => {
      const point = getPointRef.current();
      const now = Date.now();
      if (!point || (lastAt && now - lastAt < RAIN_CHECK_MS)) return;
      lastAt = now;
      weatherAt(point.lat, point.lon, new Date(now).toISOString(), controller.signal)
        .then((weather) => {
          if (!controller.signal.aborted) setRaining(isRainy(weather));
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setRaining(false);
          lastAt = 0;
        });
    };
    check();
    const timer = window.setInterval(check, RAIN_POLL_MS);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [enabled]);
  return enabled && raining;
}
