/**
 * Event script player (M9): runs a block's scripts frame by frame at 60 Hz, like `evt_run`, and exposes what
 * they drive — the camera shot, subtitles, the skip sign, scene light & fog — plus a log of every action.
 * See re/notes/overview.md "Event scripts (M9)".
 *
 * Exact (from the exe): command decoding and order; the camera queue (0x30 pushes, `cam_queue_run` @0040ca70 runs
 * the next command in the same frame the previous one finishes); camera time DAT_00a14a30 — a path shot (mode
 * 0x40, `FUN_0040dc20`/`FUN_0040dcd0`) sets it to its start (−1 = keep) and adds 1 per frame up to its end;
 * start = end jumps (`FUN_0040db00`); flag 2 stores a path to resume after the fight (`FUN_0040dba0`);
 * waits: 0x41 N continues once N < camera time, 0x41 0 once the shot has < 1 frame left (DAT_00a39468),
 * 0x40 while camera commands are pending (DAT_00a11924); say(); skippable; light & fog (0x20 / 0x18);
 * 0x45 N waits until flag byte DAT_00a396c0[N] is set (e.g. 248 = DAT_00a397b8, set when the chapter title card
 * ends — the owner sets `flags`); block order by the exe's rules; skipping a scene (`skip_task` @00423da0: Enter while skippable sets
 * DAT_00a11a14 and ends the running path shot; until 0x2C 0 clears it, 0x30 is not queued, the waits
 * 0x40/0x41/0x42/0x74 pass at once, sounds 0x3A/0x3B are dropped and subtitles end).
 * The fight (camera mode 0x21) lasts until the owner calls `endFight()` (gameplay: FUN_0040cda0's rule) or, in
 * viewers without gameplay, `holdFrames`; then the stored path
 * resumes; other camera modes (0x11/0x12/0x14/0x60: screen, player state, view, look-at) finish at once and
 * keep the view; game mode 0 and one player are assumed.
 */
import type { BlockRule, EventFile, SpawnRecord } from './events.ts';
import { evtOpName, readRecordAt, readSpawnRecords } from './events.ts';
import type { Speech } from './dialogue.ts';
import { angleDirection, DEFAULT_SCENE_LIGHT, type SceneLight } from './scenelight.ts';

export interface CameraShot {
  /** Camera mode (0x40 = play a path between two timer values). */
  mode: number;
  params: number[];
}

export interface ActiveShot {
  /** Global camera path id (cam slot ids) and the camera time to sample it at. */
  pathId: number;
  t: number;
  from: number;
  to: number;
  /** Set while the fight (camera mode 0x21) runs: frames left before a viewer without gameplay ends it. */
  fight?: number;
  /** Fight number (camera mode 0x21 [n]): 6 / 7 move the camera along the stored path, others hold it. */
  fightKind?: number;
}

export interface EvtLogEntry {
  frame: number;
  timer: number;
  kind: 'camera' | 'say' | 'skip' | 'light' | 'flow' | 'spawn' | 'sound' | 'other';
  text: string;
}

export interface EvtPlayerOptions {
  rules: BlockRule[];
  /** A sound request (FUN_00495660(id): formats/sound.ts resolves it). */
  sound?: (id: number) => void;
  /** Dialogue lookup (variant already chosen). */
  dialogue: (id: number) => Speech | undefined;
  /** Shared comevtbl, to resolve pointers into it. */
  common?: EventFile;
  /** Frames a fight (camera mode 0x21) lasts here when there is no gameplay (viewers); Infinity with gameplay. */
  holdFrames?: number;
  /** Enemy counts for event ops 0x43 / 0x44 (DAT_00a39546, DAT_00a3ba4a); none = 0 (viewers). */
  enemyCounts?: () => { enemies: number; attackers: number; civilians?: number; aims?: number; camAimed?: boolean };
  /** Route choice for branching blocks (index into the rule targets). */
  choice?: number;
  /** Game mode for 0x73 (DAT_00a3e760). */
  gameMode?: number;
  /** Player count (DAT_00a3b844) for the one-/two-player-only commands. */
  players?: number | (() => number);
  /** DAT_00a3b840 (the players playing), for op 0x12; default `players`. */
  playing?: () => number;
  /** Continue into the next block when one ends. */
  followBlocks?: boolean;
  /** Op 0x74 (FUN_0044fdc0): whether sound channel n (DAT_00a3bab0[n]: 1 the voice) is still playing. */
  channelBusy?: (n: number) => boolean;
}

/** An op 0x72 panel (FUN_0049eb60): {i32 sprite (0 = a hinged model), f32 x, y, z, i32 frames, i32 kept}. */
export interface LessonPanel {
  id: number;
  x: number;
  y: number;
  z: number;
  frames: number;
  /** Kept until flag 6 (DAT_00a396c6) — else shown for `frames` + 20 frames, counted in DAT_00a39546. */
  kept: boolean;
}

/** Prop types a debug start carries over from the block before (doors 0x44, placed props 0x41, the opening car 0x26, chairs 0x33). */
const PRIMED_PROP_TYPES = new Set([0x26, 0x33, 0x41, 0x44]);

export class EventPlayer {
  readonly ef: EventFile;
  readonly opts: Required<Omit<EvtPlayerOptions, 'common' | 'enemyCounts' | 'sound' | 'channelBusy' | 'playing'>> & Pick<EvtPlayerOptions, 'common' | 'enemyCounts' | 'sound' | 'channelBusy' | 'playing'>;
  block = 0;
  scriptIndex = 0;
  /** File offset of the next command, or undefined when the block's scripts are done. */
  pc?: number;
  frame = 0;
  /** Camera time DAT_00a14a30 (what waits and path sampling use). */
  timer = 0;
  /** Frames left in the current path shot (DAT_00a39468). */
  remaining = 0x7fffffff;
  /** Camera commands queued or running (DAT_00a11924). */
  pendingCamera = 0;
  /** The fight camera is finished (DAT_00a3946d): set by `endFight()` (or the viewer hold), cleared by a new fight. */
  fightDone = true; // 1 outside fights (the path camera sets it every frame: FUN_0040da30); a fight clears it
  /**
   * Ops 0x31 / 0x32 with 3 (FUN_0044f390 → DAT_00a39450 = 3; FUN_0040cb40 copies the camera's eye / target and shows
   * that): the camera holds where the fight left it until the next camera command starts.
   */
  cameraHeld = false;
  /**
   * Camera queue release (DAT_00a10c10 via op 0x33): while a fight holds the queue, 1 or 2 take one more command
   * (`FUN_0040ca70`: 1 also runs it in the same frame, 2 from the next).
   */
  private release = 0;
  /** DAT_00a39473 (camera mode 0x15): the fight eye glides 1/16 a frame to its base (FUN_0040cfe0 → FUN_0040d640). */
  fightEyeGlide = false;
  /** Path stored by a flag-2 shot, for a moving fight (6 / 7) to follow. */
  resume?: { pathId: number; from: number; to: number };
  /** The moving fight's times an object set itself (DAT_00a3960c / DAT_00a39610: the Stage 4 boss, FUN_0048ce70). */
  private fightTimes?: { from: number; to: number };
  halted = false;
  done = false;
  queue: CameraShot[] = [];
  shot?: ActiveShot;
  /**
   * Camera mode 0x20 [frames, n] (FUN_0040da30): the eye and angles from entry n of @005984c0 (f32 x y z, i32 pitch
   * yaw roll) every frame; until the next camera command (frames 0 — the chapter select's) or for `frames` (that
   * countdown not modelled: also held).
   */
  fixedCamera?: number;
  /**
   * Training mode (op 0x69, FUN_00420bd0): [0, 1] starts its task (FUN_004a4330: `seq` counts the starts), [0, 0] stops
   * it, [0, 2] starts the clock (DAT_00a3966c), [0, 3] shows / hides it (DAT_00a39580 ^= 1); [n] puts up message n
   * (DAT_00a39680 — the task sets it back to 0 when the message has gone). Op 0x6a [n] waits until the message is n.
   */
  training = { seq: 0, stopped: false, clock: false, shown: false, msg: 0 };
  /**
   * Camera mode 0x60 [time, path, …] (FUN_0040df90, DAT_00a39518): one (time, path) per route; while set, a held
   * fight and the glide back after any fight take the camera from the route's pair (FUN_0040e4a0, which also sets the
   * camera path and time). Cleared by op 0x31 (fight over) and op 0x4D.
   */
  fightBase?: { time: number; path: number }[];

  /** The route's (time, path) of camera mode 0x60, if one is set. */
  get fightBaseNow(): { time: number; path: number } | undefined {
    return this.fightBase?.[this.opts.choice ?? 0] ?? this.fightBase?.[0];
  }
  subtitle?: { speech: Speech; remaining: number; line: number };
  skippable = false;
  /** Flag bytes DAT_00a396c0[N] that op 0x45 waits for; set by game objects (248: title card over). */
  readonly flags = new Uint8Array(0x400);
  /**
   * Approach bands (DAT_00a11880, rows of near/mid/far): the owner fills them with the exe's defaults at stage
   * start (readApproachBands); op 0x0E changes a row.
   */
  bands: number[][] = [];
  /** Word setup for the next words (op 0x61 → FUN_004b1510(group, time budget)); `count` goes up with each. */
  words: { group: number; budget: number; count: number; op2f?: number; clamp?: [number, number] } = { group: 0, budget: 25, count: 0 };
  /** Event op 0x2f (FUN_004b3de0): the rank's save (1) / restore (0), counted by seq. */
  rankSave = { n: -1, seq: 0 };
  /** DAT_00a143a8: op 0x2f's number until the next segment (FUN_0044eab0) or the script's end (FUN_0044e980). */
  op2f = 0;
  /** Event op 0x0F (FUN_00420340): zombies allowed per distance band, DAT_00a3b7f0.. (defaults 2 3 4, FUN_00420480). */
  attackCounts = [2, 3, 4];
  /** Event op 0x1A (FUN_0044eeb0): the default floor height DAT_00a3b80c (the float the command points at). */
  defaultFloor = 0;
  /** Event op 0x10 (FUN_0044ed30 → FUN_00410720): the area's collision meshes (DC pointers into the coli files). */
  collision: number[] = [];
  /** Stage area to draw (DAT_00a11124, op 0x29). */
  area = 0;
  /** Sky row (DAT_00a118d4, op 0x1b) and mode (DAT_00a3e764, op 0x1c: 0 off, 1 turning, 2 still). */
  skyRow = 0;
  skyMode = 1;
  /** Skipping the current scene (DAT_00a11a14). */
  skipping = false;
  /** Event op 0x17's task (FUN_0046da90): the light direction turning from `from` to `to` over `n` frames. */
  private lightTurn?: { from: [number, number]; to: [number, number]; n: number; i: number };
  light: SceneLight = { ...DEFAULT_SCENE_LIGHT, color: [...DEFAULT_SCENE_LIGHT.color], fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] };
  /**
   * Light set 1 (DAT_00a14140): the characters' light — FUN_004af880 puts it on around a rig's draw (FUN_00474ff0), then
   * FUN_004af8d0 back to set 0. Reset at the stage's start by FUN_004af7b0: white, intensity 0.7, direction (0, 0);
   * event ops 0x19 (direction), 0x24 (as 0x20), 0x27 (as 0x23) change it. Fog stays set 0's.
   */
  light1: SceneLight = { ...DEFAULT_SCENE_LIGHT, color: [1, 1, 1], intensity: 0.7, pitch: 0, yaw: 0, fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] };
  /** Spawned objects accumulated during playback. */
  spawns: SpawnRecord[] = [];
  /** Op 0x72's panels (the tutorial's, lesevtbl), in order; the game takes them as they come. */
  panels: LessonPanel[] = [];
  /** Op 0x70 (FUN_0044fcd0): the place a lesson's drill starts again from (FUN_0044fd20), DAT_00816f94 …. */
  checkpoint?: { pc: number; block: number; scriptIndex: number; sceneCount: number };
  /** A debug start's props from the block before (`prime`); the owner adds those that take no word. */
  carried: SpawnRecord[] = [];
  /**
   * Timed challenges (op 0x60, FUN_00420a90 → task FUN_00496cd0): time limit, spawn delay, most attackers at once,
   * how many to spawn, and the records with their weights (10 slots). The engine runs them (objects/challenge.ts).
   */
  challenges: { time: number; delay: number; maxAlive: number; count: number; records: SpawnRecord[]; slots: number[] }[] = [];
  /**
   * DAT_00a3e7b4, the HUD / letterbox mode (event op 0x1F, civilian op 0x1B; stepped each frame by FUN_0047f4a0 —
   * see engine core/frame.ts): 5 at the stage start (FUN_0044e9c0).
   */
  hudMode = 5;
  /** Mission cards (op 0x62, FUN_00420a30): the instructions shown before a challenge. */
  missionCards: { kind: number; frames: number }[] = [];
  /** DAT_0087b95c: a challenge is on (op 0x60 sets it, its end clears it; op 0x63 waits for a value). */
  challengeOn = 0;
  /** Camera mode 0x12 [n] (FUN_0040de70): the players' body routine @005b9900[n]; seq counts the commands. */
  bodyRoutine = { n: -1, seq: 0 };
  /** Camera mode 0x10 [n] (FUN_0040df20): player 1's body shown or not. */
  bodyShown = { on: false, seq: 0 };
  /** Ops 0x31 / 0x32 / 0x4D and fight starts: the players' bodies hidden, back at the eye. */
  bodyHidden = 0;
  /**
   * DAT_00839c90: word boxes on scenery owners (word flags 0x8000 / 0x400000 — breakable boxes) may show (op 0x66;
   * cleared when an enemy wait ends at 0).
   */
  sceneryWords = 0;
  /** DAT_00a3b804: rain on (op 0x1D, FUN_0044ef10; 0 at the stage's start, FUN_0047f3c0). */
  rain = 0;
  /** Event op 0x30 commands with mode 0x21 so far (each clears the off-screen attack lock DAT_00a11a78). */
  fightCommands = 0;
  /** Segment starts so far (event op 0x4d). */
  segmentStarts = 0;
  /** Event op 0x68 (FUN_0044fb50 → FUN_004b3d50): the word level's clamp, DAT_005ea734 max / DAT_00839ca8 min. */
  wordClamp: [number, number] = [2000, 0];
  /** DAT_00a11850: changes at every script change (evt_next_script FUN_0044ec10) — placed props' lifetime. */
  sceneCount = 0;
  /**
   * `FUN_004b29d0` calls: an enemy wait (op 0x43 / 0x44) passed with no enemy left — the players' targets are
   * dropped, scenery words go off and the item timer ticks (FUN_0040b2d0).
   */
  fightEnds = 0;
  log: EvtLogEntry[] = [];

  /** The file the script being run is in: the stage's, or comevtbl for an entry 0 there. */
  private file: EventFile;

  constructor(ef: EventFile, opts: EvtPlayerOptions) {
    this.ef = ef;
    this.file = ef;
    this.opts = { holdFrames: 180, choice: 0, gameMode: 0, players: 1, followBlocks: true, ...opts };
  }

  /**
   * Start `block` at its first script — or, `fromEntry0`, at entry 0 of its list, the set-up the exe starts with when
   * DAT_00a11850 = 0 (FUN_0044e780: the demo and the how-to-play, screens 5 / 9): the area, the HUD, … then on to
   * entry 1 (op 0x4f).
   */
  start(block: number, fromEntry0 = false) {
    this.block = block;
    const b = this.ef.blocks()[block];
    // entry 0 may be in comevtbl (Arcade's Stage 1 block 0: the chapter select, comevtbl +0x5c)
    const c = this.opts.common;
    let e0 = fromEntry0 && b ? this.ef.offsetOf(b.entries[0] ?? 0) : undefined;
    this.file = this.ef;
    if (fromEntry0 && b && e0 === undefined && c) {
      e0 = c.offsetOf(b.entries[0] ?? 0);
      if (e0 !== undefined) this.file = c;
    }
    this.scriptIndex = e0 !== undefined ? -1 : 0;
    this.pc = e0 ?? b?.scripts[0];
    this.timer = 0;
    this.halted = false;
    this.done = this.pc === undefined;
    this.queue = [];
    this.shot = undefined;
    this.fixedCamera = undefined;
    this.pendingCamera = 0;
    this.resume = undefined;
    this.fightTimes = undefined;
    this.remaining = 0x7fffffff;
    this.subtitle = undefined;
    this.skippable = false;
    this.skipping = false;
    this.add('flow', `block ${block} starts`);
  }

  private add(kind: EvtLogEntry['kind'], text: string) {
    this.log.push({ frame: this.frame, timer: this.timer, kind, text });
    if (this.log.length > 2000) this.log.splice(0, this.log.length - 2000);
  }

  private f32At(ptr: number): number | undefined {
    for (const f of [this.ef, this.opts.common]) {
      const o = f?.offsetOf(ptr);
      if (f && o !== undefined && o + 4 <= f.data.length) return new DataView(f.data.buffer, f.data.byteOffset).getFloat32(o, true);
    }
    return undefined;
  }

  /** DAT_00a3960c / DAT_00a39610 written by an object: the running moving fight's times, or the next one's. */
  setFightTimes(from: number, to: number) {
    const s = this.shot;
    if (s?.fight !== undefined && (s.fightKind === 6 || s.fightKind === 7)) this.shot = { ...s, from, to, t: from };
    else this.fightTimes = { from, to };
  }

  /**
   * The fight is over (FUN_0040cda0 found no enemies left): the camera leaves the fight on the next frame.
   * Owners that run the gameplay pass `holdFrames: Infinity` and call this.
   */
  endFight() {
    if (this.shot?.fight !== undefined && !this.fightDone) {
      this.fightDone = true;
      this.add('camera', 'fight over (no enemies left)');
    }
  }

  /** The blocks from block 0 to `block`, each with the branch it takes there (−1: no branch); undefined: not reachable. */
  private routeTo(block: number): { block: number; choice: number }[] | undefined {
    const rules = this.opts.rules, n = this.ef.blocks().length;
    // breadth-first over the block rules, remembering how each block was reached
    const from = new Map<number, { prev: number; choice: number }>([[0, { prev: -1, choice: -1 }]]);
    const todo = [0];
    while (todo.length && !from.has(block)) {
      const b = todo.shift()!;
      const r = rules[b];
      const next: [number, number][] =
        r?.kind === 0 ? [[r.targets[0]!, -1]] : r?.kind === 1 ? r.targets.map((t, i) => [t, i] as [number, number]) : r?.kind === 2 ? [[b + 1, -1]] : [];
      for (const [t, choice] of next)
        if (t >= 0 && t < n && !from.has(t)) {
          from.set(t, { prev: b, choice });
          todo.push(t);
        }
    }
    if (!from.has(block)) return undefined;
    const route: { block: number; choice: number }[] = [];
    for (let t = block; from.get(t)!.prev >= 0; t = from.get(t)!.prev) route.unshift({ block: from.get(t)!.prev, choice: from.get(t)!.choice });
    return route;
  }

  /** The branches to take whatever the play says (a debug start that plays its way to a block: engine core/quick-run.ts). */
  private forced = new Map<number, number>();
  /** The branches taken so far against what the play chose. */
  diverted = 0;
  /** Take the branches that lead to `block`. false: it cannot be reached. */
  takeRoute(block: number): boolean {
    const route = this.ef.blocks()[block] ? this.routeTo(block) : undefined; // (a rule may name a block that is not there)
    this.forced = new Map(route?.filter((r) => r.choice >= 0).map((r) => [r.block, r.choice]));
    return route !== undefined;
  }

  /**
   * Debug start part-way through a stage: a route of blocks from block 0 to `block` (following the block rules;
   * a branch's other targets are tried too), and the lasting state those blocks would leave — stage area, sky,
   * light (fades finished), word set-up, approach bands — without running them; the log names the route taken
   * at the last branch on the way. Returns that route (empty: `block` cannot be reached). Then call `start(block)`.
   */
  prime(block: number): number[] {
    const steps = this.routeTo(block);
    if (!steps) return [];
    const route = steps.map((r) => r.block), choice = steps.filter((r) => r.choice >= 0).at(-1)?.choice ?? 0;
    for (const b of route)
      for (const sc of this.ef.blocks()[b]?.scripts ?? []) {
        let cmds;
        try {
          cmds = this.ef.script(sc);
        } catch {
          continue;
        }
        for (const c of cmds) {
          const w = (k: number) => c.words[k]!;
          if (c.op === 0x20) this.setLight(w(1), [w(2), w(3), w(4)]);
          else if (c.op === 0x23) this.startFade(w(1), w(2), w(3));
          else if (c.op === 0x18) [this.light.pitch, this.light.yaw] = [w(1), w(2)];
          else if (c.op === 0x24) this.setLight(w(1), [w(2), w(3), w(4)], 1);
          else if (c.op === 0x27) this.startFade(w(1), w(2), w(3), 1);
          else if (c.op === 0x19) [this.light1.pitch, this.light1.yaw] = [w(1), w(2)];
          else if (c.op === 0x0e) {
            const fl = (k: number) => new Float32Array(new Uint32Array([w(k)]).buffer)[0]!;
            this.bands[w(1)] = [fl(2), fl(3), fl(4)];
          } else if (c.op === 0x61) this.words = { group: w(1), budget: w(2), count: this.words.count + 1 };
          else if (c.op === 0x29) this.area = (w(1) << 16) >> 16;
          else if (c.op === 0x1b) this.skyRow = w(1);
          else if (c.op === 0x1c) this.skyMode = w(1);
          else if (c.op === 0x10) this.collision = c.words.slice(1).filter((x) => x !== -1).map((x) => x >>> 0);
          else if (c.op === 0x1a) this.defaultFloor = this.f32At(w(1) >>> 0) ?? this.defaultFloor;
          // the letterbox mode, settled (1 / 6 → 2 play, 0 / 3 / 5 → 4 bars in)
          else if (c.op === 0x1f) this.hudMode = [4, 2, 2, 4, 4, 4, 2][w(1) & 0xff] ?? w(1) & 0xff;
        }
      }
    for (let k = 0; k < 100000 && (this.fades.size || this.fades1.size); k++) {
      this.stepFades();
      this.stepFades(1);
    }
    // the props the block just before leaves standing (block 1: block 0's library doors, the opening car, scenery):
    // its spawn ops' records of prop types — not characters, which that block's own fights would have used up
    const last = route[route.length - 1];
    const carried: SpawnRecord[] = [];
    if (last !== undefined)
      for (const sc of this.ef.blocks()[last]?.scripts ?? []) {
        let cmds;
        try {
          cmds = this.ef.script(sc);
        } catch {
          continue;
        }
        for (const c of cmds) {
          if (![0x03, 0x09, 0x0a, 0x0b, 0x0c].includes(c.op) || (c.op === 0x03 && this.playersN() !== 1)) continue;
          let records: SpawnRecord[];
          try {
            records = readSpawnRecords(this.ef, this.opts.common, c.offset);
          } catch {
            continue;
          }
          for (const r of records) if (PRIMED_PROP_TYPES.has(r.type)) carried.push(r);
        }
      }
    this.carried = carried;
    this.opts.choice = 0; // (FUN_0044ec10: back to 0 as the block starts)
    this.log = [];
    this.add('flow', `primed from blocks ${route.join(' → ')} (route ${choice})${carried.length ? `; ${carried.length} props of block ${last} carried over` : ''}`);
    return route;
  }

  /** Sounds repeating (op 0x39 → task FUN_00423cf0). */
  private repeats: { id: number; left: number; every: number; t: number }[] = [];

  /** DAT_00a3b844: the players in the game (`players`, a number or read each time; default 1). */
  private playersN(): number {
    const p = this.opts.players;
    return typeof p === 'function' ? p() : (p ?? 1);
  }

  /** DAT_00a3b840: the players playing. */
  private playingN(): number {
    return this.opts.playing ? this.opts.playing() : this.playersN();
  }

  /** Show dialogue `id` as a subtitle (event op 0x2D; a civilian's op 0x1D → FUN_004239a0) and play its voice. */
  say(id: number, who = '') {
    // (FUN_004239a0: none while a scene is skipped, nor in Boss mode)
    const speech = this.opts.gameMode === 4 ? undefined : this.opts.dialogue(id);
    if (speech && !this.skipping) {
      this.subtitle = { speech, remaining: speech.durationFrames, line: 0 };
      if (speech.voiceSound) this.opts.sound?.(speech.voiceSound); // FUN_004239a0: FUN_00495660(the voice)
    }
    this.add('say', `${who}say ${id}${speech ? `: “${speech.lines.map((l) => l.text).join(' / ')}”` : ''}`);
  }

  /** The route for branching blocks (DAT_00a3b264 — a civilian's op 0x19 sets it, e.g. 1 when she is killed). */
  setRoute(n: number) {
    if (this.opts.choice !== n) this.add('flow', `route ${n}`);
    this.opts.choice = n;
  }

  /** Enter pressed (`skip_task`): skip the scene if it is skippable. Returns whether a skip started. */
  skip(): boolean {
    if (!this.skippable || this.skipping) return false;
    this.skipping = true;
    // DAT_00a14a68 (shot end) = DAT_00a14a64 (shot time): the running path shot ends this frame
    if (this.shot && this.running) this.shot.to = this.counter;
    this.subtitle = undefined;
    this.add('skip', 'scene skipped');
    return true;
  }

  /** Advance one 60 Hz frame. */
  /**
   * Nobody is playing (DAT_00816f7c = 0: every player out of lives, in the continue countdown): the script's wait
   * ops do not pass. The port holds the interpreter (in a fight it is sitting at a wait anyway).
   */
  holdWaits = false;
  /** Event ops 0x14 / 0x15 / 0x16 (FUN_00472880 / FUN_004728a0 / FUN_004728c0; reset by FUN_00472580). */
  light2On = 0;
  spotLightsOn = 0;
  light2Ambient: [number, number, number] = [0.5, 0.5, 0.5];
  /** DAT_00a110b0 (event op 0x35; 0 at each segment start, FUN_0044eab0): camera paths' roll channel is used. */
  cameraRoll = 0;
  /** DAT_00a3e76c (event op 0x37): moving fights' paths advance even during the screen shake. */
  moveThroughShake = 0;
  /** Set by the frame each frame: the screen shake is on (DAT_00a3b84c ≠ 0) on a screen that pauses for it. */
  shaking = false;

  /**
   * The tutorial's jump (FUN_0049b820 …): DAT_00a11850 = `entry`, the script pointer = that entry of the block's list
   * (entry 0 the set-up, so `scripts[entry − 1]`).
   */
  jumpEntry(entry: number) {
    const b = this.ef.blocks()[this.block];
    this.file = this.ef;
    this.scriptIndex = entry - 1;
    this.sceneCount = entry;
    this.pc = entry === 0 ? this.ef.offsetOf(b?.entries[0] ?? 0) : b?.scripts[entry - 1];
    this.yieldFlag = false;
    this.halted = false;
    this.done = this.pc === undefined;
    this.add('flow', `jump to entry ${entry}`);
  }

  /** The command the script stands at (DAT_00a39668): its words (op first), or undefined. */
  currentCommand(): number[] | undefined {
    const o = this.pc;
    if (o === undefined || this.done || this.halted) return undefined;
    const n = this.file.commandLength(o) / 4;
    return Array.from({ length: n }, (_, k) => this.file.word(o + k * 4));
  }

  /**
   * A task dropping the camera (Drill mode's end, FUN_004a7090): the queue emptied (DAT_00a11a68 = DAT_00a3e7c8 = 0),
   * no camera mode (DAT_00a14a2c = FUN_00403090 — the view stays as it was, a fight included), nothing pending
   * (DAT_00a11924 = 0) and DAT_00a10c10 = 1: the next camera command starts at once.
   */
  resetCamera() {
    this.queue = [];
    this.shot = undefined;
    this.running = false;
    this.pendingCamera = 0;
    this.release = 1;
    this.fightDone = true;
    this.add('camera', 'camera reset by a task');
  }

  /** The record at event-data address `ptr` (stage file, else the common one), as a task's FUN_00420050 reads it. */
  recordAt(ptr: number): SpawnRecord | undefined {
    return readRecordAt(this.file, this.opts.common, ptr);
  }

  /** The 32-bit word at event-data address `ptr`, undefined outside the stage file. */
  wordAt(ptr: number): number | undefined {
    const o = this.file.offsetOf(ptr >>> 0);
    return o === undefined ? undefined : this.file.word(o);
  }

  /** The frame wait's countdown (DAT_00a3b2c4) while op 0x42 waits; undefined when the script is not waiting so. */
  waitLeft(): number | undefined {
    const c = this.currentCommand();
    return c?.[0] === 0x42 && this.yieldFlag ? this.countdown : undefined;
  }

  /** A task setting the frame wait's countdown (DAT_00a3b2c4 — FUN_004ab710's hold in Drill mode). */
  setWaitLeft(n: number) {
    if (this.waitLeft() !== undefined) this.countdown = n;
  }

  /** A task moving the script pointer on (DAT_00a39668 += bytes / 4): what it stood at is passed over. */
  skipBytes(bytes: number) {
    if (this.pc === undefined) return;
    this.pc += bytes;
    this.yieldFlag = false;
    this.add('flow', `skipped ${bytes} bytes`);
  }

  /** FUN_0044fd20: back to op 0x70's place (the drill again). */
  restoreCheckpoint() {
    const c = this.checkpoint;
    if (!c) return;
    this.block = c.block;
    this.file = this.ef;
    this.scriptIndex = c.scriptIndex;
    this.sceneCount = c.sceneCount;
    this.pc = c.pc;
    this.yieldFlag = false;
    this.halted = false;
    this.done = false;
    this.add('flow', 'back to the checkpoint');
  }

  step() {
    if (this.done) return;
    if (!this.holdWaits) this.interpret();
    this.updateCamera();
    this.stepFades();
    this.stepFades(1);
    this.stepLightTurn();
    // FUN_00423cf0: the repeating sounds
    this.repeats = this.repeats.filter((r) => {
      if (r.left <= 0 || this.skipping) return false;
      if (r.t === r.every) {
        r.t = 0;
        this.opts.sound?.(r.id);
        r.left--;
      }
      r.t++;
      return true;
    });
    if (this.subtitle) {
      const s = this.subtitle;
      s.remaining--;
      const cur = s.speech.lines[s.line];
      if (cur && cur.nextBelow > 0 && s.remaining < cur.nextBelow && s.line + 1 < s.speech.lines.length) s.line++;
      if (s.remaining <= 0) this.subtitle = undefined;
    }
    this.frame++;
  }

  private nextScript(): boolean {
    const b = this.ef.blocks()[this.block];
    this.file = this.ef;
    this.scriptIndex++;
    this.sceneCount++;
    this.pc = b?.scripts[this.scriptIndex];
    // FUN_0044ec10: whenever the next script is taken (in this block or after the branch) the route DAT_00a3b264
    // goes back to 0 — a civilian's op 0x19 only counts for the branch at the end of the script it was set in
    if (this.pc !== undefined) {
      this.setRoute(0);
      return true;
    }
    const rule = this.opts.rules[this.block];
    let next = -1;
    if (rule?.kind === 0) next = rule.targets[0]!;
    else if (rule?.kind === 1) {
      const forced = this.forced.get(this.block);
      if (forced !== undefined && forced !== this.opts.choice) this.diverted++;
      next = rule.targets[forced ?? this.opts.choice] ?? rule.targets[0]!;
    }
    else if (rule?.kind === 2) next = this.block + 1;
    const exists = next >= 0 && this.ef.blocks()[next] !== undefined; // a −1 entry (a hole) ends the stage
    this.add('flow', `block ${this.block} done → ${exists ? `block ${next}` : 'end of stage'}`);
    if (this.opts.followBlocks && exists) {
      const keepFrame = this.frame;
      this.setRoute(0);
      this.start(next);
      this.frame = keepFrame;
      return true;
    }
    this.done = true;
    this.op2f = 0;
    return false;
  }

  private interpret() {
    if (this.halted) return;
    for (let guard = 0; guard < 512 && this.pc !== undefined; guard++) {
      const o = this.pc;
      const w = (k: number) => this.file.word(o + k * 4);
      const op = w(0);
      const len = this.file.commandLength(o);
      const advance = () => (this.pc = o + len);
      switch (op) {
        case 0x4d:
          this.timer = 0;
          this.bodyHidden++; // FUN_0044eab0: DAT_00a145c4 &= ~1
          this.fightBase = undefined; // FUN_0044eab0: DAT_00a39518 = 0
          this.fightEyeGlide = false; // FUN_0044eab0: DAT_00a39473 = 0
          this.remaining = 0x7fffffff;
          this.add('flow', 'segment start (camera time = 0)');
          this.op2f = 0; // FUN_0044eab0: DAT_00a143a8 = 0
          this.segmentStarts++; // FUN_0044eab0 also resets DAT_00a143b0 (the animation counter)
          this.cameraRoll = 0; // FUN_0044eab0: DAT_00a110b0 = 0
          advance();
          break;
        case 0x2f:
          // FUN_0044f990: DAT_00a143a8 = n; FUN_004b3de0(n) — 1 saves the rank (once), 0 puts the saved one back
          this.rankSave = { n: w(1) << 16 >> 16, seq: this.rankSave.seq + 1 };
          this.op2f = this.rankSave.n;
          this.add('flow', `rank ${w(1) === 1 ? 'saved' : 'restored'} (op 0x2f ${w(1)})`);
          advance();
          break;
        case 0x48:
          // FUN_0044f8e0: flag byte DAT_00a396c0[n] = 1
          if (w(1) >= 0 && w(1) < this.flags.length) this.flags[w(1)] = 1;
          this.add('flow', `flag ${w(1)} = 1`);
          advance();
          break;
        case 0x72: {
          // FUN_0049eb60: the tutorial's panels — none while a scene is skipped (DAT_00a11a14)
          if (!this.skipping)
            for (let k = 1; w(k) !== -1 && k < 32; k++) {
              const o2 = this.file.offsetOf(w(k) >>> 0);
              if (o2 === undefined) continue;
              const f = this.file, fl = (q: number) => new DataView(f.data.buffer, f.data.byteOffset).getFloat32(q, true);
              this.panels.push({ id: f.word(o2), x: fl(o2 + 4), y: fl(o2 + 8), z: fl(o2 + 12), frames: f.word(o2 + 16), kept: f.word(o2 + 20) !== 0 });
            }
          this.add('spawn', `panels ${this.panels.length}`);
          advance();
          break;
        }
        case 0x74: {
          // FUN_0044fdc0: yield once, then wait while sound channel n plays (FUN_004b88e0 not 0 / 5); not while skipping
          if (this.skipping) {
            this.yieldFlag = false;
            advance();
            break;
          }
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            return;
          }
          if (this.opts.channelBusy?.(w(1))) return;
          this.yieldFlag = false;
          advance();
          break;
        }
        case 0x70:
          // FUN_0044fcd0: the place after it, kept for FUN_0044fd20
          advance();
          this.checkpoint = { pc: this.pc!, block: this.block, scriptIndex: this.scriptIndex, sceneCount: this.sceneCount };
          break;
        case 0x2e:
          // FUN_0044f970: while a scene is skipped, stop the voice (FUN_00495660(0x80000002))
          if (this.skipping) this.opts.sound?.(0x80000002);
          advance();
          break;
        case 0x60: {
          // FUN_00420a90: a timed challenge — time, delay, most at once, count, then (weight, record) … −1
          const records: SpawnRecord[] = [], slots: number[] = [];
          for (let k = 5; w(k) !== -1 && k < 40; k += 2) {
            const r = readRecordAt(this.file, this.opts.common, w(k + 1));
            if (!r) continue;
            for (let n = 0; n < w(k); n++) slots.push(records.length);
            records.push(r);
          }
          this.challenges.push({ time: w(1), delay: w(2), maxAlive: w(3), count: w(4), records, slots });
          this.challengeOn = 1;
          this.add('spawn', `challenge: ${w(1)} frames, one every ${w(2)} while under ${w(3)} attacking, ${w(4)} in all (${records.length} kinds)`);
          advance();
          break;
        }
        case 0x1f:
          // FUN_0044ef50: the HUD / letterbox mode DAT_00a3e7b4 (1 bars slide away → gameplay, 3 slide in, 5 at once)
          this.hudMode = w(1) & 0xff;
          this.add('other', `letterbox mode ${w(1)}`);
          advance();
          break;
        case 0x62:
          // FUN_00420a30: the mission card task FUN_004968a0 — kind (which instruction image), frames it holds
          this.missionCards.push({ kind: w(1), frames: w(2) });
          this.add('other', `mission card ${w(1)} (held ${w(2)} frames)`);
          advance();
          break;
        case 0x63:
          // FUN_0044fad0: yield once, then until DAT_0087b95c = n
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            this.add('flow', `wait until the challenge flag is ${w(1)}`);
            return;
          }
          if (this.challengeOn !== w(1)) return;
          this.yieldFlag = false;
          advance();
          break;
        case 0x40:
          // FUN_0044f5a0: yield while camera commands are pending (DAT_00a11924)
          if (this.pendingCamera !== 0 && !this.skipping) {
            if (!this.yieldFlag) this.add('flow', 'wait for the camera');
            this.yieldFlag = true;
            return;
          }
          this.yieldFlag = false;
          advance();
          break;
        case 0x38:
        case 0x3a:
          // FUN_0044f220 / FUN_0044f270 (0x3a not while a scene is skipped): FUN_00495660(id)
          if (op === 0x38 || !this.skipping) {
            this.add('sound', `play sound 0x${(w(1) >>> 0).toString(16)}`);
            this.opts.sound?.(w(1) >>> 0);
          }
          advance();
          break;
        case 0x39:
          // FUN_0044f240 → FUN_00423d40(id, count, every): played now and again every `every` frames, count − 1 more
          // times (task FUN_00423cf0; ends when a scene is skipped)
          this.opts.sound?.(w(1) >>> 0);
          this.repeats.push({ id: w(1) >>> 0, left: (w(2) << 16 >> 16) - 1, every: w(3) << 16 >> 16, t: 1 });
          this.add('sound', `play sound 0x${(w(1) >>> 0).toString(16)} ×${w(2)} every ${w(3)}`);
          advance();
          break;
        case 0x5f:
          // FUN_0044f2e0 → FUN_00495b90: stop the music (0x80000000), then play the third word
          this.opts.sound?.(0x80000000);
          this.opts.sound?.(w(3) >>> 0);
          this.add('sound', `stream 0x${(w(3) >>> 0).toString(16)}`);
          advance();
          break;
        case 0x42:
          // FUN_0044f650: reached mid-frame → store N and yield; later frames count down, continue once < 0
          if (this.skipping) {
            this.yieldFlag = false;
            advance();
            break;
          }
          if (!this.yieldFlag) {
            this.countdown = w(1);
            this.yieldFlag = true;
            this.add('flow', `wait ${w(1)} frames (${(w(1) / 60).toFixed(2)} s)`);
            return;
          }
          if (this.countdown >= 0 && --this.countdown >= 0) return;
          this.yieldFlag = false;
          advance();
          break;
        case 0x45: {
          // FUN_0044f7f0: reached mid-frame → yield once; later frames continue once the flag is set
          const n = w(1);
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            this.add('flow', `wait for flag ${n}`);
            return;
          }
          if (!this.flags[n]) return;
          this.yieldFlag = false;
          advance();
          break;
        }
        case 0x69: {
          const a = w(1);
          const t = this.training;
          if (a === 0) {
            const sub = w(2);
            if (sub === 1) Object.assign(t, { seq: t.seq + 1, stopped: false, clock: false, shown: false, msg: 0 });
            else if (sub === 0) t.stopped = true;
            else if (sub === 2) t.clock = true;
            else if (sub === 3) t.shown = !t.shown;
            this.add('flow', `training: ${['stop', 'start', 'clock on', 'clock shown / hidden'][sub] ?? `op 0x69 0 ${sub}`}`);
          } else {
            t.msg = a;
            this.add('flow', `training: message ${a}`);
          }
          advance();
          break;
        }
        case 0x6a: {
          // FUN_0044fb80: yield once, then wait until the training message is n
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            this.add('flow', `wait until the training message is ${w(1)}`);
            return;
          }
          if (this.training.msg !== w(1)) return;
          this.yieldFlag = false;
          advance();
          break;
        }
        case 0x43:
        case 0x44: {
          // FUN_0044f6e0 / FUN_0044f760: yield once, then wait until at most N enemies (0x43: alive DAT_00a39546,
          // 0x44: not dying DAT_00a3ba4a) and the fight camera is finished (DAT_00a3946d)
          const n = w(1);
          if (this.skipping) {
            this.yieldFlag = false;
            advance();
            break;
          }
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            this.add('flow', `wait until at most ${n} ${op === 0x43 ? 'enemies' : 'enemies fighting'}`);
            return;
          }
          const c = this.opts.enemyCounts?.() ?? { enemies: 0, attackers: 0 };
          if (!((op === 0x43 ? c.enemies : c.attackers) <= n && this.fightDone)) return;
          if ((op === 0x43 ? c.enemies : c.attackers) === 0) {
            this.sceneryWords = 0; // FUN_004b29d0
            this.fightEnds++;
          }
          this.yieldFlag = false;
          advance();
          break;
        }
        case 0x6b: {
          // FUN_0044fbc0: wait until at most n attackers (DAT_00a3ba4a), a player in play (Drill mode's frogs)
          const n = w(1);
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            this.add('flow', `wait until at most ${n} attackers`);
            return;
          }
          const c = this.opts.enemyCounts?.() ?? { enemies: 0, attackers: 0 };
          if (c.attackers > n) return;
          this.yieldFlag = false;
          advance();
          break;
        }
        case 0x68:
          // FUN_0044fb50 → FUN_004b3d50(a, b): the word level's clamp (max a / 10, min b / 10)
          this.wordClamp = [Math.trunc(w(1) / 10), Math.trunc(w(2) / 10)];
          this.add('other', `word level clamp ${this.wordClamp[1]}–${this.wordClamp[0]}`);
          advance();
          break;
        case 0x1d:
          // FUN_0044ef10: DAT_00a3b804 = n — the rain (engine objects/rain.ts)
          this.rain = w(1);
          this.add('other', `rain ${this.rain ? 'on' : 'off'}`);
          advance();
          break;
        case 0x66:
          // FUN_0044fb10 → FUN_004b2a20: DAT_00839c90 = n
          this.sceneryWords = w(1);
          this.add('other', `scenery words ${this.sceneryWords ? 'on' : 'off'}`);
          advance();
          break;
        case 0x46: {
          // FUN_0044f840: yield once, then wait until at most N civilians are still in play (DAT_00a3e7a8) and the
          // fight camera is finished (DAT_00a3946d)
          const n = w(1);
          if (this.skipping) {
            this.yieldFlag = false;
            advance();
            break;
          }
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            this.add('flow', `wait until at most ${n} civilians in play`);
            return;
          }
          const c = this.opts.enemyCounts?.();
          if (!((c?.civilians ?? 0) <= n && this.fightDone)) return;
          this.yieldFlag = false;
          advance();
          break;
        }
        case 0x31:
        case 0x32:
          // FUN_0044f390: camera back to path mode (camera mode 1) — the fight is over for the camera queue
          // (0x32 = FUN_0044f420: the same once a player is in play — the boss block)
          this.fightBase = undefined; // DAT_00a39518 = 0
          this.fightEyeGlide = false; // DAT_00a39473 = 0
          if (w(1) === 3) this.cameraHeld = true; // FUN_0040cb40: hold the camera as it is
          this.bodyHidden++; // DAT_00a145c4 &= ~1; the players' body routine back to the eye (FUN_0040e2a0(1, n))
          if (this.shot?.fight !== undefined) {
            this.shot = { ...this.shot, fight: undefined, fightKind: undefined };
            this.pendingCamera--;
          }
          this.add('camera', `fight ends (path mode ${w(1)})`);
          advance();
          break;
        case 0x33:
          // FUN_0044f510: DAT_00a10c10 = a, DAT_00a11924 += n
          this.release = w(1);
          this.pendingCamera += w(2);
          this.add('camera', `camera queue: release ${w(1)}, pending ${w(2) >= 0 ? '+' : ''}${w(2)}`);
          advance();
          break;
        case 0x41: {
          // FUN_0044f5e0: reached mid-frame → yield once; later frames check the condition
          const n = w(1);
          if (this.skipping) {
            this.yieldFlag = false;
            advance();
            break;
          }
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            this.add('flow', n === 0 ? 'wait until the camera shot ends' : `wait until camera time ${n}`);
            return;
          }
          if (!(n === 0 ? this.remaining < 1 : n < this.timer)) return;
          this.yieldFlag = false;
          advance();
          break;
        }
        case 0x30:
        case 0x6c:
        case 0x6d: {
          // 0x6C / 0x6D queue only with one / two players (DAT_00a3b844)
          const mine = op === 0x30 || (op === 0x6c && this.playersN() === 1) || (op === 0x6d && this.playersN() === 2);
          if (op === 0x30 && w(1) === 0x21) this.fightCommands++; // FUN_0044f310: DAT_00a11a78 = 0
          if (mine && !this.skipping) {
            const mode = w(1);
            const params = Array.from({ length: len / 4 - 2 }, (_, k) => w(2 + k));
            this.queue.push({ mode, params });
            this.pendingCamera++;
          }
          advance();
          break;
        }
        case 0x2d: {
          this.say(w(1) & 0xffff);
          advance();
          break;
        }
        case 0x2c:
          this.skippable = w(1) !== 0;
          if (!this.skippable) this.skipping = false;
          this.add('skip', this.skippable ? 'skippable scene starts (skip sign on)' : 'skippable scene ends');
          advance();
          break;
        case 0x20:
          this.setLight(w(1), [w(2), w(3), w(4)]);
          advance();
          break;
        case 0x23:
          this.startFade(w(1), w(2), w(3));
          advance();
          break;
        case 0x17:
          // FUN_0044ee80 → FUN_0046da40: turn the light (DAT_00a11ad8 / adc) to (pitch, yaw) over n frames
          this.lightTurn = { from: [this.light.pitch, this.light.yaw], to: [w(1), w(2)], n: Math.max(1, w(3)), i: 0 };
          this.add('light', `light direction to pitch ${w(1)} yaw ${w(2)} over ${w(3)} frames`);
          advance();
          break;
        case 0x18:
          this.light.pitch = w(1);
          this.light.yaw = w(2);
          this.add('light', `light direction pitch ${w(1)} yaw ${w(2)}`);
          advance();
          break;
        case 0x19: // FUN_0044ee50: light set 1's direction
          this.light1.pitch = w(1);
          this.light1.yaw = w(2);
          this.add('light', `character light direction pitch ${w(1)} yaw ${w(2)}`);
          advance();
          break;
        case 0x24: // FUN_00450780 → FUN_00450540(1)
          this.setLight(w(1), [w(2), w(3), w(4)], 1);
          advance();
          break;
        case 0x27: // FUN_00451330 → FUN_00450be0(1)
          this.startFade(w(1), w(2), w(3), 1);
          advance();
          break;
        case 0x0e: {
          // FUN_00420430: row, then near / mid / far as floats
          const fl = (k: number) => new Float32Array(new Uint32Array([w(k)]).buffer)[0]!;
          this.bands[w(1)] = [fl(2), fl(3), fl(4)];
          this.add('other', `approach band ${w(1)} = ${this.bands[w(1)]!.map((v) => v.toFixed(1)).join(' / ')}`);
          advance();
          break;
        }
        case 0x10: {
          this.collision = [];
          for (let k = 1; k < len / 4 && w(k) !== -1; k++) this.collision.push(w(k) >>> 0);
          this.add('other', `collision meshes ${this.collision.map((p) => '0x' + p.toString(16)).join(' ') || '(none)'}`);
          advance();
          break;
        }
        case 0x1a: {
          this.defaultFloor = this.f32At(w(1) >>> 0) ?? this.defaultFloor;
          this.add('other', `default floor ${this.defaultFloor.toFixed(1)}`);
          advance();
          break;
        }
        case 0x12: {
          // FUN_004203c0 ("ZXAT2"): op 0x0F's attack counts, the first + 1 with two players
          for (let k = 1, i = 0; k < len / 4 && w(k) !== -1 && i < 3; k++, i++) this.attackCounts[i] = w(k);
          if (this.playingN() === 2) this.attackCounts[0]!++;
          this.add('other', `attack counts ${this.attackCounts.join(' ')} (op 0x12)`);
          advance();
          break;
        }
        case 0x64:
        case 0x65:
          // FUN_0044fa90 / FUN_0044fab0: op 0x61's word setup only with one / two players (DAT_00a3b844)
          if ((op === 0x64 ? 1 : 2) === this.playersN()) {
            this.words = { group: w(1), budget: w(2), count: this.words.count + 1, op2f: this.op2f, clamp: this.wordClamp };
            this.add('other', `words: group ${w(1)}, time ${w(2)} (op 0x${op.toString(16)})`);
          }
          advance();
          break;
        case 0x14:
          // FUN_00472880: DAT_00a11852 — the second light set on / off
          this.light2On = w(1) & 0xff;
          this.add('light', `second light set ${this.light2On ? 'on' : 'off'}`);
          advance();
          break;
        case 0x15:
          // FUN_004728a0: DAT_00a3b70e — the players' spot lights (FUN_00472670)
          this.spotLightsOn = w(1) & 0xff;
          this.add('light', `players' spot lights ${this.spotLightsOn ? 'on' : 'off'}`);
          advance();
          break;
        case 0x16: {
          // FUN_004728c0: the second set's ambient from three floats the words point at
          const f = (ptr: number) => {
            const o = this.file.offsetOf(ptr >>> 0);
            return o === undefined ? 0.5 : new DataView(this.file.data.buffer, this.file.data.byteOffset, this.file.data.byteLength).getFloat32(o, true);
          };
          this.light2Ambient = [f(w(1)), f(w(2)), f(w(3))];
          this.add('light', `second light set ambient ${this.light2Ambient.map((v) => v.toFixed(2)).join(' ')}`);
          advance();
          break;
        }
        case 0x35:
          // FUN_0044f540: DAT_00a110b0 — FUN_0040e8b0 reads the paths' roll channel only while it is set
          this.cameraRoll = w(1);
          this.add('other', `camera roll ${w(1) ? 'on' : 'off'}`);
          advance();
          break;
        case 0x37:
          // FUN_0044f580: DAT_00a3e76c — 1: moving fights' paths go on through the shake (FUN_00452a30 / FUN_00452b60)
          this.moveThroughShake = w(1);
          this.add('other', `moving fights ${w(1) ? 'ignore' : 'pause for'} the shake`);
          advance();
          break;
        case 0x47: {
          // FUN_0044f890: yield once (DAT_00a3b860), then wait until the fight camera is back (DAT_00a3946f /
          // DAT_00a3946d) and no object registered an aim (DAT_00a3f010 = 0); the hold while nobody plays as usual
          if (!this.yieldFlag) {
            this.yieldFlag = true;
            this.add('flow', 'wait until the fight camera is back and no enemy is aimed at');
            return;
          }
          const c = this.opts.enemyCounts?.();
          // (DAT_00a3946f: FUN_0040cfe0 — no aims and the held fight's look back on the path's target; DAT_00a3946d:
          // the fight camera done)
          if (!((this.fightDone || c?.camAimed) && (c?.aims ?? 0) === 0)) return;
          this.yieldFlag = false;
          advance();
          break;
        }
        case 0x0f: {
          // the list until −1 overwrites the counts from the first
          for (let k = 1, i = 0; k < len / 4 && w(k) !== -1 && i < 3; k++, i++) this.attackCounts[i] = w(k);
          this.add('other', `attack counts ${this.attackCounts.join(' ')}`);
          advance();
          break;
        }
        case 0x61:
          this.words = { group: w(1), budget: w(2), count: this.words.count + 1, op2f: this.op2f, clamp: this.wordClamp };
          this.add('other', `words: group ${w(1)}, time ${w(2)}`);
          advance();
          break;
        case 0x29:
          this.area = (w(1) << 16) >> 16;
          this.add('other', `stage area ${this.area}`);
          advance();
          break;
        case 0x1b:
          this.skyRow = w(1);
          this.add('light', `sky row ${this.skyRow}`);
          advance();
          break;
        case 0x1c:
          this.skyMode = w(1);
          this.add('light', `sky ${['off', 'on', 'on (still)'][this.skyMode] ?? this.skyMode}`);
          advance();
          break;
        case 0x73: {
          const m = w(1), mode = this.opts.gameMode;
          const cont = m < 100 ? m === mode : m - 100 !== mode;
          if (cont) advance();
          else {
            const target = this.file.offsetOf(w(2));
            this.add('flow', `game mode branch → 0x${(target ?? 0).toString(16)}`);
            this.pc = target;
          }
          break;
        }
        case 0x4f:
          // evt_next_script does not yield: the next script runs on in the same frame
          if (!this.nextScript()) return;
          break;
        case 0x71:
          // FUN_0044fd20: back to op 0x70's place (Drill mode's lines again), or on when none was kept
          if (this.checkpoint) this.restoreCheckpoint();
          else advance();
          break;
        case 0x4e:
          this.halted = true;
          this.yieldFlag = true;
          this.add('flow', 'halt');
          return;
        case 0x03:
        case 0x07:
        case 0x09:
        case 0x0a:
        case 0x0b:
        case 0x0c:
        case 0x0d: {
          // 0x03 / 0x07 spawn only with one / two players (FUN_0041fdd0 / FUN_0041fe10, DAT_00a3b844); 0x0D
          // (FUN_004201f0) not while a scene is being skipped (DAT_00a11a14)
          if ((op === 0x03 && this.playersN() !== 1) || (op === 0x07 && this.playersN() !== 2) || (op === 0x0d && this.skipping)) {
            advance();
            break;
          }
          // (a script in comevtbl — an entry 0 — points at records in the stage's file too)
          const records = readSpawnRecords(this.file, this.file === this.ef ? this.opts.common : this.ef, o);
          for (const r of records) {
            this.spawns.push(r);
            const typeName = r.type === 0x41 ? `placed[${r.kind}]` : r.type === 0x63 ? 'skip_task' : r.type === 0x60 ? 'title_card' : `type_0x${r.type.toString(16)}`;
            const posStr = r.pos ? ` (${r.pos.map((v) => v.toFixed(0)).join(', ')})` : '';
            const chrStr = r.pos ? ` skel=${r.skeleton} hp=${r.hp}` : '';
            this.add('spawn', `${evtOpName(op)} ${typeName}${chrStr}${posStr}`);
          }
          advance();
          break;
        }
        default: {
          const kind: EvtLogEntry['kind'] =
            op === 0x72 ? 'spawn' : op >= 0x50 && op <= 0x5a ? 'sound' : op === 0x19 || op === 0x24 ? 'light' : 'other';
          const args = Array.from({ length: Math.min(len / 4 - 1, 6) }, (_, k) => w(1 + k));
          this.add(kind, `${evtOpName(op)} ${args.map((a) => (Math.abs(a) < 0x10000 ? a : '0x' + (a >>> 0).toString(16))).join(' ')}${len / 4 - 1 > 6 ? ' …' : ''}`);
          advance();
        }
      }
    }
  }

  /**
   * 0x23 (FUN_00450be0(0)): fade one light/fog value towards a target by a fixed step per frame
   * ({active, current, target, step} records @00a3b3a0, stepped by FUN_00450240 each frame).
   * Targets: subs 0/1/6/7/8/10 point at a float; 2/3/4 (fog colour channel) are ints; 9 = all light channels.
   */
  private fades = new Map<string, { target: number; step: number }>();
  /** Set 1's fades (records @00a3b2e0). */
  private fades1 = new Map<string, { target: number; step: number }>();
  /**
   * FUN_00450be0 (ops 0x23 / 0x27): fade entry `sub` to `a` over `frames` frames — each value's step is
   * |target − current| / frames, taken at the start (0 frames: a step of 0). Entries 0 / 1 fog start / end, 2–4 the
   * fog colour's red / green / blue (0–255), 5 all three to one value, 6–8 the light colour, 9 all of it, 10 the
   * intensity; 0–1 and 6–10 take a float from the event data (FUN_0044e770).
   */
  private startFade(sub: number, a: number, frames: number, which: 0 | 1 = 0) {
    const fades = which ? this.fades1 : this.fades, light = which ? this.light1 : this.light;
    const keys: Record<number, string[]> = { 0: ['fogStart'], 1: ['fogEnd'], 2: ['fogR'], 3: ['fogG'], 4: ['fogB'], 5: ['fogR', 'fogG', 'fogB'], 6: ['r'], 7: ['g'], 8: ['b'], 9: ['r', 'g', 'b'], 10: ['intensity'] };
    const ks = keys[sub];
    if (!ks) {
      this.add('light', `fade sub ${sub} ${a} ${frames} (not decoded)`);
      return;
    }
    const target = sub >= 2 && sub <= 5 ? a / 255 : this.f32At(a);
    if (target === undefined) return;
    for (const k of ks) {
      const cur = this.lightValue(light, k);
      fades.set(k, { target, step: frames ? Math.abs(target - cur) / frames : 0 });
    }
    if (sub <= 1) light.fog = true;
    this.add('light', `${which ? 'character ' : ''}fade ${ks.join('/')} → ${target.toFixed(2)} over ${frames} frames`);
  }

  /** FUN_004a4130 (Training mode's end): both sets' colours to `target` over `frames` frames. */
  fadeLights(target: number, frames: number) {
    for (const [L, fades] of [[this.light, this.fades], [this.light1, this.fades1]] as const)
      for (const k of ['r', 'g', 'b']) fades.set(k, { target, step: Math.abs(target - this.lightValue(L, k)) / frames });
  }

  private lightValue(L: SceneLight, k: string): number {
    return ({ fogStart: L.fogStart, fogEnd: L.fogEnd, fogR: L.fogColor[0], fogG: L.fogColor[1], fogB: L.fogColor[2], r: L.color[0], g: L.color[1], b: L.color[2], intensity: L.intensity } as Record<string, number>)[k]!;
  }

  private stepFades(which: 0 | 1 = 0) {
    const L = which ? this.light1 : this.light, fades = which ? this.fades1 : this.fades;
    const get = (k: string) => this.lightValue(L, k);
    const set = (k: string, v: number) => {
      if (k === 'fogStart') L.fogStart = v;
      else if (k === 'fogEnd') L.fogEnd = v;
      else if (k === 'fogR') L.fogColor[0] = v;
      else if (k === 'fogG') L.fogColor[1] = v;
      else if (k === 'fogB') L.fogColor[2] = v;
      else if (k === 'intensity') L.intensity = v;
      else L.color['rgb'.indexOf(k)] = v;
    };
    for (const [k, f] of fades) {
      const cur = get(k);
      // FUN_00450240: move by step towards the target; snap and stop once reached
      const next = f.target - cur >= 0 ? Math.min(cur + f.step, f.target) : Math.max(cur - f.step, f.target);
      set(k, next);
      if (next === f.target) fades.delete(k);
    }
  }

  private setLight(sub: number, a: number[], which: 0 | 1 = 0) {
    const L = which ? this.light1 : this.light, fades = which ? this.fades1 : this.fades;
    const f = (p: number) => this.f32At(p);
    const set = (desc: string) => this.add('light', which ? `character ${desc}` : desc);
    const cancel: Record<number, string[]> = { 0: ['fogStart'], 1: ['fogEnd'], 2: ['fogR'], 3: ['fogG'], 4: ['fogB'], 5: ['fogR', 'fogG', 'fogB'], 6: ['r'], 7: ['g'], 8: ['b'], 9: ['r', 'g', 'b'], 10: ['intensity'] };
    for (const k of cancel[sub] ?? []) fades.delete(k);
    switch (sub) {
      case 0: { const v = f(a[0]!); if (v !== undefined) { L.fogStart = v; L.fog = true; } set(`fog start ${v?.toFixed(0)}`); break; }
      case 1: { const v = f(a[0]!); if (v !== undefined) { L.fogEnd = v; L.fog = true; } set(`fog end ${v?.toFixed(0)}`); break; }
      case 2: L.fogColor[0] = a[0]! / 255; set(`fog red ${a[0]}`); break;
      case 3: L.fogColor[1] = a[0]! / 255; set(`fog green ${a[0]}`); break;
      case 4: L.fogColor[2] = a[0]! / 255; set(`fog blue ${a[0]}`); break;
      case 5: L.fogColor = [a[0]! / 255, a[1]! / 255, a[2]! / 255]; set(`fog colour ${a.join(', ')}`); break;
      case 6: case 7: case 8: { const v = f(a[0]!); if (v !== undefined) L.color[sub - 6] = v; set(`light ${'rgb'[sub - 6]} ${v?.toFixed(2)}`); break; }
      case 9: { const v = a.map(f); v.forEach((x, k) => { if (x !== undefined) L.color[k] = x; }); set(`light colour ${v.map((x) => x?.toFixed(2)).join(', ')}`); break; }
      case 10: { const v = f(a[0]!); if (v !== undefined) L.intensity = v; set(`light intensity ${v?.toFixed(2)}`); break; }
      default: set(`light/fog sub ${sub}`);
    }
  }

  /**
   * FUN_0046da90 (event op 0x17's task): frame i of n — the rotations Ry(yaw)·Rx(pitch) of the start and the target
   * blended by i / n (FUN_00476550) and turned back into angles (FUN_0040bf40); at n the target (FUN_0046d810). Ported
   * as the blend of the two light directions (the light uses only the direction).
   */
  private stepLightTurn() {
    const t = this.lightTurn;
    if (!t) return;
    if (++t.i >= t.n) {
      [this.light.pitch, this.light.yaw] = t.to;
      this.lightTurn = undefined;
      return;
    }
    const a = angleDirection(t.from[0], t.from[1]), b = angleDirection(t.to[0], t.to[1]);
    const k = t.i / t.n;
    const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
    const om = Math.acos(dot);
    const [wa, wb] = om < 1e-6 ? [1 - k, k] : [Math.sin((1 - k) * om) / Math.sin(om), Math.sin(k * om) / Math.sin(om)];
    const d = [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
    const K = 65536 / (2 * Math.PI);
    // angleDirection: (cos p · sin y, −sin p, cos p · cos y)
    this.light.yaw = Math.trunc(Math.atan2(d[0]!, d[2]!) * K) & 0xffff;
    this.light.pitch = Math.trunc(Math.asin(Math.max(-1, Math.min(1, -d[1]! / Math.hypot(d[0]!, d[1]!, d[2]!)))) * K) & 0xffff;
  }

  /** One frame of the camera queue (`cam_queue_run` @0040ca70 with the mode handlers @005a2a30). */
  private updateCamera() {
    for (let guard = 0; guard < 64; guard++) {
      const s = this.shot;
      if (s && s.fight !== undefined) {
        // Moving fights (FUN_00452a30 / FUN_00452b60): the stored path's time advances by one a frame
        if (s.fightKind === 6 || s.fightKind === 7) {
          // (paused during the screen shake unless op 0x37 set DAT_00a3e76c)
          if ((s.fightKind === 6 ? s.t < s.to : s.t <= s.to) && (this.moveThroughShake === 1 || !this.shaking)) s.t++;
          this.timer = s.t;
          this.remaining = s.to - s.t;
        } else this.remaining = -1; // FUN_004526f0: DAT_00a39468 = −1
        if (--s.fight <= 0) this.endFight(); // viewers without gameplay
        // the queue stays held (DAT_00a10c10 = 0) unless op 0x33 released one command (1 or 2)
        if ((this.release !== 1 && this.release !== 2) || !this.queue.length) return;
        this.release = 0;
        // FUN_0040ca70 pops the next command; a stored path (mode 0x40 flag 2) and mode 0x60 hand on to the next one
        // at once (block 1: release 2, then store path 55 366–433, 0x60, fight 6 — fight 7 becomes fight 6)
        for (let k = 0; k < 8 && this.queue.length; k++) {
          const c = this.queue.shift()!;
          if (c.mode === 0x21) {
            this.startFight(c.params[0]!);
            return;
          }
          if (c.mode === 0x40 && (c.params[3]! & 2) && c.params[0] !== c.params[1]) {
            const [a, b, path] = c.params as [number, number, number];
            this.resume = { pathId: path, from: a < 0 ? this.timer + 1 : a, to: b };
            this.pendingCamera--;
            this.add('camera', `after the fight: path ${path} ${this.resume.from}–${b}`);
            continue;
          }
          if (c.mode === 0x60) {
            this.pendingCamera--;
            this.fightBase = [0, 2, 4].map((k2) => ({ time: c.params[k2] ?? 0, path: c.params[k2 + 1] ?? 0 }));
            this.add('camera', `camera mode 0x60: a fight rests on (path, time) by route: ${this.fightBase.map((b) => `${b.path}@${b.time}`).join(', ')}`);
            continue;
          }
          if (c.mode === 0x15) {
            // FUN_0040e020(0): DAT_00a39473 = 1 (the fight eye's glide), DAT_00a10c10 = 1 — the queue goes on: the
            // next command (block 23: fight 4) replaces the running fight at once
            this.fightEyeGlide = true;
            this.pendingCamera--;
            this.add('camera', 'camera mode 0x15 [0]: the fight eye glides; the queue goes on');
            continue;
          }
          this.queue.unshift(c); // anything else waits for the fight's end
          return;
        }
        return;
      }
      if (s && this.running) {
        // FUN_0040dcd0: time = counter; sample; remaining = end − counter; done when end ≤ counter; counter++
        this.timer = this.counter;
        s.t = this.counter;
        this.remaining = s.to - this.counter;
        const done = s.to <= this.counter;
        this.counter++;
        if (!done) return;
        this.running = false;
        if (this.ownsCount) this.pendingCamera--;
        if (!this.queue.length) return;
        continue;
      }
      const c = this.queue.shift();
      if (!c) return;
      if (c.mode === 0x40) {
        const [a, b, path, flag] = c.params as [number, number, number, number];
        if (a === b) {
          this.timer = a;
          this.shot = { pathId: path, from: a, to: b, t: a };
          this.fixedCamera = undefined;
          this.cameraHeld = false;
          this.pendingCamera--;
          this.add('camera', `camera jumps to path ${path} at ${a}`);
          continue;
        }
        if (flag & 2) {
          this.resume = { pathId: path, from: a < 0 ? this.timer + 1 : a, to: b };
          this.pendingCamera--;
          this.add('camera', `after the fight: path ${path} ${this.resume.from}–${b}`);
          continue;
        }
        const from = a < 0 ? this.timer : a;
        this.shot = { pathId: path, from, to: b, t: from };
        this.fixedCamera = undefined;
        this.cameraHeld = false;
        this.counter = from;
        this.running = true;
        this.ownsCount = true;
        this.add('camera', `camera path ${path}, time ${from}–${b}`);
        continue;
      }
      if (c.mode === 0x21) {
        this.startFight(c.params[0]!);
        return;
      }
      this.pendingCamera--;
      if (c.mode === 0x60) {
        this.fightBase = [0, 2, 4].map((k) => ({ time: c.params[k] ?? 0, path: c.params[k + 1] ?? 0 }));
        this.add('camera', `camera mode 0x60: a fight rests on (path, time) by route: ${this.fightBase.map((b) => `${b.path}@${b.time}`).join(', ')}`);
        continue;
      }
      if (c.mode === 0x20) {
        this.fixedCamera = c.params[1] ?? 0;
        this.shot = undefined;
        this.add('camera', `camera mode 0x20: the fixed camera @005984c0[${this.fixedCamera}]`);
        continue;
      }
      if (c.mode === 0x12) {
        // FUN_0040de70: the players' body routine = @005b9900[n] (0: seated in the car, 1: standing at a set place)
        this.bodyRoutine = { n: c.params[0] ?? 0, seq: this.bodyRoutine.seq + 1 };
        this.add('camera', `camera mode 0x12: the players' body routine ${c.params[0]} (${c.params[0] === 0 ? 'seated in the car' : 'standing'})`);
        continue;
      }
      if (c.mode === 0x10) {
        // FUN_0040df20: player 1's body shown (DAT_00a145c4 bit 0 = DAT_00a147cc bit 0 = n)
        this.bodyShown = { on: ((c.params[0] ?? 0) & 1) === 1, seq: this.bodyShown.seq + 1 };
        this.add('camera', `camera mode 0x10: player 1's body ${this.bodyShown.on ? 'shown' : 'hidden'}`);
        continue;
      }
      if (c.mode === 0x15) this.fightEyeGlide = true; // FUN_0040e020(0): DAT_00a39473 = 1; DAT_00a10c10 = 1 (go on)
      const what = { 0x11: 'screen effect', 0x14: 'view player', 0x15: 'fight eye glide', 0x60: 'look-at set-up' }[c.mode] ?? 'not decoded yet';
      this.add('camera', `camera mode 0x${c.mode.toString(16)} [${c.params.join(', ')}] (${what})`);
    }
  }

  /** Camera mode 0x21 [n] (FUN_0040de00): the fight holds the camera queue until op 0x31; 6 / 7 follow the path. */
  private startFight(n: number) {
    this.bodyHidden++; // FUN_0040e2a0(2, n): the fight's routines put the players' bodies at the eye, not drawn
    const base = this.shot ?? { pathId: -1, from: 0, to: 0, t: 0 };
    // the times are the stored path's (FUN_0040dba0) or the ones an object set since (setFightTimes)
    const r = this.resume ?? (this.fightTimes && { pathId: base.pathId, ...this.fightTimes });
    if ((n === 6 || n === 7) && r) {
      this.resume = undefined;
      this.fightTimes = undefined;
      this.shot = { pathId: r.pathId, from: r.from, to: r.to, t: r.from, fight: this.opts.holdFrames, fightKind: n };
    } else this.shot = { ...base, fight: this.opts.holdFrames, fightKind: n };
    this.cameraHeld = false;
    this.running = false;
    this.fightDone = false;
    this.release = 0;
    // DAT_00a39468 (shot time left, op 0x41 0): the path's remainder for moving fights, −1 for held ones
    this.remaining = this.shot.fightKind === 6 || this.shot.fightKind === 7 ? this.shot.to - this.shot.t : -1;
    // (7: FUN_0040d500 — the path's camera, not aimed, and no end by the enemies: it lasts until the next command)
    const how = n === 7 ? 'moving along the stored path, not aimed' : n === 6 ? 'moving along the stored path' : 'camera held';
    this.add('camera', `fight ${n} (${how}) — ` + (Number.isFinite(this.opts.holdFrames) ? `held ${(this.opts.holdFrames / 60).toFixed(0)} s (no gameplay here)` : (n === 7 ? 'until the next camera command' : 'until its enemies are dead')));
  }

  private countdown = 0;
  /** The interpreter's yield flag DAT_00a3b860 (kept across frames, as in the exe). */
  private yieldFlag = false;
  private counter = 0;
  private running = false;
  private ownsCount = false;
}
