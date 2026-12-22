export const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)';

/** Plays an animation, or does nothing when the person asked for less motion. */
export function play(el: Element, frames: PropertyIndexedKeyframes, options: KeyframeAnimationOptions): Animation | null {
  if (!el.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null;
  return el.animate(frames, { easing: EASE, ...options });
}

const TABS = new Set(['/map', '/list', '/drive', '/report', '/reports', '/settings']);

export type Move = 'tab' | 'forward' | 'back' | 'none';

/** Which way a screen change goes, so its content can come from that side. */
export function moveBetween(from: string, to: string, popped: boolean, swiped: boolean): Move {
  // the phone already slid the screen in under the finger
  if (popped && swiped) return 'none';
  if (TABS.has(to)) return TABS.has(from) ? 'tab' : 'back';
  return popped ? 'back' : 'forward';
}
