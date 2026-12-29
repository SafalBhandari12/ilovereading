import { FileProblem, readSoundType } from './file-kinds';
import { cleanName } from './settings';
import type { OwnSound } from './settings';

export const soundLimits = {
  bytes: 20 * 1024 * 1024,
  seconds: 5 * 60,
  /** For files that do not say how long they are. */
  bytesWithoutLength: 5 * 1024 * 1024,
  shortest: 1,
};

/** Decoded sound is held in memory, so a long file is decoded at a lower rate. Never more than about 54 MB in stereo. */
export function decodingRate(seconds: number) {
  return Math.round(Math.min(44_100, Math.max(22_050, 6_000_000 / Math.max(1, seconds))));
}

/** Length from the file's own description, or null when it has none. Decodes nothing. */
function describedSeconds(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const audio = new Audio();
  audio.preload = 'metadata';
  return new Promise<number | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), 5000);
    const answer = (seconds: number | null) => { clearTimeout(timer); resolve(seconds); };
    audio.onloadedmetadata = () => answer(Number.isFinite(audio.duration) ? audio.duration : null);
    audio.onerror = () => answer(null);
    audio.src = url;
  }).finally(() => {
    audio.onloadedmetadata = null;
    audio.onerror = null;
    audio.removeAttribute('src');
    audio.load();
    URL.revokeObjectURL(url);
  });
}

const tooLong = () => new FileProblem(`This sound is longer than ${soundLimits.seconds / 60} minutes. Choose a shorter one. It will repeat without a gap.`);

/** Decodes a whole file. Fails with a message for the user. */
export async function decodeSound(blob: Blob, seconds: number): Promise<AudioBuffer> {
  const context = new OfflineAudioContext(2, 1, decodingRate(seconds));
  try {
    return await context.decodeAudioData(await blob.arrayBuffer());
  } catch {
    throw new FileProblem('This sound is damaged, or this browser cannot play its format. Try an MP3 or WAV file.');
  }
}

/** Checks a sound by decoding it. The original bytes are stored, because browsers cannot write sound files. */
export async function prepareSound(file: File, id: string): Promise<{ details: OwnSound; blob: Blob }> {
  if (file.size === 0) throw new FileProblem('This file is empty.');
  if (file.size > soundLimits.bytes) {
    throw new FileProblem(`This sound is larger than ${soundLimits.bytes / 1024 / 1024} MB. Choose a smaller file.`);
  }
  const type = readSoundType(new Uint8Array(await file.slice(0, 64).arrayBuffer()));
  const blob = new Blob([file], { type });
  const described = await describedSeconds(blob);
  if (described !== null && described > soundLimits.seconds) throw tooLong();
  if (described === null && file.size > soundLimits.bytesWithoutLength) {
    throw new FileProblem('This file does not say how long it is, or it is damaged. Save it as MP3 or WAV and add it again.');
  }
  const buffer = await decodeSound(blob, described ?? soundLimits.seconds);
  if (buffer.duration > soundLimits.seconds + 1) throw tooLong();
  if (buffer.duration < soundLimits.shortest) throw new FileProblem('This sound is shorter than one second, so it cannot be repeated in the background.');
  return { details: { id, kind: 'sound', name: cleanName(file.name.replace(/\.[^.]*$/, ''), 'My sound'), seconds: Math.round(buffer.duration) }, blob };
}

/**
 * Makes a loop without a seam. The end fades into the beginning, which also hides the silence
 * that some formats add to both ends. The result is shorter by the length of the fade.
 */
export function seamlessLoop(samples: Float32Array, fade: number): Float32Array<ArrayBuffer> {
  const length = samples.length - fade;
  const loop = samples.slice(0, length) as Float32Array<ArrayBuffer>;
  for (let index = 0; index < fade; index += 1) {
    const angle = (index / fade) * (Math.PI / 2);
    loop[index] = (samples[index] ?? 0) * Math.sin(angle) + (samples[length + index] ?? 0) * Math.cos(angle);
  }
  return loop;
}

/** Brings a file close to the level of the built-in sounds. Quiet files are raised only a little. */
export function levelFor(channels: readonly Float32Array[]) {
  let sum = 0;
  let peak = 0;
  let count = 0;
  for (const samples of channels) {
    for (const sample of samples) {
      sum += sample * sample;
      peak = Math.max(peak, Math.abs(sample));
    }
    count += samples.length;
  }
  const rms = Math.sqrt(sum / Math.max(1, count));
  if (rms < 1e-5) return 1;
  return Math.min(4, 0.06 / rms, 0.7 / peak);
}
