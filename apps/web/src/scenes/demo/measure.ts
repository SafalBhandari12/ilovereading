import type { SceneId } from '../settings';
import { buildSoundscape } from '../sound/soundscape';

/** Loudness in decibels relative to full scale. */
const decibel = (value: number) => Math.round(200 * Math.log10(Math.max(1e-9, value))) / 10;

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How well the ear hears a frequency at low levels, as a factor for power. The usual A curve. */
function hearing(frequency: number) {
  const f = frequency ** 2;
  const curve = (12194 ** 2 * f * f) / ((f + 20.6 ** 2) * Math.sqrt((f + 107.7 ** 2) * (f + 737.9 ** 2)) * (f + 12194 ** 2));
  return (curve * 1.2589) ** 2;
}

/** Share of the energy in bands, from the power spectrum of many short pieces. */
function spectrum(samples: Float32Array, rate: number) {
  const size = 2048;
  const edges = [0, 150, 500, 1500, 3000, 6000, rate / 2];
  const bands = new Array<number>(edges.length - 1).fill(0);
  let moment = 0;
  let total = 0;
  let heard = 0;
  for (let start = 0; start + size <= samples.length; start += Math.floor(samples.length / 60)) {
    // Goertzel-style sums at 200 frequencies are enough for six broad bands.
    for (let step = 1; step <= 200; step += 1) {
      const frequency = 30 * (rate / 2 / 30) ** (step / 200);
      const width = frequency * Math.log(rate / 2 / 30) / 200;
      let re = 0;
      let im = 0;
      for (let at = 0; at < size; at += 1) {
        const value = (samples[start + at] ?? 0) * (0.5 - 0.5 * Math.cos((6.2832 * at) / size));
        re += value * Math.cos((6.2832 * frequency * at) / rate);
        im += value * Math.sin((6.2832 * frequency * at) / rate);
      }
      const power = (re * re + im * im) * width;
      const band = edges.findIndex((edge, index) => index < bands.length && frequency >= edge && frequency < (edges[index + 1] ?? Infinity));
      if (band >= 0) bands[band] = (bands[band] ?? 0) + power;
      moment += power * frequency;
      total += power;
      heard += power * hearing(frequency);
    }
  }
  return { bands: bands.map((band) => Math.round((band / total) * 1000) / 10), centre: Math.round(moment / total), heardShare: heard / total };
}

/** Largest jump between neighbouring samples. A click shows as a jump far above the rest. */
function largestStep(samples: Float32Array, from: number, to: number) {
  let step = 0;
  for (let at = Math.max(1, from); at < Math.min(to, samples.length); at += 1) step = Math.max(step, Math.abs((samples[at] ?? 0) - (samples[at - 1] ?? 0)));
  return step;
}

/**
 * Renders a built-in sound at full volume without an audio device, with the same fades as the player:
 * it rises at 0.05 s, the volume drops to a quarter at 60% and it stops one second before the end.
 */
export async function measureScene(id: SceneId, seconds = 60, seed = 7) {
  const context = new OfflineAudioContext(2, 48_000 * seconds, 48_000);
  const master = context.createGain();
  master.gain.value = 0;
  master.connect(context.destination);
  const began = performance.now();
  const scape = buildSoundscape(id, context, master, seeded(seed));
  // Events are written ahead in small steps, as the player does. Firefox cannot pause a render, so it gets them all at once.
  const canPause = 'suspend' in context;
  scape.schedule(canPause ? 12 : seconds);
  if (canPause) for (let time = 3; time < seconds; time += 3) void context.suspend(time).then(() => { scape.schedule(time + 12); return context.resume(); });
  const built = performance.now();
  master.gain.setTargetAtTime(1, 0.05, 0.5);
  master.gain.setTargetAtTime(0.25, seconds * 0.6, 0.09);
  master.gain.setTargetAtTime(0, seconds - 1, 0.09);
  const buffer = await context.startRendering();
  const rendered = performance.now();
  const samples = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  const loud = samples.subarray(3 * rate, Math.floor(seconds * 0.6 * rate));
  let sum = 0;
  let peak = 0;
  for (const value of loud) { sum += value * value; peak = Math.max(peak, Math.abs(value)); }
  // One value for each second shows how much the sound moves.
  const seconds1 = Array.from({ length: Math.floor(loud.length / rate) }, (_, index) => {
    let part = 0;
    for (let at = index * rate; at < (index + 1) * rate; at += 1) part += (loud[at] ?? 0) ** 2;
    return decibel(Math.sqrt(part / rate));
  });
  const { bands, centre, heardShare } = spectrum(loud, rate);
  return {
    id,
    rms: decibel(Math.sqrt(sum / loud.length)),
    /** The same, weighted like the ear hears it. */
    heard: decibel(Math.sqrt((sum / loud.length) * heardShare)),
    peak: decibel(peak),
    quietest: Math.min(...seconds1), loudest: Math.max(...seconds1),
    bands, centre,
    steps: {
      usual: largestStep(loud, 0, loud.length),
      start: largestStep(samples, 0, Math.floor(0.4 * rate)),
      volume: largestStep(samples, Math.floor((seconds * 0.6 - 0.05) * rate), Math.floor((seconds * 0.6 + 0.3) * rate)),
      stop: largestStep(samples, Math.floor((seconds - 1.05) * rate), samples.length),
    },
    first: Math.abs(samples[0] ?? 0),
    /** What is left when the player closes the device 0.7 s after the stop. */
    left: decibel(Math.max(...samples.subarray(Math.floor((seconds - 0.3) * rate)).map(Math.abs))),
    buildMs: Math.round(built - began),
    /** Processor time for one second of sound, as a share of one core. */
    load: Math.round(((rendered - built) / 1000 / seconds) * 10000) / 100,
  };
}

/** Renders a sound as interleaved 16-bit stereo at 32 kHz in base64, to listen to it or to draw its spectrum. */
export async function listen(id: SceneId, seconds: number, seed = 7) {
  const rate = 32_000;
  const context = new OfflineAudioContext(2, rate * seconds, rate);
  buildSoundscape(id, context, context.destination, seeded(seed)).schedule(seconds);
  const buffer = await context.startRendering();
  const pcm = new Int16Array(buffer.length * 2);
  for (const channel of [0, 1]) buffer.getChannelData(channel).forEach((value, at) => { pcm[at * 2 + channel] = Math.max(-1, Math.min(1, value)) * 32767; });
  const bytes = new Uint8Array(pcm.buffer);
  let text = '';
  for (let at = 0; at < bytes.length; at += 32768) text += String.fromCharCode(...bytes.subarray(at, at + 32768));
  return btoa(text);
}
