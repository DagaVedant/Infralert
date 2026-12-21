import { PARAMS } from "../../../packages/core/params.ts";
import {
  authenticate,
  errorResponse,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  serve,
  readJson
} from "../_shared/http.ts";
import { allRows } from "../_shared/pages.ts";
import { hazardIdList, rescore, supabaseRpc } from "../_shared/rescore.ts";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const zoneReasons = ["speed bump", "rail crossing", "manhole or drain", "other"] as const;

serve(async (request: Request): Promise<Response> => {
  if (request.method !== "GET" && request.method !== "POST") {
    return methodNotAllowed("GET, POST, OPTIONS");
  }

  try {
    const context = await authenticate(request);
    if (isResponse(context)) return context;
    const { data: device, error: deviceError } = await context.db.from("devices")
      .select("is_moderator").eq("id", context.userId).maybeSingle();
    if (deviceError) throw new Error("moderator lookup failed");
    if (!device?.is_moderator) return errorResponse("moderator access required", 403);

    if (request.method === "GET") {
      const [hazardsResult, zonesResult, devicesResult] = await Promise.all([
        context.db.from("hazards")
          .select("id, category, status, severity, status_note, status_changed_at")
          .in("status", ["candidate", "confirmed", "possibly_fixed", "dismissed"])
          .order("status_changed_at", { ascending: false }).limit(201),
        context.db.from("feature_zones")
          .select("id, reason, under_review, created_by, created_at")
          .order("created_at", { ascending: false }).limit(201),
        context.db.from("devices")
          .select("id, blocked")
          .neq("id", context.userId).order("created_at", { ascending: false }).limit(201),
      ]);
      if (hazardsResult.error || zonesResult.error || devicesResult.error) {
        throw new Error("moderator queue lookup failed");
      }
      const hazards = hazardsResult.data ?? [];
      const zones = zonesResult.data ?? [];
      const devices = devicesResult.data ?? [];
      return jsonResponse({
        hazards: hazards.slice(0, 200).map((hazard) => ({
          id: hazard.id,
          category: hazard.category,
          status: hazard.status,
          severity: hazard.severity,
          statusNote: hazard.status_note,
          statusChangedAt: hazard.status_changed_at,
        })),
        zones: zones.slice(0, 200).map((zone) => ({
          id: zone.id,
          reason: zone.reason,
          underReview: zone.under_review,
          createdBy: zone.created_by,
          createdAt: zone.created_at,
        })),
        devices: devices.slice(0, 200),
        truncated: {
          hazards: hazards.length > 200,
          zones: zones.length > 200,
          devices: devices.length > 200,
        },
      });
    }

    const parsed = await readJson(request);
    if (parsed.response) return parsed.response;
    if (!isRecord(parsed.value)) return errorResponse("body must be an object", 400);

    const action = parsed.value.action;
    if (action === "block_device" || action === "unblock_device") {
      const allowed = ["action", "deviceId"];
      if (Object.keys(parsed.value).some((key) => !allowed.includes(key)) ||
          typeof parsed.value.deviceId !== "string" || !uuidPattern.test(parsed.value.deviceId)) {
        return errorResponse("deviceId must be a UUID and no unknown fields are allowed", 400);
      }
      const targetId = parsed.value.deviceId;
      if (targetId === context.userId) return errorResponse("cannot block your own moderator device", 400);
      const { data: updatedDevice, error } = await context.db.from("devices")
        .update({ blocked: action === "block_device" }).eq("id", targetId)
        .select("id").maybeSingle();
      if (error) throw new Error("device update failed");
      if (!updatedDevice) return errorResponse("device not found", 404);
      const rows = await allRows(async (from, to) => {
        const { data, error: eventsError } = await context.db.from("events")
          .select("hazard_id").eq("device_id", targetId).not("hazard_id", "is", null)
          .order("id").range(from, to);
        if (eventsError) throw new Error("affected hazard lookup failed");
        return data ?? [];
      });
      const ids = [...new Set(hazardIdList(rows.map((row) => row.hazard_id)))];
      // Spec 20.2: a blocked device's events are kept but stop counting. Move the
      // centres first (SQL), then rescore (packages/core). Blocking may demote a
      // confirmed hazard; unblocking may confirm one again.
      const rpc = supabaseRpc(context.db);
      for (const id of ids) await rpc("recompute_hazard", { p_hazard_id: id });
      await rescore(context.db, ids, { allowDemotion: action === "block_device" });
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
        .select("geom").eq("id", hazardId).maybeSingle();
      if (hazardError) throw new Error("hazard lookup failed");
      if (!hazard) return errorResponse("hazard not found", 404);
      const { data: updatedHazard, error: updateError } = await context.db.from("hazards")
        .update({ status: "dismissed", status_changed_at: new Date().toISOString(), status_note: "moderator" })
        .eq("id", hazardId).in("status", ["candidate", "confirmed", "possibly_fixed"])
        .select("id").maybeSingle();
      if (updateError) throw new Error("hazard update failed");
      if (!updatedHazard) return errorResponse("hazard not found or no longer eligible for dismissal", 409);
      const { error: zoneError } = await context.db.from("feature_zones").insert({
        geom: hazard.geom,
        reason: parsed.value.reason,
        hazard_id: hazardId,
        created_by: "moderator"
      });
      if (zoneError) throw new Error("feature zone creation failed");
      return jsonResponse({ hazardId, status: "dismissed" });
    }

    // Hide, reopen and merge (issue #28). The SQL functions check is_moderator
    // again, so the database refuses these even if this check were skipped.
    if (action === "hide_hazard" || action === "reopen_hazard") {
      const allowed = ["action", "hazardId"];
      if (Object.keys(parsed.value).some((key) => !allowed.includes(key)) ||
          !Number.isSafeInteger(parsed.value.hazardId) || (parsed.value.hazardId as number) < 1) {
        return errorResponse("hazardId must be a positive integer", 400);
      }
      const { data, error } = await context.db.rpc(
        action === "hide_hazard" ? "moderator_hide_hazard" : "moderator_reopen_hazard",
        { p_moderator_id: context.userId, p_hazard_id: parsed.value.hazardId }
      );
      if (error) {
        if (error.message.includes("not found")) {
          return errorResponse(action === "hide_hazard"
            ? "hazard not found or already hidden"
            : "hazard not found or not hidden, dismissed or archived", 409);
        }
        throw new Error("hazard moderation failed");
      }
      const result = data as { hazardId: number; status: string };
      if (action === "reopen_hazard") {
        // Back to candidate, then the normal rules decide if it is confirmed again.
        await rescore(context.db, [result.hazardId]);
        const { data: hazard } = await context.db.from("hazards")
          .select("status").eq("id", result.hazardId).maybeSingle();
        result.status = hazard?.status ?? result.status;
      }
      return jsonResponse(result);
    }

    if (action === "merge_hazards") {
      const allowed = ["action", "keepHazardId", "mergeHazardId"];
      if (Object.keys(parsed.value).some((key) => !allowed.includes(key)) ||
          !Number.isSafeInteger(parsed.value.keepHazardId) || (parsed.value.keepHazardId as number) < 1 ||
          !Number.isSafeInteger(parsed.value.mergeHazardId) || (parsed.value.mergeHazardId as number) < 1) {
        return errorResponse("keepHazardId and mergeHazardId must be positive integers", 400);
      }
      const { data, error } = await context.db.rpc("moderator_merge_hazards", {
        p_moderator_id: context.userId,
        p_kept: parsed.value.keepHazardId,
        p_gone: parsed.value.mergeHazardId
      });
      if (error) {
        for (const reason of ["hazard not found", "hazards are already one", "hazards have different categories"]) {
          if (error.message.includes(reason)) return errorResponse(reason, 409);
        }
        throw new Error("hazard merge failed");
      }
      const result = data as { kept: number; gone: number };
      await rescore(context.db, [result.kept]);
      return jsonResponse(result);
    }

    // Photos for the road crew priority page (issue #6). Only moderators get them,
    // only for public hazards, and each link works for 1 hour. The photos were
    // blurred outside the pothole on the phone before upload.
    if (action === "photo_urls") {
      const allowed = ["action", "hazardIds"];
      const ids = parsed.value.hazardIds;
      if (Object.keys(parsed.value).some((key) => !allowed.includes(key)) || !Array.isArray(ids) ||
          ids.length < 1 || ids.length > 100 ||
          ids.some((id) => !Number.isSafeInteger(id) || (id as number) < 1)) {
        return errorResponse("hazardIds must be 1 to 100 positive integers", 400);
      }
      const { data: rows, error } = await context.db.from("events")
        .select("hazard_id, photo_path, recorded_at, devices!inner(blocked), hazards!inner(status)")
        .in("hazard_id", ids as number[]).not("photo_path", "is", null)
        .eq("devices.blocked", false).in("hazards.status", ["confirmed", "possibly_fixed"])
        .order("recorded_at", { ascending: false });
      if (error) throw new Error("photo lookup failed");
      const newest = new Map<number, string>();
      for (const row of rows ?? []) {
        if (!newest.has(row.hazard_id)) newest.set(row.hazard_id, row.photo_path);
      }
      const photos: Record<string, string> = {};
      if (newest.size > 0) {
        const { data: signed, error: signingError } = await context.db.storage.from("photos")
          .createSignedUrls([...newest.values()], PARAMS.signedPhotoReadSeconds);
        if (signingError) throw new Error("photo link creation failed");
        const byPath = new Map((signed ?? []).filter((item) => !item.error && item.signedUrl)
          .map((item) => [item.path, item.signedUrl]));
        // A photo the phone never finished uploading has no link.
        for (const [hazardId, path] of newest) {
          const url = byPath.get(path);
          if (url) photos[hazardId] = url;
        }
      }
      return jsonResponse({ photos });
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
