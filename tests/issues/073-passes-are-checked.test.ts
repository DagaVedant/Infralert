// Issue #73
import { beforeEach, describe, expect, it } from "vitest";
import { validateIngestRequest } from "../../packages/core/validate.ts";
import { addHazard, call, ingestBody, newDevice, resetData, select } from "./support.ts";

const DAY = 86_400_000;
const withPassAt = (offsetMs: number) => validateIngestRequest(
  ingestBody({ passes: [{ hazardId: 1, passedAt: new Date(Date.now() + offsetMs).toISOString() }] })
);

describe("pass times have the same limits as event times", () => {
  it("accepts a pass from a minute ago", () => expect(withPassAt(-60_000).error).toBeUndefined());
  it("rejects a pass more than 5 minutes in the future", () => expect(withPassAt(10 * 60_000).error).toBeTruthy());
  it("rejects a pass older than 90 days", () => expect(withPassAt(-91 * DAY).error).toBeTruthy());
});

describe("blocked devices add no passes", () => {
  beforeEach(resetData);

  it("stores nothing from a blocked device", async () => {
    const hazard = await addHazard();
    const device = await newDevice({ blocked: true });
    await call("ingest", device, ingestBody({ passes: [{ hazardId: hazard }] }));
    expect(await select(`passes?device_id=eq.${device.id}`)).toEqual([]);
  });

  it("stores the pass from a normal device", async () => {
    const hazard = await addHazard();
    const device = await newDevice();
    await call("ingest", device, ingestBody({ passes: [{ hazardId: hazard }] }));
    expect(await select(`passes?device_id=eq.${device.id}`)).toHaveLength(1);
  });
});
