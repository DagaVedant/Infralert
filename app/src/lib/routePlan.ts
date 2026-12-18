import { haversineM, type LatLon } from './geo';

/**
 * Crew route order (spec 30.8): nearest neighbour from the start, then 2-opt
 * passes until no swap shortens the open path. A local heuristic, no service.
 * Without a start point the route begins at the first stop.
 */
export type RoutePlan = {
  /** indices into stops, in visiting order */
  order: number[];
  lengthM: number;
};

export function planRoute(stops: LatLon[], start: LatLon | null = null): RoutePlan {
  const nodes = start ? [start, ...stops] : stops;
  const offset = start ? 1 : 0;
  const n = nodes.length;
  if (n === 0) return { order: [], lengthM: 0 };

  const d = (a: number, b: number) => haversineM(nodes[a]!, nodes[b]!);
  const visited = new Array<boolean>(n).fill(false);
  const path = [0];
  visited[0] = true;
  while (path.length < n) {
    const last = path[path.length - 1]!;
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && (best === -1 || d(last, i) < d(last, best))) best = i;
    }
    visited[best] = true;
    path.push(best);
  }

  // Node 0 stays first. Reversing path[i..j] swaps the two edges around it.
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const before = (d(path[i - 1]!, path[i]!) + (j < n - 1 ? d(path[j]!, path[j + 1]!) : 0));
        const after = (d(path[i - 1]!, path[j]!) + (j < n - 1 ? d(path[i]!, path[j + 1]!) : 0));
        if (after < before - 1e-6) {
          for (let a = i, b = j; a < b; a++, b--) [path[a], path[b]] = [path[b]!, path[a]!];
          improved = true;
        }
      }
    }
  }

  let lengthM = 0;
  for (let k = 1; k < n; k++) lengthM += d(path[k - 1]!, path[k]!);
  return { order: path.slice(offset).map((node) => node - offset), lengthM };
}
