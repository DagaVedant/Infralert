import type { Language } from '../settings';

export type ChatMessage = { role: 'system' | 'user'; content: string };
export type VoiceRequest = { id: number } & (
  | { type: 'transcribe'; audio: Float32Array; language: Language }
  | { type: 'chat'; messages: ChatMessage[] }
  | { type: 'load'; model: 'transcribe' | 'chat' }
);
export type VoiceResponse = { id: number; text?: string; error?: string };

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, (response: VoiceResponse) => void>();

type Job = VoiceRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

function run(job: Job): Promise<string> {
  if (!worker) {
    worker = new Worker(new URL('./voice.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<VoiceResponse>) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
    worker.onerror = () => {
      for (const [id, done] of waiting) done({ id, error: 'voice worker failed' });
      waiting.clear();
      worker?.terminate();
      worker = null;
    };
  }
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    waiting.set(id, (response) =>
      response.error === undefined ? resolve(response.text ?? '') : reject(new Error(response.error)));
    worker!.postMessage({ ...job, id });
  });
}

export const transcribe = (audio: Float32Array, language: Language) =>
  run({ type: 'transcribe', audio, language });

/** Downloads a model ahead of its first use. A failure is retried on that use. */
export const loadModel = (model: 'transcribe' | 'chat') =>
  void run({ type: 'load', model }).catch(() => undefined);

export const chatReply = (messages: ChatMessage[]) => run({ type: 'chat', messages });
