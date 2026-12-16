import { useEffect, useState } from 'react';

/** Real permission states shown in Settings. */
export type PermissionState = 'allowed' | 'off' | 'not_asked';

export type PermissionStates = {
  camera: PermissionState;
  motion: PermissionState;
  location: PermissionState;
  wake_lock: PermissionState;
};

function fromBrowser(state: string | undefined): PermissionState {
  if (state === 'granted') return 'allowed';
  if (state === 'denied') return 'off';
  return 'not_asked';
}

async function query(name: string): Promise<PermissionState> {
  try {
    const status = await navigator.permissions?.query({ name: name as PermissionName });
    return fromBrowser(status?.state);
  } catch {
    // Safari does not know every permission name
    return 'not_asked';
  }
}

function motionState(): PermissionState {
  if (typeof DeviceMotionEvent === 'undefined') return 'off';
  // iOS asks when drive mode starts; other browsers allow motion without asking
  const needsAsk = typeof (DeviceMotionEvent as unknown as { requestPermission?: unknown }).requestPermission === 'function';
  return needsAsk ? 'not_asked' : 'allowed';
}

export async function readPermissionStates(): Promise<PermissionStates> {
  const [camera, location] = await Promise.all([query('camera'), query('geolocation')]);
  return {
    camera,
    location,
    motion: motionState(),
    wake_lock: typeof navigator !== 'undefined' && 'wakeLock' in navigator ? 'allowed' : 'off',
  };
}

export function usePermissionStates(enabled: boolean): PermissionStates | null {
  const [states, setStates] = useState<PermissionStates | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const refresh = () => {
      void readPermissionStates().then((next) => {
        if (active) setStates(next);
      });
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);
  return states;
}
