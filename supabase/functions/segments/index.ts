import { PARAMS } from "../../../packages/core/params.ts";
import { validateSegmentRequest } from "../../../packages/core/validate.ts";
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

serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS");

  try {
    const context = await authenticate(request);
    if (isResponse(context)) return context;
    const parsed = await readJson(request);
    if (parsed.response) return parsed.response;
    const validated = validateSegmentRequest(parsed.value);
    if (validated.error || !validated.value) return errorResponse(validated.error ?? "invalid request", 400);

    const allowed = await consumeLimit(
      context.db, context.userId, "segments", PARAMS.limits.segmentUploadsPerHour,
      PARAMS.rateWindowsSeconds.hour
    );
    if (!allowed) {
      return errorResponse("rate limit exceeded", 429, {
        "Retry-After": String(PARAMS.rateWindowsSeconds.hour)
      });
    }

    const { data, error } = await context.db.rpc("submit_road_segments", {
      p_device_id: context.userId,
      p_trip_id: validated.value.tripId,
      p_cells: validated.value.cells
    });
    if (error || typeof data !== "number") throw new Error("road segment write failed");
    return jsonResponse({ accepted: data });
  } catch (error) {
    return failureResponse(error);
  }
});
