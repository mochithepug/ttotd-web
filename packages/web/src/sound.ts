/**
 * The game's sound requests (FUN_00495660 → formats/sound.ts) on Web Audio: the WAVs from the player's own game folder
 * (sound/SE, sound/voice, sound/bgm), decoded once. Effects are one-shots; music loops (the file's `smpl` loop when it
 * has one) and replaces the track playing; a voice replaces the voice playing; stop requests end the music / voices.
 */
import { parseWav, readSoundTables, resolveSound, type PeImage, type SoundTables } from '@ttotd/formats';

/** One audio context for every screen: a new one made without a recent key press or click starts muted. */
let shared: AudioContext | undefined;
let sharedMaster: GainNode | undefined;
/** The music playing, kept across screens (the opening's track runs on into the title and the menu). */
const track: { src?: AudioBufferSourceNode; path?: string } = {};

/** Call from a key press / click: lets the shared context play (the browser's autoplay rule). */
export function unlockAudio() {
  if (shared?.state === 'suspended') void shared.resume();
}

/**
 * Whether the page may play sound now: makes the shared context and lets it try to start; false when the browser
 * keeps it held until a key press or click (its autoplay rule).
 */
export async function audioAllowed(): Promise<boolean> {
  shared ??= new AudioContext();
  if (shared.state === 'running') return true;
  await Promise.race([shared.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 300))]);
  return (shared.state as AudioContextState) === 'running';
}

/** The browser is holding the sound back until the page gets a key press or click. */
export function audioBlocked() {
  return shared?.state === 'suspended';
}

export class GameSound {
  private ctx?: AudioContext;
  private master?: GainNode;
  private readonly tables: SoundTables;
  private readonly buffers = new Map<string, Promise<{ buf: AudioBuffer; loop?: [number, number] } | undefined>>();
  private voice?: AudioBufferSourceNode;
  private readonly effects = new Set<AudioBufferSourceNode>();
  /** Looping effects by id (the rain, a burning car…), stopped by their _OFF ids. */
  private readonly loops = new Map<number, AudioBufferSourceNode>();
  private readonly read: (path: string) => Promise<Uint8Array | undefined>;
  muted = false;
  /**
   * FUN_00495660's music table: the typing-mode table (@005c8f68) only on screen 6 in typing mode; every other
   * screen (the opening, the title, the menu) uses the arcade one (@005c8ec4).
   */
  arcadeMusic = false;
  /** Music requests ignored (the track playing is kept). */
  holdMusic = false;
  /** The master volume, 0–1 (kept in local storage). */
  private volume = GameSound.savedVolume();

  constructor(pe: PeImage, read: (path: string) => Promise<Uint8Array | undefined>) {
    this.tables = readSoundTables(pe);
    this.read = read;
  }

  static savedVolume(): number {
    try {
      const v = Number(localStorage.getItem('ttotd.volume'));
      return localStorage.getItem('ttotd.volume') === null || !Number.isFinite(v) ? 1 : Math.max(0, Math.min(1, v));
    } catch {
      return 1;
    }
  }

  /** Set and keep the master volume (0 = off). */
  setVolume(v: number) {
    this.volume = Math.max(0, Math.min(1, v));
    try {
      localStorage.setItem('ttotd.volume', String(this.volume));
    } catch {
      /* storage off */
    }
    if (this.master) this.master.gain.value = this.volume * 0.8;
  }

  get level() {
    return this.volume;
  }

  private audio(): AudioContext {
    if (!this.ctx) {
      this.ctx = shared ??= new AudioContext();
      // one volume node too: a track carried into the next screen follows the volume button
      if (!sharedMaster) {
        sharedMaster = this.ctx.createGain();
        sharedMaster.connect(this.ctx.destination);
      }
      this.master = sharedMaster;
      this.master.gain.value = this.volume * 0.8;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private load(path: string) {
    let p = this.buffers.get(path);
    if (!p) {
      p = (async () => {
        const bytes = await this.read(path);
        if (!bytes) return undefined;
        const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        let loop: [number, number] | undefined;
        try {
          const info = parseWav(ab);
          const l = info.loops[0];
          if (l) loop = [l.start / info.sampleRate, (l.end + 1) / info.sampleRate];
        } catch {
          /* not a WAV the parser knows: let the browser try */
        }
        try {
          return { buf: await this.audio().decodeAudioData(ab.slice(0)), loop };
        } catch {
          return undefined;
        }
      })();
      this.buffers.set(path, p);
    }
    return p;
  }

  /** FUN_00495660(id). */
  play(id: number) {
    if (this.muted) return;
    const r = resolveSound(this.tables, id, this.arcadeMusic);
    if (!r) return;
    if (r.kind === 'stop') {
      if (r.what === 'music') this.stopMusic();
      else this.stopVoice();
      return;
    }
    if (r.kind === 'stopLoop') {
      this.loops.get(r.loop)?.stop();
      this.loops.delete(r.loop);
      return;
    }
    if (r.kind === 'effect' && r.loop && this.loops.has(id)) return; // already looping
    if (r.kind === 'music' && this.holdMusic) return;
    if (r.kind === 'music' && track.path === r.path && track.src) return;
    if (r.kind === 'music') track.path = r.path;
    const seq = this.voiceSeq;
    if (r.kind === 'voice') this.voicePending++;
    void this.load(r.path).then((b) => {
      if (r.kind === 'voice') this.voicePending--;
      if (!b || this.muted) return;
      if (r.kind === 'voice' && seq !== this.voiceSeq) return; // stopped meanwhile
      if (r.kind === 'music' && track.path !== r.path) return; // replaced meanwhile
      const ctx = this.audio(), src = ctx.createBufferSource();
      src.buffer = b.buf;
      src.connect(this.master!);
      if (r.kind === 'music') {
        track.src?.stop();
        src.loop = true;
        if (b.loop) [src.loopStart, src.loopEnd] = b.loop;
        track.src = src;
      } else if (r.kind === 'voice') {
        this.voice?.stop();
        this.voice = src;
        this.voiceUntil = performance.now() + b.buf.duration * 1000;
        src.onended = () => this.voice === src && (this.voice = undefined);
      } else if (r.loop) {
        src.loop = true;
        if (b.loop) [src.loopStart, src.loopEnd] = b.loop;
        this.loops.get(id)?.stop();
        this.loops.set(id, src);
      } else {
        this.effects.add(src);
        src.onended = () => this.effects.delete(src);
      }
      src.start();
    });
  }

  stopMusic() {
    track.src?.stop();
    track.src = undefined;
    track.path = undefined;
  }

  stopVoice() {
    this.voice?.stop();
    this.voice = undefined;
    this.voiceSeq++;
    this.voiceUntil = 0;
  }

  private voicePending = 0;
  private voiceSeq = 0;
  private voiceUntil = 0;

  /**
   * A voice still to come or playing (FUN_004b88e0 on DAT_00a3bab4 not 0 / 5) — by its length, so a page whose audio
   * the browser holds back still moves on.
   */
  voiceBusy(): boolean {
    return this.voicePending > 0 || performance.now() < this.voiceUntil;
  }

  /** Everything off (leaving the game); `keepMusic`: the track plays on into the next screen. */
  stopAll(keepMusic = false) {
    if (!keepMusic) this.stopMusic();
    this.stopVoice();
    for (const e of this.effects) e.stop();
    this.effects.clear();
    for (const l of this.loops.values()) l.stop();
    this.loops.clear();
  }
}
