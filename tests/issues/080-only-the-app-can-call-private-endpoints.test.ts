// Issue #80. The app's local development origin stands in for "the app's own origins".
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import "./support.ts";
// The local API gateway overwrites CORS headers with "*", so ask the function runtime directly.
const allowedOrigin = (endpoint: string, origin: string) => {
  const headers = execFileSync("docker", [
    "exec", "supabase_db_infralert", "curl", "-s", "-i", "-X", "OPTIONS",
    `http://supabase_edge_runtime_infralert:8081/${endpoint}`,
    "-H", `Origin: ${origin}`, "-H", "Access-Control-Request-Method: POST"
  ], { encoding: "utf8" });
  expect(headers).toMatch(/^HTTP\/1\.1 (200|204)/);
  return headers.match(/^access-control-allow-origin:\s*(.*?)\s*$/im)?.[1] ?? null;
};

describe("CORS on private endpoints", () => {
  for (const endpoint of ["moderate", "delete-me", "report", "vote", "ingest"]) {
    it(`${endpoint} does not allow another website`, () => {
      expect(["*", "https://evil.example"]).not.toContain(allowedOrigin(endpoint, "https://evil.example"));
    });
    it(`${endpoint} still allows the app`, () => {
      expect(allowedOrigin(endpoint, "http://localhost:5173")).toBe("http://localhost:5173");
    });
  }
});
