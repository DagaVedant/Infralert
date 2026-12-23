// screens with nothing typed or recording, so a reload loses nothing
const SAFE = ['/map', '/list', '/reports', '/settings', '/onboarding'];
const JUST_OPENED_MS = 10_000;

export function canReload(pathname: string, openForMs: number, hidden: boolean): boolean {
  // a reload would end a drive, even one started right after opening
  if (pathname === '/drive') return false;
  if (openForMs < JUST_OPENED_MS) return true;
  return hidden && SAFE.includes(pathname);
}

/** Installed apps stay open for days, so they look for a new version on every return and reload into it. */
export function startAppUpdates(): void {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  // the first install takes control too, and that is not an update
  let updating = Boolean(sw.controller);
  let waiting = false;
  const apply = () => {
    if (waiting && canReload(location.pathname, performance.now(), document.hidden)) location.reload();
  };
  sw.addEventListener('controllerchange', () => {
    waiting = updating;
    updating = true;
    apply();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) apply();
    else void sw.getRegistration().then((r) => r?.update()).catch(() => undefined);
  });
}
