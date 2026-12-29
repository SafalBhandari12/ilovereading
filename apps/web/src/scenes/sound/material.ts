// Raw material of the built-in sounds: noise, drops, crackle, chirps and an echo. All of it is computed on the device.

export type Random = () => number;
export const between = (random: Random, low: number, high: number) => low + random() * (high - low);

function fill(context: BaseAudioContext, channels: number, seconds: number, write: (channels: Float32Array[]) => void) {
  const buffer = context.createBuffer(channels, Math.round(seconds * context.sampleRate), context.sampleRate);
  write(Array.from({ length: channels }, (_, index) => buffer.getChannelData(index)));
  return buffer;
}

/** White noise. Neighbouring samples are independent, so the end joins the beginning without a seam. */
export function whiteNoise(context: BaseAudioContext, seconds: number, random: Random) {
  return fill(context, 2, seconds, (channels) => {
    for (const samples of channels) for (let at = 0; at < samples.length; at += 1) samples[at] = random() * 2 - 1;
  });
}

type Tap = { frequency: number; decay: number; level: number; pan: number };

/**
 * Many short taps spread at random over a loop. A tap near the end continues at the beginning,
 * so the loop has no seam.
 */
export function taps(context: BaseAudioContext, seconds: number, count: number, random: Random, tap: (random: Random) => Tap) {
  const rate = context.sampleRate;
  return fill(context, 2, seconds, ([left, right]) => {
    if (!left || !right) return;
    for (let index = 0; index < count; index += 1) {
      const start = Math.floor(random() * left.length);
      const { frequency, decay, level, pan } = tap(random);
      const length = Math.min(left.length, Math.round(decay * 8 * rate));
      const rise = Math.max(1, rate * 0.0004);
      const toLeft = level * Math.sqrt(1 - pan);
      const toRight = level * Math.sqrt(pan);
      // A fading sine from its last two values. Calling sin and exp for each sample takes several times as long.
      const turn = (6.2832 * frequency) / rate;
      const fade = Math.exp(-1 / (decay * rate));
      const next = 2 * fade * Math.cos(turn);
      let before = -Math.sin(turn) / fade;
      let value = 0;
      for (let offset = 0; offset < length; offset += 1) {
        const at = (start + offset) % left.length;
        const shape = offset < rise ? offset / rise : 1;
        left[at] = (left[at] ?? 0) + value * shape * toLeft;
        right[at] = (right[at] ?? 0) + value * shape * toRight;
        const after = next * value - fade * fade * before;
        before = value;
        value = after;
      }
    }
  });
}

/** Rain on glass: mostly fine, high ticks, now and then a heavy drop on the frame. */
export const rainDrop = (random: Random): Tap => {
  const isHeavy = random() < 0.05;
  return {
    frequency: isHeavy ? between(random, 280, 800) : 700 + 3900 * random() ** 1.6,
    decay: isHeavy ? between(random, 0.008, 0.02) : between(random, 0.0012, 0.006),
    level: (isHeavy ? 0.3 : 0.34) * random() ** 3 + 0.012,
    pan: random(),
  };
};

/** A burning log: dry clicks, a few of them loud. */
export const crackle = (random: Random): Tap => ({
  frequency: between(random, 900, 4600),
  decay: between(random, 0.0008, 0.0045),
  level: 0.55 * random() ** 5 + 0.008,
  pan: between(random, 0.3, 0.7),
});

/** One cricket. Each chirp is a few pulses of a high tone, and no two chirps are quite alike. */
export function cricket(context: BaseAudioContext, seconds: number, tone: number, pulses: number, random: Random) {
  const rate = context.sampleRate;
  return fill(context, 1, seconds, ([samples]) => {
    if (!samples) return;
    let time = between(random, 0.1, 0.4);
    while (time < seconds - 0.4) {
      const level = between(random, 0.55, 1);
      const pitch = tone * between(random, 0.995, 1.005);
      for (let pulse = 0; pulse < pulses; pulse += 1) {
        const start = Math.floor((time + pulse * 0.034) * rate);
        const length = Math.floor(0.021 * rate);
        for (let offset = 0; offset < length; offset += 1) {
          const shape = Math.sin((Math.PI * offset) / length) ** 2;
          samples[start + offset] = level * shape * (0.7 + 0.3 * (pulse / pulses)) * Math.sin((6.2832 * pitch * offset) / rate);
        }
      }
      // Now and then the cricket rests.
      time += pulses * 0.034 + (random() < 0.06 ? between(random, 1.2, 3) : between(random, 0.3, 0.42));
    }
  });
}

/** The echo of an open wood or a large yard. */
export function echo(context: BaseAudioContext, seconds: number, random: Random) {
  return fill(context, 2, seconds, (channels) => {
    for (const samples of channels) {
      let dull = 0;
      for (let at = 0; at < samples.length; at += 1) {
        const part = at / samples.length;
        // High tones die away first.
        dull += (random() * 2 - 1 - dull) * (0.55 - 0.42 * part);
        samples[at] = dull * (1 - part) ** 3.2 * Math.min(1, at / (0.012 * context.sampleRate));
      }
    }
  });
}
