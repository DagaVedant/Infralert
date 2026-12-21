import { useEffect, useState } from 'react';

/** Settings kept on this phone. Every screen reads them through here. */
export type DistanceUnit = 'metric' | 'imperial';
export type Language = 'en' | 'es';

/** BCP 47 tags for speech, directions and the document language. */
export const LANGUAGE_TAG: Record<Language, string> = { en: 'en-US', es: 'es-ES' };

export type AppSettings = {
  spokenAlerts: boolean;
  distanceUnit: DistanceUnit;
  language: Language;
  /** phone mount height for projecting camera detections (spec 9.3) */
  mountHeightCm: number;
  /** camera vertical field of view (spec 9.3) */
  cameraFovDeg: number;
  /** storage cap for replay recordings */
  replayCapMb: number;
  /** send a photo with each camera detection, blurred outside the hazard on this phone (issue #6) */
  sharePhotos: boolean;
  /** Skip requesting the camera during a drive; motion and location still operate independently. */
  pocketMode: boolean;
  /** Listen during a drive for "pothole" and spoken questions, on this phone only (issues #61, #71). */
  voiceMarking: boolean;
};

export const DEFAULT_SETTINGS: AppSettings = {
  spokenAlerts: true,
  distanceUnit: 'metric',
  language: 'en',
  mountHeightCm: 120,
  cameraFovDeg: 60,
  replayCapMb: 200,
  sharePhotos: false,
  pocketMode: false,
  voiceMarking: false,
};

export const SETTING_LIMITS = {
  mountHeightCm: { min: 60, max: 250, step: 10 },
  cameraFovDeg: { min: 40, max: 100, step: 5 },
} as const;

export const REPLAY_CAP_OPTIONS = [100, 200, 500] as const;

const KEY = 'infralert.settings';
export const SETTINGS_CHANGED = 'infralert:settings-changed';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function sanitize(raw: Partial<AppSettings>): AppSettings {
  const s = { ...DEFAULT_SETTINGS };
  if (typeof raw.spokenAlerts === 'boolean') s.spokenAlerts = raw.spokenAlerts;
  if (typeof raw.sharePhotos === 'boolean') s.sharePhotos = raw.sharePhotos;
  if (typeof raw.pocketMode === 'boolean') s.pocketMode = raw.pocketMode;
  if (typeof raw.voiceMarking === 'boolean') s.voiceMarking = raw.voiceMarking;
  if (raw.distanceUnit === 'metric' || raw.distanceUnit === 'imperial') s.distanceUnit = raw.distanceUnit;
  if (raw.language === 'en' || raw.language === 'es') s.language = raw.language;
  if (typeof raw.mountHeightCm === 'number' && Number.isFinite(raw.mountHeightCm)) {
    s.mountHeightCm = clamp(raw.mountHeightCm, SETTING_LIMITS.mountHeightCm.min, SETTING_LIMITS.mountHeightCm.max);
  }
  if (typeof raw.cameraFovDeg === 'number' && Number.isFinite(raw.cameraFovDeg)) {
    s.cameraFovDeg = clamp(raw.cameraFovDeg, SETTING_LIMITS.cameraFovDeg.min, SETTING_LIMITS.cameraFovDeg.max);
  }
  if ((REPLAY_CAP_OPTIONS as readonly number[]).includes(raw.replayCapMb as number)) s.replayCapMb = raw.replayCapMb!;
  return s;
}

export function getSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitize(JSON.parse(raw) as Partial<AppSettings>) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch: Partial<AppSettings>): AppSettings {
  const next = sanitize({ ...getSettings(), ...patch });
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // private mode: the change lasts until the page closes
  }
  window.dispatchEvent(new Event(SETTINGS_CHANGED));
  return next;
}

export function useSettings(): [AppSettings, (patch: Partial<AppSettings>) => void] {
  const [settings, setSettings] = useState(getSettings);
  useEffect(() => {
    const refresh = () => setSettings(getSettings());
    window.addEventListener(SETTINGS_CHANGED, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(SETTINGS_CHANGED, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  return [settings, (patch) => setSettings(saveSettings(patch))];
}
