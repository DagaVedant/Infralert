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
    const { data: log, error: logError } = await createServiceClient()
      .from("hazard_status_log")
      .select("from_status, to_status, note, changed_at")
      .eq("hazard_id", id)
      .order("changed_at", { ascending: true })
      .order("id", { ascending: true });
    if (logError) throw new Error("hazard status history query failed");
    detail.statusHistory = (log ?? []).map((row) => ({
      from: row.from_status,
      to: row.to_status,
      note: row.note,
      changedAt: row.changed_at
    }));
    return jsonResponse(detail);
  } catch (error) {
    return failureResponse(error);
  }
});
