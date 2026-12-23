/**
 * Type 0x46 — Stage 3's flying creatures (blocks 2, 4; set-up `FUN_0041ac30` by the record's kind):
 *   0 one creature (task `FUN_0041b570`) — not with one player and hp > 4, nor with fewer than 2 free box slots;
 *   1 a flock of 25 (`FUN_0041bd30`, no words) flying past;
 *   2 a ring of them (`FUN_0041c0b0`): (free box slots) / 2 − 1, at most 4 (one player) or 6.
 * Each is skeleton 0x1e, motion 0x440, radius 4, its counter running a frame each draw, and carries a companion
 * (`FUN_0041b3a0` → `FUN_0041c9e0`: skeleton 0x1f, its motion mapped from the creature's — @00598dac → @00598db8 —
 * at the creature's joint 1 · T(0, 1, 2), pitched 0xe800, turned to the creature's yaw + 0x8000; gone with it).
 * Worded ones (kinds 0 / 2): word flags 0x20000014 (one key), an enemy and an attacker.
 *
 * Kind 0: waits its index · 20 frames; then along two quadratic B-spline segments (`FUN_00435a30`) of point list
 * (variant · 3 + index % 3) @00598dc4 (t + 0.05 a frame, the motion's root height · 5 twice above it), turning ⅛ a
 * frame to its travel; then the dive at the eye (f + 0.015 a frame, the root height · 5 · amplitude; the amplitude
 * (1 − f) · 5 once f > 0.8), weaving sideways (sin of + 0x800 a frame, · amplitude · 3 across the camera's yaw). At
 * f > 1 it strikes the player in play (FUN_004846d0(p, 1, 9)) and is gone. Kind 2: circles its point (a random spot
 * within ±2 of the record) — angle + 0x400, radius sin(phase) · 5 + 12 (phase + 0xe00 + rand % 513), height the root
 * · 8 — for 60 + 20 · index frames, then dives the same way (f + 0.01, turning ¼ to the eye). Typed (+0x34 & 8): an
 * enemy and attacker fewer, 0x4c17a9 / 0x4b17a9, a hit counted, the word off, the flash (`FUN_0041e0a0`), then falling
 * (−0.02722 a frame, pitching to 0x8000, spinning) — kind 0 for 80 frames, kind 2 until below y −25.
 * Kind 1: waits its index · 2 frames, flies by (x speed × 1.05, y × 1.08 a frame, z 2), turning ⅛ to its travel; gone
 * past z −3500.
 */
import { pickVictim, playerCount } from '../core/two-players.ts';
import { identity, rotateYLocal, transformPoint, translateLocal, type SpawnRecord } from '@ttotd/formats';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig } from '../core/rig.ts';
import { statsOf } from '../core/stats.ts';
import { ViewFlash } from './effects.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = 9.587379924285257e-5;

/** atan2(a, b) in Sega units (fpatan · 65536 / 2π). */
const ang = (a: number, b: number) => toAngle(Math.atan2(a, b));
/** yaw stepped 1 / div of the way to −h (the exe's (−yaw − h) wrapped, then shifted). */
function turn(yaw: number, h: number, div: number): number {
  let d = (-yaw - h) & 0xffff;
  if (d > 0x8000) d -= 0x10000;
  return (yaw + Math.trunc(d / div)) & 0xffff;
}

export function createType46(rec: SpawnRecord, w: World): GameObject | undefined {
  const free = w.freeBoxSlots?.() ?? 14;
  const players = playerCount(w);
  if (rec.kind === 0) {
    if ((players < 2 && rec.hp > 4) || free < 2) return undefined;
    return new Creature(w, 0, rec, rec.hp - 1);
  }
  if (rec.kind === 1) {
    for (let i = 0; i < 25; i++) w.addObject?.(new Creature(w, 1, rec, i));
    return undefined;
  }
  if (rec.kind === 2) {
    let n = Math.trunc(free / 2) - 1;
    n = Math.min(n, players < 2 ? 4 : 6);
    for (let i = 0; i < n; i++) w.addObject?.(new Creature(w, 2, rec, i));
  }
  return undefined;
}

export class Creature implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0;
  hp = 1;
  flags = 0x80001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  readonly rig: CharacterRig;
  readonly kind: number;
  readonly pos: Vec3;
  /** Pitch, yaw, roll (+0x64 / +0x68 / +0x6c). */
  angles: Vec3;
  private state = 0;
  private wait: number;
  private readonly index: number;
  private readonly variant: number;
  private prev: Vec3;
  private phase = 0;
  private t = 0;
  private start: Vec3 = [0, 0, 0];
  private centre: Vec3 = [0, 0, 0];
  private f = 0;
  private amp = 1;
  private weave = 0;
  private circle = 0;
  private wobble = 0;
  private vel: Vec3 = [0, 0, 0];
  private counted = false;
  private items: DrawItem[] = [];
  private companion?: Companion;

  constructor(w: World, kind: number, rec: SpawnRecord, index: number) {
    this.kind = kind;
    this.index = index;
    this.variant = rec.skeleton;
    this.rig = new CharacterRig(w.skeletons[0x1e]!, 0x1e, 0x440, w.motions, w.skins[0x1e]);
    const rp = rec.pos ?? [0, 0, 0], ra = rec.angles ?? [0, 0, 0];
    this.angles = [ra[0] ?? 0, ra[1] ?? 0, 0];
    if (kind === 0) {
      this.rig.counter = rec.hp * 7;
      this.hp = 1;
      this.wordFlags = 0x20000014;
      const p = this.spline(w, 0, 0, index);
      const side = w.rand() & 1;
      const dx = w.rand() % 0x15;
      p[0] = side === 0 ? f32(p[0] - dx) : f32(dx + p[0]);
      p[1] = f32(p[1] - (w.rand() % 0x15));
      this.pos = p;
      this.wait = index * 0x14;
    } else if (kind === 1) {
      this.rig.counter = index;
      this.pos = [f32(f32((w.rand() % 0x15) + rp[0]!) - 40), f32(f32((w.rand() % 0xb) * f32(0.01)) + rp[1]!), rp[2]!];
      this.vel = [f32(f32(f32((w.rand() % 0x65) * f32(0.001)) - f32(0.05)) * f32(0.8)), 0, 2];
      this.vel[1] = f32(f32((w.rand() % 0xb) * f32(0.001)) + f32(0.01));
      this.wait = index * 2;
    } else {
      this.rig.counter = index * 10;
      this.wordFlags = 0x20000014;
      this.centre = [0, 1, 2].map((k) => f32(f32(f32((w.rand() % 0x191) * f32(0.01)) + rp[k]!) - 2)) as Vec3;
      this.pos = [...this.centre];
      this.circle = index << 0xd;
      this.wait = 0x3c + index * 0x14;
    }
    this.prev = kind === 2 ? [rp[0]!, 0, rp[2]!] : [f32(Math.sin((this.angles[1] + 0x8000) * RAD) + this.pos[0]), 0, f32(Math.cos((this.angles[1] + 0x8000) * RAD) + this.pos[2])];
    if (kind !== 1) {
      w.enemies++;
      w.attackers++;
      this.counted = true;
    }
  }

  /** The spline point list (variant · 3 + index % 3) at segment `seg`, fraction t (FUN_00435a30). */
  private spline(w: World, seg: number, t: number, index = this.index): Vec3 {
    const pe = w.pe!, list = this.variant * 3 + (index % 3);
    const P = (k: number): Vec3 => {
      const a = 0x00598dc4 + (k + seg + list * 4) * 6;
      return [pe.i16(a), pe.i16(a + 2), pe.i16(a + 4)];
    };
    const u = f32(1 - t);
    const w0 = f32(u * u * 0.5), w1 = f32(u * t + 0.5), w2 = f32(t * t * 0.5);
    const p0 = P(0), p1 = P(1), p2 = P(2);
    return [0, 1, 2].map((k) => f32(p2[k]! * w2 + p1[k]! * w1 + p0[k]! * w0)) as Vec3;
  }

  private leave(w: World) {
    if (this.counted) {
      this.counted = false;
      w.enemies--;
      w.attackers--;
    }
    this.dead = true;
    this.items = [];
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  update(w: World) {
    if (!this.companion) {
      this.companion = new Companion(this);
      w.addObject?.(this.companion);
    }
    if (this.flags & 8 && this.state !== 2 && (this.kind !== 0 || this.state !== 0)) this.typed(w);
    const p = this.pos, eye = w.eye;
    if (this.state === 0) {
      if (this.kind === 2) {
        this.circle = (this.circle + 0x400) | 0;
        this.prev = [p[0], 0, p[2]];
        this.wobble = (this.wobble + (w.rand() % 0x201) + 0xe00) | 0;
        const r = f32(f32(Math.sin(this.wobble * RAD) * 5) + 12);
        p[0] = f32(Math.sin(this.circle * RAD) * r + this.centre[0]);
        p[1] = f32(this.rig.rootY * 8 + this.centre[1]);
        p[2] = f32(Math.cos(this.circle * RAD) * r + this.centre[2]);
        if (this.wait-- < 1) {
          this.start = [...p];
          this.state = 1;
          this.f = 0;
          this.amp = 1;
        }
        this.angles[1] = turn(this.angles[1], ang(this.prev[0] - p[0], this.prev[2] - p[2]), 2);
      } else if (this.wait-- < 1) this.state = 1;
    } else if (this.state === 1 && this.kind === 1) {
      this.vel[0] = f32(this.vel[0] * f32(1.05));
      this.vel[1] = f32(this.vel[1] * f32(1.08));
      for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + this.vel[k]!);
      this.angles[1] = turn(this.angles[1], ang(this.prev[0] - p[0], this.prev[2] - p[2]), 8);
      if (-3500 < p[2]) return this.leave(w);
      this.prev = [p[0], 0, p[2]];
    } else if (this.state === 1) {
      if (this.kind === 0 && this.phase < 2) {
        const s = this.spline(w, this.phase, this.t);
        const lift = f32(this.rig.rootY * 5);
        p[0] = s[0];
        p[1] = f32(f32(s[1] + lift) + lift);
        p[2] = s[2];
        this.angles[1] = turn(this.angles[1], ang(this.prev[0] - p[0], this.prev[2] - p[2]), 8);
        this.t = f32(this.t + f32(0.05));
        if (this.t > 1) {
          this.t = 0;
          if (++this.phase > 1) {
            this.start = [p[0], f32(p[1] - lift), p[2]];
            this.f = 0;
          }
        }
      } else {
        if (this.f > 0.8) this.amp = f32(f32(1 - this.f) * 5);
        p[0] = f32((eye[0]! - this.start[0]) * this.f + this.start[0]);
        p[1] = f32(f32(this.rig.rootY * this.amp * 5) + f32((eye[1]! - this.start[1]) * this.f + this.start[1]));
        p[2] = f32((eye[2]! - this.start[2]) * this.f + this.start[2]);
        this.f = f32(this.f + (this.kind === 0 ? f32(0.015) : f32(0.01)));
        if (this.kind === 0) this.angles[1] = turn(this.angles[1], ang(this.prev[0] - p[0], this.prev[2] - p[2]), 8);
      }
      this.prev = [p[0], 0, p[2]];
      // the weave across the camera's yaw
      this.weave = (this.weave + 0x800) | 0;
      const m = rotateYLocal(identity(), (w.camYaw + 0x8000) | 0);
      const sx = Math.sin(this.weave * RAD);
      p[0] = f32(f32(m[0]! * sx) * this.amp * 3 + p[0]);
      p[2] = f32(f32(m[2]! * sx) * this.amp * 3 + p[2]);
      if (this.kind === 2) this.angles[1] = turn(this.angles[1], ang(this.prev[0] - eye[0]!, this.prev[2] - eye[2]!), 4);
      if (this.f > 1) {
        w.hitPlayer(pickVictim(w), 1, 9); // FUN_004846d0(p, 1, 9): p from FUN_0041b570 (two players: rand & 1)
        return this.leave(w);
      }
    } else if (this.state === 2) {
      this.vel[1] = f32(this.vel[1] - f32(0.02722));
      for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + this.vel[k]!);
      if (this.angles[0] < 0x8000) this.angles[0] += 0x200;
      this.angles[1] = (this.angles[1] + 0x800) & 0xffff;
      if (this.kind === 0 ? this.weave++ > 0x50 : p[1] < -25) return this.leave(w);
    }
    // the draw (FUN_00474ff0), the aim and the box's anchor (+ 1 up)
    this.rig.pose({ pos: p, angles: [...this.angles] });
    this.rig.counter++;
    this.items = this.rig.draw();
    if (this.kind !== 1 && this.state !== 2) {
      w.active++;
      w.aims?.push({ pos: [...p], aim: [...p], slot: -1 });
    }
    this.worldAnchor = [p[0], f32(p[1] + 1), p[2]];
    this.anchor = transformPoint(w.view, this.worldAnchor) as Vec3;
  }

  /** Typed (+0x34 & 8). */
  private typed(w: World) {
    this.flags = (this.flags & ~8) >>> 0;
    if (this.counted) {
      this.counted = false;
      w.enemies--;
      w.attackers--;
    }
    w.sound?.(w.rand() & 1 ? 0x4b17a9 : 0x4c17a9);
    const st = statsOf(w, (this.flags & 2) === 0 ? 1 : 0);
    st.shots = Math.min(0x7fff, st.shots + 1);
    this.wordFlags = (this.wordFlags | 0x400) >>> 0;
    if (this.anchor) w.addObject?.(new ViewFlash(transformPoint(w.view, this.pos)));
    this.state = 2;
    this.weave = 0;
    this.flags = (this.flags | 0x10000) >>> 0;
    this.vel = [0, 0, 0];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** The creature's companion (`FUN_0041c9e0`). */
class Companion implements GameObject {
  dead?: boolean;
  private readonly owner: Creature;
  private rig?: CharacterRig;
  private items: DrawItem[] = [];

  constructor(owner: Creature) {
    this.owner = owner;
  }

  update(w: World) {
    const o = this.owner;
    if (o.dead) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.rig ??= new CharacterRig(w.skeletons[0x1f]!, 0x1f, 0x43f, w.motions, w.skins[0x1f]);
    const j = o.rig.joints[1]?.matrix;
    if (!j) return;
    const at = translateLocal(j, 0, 1, 2);
    // @00598dac → @00598db8: the creature's motion → its own
    const pe = w.pe!;
    for (let k = 0; k < 5; k++) if (pe.i16(0x00598dac + k * 2) === o.rig.motion) {
      const m = pe.i16(0x00598db8 + k * 2);
      if (this.rig.motion !== m) this.rig.play(m);
      break;
    }
    this.rig.counter = o.rig.counter;
    this.rig.pose({ pos: [at[12]!, at[13]!, at[14]!], angles: [0xe800, (o.angles[1] + 0x8000) & 0xffff, 0] });
    this.items = this.rig.draw();
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

