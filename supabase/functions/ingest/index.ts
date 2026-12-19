import { PARAMS } from "../../../packages/core/params.ts";
import { validateIngestRequest } from "../../../packages/core/validate.ts";
import {
  authenticate,
  consumeLimit,
  errorResponse,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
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

    const eventsAllowed = await consumeLimit(
      context.db, context.userId, "events", PARAMS.limits.eventsPerHour,
      PARAMS.rateWindowsSeconds.hour, validated.value.events.length
    );
    const passesAllowed = await consumeLimit(
      context.db, context.userId, "passes", PARAMS.limits.passesPerHour,
      PARAMS.rateWindowsSeconds.hour, validated.value.passes.length
    );
    if (!eventsAllowed || !passesAllowed) {
      return errorResponse("rate limit exceeded", 429, {
        "Retry-After": String(PARAMS.rateWindowsSeconds.hour)
      });
    }

    const { data, error } = await context.db.rpc("ingest_batch", {
      p_device_id: context.userId,
      p_trip: validated.value.trip,
      p_events: validated.value.events,
      p_passes: validated.value.passes
    });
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
      const { data: signed, error: signingError } = await context.db.storage
        .from("photos")
        .createSignedUploadUrl(photo.path, { upsert: true });
      if (signingError || !signed) throw new Error("photo upload URL creation failed");
      photoUploads.push({ clientId: photo.clientId, uploadUrl: signed.signedUrl });
    }
    return jsonResponse({ ...result, photoUploads });
  } catch (error) {
    return failureResponse(error);
  }
});
