import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-housekeeping-secret",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
};

export interface RequestContext {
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
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      ...headers
    }
  });
}

export function errorResponse(message: string, status: number, headers: Record<string, string> = {}): Response {
  return jsonResponse({ error: message }, status, headers);
}

export function optionsResponse(): Response {
  return new Response(null, { status: 204, headers: corsHeaders });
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
  action: "events" | "passes" | "reports" | "votes",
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

export function failureResponse(error: unknown): Response {
  console.error("Edge Function request failed", error);
  return errorResponse("server error", 500);
}

export function isResponse(value: RequestContext | Response): value is Response {
  return value instanceof Response;
}
