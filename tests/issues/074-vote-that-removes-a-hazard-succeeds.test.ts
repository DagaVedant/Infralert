// Issue #74
import { beforeEach, describe, expect, it } from "vitest";
import { addHazard, call, newDevice, resetData } from "./support.ts";

beforeEach(resetData);

describe("the vote that removes a hazard answers with the new status", () => {
  for (const [vote, status] of [["fixed", "archived"], ["not_pothole", "dismissed"]] as const) {
    it(`third ${vote} vote answers 200 with ${status}`, async () => {
      const hazard = await addHazard();
      for (let i = 0; i < 2; i++) {
        expect((await call("vote", await newDevice(), { hazardId: hazard, vote })).status).toBe(200);
      }
      const last = await call("vote", await newDevice(), { hazardId: hazard, vote });
      expect(last.status).toBe(200);
      expect(await last.json()).toMatchObject({ id: hazard, status });
    });
  }
});
