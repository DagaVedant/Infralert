import {
  authenticate,
  errorResponse,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  optionsResponse,
  readJson
} from "../_shared/http.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const zoneReasons = ["speed bump", "rail crossing", "manhole or drain", "other"] as const;

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS");

  try {
    const context = await authenticate(request);
    if (isResponse(context)) return context;
    const parsed = await readJson(request);
    if (parsed.response) return parsed.response;
    if (!isRecord(parsed.value)) return errorResponse("body must be an object", 400);
    const { data: device, error: deviceError } = await context.db.from("devices")
      .select("is_moderator").eq("id", context.userId).maybeSingle();
    if (deviceError) throw new Error("moderator lookup failed");
    if (!device?.is_moderator) return errorResponse("moderator access required", 403);

    const action = parsed.value.action;
    if (action === "block_device" || action === "unblock_device") {
      const allowed = ["action", "deviceId"];
      if (Object.keys(parsed.value).some((key) => !allowed.includes(key)) ||
          typeof parsed.value.deviceId !== "string" || !uuidPattern.test(parsed.value.deviceId)) {
        return errorResponse("deviceId must be a UUID and no unknown fields are allowed", 400);
      }
      const targetId = parsed.value.deviceId;
      const { error } = await context.db.from("devices")
        .update({ blocked: action === "block_device" }).eq("id", targetId);
      if (error) throw new Error("device update failed");
      const { data: rows, error: eventsError } = await context.db.from("events")
        .select("hazard_id").eq("device_id", targetId).not("hazard_id", "is", null);
      if (eventsError) throw new Error("affected hazard lookup failed");
      const ids = [...new Set((rows ?? []).map((row) => row.hazard_id).filter((id): id is number => typeof id === "number"))];
      for (const id of ids) {
        const { error: recomputeError } = await context.db.rpc("recompute_hazard", { p_hazard_id: id });
        if (recomputeError) throw new Error("hazard recompute failed");
      }
      return jsonResponse({ deviceId: targetId, blocked: action === "block_device", hazardsRecomputed: ids.length });
    }

    if (action === "dismiss_hazard") {
      const allowed = ["action", "hazardId", "reason"];
      if (Object.keys(parsed.value).some((key) => !allowed.includes(key)) ||
          !Number.isSafeInteger(parsed.value.hazardId) || (parsed.value.hazardId as number) < 1 ||
          typeof parsed.value.reason !== "string" || !zoneReasons.includes(parsed.value.reason as typeof zoneReasons[number])) {
        return errorResponse("hazardId or reason is invalid", 400);
      }
      const hazardId = parsed.value.hazardId as number;
      const { data: hazard, error: hazardError } = await context.db.from("hazards")
        .select("id, geom").eq("id", hazardId).maybeSingle();
      if (hazardError) throw new Error("hazard lookup failed");
      if (!hazard) return errorResponse("hazard not found", 404);
      const { error: updateError } = await context.db.from("hazards")
        .update({ status: "dismissed", status_changed_at: new Date().toISOString(), status_note: "moderator" })
        .eq("id", hazardId);
      if (updateError) throw new Error("hazard update failed");
      const { error: zoneError } = await context.db.from("feature_zones").insert({
        geom: hazard.geom,
        reason: parsed.value.reason,
        hazard_id: hazardId,
        created_by: "moderator"
      });
      if (zoneError) throw new Error("feature zone creation failed");
      return jsonResponse({ hazardId, status: "dismissed" });
    }

    if (action === "create_zone") {
      const allowed = ["action", "lat", "lon", "reason"];
      if (Object.keys(parsed.value).some((key) => !allowed.includes(key)) ||
          typeof parsed.value.lat !== "number" || !Number.isFinite(parsed.value.lat) ||
          parsed.value.lat < -90 || parsed.value.lat > 90 ||
          typeof parsed.value.lon !== "number" || !Number.isFinite(parsed.value.lon) ||
          parsed.value.lon < -180 || parsed.value.lon > 180 ||
          typeof parsed.value.reason !== "string" || !zoneReasons.includes(parsed.value.reason as typeof zoneReasons[number])) {
        return errorResponse("zone coordinates or reason are invalid", 400);
      }
      const { data, error } = await context.db.from("feature_zones").insert({
        geom: `SRID=4326;POINT(${parsed.value.lon} ${parsed.value.lat})`,
        reason: parsed.value.reason,
        created_by: "moderator"
      }).select("id").single();
      if (error) throw new Error("feature zone creation failed");
      return jsonResponse({ zoneId: data.id });
    }

    if (action === "remove_zone") {
      const allowed = ["action", "zoneId"];
      if (Object.keys(parsed.value).some((key) => !allowed.includes(key)) ||
          !Number.isSafeInteger(parsed.value.zoneId) || (parsed.value.zoneId as number) < 1) {
        return errorResponse("zoneId must be a positive integer", 400);
      }
      const { error, count } = await context.db.from("feature_zones")
        .delete({ count: "exact" }).eq("id", parsed.value.zoneId);
      if (error) throw new Error("feature zone removal failed");
      if (count === 0) return errorResponse("feature zone not found", 404);
      return jsonResponse({ removed: true });
    }
    return errorResponse("action is invalid", 400);
  } catch (error) {
    return failureResponse(error);
  }
});
