// Issue #93. Passes when the audit is clean, or every package left is in the list below.
import { execSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const root = new URL("../../", import.meta.url);

// Build and Android packaging tools only. None of them ship in the app.
const buildOnly = [
  "vite-plugin-pwa",
  "workbox-build",
  "glob",
  "minimatch",
  "@capacitor/cli",
  "native-run",
  "plist",
  "simple-plist",
  "xcode",
];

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
    expect(Object.keys(report.vulnerabilities).filter((name) => !buildOnly.includes(name))).toEqual([]);
  }, 60_000);
});
