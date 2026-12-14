import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

export type DemoState =
  | 'default'
  | 'loading'
  | 'empty'
  | 'error'
  | 'offline'
  | 'ready'
  | 'calibrating'
  | 'watching'
  | 'paused'
  | 'summary'
  | 'driving';

const KNOWN = new Set<string>([
  'loading',
  'empty',
  'error',
  'offline',
  'ready',
  'calibrating',
  'watching',
  'paused',
  'summary',
  'driving',
]);

function useOnline(): boolean {
  const [online, setOnline] = useState(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    sync();
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, []);
  return online;
}

export function useDemoState(fallback: DemoState = 'default'): DemoState {
  const [params] = useSearchParams();
  const online = useOnline();
  return useMemo(() => {
    if (!online) return 'offline';
    if (import.meta.env.DEV) {
      const raw = params.get('state');
      if (raw && KNOWN.has(raw)) return raw as DemoState;
    }
    return fallback;
  }, [params, fallback, online]);
}

/** Real data, not a ?state= preview. Losing the connection must not swap in demo data. */
export function isLive(state: DemoState): boolean {
  return state === 'default' || state === 'offline';
}

export function isLoading(state: DemoState): boolean {
  return state === 'loading';
}

export function isEmpty(state: DemoState): boolean {
  return state === 'empty';
}

export function isError(state: DemoState): boolean {
  return state === 'error';
}

export function isOffline(state: DemoState): boolean {
  return state === 'offline';
}
