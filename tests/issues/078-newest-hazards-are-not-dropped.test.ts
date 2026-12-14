// Issue #78. "Newest first" is what is tested: the newest hazard must be in the default response.
import { beforeAll, describe, expect, it } from "vitest";
import { addHazard, call, insert, resetData } from "./support.ts";

let newest: number;

beforeAll(async () => {
  resetData();
  const now = new Date().toISOString();
  await insert("hazards", Array.from({ length: 1000 }, (_, i) => ({
    category: "pothole", status: "confirmed", severity: "low", geom: `SRID=4326;POINT(-121.9 ${37 + i / 10_000})`,
    first_seen: now, last_seen: now, confirmed_at: now
  })));
  newest = await addHazard({ severity: "high" });
}, 60_000);

describe("with more than 1000 hazards", () => {
  it("the map list still has the newest one", async () => {
    const list = await (await call("hazards")).json();
    expect(list.map((h: { id: number }) => h.id)).toContain(newest);
  });

  it("the export still has the newest one", async () => {
    const file = await (await call("export?format=geojson")).json();
    expect(file.features.map((f: any) => f.properties.id)).toContain(newest);
  });

  it("a severity filter searches all hazards, not the first 1000", async () => {
    const file = await (await call("export?format=geojson&severity=high")).json();
    expect(file.features.map((f: any) => f.properties.id)).toEqual([newest]);
  });
});
