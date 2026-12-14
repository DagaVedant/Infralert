// Issue #76
import { beforeEach, describe, expect, it } from "vitest";
import { addHazard, call, newDevice, resetData, SPOT } from "./support.ts";

beforeEach(resetData);

describe("a blocked device is refused, not crashed into", () => {
  it("answers 403 to a report", async () => {
    const response = await call("report", await newDevice({ blocked: true }), {
      clientId: crypto.randomUUID(), category: "pothole", ...SPOT, approxLocation: false, hasPhoto: false
    });
    expect(response.status).toBe(403);
  });

  it("answers 403 to a vote", async () => {
    const hazard = await addHazard();
    const response = await call("vote", await newDevice({ blocked: true }), { hazardId: hazard, vote: "still_there" });
    expect(response.status).toBe(403);
  });
});
