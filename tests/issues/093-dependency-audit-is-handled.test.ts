// Issue #93. Passes when the audit is clean, or tests/issues/audit-notes.txt names every package that is left.
import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../", import.meta.url);

describe("dependency audit", () => {
  it("has no unexplained warnings", () => {
    let output: string;
    try {
      output = execSync("npm audit --json", { cwd: root, encoding: "utf8" });
    } catch (error) {
      output = (error as { stdout: string }).stdout; // npm exits non-zero when it finds something
    }
    const report = JSON.parse(output);
    expect(report.vulnerabilities, "npm audit did not run").toBeDefined();
    const notes = new URL("audit-notes.txt", import.meta.url);
    const noted = existsSync(notes) ? readFileSync(notes, "utf8") : "";
    expect(Object.keys(report.vulnerabilities).filter((name) => !noted.includes(name))).toEqual([]);
  }, 60_000);
});
