// Issue #75
import { beforeEach, describe, expect, it } from "vitest";
import { addHazard, call, newDevice, resetData, select, SPOT, statusOf } from "./support.ts";

beforeEach(resetData);

describe("a handful of brand new accounts is not enough", () => {
  it("to dismiss a confirmed hazard and block the spot", async () => {
    const hazard = await addHazard();
    for (let i = 0; i < 3; i++) {
      await call("vote", await newDevice({ ageDays: 0 }), { hazardId: hazard, vote: "not_pothole" });
    }
    expect(await statusOf(hazard)).toBe("confirmed");
    expect(await select("feature_zones")).toEqual([]);
  });

  it("to confirm a manual report", async () => {
    for (let i = 0; i < 2; i++) {
      await call("report", await newDevice({ ageDays: 0 }), {
        clientId: crypto.randomUUID(), category: "debris", ...SPOT, approxLocation: false, hasPhoto: false
      });
    }
    expect((await select("hazards?select=status")).filter((h) => h.status === "confirmed")).toEqual([]);
  });
});
