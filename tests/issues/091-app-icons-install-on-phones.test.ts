// Issue #91
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = new URL("../../app/", import.meta.url);
const config = readFileSync(new URL("../vite.config.ts", app), "utf8");
const html = readFileSync(new URL("index.html", app), "utf8");
const icons = [...config.matchAll(/\{[^{}]*\bsrc:\s*['"]([^'"]+)['"][^{}]*\}/g)].map((m) => ({
  src: m[1], text: m[0]
}));

function pngSize(src: string): string {
  const file = new URL(`public/${src.replace(/^\//, "")}`, app);
  expect(existsSync(file), `${src} is missing from app/public`).toBe(true);
  const bytes = readFileSync(file);
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe("icons for installing on a phone", () => {
  for (const size of ["192x192", "512x512"]) {
    it(`has a real ${size} PNG in the manifest`, () => {
      const icon = icons.find((i) => i.text.includes(size) && i.src.endsWith(".png"));
      expect(icon, `no ${size} PNG icon`).toBeDefined();
      expect(pngSize(icon!.src)).toBe(size);
    });
  }

  it("has a maskable PNG for Android", () => {
    const icon = icons.find((i) => i.text.includes("maskable") && i.src.endsWith(".png"));
    expect(icon, "no maskable PNG icon").toBeDefined();
    pngSize(icon!.src);
  });

  it("points apple-touch-icon at a PNG for iOS", () => {
    const href = html.match(/rel="apple-touch-icon"[^>]*href="([^"]+)"/)?.[1] ?? "";
    expect(href).toMatch(/\.png$/);
    pngSize(href);
  });
});
