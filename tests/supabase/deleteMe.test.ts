import { describe, expect, it, vi } from "vitest";

const http = vi.hoisted(() => ({ handler: null as unknown, db: null as unknown }));

// http.ts needs Deno, so only the parts the function uses are replaced.
vi.mock("../../supabase/functions/_shared/http.ts", () => ({
  serve: (handler: unknown) => { http.handler = handler; },
  authenticate: async () => ({ userId: "device", db: http.db }),
  isResponse: (value: unknown) => value instanceof Response,
  jsonResponse: (body: unknown) => new Response(JSON.stringify(body)),
  failureResponse: () => new Response("", { status: 500 }),
  methodNotAllowed: () => new Response("", { status: 405 })
}));

describe("delete-me", () => {
  it("keeps the photos when the data deletion fails", async () => {
    const remove = vi.fn();
    http.db = {
      rpc: async () => ({ data: null, error: new Error("down") }),
      storage: { from: () => ({ list: async () => ({ data: [{ name: "a.jpg" }], error: null }), remove }) }
    };
    const path = "../../supabase/functions/delete-me/index.ts";
    await import(path);
    const handler = http.handler as (request: Request) => Promise<Response>;
    const response = await handler(new Request("http://localhost/delete-me", { method: "POST" }));
    expect(response.status).toBe(500);
    expect(remove).not.toHaveBeenCalled();
  });
});
