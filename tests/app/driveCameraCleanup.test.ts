// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../app/src/lib/vision/cameraDetector', () => ({
  createCameraDetector: () => ({
    ready: new Promise<void>(() => undefined),
    sendFrame: () => false,
    canTakeFrame: () => false,
    dispose: vi.fn(),
  }),
}));

import { startDriveCamera } from '../../app/src/lib/vision/driveCamera';
import type { DriveCameraSession } from '../../app/src/lib/vision/driveCamera';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('releases camera tracks when stopped while the model is still loading', async () => {
  const trackStop = vi.fn();
  const stream = {
    getTracks: () => [{ stop: trackStop }],
  } as unknown as MediaStream;

  vi.stubGlobal('navigator', {
    ...navigator,
    mediaDevices: {
      getUserMedia: vi.fn().mockResolvedValue(stream),
    },
  });

  const video = {
    srcObject: null as MediaStream | null,
    pause: vi.fn(),
    play: vi.fn().mockResolvedValue(undefined),
    readyState: 0,
  } as unknown as HTMLVideoElement;

  let session: DriveCameraSession | undefined;
  const pending = startDriveCamera(
    video,
    () => undefined,
    () => undefined,
    (early) => {
      session = early;
    },
  );

  await vi.waitFor(() => expect(session).toBeTruthy());
  session!.stop();

  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(trackStop).toHaveBeenCalled();
  expect(video.pause).toHaveBeenCalled();
  expect(video.srcObject).toBeNull();
});
