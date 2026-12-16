/**
 * Type 0x44, Stage 2's door variants (`FUN_00464550` → @005b78b8[record hp]; tail = the record data +0x1394):
 *   hp 5 `FUN_004649c0` / `FUN_00465c30` (block 22): a box 0x188b at T(pos) · rotY(yaw) until flag 0x62; then the prop
 *     skeleton type 12, motion 0x1f5 (one unit down) breaks open to its last frame − 3, and a hinged door (FUN_00465710,
 *     the tail read as hp 1's) takes its place.
 *   hp 6 `FUN_00464aa0` / `FUN_00465e60` (block 23): a gate (model tail +4) at T · rotY(yaw) · rotY(swing) ·
 *     rotY(0x8000) · T(−10.877, 0, 0); with its open flag (tail +0x10) it swings by @005b7ec8[kind][t] (60 frames,
 *     the sign of tail +0xc). Flag 0x63: models 0x170 → 0x174 and the prop skeletons 13 / 0x1ee and 14 / 0x1ef play, the
 *     yaw spinning (+0x100, ×0.85 a frame); flag 0x64: the prop skeleton 15 / 0x1f1.
 *   hp 7 `FUN_00464bb0` / `FUN_00466160` (block 17): the prop skeleton 15 / 0x1f1, every node drawn as model tail +4,
 *     scaled (tail +0x14…), the frame running while its open flag (tail +0x10) is set.
 *   hp 8 `FUN_00464ca0` / `FUN_004662b0` (blocks 11, 18): the collapsing wall — world-space 0x17ef (blocks 0, 3, 11;
 *     0x17f0 once fallen) / 0x1a32 (block 18) until its flag (tail +0x10); then the prop skeleton 0x10 / 0x1fa (T(pos) ·
 *     rotY(yaw) · S(tail +0x14…)) to frame 0x24; its pieces (frames 0x22 → 0x23 give their speeds) fly on with gravity
 *     0.02722, bouncing on the floor (in the wall's frame trunc((default floor − y) + scale y · 5), block 0x12 two lower; ×−0.9
 *     and a random turn ±0x200) at alpha 0.95 to frame 0x50. Lifetime tail +0x11.
 *   hp 14 `FUN_00465110` / `FUN_00466f80` (block 26): a fixed model (tail +4) at T · rotZ · rotY · rotX · S(tail
 *     +8…), lifetime tail +0 (script changes).
 * All but 14 go with their remove flag (tail +0x11 / +0x21) and with flag 0x77. Not ported: their collision meshes
 * (the hp-5 door's is its own), sounds.
 */
import { identity, poseProp, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { Door } from './t44-doors.ts';
import { outlived, type LifeTime } from './items.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

abstract class Base implements GameObject {
  dead?: boolean;
  flags = 0x51;
  protected items: DrawItem[] = [];
  protected readonly d: DataView;
  protected readonly pos: Vec3;
  protected readonly yaw: number;
  protected readonly rec: SpawnRecord;
  constructor(rec: SpawnRecord) {
    this.rec = rec;
    const t = rec.tail!;
    this.d = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.pos = [...rec.pos!] as Vec3;
    this.yaw = rec.angles?.[1] ?? 0;
  }
  protected u8(o: number) {
    return o < this.d.byteLength ? this.d.getUint8(o) : 0xff;
  }
  protected i32(o: number) {
    return o + 4 <= this.d.byteLength ? this.d.getInt32(o, true) : -1;
  }
  protected f(o: number) {
    return o + 4 <= this.d.byteLength ? this.d.getFloat32(o, true) : 1;
  }
  protected flag(w: World, n: number) {
    return n !== 0xff && w.flags[n] === 1;
  }
  protected prop(w: World, type: number, motion: number, frame: number, base: Mat4, model?: number) {
    const m = w.motions.prop?.(motion, type);
    if (!m) return;
    const f = m.wrapFrame(frame);
    for (const n of poseProp(m, f, base, f - 1, () => w.rand())) if (n.node.model > 0) this.items.push({ model: model ?? n.node.model, world: n.matrix });
  }
  abstract update(w: World): void;
  draw(): DrawItem[] {
    return this.items;
  }
}

/** hp 5. */
class BreakBox extends Base {
  private t = 0;
  private opened = false;
  update(w: World) {
    if (this.flag(w, this.u8(0x21)) || w.flags[0x77]) {
      this.dead = true;
      return;
    }
    const base = rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw);
    this.items = [];
    if (w.flags[0x62] === 1) {
      if (this.t < w.motions.frames(0x1f5) - 3) this.t++;
      if (!this.opened) {
        this.opened = true;
        if (w.pe) w.addObject?.(new Door({ ...this.rec, hp: 1 }, w.pe));
      }
    }
    if (this.t === 0) this.items.push({ model: 0x188b, world: base });
    else this.prop(w, 12, 0x1f5, this.t, translateLocal(base, 0, -1, 0));
  }
}

/** hp 6. */
class SwingGate extends Base {
  private t = 0;
  private swing = 0;
  private spin = 0;
  /** +0x1e4: the spin speed (tail +0xc at first), +0x34 0x40000000 once it was set to 0x100. */
  private spinV = 0;
  private spun = false;
  private frame = 0;
  private frame2 = 0;
  private model: number;
  private started = false;
  constructor(rec: SpawnRecord, w: World) {
    super(rec);
    this.model = this.i32(4) & 0xffff;
    this.spinV = this.i32(0xc);
    w.flags[0x63] = 0;
  }
  update(w: World) {
    if (this.flag(w, this.u8(0x11)) || w.flags[0x77]) {
      this.dead = true;
      return;
    }
    const pe = w.pe!;
    if (this.flag(w, this.u8(0x10)) && w.flags[0x63] !== 1 && this.t < 0x3c) {
      // FUN_00465e60: trunc(u16 @(*0x005b7ecc)[t] · +0x2c8 (1.0)), its sign from +0x1e4 (tail +0xc)
      const tb = pe.u32(0x005b7ecc);
      const a = tb ? pe.u16(tb + this.t * 2) : 0;
      this.swing = this.i32(0xc) < 1 ? -a : a;
      this.t++;
    }
    if (w.flags[0x63] === 1) {
      if (!this.started) [this.started, this.model] = [true, 0x170];
      if (this.frame < w.motions.frames(0x1ee) - 2) {
        this.frame++;
        // +0x1e4 starts as tail +0xc: 0 (and not yet spun) → 0x100, else it spins from there
        if (this.spinV === 0 && !this.spun) [this.spinV, this.spun] = [0x100, true];
        else {
          this.spin += this.spinV;
          this.spinV = Math.trunc(this.spinV * f32(0.85));
        }
      }
      if (w.flags[0x64] === 1 && this.frame2 < w.motions.frames(0x1f1) - 2) this.frame2++;
    }
    this.items = [];
    const base = rotateYLocal(rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw + this.spin), this.swing);
    const turned = rotateYLocal(base, 0x8000);
    if (w.flags[0x63] !== 1) this.items.push({ model: this.model, world: translateLocal(turned, f32(-10.877), 0, 0) });
    else if (w.flags[0x64] !== 1) {
      this.items.push({ model: this.model, world: turned });
      if (this.model < 0x174) this.model++;
      this.prop(w, 13, 0x1ee, this.frame, turned);
      this.prop(w, 14, 0x1ef, this.frame, turned);
    } else this.prop(w, 15, 0x1f1, this.frame2, turned);
  }
}

/** hp 7. */
class PropGate extends Base {
  private t = 0;
  update(w: World) {
    if (this.flag(w, this.u8(0x11)) || w.flags[0x77]) {
      this.dead = true;
      return;
    }
    if (this.flag(w, this.u8(0x10)) && this.t < w.motions.frames(0x1f1) - 2) this.t++;
    this.items = [];
    const base = scaleLocal(rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw), this.f(0x14), this.f(0x18), this.f(0x1c));
    this.prop(w, 15, 0x1f1, this.t, base, this.i32(4) & 0xffff);
  }
}

/** hp 8: the collapsing wall. */
class CollapsingWall extends Base {
  private t = 0;
  private readonly life: LifeTime;
  private pieces: { model: number; p: Vec3; v: Vec3; m: Mat4; a: Vec3 }[] = [];
  private at22: { model: number; p: Vec3; m: Mat4 }[] = [];
  constructor(rec: SpawnRecord, w: World) {
    super(rec);
    this.life = { hp: (this.d.getInt8(0x11) << 16) >> 16, scene: w.scene ?? 0, count: 0 };
  }
  update(w: World) {
    if (outlived(w, this.life) || w.flags[0x77]) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.items = [];
    const fallen = this.flag(w, this.u8(0x10));
    const b = w.block ?? 0;
    if (b === 0 || b === 3 || b === 0xb) this.items.push({ model: fallen ? 0x17f0 : 0x17ef, world: translateLocal(identity(), f32(-869.2), 12, -810) });
    else if (b === 0x12 && !fallen) this.items.push({ model: 0x1a32, world: identity() });
    if (!fallen) return;
    this.t++;
    const base = scaleLocal(rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw), this.f(0x14), this.f(0x18), this.f(0x1c));
    if (this.t < 0x24) {
      const m = w.motions.prop?.(0x1fa, 0x10);
      if (!m) return;
      const f = m.wrapFrame(this.t);
      const nodes = poseProp(m, f, base, f - 1, () => w.rand()).filter((n) => n.node.model > 0);
      for (const n of nodes) this.items.push({ model: n.node.model, world: n.matrix });
      const snap = nodes.map((n) => ({ model: n.node.model, p: transformPoint(n.matrix, [0, 0, 0]) as Vec3, m: n.matrix }));
      if (this.t === 0x22) this.at22 = snap;
      if (this.t === 0x23)
        this.pieces = snap.map((s, i) => {
          const o = this.at22[i]?.p ?? s.p;
          return { model: s.model, p: [...s.p] as Vec3, v: [f32(s.p[0] - o[0]), f32(s.p[1] - o[1]), f32(s.p[2] - o[2])] as Vec3, m: s.m, a: [0, 0, 0] as Vec3 };
        });
      return;
    }
    if (this.t >= 0x50) return;
    // FUN_004662b0: the floor in the wall's frame, trunc((DAT_00a3b80c − y) + scale y · 5) (block 0x12: 2 lower,
    // truncated again) — here back in the world (the pieces fly in world space)
    const sy = this.f(0x18);
    let local = Math.trunc(f32(f32((w.defaultFloor ?? 0) - this.pos[1]) + f32(sy * 5)));
    if ((w.block ?? 0) === 0x12) local = Math.trunc(local - 2);
    const floor = f32(this.pos[1] + local * sy);
    for (const q of this.pieces) {
      q.v[1] = f32(q.v[1] - f32(0.02722));
      for (let k = 0; k < 3; k++) q.p[k] = f32(q.p[k]! + q.v[k]!);
      if (q.p[1] < floor) {
        q.p[1] = floor;
        q.v[1] = f32(q.v[1] * f32(-0.9)); // @004f8180
        for (let k = 0; k < 3; k++) q.a[k] = q.a[k]! + (w.rand() % 0x401) - 0x200;
      }
      const t = new Float32Array(q.m) as Mat4;
      t[12] = q.p[0];
      t[13] = q.p[1];
      t[14] = q.p[2];
      const m = rotateXLocal(rotateYLocal(rotateZLocal(t, q.a[2]), q.a[1]), q.a[0]);
      this.items.push({ model: q.model, world: m, alpha: f32(0.95) });
    }
  }
}

/** hp 14. */
class FixedModel extends Base {
  private readonly life: LifeTime;
  private readonly m: Mat4;
  constructor(rec: SpawnRecord, w: World) {
    super(rec);
    this.life = { hp: this.d.getInt16(0, true), scene: w.scene ?? 0, count: 0 };
    const a = rec.angles ?? [0, 0, 0];
    const m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.pos), a[2]), a[1]), a[0]);
    this.m = scaleLocal(m, this.f(8), this.f(12), this.f(16));
    this.items = [{ model: this.i32(4) & 0xffff, world: this.m }];
  }
  update(w: World) {
    if (outlived(w, this.life)) {
      this.dead = true;
      this.items = [];
    }
  }
}

export function createDoor2(rec: SpawnRecord, w: World): GameObject | undefined {
  switch (rec.hp) {
    case 5:
      return new BreakBox(rec);
    case 6:
      return new SwingGate(rec, w);
    case 7:
      return new PropGate(rec);
    case 8:
      return new CollapsingWall(rec, w);
    case 14:
      return new FixedModel(rec, w);
  }
  return undefined;
}
