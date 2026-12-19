import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { rescoreHazards, type RpcCall } from "../../../packages/core/rescore.ts";

/** Supabase's rpc() in the shape packages/core/rescore.ts expects. Throws on error. */
export function supabaseRpc(db: SupabaseClient): RpcCall {
  return async (name, args) => {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error(`${name} failed: ${error.message}`);
    return data;
  };
}

/**
 * Score, DTW, severity, lane and status for each hazard, computed with the same
 * packages/core code the phone and the simulator use (spec 11.5, 11.6, 30.1, 30.2).
 * `allowDemotion` is for evidence being removed: delete my data or a blocked device.
 */
export async function rescore(
  db: SupabaseClient,
  hazardIds: readonly number[],
  options: { allowDemotion?: boolean } = {}
): Promise<{ newlyConfirmed: number }> {
  const { newlyConfirmed } = await rescoreHazards(supabaseRpc(db), hazardIds, Date.now(), options);
  return { newlyConfirmed };
}

export function hazardIdList(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((id): id is number => Number.isSafeInteger(id)) : [];
}
