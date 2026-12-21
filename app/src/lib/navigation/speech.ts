/**
 * Spoken guidance. Turn instructions go first; a hazard alert waits in the
 * queue and is never dropped (spec 30.4).
 */
import { getSettings, LANGUAGE_TAG } from '../settings';

export type SpeechKind = 'turn' | 'hazard' | 'info';

type Synth = Pick<SpeechSynthesis, 'speak' | 'cancel'>;
type UtteranceFactory = (text: string) => SpeechSynthesisUtterance;

/** An utterance in the language saved in Settings, with a matching voice when the device has one. */
export function makeSpeechUtterance(text: string): SpeechSynthesisUtterance {
  const { language } = getSettings();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = LANGUAGE_TAG[language];
  if (language === 'es' && typeof speechSynthesis !== 'undefined') {
    const voice = speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('es'));
    if (voice) utterance.voice = voice;
  }
  return utterance;
}

export class SpeechQueue {
  private queue: { text: string; kind: SpeechKind; onDone?: () => void }[] = [];
  private current: { text: string; kind: SpeechKind; onDone?: () => void } | null = null;
  private speaking = false;
  private enabled = true;

  constructor(
    private readonly synth: Synth | null = typeof window !== 'undefined' && 'speechSynthesis' in window
      ? window.speechSynthesis
      : null,
    private readonly makeUtterance: UtteranceFactory = makeSpeechUtterance,
  ) {}

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.clear();
  }

  /** onDone runs once the text is spoken, cut off or dropped. */
  say(text: string, kind: SpeechKind, onDone?: () => void): void {
    if (!this.enabled || !this.synth || !text) {
      onDone?.();
      return;
    }
    if (kind === 'turn') {
      // newer turn prompts replace older ones still waiting, and go ahead of hazards
      this.queue = this.queue.filter((item) => item.kind !== 'turn');
      const firstOther = this.queue.findIndex((item) => item.kind !== 'turn');
      this.queue.splice(firstOther < 0 ? this.queue.length : firstOther, 0, { text, kind, onDone });
    } else {
      this.queue.push({ text, kind, onDone });
    }
    // hazard alerts interrupt a spoken answer (issue #71)
    if (kind === 'hazard' && this.current?.kind === 'info') {
      const cut = this.current;
      this.current = null;
      this.speaking = false;
      this.synth.cancel();
      cut.onDone?.();
    }
    this.next();
  }

  pending(): string[] {
    return this.queue.map((item) => item.text);
  }

  clear(): void {
    const dropped = this.current ? [this.current, ...this.queue] : this.queue;
    this.current = null;
    this.queue = [];
    this.speaking = false;
    this.synth?.cancel();
    for (const item of dropped) item.onDone?.();
  }

  private next(): void {
    if (this.speaking || !this.synth) return;
    const item = this.queue.shift();
    if (!item) return;
    this.speaking = true;
    this.current = item;
    const utterance = this.makeUtterance(item.text);
    const done = () => {
      // a cancelled utterance reports late, after another one has started
      if (this.current !== item) return;
      this.current = null;
      item.onDone?.();
      this.speaking = false;
      this.next();
    };
    utterance.onend = done;
    utterance.onerror = done;
    this.synth.speak(utterance);
  }
}
