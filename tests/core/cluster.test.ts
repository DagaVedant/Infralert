import { describe, expect, it } from "vitest";
import {
  chooseMergeWinner,
  nearestAttachableHazard,
  shouldAttachEvent
} from "../../packages/core/cluster.js";

const hazard = {
  id: 1,
  lat: 40,
  lon: -74,
  category: "pothole",
  heading: 10,
  status: "candidate",
  lastSeenMs: 1_000
};

describe("clustering helpers", () => {
  it("attaches a nearby same-heading event and rejects the opposite heading", () => {
    const event = { lat: 40, lon: -74, category: "pothole", heading: 12, recordedAtMs: 2_000 };
    expect(nearestAttachableHazard(event, [hazard], 2_000)?.id).toBe(1);
    expect(nearestAttachableHazard({ ...event, heading: 190 }, [hazard], 2_000)).toBeUndefined();
  });

  it("never attaches bump-shaped events", () => {
    expect(shouldAttachEvent(
      { lat: 40, lon: -74, category: "pothole", heading: null, recordedAtMs: 2_000, shape: "bump" },
      hazard,
      2_000
    )).toBe(false);
  });

  it("keeps confirmed twins, otherwise keeps the lower ID", () => {
    expect(chooseMergeWinner(hazard, { ...hazard, id: 2, status: "confirmed" }).id).toBe(2);
    expect(chooseMergeWinner({ ...hazard, status: "possibly_fixed" }, { ...hazard, id: 2 }).id).toBe(1);
  });
});
