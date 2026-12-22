import { describe, expect, it } from 'vitest';
import { explainDetection } from '../../../../../app/src/lib/vision/detectionExplain';

describe('explainDetection', () => {
  it('counts a detection at or above its class threshold', () => {
    expect(explainDetection('pothole', 0.82)).toEqual({
      category: 'pothole',
      confidence: 0.82,
      threshold: 0.3,
      counted: true,
    });
    expect(explainDetection('crack', 0.4)?.counted).toBe(true);
  });

  it('marks a detection below its class threshold as not counted', () => {
    expect(explainDetection('crack', 0.44, { pothole: 0.3, crack: 0.5 })?.counted).toBe(false);
  });

  it('returns null when no class or no finite confidence was kept', () => {
    expect(explainDetection(null, null)).toBeNull();
    expect(explainDetection('pothole', null)).toBeNull();
    expect(explainDetection('pothole', Number.NaN)).toBeNull();
    expect(explainDetection('bump', 0.9)).toBeNull();
  });
});
