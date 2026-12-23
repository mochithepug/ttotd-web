/**
 * Type 0x40 (`FUN_00429700` by record kind; re/notes/overview.md "Type 0x40") — Stage 1 blocks 3 and 8 (kind 1) and
 * 3 and 7 (kind 2).
 *
 * Kind 1: a pack of eel-like creatures (skeleton 29, mol.bin, the chain rig core/chain-rig.ts) in the water. The
 * set-up makes 4 (5 in blocks 1, 0xe, 0x12; +2 with two players; at most the free box slots), each with a word box
 * (game modes 5 / 6 / 9: word flags 0x30000018, hp 1). Shared (exe globals): the count DAT_005fa5e8, whose turn it is
 * to attack DAT_005fa5ec, when the last attack began DAT_005fa634, the members DAT_005fa638[10], and DAT_005fa660
 * (set when the first one surfaces — the panel tips).
 *   Stages: Stage 1 block 3 → path variant 0, 8 → 1; Stage 2, training (7) and the drills (8): blocks 1 / 3 / 0xe → 3,
 *   0x12 → 4, 0x19 → 2 (scale 0.55, the rug of objects/eel-rug.ts). Variant 2 is a scene: the creatures come out on
 *   flag 0x5e and count from then; the first three crawl along under the rug unseen (drawn once they have leapt or are 8 past the
 *   record's x) and attack at its end; the fourth starts up at y 41.4 and drops off the edge at x −504.
 *   Set-up `FUN_00429940`: variant (+0x1a of the state) by block — 3 → 0, 8 → 1 (kind +0x1354 the same); placed on
 *   its path (@004dee98 + (n + variant·10)·16: 8 (x, z) byte points from the record position) at segment 0, facing
 *   along it; hidden (flag 0x8000) for n·20 frames; wander cell and target (`wander`); motion 0x241 at a random
 *   counter (rand % 0x33); scale 0.75, radius 3.
 *   Task `FUN_00429ef0` (camera path 0x57: nothing at all):
 *     hit (flag 8 — the word done) in any state but 0 → death (below);
 *     0 wait the n·20 frames → 1 (DAT_005fa660 = 1, flag 0x8000 off);
 *     1 swim the path: a uniform quadratic B-spline (`FUN_00435a30`: ((1−t)²/2, (1−t)t + ½, t²/2)) over points
 *       seg..seg+2, t += @004df1b8[variant] (0.05) up to 0.99, 6 segments; yaw eased a quarter of the way to the
 *       travel heading; its turn and past segment 3 → attack (`FUN_0042afc0`); after segment 5 → 5;
 *     2 turn to the player (±0x222 a frame for |angle| / 0x222 frames), creeping 0.1 a frame along the heading;
 *       then flag 0x10000000, motion 0x240 (blend 4), radius 1.8 → 3;
 *     3 the leap: t from 0 with dt 0.027 − 0.0005 a frame: while t < 0.55 x/z = start + (eye − start)·1.6t,
 *       y = start + 0.9·((eye − start)·sin(t·0x8000) + 2·sin(camera pitch)), pitch (1 − t)·0x2000; once dt ≤ 0.01
 *       it hits (`FUN_004846d0(p, 1, 10)`), flag 0x8000000 (n < 3), the turn passes on → 4;
 *     4 fall back: vy −0.04 a frame, pitch += spin (−0x240, ×1.01 a frame, at least 0x2000), until back at the
 *       water: a new wander cell, turned round, motion 0x241, speed 2 → 5;
 *     5 wander: ease the yaw 1/32 to the target, move speed·0.1; every 31 frames a check against the others
 *       (`DAT_005fa638`) 20 steps ahead: within 6 → the other is nudged (+0x1364: it moves two steps once) and this
 *       one takes a detour target 6 away (speed 1) — the way the other faces reversed, or ±90° when it faces more
 *       than 0x6000 away; after 600 frames or within 5 of the target a new random cell (speed 1); speed 1, its turn
 *       and 0x5a frames since the last attack → attack (on screen only: |x| ≤ 240, |y| ≤ 180) or pass the turn.
 *   Death: motion 0x242 (blend 4), DAT_00a3ba4a / DAT_00a39546 − 1, in 1–3 the turn passes on
 *   (DAT_005fa634 −= 0x5a), state 6; unless it is the last, flag 0x10000 (not counted by the fight). Task
 *   `FUN_0042b500`: 60 frames sinking to the floor + 1 (vy −0.01633), squashed in y, joints 8–9 hidden and joint 7
 *   drawn as 0x13bf / 0x13be; then gone (its member entry stays set — the exe writes it back after clearing it).
 *   Drawing (states 1–5): yaw + 0x8000; block 3 also a second copy at (start − (y − start)) − 1.75 (−4 more leaping,
 *   flipped in states 2 / 3); the shadow 0x110d at the floor + 0.1 (T · rotY · T(0, 0, −1) · S(4, 1, 8)).
 * Kind 2 (`FUN_0042b710` / `FUN_0042b7e0`): a translucent panel (komono_st1b #12 = 0x1880, a 4-vertex quad, twice — the second half turned
 *   0x8000, ×1.25 in y) at (record x, −9.27, −538.8): when the creatures surface it tips 90° about x (+0x600 a frame;
 *   y drift +0x40 past 0x1800) while sliding +z (0.8 − 0.025 a frame, then +3); shot (flag 8): thrown up (vy 0.6,
 *   −0.02722 a frame) tumbling (±0x200, slowing by 1/32) until a corner (@005a1cc0: ±5.62, ±3.77) is below the
 *   floor + 0.2, then it rolls about that corner until flat. Removed after 2 script changes (block 3) or 4.
 * Not ported: lighting (vertex colours by depth).
 */
import { pickVictim, playerCount } from '../core/two-players.ts';
import { hitBurst } from './effects.ts';
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import { ChainRig } from '../core/chain-rig.ts';
import type { DrawItem, GameObject, VertexPatch, World } from '../core/object.ts';
import type { ShotTarget } from '../core/shot.ts';
import type { WordOwner } from './wordbox.ts';
import { ViewFlash, WaterSplash } from './effects.ts';
import { EelRug } from './eel-rug.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const K = 9.587379924285257e-5; // @004dd510: Sega angle → radians
const ATAN = 10430.378350470453; // @004dd520
const i8 = (pe: PeImage, a: number) => (pe.u8(a) << 24) >> 24;
/** __ftol of atan2 to a Sega angle. */
const angle = (dx: number, dz: number) => Math.trunc(Math.atan2(dx, dz) * ATAN);

/** The pack's shared state (exe globals). */
interface Pack {
  count: number;
  alive: number;
  turn: number;
  last: number;
  members: (Eel | undefined)[];
  /** DAT_005fa660: the first one surfaced. */
  out: boolean;
}
const packs = new WeakMap<World, Pack>();
function pack(w: World): Pack {
  let s = packs.get(w);
  if (!s) packs.set(w, (s = { count: 0, alive: 0, turn: 0, last: 0, members: [], out: false }));
  return s;
}

/** DAT_005fa5ec: the next member after `from` that is set. */
function passTurn(s: Pack, from: number) {
  if (!s.members.some(Boolean) || s.count < 1) return;
  s.turn = (from + 1) % s.count;
  while (!s.members[s.turn]) s.turn = (s.turn + 1) % s.count;
}

/** FUN_00429700: the record's set-up. Kind 1 adds the pack (through `w.addObject`); kind 2 returns the panel. */
export function createType40(rec: SpawnRecord, w: World): GameObject | undefined {
  if (!rec.pos || !w.pe) return undefined;
  if (rec.kind === 2) return new Panel(rec.pos[0], w);
  if (rec.kind !== 1 || !w.skeletons[0x1d]) return undefined;
  let n = (w.stage ?? 1) === 1 ? 4 : 5;
  if (w.block === 0xe || w.block === 0x12 || w.block === 1) n = 5;
  if (playerCount(w) === 2) n += 2;
  if (w.block === 0x19) n = 4;
  if (w.stage === 8 && w.block === 3) n = 8;
  n = Math.min(n, w.freeBoxSlots?.() ?? 14);
  const s = pack(w);
  s.members = [];
  s.alive = 0;
  s.count = n;
  for (let i = 0; i < n; i++) {
    const e = new Eel(rec, w, i, n);
    s.members[i] = e;
    s.alive++;
    w.addObject?.(e);
  }
  s.turn = 0;
  s.last = w.frame;
  // FUN_00429940, variant 2's first: the rug over them (made at the record's place)
  if (variantOf(w) === 2) w.addObject?.(new EelRug(w, rec.pos, () => s.members));
  return undefined;
}

/** FUN_00429940's path variant (state +0x68) by stage and block. */
function variantOf(w: World): number {
  const stage = w.stage ?? 1, b = w.block;
  if (stage === 1) return b === 8 ? 1 : 0;
  if (stage !== 2 && stage !== 7 && stage !== 8) return 0;
  return b === 1 || b === 3 || b === 0xe ? 3 : b === 0x12 ? 4 : b === 0x19 ? 2 : 0;
}

/** Variant 2: the edge its fourth creature falls off (@004e5090). */
const EDGE_X = -504;

export class Eel implements GameObject, WordOwner {
  dead?: boolean;
  flags = 1;
  wordFlags = 0x30000018;
  hp = 1;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  readonly idx: number;
  readonly pos: Vec3;
  /** +0x64 pitch, +0x68 yaw (an int, wrapped only where the exe masks it), +0x6c roll. */
  angles: Vec3 = [0, 0, 0];
  state = 0;
  private started = false;
  private dying = false;
  private readonly variant: number;
  private readonly kind: number;
  private readonly base: [number, number];
  private readonly s: Pack;
  private readonly pe: PeImage;
  readonly rig: ChainRig;
  private last: Vec3 = [0, 0, 0];
  private startPos: Vec3 = [0, 0, 0];
  private startY = 0;
  private cell: [number, number] = [0, 0];
  private target: [number, number] = [0, 0];
  private heading = 0;
  private turnRate = 0;
  private turnCount = 0;
  private turnLimit = 0;
  private speed = 1;
  private seg = 0;
  private pathT = 0;
  private readonly pathSpeed: number;
  /** +0x1350. */
  private readonly scale: number;
  private timer = 0;
  private wait = 0;
  private leapT = 0;
  private leapDt = 0;
  private spin = 0;
  private vy = 0;
  private radius = 3;
  private avoid = 0;
  /** +0x1364: nudged by another (moves two steps once). */
  pushed = 0;
  private detour = 0;
  private view: Vec3 = [0, 0, 1];
  /** This frame's FUN_0040f8c0 registration (the tail of the task; none in the dead task). */
  private shotReg?: ShotTarget;
  private items: DrawItem[] = [];
  private readonly seams = new Map<number, VertexPatch[]>();

  constructor(rec: SpawnRecord, w: World, idx: number, _count: number) {
    this.idx = idx;
    this.pe = w.pe!;
    this.s = pack(w);
    this.pos = [...rec.pos!] as Vec3;
    this.angles = [...(rec.angles ?? [0, 0, 0])] as Vec3;
    this.base = [this.pos[0], this.pos[2]];
    const v = (this.variant = variantOf(w));
    this.kind = v === 1 || v === 2 ? 1 : 0;
    this.scale = f32(v === 2 ? 0.55 : 0.75);
    this.pathSpeed = this.pe.f32(0x004df1b8 + v * 4);
    if (v === 2 && idx >= 1) this.pathSpeed = f32(idx === 1 ? 0.05 : 0.025);
    if (v === 3 && idx & 1) this.pathSpeed = f32(0.06);
    this.rig = new ChainRig(w.skeletons[0x1d]!, 0x1d, 0x241, w.motions, this.pe, this.kind);
  }

  /** Path point k of this one's path (@004dee98). */
  private point(k: number): [number, number] {
    const a = 0x004dee98 + (this.idx + this.variant * 10) * 16 + k * 2;
    return [i8(this.pe, a), i8(this.pe, a + 1)];
  }

  /** The path at segment `seg`, fraction t (FUN_00435a30's basis). */
  private pathAt(seg: number, t: number): [number, number] {
    const u = f32(1 - t);
    const w0 = f32(u * u * 0.5), w1 = f32(u * t + 0.5), w2 = f32(t * t * 0.5);
    const p0 = this.point(seg), p1 = this.point(seg + 1), p2 = this.point(seg + 2);
    return [f32(p0[0] * w0 + p2[0] * w2 + p1[0] * w1 + this.base[0]), f32(p2[1] * w2 + p1[1] * w1 + p0[1] * w0 + this.base[1])];
  }

  /** The wander target in cell (cx, cz) (@004df200 / @004df20c by variant): two rand calls. */
  private wander(w: World) {
    const pe = this.pe, v = this.variant;
    const rx = i8(pe, 0x004df20c + v * 2), dx = i8(pe, 0x004df200 + v * 2);
    const x = f32(f32(f32(f32(dx + this.base[0]) - rx * 4) + (w.rand() % (rx + 1))) + this.cell[0] * rx);
    const rz = i8(pe, 0x004df20d + v * 2), dz = i8(pe, 0x004df201 + v * 2);
    const z = f32(f32(f32(f32(dz + this.base[1]) - rz * 4) + (w.rand() % (rz + 1))) + this.cell[1] * rz);
    this.target = [x, z];
  }

  /** FUN_00429940. */
  private setup(w: World) {
    const [x, z] = this.pathAt(0, 0);
    this.pos[0] = x;
    this.pos[2] = z;
    const [x1, z1] = this.pathAt(0, f32(0.01));
    this.angles[1] = (angle(x1 - x, z1 - z) << 16) >> 16;
    this.state = 0;
    this.timer = 0;
    this.wait = this.idx * 20;
    this.pos[1] = f32(this.pos[1] + 1);
    this.flags |= 0x8000;
    this.angles[0] = 0;
    this.angles[2] = 0;
    const v = this.variant;
    if (v === 2 && this.idx > 2) {
      this.pos[1] = f32(41.4);
      this.flags |= 0x8000000;
    }
    this.cell = v === 0 ? [4, this.idx % 8] : v === 3 ? [6, this.idx % 8] : v === 4 ? [0, this.idx % 8] : [(this.idx & 3) * 2, 4];
    this.wander(w);
    this.speed = 1;
    this.startY = this.pos[1];
    this.rig.counter = w.rand() % 0x33;
    this.radius = f32(this.scale * 4);
    if (v !== 2) {
      w.enemies++;
      w.attackers++;
    }
    this.last = [this.pos[0], 0, this.pos[2]];
    this.tail(w);
  }

  /** FUN_00427c50-style completion for word flag 8: the hit bit, 8, hp 0, the dead flag (flag 1 cleared). */
  wordDone() {
    this.hp = 0;
    this.flags = (((this.flags | 2 | 8) & ~0x1001) | 0x4000000) >>> 0;
  }

  /** FUN_0042afc0: start an attack (state 2) — or pass the turn when off screen. Returns whether it started. */
  private tryAttack(w: World): boolean {
    if (!w.inFight || (w.attackTimer ?? 0) !== 0) return false;
    if (this.state === 5) {
      const v = this.view;
      const sx = Math.trunc(f32((w.projScale * v[0]) / v[2])), sy = Math.trunc(f32((w.projScale * v[1]) / v[2]));
      if (Math.abs(sx) > 0xf0 || Math.abs(sy) > 0xb4) {
        passTurn(this.s, this.idx);
        return false;
      }
    }
    this.angles[1] &= 0xffff;
    const yaw = this.angles[1];
    const a = angle(w.eye[0] - this.pos[0], w.eye[2] - this.pos[2]) & 0xffff;
    this.turnCount = 0;
    const d = a - yaw, ad = Math.abs(d);
    const k = f32(0.0018310546);
    if (ad <= 0x8000) {
      this.turnLimit = f32(ad * k);
      this.turnRate = yaw < a ? 0x222 : -0x222;
    } else if (a <= yaw) {
      this.turnRate = 0x222;
      this.turnLimit = f32((d + 0x10000) * k);
    } else {
      this.turnLimit = f32((yaw - a + 0x10000) * k);
      this.turnRate = -0x222;
    }
    this.state = 2;
    this.s.last = w.frame;
    return true;
  }

  /** Variant 2's fourth, still on the ledge. */
  private upThere(): boolean {
    return this.variant === 2 && this.idx > 2 && this.pos[0] >= EDGE_X;
  }

  /** Variant 2's first three stay unseen under the rug until they leap or are past it. */
  private unseen(): boolean {
    return this.variant === 2 && this.pos[0] > f32(this.base[0] - 8) && !(this.flags & 0x8000000);
  }

  /** +0x1334, for the rug. */
  get deadFrames(): number {
    return this.timer;
  }

  private die(w: World) {
    const s = this.s;
    // FUN_00429ef0's shot path: the flash at its view position (FUN_0041e0a0), then (kind 1) the splash at its x / z,
    // the default floor + index · 0.01, scale 1 (FUN_0042bf90) — objects/effects.ts
    w.addObject?.(new ViewFlash(this.view));
    // the death cry 0x1e18a9 / 0x1d18a9 by rand & 1 (other stages 0x2119a9 / 0x2019a9); the splash's sound (FUN_0042bf90)
    const first = (w.stage ?? 1) === 1;
    if (w.rand() & 1) w.sound?.(first ? 0x1d18a9 : 0x2019a9);
    else w.sound?.(first ? 0x1e18a9 : 0x2119a9);
    w.sound?.(first ? 0x118a9 : 0x119a9);
    const rise = f32(this.idx * f32(0.01)), up = this.upThere();
    const y = up ? f32(rise + f32(40.4)) : f32(rise + (w.defaultFloor ?? 0) + (this.variant === 2 ? f32(0.51) : 0));
    w.addObject?.(new WaterSplash([this.pos[0], y, this.pos[2]], this.angles[1], up ? 0.75 : 1));
    this.rig.blendTo(0x242, 0, 4);
    w.attackers--;
    w.enemies--;
    const was = this.state;
    this.timer = 0;
    this.dying = true;
    this.vy = 0;
    if ((was === 1 || was === 2 || was === 3) && s.alive > 1) {
      passTurn(s, this.idx);
      s.last -= 0x5a;
    }
    this.state = 6;
    if (s.alive > 1) {
      s.alive--;
      this.flags |= 0x10000;
    }
  }

  update(w: World) {
    if (!this.started) {
      this.started = true;
      this.setup(w);
      return;
    }
    if (this.dying) return this.deadUpdate(w);
    if (w.camPath === 0x57) {
      this.items = []; // FUN_00429ef0's first test: nothing this frame
      return;
    }
    const s = this.s, p = this.pos;
    if (this.flags & 8 && this.state !== 0 && (this.state !== 1 || i8(this.pe, 0x004df1cc + this.variant * 10 + this.idx) <= this.timer)) this.die(w);
    switch (this.state) {
      case 0:
        if (--this.wait < 0 && (this.variant !== 2 || w.flags[0x5e])) {
          this.state = 1;
          s.out = true;
          this.timer = 0;
          this.flags &= ~0x8000;
        }
        if (this.variant === 2 && w.flags[0x5e] === 1) {
          w.enemies++;
          w.attackers++;
        }
        break;
      case 1: {
        this.timer++;
        const [x, z] = this.pathAt(this.seg, this.pathT);
        p[0] = x;
        p[2] = z;
        this.heading = (angle(x - this.last[0], z - this.last[2]) << 16) >> 16;
        if (this.pathSpeed !== 0 || this.pathT !== 0) this.angles[1] += Math.trunc((this.heading - this.angles[1]) / 4);
        if (this.variant === 2 && this.idx > 2) {
          // the fourth: over the edge, down to the floor
          if (p[1] >= f32(41.4) && p[0] < EDGE_X) this.vy = f32(-0.02722);
          if (this.vy < 0) {
            const low = f32((w.defaultFloor ?? 0) + 1);
            this.angles[0] -= 0x180;
            this.vy = f32(this.vy - f32(0.02722));
            p[1] = f32(this.vy + p[1]);
            if (p[1] < low) [p[1], this.vy, this.angles[0]] = [low, 0, 0];
          }
        }
        this.pathT = f32(this.pathSpeed + this.pathT);
        if (this.pathT >= f32(0.99)) {
          this.pathT = 0;
          if (++this.seg > 5) {
            if (this.variant === 2 && this.idx < 3) this.tryAttack(w);
            else {
              this.state = 5;
              this.timer = 0;
            }
          }
        }
        if (this.variant !== 2 && this.idx === s.turn && this.seg > 3) this.tryAttack(w);
        break;
      }
      case 2:
        this.angles[1] += this.turnRate;
        this.turnCount = f32(this.turnCount + 1);
        p[0] = f32(Math.sin(this.angles[1] * K) * 0.1 + p[0]);
        p[2] = f32(Math.cos(this.angles[1] * K) * 0.1 + p[2]);
        if (this.turnLimit < this.turnCount) {
          this.startPos = [...p];
          this.startY = p[1];
          this.speed = 1;
          this.flags |= 0x10000000;
          this.state = 3;
          this.leapT = 0;
          this.leapDt = f32(0.027);
          this.rig.blendTo(0x240, 0, 4);
          this.radius = f32(this.scale * f32(2.4));
        }
        break;
      case 3: {
        const e = w.eye, st = this.startPos;
        if (this.leapT < f32(0.55)) {
          p[0] = f32(f32(f32((e[0] - st[0]) * this.leapT) * f32(1.6)) + st[0]);
          const u = Math.trunc(f32(this.leapT * 32768)) & 0xffff;
          p[1] = f32((Math.sin(u * K) * (e[1] - st[1]) + 2 * Math.sin((w.camPitch ?? 0) * K)) * 0.8999999761581421 + st[1]);
          p[2] = f32(f32(f32((e[2] - st[2]) * this.leapT) * f32(1.6)) + st[2]);
          this.angles[0] = Math.trunc(f32(f32(1 - this.leapT) * 8192));
        }
        this.leapDt = f32(this.leapDt - f32(0.0005));
        this.leapT = f32(this.leapDt + this.leapT);
        if (this.leapDt <= f32(0.01)) {
          w.hitPlayer(pickVictim(w), 1, 10); // FUN_004846d0(p, 1, 10) when the player is in play
          if (!(this.flags & 0x8000000) && this.idx < 3) this.flags |= 0x8000000;
          this.state = 4;
          this.spin = -0x240;
          this.vy = 0;
          passTurn(s, this.idx);
        }
        break;
      }
      case 4: {
        this.vy = f32(this.vy - f32(0.04));
        p[1] = f32(this.vy + p[1]);
        this.angles[0] += this.spin;
        this.spin = Math.trunc(f32(this.spin * f32(1.01)));
        if (this.angles[0] < 0x2000) this.angles[0] = 0x2000;
        this.leapT = f32(this.leapT * f32(0.8));
        if (this.startY < p[1]) break;
        this.leapT = 0;
        this.flags &= ~0x10000000;
        const v = this.variant, n = this.idx;
        this.cell = v === 0 ? [6, (n % 8) + 1] : v === 3 || v === 4 ? [1, (n % 8) + 1] : v === 2 ? [5, ((n * 2 + 1) % 8) + 1] : [(n & 3) * 2 + 1, 6];
        this.wander(w);
        this.state = 5;
        this.angles[1] += 0x8000;
        p[1] = this.startY;
        this.angles[0] = 0;
        this.avoid = 0;
        this.rig.play(0x241);
        this.speed = 2;
        this.radius = f32(this.scale * 4);
        break;
      }
      case 5:
        this.wanderStep(w);
        break;
    }
    // the drawing and the rest (FUN_00429ef0's tail)
    this.items = [];
    const fourth = this.variant === 2 && this.idx > 2;
    if ((!this.unseen() && this.state !== 0 && this.state !== 6) || (fourth && w.flags[2] === 1)) {
      this.angles[1] += 0x8000;
      this.drawRig(w, true);
      if ((w.stage ?? 1) === 1 && w.block === 3) {
        // the second copy below the surface (flag 0x1000000: no seam update)
        const y0 = p[1];
        this.flags |= 0x1000000;
        p[1] = f32(f32(this.startY - f32(p[1] - this.startY)) - f32(1.75));
        if (this.state === 3) p[1] = f32(p[1] - 4);
        if (this.state === 2 || this.state === 3) this.angles[0] += 0x8000;
        this.drawRig(w, false);
        if (this.state === 2 || this.state === 3) this.angles[0] -= 0x8000;
        p[1] = y0;
        this.flags &= ~0x1000000;
      }
      this.angles[1] -= 0x8000;
      this.rig.counter++;
      // the shadow
      if (!fourth || p[0] <= EDGE_X) {
        let m = translateLocal(identity(), p[0], f32((w.defaultFloor ?? 0) + f32(this.variant === 2 ? 0.51 : 0.1)), p[2]);
        m = scaleLocal(translateLocal(rotateYLocal(m, this.angles[1]), 0, 0, -1), 4, 1, 8);
        this.items.push({ model: 0x110d, world: m });
      }
    }
    this.tail(w);
  }

  /** State 5 (FUN_00429ef0 case 5). */
  private wanderStep(w: World) {
    const s = this.s, p = this.pos;
    this.heading = angle(this.target[0] - p[0], this.target[1] - p[2]) & 0xffff;
    const yaw = this.angles[1] & 0xffff;
    let d = this.heading - yaw;
    if (Math.abs(d) > 0x8000) d = yaw - this.heading;
    this.angles[1] = Math.trunc(d / 32) + yaw;
    const c = this.avoid++;
    const v = f32(this.speed * f32(0.1));
    const sx = f32(Math.sin(this.angles[1] * K) * v), sz = f32(Math.cos(this.angles[1] * K) * v);
    let hit = false;
    if (c >= 0x1f && s.count >= 1) {
      for (let i = 0; i < s.count; i++) {
        const o = s.members[i];
        if (i === this.idx || !o) continue;
        const dz = f32(f32(sz * 20 + p[2]) - f32(sz + o.pos[2]));
        const dx = f32(f32(sx * 20 + p[0]) - f32(sx + o.pos[0]));
        if (Math.sqrt(dz * dz + dx * dx) < 6) {
          hit = true;
          this.avoid = 0;
          if (this.pushed === 0) {
            o.pushed = 1;
            const oy = o.angles[1];
            this.detour = Math.abs(oy - this.angles[1]) < 0x6001 ? (oy - 0x8000) & 0xffff : (w.rand() & 1) * 0x8000 - 0x4000 + this.angles[1];
          }
        }
      }
    }
    if (hit || this.pushed !== 0) {
      if (this.speed === 2) {
        p[0] = f32(sx + p[0]);
        p[2] = f32(sz + p[2]);
      } else if (this.pushed === 0) {
        this.target = [f32(Math.sin(this.detour * K) * 6 + p[0]), f32(Math.cos(this.detour * K) * 6 + p[2])];
      } else {
        this.pushed = 0;
        p[0] = f32(sx + sx + p[0]);
        p[2] = f32(sz + sz + p[2]);
      }
    } else {
      p[0] = f32(sx + p[0]);
      p[2] = f32(sz + p[2]);
    }
    const t = this.timer++;
    if (t > 600 || Math.sqrt((this.target[1] - p[2]) ** 2 + (this.target[0] - p[0]) ** 2) < 5) {
      const a = w.rand() & 7, b = w.rand() & 7;
      this.cell = [a + 1, b + 1];
      this.wander(w);
      this.timer = 0;
      this.speed = 1;
    }
    if (Math.trunc(this.speed) === 1 && ((w.frame - s.last) >>> 0) > 0x5a && s.turn === this.idx) {
      if (!this.tryAttack(w) || this.speed === 2) {
        s.last = w.frame;
        passTurn(s, this.idx);
      }
    }
  }

  /** FUN_00473350: pose the chain and add its models. */
  private drawRig(w: World, seams: boolean) {
    this.rig.pose({ pos: this.pos, angles: this.angles, scale: this.scale, flags: this.flags, leap: this.leapT, squash: this.dying ? this.timer : undefined });
    const dead = this.state === 6;
    this.items.push(...this.rig.draw(w, { stopAt7: dead, head7: dead ? (this.kind === 0 ? 0x13bf : 0x13be) : undefined, seams }, this.seams));
  }

  /** The end of FUN_00429ef0: view position, shot and fight registration, the turn fix-up, the members. */
  private tail(w: World) {
    const s = this.s, p = this.pos;
    const v = transformPoint(w.view, p);
    this.view = [v[0], v[1], v[2]];
    this.shotReg = this.flags & 0x8000 ? undefined : { view: [...this.view], radius: this.radius, obj: this };
    this.worldAnchor = [...p];
    if (!(this.flags & 0x10000) && (this.variant !== 2 || w.flags[0x5e])) {
      w.active++;
      w.aims?.push({ pos: [...p], aim: [...p], slot: -1 });
    }
    if (((w.frame - s.last) >>> 0) > 0x5b && !s.members[s.turn] && s.count > 0) s.turn = (s.turn + 1) % s.count;
    this.last = [p[0], p[1], p[2]];
    s.members[this.idx] = this;
    this.anchor = [...this.view];
  }

  /** FUN_0042b500: sinking, then gone. */
  private deadUpdate(w: World) {
    const s = this.s, p = this.pos;
    this.shotReg = undefined;
    const t = this.timer++;
    if (t > 0x3b) {
      s.members[this.idx] = undefined;
      this.dead = true;
    }
    const floor = w.defaultFloor ?? 0;
    if (this.upThere()) {
      // it dies where it lies
    } else if (p[1] <= f32(floor + 1)) p[1] = f32(floor + 1);
    else {
      this.vy = f32(this.vy - f32(0.01633));
      p[1] = f32(this.vy + p[1]);
      if (p[1] < floor) p[1] = floor;
    }
    this.items = [];
    if (!this.dead && !this.unseen()) {
      this.angles[1] += 0x8000;
      this.drawRig(w, true);
      this.angles[1] -= 0x8000;
    }
    if (s.alive === 1 && !this.dead) {
      this.worldAnchor = [...p];
      w.active++;
      w.aims?.push({ pos: [...p], aim: [...p], slot: -1 });
    }
    this.rig.counter++;
    s.members[this.idx] = this; // written back, as the exe does
  }

  /** FUN_0040f8c0: the body sphere (radius +0x124) unless hidden. */
  shotTargets(): ShotTarget[] {
    return this.shotReg ? [this.shotReg] : [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Corners of the panel's base (@005a1cc0). */
const CORNERS: [number, number][] = [
  [-5.623477, -3.766336],
  [-5.623477, 3.766336],
  [5.623477, -3.766336],
  [5.623477, 3.766336],
];

/** Type 0x40 kind 2: the panel (FUN_0042b710 / FUN_0042b7e0). */
export class Panel implements GameObject {
  dead?: boolean;
  flags = 1;
  pos: Vec3;
  /** +0x1ac x, +0x1b0 y, +0x1b4 z. */
  rot: Vec3 = [0, 0, 0];
  state = 0;
  private slide = f32(0.8);
  private vy = 0;
  private rv: [number, number] = [0, 0];
  private ra: [number, number] = [0, 0];
  private bounces = 0;
  private corner = -1;
  private pivot: Vec3 = [0, 0, 0];
  private scene: number;
  private changes = 0;
  private readonly keep: number;
  private view: Vec3 = [0, 0, 1];
  private items: DrawItem[] = [];

  constructor(x: number, w: World) {
    this.pos = [x, f32(-9.2769003), f32(-538.79999)];
    this.scene = w.scene ?? 0;
    this.keep = w.block === 3 ? 0 : 1;
    pack(w).out = false;
  }

  private placed(): Mat4 {
    return rotateXLocal(rotateZLocal(rotateYLocal(identity(), this.rot[1]), this.rot[2]), this.rot[0]);
  }

  update(w: World) {
    if ((w.scene ?? 0) !== this.scene) {
      if (++this.changes > this.keep * 2 + 1) this.dead = true;
      this.scene = w.scene ?? 0;
    }
    const floor = w.defaultFloor ?? 0;
    switch (this.state) {
      case 0:
        if (pack(w).out) this.state = 1;
        break;
      case 1: {
        if (this.rot[0] < 0x4000 && (this.rot[0] += 0x600) > 0x1800) this.rot[1] += 0x40;
        const v = f32(this.slide - f32(0.025));
        this.slide = v;
        if (v <= 0) {
          this.pos[2] = f32(this.pos[2] + 3);
          this.state = 4;
        } else this.pos[2] = f32(v + this.pos[2]);
        break;
      }
      case 2: {
        this.vy = f32(this.vy - f32(0.02722));
        this.rv[0] += this.ra[0];
        this.rv[1] += this.ra[1];
        this.pos[1] = f32(this.vy + this.pos[1]);
        this.rot[2] += this.rv[1];
        this.rot[0] += this.rv[0];
        if (this.vy < 0) {
          const M = this.placed();
          CORNERS.forEach(([cx, cy], k) => {
            const c = transformPoint(M, [cx, cy, 0]);
            if (f32(c[1] + this.pos[1]) < f32(floor + f32(0.2))) {
              this.rv[0] = this.rot[0] < 0x4001 ? 0x200 : -0x200;
              this.pivot = [f32(c[0] + this.pos[0]), floor, f32(c[2] + this.pos[2])];
              this.rv[1] = this.rot[2] < 1 ? 0x200 : -0x200;
              this.state = 3;
              this.bounces++;
              this.corner = k;
            }
          });
        }
        break;
      }
      case 3: {
        const [vx, vz] = this.rv;
        this.rot[0] += vx;
        this.rot[2] += vz;
        if ((vx > 0 && this.rot[0] > 0x4000) || (vx < 0 && this.rot[0] < 0x4000)) {
          this.rv[0] = 0;
          this.rot[0] = 0x4000;
          this.bounces++;
        }
        if ((vz > 0 && this.rot[2] > 0) || (vz < 0 && this.rot[2] < 0)) {
          this.rv[1] = 0;
          this.rot[2] = 0;
          this.bounces++;
        }
        if (this.bounces > 2) {
          this.rot[0] = 0x4000;
          this.rot[2] = 0;
          this.rv = [0, 0];
          this.ra = [0, 0];
          this.bounces = 0;
          this.state = 4;
        }
        break;
      }
      case 4:
        if (this.flags & 8) {
          w.sound?.(0x1116a9); // FUN_0042b7e0: the panel hit
          hitBurst(w, this.flags, this.pos, 1); // FUN_0042bea0
          this.state = 2;
          this.vy = f32(0.6);
          this.rv[0] = (w.rand() % 0x401) - 0x200;
          this.rv[1] = (w.rand() % 0x401) - 0x200;
          this.ra = [-Math.trunc(this.rv[0] / 32), -Math.trunc(this.rv[1] / 32)];
        }
        break;
    }
    // drawing
    let m: Mat4;
    if (this.state === 3) {
      const [cx, cy] = CORNERS[this.corner]!;
      m = translateLocal(identity(), ...this.pivot);
      m = rotateXLocal(rotateZLocal(rotateYLocal(m, this.rot[1]), this.rot[2]), this.rot[0]);
      m = translateLocal(m, -cx, -cy, 0);
      const o = transformPoint(m, [0, 0, 0]);
      this.pos = [o[0], o[1], o[2]];
      const s = scaleLocal(m, 1, f32(1.25), 1);
      this.items = [
        { model: 0x1880, world: s },
        { model: 0x1880, world: rotateYLocal(s, 0x8000) },
      ];
    } else {
      m = translateLocal(identity(), ...this.pos);
      m = rotateXLocal(rotateZLocal(rotateYLocal(m, this.rot[1]), this.rot[2]), this.rot[0]);
      if (this.state === 0 || this.state === 1) m = translateLocal(m, 0, 3, 0);
      this.items = [
        { model: 0x1880, world: m },
        { model: 0x1880, world: scaleLocal(rotateYLocal(m, 0x8000), 1, f32(1.25), 1) },
      ];
    }
    this.flags &= ~8;
    const v = transformPoint(w.view, this.pos);
    this.view = [v[0], v[1], v[2]];
  }

  /** FUN_0040f8c0: radius 3. */
  shotTargets(): ShotTarget[] {
    return this.dead ? [] : [{ view: [...this.view], radius: 3, obj: this }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
