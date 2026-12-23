import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCameraDetector, MAX_FRAME_FAILURES } from '../../../../../app/src/lib/vision/cameraDetector';

afterEach(() => vi.unstubAllGlobals());

describe('camera detector (#185)', () => {
  it('carries on after one failed frame and stops after several in a row', () => {
    let worker!: { onmessage: (event: unknown) => void };
    vi.stubGlobal('Worker', class {
      constructor() { worker = this as unknown as typeof worker; }
      postMessage() {}
      terminate() {}
    });
    const onDetections = vi.fn();
    const onError = vi.fn();
    const detector = createCameraDetector(onDetections, onError);
    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const reply = (data: unknown) => worker.onmessage({ data });

    detector.sendFrame(bitmap);
    reply({ type: 'frameError', message: 'bad frame' });
    expect(detector.sendFrame(bitmap)).toBe(true);
    reply({ type: 'detections', sequence: 2, detections: [] });
    expect(onDetections).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();

    for (let i = 0; i < MAX_FRAME_FAILURES; i += 1) reply({ type: 'frameError', message: 'bad frame' });
    expect(onError).toHaveBeenCalledOnce();
  });

  it('rests for as long as the last frame took before asking for another', () => {
    let worker!: { onmessage: (event: unknown) => void };
    vi.stubGlobal('Worker', class {
      constructor() { worker = this as unknown as typeof worker; }
      postMessage() {}
      terminate() {}
    });
    let now = 1_000;
    vi.stubGlobal('performance', { now: () => now });
    const detector = createCameraDetector(vi.fn(), vi.fn());

    detector.sendFrame({ close: vi.fn() } as unknown as ImageBitmap);
    expect(detector.canTakeFrame()).toBe(false);
    now = 1_800;
    worker.onmessage({ data: { type: 'detections', sequence: 1, detections: [] } });
    now = 2_500;
    expect(detector.canTakeFrame()).toBe(false);
    now = 2_600;
    expect(detector.canTakeFrame()).toBe(true);
  });
});
