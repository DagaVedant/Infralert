import { PARAMS } from "../../../packages/core/params.ts";
import {
  authenticate,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  optionsResponse
} from "../_shared/http.ts";

// "Download my data" (issue #7): everything stored for the signed-in device, as
// one JSON file. Photos are included as signed links that work for 1 hour. The
// public `export` function stays separate and never contains device data.
Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "GET") return methodNotAllowed("GET, OPTIONS");

  try {
    const context = await authenticate(request);
    if (isResponse(context)) return context;
    const { data, error } = await context.db.rpc("device_data_export", {
      p_device_id: context.userId
    });
    if (error || !data || typeof data !== "object") throw new Error("data export failed");
    const exported = data as Record<string, unknown>;

    const { data: auth } = await context.db.auth.admin.getUserById(context.userId);
    exported.account = {
      email: auth?.user?.email ?? null,
      signedIn: Boolean(auth?.user?.email),
      createdAt: auth?.user?.created_at ?? null
    };

    const photoPaths = new Set<string>();
    for (const key of ["events", "reports"]) {
      const rows = Array.isArray(exported[key]) ? exported[key] as Record<string, unknown>[] : [];
      for (const row of rows) if (typeof row.photoPath === "string") photoPaths.add(row.photoPath);
    }
    const photos: { path: string; url: string | null }[] = [];
    if (photoPaths.size > 0) {
      const { data: signed, error: signingError } = await context.db.storage.from("photos")
        .createSignedUrls([...photoPaths], PARAMS.signedPhotoReadSeconds);
      if (signingError) throw new Error("photo link creation failed");
      for (const item of signed ?? []) {
        // A photo the phone never finished uploading has no link.
        if (item.path) photos.push({ path: item.path, url: item.error ? null : item.signedUrl });
      }
    }
    exported.photos = photos;

    const day = new Date().toISOString().slice(0, 10);
    return jsonResponse(exported, 200, {
      "Content-Disposition": `attachment; filename="infralert-my-data-${day}.json"`,
      "Cache-Control": "no-store"
    });
  } catch (error) {
    return failureResponse(error);
  }
});
