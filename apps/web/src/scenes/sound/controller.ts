import { FileProblem } from '../file-kinds';
import { decodeSound, levelFor, seamlessLoop } from '../own-sound';
import { ownIdOf, sceneOf } from '../settings';
import type { Choice } from '../settings';
import { buildSoundscape } from './soundscape';
import type { Random } from './material';

export type SoundStatus =
  /** Nothing plays and no audio device is held. */
  | 'off'
  | 'starting'
  | 'playing'
  /** On, but silent because of mute, volume 0 or a hidden tab. */
  | 'silent'
  /** The browser or another app stopped the sound. Pressing Play again brings it back. */
  | 'interrupted'
  | 'failed';

export type SoundSnapshot = { status: SoundStatus; problem: string | null };

export type SoundWish = { sound: Choice; volume: number; muted: boolean; playsHidden: boolean };

export type SoundOptions = {
  /** Delivers a file of the user with its length, or null when it is gone. */
  loadOwn: (id: string) => Promise<{ blob: Blob; seconds: number } | null>;
  createContext?: () => AudioContext;
  random?: Random;
};

/** How far ahead events are written, and how often. Browsers slow timers of hidden pages down. */
const horizon = 12;
const pace = 3000;
const fadeIn = 0.5;
const fadeOut = 0.09;
/** After this many seconds a fade has fallen below hearing. */
const faded = 0.7;

type Player = { choice: Choice; gain: GainNode; schedule: (until: number) => void; stop: () => void };

/** The ear hears loudness, not amplitude, so half way on the slider sounds about half as loud. */
export const levelOf = (volume: number) => (Math.min(100, Math.max(0, volume)) / 100) ** 2;

/** Moves to a value from wherever the parameter is now, which never clicks. */
const glide = (param: AudioParam, value: number, now: number, time: number) => param.setTargetAtTime(value, now, time);

/**
 * Plays the sound of a scene. `start` belongs in the handler of a user action. Nothing else makes a sound begin:
 * `update` only changes what is already playing.
 */
export function createSceneSound({ loadOwn, createContext = () => new AudioContext(), random = Math.random }: SoundOptions) {
  let snapshot: SoundSnapshot = { status: 'off', problem: null };
  const listeners = new Set<() => void>();
  let wish: SoundWish | null = null;
  let context: AudioContext | null = null;
  let master: GainNode | null = null;
  let player: Player | null = null;
  /** The choice that is being prepared, so a second call does not decode the same file again. */
  let coming: Choice | null = null;
  let turn = 0;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let sleeper: ReturnType<typeof setTimeout> | undefined;

  function report(status: SoundStatus, problem: string | null = null) {
    if (snapshot.status === status && snapshot.problem === problem) return;
    snapshot = { status, problem };
    for (const listener of listeners) listener();
  }

  const isSilent = () => !wish || wish.muted || wish.volume <= 0 || (document.hidden && !wish.playsHidden);

  function retire(old: Player, audio: AudioContext) {
    glide(old.gain.gain, 0, audio.currentTime, 0.25);
    setTimeout(() => { old.stop(); old.gain.disconnect(); }, 2000);
  }

  async function ownPlayer(audio: AudioContext, gain: GainNode, id: string): Promise<Pick<Player, 'schedule' | 'stop'>> {
    const file = await loadOwn(id);
    if (!file) throw new FileProblem('The sound file is no longer on this device. Add it again or choose another sound.');
    const decoded = await decodeSound(file.blob, file.seconds);
    const fade = Math.floor(Math.min(decoded.sampleRate * 3, decoded.length / 4));
    const channels = Array.from({ length: Math.min(2, decoded.numberOfChannels) }, (_, index) => seamlessLoop(decoded.getChannelData(index), fade));
    const buffer = audio.createBuffer(channels.length, decoded.length - fade, decoded.sampleRate);
    channels.forEach((samples, index) => buffer.copyToChannel(samples, index));
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const level = audio.createGain();
    level.gain.value = levelFor(channels);
    source.connect(level).connect(gain);
    source.start();
    return { schedule: () => undefined, stop: () => { source.stop(); source.disconnect(); } };
  }

  /** Makes the wished sound the one that plays. The old one fades while the new one rises. */
  async function choose() {
    const audio = context;
    if (!audio || !master || !wish) return;
    const { sound } = wish;
    if (player?.choice === sound || coming === sound) return;
    turn += 1;
    const mine = turn;
    if (player) { retire(player, audio); player = null; }
    coming = sound === 'none' ? null : sound;
    if (sound === 'none') return;
    const gain = audio.createGain();
    gain.gain.value = 0;
    gain.connect(master);
    const scene = sceneOf(sound);
    let parts: Pick<Player, 'schedule' | 'stop'>;
    try {
      parts = scene ? buildSoundscape(scene, audio, gain, random) : await ownPlayer(audio, gain, ownIdOf(sound) ?? '');
    } catch (cause) {
      gain.disconnect();
      // The user has moved on, so this failure is no longer news.
      if (mine !== turn) return;
      coming = null;
      throw cause;
    }
    if (mine !== turn || audio !== context) {
      parts.stop();
      gain.disconnect();
      return;
    }
    coming = null;
    player = { choice: sound, gain, schedule: (until) => parts.schedule(until), stop: () => parts.stop() };
    player.schedule(audio.currentTime + horizon);
    glide(gain.gain, 1, audio.currentTime, fadeIn);
  }

  function fail(cause: unknown) {
    report('failed', cause instanceof FileProblem ? cause.message : 'The sound could not be played in this browser. Reading works as usual.');
  }

  /** Brings the audio device, the level and the reported state in line with the wish. */
  async function settle() {
    const audio = context;
    if (!audio || !master || !wish) return;
    clearTimeout(sleeper);
    if (isSilent()) {
      glide(master.gain, 0, audio.currentTime, fadeOut);
      // A sleeping context uses no processor time.
      sleeper = setTimeout(() => { if (audio === context && isSilent()) void audio.suspend().catch(() => undefined); }, faded * 1000);
      if (snapshot.status !== 'failed') report('silent');
      return;
    }
    if (audio.state !== 'running') {
      // Without a user action this stays pending in some browsers, so it must not be waited for without end.
      await Promise.race([audio.resume().catch(() => undefined), new Promise((resolve) => { setTimeout(resolve, 3000); })]);
      if (audio !== context || !wish || isSilent()) return;
      if ((audio.state as AudioContextState) !== 'running') { report('interrupted'); return; }
    }
    glide(master.gain, levelOf(wish.volume), audio.currentTime, snapshot.status === 'playing' ? fadeOut : fadeIn);
    if (player) { player.schedule(audio.currentTime + horizon); report('playing'); }
  }

  async function apply() {
    try {
      await choose();
      await settle();
    } catch (cause) {
      fail(cause);
    }
  }

  const onVisibility = () => { void settle(); };
  // A phone call or a headset change stops the sound. The next touch or key is a user action that may bring it back.
  const onAction = () => { if (snapshot.status === 'interrupted') void settle(); };

  function onStateChange() {
    if (!context || isSilent()) return;
    if (context.state !== 'running') { if (snapshot.status === 'playing') report('interrupted'); return; }
    // The device was slow to open, or came back by itself.
    if (snapshot.status === 'interrupted') void settle();
  }

  function close() {
    turn += 1;
    clearInterval(ticker);
    clearTimeout(sleeper);
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('pointerdown', onAction);
    document.removeEventListener('keydown', onAction);
    const audio = context;
    const old = player;
    if (audio) {
      audio.onstatechange = null;
      if (master) glide(master.gain, 0, audio.currentTime, fadeOut);
      setTimeout(() => {
        old?.stop();
        void audio.close().catch(() => undefined);
      }, audio.state === 'running' ? faded * 1000 : 0);
    }
    context = null;
    master = null;
    player = null;
    coming = null;
    wish = null;
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },

    /** Call from a click, tap or key press. */
    async start(next: SoundWish) {
      wish = next;
      if (next.sound === 'none') { this.stop(); return; }
      if (!context) {
        try {
          context = createContext();
        } catch {
          wish = null;
          report('failed', 'This browser cannot play the sounds. Reading works as usual.');
          return;
        }
        master = context.createGain();
        master.gain.value = 0;
        master.connect(context.destination);
        context.onstatechange = onStateChange;
        document.addEventListener('visibilitychange', onVisibility);
        document.addEventListener('pointerdown', onAction);
        document.addEventListener('keydown', onAction);
        ticker = setInterval(() => {
          if (context?.state === 'running') player?.schedule(context.currentTime + horizon);
        }, pace);
      }
      report('starting');
      // Asked for inside the user action. Safari refuses it later.
      void context.resume().catch(() => undefined);
      await apply();
    },

    /** Changes a running sound. Does nothing while the sound is off. */
    async update(next: SoundWish) {
      if (!context) return;
      const isOther = wish?.sound !== next.sound;
      wish = next;
      if (next.sound === 'none') { this.stop(); return; }
      if (isOther && snapshot.status === 'failed') report('starting');
      await apply();
    },

    /** Fades out and gives the audio device back. */
    stop() {
      close();
      report('off');
    },
  };
}

export type SceneSound = ReturnType<typeof createSceneSound>;
