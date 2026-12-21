import { Segmenter } from './segment';

/** Whisper takes 16 kHz mono. */
const RATE = 16000;

/**
 * Listens until the returned function is called. Audio stays in memory and is dropped
 * after it is handed over. Nothing is heard while the app itself is speaking.
 */
export async function listen(onUtterance: (audio: Float32Array) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const context = new AudioContext({ sampleRate: RATE });
  const source = context.createMediaStreamSource(stream);
  // shortcut: ScriptProcessor is deprecated but needs no extra worklet file, move to AudioWorklet if browsers drop it
  const node = context.createScriptProcessor(4096, 1, 1);
  const segmenter = new Segmenter(context.sampleRate);
  node.onaudioprocess = (event) => {
    if (window.speechSynthesis?.speaking) {
      segmenter.reset();
      return;
    }
    const audio = segmenter.push(event.inputBuffer.getChannelData(0));
    if (audio) onUtterance(audio);
  };
  source.connect(node);
  node.connect(context.destination);
  void context.resume();
  return () => {
    node.onaudioprocess = null;
    node.disconnect();
    source.disconnect();
    stream.getTracks().forEach((track) => track.stop());
    void context.close();
  };
}
