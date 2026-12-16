import { DETECTOR_PARAMS, ImuDetector, severityFor } from '../../../../packages/core/detector.ts';
import { GravityEstimator } from '../../../../packages/core/gravity.ts';
import { PARAMS } from '../../../../packages/core/params.ts';
import type { Severity } from '../../data/types';
import { bearingDeg, haversineM, type LatLon } from '../geo';
import { createPrng } from '../prng';
import { CrowdStore, type SimEvent, type SimPass, type StoredHazard } from './crowdStore';
import { makeJolt, type JoltKind } from './signatures';

/**
 * Crowd demo simulator (spec 15.1): simulated vehicles lap a route, feel
 * seeded road features through the real detector and upload each lap as a
 * trip to the in-memory store. Deterministic for a given seed.
 */
type FeatureKind = 'pothole' | 'bump' | 'crack' | 'rock';

type Feature = { id: number; kind: FeatureKind; atM: number; severity: Severity; repaired: boolean };

export type SimVehicleState = { id: number; position: LatLon; speedKmh: number; lap: number };

export type SimLogEntry = { t: number; text: string };

export type SimTally = { rocks: number; bumps: number; newSpots: number; confirmed: number; merged: number; possiblyFixed: number };

export type CrowdSimOptions = { seed: number; vehiclesPerRoute: number; route: LatLon[]; startMs?: number; repairAfterS?: number };

const STEP_S = 0.1;
const SIGNAL_HZ = 100;
const GPS_NOISE_M = 2.5;
const HEADING_NOISE_DEG = 3;
const LOG_MAX = 200;

export class CrowdSim {
  readonly store = new CrowdStore();
  readonly log: SimLogEntry[] = [];
  readonly tally: SimTally = { rocks: 0, bumps: 0, newSpots: 0, confirmed: 0, merged: 0, possiblyFixed: 0 };
  simS = 0;
  private readonly rand: () => number;
  private readonly route: LatLon[];
  private readonly cumulative: number[];
  readonly lengthM: number;
  private readonly features: Feature[] = [];
  private readonly vehicles: {
    id: number; distanceM: number; speedKmh: number; lap: number; events: SimEvent[]; passes: SimPass[]; rock: Feature | null;
  }[] = [];
  private readonly startMs: number;
  private readonly repairAfterS: number;
  private repairDone = false;
  private carry = 0;

  constructor(options: CrowdSimOptions) {
    this.rand = createPrng(options.seed);
    this.route = options.route;
    this.startMs = options.startMs ?? Date.now();
    this.repairAfterS = options.repairAfterS ?? 180;
    this.cumulative = [0];
    for (let i = 1; i < this.route.length; i++) {
      this.cumulative.push(this.cumulative[i - 1]! + haversineM(this.route[i - 1]!, this.route[i]!));
    }
    this.lengthM = this.cumulative[this.cumulative.length - 1] ?? 0;

    // potholes about 1 per 600 m, at least 2; one speed bump; one crack
    const potholes = Math.max(2, Math.round(this.lengthM / 600));
    const severities: Severity[] = ['low', 'medium', 'high'];
    for (let i = 0; i < potholes; i++) {
      this.addFeature('pothole', ((i + 0.3 + this.rand() * 0.4) / potholes) * this.lengthM, severities[i % 3]!);
    }
    this.addFeature('bump', (0.45 + this.rand() * 0.1) * this.lengthM, 'medium');
    this.addFeature('crack', (0.7 + this.rand() * 0.1) * this.lengthM, 'low');

    const count = Math.max(1, options.vehiclesPerRoute);
    for (let i = 0; i < count; i++) {
      this.vehicles.push({
        id: i + 1, distanceM: (i / count) * this.lengthM, speedKmh: 15 + this.rand() * 30, lap: 1, events: [], passes: [], rock: null,
      });
      this.vehicles[i]!.rock = this.maybeRock();
    }
  }

  private addFeature(kind: FeatureKind, atM: number, severity: Severity): Feature {
    const feature = { id: this.features.length + 1, kind, atM, severity, repaired: false };
    this.features.push(feature);
    return feature;
  }

  /** a one-off rock on about 15% of laps; it must never confirm */
  private maybeRock(): Feature | null {
    if (this.rand() >= 0.15) return null;
    return { id: -1, kind: 'rock', atM: this.rand() * this.lengthM, severity: 'medium', repaired: false };
  }

  private gauss(): number {
    const u = Math.max(1e-9, this.rand());
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rand());
  }

  pointAt(distanceM: number): LatLon {
    const d = ((distanceM % this.lengthM) + this.lengthM) % this.lengthM;
    let i = 1;
    while (i < this.cumulative.length - 1 && this.cumulative[i]! < d) i++;
    const a = this.route[i - 1]!;
    const b = this.route[i]!;
    const span = this.cumulative[i]! - this.cumulative[i - 1]!;
    const f = span > 0 ? (d - this.cumulative[i - 1]!) / span : 0;
    return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f };
  }

  private headingAt(distanceM: number): number {
    return bearingDeg(this.pointAt(distanceM - 2), this.pointAt(distanceM + 2));
  }

  private noisy(point: LatLon): LatLon {
    const metersPerDegLat = 111_320;
    return {
      lat: point.lat + (this.gauss() * GPS_NOISE_M) / metersPerDegLat,
      lon: point.lon + (this.gauss() * GPS_NOISE_M) / (metersPerDegLat * Math.cos((point.lat * Math.PI) / 180)),
    };
  }

  /** Runs a synthetic jolt through the phone detector and returns its features and window. */
  private feel(kind: JoltKind, speedKmh: number, severity: Severity) {
    const jolt = makeJolt(kind, this.rand, { severity, speedKmh });
    const gravity = new GravityEstimator();
    gravity.setGravity([0, 0, 1]);
    const detector = new ImuDetector({}, 0, gravity);
    let event = null;
    for (let i = 0; i <= 2 * SIGNAL_HZ && !event; i++) {
      const t = i / SIGNAL_HZ;
      event = detector.push({ t, a: [0, 0, 1 + jolt.at(t - 1) + this.gauss() * 0.01], w: [0, 0, 0], speedKmh });
    }
    return event ?? detector.flush();
  }

  private say(text: string): void {
    this.log.unshift({ t: this.simS, text });
    if (this.log.length > LOG_MAX) this.log.length = LOG_MAX;
  }

  private nowMs(): number {
    return this.startMs + this.simS * 1000;
  }

  private passFeature(vehicle: (typeof this.vehicles)[number], feature: Feature): void {
    const tripId = `sim-${vehicle.id}-${vehicle.lap}`;
    const truth = this.pointAt(feature.atM);
    const at = this.noisy(truth);
    const heading = (this.headingAt(feature.atM) + this.gauss() * HEADING_NOISE_DEG + 360) % 360;
    const base = { deviceId: vehicle.id, tripId, lat: at.lat, lon: at.lon, heading, recordedAtMs: this.nowMs() };
    let jolted = false;

    if (feature.kind === 'pothole' || feature.kind === 'rock' || feature.kind === 'bump') {
      const drivenOver = feature.kind !== 'pothole' || this.rand() < 0.85;
      const seen = feature.kind === 'pothole' && !feature.repaired && this.rand() < 0.7;
      const conf = Math.min(1, Math.max(0, 0.62 + this.gauss() * 0.1));
      const live = !feature.repaired && drivenOver;
      const event = live ? this.feel(feature.kind === 'rock' ? 'rock' : feature.kind, vehicle.speedKmh, feature.severity) : null;
      if (event) {
        jolted = true;
        if (feature.kind === 'rock') this.tally.rocks += 1;
        if (feature.kind === 'bump') this.tally.bumps += 1;
        vehicle.events.push({
          ...base, kind: seen ? 'paired' : 'imu', category: 'pothole', shape: event.shape, severityScore: event.severityScore,
          window: Array.from(event.window.dev), modelClass: seen ? 'pothole' : null, modelConf: seen ? conf : null,
        });
      } else if (seen) {
        vehicle.events.push({ ...base, kind: 'camera', category: 'pothole', shape: null, severityScore: null, window: null, modelClass: 'pothole', modelConf: conf });
      }
    } else if (this.rand() < 0.6) {
      const conf = Math.min(1, Math.max(0, 0.55 + this.gauss() * 0.1));
      jolted = true;
      vehicle.events.push({ ...base, kind: 'camera', category: 'crack', shape: null, severityScore: null, window: null, modelClass: 'crack', modelConf: conf });
    }

    // a weak false detection at a random spot now and then
    if (this.rand() < 0.02) {
      const spot = this.noisy(this.pointAt(this.rand() * this.lengthM));
      vehicle.events.push({
        ...base, ...spot, kind: 'camera', category: 'pothole', shape: null, severityScore: null, window: null,
        modelClass: 'pothole', modelConf: 0.25 + this.rand() * 0.14,
      });
    }

    // passes over hazards the map already shows, so repairs can be noticed
    for (const hazard of this.store.hazards) {
      if ((hazard.status === 'confirmed' || hazard.status === 'possibly_fixed') && haversineM(hazard, truth) <= PARAMS.clusterRadiusM) {
        vehicle.passes.push({ hazardId: hazard.id, deviceId: vehicle.id, tripId, passedAtMs: this.nowMs(), hit: jolted });
      }
    }
  }

  private upload(vehicle: (typeof this.vehicles)[number]): void {
    const result = this.store.ingest(vehicle.events, vehicle.passes, this.nowMs());
    const rocks = vehicle.events.filter((e) => e.shape === 'spike').length;
    for (const id of result.newHazards) {
      this.tally.newSpots += 1;
      this.say(`Vehicle ${vehicle.id}: new spot waiting for more trips (#${id})`);
    }
    if (rocks) this.say(`Vehicle ${vehicle.id}: rock, 1 trip, not confirmed`);
    for (const m of result.merged) {
      this.tally.merged += 1;
      this.say(`Merged 2 spots that GPS noise had split (#${m.gone} into #${m.kept})`);
    }
    for (const id of result.confirmed) {
      this.tally.confirmed += 1;
      const hazard = this.store.hazards.find((h) => h.id === id);
      this.say(`${hazard?.category === 'crack' ? 'Crack' : 'Pothole'} #${id} confirmed`);
    }
    for (const id of result.possiblyFixed) {
      this.tally.possiblyFixed += 1;
      this.say(`#${id}: 5 clean passes, the map now calls it possibly fixed`);
    }
    for (const id of result.revived) this.say(`#${id} jolted again, so it is confirmed again`);
    vehicle.events = [];
    vehicle.passes = [];
  }

  /** Repairs a pothole that still jolts, preferring one the map already shows as confirmed. */
  repairNow(): void {
    const open = this.features.filter((f) => f.kind === 'pothole' && !f.repaired);
    const onMap = open.find((f) => this.store.hazards.some(
      (h) => h.status === 'confirmed' && haversineM(h, this.pointAt(f.atM)) <= PARAMS.clusterRadiusM,
    ));
    const pothole = onMap ?? open[0];
    if (!pothole) return;
    pothole.repaired = true;
    this.repairDone = true;
    this.say(
      `Crew repaired a pothole; after 5 clean passes from 5 vehicles the map should call it possibly fixed${
        this.vehicles.length < PARAMS.cleanPassesToPossiblyFixed ? ' (raise vehicles to 5 or more to see it)' : ''
      }`,
    );
  }

  /** Advances the simulation by simulated seconds, in fixed steps so a seed always gives the same run. */
  advance(seconds: number): void {
    this.carry += seconds;
    while (this.carry >= STEP_S) {
      this.carry -= STEP_S;
      this.step();
    }
  }

  private step(): void {
    this.simS += STEP_S;
    if (!this.repairDone && this.simS >= this.repairAfterS) this.repairNow();
    for (const vehicle of this.vehicles) {
      vehicle.speedKmh = Math.min(45, Math.max(15, vehicle.speedKmh + this.gauss() * 0.6));
      const before = vehicle.distanceM;
      const after = before + (vehicle.speedKmh / 3.6) * STEP_S;
      const lapStart = Math.floor(before / this.lengthM) * this.lengthM;
      for (const feature of [...this.features, ...(vehicle.rock ? [vehicle.rock] : [])]) {
        const at = lapStart + feature.atM;
        if ((before < at && after >= at) || (before < at + this.lengthM && after >= at + this.lengthM)) {
          this.passFeature(vehicle, feature);
        }
      }
      vehicle.distanceM = after;
      if (Math.floor(after / this.lengthM) > Math.floor(before / this.lengthM)) {
        // each lap is a new trip
        this.upload(vehicle);
        vehicle.lap += 1;
        vehicle.rock = this.maybeRock();
      }
    }
  }

  get vehicleStates(): SimVehicleState[] {
    return this.vehicles.map((v) => ({ id: v.id, position: this.pointAt(v.distanceM), speedKmh: v.speedKmh, lap: v.lap }));
  }

  get hazards(): StoredHazard[] {
    return this.store.hazards;
  }
}

export function hazardSeverity(hazard: StoredHazard): Severity {
  return hazard.severityScore === null ? 'low' : severityFor(DETECTOR_PARAMS, hazard.severityScore);
}
