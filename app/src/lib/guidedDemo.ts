/** Order of the guided demo. The person moves on with Continue, nothing advances by itself. */
export const GUIDED_STEPS = ['crowd', 'permissions', 'alert', 'route', 'incident'] as const;
export type GuidedStep = (typeof GUIDED_STEPS)[number];

/** The step after `step`, the first step when none is running, or null when the demo is done. */
export function nextGuidedStep(step: GuidedStep | null): GuidedStep | null {
  if (step === null) return GUIDED_STEPS[0];
  return GUIDED_STEPS[GUIDED_STEPS.indexOf(step) + 1] ?? null;
}
