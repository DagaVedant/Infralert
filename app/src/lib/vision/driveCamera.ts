import { createCameraDetector } from './cameraDetector';
import { NORMAL_FRAME_MS } from './powerSaver';
import { analyzeFrame, type FrameStats } from './frameStats';
import type { CameraDetection } from './modelPostprocess';

export type DriveCameraSession = {
  stream: MediaStream;
  stop(): void;
  /** Stops looking at frames without closing the camera. */
  setPaused(paused: boolean): void;
};

export async function startDriveCamera(
  video: HTMLVideoElement,
  onDetections: (detections: CameraDetection[]) => void,
  onError: (message: string) => void,
  onSession?: (session: DriveCameraSession) => void,
  onFrameStats?: (stats: FrameStats) => void,
  getFrameIntervalMs: () => number = () => NORMAL_FRAME_MS,
): Promise<DriveCameraSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera capture is not supported by this browser');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 640 },
      height: { ideal: 480 },
      // detection looks twice a second, more frames only heat the phone and fill the clips
      frameRate: { ideal: 15 },
    },
    audio: false,
  });

  let running = true;
  let paused = false;
  let animationFrame = 0;
  let lastFrameAt = 0;
  let lastStatsAt = 0;
  const statsCanvas = onFrameStats ? document.createElement('canvas') : null;
  if (statsCanvas) {
    statsCanvas.width = 32;
    statsCanvas.height = 24;
  }
  const sampleStats = () => {
    try {
      const ctx = statsCanvas?.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, 32, 24);
      onFrameStats?.(analyzeFrame(ctx.getImageData(0, 0, 32, 24).data, 32, 24));
    } catch {
      // stats are optional, never break detection
    }
  };
  let rejectStopped: ((error: Error) => void) | undefined;
  const stopped = new Promise<never>((_, reject) => {
    rejectStopped = reject;
  });
  let stop = () => undefined;
  const detector = createCameraDetector((detections) => {
    onDetections(detections);
  }, (message) => {
    onError(message);
    stop();
  });

  stop = () => {
    if (!running) return;
    running = false;
    cancelAnimationFrame(animationFrame);
    detector.dispose();
    stream.getTracks().forEach((track) => track.stop());
    video.pause();
    video.srcObject = null;
    rejectStopped?.(new DOMException('Aborted', 'AbortError'));
    rejectStopped = undefined;
  };

  const session: DriveCameraSession = { stream, stop, setPaused: (value) => { paused = value; } };
  onSession?.(session);

  try {
    video.srcObject = stream;
    await video.play();
    await Promise.race([detector.ready, stopped]);
    rejectStopped = undefined;
    if (!running) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const processFrame = (now: number) => {
      if (!running) return;
      if (onFrameStats && now - lastStatsAt >= 2000 && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        lastStatsAt = now;
        sampleStats();
      }
      if (
        !paused &&
        detector.canTakeFrame() &&
        now - lastFrameAt >= getFrameIntervalMs() &&
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      ) {
        lastFrameAt = now;
        void createImageBitmap(video)
          .then((bitmap) => {
            if (running) detector.sendFrame(bitmap);
            else bitmap.close();
          })
          .catch((error: unknown) => {
            detector.frameFailed(error instanceof Error ? error.message : 'Camera frame could not be read');
          });
      }
      animationFrame = requestAnimationFrame(processFrame);
    };
    animationFrame = requestAnimationFrame(processFrame);
    return session;
  } catch (error) {
    stop();
    throw error;
  }
}

export async function requestMotionAccess(): Promise<boolean> {
  if (!('DeviceMotionEvent' in window)) return false;
  const motionEvent = window.DeviceMotionEvent as typeof DeviceMotionEvent & {
    requestPermission?: () => Promise<'granted' | 'denied'>;
  };
  if (typeof motionEvent.requestPermission !== 'function') return true;
  try {
    return (await motionEvent.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}
