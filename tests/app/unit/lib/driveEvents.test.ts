import { describe, expect, it } from 'vitest';
import type { TripEvent } from '../../../../app/src/data/types';
import { pairEvents } from '../../../../app/src/lib/driveEvents';

const base: TripEvent = {
  id: 'x',
  shape: 'pothole',
  severity: 'medium',
  severity_score: 50,
  recorded_at: '2026-01-01T10:00:00.000Z',
  lat: 0,
  lon: 0,
  imu_samples: [],
  model_class: null,
  model_conf: null,
  keep: true,
};

describe('pairEvents', () => {
  it('keeps the camera box when a jolt pairs with a camera detection', () => {
    const camera: TripEvent = {
      ...base,
      id: 'cam',
      kind: 'camera',
      shape: 'pothole',
      peak_g: undefined,
      model_class: 'pothole',
      model_conf: 0.7,
      detection_box: { x: 0.1, y: 0.5, w: 0.2, h: 0.1 },
      size_band: 'medium',
    };
    const jolt: TripEvent = { ...base, id: 'imu', kind: 'imu', peak_g: 1.4, recorded_at: '2026-01-01T10:00:02.000Z' };

    const [merged] = pairEvents([camera], jolt);
    expect(merged).toMatchObject({
      id: 'cam',
      kind: 'paired',
      model_conf: 0.7,
      detection_box: { x: 0.1, y: 0.5, w: 0.2, h: 0.1 },
      size_band: 'medium',
    });
  });
});
