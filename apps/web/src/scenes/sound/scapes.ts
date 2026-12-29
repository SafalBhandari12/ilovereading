import { crackle, cricket, echo, rainDrop, taps } from './material';
import type { Soundscape } from './soundscape';

// The levels were set by measuring each sound, see docs/agents/environments.md.

export function buildRain(scape: Soundscape) {
  const { context, noise, random } = scape;
  // The rain outside, far and wide.
  const fall = scape.gain(0.05);
  const soft = scape.filter('lowpass', 5200, 0.4, fall);
  scape.loop(noise, scape.filter('highpass', 420, 0.4, soft));
  scape.drift(fall.gain, 0.027, 0.052, 5, 12);
  scape.drift(soft.frequency, 3400, 6800, 6, 14);
  // Its low murmur on roofs and streets.
  const murmur = scape.gain(0.12);
  scape.loop(noise, scape.filter('lowpass', 330, 0.3, murmur), 0.83);
  scape.drift(murmur.gain, 0.08, 0.15, 7, 16);
  // Drops on the glass. The two loops have different lengths, so together they repeat only after some minutes.
  for (const [seconds, count] of [[13.1, 1500], [17.9, 1700]] as const) {
    const glass = scape.gain(0.2);
    scape.loop(taps(context, seconds, count, random, rainDrop), glass);
    scape.drift(glass.gain, 0.15, 0.38, 4, 11);
  }
  scape.every(scape.between(18, 50), (at) => { thunder(scape, at); return scape.between(55, 150); });
}

/** Far thunder: a low roll that swells two or three times and fades. */
function thunder(scape: Soundscape, at: number) {
  const level = scape.gain(0, scape.pan(scape.between(-0.5, 0.5)));
  const low = scape.filter('lowpass', scape.between(95, 150), 0.6, level);
  const source = scape.context.createBufferSource();
  source.buffer = scape.noise;
  source.loop = true;
  source.playbackRate.value = scape.between(0.5, 0.8);
  source.connect(low);
  const length = scape.between(6, 10);
  const loud = scape.between(0.25, 0.7);
  level.gain.setValueAtTime(0, at);
  let time = at + scape.between(0.5, 1.4);
  level.gain.linearRampToValueAtTime(loud, time);
  while (time < at + length * 0.6) {
    time += scape.between(0.5, 1.3);
    level.gain.linearRampToValueAtTime(loud * scape.between(0.25, 0.95) * (1 - (time - at) / length), time);
  }
  level.gain.linearRampToValueAtTime(0, at + length);
  low.frequency.setValueAtTime(low.frequency.value, at);
  low.frequency.linearRampToValueAtTime(60, at + length);
  scape.play(source, at, at + length + 0.1);
}

export function buildLibrary(scape: Soundscape) {
  const { context, noise, random } = scape;
  // A large, still room.
  const room = scape.gain(0.2);
  scape.loop(noise, scape.filter('lowpass', 170, 0.3, room), 0.7);
  scape.drift(room.gain, 0.15, 0.24, 8, 18);
  const air = scape.gain(0.026);
  scape.loop(noise, scape.filter('bandpass', 750, 0.5, air));
  // The fire breathes.
  const flame = scape.gain(0.05);
  const warm = scape.filter('lowpass', 420, 0.5, flame);
  scape.loop(noise, scape.filter('highpass', 70, 0.4, warm), 0.9);
  scape.drift(flame.gain, 0.06, 0.18, 0.25, 1.1);
  scape.drift(warm.frequency, 260, 620, 0.6, 2.4);
  for (const [seconds, count] of [[19.3, 150], [26.7, 190]] as const) {
    const wood = scape.gain(0.4);
    scape.loop(taps(context, seconds, count, random, crackle), scape.filter('lowpass', 5200, 0.3, wood));
    scape.drift(wood.gain, 0.16, 0.5, 3, 9);
  }
  scape.every(scape.between(14, 40), (at) => { pageTurn(scape, at); return scape.between(40, 120); });
}

/** Someone at another table turns a page. */
function pageTurn(scape: Soundscape, at: number) {
  const level = scape.gain(0, scape.pan(scape.between(-0.7, 0.7)));
  const paper = scape.filter('bandpass', 1500, 0.8, level);
  const source = scape.context.createBufferSource();
  source.buffer = scape.noise;
  source.loop = true;
  source.connect(paper);
  const length = scape.between(0.55, 0.85);
  const loud = scape.between(0.03, 0.055);
  level.gain.setValueAtTime(0, at);
  level.gain.linearRampToValueAtTime(loud, at + length * 0.22);
  level.gain.linearRampToValueAtTime(loud * 0.3, at + length * 0.5);
  level.gain.linearRampToValueAtTime(loud * 0.8, at + length * 0.68);
  level.gain.linearRampToValueAtTime(0, at + length);
  paper.frequency.setValueAtTime(1300, at);
  paper.frequency.linearRampToValueAtTime(3300, at + length * 0.6);
  paper.frequency.linearRampToValueAtTime(2000, at + length);
  scape.play(source, at, at + length + 0.05);
}

export function buildForest(scape: Soundscape) {
  const { context, noise, random } = scape;
  // Wind in the crowns, with gusts that come and go.
  const leaves = scape.gain(0.05);
  const bright = scape.filter('lowpass', 2600, 0.3, leaves);
  scape.loop(noise, scape.filter('highpass', 380, 0.3, bright));
  scape.drift(leaves.gain, 0.014, 0.062, 3, 8);
  scape.drift(bright.frequency, 1000, 3000, 4, 9);
  const wind = scape.gain(0.1);
  scape.loop(noise, scape.filter('lowpass', 260, 0.4, wind), 0.77);
  scape.drift(wind.gain, 0.06, 0.18, 5, 12);
  const wood = context.createConvolver();
  wood.buffer = echo(context, 1.7, random);
  wood.connect(scape.gain(0.5));
  // Several birds in turn. Each one keeps its place among the trees.
  const places = birds.map((sing) => ({ sing, pan: scape.between(-0.85, 0.85), near: scape.between(0.25, 1) }));
  scape.every(scape.between(1, 3), (at) => {
    const bird = places[Math.floor(random() * places.length)];
    if (bird) {
      const voice = scape.gain(0.15 * bird.near * scape.between(0.6, 1), scape.pan(bird.pan));
      voice.connect(wood);
      bird.sing(scape, at, voice);
      if (random() < 0.12) { bird.pan = scape.between(-0.85, 0.85); bird.near = scape.between(0.25, 1); }
    }
    return random() < 0.2 ? scape.between(7, 15) : scape.between(1.8, 6);
  });
}

/** One note that glides between pitches and swells softly. */
function note(scape: Soundscape, voice: AudioNode, at: number, length: number, pitches: readonly number[], level = 1) {
  const tone = scape.context.createOscillator();
  const shape = scape.gain(0, voice);
  tone.connect(shape);
  pitches.forEach((pitch, index) => {
    const time = at + (length * index) / Math.max(1, pitches.length - 1);
    if (index === 0) tone.frequency.setValueAtTime(pitch, time); else tone.frequency.linearRampToValueAtTime(pitch, time);
  });
  shape.gain.setValueAtTime(0, at);
  shape.gain.linearRampToValueAtTime(level, at + Math.min(0.02, length * 0.3));
  shape.gain.setValueAtTime(level, at + length * 0.55);
  shape.gain.linearRampToValueAtTime(0, at + length);
  scape.play(tone, at, at + length + 0.01);
}

type Bird = (scape: Soundscape, at: number, voice: AudioNode) => void;

const birds: readonly Bird[] = [
  // A tit: two tones in turn.
  (scape, at, voice) => {
    const high = scape.between(3900, 4500);
    const count = Math.floor(scape.between(3, 6));
    for (let index = 0; index < count; index += 1) {
      note(scape, voice, at + index * 0.3, 0.11, [high, high * 0.98], 0.55);
      note(scape, voice, at + index * 0.3 + 0.14, 0.12, [high * 0.77, high * 0.75], 0.65);
    }
  },
  // A robin: a quick, thin run of slides.
  (scape, at, voice) => {
    let time = at;
    const count = Math.floor(scape.between(6, 13));
    for (let index = 0; index < count; index += 1) {
      const length = scape.between(0.05, 0.16);
      const pitch = scape.between(2500, 4800);
      note(scape, voice, time, length, [pitch, pitch * scape.between(0.75, 1.3), pitch * scape.between(0.85, 1.15)], scape.between(0.3, 0.7));
      time += length + scape.between(0.01, 0.09);
    }
  },
  // A blackbird: slow, round whistles.
  (scape, at, voice) => {
    let time = at;
    const count = Math.floor(scape.between(3, 6));
    for (let index = 0; index < count; index += 1) {
      const length = scape.between(0.16, 0.38);
      const pitch = scape.between(1650, 2600);
      note(scape, voice, time, length, [pitch, pitch * scape.between(0.94, 1.1), pitch * scape.between(0.8, 1.05)], 0.9);
      time += length + scape.between(0.05, 0.16);
    }
  },
  // A finch far away: a falling trill.
  (scape, at, voice) => {
    const count = Math.floor(scape.between(9, 16));
    const pitch = scape.between(3400, 4100);
    for (let index = 0; index < count; index += 1) {
      note(scape, voice, at + index * 0.075, 0.05, [pitch * (1.06 - index * 0.012), pitch * (0.94 - index * 0.012)], 0.4 * Math.sin((Math.PI * (index + 1)) / (count + 1)) + 0.05);
    }
  },
];

export function buildMidnight(scape: Soundscape) {
  const { context, noise, random } = scape;
  const night = scape.gain(0.12);
  scape.loop(noise, scape.filter('lowpass', 230, 0.3, night), 0.72);
  scape.drift(night.gain, 0.08, 0.16, 8, 18);
  const water = scape.gain(0.006);
  scape.loop(noise, scape.filter('bandpass', 900, 0.6, water));
  scape.drift(water.gain, 0.006, 0.024, 2, 6);
  // Three crickets, each at its own distance and pace.
  for (const [seconds, tone, pulses, level, place] of [[23.3, 4150, 3, 0.085, -0.6], [31.7, 3720, 4, 0.062, 0.55], [27.1, 4480, 3, 0.034, 0.1]] as const) {
    const distance = scape.gain(level, scape.pan(place));
    scape.loop(cricket(context, seconds, tone, pulses, random), distance);
    scape.drift(distance.gain, level * 0.25, level, 6, 20);
  }
  const yard = context.createConvolver();
  yard.buffer = echo(context, 2.2, random);
  yard.connect(scape.gain(0.9));
  scape.every(scape.between(20, 60), (at) => { owl(scape, at, yard); return scape.between(70, 190); });
}

/** A tawny owl on the other shore: one long call, a pause, then a trembling one. */
function owl(scape: Soundscape, at: number, yard: AudioNode) {
  const voice = scape.gain(scape.between(0.03, 0.06), scape.pan(scape.between(-0.6, 0.6)));
  voice.connect(yard);
  const pitch = scape.between(330, 400);
  note(scape, voice, at, 0.75, [pitch * 0.96, pitch * 1.03, pitch * 0.92]);
  const answer = at + scape.between(2.2, 3.4);
  note(scape, voice, answer, 0.16, [pitch * 0.95, pitch * 0.94], 0.6);
  for (let index = 0; index < 7; index += 1) {
    note(scape, voice, answer + 0.42 + index * 0.13, 0.15, [pitch * (1.02 - index * 0.008), pitch * (0.99 - index * 0.008)], 0.55 + 0.06 * index);
  }
}
