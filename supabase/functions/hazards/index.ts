import { isHazardCategory } from "../../../packages/core/validate.ts";
import {
  authenticate,
  createServiceClient,
  errorResponse,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  optionsResponse
} from "../_shared/http.ts";

function parseCoordinate(value: string | null, label: string, min: number, max: number): number | undefined {
  if (value === null) return;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) throw new Error(`${label} is invalid`);
  return parsed;
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS");

  try {
    const url = new URL(request.url);
    const allowed = new Set(["bbox", "category", "status", "since"]);
    for (const key of url.searchParams.keys()) {
      if (!allowed.has(key)) return errorResponse(`${key} is not allowed`, 400);
    }

    let userId: string | null = null;
    let db = createServiceClient();
    if (request.headers.has("authorization")) {
      const context = await authenticate(request);
      if (isResponse(context)) return context;
      userId = context.userId;
      db = context.db;
    }

    let west: number | null = null;
    let south: number | null = null;
    let east: number | null = null;
    let north: number | null = null;
    const bbox = url.searchParams.get("bbox");
    if (bbox !== null) {
      const parts = bbox.split(",");
      if (parts.length !== 4) return errorResponse("bbox must be west,south,east,north", 400);
      west = parseCoordinate(parts[0], "bbox west", -180, 180) ?? null;
      south = parseCoordinate(parts[1], "bbox south", -90, 90) ?? null;
      east = parseCoordinate(parts[2], "bbox east", -180, 180) ?? null;
      north = parseCoordinate(parts[3], "bbox north", -90, 90) ?? null;
      if (south === null || north === null || south >= north) return errorResponse("bbox latitude range is invalid", 400);
    }
    const category = url.searchParams.get("category");
    if (category !== null && !isHazardCategory(category)) return errorResponse("category is invalid", 400);
    const status = url.searchParams.get("status");
    if (status !== null && !["candidate", "confirmed", "possibly_fixed"].includes(status)) {
      return errorResponse("status is invalid", 400);
    }
    const sinceText = url.searchParams.get("since");
    if (sinceText !== null && !/^\d{4}-\d{2}-\d{2}$/.test(sinceText)) return errorResponse("since must be YYYY-MM-DD", 400);

    const { data, error } = await db.rpc("list_hazards", {
      p_west: west,
      p_south: south,
      p_east: east,
      p_north: north,
      p_category: category,
      p_status: status,
      p_since: sinceText,
      p_device_id: userId,
      p_limit: 1000
    });
    if (error || !Array.isArray(data)) throw new Error("hazard list query failed");
    const summaries = (data as Record<string, unknown>[]).map((row) => ({
      id: row.id,
      category: row.category,
      status: row.status,
      severity: row.severity,
      severityScore: row.severityScore,
      lat: row.lat,
      lon: row.lon,
      heading: row.heading,
      trips: row.trips,
      devices: row.devices,
      firstSeen: row.firstSeen,
      lastSeen: row.lastSeen,
      aiVerified: row.aiVerified,
      mine: row.mine
    }));
    return jsonResponse(summaries);
  } catch (error) {
    if (error instanceof Error && error.message.endsWith("is invalid")) return errorResponse(error.message, 400);
    return failureResponse(error);
  }
});
