import { PARAMS } from "../../../packages/core/params.ts";
import { validateIngestRequest } from "../../../packages/core/validate.ts";
import {
  authenticate,
  errorResponse,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  photoUploadUrl,
  rateLimited,
  serve,
  readJson
} from "../_shared/http.ts";
import { hazardIdList, rescore } from "../_shared/rescore.ts";

serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS");

  try {
    const context = await authenticate(request);
    if (isResponse(context)) return context;
    const parsed = await readJson(request);
    if (parsed.response) return parsed.response;
    const validated = validateIngestRequest(parsed.value);
    if (validated.error || !validated.value) return errorResponse(validated.error ?? "invalid request", 400);

    const { data, error } = await context.db.rpc("ingest_batch_limited", {
      p_device_id: context.userId,
      p_trip: validated.value.trip,
      p_events: validated.value.events,
      p_passes: validated.value.passes,
      p_events_limit: PARAMS.limits.eventsPerHour,
      p_passes_limit: PARAMS.limits.passesPerHour,
      p_window_seconds: PARAMS.rateWindowsSeconds.hour
    });
    if (!error && data === null) return rateLimited(PARAMS.rateWindowsSeconds.hour);
    if (error || !data || typeof data !== "object") throw new Error("ingest transaction failed");

    const result = data as Record<string, unknown>;
    // Scores and status come from packages/core, not SQL (issue #26).
    const touched = hazardIdList(result.touchedHazards);
    delete result.touchedHazards;
    const { newlyConfirmed } = await rescore(context.db, touched);
    result.newlyConfirmed = newlyConfirmed;

    // Photos (issue #6): the phone has already cropped and blurred them (spec 16.2).
    // validateIngestRequest checked the declared type, size and pixels, and the
    // private bucket refuses anything over 400 KB or not JPEG or WebP.
    const requestedPhotos = Array.isArray(result.photoUploads) ? result.photoUploads : [];
    const photoUploads: { clientId: string; uploadUrl: string }[] = [];
    for (const item of requestedPhotos) {
      if (typeof item !== "object" || item === null) continue;
      const photo = item as Record<string, unknown>;
      if (typeof photo.clientId !== "string" || typeof photo.path !== "string") continue;
      photoUploads.push({ clientId: photo.clientId, uploadUrl: await photoUploadUrl(context.db, photo.path) });
    }
    return jsonResponse({ ...result, photoUploads });
  } catch (error) {
    return failureResponse(error);
  }
});
