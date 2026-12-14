// Issue #77
import { beforeEach, describe, expect, it } from "vitest";
import { call, migrations, newDevice, resetData, SPOT } from "./support.ts";

beforeEach(resetData);

async function reportCode(): Promise<string> {
  const response = await call("report", await newDevice(), {
    clientId: crypto.randomUUID(), category: "pothole", ...SPOT, approxLocation: false, hasPhoto: false
  });
  expect(response.status).toBe(200);
  return (await response.json()).reportId;
}

describe("report codes", () => {
  it("no longer use the old RoadWatch prefix", async () => {
    expect(await reportCode()).not.toMatch(/^RW/i);
  });

  it("are at least 8 characters after the prefix, or retried when they collide", async () => {
    const random = (await reportCode()).split("-").slice(1).join("");
    if (random.length < 8) expect(migrations().join("\n")).toContain("unique_violation");
  });
});
