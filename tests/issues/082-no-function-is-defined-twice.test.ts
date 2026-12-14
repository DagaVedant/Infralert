// Issue #82. Checked per file: a later migration may still replace a function.
import { describe, expect, it } from "vitest";
import { migrations } from "./support.ts";

describe("database migrations", () => {
  it("define each function only once per file", () => {
    for (const file of migrations()) {
      const names = [...file.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.(\w+)/gi)].map((m) => m[1]);
      expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    }
  });
});
