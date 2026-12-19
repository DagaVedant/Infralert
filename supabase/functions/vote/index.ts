import { PARAMS } from "../../../packages/core/params.ts";
import { validateVote } from "../../../packages/core/validate.ts";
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
    const validated = validateVote(parsed.value);
    if (validated.error || !validated.value) return errorResponse(validated.error ?? "invalid request", 400);
    const allowed = await consumeLimit(
      context.db, context.userId, "votes", PARAMS.limits.votesPerDay,
      PARAMS.rateWindowsSeconds.day
    );
    if (!allowed) return errorResponse("rate limit exceeded", 429, {
      "Retry-After": String(PARAMS.rateWindowsSeconds.day)
    });

    const { data: voteResult, error } = await context.db.rpc("apply_vote", {
      p_device_id: context.userId,
      p_hazard_id: validated.value.hazardId,
      p_vote: validated.value.vote,
      p_reason: validated.value.reason ?? null,
      p_fixed_votes_to_archive: PARAMS.fixedVotesToArchive,
      p_not_pothole_votes_to_dismiss: PARAMS.notPotholeVotesToDismiss
    });
    if (error) {
      if (error.message.includes("already voted")) {
        return errorResponse("one vote per hazard every 24 hours", 409);
      }
      if (error.message.includes("device blocked")) return errorResponse("device blocked", 403);
      if (error.message.includes("hazard not found")) return errorResponse("hazard not found", 404);
      if (error.message.includes("not votable")) return errorResponse("hazard is not votable", 403);
      throw new Error("vote transaction failed");
    }
    const applied = voteResult as { hazardId?: number; status?: string } | null;
    const { data, error: detailError } = await context.db.rpc("hazard_details", {
      p_hazard_id: applied?.hazardId ?? validated.value.hazardId,
      p_device_id: context.userId
    });
    if (data && typeof data === "object") {
      const detail = data as Record<string, unknown>;
      return jsonResponse({
        id: detail.id,
        category: detail.category,
        status: detail.status,
        severity: detail.severity,
        lat: detail.lat,
        lon: detail.lon,
        heading: detail.heading,
        trips: detail.trips,
        devices: detail.devices,
        firstSeen: detail.firstSeen,
        lastSeen: detail.lastSeen,
        aiVerified: detail.aiVerified,
        lane: detail.lane,
        mine: detail.mine
      });
    }
    if (applied?.hazardId != null && applied.status) {
      return jsonResponse({ id: applied.hazardId, status: applied.status });
    }
    if (detailError) throw new Error("hazard detail query failed");
    return errorResponse("hazard not found", 404);
  } catch (error) {
    return failureResponse(error);
  }
});
