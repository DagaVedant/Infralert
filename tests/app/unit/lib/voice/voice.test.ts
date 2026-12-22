import { describe, expect, it } from 'vitest';
import { modelMessages, answer } from '../../../../../app/src/lib/assistant';
import { pairEvents, voiceMarkEvent } from '../../../../../app/src/lib/driveEvents';
import { parseCommand } from '../../../../../app/src/lib/voice/commands';
import { Segmenter } from '../../../../../app/src/lib/voice/segment';

describe('voice commands (#61, #71)', () => {
  it('marks only a short call, not talk about potholes', () => {
    expect(parseCommand('Mark pothole.')).toEqual({ kind: 'mark' });
    expect(parseCommand('Markpot hole.')).toEqual({ kind: 'mark' });
    expect(parseCommand('Mark Pothol')).toEqual({ kind: 'mark' });
    expect(parseCommand(' Big pot hole! ')).toEqual({ kind: 'mark' });
    expect(parseCommand('Bache.')).toEqual({ kind: 'mark' });
    expect(parseCommand('did you see that pothole yesterday')).toBeNull();
    expect(parseCommand('turn left here')).toBeNull();
  });

  it('takes the rest of the sentence as the question', () => {
    expect(parseCommand('Question, is there a pothole on Main Street?'))
      .toEqual({ kind: 'ask', question: 'is there a pothole on main street' });
  });

  it('returns one utterance after speech is followed by silence and drops clicks', () => {
    const chunk = (level: number) => new Float32Array(1600).fill(level); // 0.1 s
    const s = new Segmenter(16000);
    const feed = (levels: number[]) => levels.map((l) => s.push(chunk(l))).filter((a) => a !== null);
    expect(feed([0, 0])).toEqual([]);
    expect(feed([0.2, 0.2, 0.2, 0.2, 0, 0, 0, 0, 0, 0, 0])).toHaveLength(1);
    expect(feed([0.2, 0, 0, 0, 0, 0, 0, 0])).toEqual([]);
  });
});

describe('voice marks and city answers (#61, #70)', () => {
  const mark = (id: string) =>
    voiceMarkEvent(id, { lat: 40, lon: -75, accuracyM: 5, heading: 90, speedKmh: 30 });

  it('adds a voice mark without pairing it with a jolt at the same spot', () => {
    const jolt = { ...mark('a'), kind: 'imu' as const, peak_g: 1.2 };
    expect(pairEvents([jolt], mark('b'))).toHaveLength(2);
    expect(pairEvents([mark('b')], jolt)).toHaveLength(2);
  });

  it('finds a city claim page and gives the model only the found text', () => {
    const found = answer('how long do I have to file a claim in New York City', null);
    expect(found.hits.map((h) => h.text).join(' ')).toContain('90 days');
    expect(modelMessages('q', found.hits)[1]!.content).toContain('90 days');
  });
});
