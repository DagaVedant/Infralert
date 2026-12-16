/**
 * Spoken guidance. Turn instructions go first; a hazard alert waits in the
 * queue and is never dropped (spec 30.4).
 */
export type SpeechKind = 'turn' | 'hazard' | 'info';

type Synth = Pick<SpeechSynthesis, 'speak' | 'cancel'>;
type UtteranceFactory = (text: string) => SpeechSynthesisUtterance;

export class SpeechQueue {
  private queue: { text: string; kind: SpeechKind }[] = [];
  private speaking = false;
  private enabled = true;

  constructor(
    private readonly synth: Synth | null = typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis
      : null,
    private readonly makeUtterance: UtteranceFactory = (text) => new SpeechSynthesisUtterance(text),
  ) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  say(text: string, kind: SpeechKind): void {
    if (!this.enabled || !this.synth || !text) return;
    if (kind === 'turn') {
      // newer turn prompts replace older ones still waiting, and go ahead of hazards
      this.queue = this.queue.filter((item) => item.kind !== 'turn');
      const firstOther = this.queue.findIndex((item) => item.kind !== 'turn');
      this.queue.splice(firstOther < 0 ? this.queue.length : firstOther, 0, { text, kind });
    } else {
      this.queue.push({ text, kind });
    }
    this.next();
  }

  pending(): string[] {
    return this.queue.map((item) => item.text);
  }

  clear(): void {
    this.queue = [];
    this.speaking = false;
    this.synth?.cancel();
  }

  private next(): void {
    if (this.speaking || !this.synth) return;
    const item = this.queue.shift();
    if (!item) return;
    this.speaking = true;
    const utterance = this.makeUtterance(item.text);
    const done = () => {
      this.speaking = false;
      this.next();
    };
    utterance.onend = done;
    utterance.onerror = done;
    this.synth.speak(utterance);
  }
}
