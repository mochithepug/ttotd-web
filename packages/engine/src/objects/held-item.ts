/**
 * An item a zombie holds in both hands and throws (task `FUN_0042fcd0`, made by behaviour 37 — `FUN_0044aaf0`).
 * Stage 1 block 6: the zombie on the ledge drops a box on the woman below. Its data is the zombie's raw list:
 *   i32 +0 kind (@004e5170: {i16 prop type, i16 prop motion} to break into, f32 screen radius, f32 hit radius,
 *   i16 count + models at +0x20}), i32 +4 first state (@005a1ce0; 1 = held), f32 +12..20 position in the grip,
 *   i32 +24..32 spin per frame (x y z), f32 +36..44 throw velocity (in the zombie's frame).
 * States (@005a1ce0[n]):
 *   1 `FUN_0042fdc0` held: at the grip (`FUN_004304b0`: between joints 4 and 7, 4 below each, x along them);
 *     when the zombie sets the mode (its list +8, at the throw frame) → `FUN_00430180` lets go: mode 3 = the
 *     throw velocity turned by the zombie's angles; when the zombie dies → `FUN_0042ff30` drops it (0.15 a frame
 *     ahead or back, a slow spin; no longer harmful).
 *   3 `FUN_004308d0` flying: pos += vel, gravity −0.0272, spin; hits the civilian (`FUN_00430b40`: within her
 *     joint-2 sphere + the hit radius) → her dead flag; off the screen (FUN_00433140) → gone.
 *   Flag 8 from the player's shot (core/shot.ts; held: flag 0x100 keeps it whole) `FUN_0042f970`: hp 0 → it breaks
 *   (the port also breaks it on reaching the floor, which the exe does not do — see the doubts) into its
 *     prop (`FUN_004324f0`: prop type / motion from the kind, until the motion ends), the zombie sees hp < 1.
 * In Stage 1 (DAT_00a10c08 = 0) the item gets no word box and no attack slot.
 * Not ported: modes 4 (thrown at the player) and 5, the tumble about the contact point after hitting her (state
 * +0x20, spin about n × x), sounds, the civilian's state +0x4c cleared on a break, the collision pass itself (props
 * with collision: the floor under the woman in block 6 is not in the area mesh, so the box falls past it).
 */
import { identity, invert, mul, rotateXLocal, rotateYLocal, rotateZLocal, transformDir, transformPoint, translateLocal, type Mat4, type PeImage, poseProp } from '@ttotd/formats';
import { anglesFromMatrix, toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { CharacterRig } from '../core/rig.ts';
import type { ShotTarget } from '../core/shot.ts';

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

export class HeldItem implements GameObject {
  /** 1 held, 3 flying, 6 dropped, 7 breaking (the exe's task functions). */
  state: number;
  /** +0x11c: 0 once broken (the holder's behaviour 37 watches it). */
  hp: number;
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
  private readonly screenR: number;
  private readonly hitR: number;
  private readonly breakType: number;
  private readonly breakMotion: number;
  /** @004e5170[kind] +0x1c: the sound when a shot breaks it. */
  private readonly breakSound: number;
  private breakFrame = 0;
  private breakWorld: Mat4 = identity();
  private items: DrawItem[] = [];

  constructor(pe: PeImage, holder: ItemHolder, victim: ItemVictim | undefined, list: DataView) {
    const i = (o: number) => list.getInt32(o, true), f = (o: number) => list.getFloat32(o, true);
    const e = pe.u32(0x004e5170 + i(0) * 4);
    const count = pe.i16(e + 0x20);
    this.model = pe.i16(e + 0x20 + count * 2);
    this.hp = count;
    this.screenR = pe.f32(e + 4);
    this.hitR = pe.f32(e + 8);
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

  update(w: World) {
    // FUN_0042f970: hit by the player's shot (core/shot.ts) — once let go (no flag 0x100) it breaks
    if (this.flags & 8 && this.state !== 7) {
      this.flags = (this.flags & 0xfffffff1) >>> 0;
      if (!(this.flags & 0x100)) {
        w.sound?.(this.breakSound); // FUN_0042f970: the kind's sound (@004e5170[kind] +0x1c) as the shot breaks it
        return this.hitFloor(w, -Infinity);
      }
    }
    if (this.state === 1) return this.held(w);
    if (this.state === 7) return this.breaking(w);
    // flying (3, FUN_004308d0) or dropped (6, FUN_00432390)
    const prevY = this.pos[1];
    for (let k = 0; k < 3; k++) this.pos[k] = f32(this.pos[k]! + this.vel[k]!);
    this.vel[1] = f32(this.vel[1] + GRAVITY);
    const view = transformPoint(w.view, this.pos);
    if (this.state === 3 && this.victim && !(this.victim.flags & 0x4000000)) {
      const J = this.victim.rig?.joints[2]?.matrix;
      if (J) {
        const c = transformPoint(w.view, transformPoint(J, VICTIM_CENTRE));
        if (Math.hypot(view[0] - c[0], view[1] - c[1], view[2] - c[2]) < VICTIM_RADIUS + this.hitR) {
          this.victim.flags = (this.victim.flags | 0x4000000) >>> 0; // + a sound (0x1d16a9)
          // FUN_00430b40's bounce: velocity ×0.8 along her surface, ×0.7 along the contact normal (the tumble about
          // the contact point, state +0x20 / spin, is not ported)
          const cw = transformPoint(J, VICTIM_CENTRE);
          const n = [this.pos[0] - cw[0], this.pos[1] - cw[1], this.pos[2] - cw[2]], len = Math.hypot(...n) || 1;
          const u = n.map((x) => x / len), dot = this.vel[0] * u[0]! + this.vel[1] * u[1]! + this.vel[2] * u[2]!;
          this.vel = [0, 1, 2].map((k) => f32((this.vel[k]! - dot * u[k]!) * 0.8 + dot * u[k]! * f32(0.7))) as Vec3;
        }
      }
    }
    this.angles = [s16(this.angles[0] + this.spin[0]), s16(this.angles[1] + this.spin[1]), s16(this.angles[2] + this.spin[2])];
    this.items = [{ model: this.model, world: this.worldMatrix() }];
    if (!onScreen(view, this.screenR, w.projScale)) {
      this.dead = true;
      return;
    }
    // the collision pass's flag 8 (FUN_0040f8c0 → the collision list): here the floor under it
    const floor = w.floorAt?.(this.pos[0], prevY, this.pos[2]) ?? -Infinity;
    if (this.pos[1] - this.hitR <= floor && this.vel[1] < 0) this.hitFloor(w, floor);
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
    if (this.holder.flags & 0x4000000) this.drop(world);
    else if (this.mode !== 10) this.letGo(world);
  }

  /** FUN_00430180: let go — at its world place; mode 3: the throw velocity turned by the holder's angles. */
  private letGo(world: Mat4) {
    this.flags &= ~0x100;
    this.pos = transformPoint(world, [0, 0, 0]);
    this.angles = anglesFromMatrix(world);
    const h = this.holder.place.angles;
    const R = rotateYLocal(rotateZLocal(rotateXLocal(identity(), h[0]), h[2]), h[1]);
    this.vel = transformDir(R, this.vel);
    this.state = 3; // modes 4 / 5 (at the player / thrown along) are not in Stage 1
  }

  /** FUN_0042ff30: the holder died — drop it, falling 0.15 a frame ahead (or back), spinning slowly. */
  private drop(world: Mat4) {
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

  /** FUN_0042f970 with flag 8: hp 0 → break into the prop (facing like the camera's x axis). */
  private hitFloor(w: World, floor: number) {
    this.hp = 0;
    this.pos[1] = Math.max(this.pos[1], floor);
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
    if (this.state === 7 || this.dead || !m) return [];
    return [{ view: transformPoint(w.view, [m[12]!, m[13]!, m[14]!]) as Vec3, radius: this.screenR, obj: this }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** The civilian's joint-2 model sphere (block 6's woman, hito_gal2 #5: centre (0.01, −0.36, 0.65), r 1.24). */
const VICTIM_CENTRE: Vec3 = [0.01, -0.36, 0.65];
const VICTIM_RADIUS = 1.24;
