import type { HazardStatus } from "./api.ts";
import { summarizeHazard, type HazardEvidence } from "./hazard.ts";

/**
 * Calls one database function by name with named arguments and returns its result.
 * The edge functions pass Supabase's `rpc`; the database tests pass PGlite. That
 * way the server and the tests run exactly the same scoring code.
 */
export type RpcCall = (name: string, args: Record<string, unknown>) => Promise<unknown>;

export interface RescoreResult {
  hazardId: number;
  before: HazardStatus;
  after: HazardStatus;
}

/**
 * Rescores one hazard: read its evidence from SQL, summarize it with
 * packages/core (score, DTW, severity, lane, status), then store the summary.
 * Returns null when the hazard no longer exists.
 */
export async function rescoreHazard(
  rpc: RpcCall,
  hazardId: number,
  nowMs: number,
  options: { allowDemotion?: boolean } = {}
): Promise<RescoreResult | null> {
  const evidence = await rpc("hazard_evidence", { p_hazard_id: hazardId }) as HazardEvidence | null;
  if (!evidence) return null;
  const summary = summarizeHazard(evidence, nowMs, options);
  const after = await rpc("apply_hazard_summary", {
    p_hazard_id: hazardId,
    p_expected_status: evidence.status,
    p_summary: summary
  }) as HazardStatus | null;
  return { hazardId, before: evidence.status, after: after ?? evidence.status };
}

/** Rescores several hazards and counts how many became confirmed. */
export async function rescoreHazards(
  rpc: RpcCall,
  hazardIds: readonly number[],
  nowMs: number,
  options: { allowDemotion?: boolean } = {}
): Promise<{ newlyConfirmed: number; results: RescoreResult[] }> {
  const results: RescoreResult[] = [];
  for (const hazardId of [...new Set(hazardIds)]) {
    const result = await rescoreHazard(rpc, hazardId, nowMs, options);
    if (result) results.push(result);
  }
  const newlyConfirmed = results.filter((result) =>
    result.after === "confirmed" && result.before === "candidate").length;
  return { newlyConfirmed, results };
}
