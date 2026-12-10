/**
 * Type 0x13 sub-behaviour 9 (`FUN_00432660`, @005a1ce0[9]) — Drill mode's Reflex 3 "Coin Keeper" (block 0x13): the coin
 * (model 0x10f0 at ×5, drawn by the placed model's task: T(pos) · its rotation · S(5)).
 *
 * Set-up (state 0): radius 3; the yaw from the eye to it kept; two bounds at its depth, view x ∓ tan(22.5°) · z
 * (@004e51e8) taken back to the world; a spin about a random view-space axis (rand % 101 − 50 each of x / y) of 0xc00
 * a frame; a sideways speed (rand % 201 − 100) · 0.001 in view x, up 1.2.
 * State 1: at GO (DAT_00a397b1) gravity −0.0272, the box (word flags 0x20000a04: always shown, 64 px below, a word is a
 * hit), the hits 0 and the clock's step: 0.3 + 0.015 a frame of motion.
 * State 2: typed (+0x34 & 8) — a new word budget by the hits (100 / 200 / 300 / 400 at 10 / 40 / 80), the hit point
 * (the player's cursor at the coin's depth) against its centre: the spin about (dy, −dx) by √(dx² + dy²) · 4096 / 3;
 * sideways dx / 6 ± 0.01 (or ±0.1 back when it has turned more than 0x1000 from where it started), up 1.2; where that
 * throw would land past 0x1000 to a side, the speed is set to reach that side's bound instead; 0x1116a9; the hits + 1
 * (the step 0.01 / 0.008 / 0.004 / 0.002 from 10 / 15 / 20 / 25, added to the clock's speed each hit). Every frame
 * the spin (at most 0x1000), position += speed · step, the fall speed += gravity · step (at least −1.8); at the floor
 * (DAT_00a3b80c) the drill fails (DAT_00a11130 = 1), the word is taken and 20 frames later it is gone. The frames in
 * the air on the drill's clock (FUN_004a9880 → FUN_004a98a0(0, …)).
 */
import { identity, invert, mul, rotateAxisLocal, rotateXLocal, rotateYLocal, rotateZLocal, scaling, transformDir, transformPoint, translation, type Mat4, type SpawnRecord } from '@ttotd/formats';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]);
  return l === 0 ? [0, 0, 0] : [f32(v[0] / l), f32(v[1] / l), f32(v[2] / l)];
}

export class DrillCoin implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0x20000404;
  hp: number;
  flags = 1;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  /** The frames in the air (piVar8[0xb]), shown on the drill's clock. */
  air = 0;
  private readonly model: number;
  private readonly scale: number;
  private pos: Vec3;
  private rot: Mat4;
  private vel: Vec3 = [0, 0, 0];
  private gravity = 0;
  private state = 0;
  private spin = 0;
  private axis: Vec3 = [0, 1, 0];
  private yaw0 = 0;
  private left: Vec3 = [0, 0, 0];
  private right: Vec3 = [0, 0, 0];
  private hits = 0;
  private step = 0.015;
  private speed = 0.3;
  private end = 0;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord) {
    const t = rec.tail!;
    const d = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.model = d.getInt16(0, true) & 0xffff;
    this.scale = d.getFloat32(12, true);
    this.hp = rec.hp;
    this.pos = [...rec.pos!] as Vec3;
    const a = rec.angles ?? [0, 0, 0];
    this.rot = rotateYLocal(rotateZLocal(rotateXLocal(identity(), a[0]!), a[2]!), a[1]!);
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  private yawFromEye(w: World, p: Vec3): number {
    const e = w.eye;
    return toAngle(Math.atan2(p[0] - e[0]!, p[2] - e[2]!));
  }

  update(w: World) {
    const inv = invert(w.view);
    const dirToWorld = (v: Vec3) => transformDir(inv, v) as Vec3;
    if (this.state === 0) {
      this.yaw0 = this.yawFromEye(w, this.pos);
      const v = transformPoint(w.view, this.pos);
      const k = f32(Math.tan(0.39269908169872414) * v[2]!);
      this.left = transformPoint(inv, [f32(v[0]! - k), v[1]!, v[2]!]) as Vec3;
      this.right = transformPoint(inv, [f32(v[0]! + k), v[1]!, v[2]!]) as Vec3;
      this.axis = normalize(dirToWorld([(w.rand() % 0x65) - 0x32, (w.rand() % 0x65) - 0x32, 0]));
      this.spin = 0xc00;
      const s = dirToWorld([f32(((w.rand() % 0xc9) - 100) * f32(0.001)), 0, 0]);
      this.vel = [s[0], f32(1.2), s[2]];
      this.state = 1;
    }
    if (this.state === 1 && w.flags[0xf1]) {
      this.flags = (this.flags & ~0xe) >>> 0;
      this.gravity = f32(-0.027222);
      this.state = 2;
      this.wordFlags = 0x20000a04;
      [this.hits, this.speed, this.step] = [0, f32(0.3), f32(0.015)];
    }
    if (this.state === 2) this.fly(w, dirToWorld);
    else if (this.state === 4 && --this.end === 0) {
      this.dead = true;
      this.items = [];
      return;
    }
    w.coinAir = this.air;
    // +0x100 = its position, FUN_004205d0: the fight camera's aim point (camera 0x21 [4] follows it)
    w.active++;
    w.aims?.push({ pos: [...this.pos], aim: [...this.pos], slot: -1 });
    this.worldAnchor = [...this.pos];
    this.anchor = transformPoint(w.view, this.pos) as Vec3;
    // S · R · T (row vectors: the scale, its rotation, then its place)
    const world = mul(mul(scaling(this.scale, this.scale, this.scale), this.rot), translation(...this.pos));
    this.items = [{ model: this.model, world }];
  }

  /** State 2 (`FUN_00432660` case 2). */
  private fly(w: World, dirToWorld: (v: Vec3) => Vec3) {
    if (this.flags & 8) {
      const v = transformPoint(w.view, this.pos);
      let k = f32(w.projScale / v[2]!);
      if (k < 0) k = -k;
      const hb = this.hits;
      w.words?.setup(0, hb < 10 ? 100 : hb < 0x28 ? 200 : hb > 0x4f ? 400 : 300, true);
      const p = (this.flags & 2) === 0 ? 1 : 0;
      const c = w.cursors?.[p] ?? { x: f32(f32(w.projScale * v[0]!) / -v[2]!), y: f32(f32(w.projScale * v[1]!) / -v[2]!) };
      const dx = f32(v[0]! - f32(c.x / k)), dy = f32(v[1]! - f32(c.y / k));
      // the spin: about (dy, −dx) by |d| · 4096 / 3 (a running spin: here the two turns added as rates — doubt)
      const a = normalize(dirToWorld([dy, -dx, 0]));
      const n = Math.trunc(f32(f32(Math.hypot(dx, dy) * 4096) / 3));
      if (this.spin === 0) [this.axis, this.spin] = [a, n];
      else {
        const s: Vec3 = [this.axis[0] * this.spin + a[0] * n, this.axis[1] * this.spin + a[1] * n, this.axis[2] * this.spin + a[2] * n];
        this.spin = Math.trunc(Math.hypot(s[0], s[1], s[2]));
        this.axis = normalize(s);
      }
      const turn = ((this.yawFromEye(w, this.pos) - this.yaw0) << 16) >> 16;
      let side: number;
      if (turn < -0x1000 && dx > 0) side = -0.1;
      else if (turn > 0x1000 && dx < 0) side = 0.1;
      else side = f32(f32(dx * f32(0.16666667)) + f32(((w.rand() % 3) - 1) * f32(0.01)));
      const s = dirToWorld([side, 0, 0]);
      this.vel = [s[0], f32(1.2), s[2]];
      // where the throw lands (time −2 · 1.2 / g): past 0x1000 to a side → towards that side's bound
      const T = f32(f32(f32(1.2) / this.gravity) * -2);
      const land: Vec3 = [f32(f32(T * s[0]) + this.pos[0]), this.pos[1], f32(f32(T * s[2]) + this.pos[2])];
      const t2 = ((this.yawFromEye(w, land) - this.yaw0) << 16) >> 16;
      if (side <= 0 && t2 > 0x1000) this.vel = [f32((this.right[0] - this.pos[0]) / T), f32(1.2), f32((this.right[2] - this.pos[2]) / T)];
      else if (side > 0 && t2 < -0x1000) this.vel = [f32((this.left[0] - this.pos[0]) / T), f32(1.2), f32((this.left[2] - this.pos[2]) / T)];
      w.sound?.(0x1116a9);
      this.flags = (this.flags & ~0xe) >>> 0;
      this.hits++;
      if (this.hits === 10) this.step = f32(0.01);
      else if (this.hits === 0xf) this.step = f32(0.008);
      else if (this.hits === 0x14) this.step = f32(0.004);
      else if (this.hits === 0x19) this.step = f32(0.002);
      this.speed = f32(this.step + this.speed);
    }
    if (this.spin !== 0) {
      if (this.spin > 0x1000) this.spin = 0x1000;
      this.rot = mul(this.rot, rotateAxisLocal(identity(), this.axis, this.spin)); // about the world axis
    }
    const dt = f32(this.step + this.speed);
    this.pos = [f32(f32(dt * this.vel[0]) + this.pos[0]), f32(f32(dt * this.vel[1]) + this.pos[1]), f32(f32(dt * this.vel[2]) + this.pos[2])];
    this.vel[1] = f32(f32(dt * this.gravity) + this.vel[1]);
    if (this.vel[1] < f32(-1.8)) this.vel[1] = f32(-1.8);
    if (this.pos[1] <= (w.defaultFloor ?? 0)) {
      w.drillFail = 1;
      this.end = 0x14;
      this.state = 4;
      this.wordFlags = ((this.wordFlags & ~0x200) | 0x400) >>> 0;
      this.dropWord = true;
    }
    this.air++;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
