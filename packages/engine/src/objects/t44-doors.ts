/**
 * Type 0x44 — doors and gates (`FUN_00464550` → @005b78b8[record hp]; the record's data +0x1394 = tail):
 *   hp 0 `FUN_00464570` / `FUN_004655c0` (block 1's church doors): the prop skeleton type 2 (model 0x1444) or 3,
 *     motion 0x1fe, drawn in world space (the motion holds their places); the frame runs while flag 18 is set, up to
 *     the last frame − 2; flag 19 removes them.
 *   hp 1 `FUN_00464610` / `FUN_00465710` (hinged doors — block 0's gate, blocks 1, 3, 4): model tail +4, kind tail +0,
 *     direction tail +0x10, open flag tail +0x20, remove flag tail +0x21. Drawn T(pos) · rotY(record yaw) · rotZ ·
 *     rotY · rotX (+0x6c, +0x68, +0x64) · scale 1. With the open flag set, for 0x3c frames (kind 4: 0x82): kinds
 *     0 / 2 / 3 take (x, yaw, z) from @005b7eb4[kind][t], the others yaw from @005b7ec8[kind][t]; z = table z,
 *     x = ±table x and yaw = ±table yaw by the direction's sign.
 *   hp 3 `FUN_00464840` / `FUN_00465b10` (block 4's gate): T(pos) · the prop skeleton type 0xb, motion 0x1fd, every
 *     node drawn as model 0x18a2 (Stage 1); the frame runs while the open flag (tail +0x20) is set; tail +0x21 removes.
 *   hp 17 `FUN_004654a0` / `FUN_00466950`: a fixed model (tail +4), T(pos) · rotY(yaw) · scale(tail +0x14..+0x1c);
 *     removed by flag tail +0x11.
 * Not ported: their collision meshes (tail +8, `FUN_0040fc70`), sounds, the hit swing of opened doors (they never
 * register for the shot in Stage 1: radius 0 or no mesh), other stages' specials (0xa91, 0x191a, 0x1d0a).
 */
import { identity, poseProp, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

type Vec3 = [number, number, number];

export class Door implements GameObject {
  dead?: boolean;
  readonly variant: number;
  /** hp 1: the opening frame (+0x2b0); hp 0 / 3: the prop frame (+0x334). */
  t = 0;
  angles: Vec3 = [0, 0, 0];
  private readonly pos: Vec3;
  private readonly yaw: number;
  private readonly model: number;
  private readonly kind: number;
  private readonly dir: number;
  private readonly openFlag: number;
  private readonly removeFlag: number;
  private readonly scale: Vec3 = [1, 1, 1];
  private readonly pe: PeImage;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, pe: PeImage) {
    const t = rec.tail!;
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const i16 = (o: number) => dv.getInt16(o, true), i32 = (o: number) => dv.getInt32(o, true), i8 = (o: number) => dv.getInt8(o);
    this.pe = pe;
    this.variant = rec.hp;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.yaw = rec.angles?.[1] ?? 0;
    this.model = i32(4) & 0xffff;
    this.kind = i16(0);
    this.dir = rec.hp === 1 ? i32(0x10) : 0;
    if (rec.hp === 0) {
      this.openFlag = 18;
      this.removeFlag = 19;
    } else if (rec.hp === 17) {
      this.openFlag = -1;
      this.removeFlag = i8(0x11);
      this.scale = [dv.getFloat32(0x14, true), dv.getFloat32(0x18, true), dv.getFloat32(0x1c, true)];
    } else {
      this.openFlag = i8(0x20);
      this.removeFlag = i8(0x21);
    }
  }

  update(w: World) {
    if (this.removeFlag >= 0 && w.flags[this.removeFlag] === 1) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (this.variant === 0 || this.variant === 3) return this.propDoor(w);
    if (this.variant === 1) this.open(w);
    const [x, y, z] = this.pos;
    let m = rotateYLocal(translateLocal(identity(), x, y, z), this.yaw);
    m = rotateXLocal(rotateYLocal(rotateZLocal(m, this.angles[2]), this.angles[1]), this.angles[0]);
    this.items = [{ model: this.model, world: scaleLocal(m, ...this.scale) }];
  }

  /** FUN_00465710 with the open flag set: one step of the opening. */
  private open(w: World) {
    if (w.flags[this.openFlag] !== 1) return;
    const last = this.kind === 4 ? 0x82 : 0x3c;
    if (this.t >= last) return;
    const pe = this.pe;
    let ax = 0, yaw = 0, az = 0;
    if (this.kind === 0 || this.kind === 2 || this.kind === 3) {
      const tb = pe.u32(0x005b7eb4 + this.kind * 4) + this.t * 6;
      ax = pe.i16(tb);
      yaw = pe.i16(tb + 2);
      az = pe.i16(tb + 4);
    } else {
      const tb = pe.u32(0x005b7ec8 + this.kind * 4);
      if (tb) yaw = pe.u16(tb + this.t * 2);
    }
    this.angles[2] = az;
    if (this.dir < 1) {
      this.angles[0] = -ax;
      this.angles[1] = -yaw;
    } else {
      this.angles[0] = ax;
      this.angles[1] = yaw;
    }
    this.t++;
  }

  /** FUN_004655c0 / FUN_00465b10: a prop-skeleton door. */
  private propDoor(w: World) {
    const church = this.variant === 0;
    const type = church ? (this.model === 0x1444 ? 2 : 3) : 0xb;
    const motion = church ? 0x1fe : 0x1fd;
    if (w.flags[this.openFlag] === 1 && this.t < w.motions.frames(motion) - 2) this.t++;
    this.items = [];
    const m = w.motions.prop?.(motion, type);
    if (!m) return;
    const base = church ? identity() : translateLocal(identity(), ...this.pos);
    const f = m.wrapFrame(this.t);
    for (const n of poseProp(m, f, base, f - 1, () => w.rand())) {
      const model = church ? n.node.model : 0x18a2;
      if (n.node.model > 0) this.items.push({ model, world: n.matrix });
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
