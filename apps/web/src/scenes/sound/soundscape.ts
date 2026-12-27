import type { SceneId } from '../settings';
import { between, whiteNoise } from './material';
import type { Random } from './material';
import { buildForest, buildLibrary, buildMidnight, buildRain } from './scapes';

/** Plays an event at a time and answers how many seconds later the next one comes. */
type Event = (at: number) => number;

/**
 * One running sound. Loops play by themselves. Slow changes and single events are written
 * ahead of time with `schedule`, so a busy page never makes the sound stutter.
 */
export class Soundscape {
  readonly out: GainNode;
  readonly noise: AudioBuffer;
  private readonly sources = new Set<AudioScheduledSourceNode>();
  private readonly events: { at: number; run: Event }[] = [];

  constructor(readonly context: BaseAudioContext, target: AudioNode, readonly random: Random) {
    this.out = context.createGain();
    this.out.connect(target);
    this.noise = whiteNoise(context, 7.3, random);
  }

  between(low: number, high: number) { return between(this.random, low, high); }

  gain(level: number, target: AudioNode = this.out) {
    const node = this.context.createGain();
    node.gain.value = level;
    node.connect(target);
    return node;
  }

  filter(type: BiquadFilterType, frequency: number, q: number, target: AudioNode) {
    const node = this.context.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    node.connect(target);
    return node;
  }

  pan(place: number, target: AudioNode = this.out) {
    const node = this.context.createStereoPanner();
    node.pan.value = place;
    node.connect(target);
    return node;
  }

  /** Starts a source and forgets it when it ends. Its own nodes go with it. */
  play(source: AudioScheduledSourceNode, at: number, until?: number) {
    this.sources.add(source);
    source.onended = () => { source.disconnect(); this.sources.delete(source); };
    source.start(at);
    if (until !== undefined) source.stop(until);
  }

  /** A loop that starts at a random place, so two loops of the same noise never line up. */
  loop(buffer: AudioBuffer, target: AudioNode, speed = 1) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = speed;
    source.connect(target);
    this.sources.add(source);
    source.start(this.context.currentTime, this.random() * buffer.duration);
    return source;
  }

  every(first: number, run: Event) {
    this.events.push({ at: this.context.currentTime + first, run });
  }

  /** Lets a value wander slowly between two limits. */
  drift(param: AudioParam, low: number, high: number, shortest: number, longest: number) {
    param.setValueAtTime(this.between(low, high), this.context.currentTime);
    this.every(0, (at) => {
      const pause = this.between(shortest, longest);
      param.linearRampToValueAtTime(this.between(low, high), at + pause);
      return pause;
    });
  }

  schedule(until: number) {
    const now = this.context.currentTime;
    for (const event of this.events) {
      // After a long sleep of the page, missed events are left out instead of played at once.
      if (event.at < now - 1) event.at = now + 0.05;
      while (event.at < until) event.at += Math.max(0.05, event.run(event.at));
    }
  }

  stop() {
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
    this.events.length = 0;
    this.out.disconnect();
  }
}

const builders: Record<SceneId, (scape: Soundscape) => void> = {
  rain: buildRain, library: buildLibrary, forest: buildForest, midnight: buildMidnight,
};

export function buildSoundscape(id: SceneId, context: BaseAudioContext, target: AudioNode, random: Random = Math.random) {
  const scape = new Soundscape(context, target, random);
  builders[id](scape);
  return scape;
}
