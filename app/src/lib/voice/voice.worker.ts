/**
 * Speech recognition and the small language model, both run on this phone. The first use
 * downloads the open model files from Hugging Face and keeps them for offline use.
 * Whisper tiny (Apache 2.0) and Qwen2.5 0.5B Instruct (Apache 2.0).
 */
import { env, pipeline } from '@huggingface/transformers';
import wasmMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import type { VoiceRequest, VoiceResponse } from './client';

env.allowLocalModels = false;
// the files shipped with the app, not the library's default CDN (blocked by the CSP)
env.useWasmCache = false;
env.backends.onnx.wasm!.wasmPaths = { wasm: wasmUrl, mjs: wasmMjsUrl };

type Run = (input: unknown, options: object) => Promise<unknown>;
const load = pipeline as unknown as (task: string, model: string, options: object) => Promise<Run>;
const models: { asr?: Promise<Run>; chat?: Promise<Run> } = {};

const asr = () => (models.asr ??= load('automatic-speech-recognition', 'onnx-community/whisper-tiny', { dtype: 'q8' }));
// on the CPU on purpose, the q4f16 build wrote nonsense on the GPU
const chat = () => (models.chat ??= load('text-generation', 'onnx-community/Qwen2.5-0.5B-Instruct', { dtype: 'q8' }));

const post = (message: VoiceResponse) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<VoiceRequest>) => {
  try {
    if (data.type === 'load') {
      await (data.model === 'transcribe' ? asr() : chat());
      post({ id: data.id });
    } else if (data.type === 'transcribe') {
      const run = await asr();
      const out = (await run(data.audio, {
        language: data.language === 'es' ? 'spanish' : 'english',
        task: 'transcribe',
      })) as { text: string };
      post({ id: data.id, text: out.text.trim() });
    } else {
      const run = await chat();
      const out = (await run(data.messages, { max_new_tokens: 120, do_sample: false })) as {
        generated_text: { content: string }[];
      }[];
      post({ id: data.id, text: out[0]!.generated_text.at(-1)!.content.trim() });
    }
  } catch (error) {
    // a failed download is retried on the next request
    if (data.type === 'transcribe' || (data.type === 'load' && data.model === 'transcribe')) delete models.asr;
    else delete models.chat;
    post({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
};
