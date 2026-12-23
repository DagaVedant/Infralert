import type { Language } from '../settings';

type ChatMessage = { role: 'system' | 'user'; content: string };
export type VoiceRequest = { id: number } & (
  | { type: 'transcribe'; audio: Float32Array; language: Language }
  | { type: 'chat'; messages: ChatMessage[] }
  | { type: 'load'; model: 'transcribe' | 'chat' }
);
export type VoiceResponse = { id: number; text?: string; error?: string };

type Model = 'transcribe' | 'chat';
// one worker per model, so each can be dropped on its own and give its memory back
type Host = { worker: Worker; waiting: Map<number, (response: VoiceResponse) => void>; release: boolean };
const hosts: Partial<Record<Model, Host>> = {};
let nextId = 0;

type Job = VoiceRequest extends infer R ? (R extends { id: number } ? Omit<R, 'id'> : never) : never;

function drop(model: Model, error: string): void {
  const host = hosts[model];
  if (!host) return;
  delete hosts[model];
  host.worker.terminate();
  for (const [id, done] of host.waiting) done({ id, error });
}

/**
 * Unloads a model. With `now` it goes at once and anything it was doing fails, otherwise it
 * goes when the last thing asked of it is done, so a download is not thrown away.
 */
export function releaseModel(model: Model, now = false): void {
  const host = hosts[model];
  if (!host) return;
  if (now || host.waiting.size === 0) drop(model, 'voice model released');
  else host.release = true;
}

function hostFor(model: Model): Host {
  const existing = hosts[model];
  if (existing) return existing;
  const worker = new Worker(new URL('./voice.worker.ts', import.meta.url), { type: 'module' });
  const host: Host = { worker, waiting: new Map(), release: false };
  worker.onmessage = ({ data }: MessageEvent<VoiceResponse>) => {
    host.waiting.get(data.id)?.(data);
    host.waiting.delete(data.id);
    if (host.release) releaseModel(model);
  };
  worker.onerror = () => drop(model, 'voice worker failed');
  hosts[model] = host;
  return host;
}

function run(job: Job): Promise<string> {
  const model = job.type === 'load' ? job.model : job.type;
  // the language model is the largest by far, so the speech model gives up its place to it
  if (model === 'chat') releaseModel('transcribe');
  const host = hostFor(model);
  host.release = false;
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    host.waiting.set(id, (response) =>
      response.error === undefined ? resolve(response.text ?? '') : reject(new Error(response.error)));
    host.worker.postMessage({ ...job, id });
  });
}
export const transcribe = (audio: Float32Array, language: Language) =>
  run({ type: 'transcribe', audio, language });

/** Downloads a model ahead of its first use. A failure is retried on that use. */
export const loadModel = (model: 'transcribe' | 'chat') =>
  void run({ type: 'load', model }).catch(() => undefined);

export const chatReply = (messages: ChatMessage[]) => run({ type: 'chat', messages });
