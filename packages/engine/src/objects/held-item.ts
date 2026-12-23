/**
 * An item a zombie holds in both hands and throws (task `FUN_0042fcd0`, made by behaviour 37 — `FUN_0044aaf0`).
 * Stage 1 block 6: the zombie on the ledge drops a box on the woman below. Its data is the zombie's raw list:
 *   i32 +0 kind (@004e5170: {i16 prop type, i16 prop motion} to break into, f32 screen radius, f32 hit radius,
 *   i16 count + models at +0x20}), i32 +4 first state (@005a1ce0; 1 = held), f32 +12..20 position in the grip,
 *   i32 +24..32 spin per frame (x y z), f32 +36..44 throw velocity (in the zombie's frame).
 * States (@005a1ce0[n]):
 *   1 `FUN_0042fdc0` held: at the grip (`FUN_004304b0`: between joints 4 and 7, 4 below each, x along them);
 *     when the zombie sets the mode (its list +8, at the throw frame) → `FUN_00430180` lets go; when the zombie dies →
 *     `FUN_0042ff30` drops it (0.15 a frame ahead or back, a slow spin; no longer harmful).
 *   3 `FUN_004308d0` the throw velocity turned by the zombie's angles: pos += vel, gravity −0.0272, spin; hits the
 *     civilian (`FUN_00430b40`: her joint-2 sphere) → her dead flag, slower, tumbling about the point of contact. It falls
 *     through the floor and is gone once off the screen (FUN_00433140).
 *   4 `FUN_00431190` at the player: to 15 in front of the camera in +0x4c frames, its own gravity (+0x50).
 *   5 `FUN_004313c0` thrown as 3, but it bounces and rolls (`FUN_00431890`); from 40 in front of the camera each bounce
 *     is aimed at the player.
 *     4 / 5: 15 in front of the camera it hits for 7 and sticks to the view (`FUN_00431760`: 90 frames, the last 60
 *     blinking).
 *   6 `FUN_00432390` dropped: bounces and rolls until off the screen.
 *   Flag 8 (its word, or the player's shot — core/shot.ts) `FUN_0042f970`: once let go, or with no word left, it breaks
 *     into its prop (`FUN_004324f0`: prop type / motion from the kind, until the motion ends); the zombie sees hp < 1.
 * Past Stage 1 the item has a word box (0x8000014, hp = the kind's models), shown while it is on the screen.
 * Not ported: kind 2's own way of breaking (`FUN_00432580`; no block seen has one), the civilian's state +0x4c cleared.
 */
import { identity, invert, mul, rotateAxisLocal, rotateXLocal, rotateYLocal, rotateZLocal, transformDir, transformPoint, translateLocal, type Mat4, type PeImage, poseProp } from '@ttotd/formats';
import { anglesFromMatrix, toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { CharacterRig } from '../core/rig.ts';
import type { ShotTarget } from '../core/shot.ts';
import { statsOf } from '../core/stats.ts';
import { gameCount, playerCount, playersIn } from '../core/two-players.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = (2 * Math.PI) / 65536;
const s16 = (a: number) => (a << 16) >> 16;
const GRAVITY = f32(-0.027222222);

/** The holder: a zombie (its rig, angles, flags). */
export interface ItemHolder {
  rig: CharacterRig;
  place: { pos: Vec3; angles: Vec3 };
  flags: number;
}

/** The victim: a civilian (dead flag 0x4000000 in its flags). */
export interface ItemVictim {
  flags: number;
  rig?: CharacterRig;
}

/** FUN_00433140 / FUN_0044c210: a sphere at view-space `v` with radius `r` overlaps the 640×480 screen. */
export function onScreen(v: readonly number[], r: number, projScale: number): boolean {
  const [x, y, z] = v as Vec3;
  if (z >= 0) return false;
  const k = projScale / z;
  const ex = (x <= 0 ? -x - r : r - x) * k, ey = (y <= 0 ? -y - r : r - y) * k;
  const cx = -(projScale * x) / z, cy = -(projScale * y) / z;
  if (!((ex < 320 || cx < 320) && (-320 < ex || -320 < cx) && (ey < 240 || cy < 240))) return false;
  return !(ey <= -240 && cy <= -240);
}

/** FUN_0040bd80: angles (a around y, b around z) that turn +x towards (dx, dy, dz). */
function xAxisAngles(dx: number, dy: number, dz: number): [number, number] {
  const a = toAngle(Math.atan2(-dz, dx));
  const h = ((a + 0x2000) & 0x4000) === 0 ? dx / Math.cos(a * RAD) : -dz / Math.sin(a * RAD);
  return [a, toAngle(Math.atan2(dy, h))];
}

/** FUN_0040bd10: angles (x, y) that turn +z towards (dx, dy, dz). */
function zAxisAngles(dx: number, dy: number, dz: number): [number, number] {
  const b = toAngle(Math.atan2(dx, dz));
  const h = ((b + 0x2000) & 0x4000) === 0 ? dz / Math.cos(b * RAD) : dx / Math.sin(b * RAD);
  return [-toAngle(Math.atan2(dy, h)), b];
}

/** FUN_0040c3d0: the angle between two directions. */
function angleBetween(a: readonly number[], b: readonly number[]): number {
  const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  const aa = a[0]! ** 2 + a[1]! ** 2 + a[2]! ** 2, bb = b[0]! ** 2 + b[1]! ** 2 + b[2]! ** 2;
  return toAngle(Math.atan2(Math.sqrt(Math.max(0, aa * bb - dot * dot)), dot));
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const at = (m: Mat4, p: readonly number[]): Mat4 => {
  const r = new Float32Array(m);
  r[12] = p[0]!;
  r[13] = p[1]!;
  r[14] = p[2]!;
  return r;
};
/** FUN_004c2150 (nothing to turn about: no turn). */
const aboutAxis = (m: Mat4, axis: Vec3, a: number): Mat4 => (axis[0] || axis[1] || axis[2] ? rotateAxisLocal(m, axis, a) : m);

export class HeldItem implements GameObject, WordOwner {
  /** 1 held, 3 / 4 / 5 thrown, 6 dropped, 7 breaking (the exe's task functions), 8 stuck to the view. */
  state: number;
  /** +0x11c: words left, 0 once broken (the holder's behaviour 37 watches it). */
  hp: number;
  /** +0x194; 0 in Stage 1 (no word box). */
  wordFlags: number;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  /** +0x121: the player it is thrown at (whose attack slot it holds), −1 none. */
  player = -1;
  /** State +0x10: 10 while held; the holder sets the throw mode. */
  mode = 10;
  flags = 0x100;
  pos: Vec3;
  angles: Vec3 = [0, 0, 0];
  vel: Vec3;
  dead?: boolean;
  private readonly holder: ItemHolder;
  private readonly victim?: ItemVictim;
  private readonly model: number;
  /** Per frame: x, y, z (state +0x2c / +0x30 / +0x34). */
  private spin: Vec3;
  /** State +0x38: what the third spin turns about (states 5, 6), +0x5c: the fall a frame. */
  private axis: Vec3 = [0, 0, 1];
  private gravity = GRAVITY;
  /** @004e5170[kind] +0xc, +0x10, +0x14: the barrel's radius in the middle and at the ends, half its length. */
  private readonly shape: Vec3;
  /** Stuck (FUN_00431760): its place in the view and the frames left (state +0x98). */
  private stuck: Mat4 = identity();
  private stuckFor = 0;
  private readonly screenR: number;
  private readonly hitR: number;
  private readonly breakType: number;
  private readonly breakMotion: number;
  /** @004e5170[kind] +0x1c: the sound when a shot breaks it. */
  private readonly breakSound: number;
  private breakFrame = 0;
  private breakWorld: Mat4 = identity();
  private items: DrawItem[] = [];

  constructor(pe: PeImage, holder: ItemHolder, victim: ItemVictim | undefined, list: DataView, words = false) {
    const i = (o: number) => list.getInt32(o, true), f = (o: number) => list.getFloat32(o, true);
    const e = pe.u32(0x004e5170 + i(0) * 4);
    const count = pe.i16(e + 0x20);
    this.model = pe.i16(e + 0x20 + count * 2);
    this.hp = count;
    this.screenR = pe.f32(e + 4);
    this.hitR = pe.f32(e + 8);
    this.shape = [pe.f32(e + 12), pe.f32(e + 16), pe.f32(e + 20)];
    this.wordFlags = words ? 0x8000014 : 0;
    this.breakType = pe.i16(e);
    this.breakMotion = pe.i16(e + 2);
    this.breakSound = pe.u32(e + 0x1c);
    this.state = i(4);
    this.pos = [f(12), f(16), f(20)];
    this.spin = [i(24), i(28), i(32)];
    this.vel = [f(36), f(40), f(44)];
    this.holder = holder;
    this.victim = victim;
  }

  /** FUN_004304b0(holder, −4): the grip in view space — midpoint, angles a (y), b (z), roll (x). */
  private grip(w: World): { mid: Vec3; a: number; b: number; roll: number } | undefined {
    const J4 = this.holder.rig.joints[4]?.matrix, J7 = this.holder.rig.joints[7]?.matrix;
    if (!J4 || !J7) return undefined;
    const V4 = mul(J4, w.view), V7 = mul(J7, w.view);
    const p1 = transformPoint(V4, [0, -4, 0]), p2 = transformPoint(V7, [0, -4, 0]);
    const [a, b] = xAxisAngles(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
    const into = rotateYLocal(rotateZLocal(identity(), -b), -a);
    const up = (V: Mat4) => {
      const R = new Float32Array(V);
      R[12] = R[13] = R[14] = 0;
      return transformDir(mul(R, into), [0, 1, 0]);
    };
    const u1 = up(V4), u2 = up(V7);
    const a2 = toAngle(Math.atan2(u2[2], u2[1])) & 0xffff;
    const a1 = toAngle(Math.atan2(u1[2], u1[1]));
    const roll = s16(Math.trunc(s16(-a1 - a2) / 2) + 0x8000 + s16(a2));
    const mid: Vec3 = [f32((p1[0] + p2[0]) * 0.5), f32((p1[1] + p2[1]) * 0.5), f32((p1[2] + p2[2]) * 0.5)];
    return { mid, a, b, roll };
  }

  /** The item's world matrix from position and angles (rotZ · rotY · rotX). */
  private worldMatrix(): Mat4 {
    const p = this.pos, r = this.angles;
    return rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), p[0], p[1], p[2]), r[2]), r[1]), r[0]);
  }

  /** The word typed (FUN_004b32f0): a hit by `player`. */
  wordDone(_w: World, player: number) {
    if (this.hp > 0) this.hp--;
    this.flags = ((this.flags & ~6) | 8 | (player === 0 ? 2 : 4)) >>> 0;
  }

  private freeSlot(w: World) {
    if (this.player >= 0) w.attackSlots[this.player] = 0;
    this.player = -1;
  }

  update(w: World) {
    // FUN_0042f970: a word typed or the player's shot (core/shot.ts) — once let go (no flag 0x100) one breaks it
    if (this.flags & 8 && this.state !== 7 && this.state !== 8) {
      const by = this.flags & 6;
      statsOf(w, by === 2 ? 0 : by === 4 ? 1 : w.rand() & 1).shots++;
      this.flags = (this.flags & 0xfffffff1) >>> 0;
      if (!(this.flags & 0x100)) this.hp = 0;
      if (this.hp <= 0) return this.shatter(w);
    }
    if (this.state === 1) return this.held(w);
    if (this.state === 7) return this.breaking(w);
    if (this.state === 8) return this.stay(w);
    for (let k = 0; k < 3; k++) this.pos[k] = f32(this.pos[k]! + this.vel[k]!);
    this.vel[1] = f32(this.vel[1] + this.gravity);
    let landed = false;
    if (this.state === 5 || this.state === 6) {
      // FUN_004313c0 / FUN_00432390: turned about the axis, then rolled about its own length
      const m = rotateXLocal(aboutAxis(this.turned(), this.axis, this.spin[2]), this.spin[0]);
      this.angles = anglesFromMatrix(m);
      landed = this.bounce(w);
      if (landed && this.state === 5) w.sound?.(0x1916a9);
    } else if (this.state === 3) this.tumble(w);
    else this.addSpin();
    const world = this.worldMatrix(), view = transformPoint(w.view, this.pos) as Vec3;
    this.items = [{ model: this.model, world }];
    this.anchor = view;
    this.worldAnchor = [...this.pos];
    if (this.state === 3 || this.state === 6) {
      if (!onScreen(view, this.screenR, w.projScale)) this.dead = true;
      return;
    }
    this.inFight(w);
    if (view[2] >= -15) return this.strike(w, mul(world, w.view), view[0]);
    if (landed && view[2] >= -40) this.aimBounce(w, view);
  }

  /** FUN_004205d0: in the fight, so the camera follows it. */
  private inFight(w: World) {
    w.active++;
    w.aims?.push({ pos: [...this.pos], aim: [...this.pos], slot: this.player });
  }

  private addSpin() {
    this.angles = [s16(this.angles[0] + this.spin[0]), s16(this.angles[1] + this.spin[1]), s16(this.angles[2] + this.spin[2])];
  }

  /** Its angles as a matrix, and the inverse. */
  private turned(): Mat4 {
    const r = this.angles;
    return rotateXLocal(rotateYLocal(rotateZLocal(identity(), r[2]), r[1]), r[0]);
  }
  private unturned(): Mat4 {
    const r = this.angles;
    return rotateZLocal(rotateYLocal(rotateXLocal(identity(), -r[0]), -r[1]), -r[2]);
  }

  /** FUN_00430b40 and the rest of FUN_004308d0: against the civilian; the turn is about the point of contact. */
  private tumble(w: World) {
    let c: Vec3 = [0, 0, 0];
    const J = this.victim?.rig?.joints[2]?.matrix;
    if (J && this.victim) {
      const C = transformPoint(J, VICTIM_CENTRE) as Vec3, V = this.pos;
      const P: Vec3 = [V[0] - this.vel[0], V[1] - (this.vel[1] - this.gravity), V[2] - this.vel[2]];
      const r = VICTIM_RADIUS + this.hitR;
      const S = Math.hypot(V[0] - C[0], V[1] - C[1], V[2] - C[2]) < r ? nearestOnSphere(C, r, V, P) : undefined;
      if (S) {
        this.pos = [f32(S[0]), f32(S[1]), f32(S[2])];
        const n: Vec3 = [C[0] - S[0], C[1] - S[1], C[2] - S[2]];
        const [p, y] = zAxisAngles(n[0], n[1], n[2]);
        const l = transformDir(rotateYLocal(rotateXLocal(identity(), -p), -y), this.vel);
        this.vel = transformDir(rotateXLocal(rotateYLocal(identity(), y), p), [l[0] * f32(0.8), l[1] * f32(0.8), l[2] * f32(0.7)]) as Vec3;
        const F = this.unturned(), old = this.angles;
        const about = transformDir(F, cross(transformDir(F, [1, 0, 0]) as Vec3, transformDir(F, n) as Vec3)) as Vec3;
        const to = anglesFromMatrix(aboutAxis(this.turned(), about, 0x200));
        this.spin = [to[0] - old[0], to[1] - old[1], to[2] - old[2]];
        const a = this.hitR / r, b = VICTIM_RADIUS / r;
        c = transformDir(F, [0, 1, 2].map((k) => a * C[k]! + b * S[k]! - this.pos[k]!)) as Vec3;
        if (!(this.victim.flags & 0x4000000)) {
          this.victim.flags = (this.victim.flags | 0x4000000) >>> 0;
          w.sound?.(0x1d16a9);
        }
      }
    }
    const q = transformPoint(this.worldMatrix(), c);
    this.addSpin();
    this.pos = transformPoint(at(this.turned(), q), [-c[0], -c[1], -c[2]]) as Vec3;
  }

  /**
   * FUN_00431890: the barrel against the floor under it (the floor's slope too): its lowest point — the middle or an
   * end's rim — is put on the floor, the speed ×0.895 along it and ×−0.3 off it, the spin damped; landing on an end it
   * turns by that end's own speed, else towards lying flat; and it rolls on. True when it touches.
   */
  private bounce(w: World): boolean {
    const [rMid, rEnd, half] = this.shape, p = this.pos;
    let floor = w.floorHit?.(p[0], f32(p[1] + 100), p[2]) ?? { y: w.defaultFloor ?? 0, material: 0 };
    if (floor.material === 5 || floor.material === 0x37) floor = { y: w.defaultFloor ?? 0, material: 0 };
    const M = this.worldMatrix(), M2 = aboutAxis(M, this.axis, this.spin[2]);
    const e1 = transformPoint(M, [half, 0, 0]), e2 = transformPoint(M, [-half, 0, 0]);
    const minus = (a: readonly number[], b: readonly number[]): Vec3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!];
    const v1 = minus(transformPoint(M2, [half, 0, 0]), e1), v2 = minus(transformPoint(M2, [-half, 0, 0]), e2);
    let L = translateLocal(identity(), p[0], floor.y, p[2]);
    const n = floor.normal;
    if (floor.material !== 0 && n) L = rotateXLocal(rotateYLocal(L, toAngle(Math.atan2(n[0], n[2]))), angleBetween(n, [0, 1, 0]));
    const inv = invert(L);
    const l1 = transformPoint(inv, e1), l2 = transformPoint(inv, e2);
    const [a, b] = xAxisAngles(l1[0]! - l2[0]!, l1[1]! - l2[1]!, l1[2]! - l2[2]!);
    const N = rotateZLocal(rotateYLocal(identity(), a), b);
    const under = (q: readonly number[], r: number) => transformPoint(at(N, q), [0, -r, 0]) as Vec3;
    const mid = under(transformPoint(inv, p), rMid), end1 = under(l1, rEnd), end2 = under(l2, rEnd);
    let low = mid, end = 0, endV: Vec3 = [0, 0, 0];
    if (end2[1] <= end1[1]) {
      if (end2[1] < mid[1]) [low, end, endV] = [end2, -half, v2];
    } else if (end1[1] < mid[1]) [low, end, endV] = [end1, half, v1];
    if (low[1] > 0) return false;

    this.pos = transformPoint(at(L, p), [0, -low[1], 0]) as Vec3;
    const v = transformDir(inv, this.vel) as Vec3;
    v[0] -= v[0] * f32(0.105);
    v[2] -= v[2] * f32(0.105);
    v[1] *= f32(-0.3);
    this.vel = transformDir(L, v) as Vec3;
    if (Math.abs(this.vel[1]) < f32(0.02)) this.vel[1] = 0;
    this.spin[0] = Math.trunc(this.spin[0] * f32(0.99));
    if (end === 0) this.spin[2] = Math.trunc(this.spin[2] * f32(0.85));
    else {
      const u = transformDir(inv, endV) as Vec3;
      if (u[1] < 0) u[1] *= f32(-0.3);
      const o = transformDir(this.unturned(), [u[0] + v[0], u[1] + v[1], u[2] + v[2]]);
      this.axis = [0, -(o[2]! * end), o[1]! * end];
      this.spin[2] = Math.trunc(toAngle(Math.atan2(Math.hypot(o[1]!, o[2]!), half)) * f32(0.975));
    }
    if (end1[1] > 0 || end2[1] > 0) {
      // not lying on both ends: it goes on tipping over its lowest point
      const U = transformDir(this.unturned(), [0, 1, 0]) as Vec3;
      const r = transformDir(this.unturned(), minus(this.pos, transformPoint(L, low))) as Vec3;
      const off = angleBetween(U, r);
      if (off > 0x100) {
        const by = Math.trunc(off / 256);
        const Q = aboutAxis(aboutAxis(identity(), this.axis, this.spin[2]), cross(U, r), end === 0 ? -by : by);
        const x = transformDir(Q, [1, 0, 0]);
        this.axis = [0, -x[2]!, x[1]!];
        this.spin[2] = angleBetween([1, 0, 0], x);
      }
    }
    const roll = f32((Math.cos(b * RAD) * this.spin[0] * (end === 0 ? rMid : rEnd)) / 32768);
    const d = transformDir(rotateZLocal(rotateYLocal(L, a), b), [0, 0, roll]);
    this.pos = [f32(this.pos[0] + d[0]!), f32(this.pos[1] + d[1]!), f32(this.pos[2] + d[2]!)];
    return true;
  }

  /** FUN_004313c0: a bounce within 40 of the camera goes up so that it comes down on the player. */
  private aimBounce(w: World, view: Vec3) {
    const z = transformDir(invert(w.view), [0, 0, 1]);
    const [p, y] = zAxisAngles(z[0]!, z[1]!, z[2]!);
    const s = Math.sin(p * RAD), c = Math.cos(p * RAD);
    const h = Math.sin(y * RAD) * this.vel[0] + Math.cos(y * RAD) * this.vel[2];
    const t = (-view[1] * s + (-15 - view[2]) * c) / h;
    if (Number.isFinite(t) && t !== 0) this.vel[1] = f32((-view[1] / t - h * s) / c - t * this.gravity * 0.5);
  }

  /** At the player: it hits for 7 and stays in front of them (FUN_00431760). */
  private strike(w: World, view: Mat4, x: number) {
    if (this.state === 5) this.player = playerCount(w) === 2 ? (x >= 0 ? 1 : 0) : Math.max(0, playersIn(w));
    this.stuck = view;
    this.stuckFor = 90;
    this.state = 8;
    w.hitPlayer(this.player, 1, 7);
    if (this.player >= 0) w.attackSlots[this.player] = 1;
  }

  private stay(w: World) {
    if (this.stuckFor-- === 0) {
      this.freeSlot(w);
      this.dead = true;
      return;
    }
    this.wordFlags &= ~0x200;
    this.items = [];
    if (this.stuckFor < 61 && this.stuckFor % 2 === 0) return;
    const world = mul(this.stuck, invert(w.view));
    this.pos = transformPoint(world, [0, 0, 0]) as Vec3;
    this.items = [{ model: this.model, world }];
    this.inFight(w);
  }

  /** State 1 (FUN_0042fdc0): in the holder's hands. */
  private held(w: World) {
    const g = this.grip(w);
    if (!g) {
      this.items = [];
      return;
    }
    let m = translateLocal(identity(), g.mid[0], g.mid[1], g.mid[2]);
    m = rotateXLocal(rotateZLocal(rotateYLocal(m, g.a), g.b), g.roll);
    m = translateLocal(m, this.pos[0], this.pos[1], this.pos[2]);
    m = rotateYLocal(rotateZLocal(rotateXLocal(m, this.angles[0]), this.angles[2]), this.angles[1]);
    const world = mul(m, invert(w.view));
    this.items = [{ model: this.model, world }];
    const p = transformPoint(world, [0, 0, 0]) as Vec3, v = transformPoint(w.view, p) as Vec3;
    this.anchor = v;
    this.worldAnchor = p;
    if (this.holder.flags & 0x4000000) this.drop(w, world);
    else if (this.mode !== 10) this.letGo(w, world);
    // the word shows while it is on the screen
    if (this.wordFlags) this.wordFlags = (onScreen(v, this.screenR, w.projScale) ? this.wordFlags | 0x200 : this.wordFlags & ~0x200) >>> 0;
  }

  /**
   * FUN_00430180: let go, at its world place — modes 3 and 5 with the throw velocity turned by the holder's angles; mode 4
   * to 15 in front of the camera (3 to the player's side with two in the game) in vel[0] frames, falling vel[1] a frame.
   */
  private letGo(w: World, world: Mat4) {
    this.flags &= ~0x100;
    this.pos = transformPoint(world, [0, 0, 0]);
    this.angles = anglesFromMatrix(world);
    this.state = this.mode;
    if (this.mode === 4) {
      const [n, g] = this.vel;
      const t = transformPoint(invert(w.view), [gameCount(w) === 1 ? 0 : (this.player * 2 - 1) * 3, 0, -15]);
      const d = [t[0]! - this.pos[0], t[1]! - this.pos[1], t[2]! - this.pos[2]];
      this.gravity = g;
      this.vel = [f32(d[0]! / n), f32(d[1]! / n - n * g * 0.5), f32(d[2]! / n)];
      return;
    }
    const h = this.holder.place.angles;
    const R = rotateYLocal(rotateZLocal(rotateXLocal(identity(), h[0]), h[2]), h[1]);
    this.vel = transformDir(R, this.vel);
  }

  /** FUN_0042ff30: the holder died — drop it, falling 0.15 a frame ahead (or back), spinning slowly. */
  private drop(w: World, world: Mat4) {
    this.freeSlot(w);
    this.flags &= ~0x100;
    this.pos = transformPoint(world, [0, 0, 0]);
    this.angles = anglesFromMatrix(world);
    const h = this.holder.place.angles;
    const R = rotateYLocal(rotateZLocal(rotateXLocal(identity(), h[0]), h[2]), h[1]);
    const ahead = !(this.holder.flags & 0x1000000);
    this.vel = transformDir(R, [0, 0, ahead ? 0.15 : -0.15]);
    this.spin = [ahead ? -0x200 : 0x200, 0, ahead ? -0x100 : 0x100];
    this.state = 6;
  }

  /** FUN_0042f970: hp 0 → break into the prop (facing like the camera's x axis), with the kind's sound. */
  private shatter(w: World) {
    this.hp = 0;
    this.freeSlot(w);
    w.sound?.(this.breakSound);
    this.wordFlags &= ~0x200;
    if (this.state === 1) this.pos = [...(this.worldAnchor ?? this.pos)];
    this.flags &= ~0x100;
    const cam = invert(w.view);
    const x = transformDir(cam, [1, 0, 0]);
    const [a, b] = xAxisAngles(x[0], x[1], x[2]);
    this.angles = [0, a, b];
    this.breakFrame = 0;
    this.state = 7;
    this.breaking(w);
  }

  /** FUN_004324f0: the break-apart prop until its motion ends. */
  private breaking(w: World) {
    const m = w.motions.prop?.(this.breakMotion, this.breakType);
    if (!m) {
      this.items = [];
      if (++this.breakFrame >= w.motions.frames(this.breakMotion) - 1) this.dead = true;
      return;
    }
    if (this.angles[2] !== 0) this.angles[2] = Math.trunc(this.angles[2] / 2);
    const p = this.pos;
    this.breakWorld = rotateZLocal(rotateYLocal(translateLocal(identity(), p[0], p[1], p[2]), this.angles[1]), this.angles[2]);
    this.items = poseProp(m, m.wrapFrame(this.breakFrame), this.breakWorld, this.breakFrame - 1, () => w.rand())
      .filter((n) => n.node.model > 0)
      .map((n) => ({ model: n.node.model, world: n.matrix }));
    if (++this.breakFrame >= w.motions.frames(this.breakMotion) - 1) this.dead = true;
  }

  /** FUN_0040f8c0 (held, flying, dropped): its position, radius = the kind's screen radius. */
  shotTargets(w: World): ShotTarget[] {
    const m = this.items[0]?.world;
    if (this.state >= 7 || this.dead || !m) return [];
    return [{ view: transformPoint(w.view, [m[12]!, m[13]!, m[14]!]) as Vec3, radius: this.screenR, obj: this }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_00433380: where the way from V back to P meets the sphere, the nearest to P. */
function nearestOnSphere(C: Vec3, r: number, V: Vec3, P: Vec3): Vec3 | undefined {
  const d: Vec3 = [P[0] - V[0], P[1] - V[1], P[2] - V[2]], len = Math.hypot(...d);
  if (!len) return undefined;
  const u = d.map((x) => x / len), o = [V[0] - C[0], V[1] - C[1], V[2] - C[2]];
  const b = o[0]! * u[0]! + o[1]! * u[1]! + o[2]! * u[2]!, q = b * b - (o[0]! ** 2 + o[1]! ** 2 + o[2]! ** 2 - r * r);
  if (q < 0) return undefined;
  const t = [-b - Math.sqrt(q), -b + Math.sqrt(q)].sort((x, y) => Math.abs(x - len) - Math.abs(y - len))[0]!;
  return [V[0] + u[0]! * t, V[1] + u[1]! * t, V[2] + u[2]! * t];
}

/** The civilian's joint-2 model sphere (block 6's woman, hito_gal2 #5: centre (0.01, −0.36, 0.65), r 1.24). */
const VICTIM_CENTRE: Vec3 = [0.01, -0.36, 0.65];
const VICTIM_RADIUS = 1.24;
