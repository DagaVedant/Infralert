/** Order of the guided demo. Each step is shown for GUIDED_STEP_MS, then the next one starts. */
export const GUIDED_STEPS = ['crowd', 'alert', 'route', 'incident'] as const;
export type GuidedStep = (typeof GUIDED_STEPS)[number];
export const GUIDED_STEP_MS = 7000;

/** The step after `step`, the first step when none is running, or null when the demo is done. */
export function nextGuidedStep(step: GuidedStep | null): GuidedStep | null {
  if (step === null) return GUIDED_STEPS[0];
  return GUIDED_STEPS[GUIDED_STEPS.indexOf(step) + 1] ?? null;
}
