// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startEventClipBuffer } from '../../app/src/lib/vision/eventClipRecorder';
import { saveTripClip } from '../../app/src/lib/tripClips';

vi.mock('../../app/src/lib/tripClips', () => ({ saveTripClip: vi.fn() }));

const recorders: FakeMediaRecorder[] = [];

class FakeMediaRecorder extends EventTarget {
  static isTypeSupported() {
    return true;
  }

  state: RecordingState = 'inactive';

  constructor(_stream: MediaStream, _options?: MediaRecorderOptions) {
    super();
    recorders.push(this);
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.dispatchEvent(new Event('stop'));
  }

  emitChunk(text: string) {
    const data = new Event('dataavailable');
    Object.defineProperty(data, 'data', {
      value: new Blob([text], { type: 'video/webm' }),
    });
    this.dispatchEvent(data);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(saveTripClip).mockReset();
  recorders.length = 0;
});

describe('event clip pre-roll', () => {
  it('saves frames that were buffered before the detection', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.mocked(saveTripClip).mockResolvedValue();

    const buffer = startEventClipBuffer({} as MediaStream);
    expect(recorders.length).toBeGreaterThanOrEqual(1);

    const rolling = recorders[0]!;
    rolling.emitChunk('before-detection');

    const onSaved = vi.fn();
    const onError = vi.fn();
    buffer.capture('event-pre-roll', onSaved, onError);
    rolling.emitChunk('after-detection');

    await vi.advanceTimersByTimeAsync(2_000);
    await vi.waitFor(() => expect(saveTripClip).toHaveBeenCalledOnce());

    const [savedEventId, savedClip] = vi.mocked(saveTripClip).mock.calls[0]!;
    expect(savedEventId).toBe('event-pre-roll');
    const text = await savedClip.text();
    expect(text).toContain('before-detection');
    expect(text).toContain('after-detection');
    expect(onSaved).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();

    buffer.stop();
  });
});
