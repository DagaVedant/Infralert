import { saveTripClip } from '../tripClips';

/** How long each rolling recorder runs before a newer overlapping one takes over. */
const SEGMENT_MS = 3_000;
/** Keep recording after detection so the clip includes the event itself. */
const POST_DETECT_MS = 2_000;
/** Plenty for 640x480, and a few times smaller than the browser's default. */
const VIDEO_BITS_PER_SECOND = 1_000_000;
/** Max unclaimed rolling recorders kept warm (memory bound). */
const MAX_UNCLAIMED = 2;

export type EventClipBuffer = {
  capture(eventId: string, onSaved: () => void, onError: (error: Error) => void): void;
  stop(): void;
};

type Slot = {
  recorder: MediaRecorder;
  chunks: Blob[];
  startedAt: number;
  claimed: boolean;
  finished: boolean;
  mimeType: string | undefined;
  postTimer: number | null;
  eventId?: string;
  onSaved?: () => void;
  onError?: (error: Error) => void;
};

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
}

/**
 * Keeps overlapping MediaRecorders running while a drive is active so a detection
 * clip can include a few seconds of video from before the event.
 */
export function startEventClipBuffer(stream: MediaStream): EventClipBuffer {
  if (typeof MediaRecorder === 'undefined') {
    return {
      capture(_eventId, _onSaved, onError) {
        onError(new Error('Video recording is not supported by this browser'));
      },
      stop() {},
    };
  }

  const mimeType = pickMimeType();
  const slots: Slot[] = [];
  let closed = false;
  let rotateTimer: number | null = null;

  const removeSlot = (slot: Slot) => {
    const index = slots.indexOf(slot);
    if (index >= 0) slots.splice(index, 1);
  };

  const persistSlot = async (slot: Slot) => {
    const eventId = slot.eventId;
    const onSaved = slot.onSaved;
    const onError = slot.onError;
    if (!eventId || !onSaved || !onError) return;
    const clip = new Blob(slot.chunks, { type: slot.mimeType ?? 'video/webm' });
    slot.chunks.length = 0;
    if (clip.size === 0) {
      onError(new Error('The event video contained no frames'));
      return;
    }
    try {
      await saveTripClip(eventId, clip);
      onSaved();
    } catch (error) {
      onError(error instanceof Error ? error : new Error('Could not save the local event video'));
    }
  };

  const finishSlot = (slot: Slot, save: boolean) => {
    if (slot.finished) return;
    slot.finished = true;
    if (slot.postTimer !== null) {
      window.clearTimeout(slot.postTimer);
      slot.postTimer = null;
    }
    const shouldSave = save && slot.claimed;
    const onStop = () => {
      removeSlot(slot);
      if (shouldSave) void persistSlot(slot);
      else slot.chunks.length = 0;
    };
    if (slot.recorder.state !== 'inactive') {
      slot.recorder.addEventListener('stop', onStop, { once: true });
      try {
        slot.recorder.stop();
      } catch {
        onStop();
      }
    } else {
      onStop();
    }
  };

  const attachRecorder = (recorder: MediaRecorder, slot: Slot) => {
    recorder.addEventListener('dataavailable', (event) => {
      if (event.data.size > 0) slot.chunks.push(event.data);
    });
    recorder.addEventListener(
      'error',
      () => {
        const onError = slot.onError;
        if (slot.claimed && onError) {
          onError(new Error('The browser could not record the event video'));
        }
        finishSlot(slot, false);
      },
      { once: true },
    );
  };

  const createSlot = (): Slot | null => {
    if (closed) return null;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: VIDEO_BITS_PER_SECOND });
    } catch {
      return null;
    }
    const slot: Slot = {
      recorder,
      chunks: [],
      startedAt: Date.now(),
      claimed: false,
      finished: false,
      mimeType,
      postTimer: null,
    };
    attachRecorder(recorder, slot);
    try {
      recorder.start(250);
    } catch {
      return null;
    }
    slots.push(slot);
    return slot;
  };

  const pruneUnclaimed = () => {
    const unclaimed = slots
      .filter((slot) => !slot.claimed && !slot.finished)
      .sort((a, b) => a.startedAt - b.startedAt);
    while (unclaimed.length > MAX_UNCLAIMED) {
      const oldest = unclaimed.shift();
      if (oldest) finishSlot(oldest, false);
    }
  };

  const rotate = () => {
    if (closed) return;
    createSlot();
    pruneUnclaimed();
  };

  const ensureWarm = () => {
    const hasUnclaimed = slots.some((slot) => !slot.claimed && !slot.finished);
    if (!hasUnclaimed) createSlot();
  };

  createSlot();
  rotateTimer = window.setInterval(rotate, SEGMENT_MS);

  return {
    capture(eventId, onSaved, onError) {
      if (closed) {
        onError(new Error('Video recording is not supported by this browser'));
        return;
      }
      const candidates = slots
        .filter((slot) => !slot.claimed && !slot.finished)
        .sort((a, b) => a.startedAt - b.startedAt);
      let slot = candidates[0] ?? createSlot();
      if (!slot) {
        onError(new Error('Could not start event video recording'));
        return;
      }
      slot.claimed = true;
      slot.eventId = eventId;
      slot.onSaved = onSaved;
      slot.onError = onError;
      const claimed = slot;
      slot.postTimer = window.setTimeout(() => finishSlot(claimed, true), POST_DETECT_MS);
      ensureWarm();
    },
    stop() {
      if (closed) return;
      closed = true;
      if (rotateTimer !== null) {
        window.clearInterval(rotateTimer);
        rotateTimer = null;
      }
      for (const slot of [...slots]) {
        finishSlot(slot, slot.claimed);
      }
    },
  };
}
