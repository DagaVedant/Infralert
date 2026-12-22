import { describe, expect, it } from "vitest";
import { ImuDetector, type ImuEvent } from "../../packages/core/detector.ts";
import { GravityEstimator } from "../../packages/core/gravity.ts";

const HZ = 60;

/** Phone lying flat: gravity on z. extra(t) adds vertical g. */
function drive(
  detector: ImuDetector,
  seconds: number,
  extra: (t: number) => number,
  speed: (t: number) => number | null = (t) => (t < 2.5 ? 0 : 36),
  gyro: (t: number) => number = () => 0,
): ImuEvent[] {
  const events: ImuEvent[] = [];
  for (let i = 0; i <= seconds * HZ; i += 1) {
    const t = i / HZ;
    const e = detector.push({ t, a: [0, 0, 1 + extra(t)], w: [gyro(t), 0, 0], speedKmh: speed(t), lat: 40, lon: -75, accuracyM: 5, heading: 90 });
    if (e) events.push(e);
  }
  const last = detector.flush();
  if (last) events.push(last);
  return events;
}

// drop 0.6 g for 0.1 s then rebound 0.8 g for 0.1 s, at t = 5 s
const pothole = (t: number) => (t >= 5 && t < 5.1 ? -0.6 : t >= 5.1 && t < 5.2 ? 0.8 : 0);
const bump = (t: number) => (t >= 5 && t < 5.15 ? 0.7 : t >= 5.15 && t < 5.3 ? -0.5 : 0);
const spike = (t: number) => (t >= 5 && t < 5.03 ? 1.2 : 0);

describe("IMU detector", () => {
  it("classifies a drop then rebound as a pothole with severity", () => {
    const [event, ...rest] = drive(new ImuDetector({}, 0), 8, pothole);
    expect(rest).toHaveLength(0);
    expect(event!.shape).toBe("pothole");
    expect(event!.peakG).toBeCloseTo(0.8, 1);
    expect(event!.troughG).toBeCloseTo(-0.6, 1);
    expect(event!.p2pG).toBeCloseTo(1.4, 1);
    // 36 km/h: 1.4 * sqrt(30 / 36)
    expect(event!.severityScore).toBeCloseTo(1.4 * Math.sqrt(30 / 36), 1);
    expect(event!.severity).toBe("medium");
    expect(event!.window.dev.length).toBeGreaterThan(HZ * 1.5);
    expect(event!.wallTime).toBe(new Date(event!.t * 1000).toISOString());
  });

  it("classifies a rise then drop as a bump and a short jolt as a spike", () => {
    expect(drive(new ImuDetector({}, 0), 8, bump)[0]!.shape).toBe("bump");
    expect(drive(new ImuDetector({}, 0), 8, spike)[0]!.shape).toBe("spike");
  });

  it("ignores jolts below the speed gate unless bench mode turns the gate off", () => {
    expect(drive(new ImuDetector({}, 0), 8, pothole, () => 0)).toHaveLength(0);
    expect(drive(new ImuDetector({ speedGate: false }, 0), 8, pothole, () => 0)).toHaveLength(1);
  });

  it("raises the threshold with speed", () => {
    const small = (t: number) => (t >= 5 && t < 5.1 ? -0.5 : 0);
    expect(drive(new ImuDetector({}, 0), 8, small, (t) => (t < 2.5 ? 0 : 20))).toHaveLength(1);
    expect(drive(new ImuDetector({}, 0), 8, small, (t) => (t < 2.5 ? 0 : 80))).toHaveLength(0);
  });

  it("keeps at least 10 m between events", () => {
    const twice = (t: number) => pothole(t) || pothole(t - 0.6);
    // 0.6 s at 36 km/h is 6 m, too close
    expect(drive(new ImuDetector({}, 0), 9, twice)).toHaveLength(1);
    const apart = (t: number) => pothole(t) || pothole(t - 1.5);
    expect(drive(new ImuDetector({}, 0), 9, apart)).toHaveLength(2);
  });

  it("reports gyro pitch and roll", () => {
    const [event] = drive(new ImuDetector({}, 0), 8, pothole, undefined, (t) => (t >= 5 && t < 5.2 ? 30 : 0));
    expect(event!.gyroPeakDps).toBeCloseTo(30, 0);
  });

  it("does not depend on which way the phone is mounted", () => {
    const detector = new ImuDetector({}, 0);
    const events: ImuEvent[] = [];
    const c = Math.SQRT1_2;
    for (let i = 0; i <= 8 * HZ; i += 1) {
      const t = i / HZ;
      const v = 1 + pothole(t);
      const e = detector.push({ t, a: [0, -v * c, -v * c], w: [0, 0, 0], speedKmh: t < 2.5 ? 0 : 36 });
      if (e) events.push(e);
    }
    expect(events).toHaveLength(1);
    expect(events[0]!.shape).toBe("pothole");
  });
});

describe("gravity estimate", () => {
  it("calibrates while stopped, then recalibrates at a long stop", () => {
    const gravity = new GravityEstimator();
    for (let i = 0; i <= 2.1 * HZ; i += 1) gravity.update(i / HZ, [0, 0, 1], 0);
    expect(gravity.gravity![2]).toBeCloseTo(1);
    // phone tilted slowly while stopped for 12 s
    let t = 2.1;
    for (; t < 14.5; t += 1 / HZ) gravity.update(t, [0, Math.sin(0.1), Math.cos(0.1)], 0);
    expect(gravity.gravity![1]).toBeCloseTo(Math.sin(0.1), 2);
  });

  it("waits for the vehicle to stop before the first calibration", () => {
    const gravity = new GravityEstimator();
    for (let i = 0; i <= 3 * HZ; i += 1) gravity.update(i / HZ, [0, 0, 1], 30);
    expect(gravity.gravity).toBeNull();
  });

  it("flags a mount shift and goes quiet for 2 s", () => {
    const gravity = new GravityEstimator({ tauS: 0.05 });
    for (let i = 0; i <= 2.1 * HZ; i += 1) gravity.update(i / HZ, [0, 0, 1], 0);
    let shift = false;
    let t = 2.2;
    for (; t < 3; t += 1 / HZ) shift = gravity.update(t, [0, 1, 0], 30).mountShift || shift;
    expect(shift).toBe(true);
    expect(gravity.mountShifts).toBe(1);
    expect(gravity.update(t, [0, 1, 0], 30).quiet).toBe(true);
    expect(gravity.awaitingRecalibration).toBe(true);
  });
});
