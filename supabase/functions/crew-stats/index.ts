import {
  createServiceClient,
  failureResponse,
  jsonResponse,
  methodNotAllowed,
  serve
} from "../_shared/http.ts";

serve(async (request: Request): Promise<Response> => {
  if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS");

  try {
    const db = createServiceClient();
    const { data, error } = await db.rpc("crew_fixed_days", {});
    if (error || !Array.isArray(data)) throw new Error("crew stats query failed");
    return jsonResponse({ fixedDays: data });
  } catch (error) {
    return failureResponse(error);
  }
});
