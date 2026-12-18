// Repair check from later drives: passes alone mark a fixed spot, and a hit pass reopens it.
import { beforeEach, describe, expect, it } from "vitest";
import { addHazard, call, ingestBody, newDevice, resetData, SPOT, statusOf } from "./support.ts";

// The ingest body always carries one event. Put it away from the hazard so only the passes count.
const AWAY = { lat: SPOT.lat + 0.5, lon: SPOT.lon };

describe("passes from later drives repair a hazard", () => {
  beforeEach(resetData);

  it("five clean passes from five devices mark a confirmed hazard possibly fixed", async () => {
    const hazard = await addHazard();
    for (let i = 0; i < 5; i++) {
      const device = await newDevice();
      await call("ingest", device, ingestBody({ at: AWAY, passes: [{ hazardId: hazard }] }));
    }
    expect(await statusOf(hazard)).toBe("possibly_fixed");
  });

  it("four clean passes are not enough", async () => {
    const hazard = await addHazard();
    for (let i = 0; i < 4; i++) {
      const device = await newDevice();
      await call("ingest", device, ingestBody({ at: AWAY, passes: [{ hazardId: hazard }] }));
    }
    expect(await statusOf(hazard)).toBe("confirmed");
  });

  it("a hit pass reopens a possibly fixed hazard", async () => {
    const hazard = await addHazard({ status: "possibly_fixed" });
    const device = await newDevice();
    await call("ingest", device, ingestBody({ at: AWAY, passes: [{ hazardId: hazard, hit: true }] }));
    expect(await statusOf(hazard)).toBe("confirmed");
  });
});
