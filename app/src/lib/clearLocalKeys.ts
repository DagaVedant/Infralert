/** Kept by Delete my data, because they say nothing about where the person has been. */
const KEEP = new Set(['infralert.settings', 'infralert.onboarding.done']);

/**
 * Removes everything the app has saved in this browser's key storage. It works by prefix, so a
 * new kind of saved data is covered without being added to a list.
 */
export function clearLocalKeys(): void {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  for (const key of keys) if (key?.startsWith('infralert.') && !KEEP.has(key)) localStorage.removeItem(key);
}
