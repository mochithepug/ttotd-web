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
 *   hp 2 `FUN_004646d0` (Stage 2): two hinged halves (0x1848 / 0x1849, kind 2, directions ∓1) at T(pos) · rotY(yaw)
 *     · (∓9.29, 11.5, 22.68), the second turned 0x8000; flags tail +0x20 / +0x21.
 *   hp 4 `FUN_004648f0` (Stage 2): a hinged door as hp 1 with the tail kind +0, model +4, mesh +8, direction +0xc,
 *     open flag +0x10, remove flag +0x11, scale +0x14…+0x1c.
 *   hp 15 `FUN_004651b0`: in Stage 2 block 21 (its only one) nothing is made.
 *   hp 17 `FUN_004654a0` / `FUN_00466950`: a fixed model (tail +4), T(pos) · rotY(yaw) · scale(tail +0x14..+0x1c);
 *     removed by flag tail +0x11.
 * Collision meshes (tail +8 → +0x14c, flags 0x51; FUN_0040fc70): see `collision`; a shot on one sets flag 8 — the
 * hinged door swings (FUN_00465710). Sounds: the church doors' 0x1816a9 at listed frames, the gate's 0x1116a9 at four.
 * Two doors have behaviour of their own (special): 0xa91 and Stage 4's 0x191a. In Stage 2 flag 0x77 removes hinged doors.
 */
import { identity, poseProp, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

type Vec3 = [number, number, number];

export class Door implements GameObject {
  dead?: boolean;
  /** FUN_00465710 / FUN_00466950: FUN_004883c0 while the second light set is on, except on camera path 0x56. */
  secondLight = true;
  readonly variant: number;
  /** hp 1: the opening frame (+0x2b0); hp 0 / 3: the prop frame (+0x334). */
  t = 0;
  angles: Vec3 = [0, 0, 0];
  private readonly pos: Vec3;
  private readonly yaw: number;
  private readonly model: number;
  private kind: number;
  private readonly dir: number;
  private readonly openFlag: number;
  private readonly removeFlag: number;
  private readonly scale: Vec3 = [1, 1, 1];
  /** hp 1 / 2 / 4: the hinged task FUN_00465710. */
  private readonly hinged: boolean;
  private readonly pe: PeImage;
  private items: DrawItem[] = [];
  /** +0x14c: the collision mesh (record tail +8, −1 none). */
  private mesh: number;
  /**
   * The mesh and its model-to-world transform (+0x150, registered by FUN_0040f8c0 with flags 0x51): hinged doors and
   * fixed models their draw matrix; the church doors the matrix of node +0x2a8 (2 for model 0x1444, else 1) and the
   * gate node 1 (FUN_00454890). Undefined without a mesh.
   */
  collision?: { mesh: number; matrix: Mat4; owner: Door };
  /** +0x34: 0x51 (mesh registered, FUN_00464610); a shot sets the hit bits and 8. */
  flags = 0x51;
  /** The hinged door's hit swing (+0x34 0x40000000): phase +0x1f0, base yaw +0x1fc. */
  private swing = -1;
  private swingBase = 0;
  /** The church doors' place in their sound frame list (+0x2ac for prop type 2, +0x2b0 for type 3). */
  private soundAt = 0;

  /** `half` (hp 2): which of the pair, 0 / 1. */
  constructor(rec: SpawnRecord, pe: PeImage, half = 0) {
    const t = rec.tail!;
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const i16 = (o: number) => dv.getInt16(o, true), i32 = (o: number) => dv.getInt32(o, true), i8 = (o: number) => dv.getInt8(o);
    this.pe = pe;
    this.variant = rec.hp;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.yaw = rec.angles?.[1] ?? 0;
    this.model = i32(4) & 0xffff;
    this.mesh = t.byteLength >= 12 ? i32(8) : -1;
    this.kind = i16(0);
    this.dir = rec.hp === 1 ? i32(0x10) : rec.hp === 4 ? i32(0xc) : 0;
    this.hinged = rec.hp === 1 || rec.hp === 2 || rec.hp === 4;
    if (rec.hp === 2) {
      // FUN_004646d0: two halves 0x1848 / 0x1849 at T(pos) · rotY(yaw) · (∓9.29, 11.5, 22.68), yaw + 0 / 0x8000,
      // kind 2, direction ∓1
      const k = half ? 1 : -1;
      const base = rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw);
      const p = [Math.fround(k * Math.fround(9.29)), 11.5, Math.fround(22.68)];
      this.pos = [0, 1, 2].map((c) => Math.fround(p[0]! * base[c]! + p[1]! * base[4 + c]! + p[2]! * base[8 + c]! + base[12 + c]!)) as Vec3;
      this.yaw = (this.yaw + half * 0x8000) & 0xffff;
      this.model = 0x1848 + half;
      this.kind = 2;
      this.dir = k;
    }
    if (rec.hp === 0) {
      this.openFlag = 18;
      this.removeFlag = 19;
    } else if (rec.hp === 4) {
      // FUN_004648f0: open flag +0x10, remove +0x11, scale +0x14…+0x1c
      this.openFlag = i8(0x10);
      this.removeFlag = i8(0x11);
      this.scale = [dv.getFloat32(0x14, true), dv.getFloat32(0x18, true), dv.getFloat32(0x1c, true)];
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
    this.secondLight = w.camPath !== 0x56;
    if (this.removeFlag >= 0 && w.flags[this.removeFlag] === 1) {
      this.dead = true;
      this.items = [];
      this.collision = undefined;
      return;
    }
    if (this.variant === 0 || this.variant === 3) {
      this.flags = (this.flags & ~0xe) >>> 0; // hit bits: no reaction
      return this.propDoor(w);
    }
    if (this.hinged) {
      if (w.stage === 2 && w.flags[0x77]) {
        this.dead = true;
        this.items = [];
        this.collision = undefined;
        return;
      }
      this.special(w);
      // FUN_00465710: opening while its flag is up and the frames last; otherwise a shot (flag 8) starts the swing
      if (!this.open(w) && this.swing < 0 && this.flags & 8) {
        this.swing = 0;
        this.swingBase = this.angles[1];
      }
      this.flags = (this.flags & ~0xe) >>> 0;
      if (this.swing >= 0) {
        // yaw = base + sin(phase) · 1024 · direction (model 0x1d0a: −), phase + 0x1000 a frame, 16 frames
        this.swing += 0x1000;
        this.angles[1] = this.swingBase - Math.trunc(Math.sin(this.swing * 9.587379924285257e-5) * (this.model === 0x1d0a ? 1024 : -1024)) * this.dir;
        if (this.swing > 0xffff) {
          this.angles[1] = this.swingBase;
          this.swing = -1;
        }
      }
    }
    const [x, y, z] = this.pos;
    let m = rotateYLocal(translateLocal(identity(), x, y, z), this.yaw);
    m = rotateXLocal(rotateYLocal(rotateZLocal(m, this.angles[2]), this.angles[1]), this.angles[0]);
    this.items = [{ model: this.model, world: scaleLocal(m, ...this.scale) }];
    if (this.mesh !== -1) this.collision = { mesh: this.mesh >>> 0, matrix: this.items[0]!.world, owner: this };
  }

  /** FUN_00465710's two doors of their own, by model. */
  private special(w: World) {
    if (this.model === 0xa91) {
      // flag 0x36 opens it its other way (kind 1); flag 0x23: it is knocked in (no mesh any more); at 0x4000 it stays
      if (w.flags[0x36] && this.t === 0) {
        w.flags[this.openFlag] = 1;
        this.kind = 1;
        w.sound?.(0x1f16a9);
      }
      if (w.flags[0x23] && this.t === 0 && this.kind === 0) {
        w.sound?.(0x2116a9);
        this.mesh = -1;
        this.collision = undefined;
      }
      if (this.angles[1] > 0x4000) this.t = 0x3c;
    } else if (this.model === 0x191a && w.stage === 4 && (w.block === 1 || w.block === 7) && this.t === 0 && !this.rang && (w.flags[2] === 1 || w.flags[4] === 1)) {
      this.rang = true;
      w.sound?.(0x361ba9);
    }
  }
  private rang = false;

  /** FUN_00465710 with the open flag set: one step of the opening. Returns whether it is opening. */
  private open(w: World): boolean {
    if (w.flags[this.openFlag] !== 1) return false;
    const last = this.kind === 4 ? 0x82 : 0x3c;
    if (this.t >= last) return false;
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
    return true;
  }

  /** FUN_004655c0 / FUN_00465b10: a prop-skeleton door. */
  private propDoor(w: World) {
    const church = this.variant === 0;
    const type = church ? (this.model === 0x1444 ? 2 : 3) : 0xb;
    const motion = church ? 0x1fe : 0x1fd;
    if (w.flags[this.openFlag] === 1 && this.t < w.motions.frames(motion) - 2) this.t++;
    if (church) {
      // FUN_004655c0: 0x1816a9 as the frame reaches the next entry of @005b7fec (prop type 2) / @005b8000 (type 3);
      // −1 ends the list (back to its start)
      const list = type === 2 ? 0x005b7fec : 0x005b8000;
      if (this.pe.i16(list + this.soundAt * 2) === this.t) {
        w.sound?.(0x1816a9);
        if (this.pe.i16(list + ++this.soundAt * 2) === -1) this.soundAt = 0;
      }
    } else if (this.t === 0x41 || this.t === 0x58 || this.t === 100 || this.t === 0x6e) w.sound?.(0x1116a9); // FUN_00465b10
    this.items = [];
    const m = w.motions.prop?.(motion, type);
    if (!m) return;
    const base = church ? identity() : translateLocal(identity(), ...this.pos);
    const f = m.wrapFrame(this.t);
    const nodes = poseProp(m, f, base, f - 1, () => w.rand());
    for (const n of nodes) {
      const model = church ? n.node.model : 0x18a2;
      if (n.node.model > 0) this.items.push({ model, world: n.matrix });
    }
    // FUN_00454710: the matrix of the node whose joint number is that index
    const want = church ? (this.model === 0x1444 ? 2 : 1) : 1;
    const node = nodes.find((n) => n.node.joint === want);
    if (this.mesh !== -1 && node) this.collision = { mesh: this.mesh >>> 0, matrix: node.matrix, owner: this };
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
