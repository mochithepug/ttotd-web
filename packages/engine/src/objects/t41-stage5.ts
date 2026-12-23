/**
 * Stage 5's placed props (type 0x41, `FUN_00454d30` → @005b52d4[kind]) and its door hp 13.
 *
 *   51  case 0x33 / FUN_004610b0  model (record hp) at T(pos) · rotY · rotZ · rotX; lifetime = the skeleton byte.
 *   53  case 0x35 / FUN_00461160  model (record hp) at T(pos) · rotZ · rotY · rotX; lifetime = the skeleton byte; in
 *                                 blocks 4 / 5 a fire on it: 0x13ad + (n % 15) at y + 5 turned to the eye, ×(1.5, 2, 1),
 *                                 and 0xb9e + (n & 7) at y + 8, turned to the eye, 12 out, ×7 (n DAT_00a1184c).
 *   54  case 0x36 / FUN_00461320  model (record hp); from flag 0xc it flies off: + (5, 1.5, −4) and turns (x + 0x300,
 *                                 y − 0x400) a frame, gone after 300 frames.
 *   65  FUN_004575a0 / FUN_004621a0  300 pieces 0xcdc + (i % 72) bursting from (575…585, 2195…2205, −9154…−9144):
 *                                 velocity ((rand % 81) · 0.01 − 0.4, (rand % 101) · 0.01 − 1.5, (rand % 101) · 0.01 + 0.5)
 *                                 less 0.10888 a frame in y, turning ±0x300 a frame, ×(1.5, 1.5, 1.2); 300 frames.
 * Door hp 13 (`FUN_00465080` → task `FUN_00466e90`): model data +4, its collision mesh data +8 (flags 0x51); at flag
 * data +0x20 it rises 1 a frame to data +0x14 (i32) above its place; flag data +0x21 or camera path 0xf0 time 0x35c
 * removes it.
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { outlived, type LifeTime } from './items.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

export function createStage5Prop(rec: SpawnRecord, w: World, pe: PeImage): GameObject | undefined {
  void pe;
  switch (rec.kind) {
    case 51:
    case 53:
    case 54:
      return new Prop5(rec, w);
    case 65:
      return new Debris65(w);
  }
  return undefined;
}

class Prop5 implements GameObject {
  dead?: boolean;
  secondLight?: boolean;
  private readonly kind: number;
  private readonly model: number;
  private readonly life: LifeTime;
  private pos: Vec3;
  private ang: Vec3;
  private t = 0;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    this.kind = rec.kind;
    this.secondLight = rec.kind === 51; // FUN_004610b0: FUN_004883c0 while the second light set is on
    this.model = rec.hp;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.ang = [...(rec.angles ?? [0, 0, 0])] as Vec3;
    this.life = { hp: this.kind === 54 ? rec.hp : rec.skeleton, scene: w.scene ?? 0, count: 0 };
  }

  update(w: World) {
    this.items = [];
    if (this.kind !== 54 && outlived(w, this.life)) {
      this.dead = true;
      return;
    }
    const [x, y, z] = this.pos, [ax, ay, az] = this.ang;
    if (this.kind === 51) {
      this.items.push({ model: this.model, world: rotateXLocal(rotateZLocal(rotateYLocal(translateLocal(identity(), x, y, z), ay), az), ax) });
      return;
    }
    if (this.kind === 54 && w.flags[0xc]) {
      this.ang = [(ax + 0x300) | 0, (ay - 0x400) | 0, az];
      this.pos = [f32(x + 5), f32(y + 1.5), f32(z - 4)];
      if (this.t++ > 300) {
        this.dead = true;
        return;
      }
    }
    const [px, py, pz] = this.pos, [bx, by, bz] = this.ang;
    this.items.push({ model: this.model, world: rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), px, py, pz), bz), by), bx) });
    if (this.kind === 53 && (w.block === 4 || w.block === 5)) {
      const n = w.animFrame ?? w.frame;
      const yaw = Math.trunc((Math.atan2(w.eye[0] - px, w.eye[2] - pz) * 65536) / (2 * Math.PI));
      this.items.push({ model: 0x13ad + (n % 0xf), world: scaleLocal(rotateYLocal(translateLocal(identity(), px, f32(py + 5), pz), yaw), 1.5, 2, 1) });
      this.items.push({ model: 0xb9e + (n & 7), world: scaleLocal(translateLocal(rotateYLocal(translateLocal(identity(), px, f32(py + 8), pz), yaw), 0, 0, 12), 7, 7, 7) });
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

class Debris65 implements GameObject {
  dead?: boolean;
  private t = 0;
  private readonly p: Vec3[] = [];
  private readonly v: Vec3[] = [];
  private readonly a: Vec3[] = [];
  private readonly da: Vec3[] = [];

  constructor(w: World) {
    for (let i = 0; i < 300; i++) {
      this.p.push([f32(w.rand() % 0xb + 580 - 5), f32(w.rand() % 0xb + 2200 - 5), f32(w.rand() % 0xb - 9149 - 5)]);
      this.v.push([f32((w.rand() % 0x51) * f32(0.01) - f32(0.4)), f32((w.rand() % 0x65) * f32(0.01) - 1.5), f32((w.rand() % 0x65) * f32(0.01) + 0.5)]);
      this.da.push([(w.rand() % 0x601) - 0x300, (w.rand() % 0x601) - 0x300, (w.rand() % 0x601) - 0x300]);
      this.a.push([0, 0, 0]);
    }
  }

  update() {
    if (this.t++ > 300) this.dead = true;
    for (let i = 0; i < 300; i++) {
      const p = this.p[i]!, v = this.v[i]!, a = this.a[i]!, d = this.da[i]!;
      v[1] = f32(v[1] - f32(0.10888));
      for (let k = 0; k < 3; k++) {
        p[k] = f32(p[k]! + v[k]!);
        a[k] = (a[k]! + d[k]!) | 0;
      }
    }
  }

  draw(): DrawItem[] {
    if (this.dead) return [];
    return this.p.map((p, i) => {
      const a = this.a[i]!;
      const m = scaleLocal(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...p), a[2]), a[1]), a[0]), 1.5, 1.5, f32(1.5 * f32(0.8)));
      return { model: 0xcdc + (i % 0x48), world: m };
    });
  }
}

/** Door hp 13 (FUN_00465080 / FUN_00466e90). */
export class Door13 implements GameObject {
  dead?: boolean;
  flags = 0x51;
  collision?: { mesh: number; matrix: Mat4; owner: Door13 };
  private readonly pos: Vec3;
  private readonly yaw: number;
  private readonly model: number;
  private readonly mesh: number;
  private readonly riseFlag: number;
  private readonly goFlag: number;
  private readonly top: number;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord) {
    const t = rec.tail!;
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.yaw = rec.angles?.[1] ?? 0;
    this.model = dv.getInt16(4, true);
    this.mesh = dv.getInt32(8, true);
    this.riseFlag = (t[0x20]! << 24) >> 24;
    this.goFlag = (t[0x21]! << 24) >> 24;
    this.top = f32(dv.getInt32(0x14, true) + this.pos[1]);
  }

  update(w: World) {
    if ((this.goFlag >= 0 && w.flags[this.goFlag]) || (w.camPath === 0xf0 && w.camTime === 0x35c)) {
      this.dead = true;
      this.collision = undefined;
      this.items = [];
      return;
    }
    if (this.riseFlag >= 0 && w.flags[this.riseFlag] && this.pos[1] < this.top) this.pos[1] = f32(this.pos[1] + 1);
    const m = rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw);
    this.items = [{ model: this.model, world: m }];
    if (this.mesh !== -1) this.collision = { mesh: this.mesh >>> 0, matrix: m, owner: this };
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * Door hp 12 (`FUN_00464ee0` → task `FUN_00466c60`, Stage 6): model data +4, its collision mesh data +8 (flags 0x51). It
 * slides along the angle π/2 by (data +0x10) a frame — once flag data +0x20 is set — until it has gone data +0x14; flag
 * data +0x21 or camera path 0xf0 time 0x35c removes it. The lift's doors (models 0xb33–0xb36) are placed in the lift's
 * frame — T(557.5, −57.8 in block 0 else 2492.2, −9880.2) · rotY(0x7555) — turned 0x7555 and slide along 4.4506 rad.
 * Model 0x1950 has a nearly black 0x17e4 over its opening. Not ported: the mesh flag sweep on its first frame.
 */
export class Door12 implements GameObject {
  dead?: boolean;
  flags = 0x51;
  collision?: { mesh: number; matrix: Mat4; owner: Door12 };
  private readonly pos: Vec3;
  private readonly yaw: number;
  private readonly model: number;
  private readonly mesh: number;
  private readonly v: [number, number];
  private readonly dist: number;
  private gone = 0;
  private readonly openFlag: number;
  private readonly goFlag: number;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail!;
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.model = dv.getInt32(4, true);
    this.mesh = dv.getInt32(8, true);
    const step = dv.getInt32(0x10, true);
    this.dist = dv.getInt32(0x14, true);
    this.openFlag = (t[0x20]! << 24) >> 24;
    this.goFlag = (t[0x21]! << 24) >> 24;
    let p = [...(rec.pos ?? [0, 0, 0])] as Vec3, yaw = 0, a = Math.PI / 2;
    if (this.model >= 0xb33 && this.model <= 0xb36) {
      const lift = rotateYLocal(translateLocal(identity(), 557.5, w.block === 0 ? f32(-57.8) : f32(2492.2), f32(-9880.2)), 0x7555);
      const q = translateLocal(lift, ...p);
      p = [q[12]!, q[13]!, q[14]!];
      yaw = 0x7555;
      a = 4.450557634652459;
    }
    this.pos = p;
    this.yaw = yaw;
    this.v = [f32(Math.sin(a) * step), f32(Math.cos(a) * step)];
  }

  update(w: World) {
    if ((this.goFlag >= 0 && w.flags[this.goFlag]) || (w.camPath === 0xf0 && w.camTime === 0x35c)) {
      this.dead = true;
      this.collision = undefined;
      this.items = [];
      return;
    }
    if (this.openFlag >= 0 && w.flags[this.openFlag]) {
      this.gone = f32(this.gone + Math.hypot(this.v[0], this.v[1]));
      if (Math.abs(this.gone) < this.dist) {
        this.pos[0] = f32(this.pos[0] + this.v[0]);
        this.pos[2] = f32(this.pos[2] + this.v[1]);
      }
    }
    const m = rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw);
    this.items = [{ model: this.model, world: m }];
    if (this.model === 0x1950)
      this.items.push({
        model: 0x17e4,
        world: scaleLocal(translateLocal(m, f32(18.8691), f32(27.4992), f32(-0.4117)), f32(0.0089), 1, f32(0.66)),
        lightTint: { color: [0, f32(0.01), f32(0.01)] },
      });
    if (this.mesh !== -1) this.collision = { mesh: this.mesh >>> 0, matrix: m, owner: this };
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
