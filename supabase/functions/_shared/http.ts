import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const DEFAULT_ALLOWED_ORIGINS = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
  // the Android app's own address
  "https://localhost"
];

function allowedOrigins(): string[] {
  const fromEnv = Deno.env.get("ALLOWED_ORIGINS")?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
  return [...new Set([...DEFAULT_ALLOWED_ORIGINS, ...fromEnv])];
}

function corsHeadersFor(requestOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-housekeeping-secret",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
  };
  if (requestOrigin && allowedOrigins().includes(requestOrigin)) {
    headers["Access-Control-Allow-Origin"] = requestOrigin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

interface RequestContext {
  userId: string;
  db: SupabaseClient;
}

export function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...headers
    }
  });
}

export function errorResponse(message: string, status: number, headers: Record<string, string> = {}): Response {
  return jsonResponse({ error: message }, status, headers);
}

/** Deno.serve that answers preflights and adds CORS headers to every response. */
export function serve(handler: (request: Request) => Promise<Response>): void {
  Deno.serve(async (request: Request): Promise<Response> => {
    const response = request.method === "OPTIONS"
      ? new Response(null, { status: 204 })
      : await handler(request);
    for (const [name, value] of Object.entries(corsHeadersFor(request.headers.get("Origin")))) {
      response.headers.set(name, value);
    }
    return response;
  });
}

export function methodNotAllowed(allowed: string): Response {
  return errorResponse("method not allowed", 405, { Allow: allowed });
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Supabase service environment is not configured");
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
}

export async function authenticate(request: Request): Promise<RequestContext | Response> {
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return errorResponse("missing or invalid authorization", 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anonKey) throw new Error("Supabase auth environment is not configured");
  const authClient = createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  const { data, error } = await authClient.auth.getUser(token);
  if (error || !data.user) return errorResponse("missing or invalid authorization", 401);

  return { userId: data.user.id, db: createServiceClient() };
}

export async function readJson(request: Request): Promise<{ value?: unknown; response?: Response }> {
  try {
    return { value: await request.json() };
  } catch {
    return { response: errorResponse("request body must be valid JSON", 400) };
  }
}

export async function consumeLimit(
  db: SupabaseClient,
  userId: string,
  action: "events" | "passes" | "reports" | "votes" | "segments",
  limit: number,
  windowSeconds: number,
  amount = 1
): Promise<boolean> {
  if (amount === 0) return true;
  const { error: deviceError } = await db.from("devices").upsert(
    { id: userId },
    { onConflict: "id", ignoreDuplicates: true }
  );
  if (deviceError) throw new Error("device record creation failed");
  const { data, error } = await db.rpc("consume_rate_limit", {
    p_device_id: userId,
    p_action: action,
    p_limit: limit,
    p_window_seconds: windowSeconds,
    p_amount: amount
  });
  if (error) throw new Error("rate limit check failed");
  return data === true;
}

/** Like authenticate, but a request with no Authorization header goes through with no device. */
export async function authenticateOptional(
  request: Request
): Promise<{ userId: string | null; db: SupabaseClient } | Response> {
  if (!request.headers.has("authorization")) return { userId: null, db: createServiceClient() };
  const context = await authenticate(request);
  if (isResponse(context)) return context;
  return { userId: context.userId, db: context.db };
}

export function rateLimited(windowSeconds: number): Response {
  return errorResponse("rate limit exceeded", 429, { "Retry-After": String(windowSeconds) });
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** A signed URL the phone uploads one photo to. The bucket checks the size and type. */
export async function photoUploadUrl(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from("photos").createSignedUploadUrl(path, { upsert: true });
  if (error || !data) throw new Error("photo upload URL creation failed");
  return data.signedUrl;
}

export function failureResponse(error: unknown): Response {
  console.error("Edge Function request failed", error);
  return errorResponse("server error", 500);
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}
