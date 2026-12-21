// Simulations for Tests 2 to 5 of the write-up (issue #190). Fixed seeds, scored by the
// same code as the server. Run: node scripts/writeup-sims.ts
// These are simulated roads and jolts, not measurements from a real car.
import { distanceWindow, dtwSimilarity } from "../packages/core/dtw.ts";
import { summarizeHazard, type EvidenceEvent } from "../packages/core/hazard.ts";

type Rand = () => number;

function prng(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (r: Rand, lo: number, hi: number) => lo + r() * (hi - lo);
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const percent = (n: number, of: number) => `${((100 * n) / of).toFixed(1)}%`;

/** A spot's own shape over distance: a few lobes, so two different holes differ. */
type Spot = { at: number; width: number; g: number }[];

const makeSpot = (r: Rand): Spot => [
  { at: 0, width: between(r, 0.3, 1.2), g: -between(r, 0.4, 0.9) },
  { at: between(r, 0.4, 1.5), width: between(r, 0.2, 1.0), g: between(r, 0.3, 1.0) },
  { at: between(r, 1.6, 2.8), width: between(r, 0.2, 0.8), g: between(r, -0.4, 0.4) },
];

/** The 2 s the phone records around the trigger when driving over a spot. */
function record(spot: Spot, speedKmh: number, r: Rand): number[] {
  const scale = Math.sqrt(speedKmh / 30);
  const offsetM = between(r, -0.15, 0.15);
  return Array.from({ length: 101 }, (_, i) => {
    const d = ((i - 50) / 50) * (speedKmh / 3.6) + offsetM;
    const g = spot.reduce((sum, l) => sum + (d >= l.at && d < l.at + l.width ? l.g : 0), 0);
    return g * scale + between(r, -0.06, 0.06);
  });
}

type Road = { kind: "pothole" | "manhole" | "bump" | "rock"; spot: Spot };
type Rates = { camera: number; fooled: number };

let ids = 0;
/** One car passing a spot with the camera on. */
function pass(road: Road, rates: Rates, r: Rand, device: number): EvidenceEvent | null {
  const speedKmh = between(r, 15, 60);
  const shape = road.kind === "bump" ? "bump" as const : road.kind === "rock" ? "spike" as const : "pothole" as const;
  const felt = road.kind === "rock" ? r() < 0.1 : r() < 0.8;
  const seen = r() < (road.kind === "pothole" ? rates.camera : rates.fooled);
  if (!felt && !seen) return null;
  const now = 0;
  return {
    deviceId: `d${device}`,
    tripId: `t${ids++}`,
    kind: felt && seen ? "paired" : felt ? "imu" : "camera",
    shape: felt ? shape : null,
    modelClass: seen ? "pothole" : null,
    modelConf: seen ? between(r, 0.45, 0.9) : null,
    lowAccuracy: false,
    recordedAtMs: now,
    receivedAtMs: now + 1,
    deviceCreatedAtMs: -10 * 24 * 60 * 60 * 1000,
    severityScore: null,
    vehicleType: "sedan",
    imuWindow: felt ? record(road.spot, speedKmh, r) : null,
    speedKmh: felt ? speedKmh : null,
    cameraActive: true,
    lane: null,
  };
}

/** Drive up to `trips` cars over a spot. Returns the trip that confirmed it, or null. */
function drive(road: Road, trips: number, rates: Rates, r: Rand): { confirmedAt: number | null; jolts: number } {
  const events: EvidenceEvent[] = [];
  const quiet: { deviceId: string; tripId: string; passedAtMs: number; hit: boolean; imuActive: boolean; cameraActive: boolean }[] = [];
  let jolts = 0;
  for (let i = 0; i < trips; i++) {
    const event = pass(road, rates, r, i);
    if (!event) {
      quiet.push({ deviceId: `d${i}`, tripId: `t${ids++}`, passedAtMs: 0, hit: false, imuActive: true, cameraActive: true });
      continue;
    }
    events.push(event);
    if (event.shape) jolts++;
    const summary = summarizeHazard(
      { id: 1, category: "pothole", status: "candidate", statusChangedAtMs: 0, events, passes: quiet },
      1000,
    );
    if (summary.status === "confirmed") return { confirmedAt: i + 1, jolts };
  }
  return { confirmedAt: null, jolts };
}

const rates: Rates = { camera: 0.3, fooled: 0.01 };

// Test 2: a map with one pin per jolt against confirmed hazards, on the same drives.
{
  const r = prng(2);
  const mix = [["pothole", 100], ["manhole", 100], ["bump", 60], ["rock", 100]] as const;
  let pins = 0, falsePins = 0, confirmed = 0, falseConfirmed = 0;
  for (const [kind, count] of mix) {
    for (let n = 0; n < count; n++) {
      const road = { kind, spot: makeSpot(r) };
      let jolts = 0;
      for (let i = 0; i < 20; i++) if (pass(road, rates, r, i)?.shape) jolts++;
      const result = drive(road, 20, rates, r);
      pins += jolts;
      if (result.confirmedAt) confirmed++;
      if (kind !== "pothole") {
        falsePins += jolts;
        if (result.confirmedAt) falseConfirmed++;
      }
    }
  }
  console.log("Test 2: 100 potholes, 100 manholes, 60 bumps, 100 rock hits, 20 trips each");
  console.log(`  pin per jolt: ${pins} pins, ${percent(falsePins, pins)} false`);
  console.log(`  confirmed by the rules: ${confirmed} hazards, ${percent(falseConfirmed, confirmed)} false`);
}

// Test 3: trips needed to confirm a real pothole.
console.log("Test 3: trips to confirm a real pothole (200 potholes, up to 60 trips)");
for (const camera of [0.13, 0.3, 0.6]) {
  const r = prng(3);
  const at = Array.from({ length: 200 }, () =>
    drive({ kind: "pothole", spot: makeSpot(r) }, 60, { ...rates, camera }, r).confirmedAt ?? Infinity);
  console.log(`  camera sees it on ${100 * camera}% of trips: median ${median(at)}, ` +
    `${percent(at.filter((t) => t <= 20).length, at.length)} confirmed within 20`);
}

// Test 4: can shape matching tell the same hole from another one across speeds?
{
  const r = prng(4);
  const spots = Array.from({ length: 100 }, () => makeSpot(r));
  const drives = spots.map((spot) => [15, 60].map(() => {
    const speed = between(r, 15, 60);
    const window = record(spot, speed, r);
    return { byTime: window, byDistance: distanceWindow(window, speed)! };
  }));
  console.log("Test 4: same hole against different holes, 15 to 60 km/h (AUC, 1 is perfect)");
  for (const grid of ["byTime", "byDistance"] as const) {
    const same = drives.map(([a, b]) => dtwSimilarity(a[grid], b[grid]));
    const other = drives.map(([a], i) => dtwSimilarity(a[grid], drives[(i + 1) % drives.length][1][grid]));
    let wins = 0;
    for (const s of same) for (const o of other) wins += s > o ? 1 : s === o ? 0.5 : 0;
    console.log(`  matched ${grid === "byTime" ? "on time" : "on distance"}: ${(wins / (same.length * other.length)).toFixed(2)}`);
  }
}

// Test 5: a manhole feels like a pothole but the camera rarely calls it one.
console.log("Test 5: manholes confirmed within 20 trips (1000 manholes)");
for (const fooled of [0, 0.01, 0.05]) {
  const r = prng(5);
  let confirmed = 0;
  for (let n = 0; n < 1000; n++) {
    if (drive({ kind: "manhole", spot: makeSpot(r) }, 20, { ...rates, fooled }, r).confirmedAt) confirmed++;
  }
  console.log(`  camera fooled on ${100 * fooled}% of trips: ${percent(confirmed, 1000)}`);
}
