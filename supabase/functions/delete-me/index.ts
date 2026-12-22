import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import {
  authenticate,
  failureResponse,
  isResponse,
  jsonResponse,
  methodNotAllowed,
  serve
} from "../_shared/http.ts";
import { hazardIdList, rescore } from "../_shared/rescore.ts";

// Every photo a device uploads is stored under "<device id>/". Listing the folder
// also catches photos whose rows were already gone (for example a failed upload).
async function removePhotoFolder(db: SupabaseClient, userId: string): Promise<number> {
  let removed = 0;
  while (true) {
    const { data: files, error } = await db.storage.from("photos").list(userId, { limit: 100 });
    if (error) throw new Error("photo listing failed");
    if (!files || files.length === 0) return removed;
    const paths = files.map((file) => `${userId}/${file.name}`);
    const { error: removeError } = await db.storage.from("photos").remove(paths);
    if (removeError) throw new Error("photo cleanup failed");
    removed += paths.length;
  }
}

// Spec 16.5 and 30.7: removes the device's events, IMU windows, photos, passes,
// votes, manual reports and synced settings, rescores every affected hazard (which
// may drop it back to candidate or remove it), then deletes the account itself,
// including the email address if the person signed in.
serve(async (request: Request): Promise<Response> => {
  if (request.method !== "POST") return methodNotAllowed("POST, OPTIONS");

  try {
    const context = await authenticate(request);
    if (isResponse(context)) return context;

    const { data, error } = await context.db.rpc("delete_device_data", {
      p_device_id: context.userId
    });
    if (error || !data || typeof data !== "object") throw new Error("account data deletion failed");
    const counts = data as Record<string, unknown>;
    await rescore(context.db, hazardIdList(counts.hazardIds), { allowDemotion: true });
    delete counts.hazardIds;
    // after the rows, so a failed deletion keeps the photos they point to
    const photos = await removePhotoFolder(context.db, context.userId);

    const { error: authError } = await context.db.auth.admin.deleteUser(context.userId);
    if (authError) throw new Error("account deletion failed after data cleanup");
    return jsonResponse({ deleted: { ...counts, photos, account: 1 } });
  } catch (error) {
    return failureResponse(error);
  }
});
