import {
  chooseMergeWinner,
  distanceMeters,
  isTwinHazard,
  nearestAttachableHazard,
  type ClusterHazard,
} from '../../../../packages/core/cluster.ts';
import { distanceWindow, dtwSimilarity } from '../../../../packages/core/dtw.ts';
import { cameraAgrees } from '../../../../packages/core/hazard.ts';
import { PARAMS } from '../../../../packages/core/params.ts';
import { calculateScore } from '../../../../packages/core/score.ts';

/**
 * The crowd demo's in-memory backend (spec 15.2). It follows the ingest and
 * recompute rules of the Supabase functions, using the same packages/core
 * clustering, DTW and scoring code, so the demo shows what the real server
 * would do. It never touches real data.
 */
export type SimCategory = 'pothole' | 'crack';
export type SimShape = 'pothole' | 'bump' | 'spike';
export type SimStatus = 'candidate' | 'confirmed' | 'possibly_fixed';

export type SimEvent = {
  deviceId: number;
  tripId: string;
  kind: 'paired' | 'imu' | 'camera';
  category: SimCategory;
  lat: number;
  lon: number;
  heading: number | null;
  recordedAtMs: number;
  shape: SimShape | null;
  severityScore: number | null;
  window: number[] | null;
  speedKmh: number;
  modelClass: SimCategory | null;
  modelConf: number | null;
};

export type SimPass = { hazardId: number; deviceId: number; tripId: string; passedAtMs: number; hit: boolean };

export type StoredHazard = {
  id: number;
  category: SimCategory;
  lat: number;
  lon: number;
  heading: number | null;
  status: SimStatus;
  score: number;
  parts: { model: number; crowd: number; shape: number; recency: number };
  trips: number;
  devices: number;
  hits: number;
  severityScore: number | null;
  firstSeenMs: number;
  lastSeenMs: number;
  events: SimEvent[];
};

export type IngestOutcome = {
  newHazards: number[];
  confirmed: number[];
  merged: { kept: number; gone: number }[];
  possiblyFixed: number[];
  revived: number[];
  bumpsLogged: number;
};

const DTW_EVENT_CAP = 16;
const MODEL_GATE = PARAMS.modelConfidenceGate;

const mean = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0);

function qualifies(hazard: StoredHazard, e: SimEvent): boolean {
  if (hazard.category === 'pothole') return e.kind === 'paired' || (e.kind === 'imu' && e.shape === 'pothole');
  return (e.kind === 'camera' || e.kind === 'paired') && e.modelClass === 'crack' && (e.modelConf ?? 0) >= MODEL_GATE;
}

export class CrowdStore {
  hazards: StoredHazard[] = [];
  passes: SimPass[] = [];
  private nextId = 1;

  private asCluster(h: StoredHazard): ClusterHazard {
    return { id: h.id, category: h.category, heading: h.heading, status: h.status, lastSeenMs: h.lastSeenMs, lat: h.lat, lon: h.lon };
  }

  private byId(id: number) {
    return this.hazards.find((h) => h.id === id);
  }

  /** recompute_hazard, in TypeScript. Returns true when the hazard just became confirmed. */
  private recompute(hazard: StoredHazard, nowMs: number): boolean {
    const events = hazard.events;
    const weight = (e: SimEvent) => (e.kind === 'camera' ? 1 : 2);
    const totalWeight = events.reduce((s, e) => s + weight(e), 0);
    hazard.lat = events.reduce((s, e) => s + e.lat * weight(e), 0) / totalWeight;
    hazard.lon = events.reduce((s, e) => s + e.lon * weight(e), 0) / totalWeight;
    const headings = events.filter((e) => e.heading !== null).map((e) => (e.heading! * Math.PI) / 180);
    hazard.heading = headings.length
      ? ((Math.atan2(mean(headings.map(Math.sin)), mean(headings.map(Math.cos))) * 180) / Math.PI + 360) % 360
      : null;
    hazard.firstSeenMs = Math.min(...events.map((e) => e.recordedAtMs));
    hazard.lastSeenMs = Math.max(...events.map((e) => e.recordedAtMs));
    hazard.hits = events.length;

    const trips = new Map<string, { device: number; weight: number }>();
    for (const e of events.filter((x) => qualifies(hazard, x))) {
      const key = `${e.deviceId}:${e.tripId}`;
      const w = e.kind === 'camera' ? 0.5 : 1;
      trips.set(key, { device: e.deviceId, weight: Math.max(trips.get(key)?.weight ?? 0, w) });
    }
    hazard.trips = trips.size;
    hazard.devices = new Set([...trips.values()].map((t) => t.device)).size;
    const weightedTrips = [...trips.values()].reduce((s, t) => s + t.weight, 0);

    const imuEvents = events.filter((e) => e.kind !== 'camera');
    const potholeShaped = imuEvents.filter((e) => e.shape === 'pothole');
    const potholeShapeDevices = new Set(potholeShaped.map((e) => e.deviceId)).size;
    const shapeShare = imuEvents.length ? potholeShaped.length / imuEvents.length : 0;
    let shape: number;
    if (hazard.category === 'pothole') {
      const windows = potholeShaped
        .filter((e) => e.window)
        .slice(-DTW_EVENT_CAP)
        .flatMap((e) => {
          const onDistance = distanceWindow(e.window!, e.speedKmh);
          return onDistance ? [{ ...e, window: onDistance }] : [];
        });
      const similarities: number[] = [];
      for (let i = 0; i < windows.length; i++) {
        for (let j = i + 1; j < windows.length; j++) {
          if (distanceMeters(windows[i]!, windows[j]!) <= PARAMS.clusterRadiusM) {
            similarities.push(dtwSimilarity(windows[i]!.window, windows[j]!.window));
          }
        }
      }
      shape = 0.6 * mean(similarities) + 0.4 * shapeShare;
    } else {
      const cameraPasses = this.passes.filter((p) => p.hazardId === hazard.id);
      const seen = cameraPasses.filter((p) => events.some((e) => e.deviceId === p.deviceId && e.tripId === p.tripId && e.modelClass === 'crack' && (e.modelConf ?? 0) >= MODEL_GATE));
      shape = cameraPasses.length ? seen.length / cameraPasses.length : 0;
    }

    // every simulated car has its camera on
    const detections = events.filter((e) => e.modelClass === hazard.category && (e.modelConf ?? 0) >= MODEL_GATE);
    const agrees = hazard.category === 'pothole'
      ? cameraAgrees(detections, [...events, ...this.passes.filter((p) => p.hazardId === hazard.id)])
      : detections.length > 0;
    const model = agrees ? Math.max(...detections.map((e) => e.modelConf!)) : 0;
    const result = calculateScore({
      model,
      weightedTrips,
      shape,
      newestHitAgeMs: nowMs - hazard.lastSeenMs,
      hasClassDetection: agrees,
      distinctDevices: hazard.devices,
      potholeShapeDevices,
      category: hazard.category,
    });
    hazard.score = Math.min(1, Math.max(0, result.score));
    hazard.parts = result.parts;
    const scores = potholeShaped.map((e) => e.severityScore).filter((s): s is number => s !== null);
    hazard.severityScore = scores.length ? mean(scores) : null;
    if (result.confirmed && hazard.status === 'candidate') {
      hazard.status = 'confirmed';
      return true;
    }
    return false;
  }

  /** One trip upload: events, then passes, then clean-pass and twin checks, like the ingest function. */
  ingest(events: SimEvent[], passes: SimPass[], nowMs: number): IngestOutcome {
    const outcome: IngestOutcome = { newHazards: [], confirmed: [], merged: [], possiblyFixed: [], revived: [], bumpsLogged: 0 };
    const touched = new Set<number>();
    for (const event of events) {
      if (event.shape === 'bump') {
        outcome.bumpsLogged += 1;
        continue;
      }
      const target = nearestAttachableHazard(
        { ...event, shape: event.shape ?? undefined },
        this.hazards.map((h) => this.asCluster(h)),
        nowMs,
      );
      let hazard = target ? this.byId(target.id)! : undefined;
      if (!hazard) {
        hazard = {
          id: this.nextId++, category: event.category, lat: event.lat, lon: event.lon, heading: event.heading,
          status: 'candidate', score: 0, parts: { model: 0, crowd: 0, shape: 0, recency: 0 }, trips: 0, devices: 0,
          hits: 0, severityScore: null, firstSeenMs: event.recordedAtMs, lastSeenMs: event.recordedAtMs, events: [],
        };
        this.hazards.push(hazard);
        outcome.newHazards.push(hazard.id);
      }
      hazard.events.push(event);
      touched.add(hazard.id);
      if (this.recompute(hazard, nowMs)) outcome.confirmed.push(hazard.id);
      // a possibly fixed hazard that jolts again is confirmed again
      if (hazard.status === 'possibly_fixed' && qualifies(hazard, event)) {
        hazard.status = 'confirmed';
        this.passes = this.passes.filter((p) => p.hazardId !== hazard!.id);
        outcome.revived.push(hazard.id);
      }
    }

    for (const pass of passes) {
      this.passes = this.passes.filter((p) => !(p.hazardId === pass.hazardId && p.deviceId === pass.deviceId && p.tripId === pass.tripId));
      this.passes.push(pass);
      touched.add(pass.hazardId);
    }

    for (const id of touched) {
      const hazard = this.byId(id);
      if (!hazard) continue;
      const recent = this.passes
        .filter((p) => p.hazardId === id)
        .sort((a, b) => b.passedAtMs - a.passedAtMs)
        .slice(0, PARAMS.cleanPassesToPossiblyFixed);
      if (
        hazard.status === 'confirmed' &&
        recent.length === PARAMS.cleanPassesToPossiblyFixed &&
        new Set(recent.map((p) => p.deviceId)).size === PARAMS.cleanPassesToPossiblyFixed &&
        recent.every((p) => !p.hit)
      ) {
        hazard.status = 'possibly_fixed';
        outcome.possiblyFixed.push(id);
      }
      this.mergeTwins(hazard, nowMs, outcome);
    }
    return outcome;
  }

  private mergeTwins(start: StoredHazard, nowMs: number, outcome: IngestOutcome): void {
    let current: StoredHazard | undefined = start;
    while (current && this.hazards.includes(current)) {
      const here: StoredHazard = current;
      const twin = this.hazards
        .filter((other) => isTwinHazard(this.asCluster(here), this.asCluster(other)))
        .sort((a, b) => a.id - b.id)[0];
      if (!twin) return;
      const keptId = chooseMergeWinner(this.asCluster(here), this.asCluster(twin)).id;
      const kept = keptId === here.id ? here : twin;
      const gone = kept === here ? twin : here;
      kept.events.push(...gone.events);
      this.passes = this.passes.map((p) => (p.hazardId === gone.id ? { ...p, hazardId: kept.id } : p));
      this.hazards = this.hazards.filter((h) => h !== gone);
      if (this.recompute(kept, nowMs)) outcome.confirmed.push(kept.id);
      outcome.merged.push({ kept: kept.id, gone: gone.id });
      current = kept;
    }
  }
}
