/**
 * The Stage 1 boss (block 14): two objects.
 * - The daemon: type 0x22 kind 1 (`FUN_004b4330` → behaviours @005eb3bc): 0 intro `FUN_004b48d0`, 1 phase one
 *   `FUN_004b4b90`, 2 phase two `FUN_004b54f0`, 3 death `FUN_004b5f60`. Record: +2 motion, +6 / +8 the exit cue (camera
 *   path / time), +0xA hp (300), +0xC hp at which it speeds up (210), +0xE hp of phase two (90), +0x10 its body's
 *   record. Word flags 0x4000804: a completed word is a hit (40 hp, 35 with two players, `FUN_004b6c90`); the box's danger is set by the
 *   body (`FUN_004b3d90`: its distance, 70 → 0, 44 → 1).
 * - Its body: type 0x23 kind 0 (`FUN_00489e30` → @005b9dec): 0 intro `FUN_00489f50`, 1 fight `FUN_0048a200` (walk
 *   at the player — the walk motion's root motion, held back by (5 − rank)·0.005 + 0.1 a frame — swing within 50:
 *   4 damage; back off to 70; flinch whenever the daemon does), 2 collapse `FUN_0048ad20` (when the daemon's hp
 *   reaches the body's 90), 3 lying `FUN_0048ae70`. No word.
 * Phase one: the daemon flies paths 0x126 + n around the body (relative to it; n from @0058fa84 by the body's
 * distance and its aggression +0x1358), at 0.3 a frame (@0058faf4); while the body swings it swoops (paths 0x141+);
 * typed words make it flinch and its box is hidden meanwhile. Phase two (hp ≤ 90): it rises, flies runs along
 * camera-relative paths 0x162 / 0x163 (speed @005eb3dc[rank]) — only then can it be typed — and strikes (7) at the
 * path's time @00598a90; a "3, 2, 1" before each run. Death: it falls (motion 1091), the camera circles it, and after
 * 300 frames flag byte 3 is set (the event script's `wait_flag 3`).
 */
import { hitPlayersIn, playersIn } from '../core/two-players.ts';
import { identity, rotateYLocal, transformDir, transformPoint, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { Daemon } from './t22-daemon.ts';
import { BossFile } from './boss-file.ts';
import { LifeBar } from './life-bar.ts';
import { BossLandWave } from './effects.ts';
import { addPoints, statsOf } from '../core/stats.ts';
import { ArmourHeat } from './armour-heat.ts';
import { armourSparks } from './t23-drill-body.ts';
import { heading } from './t30-zombie.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const F = (bits: number) => new Float32Array(new Uint32Array([bits >>> 0]).buffer)[0]!;
const i16 = (b: Uint8Array | undefined, o: number) => (b && o + 2 <= b.length ? new DataView(b.buffer, b.byteOffset + o, 2).getInt16(0, true) : 0);

/** Daemon motions @0058f952: intro, idle flight, attack run, death, taunt, end of run, swoop end. */
const M = { intro: 1098, idle: 1097, run: 1093, death: 1091, taunt: 1095, settle: 1094, back: 1103 };
const FLINCH = [1089, 1090]; // @0058f96c
const SWOOP = [1100, 1101]; // PTR @0058f964
const SWOOP_AT = [15, 1]; // @0058fc2c

/** FUN_0040c4c0: (b·1 + a·n) / (1 + n) — ease `a` towards `b`. */
const ease = (a: number, b: number, n: number) => f32((b + n * a) / (1 + n));
/** Ry(yaw) applied to a local vector (FUN_004c2360 then FUN_004c1320). */
const rotY = (yaw: number, v: Vec3): Vec3 => transformDir(rotateYLocal(identity(), yaw), v) as Vec3;

export class BossDaemon extends Daemon implements WordOwner {
  dropWord?: boolean;
  wordFlags = 0x34000804;
  hp = 300;
  readonly maxHp: number;
  flags = 1;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  danger?: number;
  private readonly rec: SpawnRecord;
  private readonly speedUpHp: number;
  private readonly phase2Hp: number;
  /** +0x1324 speed set, +0x1358 aggression, +0x135c hits, +0x1360, +0x1364 the body's hits, +0x1370 taunt. */
  speedSet = 0;
  private aggr = 8;
  private hits = 0;
  private aggrCount = 0;
  bodyHits = 0;
  private taunt = 0;
  /** Path n (+0x1354), time on it (+0x1344), the step back / forward (+0x1348 for +0x1338 frames), swoop count. */
  private pathN = 0;
  private t = 0;
  private dt = 0;
  private stepsLeft = 0;
  private swoopT = 0;
  private i = 0;
  /** Phase one: the target relative to the body; phase two: in world space (+0x13c4). */
  private target: Vec3 = [0, 0, 0];
  /** The body's distance to the player (+0x1374, written by the body). */
  bodyDist = 100;
  private vel: Vec3 = [0, 0, 0];
  private accel: Vec3 = [0, 0, 0];
  private runFrac = 0;
  private bar = false;
  private firstRun = true;

  constructor(rec: SpawnRecord, w: World) {
    super(rec, w);
    this.rec = rec;
    this.maxHp = i16(rec.tail, 10) || 300;
    this.hp = this.maxHp;
    this.speedUpHp = i16(rec.tail, 12);
    this.phase2Hp = i16(rec.tail, 14);
    this.awake = true;
    this.wingState = 0;
    w.words?.endOrder(); // FUN_004b4330: DAT_00a3bac0 & ~0x104
    // FUN_004b4330 (kind 1): FUN_004253d0(@0058fc38) — G's file, waiting for flag 2 (objects/boss-file.ts); kind 2
    // (Stage 5's rematch) has none
    if (w.pe && rec.kind === 1) w.addObject?.(new BossFile(w.pe));
  }

  /** A completed word (word flags 4): a hit from the player. */
  wordDone(_w: World, player: number) {
    this.flags = (this.flags | (1 << (player + 1)) | 8) >>> 0;
  }

  // --- helpers -----------------------------------------------------------------------------------------------------
  private len(n: number) {
    return [130, 90, 120, 110, 110, 120, 120, 130, 120, 115, 80, 80, 115, 115, 95, 90, 130, 90, 110, 110, 120, 120, 130, 115, 80, 80, 95, 93, 93, 93, 99, 99, 99][n % 33]!;
  }
  private mid(n: number) {
    return [65, 90, 60, 110, 110, 60, 60, 65, 60, 115, 80, 80, 60, 60, 95, 90, 65, 90, 110, 110, 60, 60, 65, 115, 80, 80, 65, 93, 93, 93, 99, 99, 99][n % 33]!;
  }
  /** FUN_004b7190: the phase-one target, path 0x126 + n at t, relative to the body (y − 3, z at most 25). */
  private relTarget(w: World, n: number, t: number) {
    const s = w.path(0x126 + n, t);
    if (!s) return;
    this.target = [s.pos[0], f32(s.pos[1] - 3), s.pos[2] > 25 ? 25 : s.pos[2]];
  }
  /** FUN_004b7200: path `id` at t, 10 ahead of the camera, turned with it. */
  private camTarget(w: World, id: number, t: number) {
    const s = w.path(id, t);
    if (!s) return;
    const v = rotY((w.camYaw) & 0xffff, [s.pos[0], s.pos[1], s.pos[2] - 10]);
    const e = (w.player ?? w.eye); // FUN_004b7200: DAT_00a396a0
    this.target = [e[0] + v[0], e[1] + v[1], e[2] + v[2]];
  }
  /** FUN_004b72b0: a new phase-one path by the body's distance and the aggression. */
  private choosePath(w: World) {
    const r1 = w.rand();
    const p = w.pe;
    const pct = p ? p.i16(0x0058fad4 + this.aggr * 2) : 50;
    const r2 = w.rand();
    const row = (this.bodyDist <= 60 ? 1 : 0) + (pct <= r1 % 100 ? 2 : 0);
    const n = p ? p.i16(0x0058fa84 + ((r2 % 10) + row * 10) * 2) : 1;
    this.t = 0;
    this.pathN = n + (w.rand() & 1) * 33;
  }
  /** FUN_004b73b0: ease the path time back to its middle / on to the end over 20 frames. */
  private prepReturn() {
    const len = this.len(this.pathN), mid = this.mid(this.pathN);
    this.stepsLeft = 20;
    if (mid <= this.t) {
      if (this.t < (mid + len) * 0.5) this.dt = f32((this.t - mid) * -0.05);
      else this.dt = f32((len - this.t) * 0.05);
    } else if (this.t < mid * 0.5) this.dt = f32(this.t * -0.05);
    else this.dt = f32((mid - this.t) * 0.05);
  }
  /** FUN_004b67d0: aggression −1 per hit, +1 per 8, +3 when the body hits the player (then a taunt). */
  private aggression() {
    if (this.hits) {
      this.hits = 0;
      this.aggr--;
    }
    if (this.aggrCount > 7) {
      this.aggr++;
      this.aggrCount -= 8;
    }
    if (this.bodyHits) {
      this.aggr += 3;
      this.bodyHits = 0;
      this.taunt = 1;
    }
    this.aggr = Math.max(0, Math.min(15, this.aggr));
  }
  /** FUN_004b6c90: each typed word's hit — 40 hp, 35 with two players (DAT_00a39540 = 2). */
  private takeWords(w: World): boolean {
    if (!(this.flags & 8)) return false;
    for (const bit of [2, 4]) {
      if (!(this.flags & bit)) continue;
      this.hp -= playersIn(w) === 2 ? 0x23 : 0x28;
      this.hits++;
    }
    this.flags = (this.flags & ~0xe) >>> 0;
    return true;
  }
  /** FUN_004b6870 / FUN_004b6ae0: the flinch and its cry (0x2a18a9; the killing word 0x2818a9 instead; kind 2, Stage
   * 5's: 0x2f23a9 / 0x2d23a9). */
  private flinch(w: World, dying = false) {
    const cry = this.rec.kind === 2 ? (dying ? 0x2d23a9 : 0x2f23a9) : dying ? 0x2818a9 : 0x2a18a9;
    this.flags = (this.flags | 0x40000100) >>> 0;
    this.body.blendTo(FLINCH[w.rand() & 1]!, 0, 3);
    w.sound?.(cry);
  }
  private facePlayer(w: World) {
    this.place.angles[1] = heading(this.place.pos[0] - (w.player ?? w.eye)[0], this.place.pos[2] - (w.player ?? w.eye)[2]) & 0xffff;
  }
  private showBox(on: boolean) {
    this.wordFlags = on ? (this.wordFlags & ~0x400) >>> 0 : (this.wordFlags | 0x400) >>> 0;
  }
  private get flinching() {
    return (this.flags & 0x40000000) !== 0;
  }
  private motionEnded() {
    return this.body.frame >= this.lib().frames(this.body.motion) - 1;
  }
  private lib() {
    return this.libRef!;
  }
  private libRef?: World['motions'];

  private finish(w: World) {
    // FUN_004b6d70 + the counter; word anchor at joint 1 (view space for the box)
    this.drawBoth(w);
    this.body.counter++;
    const j = this.body.joints[1]?.matrix;
    if (j) {
      this.worldAnchor = [j[12]!, j[13]! + 2, j[14]!];
      this.anchor = transformPoint(w.view, this.worldAnchor) as Vec3;
    }
    w.bossBar = this.bar ? Math.max(0, this.hp) / this.maxHp : undefined;
  }

  override update(w: World) {
    this.libRef = w.motions;
    this.items = [];
    w.bossCount = undefined;
    if (this.behaviour === 0) {
      if (this.rec.kind === 2) this.introRematch(w);
      else this.intro(w);
    } else if (this.behaviour === 1) this.phaseOne(w);
    else if (this.behaviour === 2) this.phaseTwo(w);
    else this.death(w);
  }

  /**
   * Kind 2's behaviour 0 (FUN_004b6460, Stage 5 block 1): its body from the record; on object path 0x1a1 at the camera
   * time, turned 0x8000, until the time @00598888; then a timeline (talking at 0x78 / 400 / 599, quiet at 0x17c / 0x22f;
   * motion 1099 at 599); at 1099's end the intro motion and an ease (60 frames) to path 0x126's start beside its body
   * (turned with the body's yaw + 0x8000); at frame 0x348 its hp from the record, the life bar, an enemy and attacker
   * more, the idle motion → phase one.
   */
  private introRematch(w: World) {
    const b = this.body;
    if (this.state === 0) {
      const rec = this.rec.children?.[0];
      const body = rec && w.spawn?.(rec, this);
      if (body instanceof BossBody) {
        this.bodyObj = body;
        body.daemon = this;
      }
      this.state = 1;
    }
    if (this.state === 1) {
      const s = w.path(0x1a1, w.camTime);
      if (s) {
        this.place.pos = [...s.pos];
        this.place.angles = [s.angles[0], (s.angles[1] + 0x8000) | 0, s.angles[2]];
      }
      if (w.pe && w.camTime === w.pe.i32(0x00598888)) {
        this.state = 2;
        this.i = 0;
      }
    } else if (this.state === 2) {
      const i = ++this.i;
      if (i === 400 || i === 0x78 || i === 600) {
        this.talking = 1;
        this.talkCount = 0;
      } else if (i === 0x17c || i === 0x230) this.talking = 0;
      if (i === 600) b.blendTo(1099, 0, 3);
      if (b.motion === 1099 && b.frame === this.lib().frames(1099) - 1) {
        b.blendTo(M.intro, 0, 8);
        const body = this.bodyObj;
        const s = w.path(0x126, 0);
        if (s && body) {
          const v = rotY((body.place.angles[1] + 0x8000) & 0xffff, [s.pos[0], s.pos[1], s.pos[2]]);
          this.target = [body.place.pos[0] + v[0], body.place.pos[1] + v[1], body.place.pos[2] + v[2]];
        } else this.target = [...this.place.pos] as Vec3;
        this.state = 3;
        this.j = 0;
      }
    } else if (this.state === 3) {
      this.i++;
      const n = Math.max(1, 0x3c - this.j);
      const p = this.place.pos, tg = this.target;
      for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + (tg[k]! - p[k]!) / n); // FUN_0040c4c0(a, b, 1, n)
      if (this.j++ > 0x3c) {
        this.place.pos = [...tg];
        this.state = 4;
      }
    } else if (this.state === 4) {
      if (++this.i === 0x348) {
        this.hp = this.maxHp;
        this.speedSet = 0;
        this.bar = true;
        w.addObject?.(new LifeBar(320, 35)); // FUN_00423ca0(320, 35)
        w.enemies++;
        w.attackers++;
        b.blendTo(M.idle, 0, 3);
        this.behaviour = 1;
        this.showBox(true);
        this.i = 0;
        this.state = 0;
      }
    }
    if (this.state >= 2) this.facePlayer(w);
    this.finish(w);
  }
  private j = 0;

  /** Behaviour 0 (FUN_004b48d0): along object path 0x125 at camera time, then in place; the life bar. */
  private intro(w: World) {
    const b = this.body, t = w.camTime;
    if (this.state === 0) {
      const rec = this.rec.children?.[0];
      const body = rec && w.spawn?.(rec, this);
      if (body instanceof BossBody) {
        this.bodyObj = body;
        body.daemon = this;
      }
      this.state = 1;
      if (w.gameMode === 4) {
        // Boss mode: no flight in — at its place, G's file at once
        b.play(M.intro);
        w.flags[2] = 1;
        this.place.pos = [-1054, 30, F(0xc3ef8ccd)];
        this.place.angles = [0, 0xc6dd, 0];
        this.state = 2;
        this.i = 0;
      }
    }
    if (this.state === 1) {
      this.follow(w, 0x125);
      this.place.angles[1] = 0xc6dd;
      if (t === 310) b.blendTo(M.intro, 0, 8);
      if (t === 410) {
        this.talking = 1;
        this.talkCount = 0;
      }
      if (t === 591) this.talking = 0;
      if (t === 830) {
        w.flags[2] = 1; // DAT_00a396c2: G's file opens (FUN_00425420)
        this.place.pos = [-1054, 30, F(0xc3ef8ccd)];
        this.state = 2;
        this.i = 0;
      }
    } else if (this.state === 2) {
      if (++this.i >= 300) {
        this.hp = this.maxHp;
        this.speedSet = 0;
        this.bar = true;
        w.addObject?.(new LifeBar(320, 35)); // FUN_00423ca0(320, 35)
        if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = true; // DAT_00a3e7aa = 1: Boss mode's clock starts
        w.enemies++;
        w.attackers++;
        b.blendTo(M.idle, 0, 3);
        this.state = 3;
        this.i = 0;
      }
    } else if (this.state === 3) {
      if (w.gameMode !== 4 && ++this.i < 0xb4) {
        this.showBox(false);
        w.bossCard = this.i; // FUN_004251d0(i, 0xb85, 0): the light fade and the scroll (web game.ts)
        w.bossCardBase = 0xb85;
      } else {
        w.bossCard = undefined;
        this.behaviour = 1;
        this.showBox(true);
        this.i = 0;
        this.state = 0;
      }
    }
    this.finish(w);
  }

  /** The body object (the base class's `body` is the daemon's rig). */
  bodyObj?: BossBody;

  /** Behaviour 1 (FUN_004b4b90): fly around the body. */
  private phaseOne(w: World) {
    const b = this.body, bo = this.bodyObj;
    this.aggression();
    if (this.damageOne(w)) return;
    switch (this.state) {
      case 0:
        this.taunt = 0;
        this.aggr = 8;
        this.hits = this.aggrCount = this.bodyHits = 0;
        this.t = 0;
        w.words?.setup(0, (w.stage ?? 1) === 1 ? 500 : 700); // FUN_004b1510(0, DAT_00a10c08 == 0 ? 500 : 700)
        this.choosePath(w);
        this.relTarget(w, this.pathN, this.t);
        this.state = 1;
      // falls through
      case 1:
        if (this.flinching) break;
        this.relTarget(w, this.pathN, this.t);
        this.t = f32(this.t + 0.3); // @0058faf4[rank + speed set·16]
        if (bo?.state === 2) {
          if (this.t < this.len(this.pathN)) {
            this.prepReturn();
            this.state = 5;
            this.taunt = 0;
          } else {
            this.flags = (this.flags & ~0x40000100) >>> 0;
            this.attackPath(w);
            this.state = 7;
            this.taunt = 0;
          }
        } else if (this.len(this.pathN) <= this.t) this.choosePath(w);
        break;
      case 2:
        this.relTarget(w, this.pathN, this.t);
        if (this.motionEnded()) {
          this.flags = (this.flags & ~0x40000000) >>> 0;
          b.blendTo(M.idle, 0, 3);
          this.prepReturn();
          this.state = 3;
        }
        break;
      case 3:
        if (this.stepsLeft < 1) {
          this.choosePath(w);
          this.state = 4;
        } else this.stepAlong(w);
        break;
      case 4:
        this.relTarget(w, this.pathN, this.t);
        if (!(bo && bo.flags & 0x40000000)) {
          this.state = 1;
          this.flags = (this.flags & ~0x100) >>> 0;
        }
        break;
      case 5:
        if (this.flinching) break;
        if (this.stepsLeft !== 0) this.stepAlong(w);
        else {
          this.flags = (this.flags & ~0x40000100) >>> 0;
          this.attackPath(w);
          this.swoopT = 0;
          this.state = 7;
        }
        break;
      case 6:
      case 8:
      case 12:
        this.relTarget(w, this.pathN, this.t);
        if (b.ended && this.flinching) {
          this.flags = (this.flags & ~0x40000000) >>> 0;
          b.blendTo(M.idle, 0, 3);
          this.state = this.state === 6 ? 3 : this.state + 1; // (6 → 3 keeps the earlier return steps)
        }
        break;
      case 7:
        if (this.flinching) break;
        if (this.swoopT === SWOOP_AT[this.speedSet]) {
          b.blendTo(SWOOP[this.speedSet]!, 0, 3);
          w.sound?.(0x2000019a); // FUN_004b4b90 state 7: Zeal's swoop cry (a voice)
        }
        if (b.motion === SWOOP[this.speedSet] && this.motionEnded()) b.blendTo(M.idle, 0, 3);
        this.relTarget(w, this.pathN, this.t);
        this.t = f32(this.t + (this.speedSet === 0 ? 1 : 1.3));
        if (this.len(this.pathN) <= this.t) {
          this.choosePath(w);
          this.state = 10;
        }
        this.swoopT++;
        break;
      case 9:
      case 13:
        if (this.t < this.len(this.pathN)) {
          this.relTarget(w, this.pathN, this.t);
          this.t = f32(this.t + 2);
        } else {
          this.choosePath(w);
          this.state = 4;
        }
        break;
      case 10:
        this.relTarget(w, this.pathN, this.t);
        if (!(bo && bo.flags & 0x10000000)) {
          this.flags = (this.flags & ~0x100) >>> 0;
          if (this.taunt !== 0) {
            b.blendTo(M.taunt, 0, 3);
            // FUN_004b1990: the word set-up again (a fresh list for a random-file budget), and 0x3018a9
            const last = w.words?.lastSetup;
            if (last) w.words!.setup(last[0], last[1]);
            w.sound?.(this.rec.kind === 2 ? 0x3323a9 : 0x3018a9);
            this.taunt = 0;
            this.t = 0;
            this.pathN = (w.rand() % 3) + 0x1e; // FUN_004b7380
            this.state = 1;
          }
        }
        break;
      case 11:
        if (this.flinching) break;
        if (b.motion === M.taunt && this.motionEnded()) b.blendTo(M.idle, 0, 3);
        this.relTarget(w, this.pathN, this.t);
        this.t = f32(this.t + 1);
        if (this.len(this.pathN) <= this.t) {
          b.blendTo(M.idle, 0, 3);
          this.choosePath(w);
          this.state = 1;
        }
        break;
    }
    // the box: shown in 1 / 5 / 7 while the body walks or swings; 10 drops the word (FUN_004b3cb0: a half-typed
    // word starts over with a new one)
    const bs = bo?.state ?? 0;
    this.showBox((this.state === 1 || this.state === 5 || this.state === 7) && (bs === 1 || bs === 2));
    if (this.state === 10) this.dropWord = true;
    this.facePlayer(w);
    if (bo) {
      const v = rotY((bo.place.angles[1] + 0x8000) & 0xffff, this.target);
      this.place.pos = [bo.place.pos[0] + v[0], bo.place.pos[1] + v[1], bo.place.pos[2] + v[2]];
    }
    this.finish(w);
  }

  private attackPath(w: World) {
    this.t = 0;
    this.pathN = (w.rand() % 3) + 0x1b; // FUN_004b7350
  }
  private stepAlong(w: World) {
    this.relTarget(w, this.pathN, this.t);
    this.stepsLeft--;
    this.t = f32(this.t + this.dt);
  }

  /** FUN_004b6870: typed words in phase one; at the phase-two hp → behaviour 2. Returns whether it switched. */
  private damageOne(w: World): boolean {
    if (this.takeWords(w)) {
      if (this.phase2Hp < this.hp) {
        if (this.speedSet === 0 && this.hp <= this.speedUpHp) this.speedSet = 1;
        this.flinch(w);
        this.state++;
        return false;
      }
    } else if (this.phase2Hp < this.hp) return false;
    this.flinch(w);
    this.behaviour = 2;
    this.state = 0;
    this.facePlayer(w);
    this.hp = this.phase2Hp;
    this.finish(w);
    return true;
  }

  /** Behaviour 2 (FUN_004b54f0): alone, runs at the camera. */
  private phaseTwo(w: World) {
    const b = this.body, p = this.place.pos;
    this.aggr = Math.max(0, Math.min(15, this.aggr));
    if (this.damageTwo(w)) return;
    const newRun = () => {
      const pe = w.pe;
      const row = pe ? pe.i16(0x0058fb74 + this.aggr * 2) : 0;
      this.pathN = pe ? pe.i16(0x0058fb94 + ((w.rand() % 10) + row * 10) * 2) : 0;
      this.camTarget(w, this.pathN + 0x162, this.i);
    };
    // FUN_0040c4c0 eased by `frames` − i; done once i passed `frames` (the exe's last frame divides by 0 and is
    // overwritten by the target)
    const easeTo = (frames: number) => {
      if (frames - this.i > -1) for (let k = 0; k < 3; k++) p[k] = ease(p[k]!, this.target[k]!, frames - this.i);
      return this.i++ > frames;
    };
    switch (this.state) {
      case 0:
        this.i = 0;
        this.accel = [0, f32(0.15), 0];
        this.vel = [0, 0, 0];
        w.words?.setup(0, (w.stage ?? 1) === 1 ? 400 : 500); // FUN_004b54f0: 400 / 500 by stage
        this.state = 1;
        this.wordFlags = (this.wordFlags & ~0x4000000) >>> 0;
        break;
      case 1:
        this.vel[1] = f32(this.vel[1] + this.accel[1]);
        p[1] = f32(p[1] + this.vel[1]);
        if (60 <= p[1]) {
          this.vel = [0, 0, 0];
          this.i = 0;
          newRun();
          this.state = 2;
        }
        break;
      case 2:
        if (!easeTo(0x3c)) break;
        this.place.pos = [...this.target];
        b.blendTo(M.settle, 0, 3);
        this.flags = (this.flags & ~0x40000000) >>> 0;
        this.i = 0;
        if (this.firstRun) {
          // Stage 1, the first time (DAT_00846d38): a 180-frame card first (FUN_00425150, then state 3)
          this.firstRun = false;
          this.state = 3;
          break;
        }
        this.state = 8;
        break;
      case 3:
        // FUN_004251d0(i, 0xb89, 0): the light fade and the scroll "Zeal will attack you when the counter reaches zero!"
        if (w.gameMode !== 4 && ++this.i < 0xb4) {
          w.bossCard = this.i;
          w.bossCardBase = 0xb89;
          break;
        }
        w.bossCard = undefined;
        this.accel = [0, f32(0.15), 0];
        this.vel = [0, 0, 0];
        this.i = 0;
        newRun();
        this.state = 8;
        break;
      case 4: {
        // the run: path time at @005eb3dc[rank] a frame; the strike at @00598a90[n]. Its first 30 steps: sprite 0xb8d
        if (this.i < 0x1e) w.bossCount = { id: 0xb8d, alpha: f32(1 - (this.i % 0x1e) * f32(1 / 30)) };
        const rank = w.words?.effectiveRank ?? 0;
        this.runFrac += w.pe ? w.pe.f32(0x005eb3dc + rank * 4) : 0.4;
        if (1 < this.runFrac) {
          this.runFrac -= 1;
          this.i++;
        }
        this.camTarget(w, this.pathN + 0x162, this.i + this.runFrac);
        this.place.pos = [...this.target];
        if (this.i === (w.pe ? w.pe.i32(0x00598a90 + this.pathN * 4) : 130)) {
          hitPlayersIn(w, 1, 7); // FUN_004b54f0: by DAT_00a39540, both with two
          this.i = 0;
          this.aggr += 4;
          newRun();
          this.state = 6;
        }
        break;
      }
      case 5:
        this.i = 0;
      // falls through
      case 7:
        this.camTarget(w, 0x166, 0);
        this.state = 10;
        break;
      case 6:
        if (!easeTo(0x3c)) break;
        this.place.pos = [...this.target];
        b.blendTo(M.back, 0, 3);
        this.i = 0;
        this.state = 8;
        break;
      case 8:
        // "3, 2, 1" (sprite 0xb90 − i / 60, fading over each second), then the run; on its second frame
        // FUN_004b1990: the word set-up again (every box loses its word; a fresh list)
        w.bossCount = { id: 0xb90 - Math.trunc(this.i / 0x3c), alpha: f32(1 - (this.i % 0x3c) * f32(1 / 60)) };
        if (this.i === 1) {
          const last = w.words?.lastSetup;
          if (last) w.words!.setup(last[0], last[1]);
          w.sound?.(this.rec.kind === 2 ? 0x3323a9 : 0x3018a9);
        }
        if (this.i++ > 0xb3) {
          w.targets[0] = w.targets[1] = -1;
          b.blendTo(M.run, 0, 3);
          w.sound?.(0x4317a9); // the run
          this.flags = (this.flags & ~0x100) >>> 0;
          this.i = 0;
          this.state = 4;
        }
        break;
      case 9:
        b.blendTo(M.settle, 0, 3);
        this.flags = (this.flags & ~0x40000100) >>> 0;
        this.i = 0;
        this.camTarget(w, 0x166, 0);
        this.state = 11;
        break;
      case 10:
        if (!easeTo(0x3c)) break;
        this.place.pos = [...this.target];
        b.blendTo(M.settle, 0, 3);
        this.state = 11;
        this.flags = (this.flags & ~0x40000100) >>> 0;
        this.i = 0;
        break;
      case 11:
        this.camTarget(w, 0x166, this.i);
        this.place.pos = [...this.target];
        if (this.i++ < 0x3d) break;
        b.blendTo(M.run, 0, 3);
        this.flags = (this.flags | 0x40000000) >>> 0;
        this.i = 0;
        newRun();
        this.state = 13;
        break;
      case 12:
        b.blendTo(M.run, 0, 3);
        this.i = 0;
        newRun();
        this.state = 13;
        break;
      case 13:
        if (!easeTo(10)) break;
        this.place.pos = [...this.target];
        this.i = 0;
        this.flags = (this.flags & ~0x40000100) >>> 0;
        b.blendTo(M.settle, 0, 3);
        this.state = 8;
        break;
    }
    this.flags = this.state === 4 ? (this.flags & ~0x100) >>> 0 : (this.flags | 0x100) >>> 0;
    this.facePlayer(w);
    this.finish(w);
    if (!(this.flags & 0x100) && this.worldAnchor) {
      // FUN_00436f00(2.0)
      w.active++;
      w.aims?.push({ pos: [...p], aim: [...this.worldAnchor], slot: -1 });
    }
  }

  /** FUN_004b6ae0: typed words in phase two; hp gone → behaviour 3. Returns whether it switched. */
  private damageTwo(w: World): boolean {
    if (!(this.flags & 8) || this.flinching) return false;
    this.takeWords(w);
    this.flinch(w, this.hp < 1);
    if (this.hp < 1) {
      for (const q of [0, 1]) if (w.players?.[q] || q === 0) addPoints(statsOf(w, q), 500); // both players' blocks // FUN_004b6ae0: +500 (both players' blocks)
      if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = false; // DAT_00a3e7aa = 0: Boss mode's clock stops
      this.behaviour = 3;
      this.state = 0;
      this.finish(w);
      return true;
    }
    this.state++;
    this.aggr -= 2;
    return false;
  }

  /**
   * FUN_004b6d70 cases 1 / 2 (the boss): the wing state from the speed @0058faf4[rank + speed set · 16] (0.3 throughout:
   * state 0) and the wings' motion run only while hp (+0x11c) ≥ 1 — from the killing word on they stay still.
   */
  protected override wingsRun(): boolean {
    return this.hp >= 1;
  }

  /** Behaviour 3 (FUN_004b5f60): falls; the camera circles it; then flag 3. */
  private death(w: World) {
    const b = this.body, p = this.place.pos;
    if (w.camPath === this.endPath && this.endTime <= w.camTime) {
      w.cameraOverride = undefined;
      this.dead = true;
      return;
    }
    this.drawBoth(w);
    switch (this.state) {
      case 0:
        this.bar = false;
        w.bossBar = 0;
        w.attackers--;
        w.enemies--;
        this.showBox(false);
        this.state = 1;
        this.i = 0;
      // falls through
      case 1:
        b.counter++;
        if (w.fightCamDone) {
          b.play(M.death);
          w.prefetchModels?.(Array.from({ length: 0xf }, (_, k) => 0x94 + k));
          this.state = 2;
          if (this.rec.kind === 2) {
            // kind 2 (Stage 5): y 40, z kept within −1238 … −1180
            const z = this.place.pos[2]!;
            this.place.pos = [this.place.pos[0]!, 40, z < -1238 ? -1238 : z > -1180 ? -1180 : z];
          } else this.place.pos = [F(0xc4854666), 40, F(0xc3f5199a)];
        }
        break;
      case 2:
        this.i = 0;
        this.state = 3;
      // falls through
      case 3:
        if (b.counter > 0x1b) {
          w.say?.(0x1d);
          this.talking = 2;
          this.vel = [0, 0, 0];
          this.accel = [0, 0, 0];
          this.state = 4;
        }
        b.counter++;
        break;
      case 4: {
        const floor = w.defaultFloor ?? 0;
        if (b.counter < 0x84) b.counter++;
        if (floor + 7.4 < p[1]) {
          this.accel[1] = f32(this.accel[1] - 0.0001361111111111111);
          this.vel[1] = f32(this.vel[1] + this.accel[1]);
          p[1] = f32(p[1] + this.vel[1]);
        } else {
          const fall = [4.55, 4, 3.1, 2.8, 2.4, 1.8, 1.1, 1.1, 1.1];
          if (b.counter < 0x8d) p[1] = floor + (fall[b.counter - 0x84] ?? 1.1);
          b.counter++;
          if (b.counter === 0x92) {
            // FUN_004b5f60: it hits the ground
            w.addObject?.(new DeathImpact([p[0], p[1], p[2]]));
            w.sound?.(0x2a16a9);
          }
          if (b.counter === this.lib().frames(b.motion)) {
            this.state = 5;
            this.talking = 0;
          }
        }
        if (p[1] <= floor + 1.1) p[1] = floor + 1.1;
        break;
      }
      case 5:
        if (this.i > 299) {
          w.cameraOverride = undefined;
          // the event script's wait_flag: 3 in Stage 1 (DAT_00a396c3), 0 for Stage 5's (kind 2, DAT_00a396c0)
          w.flags[this.rec.kind === 2 ? 0 : 3] = 1;
          this.state = 6;
        }
        break;
    }
    if (this.state > 1 && this.state < 6) {
      this.i++;
      const v = rotY((this.place.angles[1] + this.i * 8) & 0xffff, [10, 0, -20]);
      const y = this.rec.kind === 2 ? Math.fround(-32.6) : 30; // (Stage 5’s is lower)
      w.cameraOverride = { eye: [p[0] + v[0], y, p[2] + v[2]], target: [p[0], p[1], p[2]] };
    }
  }
}

/** The port's own: the joints of the body that throw sparks, one word after the other (chest, shoulders, head, thighs …). */
const SPARK_JOINTS = [1, 3, 6, 9, 4, 11];
/** His axe (joint 5): it wears with the armour, but there is no heat inside it. */
const AXE = 0x2ce;

/** The boss's body: type 0x23 kind 0. */
export class BossBody implements GameObject {
  readonly rig: CharacterRig;
  readonly place: Placement = { pos: [0, 0, 0], angles: [0, 0, 0] };
  daemon?: BossDaemon;
  behaviour = 0;
  state = 0;
  flags = 1;
  hp: number;
  dead?: boolean;
  private speedSet = 0;
  private variant = 0;
  private saved = 0;
  private items: DrawItem[] = [];
  private readonly exitPath: number;
  private readonly exitTime: number;
  /** The port's own: how worn the armour looks, the daemon's hp seen last, the blows so far. */
  wear = 0;
  /** The port's own: how hot it glows in the cracks, and where in its slow beat (0 … 1). */
  glow = 0;
  private beat = 0;
  private readonly heat = new ArmourHeat();
  private seenHp = 0;
  private blows = 0;

  /** Record kind: 0 Stage 1's body, 1 Stage 5's (its intro FUN_0048af20). */
  private readonly kind: number;
  private i = 0;

  constructor(rec: SpawnRecord, w: World) {
    this.rig = new CharacterRig(w.skeletons[0x44]!, 0x44, 0x3b8, w.motions, w.skins[0x44]);
    this.rig.order = 1;
    this.kind = rec.kind;
    this.hp = rec.hp;
    this.exitPath = i16(rec.tail, 6);
    this.exitTime = i16(rec.tail, 8);
    w.enemies++;
    w.attackers++;
  }

  private ended(w: World) {
    return this.rig.frame >= w.motions.frames(this.rig.motion) - 1;
  }
  private t(ss: number[]) {
    return ss[this.speedSet]!;
  }

  update(w: World) {
    const r = this.rig;
    if (this.behaviour === 0) this.intro(w);
    else if (this.behaviour === 1) this.fight(w);
    else if (this.behaviour === 2) {
      // FUN_0048ad20: collapse — at frame 0x68 it hits the ground (a light shake, 0x2216a9)
      if (r.frame === 0x68) {
        w.shakeIfIdle = 0x18;
        w.sound?.(0x2216a9);
      }
      if (r.frame !== w.motions.frames(r.motion)) r.counter++;
      else {
        w.enemies--;
        this.state = 0;
        this.behaviour = 3;
        this.flags = (this.flags | 0x8000) >>> 0;
      }
    } else if (w.camPath === this.exitPath && this.exitTime <= w.camTime) {
      this.dead = true;
      return;
    }
    r.pose(this.place);
    this.age(w);
    this.items = [...r.draw().map((d) => (this.wear > 0 ? { ...d, wear: this.wear, glow: d.model === AXE ? 0 : this.glow } : d)), ...r.shadow(this.place.pos, this.flags, w), ...this.heat.items];
  }

  /**
   * The port's own (the original's armour stays as it is): it wears with the hp the daemon has left until this body
   * falls, and a word that hits throws the drill body's sparks off it. Only what is seen: nothing of the fight reads it.
   */
  private age(w: World) {
    const dm = this.daemon;
    if (!dm) return;
    const left = Math.max(0, dm.hp - this.hp) / Math.max(1, dm.maxHp - this.hp);
    if (dm.hp < this.seenHp && this.behaviour > 0 && this.behaviour < 3) armourSparks(w, this.rig, SPARK_JOINTS[this.blows++ % SPARK_JOINTS.length]!);
    this.seenHp = dm.hp;
    const to = Math.min(1, 1 - left);
    this.wear = Math.abs(to - this.wear) < 0.002 ? to : this.wear + (to - this.wear) * 0.15;
    // the heat inside shows as he breaks open, beating faster the weaker he is; it flares up as he falls, and is out by the time he lies
    this.beat = (this.beat + 0.006 + 0.012 * this.wear) % 1;
    const k = Math.max(0, Math.min(1, (this.wear - 0.25) / 0.7)), hot = k * k * (3 - 2 * k) * (0.78 + 0.22 * Math.sin(this.beat * 2 * Math.PI));
    if (this.behaviour < 2) this.glow = hot;
    else if (this.behaviour === 3) this.glow = 0;
    else {
      const f = this.rig.motion === 0x3b5 ? Math.min(1, this.rig.frame / 0x68) : 0; // (0x68: it hits the ground)
      this.glow += ((f < 0.15 ? 1.6 : 1.6 * (1 - f) ** 2) - this.glow) * 0.25;
      if (f === 1 && this.glow < 0.01) this.glow = 0;
    }
    this.heat.update(w, this.rig, this.wear, this.glow, this.behaviour === 3);
  }

  /**
   * Kind 1's behaviour 0 (FUN_0048af20, Stage 5 block 1): placed at (584, −70.9, −1170) yaw 0x8000 once camera path 0xe0
   * is past 0xb4; from the camera time @00598888, 700 frames on motion 0x3b9 (sound 0x417a9), then 0x3b8; with the
   * daemon in phase one, the fight (its target 50 to −x).
   */
  private introRematch(w: World) {
    const r = this.rig;
    switch (this.state) {
      case 0:
        if (w.camPath === 0xe0 && w.camTime < 0xb4) return;
        this.place.pos = [584, F(0xc28dcccd), -1170];
        this.place.angles = [0, 0x8000, 0];
        this.state = 1;
      // falls through
      case 1:
        if (w.pe && w.camTime === w.pe.i32(0x00598888)) {
          this.state = 2;
          this.i = 0;
        }
        break;
      case 2:
        if (++this.i === 700) {
          r.blendTo(0x3b9, 0, 2);
          w.sound?.(0x417a9);
        }
        if (r.motion === 0x3b9 && r.frame === w.motions.frames(0x3b9) - 1) {
          r.blendTo(0x3b8, 0, 10);
          this.state = 3;
        }
        break;
      case 3:
        if (this.daemon?.behaviour === 1) {
          this.behaviour = 1;
          this.state = 0;
        }
        break;
    }
    r.counter++;
  }

  /** Behaviour 0 (FUN_00489f50). */
  private intro(w: World) {
    if (this.kind === 1) return this.introRematch(w);
    const r = this.rig, t = w.camTime, floor = w.defaultFloor ?? 0;
    if (this.state === 0 && w.gameMode === 4) {
      // Boss mode: already down, at its place
      r.play(0x3b8);
      this.place.pos = [F(0xc482599a), floor, F(0xc3edd99a)];
      this.place.angles = [0, 0xc6dd, 0];
      this.state = 4;
      r.counter++;
      return;
    }
    switch (this.state) {
      case 0:
        if (w.camPath === 0x3f && t < 0x203) return;
        this.place.pos = [-1061, floor, -476];
        this.place.angles = [0, 0xc6dd, 0];
        this.state = 1;
      // falls through
      case 1:
        if (w.camPath === 0x3f && 600 < t) {
          r.blendTo(0x3b1, 0, 2);
          this.state = 2;
        }
        break;
      case 2:
        // frame 0x46: it lands — the wave (FUN_0048b900, objects/effects.ts) and the screen shake 0x30 (DAT_00a3b84c)
        if (r.frame === 0x32) w.sound?.(0x18a9); // FUN_00489f50 (kind 0): the roar
        if (r.frame === 0x46) {
          w.addObject?.(new BossLandWave(this.place.pos));
          w.shakeStart = 0x30;
          w.sound?.(0x2316a9); // the landing
          w.sound?.(0x2b16a9);
        }
        if (r.frame === w.motions.frames(r.motion) - 0x19) {
          r.blendTo(0x3b9, 0, 5);
          w.sound?.(0x417a9);
          this.state = 3;
        }
        break;
      case 3:
        if (w.camPath === 0x3f && t === 830) {
          r.play(0x3b8);
          this.place.pos = [F(0xc482599a), floor, F(0xc3edd99a)];
          this.state = 4;
        }
        break;
      case 4:
        if (this.daemon?.behaviour === 1) {
          this.behaviour = 1;
          this.state = 0;
        }
        break;
    }
    r.counter++;
  }

  /** Behaviour 1 (FUN_0048a200). */
  private fight(w: World) {
    const r = this.rig, p = this.place.pos, e = (w.player ?? w.eye), dm = this.daemon;
    const d = f32(Math.hypot(p[2] - e[2], p[0] - e[0]));
    if (dm) dm.bodyDist = d;
    if (dm && dm.hp <= this.hp) {
      w.attackers--;
      r.blendTo(0x3b5, 0, 3);
      this.behaviour = 2;
      this.state = 0;
      r.counter++;
      return;
    }
    if (dm && dm.flags & 0x40000000 && !(this.flags & 0x40000000)) {
      this.flags = (this.flags | 0x40000000) >>> 0;
      r.blendTo(this.t([947, 948]), 0, 3);
      this.saved = this.state;
      this.state = 6;
    }
    const pe = w.pe;
    const row = (k: number) => {
      const a = 0x00518ac0 + k * 12;
      return pe ? { motion: pe.i16(a), hit: pe.i16(a + 2), range: pe.f32(a + 4), damage: (pe.u8(a + 10) << 24) >> 24 } : { motion: 942, hit: 164, range: 50, damage: 4 };
    };
    const ahead = () => rotY((this.place.angles[1] + 0x8000) & 0xffff, [0, 0, -1]);
    switch (this.state) {
      case 0:
        this.variant = w.rand() & 1;
        r.blendTo(this.t([958, 959]), 0, 5);
        this.state = 1;
      // falls through
      case 1: {
        // FUN_0048a200: the walk's footsteps (a light shake each) — 0x3be at 0x37 / 0x81 / 0xcf / 0x11a, 0x3bf at 0x2d /
        // 0x67 / 0xa7 / 0xe1
        const steps = r.motion === 958 ? [0x37, 0x81, 0xcf, 0x11a] : r.motion === 959 ? [0x2d, 0x67, 0xa7, 0xe1] : [];
        if (steps.includes(r.frame)) {
          w.shakeIfIdle = 0x18;
          w.sound?.(this.kind === 1 ? 0x2523a9 : 0x218a9);
        }
        this.place.angles[1] = heading(p[0] - e[0], p[2] - e[2]) & 0xffff;
        const rank = w.words?.effectiveRank ?? 0;
        const k = (5 - rank) * 0.005 + 0.1, v = ahead();
        p[0] = f32(k * v[0] + p[0]);
        p[2] = f32(k * v[2] + p[2]);
        const a = row(this.speedSet + this.variant * 2);
        if (a.range < d || this.flags & 0x40000000) break;
        r.blendTo(a.motion, 0, 5);
        w.shakeIfIdle = 0x18;
        w.sound?.(this.kind === 1 ? 0x2523a9 : 0x218a9); // the swing's step
        this.state = 2;
        this.flags = (this.flags | 0x10000000) >>> 0;
        break;
      }
      case 2: {
        const a = row(this.speedSet + this.variant * 2);
        // the row's voice frame (+8): the swing's roar
        if (pe && r.frame === pe.i16(0x00518ac0 + (this.speedSet + this.variant * 2) * 12 + 8) && !(this.flags & 0x40000000)) w.sound?.(this.kind === 1 ? 0x2423a9 : 0x18a9);
        if (r.frame === a.hit && !(this.flags & 0x40000000)) {
          if (dm) dm.bodyHits++;
          hitPlayersIn(w, 1, a.damage); // FUN_0048a200: by DAT_00a39540, both with two
        }
        if (r.ended) {
          this.flags = (this.flags & ~0x10000000) >>> 0;
          r.blendTo(this.t([955, 956]), this.t([28, 23]), 5);
          this.state = 3;
        }
        break;
      }
      case 3: {
        const v = ahead();
        p[0] = f32(v[0] * 0.1 + p[0]);
        p[2] = f32(v[2] * 0.1 + p[2]);
        // backing off: 0x3bb at 0x4b / 0xa6, 0x3bc at 0x3c / 0x84 — a step and a light shake
        const back = r.motion === 955 ? [0x4b, 0xa6] : r.motion === 956 ? [0x3c, 0x84] : [];
        if (back.includes(r.frame)) {
          w.shakeIfIdle = 0x18;
          w.sound?.(this.kind === 1 ? 0x2723a9 : 0x418a9);
        }
        if (70 <= d) {
          r.blendTo(this.t([953, 954]), 0, 5);
          w.sound?.(0x417a9);
          this.state = 4;
        }
        break;
      }
      case 4:
        if ((r.motion === 953 && r.frame === 0x72) || (r.motion === 954 && r.frame === 0x5b)) this.state = 5;
        break;
      case 5:
        this.variant = w.rand() & 1;
        if (dm && dm.speedSet === 1) this.speedSet = 0; // FUN_0048b6d0
        r.blendTo(this.t([958, 959]), this.t([175, 141]), 0xf);
        this.flags = (this.flags & ~0x40000000) >>> 0;
        this.state = 1;
        break;
      case 6: {
        const fl = this.t([947, 948]), back = this.t([950, 951]);
        // the flinch: two steps back (a light shake each), then on getting up three sounds
        const hop = r.motion === 947 ? [0x39, 0x5a] : r.motion === 948 ? [0x2f, 0x48] : [];
        if (r.motion === fl && hop.includes(r.frame)) {
          w.shakeIfIdle = 0x18;
          w.sound?.(this.kind === 1 ? 0x2723a9 : 0x418a9);
        }
        const up = r.motion === 950 ? [0xf, 0x1e, 0x28] : r.motion === 951 ? [0xd, 0x18, 0x1e] : [];
        if (r.motion === back && up.includes(r.frame)) w.sound?.(0x3c16a9);
        if (r.motion === fl && this.ended(w)) r.blendTo(back, 0, 5);
        if (r.motion !== back || !this.ended(w)) break;
        if (this.saved >= 1 && this.saved <= 3) {
          this.flags = (this.flags & ~0x10000000) >>> 0;
          r.blendTo(this.t([955, 956]), this.t([60, 49]), 0x14);
          this.state = 3;
        } else if (this.saved === 4) {
          r.blendTo(this.t([958, 959]), 0, 5);
          this.state = 1;
        } else if (this.saved === 5) {
          r.blendTo(this.t([953, 954]), 0, 5);
          this.state = 5;
        }
        break;
      }
    }
    this.flags = this.state < 1 || this.state > 4 ? (this.flags | 0x100) >>> 0 : (this.flags & ~0x100) >>> 0;
    if (dm) dm.danger = this.state === 2 ? 0 : d < 44 ? 0 : d > 70 ? 1 : (d - 44) / (70 - 44); // FUN_004b3da0(70, 44, d)
    // the arena: Stage 1's, or Stage 5's (@00518b3c…00518b50)
    if (this.kind === 0) {
      if (p[0] < -1040) p[0] = -1040;
      if (-462 < p[2]) p[2] = -462;
      if (p[2] < -500) p[2] = -500;
    } else {
      if (p[0] < 550) p[0] = 550;
      if (610 < p[0]) p[0] = 610;
      if (p[2] < -1200) p[2] = -1200;
    }
    r.counter++;
    // FUN_00436f00(6.0)
    const h = r.rootPosition();
    w.active++;
    w.aims?.push({ pos: [...p], aim: [h[0], h[1] + 6, h[2]], slot: -1 });
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_004b7480: the burst where the daemon hits the ground — models 0x94 … 0xa2 at the spot, one a frame. */
class DeathImpact implements GameObject {
  dead?: boolean;
  private n = -1;
  private readonly world: Mat4;

  constructor(at: [number, number, number]) {
    this.world = translateLocal(identity(), ...at);
  }

  update() {
    if (++this.n >= 0xf) this.dead = true;
  }

  draw(): DrawItem[] {
    return this.dead ? [] : [{ model: 0x94 + Math.max(0, this.n), world: this.world }];
  }
}
