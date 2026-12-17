/**
 * The network mode (mode code 9; re/notes/two-players.md): the exe's DirectPlay session — a host and one joiner, the
 * host's settings, then Arcade with two players, the PCs exchanging only their inputs each frame (lockstep,
 * `FUN_00477f40` / `FUN_00478130`) — here over WebRTC through PeerJS's public broker (no server of our own: the
 * broker only introduces the two browsers; the data then goes between them directly).
 *
 * The host is player 1, the joiner player 2. Each frame a side sends its input (one key and Enter) for the frame
 * the delay ahead and simulates a frame only once both inputs for it are in — the delay hides the round trip (the exe
 * waits for every packet: fine on a LAN, too slow across the internet). The delay adapts: pings every half second
 * measure the round trip, and at each new game the host chooses the frames it needs (chooseDelay) and announces them. Each started game (a chapter, the next screen)
 * counts its frames from 0 again; the inputs carry the game's number. Every 120 frames a checksum of the world goes
 * across to catch a divergence. The exe's messages: "Player1 / Player2 has disconnected.", "Time Out Disconnected."
 * (no packet for 16 s, 3 tries: here 16 s once).
 */
import { Peer, type DataConnection } from 'peerjs';

/** What a player did in one frame. */
export interface FrameInput {
  /** The key typed (as the stepper takes it), if any. */
  k?: string;
  /** Enter (Start). */
  e?: 1;
}

/** The host's settings that replace the joiner's for the session (FUN_00476ed0: life, difficulty, continues, …). */
export interface NetSettings {
  life: number;
  difficulty: number;
  continues: number;
  wordSize: number;
}

export type NetMsg =
  | { t: 'hello'; v: number; settings: NetSettings }
  | { t: 'ready' }
  | { t: 'in'; g: number; f: number; i: FrameInput }
  | { t: 'sum'; g: number; f: number; h: number }
  /** The round trip: a ping is answered at once with its own time. */
  | { t: 'ping'; at: number }
  | { t: 'pong'; at: number }
  /** The host's input delay for game `g` (each new game may change it). */
  | { t: 'delay'; g: number; d: number }
  | { t: 'bye' };

/** Protocol version: both sides must run the same build's rules. */
export const NET_VERSION = 3;

/** The host's `?netdelay=N` (1–600 frames): a fixed input delay for trying it out, else undefined (adaptive). */
export function fixedDelay(): number | undefined {
  const n = Number(new URLSearchParams(location.search).get('netdelay'));
  return Number.isFinite(n) && n >= 1 ? Math.min(600, Math.trunc(n)) : undefined;
}

/**
 * The adaptive delay: enough frames for a key to cross before its frame comes up — half the round trip (the slower
 * of the recent ones: the second slowest, a single spike left out) plus 8 ms, in 1/60 s frames rounded up, plus one
 * (the two sides' pictures are not drawn at the same moments), 2 … 20; `stalls` (the last game waited for inputs)
 * adds one. No measurement yet: 5.
 */
export function chooseDelay(rtts: readonly number[], stalls = 0): number {
  if (!rtts.length) return 5;
  const sorted = [...rtts].sort((a, b) => b - a);
  const slow = sorted[Math.min(1, sorted.length - 1)]!;
  const d = Math.ceil((slow / 2 + 8) / (1000 / 60)) + 1 + (stalls > 0 ? 1 : 0);
  return Math.max(2, Math.min(20, d));
}
const PREFIX = 'ttotd-web-';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

function newCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += LETTERS[Math.floor(Math.random() * LETTERS.length)];
  return s;
}

/** Normalise a typed code (case, spaces, the link's ?join=…). */
export function cleanCode(text: string): string {
  const m = /join=([A-Za-z0-9]+)/.exec(text);
  return (m ? m[1]! : text).toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** One connection to the other PC. */
export class NetSession {
  readonly host: boolean;
  readonly code: string;
  private readonly peer: Peer;
  private conn?: DataConnection;
  onMessage?: (m: NetMsg) => void;
  onClose?: (reason: string) => void;
  private closed = false;

  private constructor(peer: Peer, code: string, host: boolean) {
    this.peer = peer;
    this.code = code;
    this.host = host;
  }

  /** Create a session: a code the other player types (or a link). Resolves once the other player has connected. */
  static create(onCode: (code: string) => void, signal: AbortSignal): Promise<NetSession> {
    return new Promise((resolve, reject) => {
      const tryCode = (left: number) => {
        const code = newCode();
        const peer = new Peer(PREFIX + code);
        const s = new NetSession(peer, code, true);
        signal.addEventListener('abort', () => peer.destroy(), { once: true });
        peer.on('open', () => onCode(code));
        peer.on('error', (e: { type?: string }) => {
          if (e.type === 'unavailable-id' && left > 0) {
            peer.destroy();
            tryCode(left - 1);
          } else reject(new Error(netError(e.type)));
        });
        peer.on('connection', (c) => {
          if (s.conn) {
            c.close(); // one joiner only
            return;
          }
          s.attach(c);
          c.on('open', () => resolve(s));
        });
      };
      tryCode(3);
    });
  }

  /** Join the session with this code. */
  static join(code: string, signal: AbortSignal): Promise<NetSession> {
    return new Promise((resolve, reject) => {
      const peer = new Peer();
      const s = new NetSession(peer, code, false);
      signal.addEventListener('abort', () => peer.destroy(), { once: true });
      peer.on('error', (e: { type?: string }) => reject(new Error(netError(e.type))));
      peer.on('open', () => {
        const c = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        s.attach(c);
        c.on('open', () => resolve(s));
      });
    });
  }

  private attach(c: DataConnection) {
    this.conn = c;
    c.on('data', (d) => this.onMessage?.(d as NetMsg));
    c.on('close', () => this.lost(this.host ? 'Player2 has disconnected.' : 'Player1 has disconnected.'));
    c.on('error', () => this.lost('Failed Disconnected.'));
  }

  private lost(reason: string) {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.(reason);
  }

  send(m: NetMsg) {
    if (this.conn?.open) void this.conn.send(m);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.send({ t: 'bye' });
    setTimeout(() => this.peer.destroy(), 200);
  }
}

function netError(type?: string): string {
  switch (type) {
    case 'peer-unavailable':
      return 'No session with that code.';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'The session server cannot be reached.';
    case 'browser-incompatible':
      return 'This browser cannot connect (WebRTC).';
    default:
      return 'Failed to connect.';
  }
}

/** The frame exchange. */
export class Lockstep {
  /** Frames of input delay this game (the host's choice): each side's input goes out for the frame this far ahead. */
  delay: number | undefined;
  /** The game being played (counted on both sides alike) and its next frame. */
  game = 0;
  frame = 0;
  private readonly mine = new Map<number, FrameInput>();
  private readonly theirs = new Map<string, FrameInput>();
  private readonly session: NetSession;
  /** Keys typed here and not yet sent (one goes out a frame), and Enter since the last frame. */
  private readonly keys: string[] = [];
  private enter = false;
  /** performance.now() of the last frame stepped (the time-out). */
  private lastStep = performance.now();
  private readonly sums = new Map<string, number>();
  /** The host: the delays announced (the joiner: received) per game. */
  private readonly delays = new Map<number, number>();
  /** The host's `?netdelay`: fixed, no adapting. */
  private readonly fixed?: number;
  /** The last round trips (ms), newest last, at most 10; the last ping's time. */
  readonly rtts: number[] = [];
  private lastPing = 0;
  /** Frames this game had to wait for the other side's input (the next game's delay). */
  stalls = 0;
  private waiting = false;
  onDesync?: (game: number, frame: number) => void;

  /** `rtts`: the round trips measured while connecting (the first game's delay). */
  constructor(session: NetSession, rtts: number[] = [], fixed?: number) {
    this.session = session;
    this.rtts.push(...rtts.slice(-10));
    this.fixed = fixed;
  }

  /** A message from the other side. */
  receive(m: NetMsg) {
    if (m.t === 'in') this.theirs.set(`${m.g}:${m.f}`, m.i);
    else if (m.t === 'sum') {
      const k = `${m.g}:${m.f}`, mine = this.sums.get(k);
      if (mine === undefined) this.sums.set(k, m.h);
      else if (mine !== m.h) this.onDesync?.(m.g, m.f);
    } else if (m.t === 'ping') this.session.send({ t: 'pong', at: m.at });
    else if (m.t === 'pong') {
      this.rtts.push(performance.now() - m.at);
      if (this.rtts.length > 10) this.rtts.shift();
    } else if (m.t === 'delay') {
      this.delays.set(m.g, m.d);
      if (m.g === this.game) this.delay = m.d;
    }
  }

  /** A ping every half second (both sides measure; the host's choose the delay). */
  tick(now: number) {
    if (now - this.lastPing < 500) return;
    this.lastPing = now;
    this.session.send({ t: 'ping', at: now });
  }

  /**
   * A new game starts (both sides call this at the same point of the same frame). The host chooses its delay from
   * the round trips (and whether the last game had to wait) and announces it; the joiner holds its first frame until
   * the announcement is in.
   */
  newGame() {
    this.game++;
    this.frame = 0;
    this.mine.clear();
    for (const k of this.theirs.keys()) if (Number(k.split(':')[0]) < this.game) this.theirs.delete(k);
    this.lastStep = performance.now();
    if (this.session.host) {
      const d = this.fixed ?? chooseDelay(this.rtts, this.stalls);
      this.delays.set(this.game, d);
      this.session.send({ t: 'delay', g: this.game, d });
    }
    this.delay = this.delays.get(this.game);
    this.stalls = 0;
    this.waiting = false;
  }

  /** Local input waiting to go out. */
  push(keys: string[], enter: boolean) {
    this.keys.push(...keys);
    if (enter) this.enter = true;
  }

  /** This side's keys the game has not played yet, oldest first: sent for the frames ahead, then those not yet sent. */
  pendingKeys(): string[] {
    const sent = [...this.mine.entries()].filter(([f, i]) => f >= this.frame && i.k !== undefined).sort((a, b) => a[0] - b[0]);
    return [...sent.map(([, i]) => i.k!), ...this.keys];
  }

  /** The two inputs of the next frame, or undefined while the other side's (or the joiner's delay) has not arrived. */
  next(): { mine: FrameInput; theirs: FrameInput } | undefined {
    const delay = this.delay;
    if (delay === undefined) return undefined;
    const ahead = this.frame + delay;
    if (!this.mine.has(ahead)) {
      const i: FrameInput = {};
      const k = this.keys.shift();
      if (k !== undefined) i.k = k;
      if (this.enter) i.e = 1;
      this.enter = false;
      this.mine.set(ahead, i);
      this.session.send({ t: 'in', g: this.game, f: ahead, i });
    }
    const early = this.frame < delay;
    const theirs = early ? {} : this.theirs.get(`${this.game}:${this.frame}`);
    if (!theirs) {
      // (one wait counted per frame held up)
      if (!this.waiting) this.stalls++;
      this.waiting = true;
      return undefined;
    }
    this.waiting = false;
    const mine = early ? {} : (this.mine.get(this.frame) ?? {});
    this.mine.delete(this.frame);
    this.theirs.delete(`${this.game}:${this.frame}`);
    this.frame++;
    this.lastStep = performance.now();
    return { mine, theirs };
  }

  /** Seconds since the last frame could be stepped. */
  stalled(): number {
    return (performance.now() - this.lastStep) / 1000;
  }

  /** The latest round trip (ms), if measured. */
  rtt(): number | undefined {
    return this.rtts[this.rtts.length - 1];
  }

  /** Every 120 frames: this side's checksum, compared with the other's. */
  checksum(h: number) {
    if (this.frame % 120 !== 0) return;
    const k = `${this.game}:${this.frame}`, theirs = this.sums.get(k);
    if (theirs !== undefined && theirs !== h) this.onDesync?.(this.game, this.frame);
    this.sums.set(k, h);
    this.session.send({ t: 'sum', g: this.game, f: this.frame, h });
  }
}
