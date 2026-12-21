/** Cuts a microphone stream into single utterances by loudness, so the model only hears speech. */
const THRESHOLD = 0.015;
const END_SILENCE_S = 0.6;
const MIN_VOICED_S = 0.25;
export const MAX_UTTERANCE_S = 8;

export class Segmenter {
  private chunks: Float32Array[] = [];
  private total = 0;
  private voiced = 0;
  private silence = 0;

  constructor(private readonly sampleRate: number) {}

  reset(): void {
    this.chunks = [];
    this.total = 0;
    this.voiced = 0;
    this.silence = 0;
  }

  /** Returns a finished utterance, or null while there is none. */
  push(chunk: Float32Array): Float32Array | null {
    let sum = 0;
    for (const v of chunk) sum += v * v;
    const loud = Math.sqrt(sum / chunk.length) >= THRESHOLD;
    if (!loud && this.chunks.length === 0) return null;
    const seconds = chunk.length / this.sampleRate;
    this.chunks.push(chunk.slice());
    this.total += seconds;
    if (loud) {
      this.voiced += seconds;
      this.silence = 0;
    } else {
      this.silence += seconds;
    }
    if (this.silence < END_SILENCE_S && this.total < MAX_UTTERANCE_S) return null;
    const enough = this.voiced >= MIN_VOICED_S;
    const audio = new Float32Array(this.chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of this.chunks) {
      audio.set(c, at);
      at += c.length;
    }
    this.reset();
    return enough ? audio : null;
  }
}
