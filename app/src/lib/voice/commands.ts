export type VoiceCommand = { kind: 'mark' } | { kind: 'ask'; question: string };

/** A longer sentence that mentions a pothole is conversation, not a command. */
const MAX_MARK_WORDS = 3;
// one word alone is often misheard, so the app asks for "mark pothole"; the endings
// allow for what the small model writes ("markpot hole", "pothol")
const MARK = /pot ?hol|\bbaches?\b/;
const ASK = /^(?:ask|question|pregunta)\b\s*(.+)$/;

export function parseCommand(transcript: string): VoiceCommand | null {
  const text = transcript
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const ask = ASK.exec(text);
  if (ask) return { kind: 'ask', question: ask[1]! };
  return text.split(' ').length <= MAX_MARK_WORDS && MARK.test(text) ? { kind: 'mark' } : null;
}
