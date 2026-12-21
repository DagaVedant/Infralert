// Issue #92
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../", import.meta.url);

function headers(): Record<string, string> {
  const path = ["vercel.json", "app/vercel.json"].map((p) => new URL(p, root)).find((u) => existsSync(u));
  expect(path, "vercel.json is missing").toBeDefined();
  const rules = JSON.parse(readFileSync(path!, "utf8")).headers ?? [];
  return Object.fromEntries(rules.flatMap((r: any) => r.headers).map((h: any) => [h.key.toLowerCase(), h.value]));
}

describe("security headers", () => {
  it("sends nosniff, a referrer policy and a permissions policy", () => {
    const h = headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBeTruthy();
    expect(h["permissions-policy"]).toBeTruthy();
  });

  it("does not switch off the camera or location the app needs", () => {
    expect(headers()["permissions-policy"]).not.toMatch(/(camera|geolocation)=\(\s*\)/);
  });

  it("sends a content security policy that still lets the map load", () => {
    const csp = headers()["content-security-policy"] ?? "";
    const rule = (name: string) => csp.split(";").map((p) => p.trim()).find((p) => p.startsWith(`${name} `)) ?? "";
    expect(csp).toContain("default-src");
    expect(rule("worker-src") || rule("script-src")).toContain("blob:");
    const map = readFileSync(new URL("app/src/screens/MapScreen.tsx", root), "utf8");
    const hosts = new Set([...map.matchAll(/https:\/\/([a-z0-9.-]+)\/[^'"`\s]*(?:style|tile|\{z\})/gi)].map((m) => m[1]));
    for (const host of hosts) {
      expect(rule("connect-src") || rule("default-src")).toMatch(new RegExp(`https:(\\s|$)|${host.split(".").slice(-2).join("\\.")}`));
    }
  });

  it("lets recorded clips play", () => {
    expect(headers()["content-security-policy"]).toMatch(/media-src [^;]*blob:/);
  });
});
