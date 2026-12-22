// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startEventClipBuffer } from '../../../../../app/src/lib/vision/eventClipRecorder';
import { saveTripClip } from '../../../../../app/src/lib/tripClips';

vi.mock('../../../../../app/src/lib/tripClips', () => ({ saveTripClip: vi.fn() }));

class FakeMediaRecorder extends EventTarget {
  static isTypeSupported() {
    return true;
  }

  state: RecordingState = 'inactive';

  constructor(_stream: MediaStream, _options?: MediaRecorderOptions) {
    super();
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    const data = new Event('dataavailable');
    Object.defineProperty(data, 'data', { value: new Blob(['frame'], { type: 'video/webm' }) });
    this.dispatchEvent(data);
    this.dispatchEvent(new Event('stop'));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.mocked(saveTripClip).mockReset();
});

describe('event clip recording', () => {
  it('stores the recorded clip under the event id when recording stops', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder);
    vi.mocked(saveTripClip).mockResolvedValue();
    const onSaved = vi.fn();
    const onError = vi.fn();

    const buffer = startEventClipBuffer({} as MediaStream);
    buffer.capture('event-1', onSaved, onError);
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.waitFor(() => expect(saveTripClip).toHaveBeenCalledOnce());

    const [savedEventId, savedClip] = vi.mocked(saveTripClip).mock.calls[0]!;
    expect(savedEventId).toBe('event-1');
    expect(savedClip.type).toMatch(/^video\/webm/);
    expect(savedClip.size).toBe(5);
    expect(onSaved).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();

    buffer.stop();
  });
});
