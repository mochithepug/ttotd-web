/**
 * Placed prop kind 67 (0x43) — Drill mode's Reflex 1 "Barrels" (block 5): a rolling set of barrels.
 *
 * Set-up (`FUN_00454d30` case 0x43): the record's skeleton byte is the variant v (0–2); three random angles (+0x2a0
 * the wobble, +0x1e0 / +0x1e8 the tilts), yaw +0x1d8 0xc000 (v 0: 0x4000), model 0x1aea (v 2: 0x1ae9); it counts as
 * an enemy (DAT_00a39546) and starts @004f7fe4[v] child barrels (`FUN_00462830`, model 0x1ac3, hp 1, radius 5, word
 * flags 0x14 — one-key words) at @005b7590[(i + v · 5) · 3] · 0.25 on its matrix.
 *
 * The set (`FUN_00462520`): gone when the script's entry changes or its path time passes 600; on object path
 * @005b7588[v] at @005b78a0[v] + t, t += @005b78ac[v] / s a frame — s 210 while hits + passes < 21, else from 200
 * down to 130 at 180 hits (h / 180 · 130 + (1 − h / 180) · 200), then on towards 1 (·0.001221 a hit). The wobble
 * angle + 0x180, the tilts + 0x100 a frame: drawn at the path point + (sin, 0, cos)(wobble) · 0.15, rotY(yaw) ·
 * rotZ(cos(tilt 2) · 640) · rotX(sin(tilt 1) · 640), back by that offset turned, ×2.5; the children ride its matrix
 * (×1 again).
 *
 * A child (`FUN_00462830`): its view x (of its position + 5 up, also its box's anchor) inside the variant's window
 * (v 0: −40…30, else −40…45) shows its word (word flag 0x8000: shown while on screen); outside it the word is taken
 * (0x400, `FUN_004b3cb0`). Inside, the box stays on its barrel (box +0x4c | 0x400: not spread apart). Within 1 of the edge (v 0: 40, else −55) it has passed: DAT_00a1441c + 1, gone. Typed
 * (+0x34 & 8): the puff at the cursor (`FUN_00458980`), 0x1a16a9, the burst (`FUN_00458290`), a hit counted
 * (`FUN_004581a0`: DAT_00a143e6 + 1 in Drill mode), gone.
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { statsOf } from '../core/stats.ts';
import { PropDebris } from './effects.ts';
import { BarrelDebris } from './t41-breakable.ts';
import type { WordOwner } from './wordbox.ts';
import type { ShotTarget } from '../core/shot.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = 9.587379924285257e-5; // @004dd510

/** The set of barrels (kind 67). */
export class RollingBarrels implements GameObject {
  dead?: boolean;
  /** Its matrix after the draw (+0x2ec), the children's base. */
  base: Mat4 = identity();
  readonly variant: number;
  private readonly pe: PeImage;
  private readonly entry: number;
  private wobble: number;
  private tilt1: number;
  private tilt2: number;
  private readonly yaw: number;
  private readonly model: number;
  private t = 0;
  private items: DrawItem[] = [];
  private started = false;
  private readonly children: RollingBarrel[] = [];

  constructor(rec: SpawnRecord, w: World, pe: PeImage) {
    this.pe = pe;
    this.variant = rec.skeleton;
    this.wobble = w.rand() & 0xffff;
    this.tilt1 = w.rand() & 0xffff;
    this.tilt2 = w.rand() & 0xffff;
    this.yaw = this.variant === 0 ? 0x4000 : 0xc000;
    this.model = this.variant === 2 ? 0x1ae9 : 0x1aea;
    this.entry = w.scene ?? 0;
    const n = (pe.u8(0x004f7fe4 + this.variant) << 24) >> 24;
    for (let i = 0; i < n; i++) {
      const at = 0x005b7590 + (i + this.variant * 5) * 3;
      const o = (k: number) => f32(((pe.u8(at + k) << 24) >> 24) * f32(0.25));
      this.children.push(new RollingBarrel(this, [o(0), o(1), o(2)]));
    }
    w.enemies++;
  }

  update(w: World) {
    if (!this.started) {
      this.started = true;
      for (const c of this.children) w.addObject?.(c);
    }
    const pe = this.pe, v = this.variant;
    const start = pe.i32(0x005b78a0 + v * 4);
    if ((w.scene ?? 0) !== this.entry || f32(start + this.t) > 600) return this.remove(w);
    const s = w.path(pe.i16(0x005b7588 + v * 2), f32(start + this.t));
    const pos: Vec3 = s ? [...s.pos] : [0, 0, 0];
    const st = statsOf(w), h = st.shots;
    let div: number;
    if ((w.drillCount ?? 0) + h < 0x15) div = 210;
    else {
      let a: number, b: number;
      if (h >= 180) {
        b = f32((h - 180) * f32(0.0012210012646391988));
        a = f32(1 - b);
      } else {
        a = f32(h * f32(0.0055555556900799274));
        b = f32(f32(1 - a) * 200);
      }
      div = f32(f32(a * 130) + b);
    }
    this.wobble = (this.wobble + 0x180) | 0;
    this.tilt1 = (this.tilt1 + 0x100) | 0;
    this.tilt2 = (this.tilt2 + 0x100) | 0;
    this.t = f32(f32(pe.f32(0x005b78ac + v * 4) / div) + this.t);
    const wx = f32(Math.sin(this.wobble * RAD) * f32(0.15)), wz = f32(Math.cos(this.wobble * RAD) * f32(0.15));
    const rx = Math.trunc(Math.sin(this.tilt1 * RAD) * 640), rz = Math.trunc(Math.cos(this.tilt2 * RAD) * 640);
    const turn = rotateXLocal(rotateZLocal(rotateYLocal(identity(), this.yaw), rz), rx);
    const back = transformPoint(turn, [wx, 0, wz]);
    let m = rotateXLocal(rotateZLocal(rotateYLocal(translateLocal(identity(), f32(pos[0] + wx), pos[1], f32(pos[2] + wz)), this.yaw), rz), rx);
    m = scaleLocal(translateLocal(m, -back[0]!, -back[1]!, -back[2]!), 2.5, 2.5, 2.5);
    this.items = [{ model: this.model, world: m }];
    this.base = scaleLocal(m, f32(0.4), f32(0.4), f32(0.4));
  }

  private remove(_w: World) {
    if (this.dead) return;
    // FUN_004bec90 only: DAT_00a39546 is not counted back down
    this.dead = true;
    this.items = [];
    for (const c of this.children) c.dead = true;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** One barrel of the set (`FUN_00462830`). */
export class RollingBarrel implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0x14;
  hp = 1;
  flags = 1;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  boxStays?: boolean;
  private readonly set: RollingBarrels;
  private readonly offset: Vec3;
  private items: DrawItem[] = [];

  constructor(set: RollingBarrels, offset: Vec3) {
    this.set = set;
    this.offset = offset;
  }

  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  update(w: World) {
    if (this.dead || this.set.dead) {
      this.dead = true;
      return;
    }
    const v = this.set.variant;
    const [lo, hi, edge] = v === 0 ? [-40, 30, 40] : [-40, 45, -55];
    // (+0x70 is 0 before the first draw: inside, so the next frame, outside, hides the word until the barrel comes in)
    const x = this.anchor?.[0] ?? 0;
    if (x <= lo || hi <= x) {
      if (this.wordFlags & 0x8000) {
        this.wordFlags = ((this.wordFlags & ~0x8000) | 0x400) >>> 0;
        this.dropWord = true;
        this.boxStays = false; // box +0x4c & ~0x400
      }
    } else {
      this.wordFlags = ((this.wordFlags & ~0x400) | 0x8000) >>> 0;
      this.boxStays = true; // box +0x4c | 0x400
    }
    if (Math.abs(x - edge) < 1) {
      // passed: DAT_00a1441c + 1
      w.drillCount = (w.drillCount ?? 0) + 1;
      this.dead = true;
      this.items = [];
      return;
    }
    if (this.flags & 8) {
      const c = w.cursors?.[(this.flags & 2) === 0 ? 1 : 0] ?? w.cursors?.[0];
      if (c && this.anchor) w.addObject?.(new PropDebris(w, c, this.anchor[2]!));
      w.sound?.(0x1a16a9);
      if (w.pe) w.addObject?.(new BarrelDebris(w, w.pe, this.world()));
      const p = (this.flags & 2) === 0 ? 1 : 0;
      const st = statsOf(w, p);
      st.shots = Math.min(0x7fff, st.shots + 1); // FUN_004581a0
      this.dead = true;
      this.items = [];
      return;
    }
    this.flags = (this.flags & ~6) >>> 0;
    const m = this.world();
    this.items = [{ model: 0x1ac3, world: m }];
    const a: Vec3 = [m[12]!, f32(m[13]! + 5), m[14]!];
    this.worldAnchor = a;
    this.anchor = transformPoint(w.view, a) as Vec3;
  }

  private world(): Mat4 {
    return translateLocal(this.set.base, ...this.offset);
  }

  /** FUN_0040f8c0: the anchor, radius 5 (+0x124). */
  shotTargets(): ShotTarget[] {
    return this.anchor && !this.dead ? [{ view: this.anchor, radius: 5, obj: this }] : [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
