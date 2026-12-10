import {
  createServiceClient,
  errorResponse,
  failureResponse,
  jsonResponse,
  methodNotAllowed,
  optionsResponse
} from "../_shared/http.ts";

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS");

  try {
    const secret = Deno.env.get("HOUSEKEEPING_SECRET");
    if (!secret) throw new Error("housekeeping secret is not configured");
    if (request.headers.get("x-housekeeping-secret") !== secret) {
      return errorResponse("unauthorized", 401);
    }
    const db = createServiceClient();
    const { data, error } = await db.rpc("housekeeping");
    if (error) throw new Error("housekeeping transaction failed");
    return jsonResponse(data);
  } catch (error) {
    return failureResponse(error);
  }
});
