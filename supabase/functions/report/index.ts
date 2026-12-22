import { PARAMS } from "../../../packages/core/params.ts";
import { isHazardCategory, validatePhotoMeta } from "../../../packages/core/validate.ts";
import {
  authenticate,
  consumeLimit,
  errorResponse,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  isRecord,
  photoUploadUrl,
  rateLimited,
  serve,
  readJson,
  uuidPattern
} from "../_shared/http.ts";
import { rescore } from "../_shared/rescore.ts";

serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS");

  try {
    const context = await authenticate(request);
    if (isResponse(context)) return context;
    const parsed = await readJson(request);
    if (parsed.response) return parsed.response;
    const body = parsed.value;
    if (!isRecord(body)) return errorResponse("body must be an object", 400);
    const allowed = ["clientId", "category", "lat", "lon", "approxLocation", "notes", "hasPhoto", "photo", "sameAsHazardId", "recurrenceOf"];
    const unknown = Object.keys(body).find((key) => !allowed.includes(key));
    if (unknown) return errorResponse(`${unknown} is not allowed`, 400);
    if (typeof body.clientId !== "string" ||
        !uuidPattern.test(body.clientId)) {
      return errorResponse("clientId must be a UUID", 400);
    }
    if (!isHazardCategory(body.category)) return errorResponse("category is invalid", 400);
    if (typeof body.lat !== "number" || !Number.isFinite(body.lat) || body.lat < -90 || body.lat > 90) {
      return errorResponse("lat must be a number between -90 and 90", 400);
    }
    if (typeof body.lon !== "number" || !Number.isFinite(body.lon) || body.lon < -180 || body.lon > 180) {
      return errorResponse("lon must be a number between -180 and 180", 400);
    }
    if (typeof body.approxLocation !== "boolean" || typeof body.hasPhoto !== "boolean") {
      return errorResponse("approxLocation and hasPhoto must be booleans", 400);
    }
    if (body.notes !== undefined && (typeof body.notes !== "string" || body.notes.length > 500)) {
      return errorResponse("notes must be plain text up to 500 characters", 400);
    }
    if (body.hasPhoto) {
      const photo = validatePhotoMeta(body.photo, "");
      if (photo.error) return errorResponse(photo.error, 400);
    } else if (body.photo !== undefined) {
      return errorResponse("photo must be absent when hasPhoto is false", 400);
    }
    if (body.sameAsHazardId !== undefined && body.recurrenceOf !== undefined) {
      return errorResponse("choose either sameAsHazardId or recurrenceOf", 400);
    }
    for (const field of ["sameAsHazardId", "recurrenceOf"] as const) {
      if (body[field] !== undefined && (!Number.isSafeInteger(body[field]) || (body[field] as number) < 1)) {
        return errorResponse(`${field} must be a positive integer`, 400);
      }
    }

    const allowedByRate = await consumeLimit(
      context.db, context.userId, "reports", PARAMS.limits.reportsPerDay,
      PARAMS.rateWindowsSeconds.day
    );
    if (!allowedByRate) return rateLimited(PARAMS.rateWindowsSeconds.day);

    const { data, error } = await context.db.rpc("submit_manual_report", {
      p_device_id: context.userId,
      p_client_id: body.clientId,
      p_category: body.category,
      p_lat: body.lat,
      p_lon: body.lon,
      p_approx_location: body.approxLocation,
      p_notes: body.notes ?? null,
      p_has_photo: body.hasPhoto,
      p_same_as_hazard_id: body.sameAsHazardId ?? null,
      p_recurrence_of: body.recurrenceOf ?? null,
      p_radius_m: PARAMS.manualCommunityRadiusM,
      p_window_seconds: PARAMS.manualCommunityWindowMs / 1000,
      p_min_devices: PARAMS.manualOtherConfirmDevices
    });
    if (error) {
      if (error.message.includes("device blocked")) return errorResponse("device blocked", 403);
      throw new Error("manual report transaction failed");
    }
    if (!data || typeof data !== "object") throw new Error("manual report transaction failed");

    const result = data as Record<string, unknown>;
    if (typeof result.hazardId === "number") await rescore(context.db, [result.hazardId]);
    const response: Record<string, unknown> = {
      reportId: result.reportId,
      hazardId: result.hazardId,
      nearby: result.nearby
    };
    if (typeof result.duplicateOf === "number") response.duplicateOf = result.duplicateOf;
    if (typeof result.uploadPath === "string") {
      response.uploadUrl = await photoUploadUrl(context.db, result.uploadPath);
    }
    return jsonResponse(response);
  } catch (error) {
    return failureResponse(error);
  }
});
