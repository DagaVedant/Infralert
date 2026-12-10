import { PARAMS } from "../../../packages/core/params.ts";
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

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return optionsResponse();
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
    const photoPath = detail.photoPath;
    delete detail.photoPath;
    detail.photoUrl = null;
    if ((detail.status === "confirmed" || detail.status === "possibly_fixed") &&
        typeof photoPath === "string") {
      const { data: signed, error: signingError } = await db.storage
        .from("photos")
        .createSignedUrl(photoPath, PARAMS.signedPhotoReadSeconds);
      if (signingError || !signed) throw new Error("photo URL creation failed");
      detail.photoUrl = signed.signedUrl;
    }
    return jsonResponse(detail);
  } catch (error) {
    return failureResponse(error);
  }
});
