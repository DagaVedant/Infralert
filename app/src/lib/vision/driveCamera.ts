import { createCameraDetector } from './cameraDetector';
import type { CameraDetection } from './modelPostprocess';

export type DriveCameraSession = {
  stream: MediaStream;
  stop(): void;
};

export async function startDriveCamera(
  video: HTMLVideoElement,
  onDetections: (detections: CameraDetection[]) => void,
  onError: (message: string) => void,
  onSession?: (session: DriveCameraSession) => void,
): Promise<DriveCameraSession> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera capture is not supported by this browser');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 640 },
      height: { ideal: 480 },
    },
    audio: false,
  });

  let running = true;
  let animationFrame = 0;
  let lastFrameAt = 0;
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

  const session: DriveCameraSession = { stream, stop };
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
      if (
        now - lastFrameAt >= 500 &&
        video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA
      ) {
        lastFrameAt = now;
        void createImageBitmap(video)
          .then((bitmap) => {
            if (running) detector.sendFrame(bitmap);
            else bitmap.close();
          })
          .catch((error: unknown) => {
            onError(error instanceof Error ? error.message : 'Camera frame could not be read');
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
