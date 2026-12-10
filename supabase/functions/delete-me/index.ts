import {
  authenticate,
  errorResponse,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  optionsResponse
} from "../_shared/http.ts";

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") return optionsResponse();
  if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS");

  try {
    const context = await authenticate(request);
    if (isResponse(context)) return context;
    const photoPaths = new Set<string>();
    let offset = 0;
    while (true) {
      const { data: events, error: eventError } = await context.db.from("events")
        .select("photo_path").eq("device_id", context.userId).not("photo_path", "is", null)
        .range(offset, offset + 999);
      const { data: reports, error: reportError } = await context.db.from("reports")
        .select("photo_path").eq("device_id", context.userId).not("photo_path", "is", null)
        .range(offset, offset + 999);
      if (eventError || reportError || !events || !reports) throw new Error("photo cleanup lookup failed");
      for (const row of [...events, ...reports]) {
        if (typeof row.photo_path === "string") photoPaths.add(row.photo_path);
      }
      if (events.length < 1000 && reports.length < 1000) break;
      offset += 1000;
    }
    const paths = [...photoPaths];
    for (let index = 0; index < paths.length; index += 100) {
      const { error } = await context.db.storage.from("photos").remove(paths.slice(index, index + 100));
      if (error) throw new Error("photo cleanup failed");
    }

    const { data, error } = await context.db.rpc("delete_device_data", {
      p_device_id: context.userId
    });
    if (error || !data || typeof data !== "object") throw new Error("account data deletion failed");
    const { error: authError } = await context.db.auth.admin.deleteUser(context.userId);
    if (authError) throw new Error("anonymous account deletion failed after data cleanup");
    return jsonResponse({ deleted: data });
  } catch (error) {
    return failureResponse(error);
  }
});
