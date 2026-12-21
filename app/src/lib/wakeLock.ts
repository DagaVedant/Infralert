type Lock = { release(): Promise<void> };
type LockApi = { request(type: 'screen'): Promise<Lock> };

/**
 * Keeps the screen on until the returned function is called. The browser drops the lock whenever the
 * app is hidden, so it is taken again each time the app comes back. Rejects when the phone has no
 * wake lock or refuses it.
 */
export async function keepScreenOn(): Promise<() => void> {
  const api = (navigator as Navigator & { wakeLock?: LockApi }).wakeLock;
  if (!api) throw new Error('No screen wake lock');
  let lock = await api.request('screen');
  let on = true;
  const drop = (old: Lock) => void old.release().catch(() => undefined);
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    api.request('screen').then((next) => {
      if (!on) return drop(next);
      drop(lock);
      lock = next;
    }).catch(() => undefined);
  };
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    on = false;
    document.removeEventListener('visibilitychange', onVisible);
    drop(lock);
  };
}
