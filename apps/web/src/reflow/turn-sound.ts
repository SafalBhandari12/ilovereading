import type { ReaderSettings } from './settings';

let context: AudioContext | undefined;
let paper: AudioBuffer | undefined;

/** Paper that brushes over paper: noise that swells, catches a little and fades. No recording is used. */
function makePaper(audio: AudioContext) {
  const seconds = 0.5;
  const buffer = audio.createBuffer(1, audio.sampleRate * seconds, audio.sampleRate);
  const samples = buffer.getChannelData(0);
  let grain = 1;
  for (let index = 0; index < samples.length; index += 1) {
    const time = index / samples.length;
    if (index % 220 === 0) grain = 0.55 + Math.random() * 0.45;
    const swell = Math.sin(Math.PI * time ** 0.6) ** 2;
    samples[index] = (Math.random() * 2 - 1) * swell * grain;
  }
  return buffer;
}

/** Called for a turn that the reader asked for, so the browser allows sound. A device without sound stays silent. */
export function playTurn(speed: ReaderSettings['turnSpeed']) {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
    paper ??= makePaper(context);
    const source = new AudioBufferSourceNode(context, { buffer: paper, playbackRate: { slow: 0.75, medium: 1, fast: 1.5 }[speed] });
    const body = new BiquadFilterNode(context, { type: 'bandpass', frequency: 2600, Q: 0.6 });
    const softer = new BiquadFilterNode(context, { type: 'lowpass', frequency: 6500 });
    const volume = new GainNode(context, { gain: 0.09 });
    source.connect(body).connect(softer).connect(volume).connect(context.destination);
    source.start();
  } catch {
    // Reading goes on without it.
  }
}

/** Gives the audio device back when the book is left. */
export function closeTurnSound() {
  void context?.close().catch(() => undefined);
  context = undefined;
  paper = undefined;
}
