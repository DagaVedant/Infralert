import { useMemo } from 'react';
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

export function useDemoState(fallback: DemoState = 'default'): DemoState {
  const [params] = useSearchParams();
  return useMemo(() => {
    const raw = params.get('state');
    if (raw && KNOWN.has(raw)) return raw as DemoState;
    return fallback;
  }, [params, fallback]);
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
