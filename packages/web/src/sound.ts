/**
 * The game's sound requests (FUN_00495660 → formats/sound.ts) on Web Audio: the WAVs from the player's own game folder
 * (sound/SE, sound/voice, sound/bgm), decoded once. Effects are one-shots; music loops and replaces the track playing; a
 * voice replaces the voice playing; stop requests end the music / voices. Music STREAMS from an <audio> element (see
 * playMusic) rather than being decoded whole: a 2½-minute track is ~25 MB of floats, which a phone may fail to allocate.
 */
import { parseWav, readSoundTables, resolveSound, type PeImage, type SoundTables, type WavInfo } from '@ttotd/formats';

/** One audio context for every screen: a new one made without a recent key press or click starts muted. */
let shared: AudioContext | undefined;
let sharedMaster: GainNode | undefined;
/** The music playing, kept across screens (the opening's track runs on into the title and the menu). */
const track: { src?: { stop(): void }; path?: string } = {};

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

/**
 * Decoded sound kept in memory (bytes). Every WAV played used to stay decoded forever — a stage's music alone is ~30 MB
 * as floats — which on a phone runs the tab out of memory ("Array buffer allocation failed"). Past this, the least
 * recently used sounds are dropped and decoded again if needed.
 */
const DECODED_BUDGET = 48 * 1048576;

/**
 * A PCM WAV (8 / 16-bit) as an AudioBuffer at its own sample rate. decodeAudioData resamples to the context's rate
 * (48 kHz on most phones): over twice the memory for these 22 kHz files, with nothing gained — the browser resamples
 * at playback anyway. Undefined for other formats (the browser decodes those).
 */
function pcmBuffer(ctx: BaseAudioContext, ab: ArrayBuffer, info: WavInfo): AudioBuffer | undefined {
  const bits = info.bitsPerSample, ch = info.channels;
  if (info.formatTag !== 1 || (bits !== 8 && bits !== 16) || !ch || info.sampleRate < 3000 || info.sampleRate > 768000) return undefined;
  const avail = Math.min(info.dataLength, ab.byteLength - info.dataOffset);
  const frames = Math.floor(avail / ((bits / 8) * ch));
  if (frames < 1) return undefined;
  const buf = ctx.createBuffer(ch, frames, info.sampleRate);
  const out = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  if (bits === 16) {
    const s16 = info.dataOffset % 2 === 0 ? new Int16Array(ab, info.dataOffset, frames * ch) : undefined;
    const v = new DataView(ab, info.dataOffset);
    for (let i = 0, k = 0; i < frames; i++) for (let c = 0; c < ch; c++, k++) out[c]![i] = (s16 ? s16[k]! : v.getInt16(k * 2, true)) / 32768;
  } else {
    const u8 = new Uint8Array(ab, info.dataOffset, frames * ch);
    for (let i = 0, k = 0; i < frames; i++) for (let c = 0; c < ch; c++, k++) out[c]![i] = (u8[k]! - 128) / 128;
  }
  return buf;
}

export class GameSound {
  private ctx?: AudioContext;
  private master?: GainNode;
  private readonly tables: SoundTables;
  private readonly buffers = new Map<string, Promise<{ buf: AudioBuffer; loop?: [number, number] } | undefined>>();
  /** Decoded bytes per cached sound, and their total — kept under DECODED_BUDGET (least recently used evicted). */
  private readonly sizes = new Map<string, number>();
  private decodedBytes = 0;
  private voice?: AudioBufferSourceNode;
  private readonly effects = new Set<AudioBufferSourceNode>();
  /** Looping effects by id (the rain, a burning car…), stopped by their _OFF ids. */
  private readonly loops = new Map<number, AudioBufferSourceNode>();
  private readonly read: (path: string) => Promise<Uint8Array | undefined>;
  /** The file as a Blob without reading it (a disk-backed File), where the source can: music streams from it. */
  private readonly blob?: (path: string) => Promise<Blob | undefined>;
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

  constructor(pe: PeImage, read: (path: string) => Promise<Uint8Array | undefined>, blob?: (path: string) => Promise<Blob | undefined>) {
    this.tables = readSoundTables(pe);
    this.read = read;
    this.blob = blob;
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
    if (p) {
      // least recently used first: a hit moves to the end
      this.buffers.delete(path);
      this.buffers.set(path, p);
      return p;
    }
    p = (async () => {
      const bytes = await this.read(path);
      if (!bytes) return undefined;
      const ab = (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer) as ArrayBuffer;
      let info: WavInfo | undefined;
      let loop: [number, number] | undefined;
      try {
        info = parseWav(ab);
        const l = info.loops[0];
        if (l) loop = [l.start / info.sampleRate, (l.end + 1) / info.sampleRate];
      } catch {
        /* not a WAV the parser knows: let the browser try */
      }
      let buf: AudioBuffer | undefined;
      try {
        buf = (info && pcmBuffer(this.audio(), ab, info)) || (await this.audio().decodeAudioData(ab));
      } catch {
        return undefined;
      }
      this.keep(path, buf.length * buf.numberOfChannels * 4);
      return { buf, loop };
    })();
    this.buffers.set(path, p);
    return p;
  }

  /** Record a decoded sound's size and evict the least recently used ones past the budget (a playing source keeps its own buffer alive). */
  private keep(path: string, bytes: number) {
    this.sizes.set(path, bytes);
    this.decodedBytes += bytes;
    for (const key of this.buffers.keys()) {
      if (this.decodedBytes <= DECODED_BUDGET) break;
      if (key === path || !this.sizes.has(key)) continue; // the new one, or still decoding
      this.decodedBytes -= this.sizes.get(key)!;
      this.sizes.delete(key);
      this.buffers.delete(key);
    }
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
    if (r.kind === 'music') return this.playMusic(r.path);
    const seq = this.voiceSeq;
    if (r.kind === 'voice') this.voicePending++;
    void this.load(r.path).then((b) => {
      if (r.kind === 'voice') this.voicePending--;
      if (!b || this.muted) return;
      if (r.kind === 'voice' && seq !== this.voiceSeq) return; // stopped meanwhile
      const ctx = this.audio(), src = ctx.createBufferSource();
      src.buffer = b.buf;
      src.connect(this.master!);
      if (r.kind === 'voice') {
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

  /**
   * Music: streamed by an <audio> element (decoded a little at a time) routed into the master volume, looping the whole
   * file (no game track has a `smpl` loop). Decoding a track whole costs ~25 MB of floats in one block, which on a phone
   * fails ("allocation failed", swallowed: no music while the effects still played). From a folder or the OPFS copy
   * the element reads the disk-backed File directly, so the track isn't held in memory at all.
   */
  private playMusic(path: string) {
    track.path = path;
    void (async () => {
      let blob = await this.blob?.(path).catch(() => undefined);
      if (!blob) {
        const bytes = await this.read(path);
        if (bytes) blob = new Blob([bytes as BlobPart], { type: 'audio/wav' });
      }
      if (!blob || this.muted || track.path !== path) return; // missing, or replaced meanwhile
      const ctx = this.audio();
      const url = URL.createObjectURL(blob);
      const el = new Audio();
      el.src = url;
      el.loop = true;
      const node = ctx.createMediaElementSource(el);
      node.connect(this.master!);
      let alive = true;
      // starts with the context: while the browser holds the sound back (no key press yet) the element would run on
      // silently and be heard from the middle of the track
      const start = () => alive && void el.play().catch(() => alive && window.addEventListener('pointerdown', start, { once: true }));
      const onState = () => ctx.state === 'running' && (ctx.removeEventListener('statechange', onState), start());
      track.src?.stop();
      track.src = {
        stop() {
          alive = false;
          ctx.removeEventListener('statechange', onState);
          window.removeEventListener('pointerdown', start);
          el.pause();
          node.disconnect();
          el.removeAttribute('src');
          el.load();
          URL.revokeObjectURL(url);
        },
      };
      if (ctx.state === 'running') start();
      else ctx.addEventListener('statechange', onState);
    })();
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
