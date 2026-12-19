/** Order of the guided demo. It moves on by itself, about 60 seconds in all. Continue skips ahead. */
export const GUIDED_STEP_MS = 15_000;
export const GUIDED_STEPS = ['crowd', 'alert', 'route', 'incident'] as const;
export type GuidedStep = (typeof GUIDED_STEPS)[number];

/** The step after `step`, the first step when none is running, or null when the demo is done. */
export function nextGuidedStep(step: GuidedStep | null): GuidedStep | null {
  if (step === null) return GUIDED_STEPS[0];
  return GUIDED_STEPS[GUIDED_STEPS.indexOf(step) + 1] ?? null;
}
