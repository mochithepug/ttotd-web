/**
 * Type 0x21 — a zombie riding a motorbike in Stage 2's opening chase (set-up `FUN_004407a0`, play modes; the mode-3
 * branch `FUN_004415e0` is not ported). Word flags 4 (@005a2848): a finished word is a hit, and any hit ends it
 * (`FUN_00440aa0` sets hp 0). Its set-up puts hp (+0x11c) at 3, motion 0x41f from frame rand % 10, root motion off,
 * counts it as an enemy (DAT_00a39546 / DAT_00a3ba4a) and starts the bike (`FUN_004411b0(0)`).
 *
 * Riding in (`FUN_00440990`): on object path @004f1104[+0x1354] at the camera time; until camera time 50 the rider is
 * moved by its yaw · (0, −t, −t) (`(float)_DAT_004f11d0 − t`, the constant 0); after camera time 189 (or a skipped
 * scene) +0x1354 = 1 and it is in play (`FUN_00440aa0`): on the path, the per-frame path movement kept (+0x13d0), its
 * shot spheres registered (FUN_0040f8c0) and its box anchored at joint 1. On camera path 0x49 its word is shown
 * always from camera time 100 (word flag 0x200) and dropped at 220 (flag 0x100); from 290 it rides on out of play
 * (`FUN_00440e20`, gone at 385). Flag 0 (DAT_00a396c0) removes it.
 * The hit (+0x34 & 8): the voice (`FUN_00437ab0(0)`), the burst at joint 1 (`FUN_00411ab0`). The death: the voice
 * (`FUN_00437ab0(1)`), rotation order 2 (`FUN_0040bf40` keeps the pose), motion 0x405 from frame 15; it keeps the
 * path's last movement, easing it to 0 over frames 11–20 (`FUN_00441020`), its height to the default floor
 * (DAT_00a3b80c) and its roll to 0; at the motion's end the pool (`FUN_00412a70`) and 120 frames of sinking
 * (0.04 a frame, `FUN_00440ee0`).
 *
 * The bike (`FUN_004411f0` → `FUN_00441250`): models @004f113c[row] {body, handlebar, front wheel, back wheel}. Row
 * (+0x13f4) is never set for play — task memory (doubt: taken as 0); camera path 0x48 / 0x49 / 0x4a → object path
 * 0x16a / 0x170 / 0x16f at the camera time, the wheels turning 0x1000 a frame. On 0x49 at the path's end (@00598508)
 * row 1 (the wreck) and `FUN_00441340`; on 0x4a the wheels stop after time 79 and at the path's end `FUN_00441340`:
 * the handlebar turned to 0x4000 − yaw of path 0x175 at 100 + n for n < 40. Drawn (`FUN_004413c0`) T · rotZ · rotY ·
 * rotX: the body, T(9.058, 6.368, 8.943) · rotY(handlebar) the handlebar; the wheels under T · rotY · rotX · rotZ(roll
 * clamped to ±0x800 of level) at (0, 3.18, 13.65) / (0, 3.18, −9.48), turned rotX. Gone with flag 0.
 * Not ported: blood and score (FUN_00411df0 / FUN_00484b00 — typing mode counts no points), the kill statistics.
 */
import { identity, lookAngles, rotateXLocal, rotateYLocal, rotateZLocal, transformDir, transformPoint, translateLocal, pathLength, type SpawnRecord } from '@ttotd/formats';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { partView } from '../core/shot.ts';
import { BloodPool } from './blood-pool.ts';
import { impactFlashes, zombieVoice } from './t30-zombie.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** FUN_0040c4c0: (b·m + a·n) / (m + n). */
const ease = (a: number, b: number, m: number, n: number) => f32((m * b + n * a) / (m + n));
/** FUN_0040c520: the angle `a` a step (m / (m + n)) the short way towards `b`. */
function easeAngle(a: number, b: number, m: number, n: number): number {
  const d = (b - a) & 0xffff;
  return d < 0x8000 ? Math.trunc((d * m) / (n + m)) + a : a - Math.trunc(((0x10000 - d) * m) / (n + m));
}

/** FUN_0040bf40: the angles that give rotZ(z)·rotY(y)·rotX(x) in order 2 (rotY, rotX, rotZ). */
function toOrder2(a: Vec3): Vec3 {
  const m = rotateXLocal(rotateYLocal(rotateZLocal(identity(), a[2]), a[1]), a[0]);
  const fwd = transformDir(m, [0, 0, 1]);
  const [pitch, yaw] = lookAngles(fwd[0], fwd[1], fwd[2]);
  const right = transformDir(m, [1, 0, 0]);
  const r = transformDir(rotateYLocal(rotateXLocal(identity(), -pitch), -yaw), right);
  return [pitch, yaw, toAngle(Math.atan2(r[1], r[0]))];
}

/** Type 0x21. */
export class Rider implements GameObject, WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement;
  readonly skeleton: number;
  /** +0x34. */
  flags: number;
  wordFlags = 4;
  hp = 3;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  dead?: boolean;
  /** 0 riding in (FUN_00440990), 1 in play (FUN_00440aa0), 2 riding out (FUN_00440e20), 3 falling, 4 sinking. */
  private stage = 0;
  private sub = 0;
  /** +0x1354: index into @004f1104. */
  private pathIndex = 0;
  private vel: Vec3 = [0, 0, 0];
  private fall = 0;
  private sinkLeft = 0;
  private counted = true;
  private bikeStarted = false;
  private flashes: { part: number; frame: number; scale?: number }[] = [];
  private items: DrawItem[] = [];
  private visible = false;

  constructor(rec: SpawnRecord, w: World) {
    this.skeleton = rec.skeleton;
    this.place = { pos: [...(rec.pos ?? [0, 0, 0])], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[this.skeleton]!, this.skeleton, 0x41f, w.motions, w.skins[this.skeleton]);
    this.rig.rootMotion = false;
    this.rig.counter = w.rand() % 10;
    this.flags = (rec.param | 1) >>> 0;
    w.enemies++;
    w.attackers++;
  }

  /** Word flags 4 (FUN_004b32f0): a finished word is a hit from player `p`. */
  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  hitPartView(w: World) {
    return partView(this.rig, 1, w);
  }

  private pathId(pe: World['pe']) {
    return pe ? pe.i16(0x004f1104 + this.pathIndex * 2) : 0x16a;
  }

  /** FUN_00440f30 / FUN_00440f90: on the path at the camera time (keeping the movement). */
  private follow(w: World, keepVel: boolean) {
    const s = w.path(this.pathId(w.pe), w.camTime);
    if (!s) return;
    if (keepVel) this.vel = [f32(s.pos[0] - this.place.pos[0]), f32(s.pos[1] - this.place.pos[1]), f32(s.pos[2] - this.place.pos[2])];
    this.place.pos = [...s.pos];
    this.place.angles = [...s.angles];
  }

  private leave(w: World) {
    if (!this.counted) return;
    this.counted = false;
    w.enemies--;
    w.attackers--;
  }

  update(w: World) {
    if (!this.bikeStarted) {
      this.bikeStarted = true;
      w.addObject?.(new RiderBike());
    }
    if (w.flags[0] === 1 && this.stage !== 0) {
      if (this.stage === 1) this.leave(w);
      this.dead = true;
      return;
    }
    if (this.stage === 0) this.rideIn(w);
    else if (this.stage === 1) this.inPlay(w);
    else if (this.stage === 2) {
      if (w.camPath === 0x49 && w.camTime === 0x181) {
        this.dead = true;
        return;
      }
      this.follow(w, true);
      this.pose(w);
      this.rig.counter++;
    } else if (this.stage === 3) {
      this.falling(w);
      this.pose(w);
      if (!this.rig.ended) this.rig.counter++;
      else {
        this.sinkLeft = 0x78;
        const a = this.worldAnchor ?? this.place.pos;
        w.addObject?.(new BloodPool([a[0], f32(this.place.pos[1] + f32(0.05)), a[2]], this.place.angles[1]));
        this.stage = 4;
      }
    } else {
      this.place.pos[1] = f32(this.place.pos[1] - f32(0.04));
      this.pose(w);
      if (--this.sinkLeft === 0) this.dead = true;
    }
    this.items = [];
    if (this.visible) this.items.push(...this.rig.draw(), ...this.rig.skinItems());
    this.flashes = impactFlashes(this.flashes, this.rig.joints, w, this.items);
  }

  /** FUN_00440990. */
  private rideIn(w: World) {
    this.follow(w, false);
    if (this.sub === 0) {
      const m = rotateYLocal(translateLocal(identity(), ...this.place.pos), this.place.angles[1]);
      this.place.pos = transformPoint(m, [0, -w.camTime, -w.camTime]) as Vec3;
      if (w.camTime > 0x31) this.sub = 1;
    }
    this.pose(w);
    this.rig.counter++;
    if ((this.sub === 1 && w.camTime > 0xbd) || w.sceneSkipped) {
      this.pathIndex = 1;
      this.stage = 1;
    }
  }

  /** FUN_00440aa0. */
  private inPlay(w: World) {
    if (w.camPath === 0x49) {
      if (w.camTime === 100) this.wordFlags |= 0x200;
      if (w.camTime === 0xdc) {
        this.wordFlags &= ~0x200;
        this.flags = (this.flags | 0x100) >>> 0;
        this.dropWord = true; // FUN_004b3cb0
      }
    }
    if (this.flags & 8) {
      this.hp = 0;
      zombieVoice(w, this.skeleton, 0); // FUN_00437ab0(obj, 0)
      this.flashes.push({ part: 1, frame: 0, scale: 1 }); // FUN_00411ab0(obj, 1)
      this.flags = (this.flags & ~(8 | 2 | 4)) >>> 0;
    }
    if (this.hp > 0) {
      this.follow(w, true);
      this.pose(w);
      this.rig.counter++;
      if (w.camPath !== 0x49 || w.camTime < 0x122) {
        const j = this.rig.joints[1]?.matrix;
        if (j) {
          this.worldAnchor = [j[12]!, j[13]!, j[14]!];
          this.anchor = transformPoint(w.view, this.worldAnchor) as Vec3;
        }
        return;
      }
      // riding on out of play: off the counts, its box gone (FUN_004209e0)
      this.leave(w);
      this.wordFlags |= 0x400;
      this.flags = (this.flags | 0x8000) >>> 0;
      this.stage = 2;
      return;
    }
    // the death
    zombieVoice(w, this.skeleton, 1); // FUN_00437ab0(obj, 1)
    this.place.angles = toOrder2(this.place.angles as Vec3);
    this.rig.order = 2;
    this.fall = 0;
    this.rig.blendTo(0x405, 0xf, 5);
    this.leave(w);
    this.flags = (this.flags | 0x8000) >>> 0;
    this.falling(w);
    this.pose(w);
    this.rig.counter++;
    this.stage = 3;
  }

  /** FUN_00441020. */
  private falling(w: World) {
    const n = this.fall;
    if (n > 10 && n < 0x15) {
      this.vel[0] = ease(this.vel[0], 0, 1, 0x14 - n);
      this.vel[2] = ease(this.vel[2], 0, 1, 0x14 - n);
    }
    const p = this.place.pos;
    p[0] = f32(this.vel[0] + p[0]);
    p[1] = ease(p[1], w.defaultFloor ?? 0, 1, 3);
    p[2] = f32(this.vel[2] + p[2]);
    this.place.angles[2] = easeAngle(this.place.angles[2], 0, 1, 1);
    this.fall++;
  }

  /** FUN_004410d0: posed and drawn only in front of the camera. */
  private pose(w: World) {
    const v = transformPoint(w.view, this.place.pos);
    this.visible = v[2] < 0;
    if (this.visible) this.rig.pose(this.place);
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** The rider's bike (FUN_004411f0). */
export class RiderBike implements GameObject {
  dead?: boolean;
  private pos: Vec3 = [0, 0, 0];
  private angles: Vec3 = [0, 0, 0];
  private placed = false;
  private row = 0;
  private wheel = 0;
  private wheelsTurn = true;
  private steer = 0;
  private steerCount = 0;
  private parked = false;
  private items: DrawItem[] = [];

  update(w: World) {
    const pe = w.pe;
    if (this.parked) {
      // FUN_00441340
      if (w.flags[0] === 1) {
        this.dead = true;
        return;
      }
      const n = ++this.steerCount;
      if (n > 0 && n < 0x28) {
        const s = w.path(0x175, n + 100);
        if (s) this.steer = (0x4000 - s.angles[1]) | 0;
      }
    } else {
      this.wheel = (this.wheel + 0x1000) | 0;
      const path = w.camPath === 0x48 ? 0x16a : w.camPath === 0x49 ? 0x170 : w.camPath === 0x4a ? 0x16f : -1;
      if (path === 0x170 && pe && w.camTime >= pathLength(pe, path)) {
        this.row = 1;
        this.parked = true;
      } else if (path === 0x16f) {
        if (w.camTime > 0x4f) this.wheelsTurn = false;
        if (pe && w.camTime >= pathLength(pe, path)) this.parked = true;
      }
      // other camera paths: the exe takes the path id from the task pointer — the bike is left where it was
      const s = path >= 0 ? w.path(path, w.camTime) : undefined;
      if (s) {
        this.pos = [...s.pos];
        this.angles = [...s.angles];
        this.placed = true;
      }
    }
    this.items = [];
    if (!this.placed || !pe) return;
    const model = (k: number) => pe.i32(0x004f113c + this.row * 0x10 + k * 4);
    const [ax, ay, az] = this.angles;
    const body = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.pos), az), ay), ax);
    this.items.push({ model: model(0), world: body });
    let bar = translateLocal(body, f32(9.0583), f32(6.3682), f32(8.9433));
    if (this.steerCount !== 0) bar = rotateYLocal(bar, this.steer);
    this.items.push({ model: model(1), world: bar });
    // the wheels: the body's angles again (FUN_0040bf40), the roll kept within ±0x800 of level
    const a = toOrder2(this.angles);
    const r = a[2] & 0xffff;
    const roll = r < 0x4001 ? (r < 0x801 ? 0 : r - 0x800) : r < 0xc000 ? r : r < 0xe800 ? r - 0xe800 : 0;
    const base = rotateZLocal(rotateXLocal(rotateYLocal(translateLocal(identity(), ...this.pos), a[1]), a[0]), roll);
    for (const [k, z] of [[2, f32(13.6488)], [3, f32(-9.48)]] as const) {
      let m = translateLocal(base, 0, f32(3.1675), z);
      if (this.wheelsTurn) m = rotateXLocal(m, this.wheel);
      this.items.push({ model: model(k), world: m });
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
