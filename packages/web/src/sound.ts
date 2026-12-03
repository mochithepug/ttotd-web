/**
 * The game's sound requests (FUN_00495660 → formats/sound.ts) on Web Audio: the WAVs from the player's own game folder
 * (sound/SE, sound/voice, sound/bgm), decoded once. Effects are one-shots; music loops (the file's `smpl` loop when it
 * has one) and replaces the track playing; a voice replaces the voice playing; stop requests end the music / voices.
 */
import { parseWav, readSoundTables, resolveSound, type PeImage, type SoundTables } from '@ttotd/formats';

export class GameSound {
  private ctx?: AudioContext;
  private master?: GainNode;
  private readonly tables: SoundTables;
  private readonly buffers = new Map<string, Promise<{ buf: AudioBuffer; loop?: [number, number] } | undefined>>();
  private music?: AudioBufferSourceNode;
  private musicPath?: string;
  private voice?: AudioBufferSourceNode;
  private readonly effects = new Set<AudioBufferSourceNode>();
  /** Looping effects by id (the rain, a burning car…), stopped by their _OFF ids. */
  private readonly loops = new Map<number, AudioBufferSourceNode>();
  private readonly read: (path: string) => Promise<Uint8Array | undefined>;
  muted = false;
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
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume * 0.8;
      this.master.connect(this.ctx.destination);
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
    const r = resolveSound(this.tables, id);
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
    if (r.kind === 'music' && this.musicPath === r.path && this.music) return;
    if (r.kind === 'music') this.musicPath = r.path;
    void this.load(r.path).then((b) => {
      if (!b || this.muted) return;
      if (r.kind === 'music' && this.musicPath !== r.path) return; // replaced meanwhile
      const ctx = this.audio(), src = ctx.createBufferSource();
      src.buffer = b.buf;
      src.connect(this.master!);
      if (r.kind === 'music') {
        this.music?.stop();
        src.loop = true;
        if (b.loop) [src.loopStart, src.loopEnd] = b.loop;
        this.music = src;
      } else if (r.kind === 'voice') {
        this.voice?.stop();
        this.voice = src;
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
    this.music?.stop();
    this.music = undefined;
    this.musicPath = undefined;
  }

  stopVoice() {
    this.voice?.stop();
    this.voice = undefined;
  }

  /** Everything off (leaving the game). */
  stopAll() {
    this.stopMusic();
    this.stopVoice();
    for (const e of this.effects) e.stop();
    this.effects.clear();
    for (const l of this.loops.values()) l.stop();
    this.loops.clear();
  }
}
