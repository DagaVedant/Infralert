// Issue #72
import { beforeEach, describe, expect, it } from "vitest";
import { addHazard, call, ingestBody, newDevice, resetData, statusOf, type Device } from "./support.ts";

beforeEach(resetData);

async function driveCleanlyPast(device: Device, hazardId: number) {
  const response = await call("ingest", device, ingestBody({ passes: [{ hazardId }] }));
  expect(response.status).toBe(200);
}

describe("one device cannot remove a confirmed hazard by itself", () => {
  it("5 clean passes from one device leave it confirmed", async () => {
    const hazard = await addHazard();
    const device = await newDevice();
    for (let i = 0; i < 5; i++) await driveCleanlyPast(device, hazard);
    expect(await statusOf(hazard)).toBe("confirmed");
  });

  it("clean passes from 5 different devices still mark it possibly fixed", async () => {
    const hazard = await addHazard();
    for (let i = 0; i < 5; i++) await driveCleanlyPast(await newDevice(), hazard);
    expect(await statusOf(hazard)).toBe("possibly_fixed");
  });

  it("one fixed vote does not archive a possibly fixed hazard", async () => {
    const hazard = await addHazard({ status: "possibly_fixed" });
    await call("vote", await newDevice(), { hazardId: hazard, vote: "fixed" });
    expect(await statusOf(hazard)).toBe("possibly_fixed");
  });

  it("fixed votes from 3 different devices archive it", async () => {
    const hazard = await addHazard({ status: "possibly_fixed" });
    for (let i = 0; i < 3; i++) await call("vote", await newDevice(), { hazardId: hazard, vote: "fixed" });
    expect(await statusOf(hazard)).toBe("archived");
  });
});
