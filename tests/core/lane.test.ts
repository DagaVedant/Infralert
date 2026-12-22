import { describe, expect, it } from "vitest";
import { agreedLane } from "../../packages/core/lane.js";

describe("agreedLane", () => {
  it("needs at least 2 devices", () => {
    expect(agreedLane([{ deviceId: "a", lane: "left" }, { deviceId: "a", lane: "left" }]).lane).toBeNull();
  });
  it("needs a strict majority of devices with a known lane", () => {
    expect(agreedLane([
      { deviceId: "a", lane: "left" }, { deviceId: "b", lane: "left" }, { deviceId: "c", lane: "middle" }
    ]).lane).toBe("left");
    expect(agreedLane([
      { deviceId: "a", lane: "left" }, { deviceId: "b", lane: "left" },
      { deviceId: "c", lane: "middle" }, { deviceId: "d", lane: "middle" }
    ]).lane).toBeNull();
  });
  it("ignores unknown lanes and devices that disagree with themselves", () => {
    expect(agreedLane([
      { deviceId: "a", lane: "right" }, { deviceId: "b", lane: "right" },
      { deviceId: "c", lane: "unknown" }, { deviceId: "d", lane: "left" }, { deviceId: "d", lane: "middle" }
    ]).lane).toBe("right");
  });
});
