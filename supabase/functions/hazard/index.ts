import {
  authenticate,
  createServiceClient,
  errorResponse,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  serve
} from "../_shared/http.ts";

serve(async (request: Request): Promise<Response> => {
  if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS");

  try {
    const url = new URL(request.url);
    if ([...url.searchParams.keys()].some((key) => key !== "id")) return errorResponse("unknown query parameter", 400);
    const id = Number(url.searchParams.get("id"));
    if (!Number.isSafeInteger(id) || id < 1) return errorResponse("id must be a positive integer", 400);

    let userId: string | null = null;
    let db = createServiceClient();
    if (request.headers.has("authorization")) {
      const context = await authenticate(request);
      if (isResponse(context)) return context;
      userId = context.userId;
      db = context.db;
    }
    const { data, error } = await db.rpc("hazard_details", {
      p_hazard_id: id,
      p_device_id: userId
    });
    if (error) throw new Error("hazard detail query failed");
    if (!data || typeof data !== "object") return errorResponse("hazard not found", 404);

    const detail = data as Record<string, unknown>;
    delete detail.photoPath;
    detail.photoUrl = null;
    return jsonResponse(detail);
  } catch (error) {
    return failureResponse(error);
  }
});
