/** Which install steps this browser needs, or null when there is nothing to offer. */
export function installHint(userAgent: string, installed: boolean): 'ios' | 'android' | null {
  if (installed) return null;
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'ios';
  return /Android/.test(userAgent) ? 'android' : null;
}

/** Opened from the home screen, or inside the Android app. */
export function isInstalled(): boolean {
  const native = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  return Boolean(
    native?.isNativePlatform?.() ||
      (navigator as { standalone?: boolean }).standalone ||
      window.matchMedia?.('(display-mode: standalone)').matches,
  );
}

/** The install steps to show in place of the app. Legal pages stay readable in any browser. */
export function installGate(pathname: string): 'ios' | 'android' | null {
  if (/^\/settings\/(privacy|terms|licenses)/.test(pathname)) return null;
  return installHint(navigator.userAgent, isInstalled());
}
