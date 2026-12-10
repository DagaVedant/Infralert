import { PARAMS } from "./params.js";

export interface ScoreInput {
  model: number;
  weightedTrips: number;
  shape: number;
  newestHitAgeMs: number;
  hasClassDetection: boolean;
  distinctDevices: number;
  potholeShapeDevices?: number;
  category: "pothole" | "crack";
}

export interface ScoreResult {
  score: number;
  parts: { model: number; crowd: number; shape: number; recency: number };
  confirmed: boolean;
  gates: {
    classDetection: boolean;
    multipleDevices: boolean;
    potholeShapeDevices: boolean;
    score: boolean;
  };
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

export function calculateScore(input: ScoreInput): ScoreResult {
  const model = unit(input.model);
  const trips = Math.max(0, input.weightedTrips);
  const crowd = unit(1 - Math.exp(-PARAMS.crowdDecay * (trips - 1)));
  const shape = unit(input.shape);
  const recency = input.newestHitAgeMs <= PARAMS.recencyFullMs
    ? 1
    : input.newestHitAgeMs >= PARAMS.recencyZeroMs
      ? 0
      : 1 - (input.newestHitAgeMs - PARAMS.recencyFullMs) /
        (PARAMS.recencyZeroMs - PARAMS.recencyFullMs);
  const score = PARAMS.scoreWeights.model * model +
    PARAMS.scoreWeights.crowd * crowd +
    PARAMS.scoreWeights.shape * shape +
    PARAMS.scoreWeights.recency * recency;
  const gates = {
    classDetection: input.hasClassDetection,
    multipleDevices: input.distinctDevices >= 2,
    potholeShapeDevices: input.category !== "pothole" || (input.potholeShapeDevices ?? 0) >= 2,
    score: score >= PARAMS.confirmationScore
  };
  return { score, parts: { model, crowd, shape, recency }, gates, confirmed: Object.values(gates).every(Boolean) };
}
