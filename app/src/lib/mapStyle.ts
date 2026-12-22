import type { Map as StreetMap, StyleSpecification } from 'maplibre-gl';

const STREETS_URL = 'https://tiles.openfreemap.org/styles/';

/**
 * The street style compares numbers such as the rank of a place that many map features do not have,
 * and each one logs a warning. This gives them a number that fails the comparison, as a missing one does.
 */
export function withNumbers<T>(value: T): T {
  if (Array.isArray(value)) {
    const [op, left, right] = value;
    if (['<', '<=', '>', '>='].includes(op) && Array.isArray(left) && left[0] === 'get' && typeof right === 'number') {
      return [op, ['coalesce', left, op.startsWith('<') ? 1e9 : -1e9], right] as T;
    }
    return value.map(withNumbers) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, withNumbers(inner)])) as T;
  }
  return value;
}

/** Loads the street style on a new map, with nothing drawn for the icons the style names but does not have. */
export function loadStreets(map: StreetMap): void {
  map.on('styleimagemissing', ({ id }) => {
    if (!map.hasImage(id)) map.addImage(id, { width: 1, height: 1, data: new Uint8Array(4) });
  });
  // shortcut: picked when the map is made, so switching the phone to dark shows on the next map
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  map.setStyle(STREETS_URL + (dark ? 'dark' : 'liberty'), {
    transformStyle: (_previous, next): StyleSpecification => ({ ...next, layers: withNumbers(next.layers) }),
  });
}
