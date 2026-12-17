/**
 * Stage 3's placed props (type 0x41, `FUN_00454d30` → @005b52d4[kind]).
 *
 *   43  case 0x2b / FUN_0045f970   a floating container: sub-type v = the record's angle z (@005b5b10[v]: prop type /
 *                                  motion, sound +4, radius +8, height +0xa), the item group = the skeleton byte; word
 *                                  flags 0x400018 (one key, shown on screen). It bobs: y = base + sin(phase) · a (phase
 *                                  + 0x200 a frame; at each full turn new tilt targets ±(0x90 − rand % 33) and
 *                                  a = rand % 51 · 0.01 + 0.25; first ±(0x60 − rand % 33), a 1.5); its tilts x / z
 *                                  spring (v −= (angle + v) / 48; angle += v). Drawn T · rotZ · rotY · rotX: v 3 the
 *                                  barrel 0x1a9c, v 2 (prop type 7) the crate 0x185d 0.8 up, else the prop pose.
 *                                  Typed: the sub-type's sound; the barrel becomes 0x1a9a turned to the camera (the
 *                                  puff, a hit counted) and floats on; others play their break (a hit counted) and are
 *                                  gone at its end without an item (`FUN_00458220`: the group's box broken). No hits
 *                                  after the first (+0x34 | 0x40000000).
 *   59  case 0x3b / FUN_00461c70   nothing drawn: a shot sphere of radius skeleton byte · 0.1 at its place; a shot on it
 *                                  plays 0xe16a9 (and the burst); gone after hp script changes.
 * Shots burst (`FUN_00459600`, effects.ts HitBurst).
 */
import { identity, poseProp, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { statsOf } from '../core/stats.ts';
import { PropDebris, hitBurst } from './effects.ts';
import { boxBroken, outlived, setUpItem, type LifeTime } from './items.ts';
import type { WordOwner } from './wordbox.ts';
import type { ShotTarget } from '../core/shot.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = 9.587379924285257e-5;

export function createStage3Prop(rec: SpawnRecord, w: World, pe: PeImage): GameObject | undefined {
  if (rec.kind === 43) return new FloatingBox(rec, w, pe);
  if (rec.kind === 59) return new ShotSphere(rec, w);
  if (rec.kind === 36) return new Flames(rec, w);
  return undefined;
}

/**
 * Kind 36 (set-up FUN_00454d30 case 0x24, task FUN_0045e110): three flickering flames — model 0x16cc + (DAT_00a1184c %
 * 24) at (x − 995, y − 12, −2970.7) scaled (0.2, s · 0.2, 0.2). Each has a timer: drawn while it is below 1 (−1 a
 * frame); below −11 a new one (rand % 31), x = rand % 7, y = rand % 5, s = (rand % 41) · 0.01 + 0.8 (at the set-up
 * x = rand % 9, y = rand % 11). The record's hp is its lifetime in script changes (FUN_00454a20).
 */
export class Flames implements GameObject {
  dead?: boolean;
  private readonly life: LifeTime;
  private readonly f: { t: number; x: number; y: number; s: number }[];
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    this.life = { hp: rec.hp, scene: w.scene ?? 0, count: 0 };
    this.f = Array.from({ length: 3 }, () => ({ t: 0, x: w.rand() % 9, y: w.rand() % 0xb, s: f32((w.rand() % 0x29) * f32(0.01) + f32(0.8)) }));
  }

  update(w: World) {
    this.items = [];
    if (outlived(w, this.life)) {
      this.dead = true;
      return;
    }
    const frame = w.animFrame ?? w.frame;
    for (const e of this.f) {
      if (--e.t >= 1) continue;
      const m = scaleLocal(translateLocal(identity(), f32(e.x - 995), f32(e.y - 12), f32(-2970.699951171875)), f32(0.2), f32(e.s * f32(0.2)), f32(0.2));
      this.items.push({ model: 0x16cc + (frame % 0x18), world: m });
      if (e.t < -0xb) {
        e.t = w.rand() % 0x1f;
        e.x = w.rand() % 7;
        e.y = w.rand() % 5;
        e.s = f32((w.rand() % 0x29) * f32(0.01) + f32(0.8));
      }
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

export class FloatingBox implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0x400018;
  hp: number;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  private readonly pe: PeImage;
  private readonly pos: Vec3;
  private readonly baseY: number;
  private yaw: number;
  private readonly sub: number;
  private readonly type: number;
  private readonly motion: number;
  private readonly group: number;
  private model: number;
  private height: number;
  private frame = 0;
  private prevFrame = 0;
  private phase = 0;
  private amp = 1.5;
  private ax = 0;
  private az = 0;
  private vx: number;
  private vz: number;
  private readonly life: LifeTime;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World, pe: PeImage) {
    this.pe = pe;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.baseY = this.pos[1];
    const a = rec.angles ?? [0, 0, 0];
    this.yaw = a[1] ?? 0;
    this.sub = ((a[2] ?? 0) << 16) >> 16;
    const e = 0x005b5b10 + this.sub * 12;
    this.type = pe.i16(e);
    this.motion = pe.i16(e + 2);
    this.height = pe.i16(e + 10);
    this.model = this.sub === 3 ? 0x1a9c : -1;
    this.hp = rec.hp;
    this.life = { hp: rec.hp, scene: w.scene ?? 0, count: -1 };
    const s1 = w.rand() & 1, r1 = w.rand() % 0x21;
    this.vx = s1 * -0xa0 + 0x60 - r1;
    const s2 = w.rand() & 1, r2 = w.rand() % 0x21;
    this.vz = s2 * -0xa0 + 0x60 - r2;
    this.group = rec.skeleton > 0 ? setUpItem(w, pe, rec.skeleton, a[0] ?? 0) : 0;
  }

  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  update(w: World) {
    this.life.hp = this.hp;
    if (outlived(w, this.life)) return this.remove();
    if (this.flags & 8 && !(this.flags & 0x40000000)) {
      this.flags &= ~8;
      if (this.frame === 0) {
        w.sound?.(this.pe.u32(0x005b5b14 + this.sub * 12));
        hitBurst(w, this.flags, this.pos, 1.5); // FUN_00459600(obj, …, 1.5)
        const st = statsOf(w, (this.flags & 2) === 0 ? 1 : 0);
        st.shots = Math.min(0x7fff, st.shots + 1); // FUN_004581a0
        if (this.type === 0 && this.model === 0x1a9c) {
          this.model = 0x1a9a;
          this.yaw = w.camYaw;
          const c = w.cursors?.[(this.flags & 2) === 0 ? 1 : 0] ?? w.cursors?.[0];
          if (c) w.addObject?.(new PropDebris(w, c, transformPoint(w.view, this.pos)[2]!));
        } else {
          this.frame = 1;
          if (this.model === 0x1a9a) {
            this.height = 1.5;
            this.pos[1] = f32(this.pos[1] - f32(7.540295));
          }
        }
      }
      this.flags = (this.flags | 0x40000000) >>> 0;
      boxBroken(w, this.pe, this.group, [...this.pos], { ...this.life }, this.flags);
    }
    this.flags = (this.flags & 0xfffffff9) >>> 0;
    if (this.frame > 0 && ++this.frame > w.motions.frames(this.motion) - 2 && this.group === 0) return this.remove();
    // the bob and the tilts
    const prev = this.phase;
    this.phase = (this.phase + 0x200) | 0;
    this.pos[1] = f32(Math.sin(prev * RAD) * this.amp + this.baseY);
    if ((this.phase & 0xffff) === 0) {
      const s1 = w.rand() & 1, r1 = w.rand() % 0x21;
      this.vx = s1 * -0x100 + 0x90 - r1;
      const s2 = w.rand() & 1, r2 = w.rand() % 0x21;
      this.vz = s2 * -0x100 + 0x90 - r2;
      this.amp = f32((w.rand() % 0x33) * f32(0.01) + 0.25);
    }
    this.vx = this.vx - Math.trunc((this.ax + this.vx) / 0x30);
    this.vz = this.vz - Math.trunc((this.az + this.vz) / 0x30);
    this.az += this.vz;
    this.ax += this.vx;
    const base = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.pos), this.az), this.yaw), this.ax);
    this.items = [];
    if (this.type === 0 && this.model >= 0 && this.frame === 0) this.items.push({ model: this.model, world: base });
    else if (this.frame === 0 && this.type === 7) this.items.push({ model: 0x185d, world: translateLocal(base, 0, f32(0.8), 0) });
    else {
      const m = w.motions.prop?.(this.motion, this.type);
      if (m) {
        const f = m.wrapFrame(this.frame);
        for (const n of poseProp(m, f, base, this.prevFrame, () => w.rand())) if (n.node.model > 0) this.items.push({ model: n.node.model, world: n.matrix });
        this.prevFrame = f;
      }
    }
    if (!(this.flags & 0x40000000)) {
      const a: Vec3 = [this.pos[0], f32(this.height + this.pos[1]), this.pos[2]];
      this.worldAnchor = a;
      this.anchor = transformPoint(w.view, a) as Vec3;
    }
  }

  private remove() {
    this.dead = true;
    this.items = [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Kind 59 (`FUN_00461c70`). */
export class ShotSphere implements GameObject {
  dead?: boolean;
  flags = 0x80000001;
  private readonly pos: Vec3;
  private readonly radius: number;
  private readonly life: LifeTime;

  constructor(rec: SpawnRecord, w: World) {
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.radius = f32(rec.skeleton * f32(0.1));
    this.life = { hp: rec.hp, scene: w.scene ?? 0, count: 0 };
  }

  update(w: World) {
    if (outlived(w, this.life)) {
      this.dead = true;
      return;
    }
    if (this.flags & 8) {
      this.flags &= ~8;
      w.sound?.(0xe16a9);
      hitBurst(w, this.flags, this.pos, 1); // FUN_00461c70
    }
    this.flags = (this.flags & 0xfffffff9) >>> 0;
  }

  shotTargets(w: World): ShotTarget[] {
    return [{ view: transformPoint(w.view, this.pos) as Vec3, radius: this.radius, obj: this }];
  }

  draw(): DrawItem[] {
    return [];
  }
}

/**
 * Type 0x44 (doors, `FUN_00464550` → @005b78b8[hp]) variants of Stage 3 — the record's extra data (+0x24) as d:
 *   9   `FUN_00464d40` / `FUN_004668c0`: model d+4 at its place; flag d+0x20 → it rises 0.8 a frame to 10 above; flag
 *       d+0x21 → gone.
 *   10  `FUN_00464db0` / `FUN_0045cff0`: model d+4 + n (n 0 … angle z, one a frame) at T · rotZ · rotY · rotX ·
 *       S(d+0x14, +0x18, +0x1c); gone after d+0 script changes or at camera path 0x94 time 0x1d6; in Stage 3 block 0xb
 *       two flames 0x184b + frame % 7 with it (T(0, −55.1, 0), then rotY 0x8000 · T(0, 0, −3)).
 *   11  `FUN_00464e50` / `FUN_00466ab0`: model d+4 turned to the record's yaw; flag d+0x21 → gone; flag d+0x20 → it
 *       rises (speed 0.5 + 0.01 a frame, to 35; model 0xa89: + 0.1 a frame, to 20) — model 0xa89 shakes (x / z by
 *       (rand % 401 − 200) / (rand % 101 − 50) · s · 0.01, s × 0.95 a frame, back to 1 below 0.001) until then.
 *   15  `FUN_004651b0`: nothing in Stage 3 blocks 1 / 4 / 8.
 */
export function createDoor3(rec: SpawnRecord, w: World): GameObject | undefined {
  if (rec.hp === 9 || rec.hp === 10 || rec.hp === 11) return new Door3(rec, w);
  return undefined;
}

class Door3 implements GameObject {
  dead?: boolean;
  private readonly kind: number;
  private readonly pos: Vec3;
  private readonly yaw: number;
  private readonly rz: number;
  private readonly model: number;
  private readonly up: number;
  private readonly gone: number;
  private readonly scale: Vec3;
  private readonly life: LifeTime;
  private n = 0;
  private speed = 0;
  private rising = false;
  private shake = 1;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    this.kind = rec.hp;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    const a = rec.angles ?? [0, 0, 0];
    this.yaw = a[1] ?? 0;
    this.rz = a[2] ?? 0;
    const t = rec.tail ?? new Uint8Array(0x24);
    const d = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const i8 = (o: number) => (o < t.byteLength ? (t[o]! << 24) >> 24 : 0);
    this.model = t.byteLength >= 6 ? d.getInt16(4, true) : -1;
    this.up = i8(0x20);
    this.gone = i8(0x21);
    this.scale = t.byteLength >= 0x20 ? [d.getFloat32(0x14, true), d.getFloat32(0x18, true), d.getFloat32(0x1c, true)] : [1, 1, 1];
    this.life = { hp: t.byteLength >= 2 ? d.getInt16(0, true) : 0, scene: w.scene ?? 0, count: 0 };
  }

  update(w: World) {
    const p = this.pos;
    this.items = [];
    if (this.kind === 9) {
      if (w.flags[this.gone] === 1) return this.remove();
      if (w.flags[this.up] === 1 && p[1] < 10) p[1] = f32(p[1] + f32(0.8));
      this.items.push({ model: this.model, world: translateLocal(identity(), ...p) });
    } else if (this.kind === 10) {
      if (outlived(w, this.life) || (w.camPath === 0x94 && w.camTime === 0x1d6)) return this.remove();
      const m = scaleLocal(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...p), 0), this.yaw), 0), ...this.scale);
      this.items.push({ model: this.model + this.n, world: m });
      if (w.stage === 3 && w.block === 0xb) {
        const f1 = translateLocal(m, 0, f32(-55.125), 0);
        this.items.push({ model: (w.frame % 7) + 0x184b, world: f1 });
        this.items.push({ model: (w.frame % 7) + 0x184b, world: translateLocal(rotateYLocal(f1, 0x8000), 0, 0, -3) });
      }
      if (++this.n > this.rz) this.n = 0;
    } else {
      if (w.flags[this.gone] === 1) return this.remove();
      let dx = 0, dz = 0;
      if (this.model === 0xa89 && w.flags[this.up] !== 1) {
        if (this.shake < f32(0.001)) this.shake = 1;
        dx = f32(f32(f32((w.rand() % 0x191) - 200) * this.shake) * f32(0.01));
        dz = f32(f32(f32((w.rand() % 0x65) - 50) * this.shake) * f32(0.01));
        this.shake = f32(this.shake * f32(0.95));
      }
      if (w.flags[this.up] === 1) {
        if (!this.rising) {
          this.rising = true;
          this.speed = 0.5;
        }
        const top = this.model === 0xa89 ? 20 : 35;
        if (p[1] < top) {
          this.speed = f32(this.speed + (this.model === 0xa89 ? f32(0.1) : f32(0.01)));
          p[1] = f32(this.speed + p[1]);
        }
      }
      this.items.push({ model: this.model, world: rotateYLocal(translateLocal(identity(), f32(dx + p[0]), p[1], f32(dz + p[2])), this.yaw) });
    }
  }

  private remove() {
    this.dead = true;
    this.items = [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
