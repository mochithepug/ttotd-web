/**
 * Small scenery objects with their own spawn types.
 *
 * Type 0x33 (`FUN_004216f0` → by record hp; the record data +0x1394 = tail {i32 model, i32 collision mesh or −1,
 * f32 radius, …}):
 *   hp 4 `FUN_00422280` — a chair (block 1: model 0x10a1): T(pos) · rotZ · rotY · rotX (record angles); removed when
 *     flag tail +0xd is set; registered for the shot (radius tail +8 when it has no mesh). Once flag tail +0xc is
 *     set (flag 0x8000 cleared), characters walking into it push it (`FUN_004223e0` — the character collision is not
 *     ported, so it stays put).
 *   hp 2 `FUN_00422120` — a fixed model (blocks 5, 11, 14): T(pos) · rotZ · rotY · rotX; removed at camera time
 *     tail +0xc or by flag tail +0x11.
 * Type 0x52 (`FUN_0042d020` / `FUN_0042d100`) — a mouse (block 1, mouse.bin): models 0x13d3 … 0x13dc looping from a
 *   random one, running 0.4 a frame along its yaw; every 100 frames (count % 100 = 99) 40 % to stop for 0x3c frames,
 *   then turn by (rand & 0xfff) − (rand & 0xfff); gone after 600 frames. Tail short 0 ≥ 2: removed at once.
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type SpawnRecord } from '@ttotd/formats';
import { GroundEffect } from './effects.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { ShotTarget } from '../core/shot.ts';
import { pushTest, takePush, type Pushable } from '../core/push.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = (2 * Math.PI) / 65536;

const place = (p: readonly number[], a: readonly number[]) =>
  rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), p[0]!, p[1]!, p[2]!), a[2]!), a[1]!), a[0]!);

/** Type 0x33 hp 4 / hp 2. */
export class Furniture implements GameObject {
  dead?: boolean;
  flags = 1;
  private readonly pos: Vec3;
  private readonly angles: Vec3;
  private readonly model: number;
  private readonly radius: number;
  private readonly pushFlag: number;
  /** +0x138 (core/push.ts). */
  pushedBy?: Pushable['pushedBy'];
  private readonly removeFlag: number;
  private readonly removeTime: number;
  private readonly chair: boolean;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord) {
    const t = rec.tail!;
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.angles = [...(rec.angles ?? [0, 0, 0])] as Vec3;
    this.model = dv.getInt32(0, true);
    this.chair = rec.hp === 4;
    this.radius = this.chair && dv.getInt32(4, true) === -1 ? dv.getFloat32(8, true) : 0;
    this.removeFlag = this.chair ? dv.getUint8(0xd) : dv.getUint8(0x11);
    this.pushFlag = this.chair ? dv.getUint8(0xc) : -1;
    this.removeTime = this.chair ? -2 : dv.getInt32(0xc, true);
    this.flags = rec.param | 1;
  }

  update(w: World) {
    if (w.flags[this.removeFlag] === 1 || (this.removeTime !== -2 && w.camTime === this.removeTime)) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (this.chair) {
      // FUN_00422280: flag tail +0xc clears 0x8000; then FUN_004223e0 — pushed, and pushing away (x, z)
      if (w.flags[this.pushFlag] === 1) this.flags &= ~0x8000;
      if (!(this.flags & 0x8000)) {
        takePush(this, this.pos);
        const s = this.pushSphere();
        const hit = s && pushTest(w, this, s.centre, s.radius);
        if (hit) {
          const k = f32(hit.depth * f32(0.1));
          this.pos[0] = f32(hit.dir[0] * k + this.pos[0]);
          this.pos[2] = f32(hit.dir[2] * k + this.pos[2]);
        }
        // FUN_0040ff10: out of the area's collision meshes
        const s2 = this.pushSphere();
        const out = s2 && w.pushOut?.(s2.centre, s2.radius);
        if (out) for (let k = 0; k < 3; k++) this.pos[k] = f32(out.dir[k]! * out.depth + this.pos[k]!);
      }
    }
    this.items = [{ model: this.model, world: place(this.pos, this.angles) }];
  }

  /** FUN_00422500: the chair's sphere (x, y + r, z), radius tail +8. */
  pushSphere(): { centre: Vec3; radius: number } | undefined {
    return this.chair && this.radius > 0 && !this.dead ? { centre: [this.pos[0], f32(this.radius + this.pos[1]), this.pos[2]], radius: this.radius } : undefined;
  }

  /** FUN_0040f8c0 (the chair): its position, radius tail +8. */
  shotTargets(w: World): ShotTarget[] {
    return this.chair && this.radius > 0 && !this.dead && !(this.flags & 0x8000) ? [{ view: transformPoint(w.view, this.pos) as Vec3, radius: this.radius, obj: this }] : [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Type 0x52: a mouse. */
export class Mouse implements GameObject {
  dead?: boolean;
  private readonly pos: Vec3;
  private yaw: number;
  private vel: [number, number];
  private model: number;
  private stopped = false;
  private wait = 0;
  private count = 0;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.yaw = rec.angles?.[1] ?? 0;
    this.vel = this.speed();
    this.model = (w.rand() % 10) + 0x13d3;
    const t = rec.tail;
    if (t && t.byteLength >= 2 && new DataView(t.buffer, t.byteOffset).getInt16(0, true) >= 2) this.dead = true;
  }

  private speed(): [number, number] {
    return [f32(Math.sin(this.yaw * RAD) * f32(0.4)), f32(Math.cos(this.yaw * RAD) * f32(0.4))];
  }

  update(w: World) {
    if (!this.stopped) {
      this.pos[0] = f32(this.vel[0] + this.pos[0]);
      this.pos[2] = f32(this.vel[1] + this.pos[2]);
      if (++this.model > 0x13dc) this.model = 0x13d3;
      if (this.count % 100 === 99 && w.rand() % 10 < 4) {
        this.stopped = true;
        this.model = 0x13d3;
      }
    } else if (++this.wait > 0x3c) {
      this.stopped = false;
      this.wait = 0;
      const a = w.rand() & 0xfff, b = w.rand() & 0xfff;
      this.yaw += a - b;
      this.vel = this.speed();
    }
    this.items = [{ model: this.model, world: rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw) }];
    if (++this.count > 600) {
      this.dead = true;
      this.items = [];
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * Type 0x33 hp 1 — a boat (`FUN_004218f0`; DAT_00a14394 = it, the zombies of behaviour 29 ride on it). Tail: i32
 * model, i32 collision mesh (not ported), f32 radius, i32 object path, f32 end time, f32 burst time (−1 none), i32
 * time of flag 0x10000000, i32 camera time it goes, u8 flag → 0x10000000, u8 flag → gone, f32 ×6 the burst's place.
 * FUN_00421f70: from the camera time − 1, one a frame along the path to the end time (then it stays): position and
 * angles from the path; scale 2.5 for 0x1ae9 / 0x1aea (0x1aea turned +0x4000), 0x1e53 5 along −x. Flag 0x10000000
 * (the riders get off) at the flag time or with the tail's flag. At the burst time: the effect 0x44 (0x45 for 0x1e53)
 * at the burst place; 20 frames on, the flames 0x1d71 … 0x1d98 there facing the player. While moving, the wakes
 * 0x279 … 0x28e and 0x28f … 0x2a4 at T · R · T(0, 0, 25) · S(0.6, 0.5, 0.7). Drawn T · rotZ · rotY · rotX · S.
 * 0x1e53 (Stage 5's car) without wakes, with its parts: the steering wheel 0x8ca, the two axles 0x8fc turning 0x2000 a frame,
 * 0x1e4f / 0x1e52 at its sides. Not ported: its collision mesh (only the shot would use it).
 */
export class Boat implements GameObject {
  dead?: boolean;
  flags = 0x80000001;
  pos: Vec3 = [0, 0, 0];
  angles: Vec3 = [0, 0, 0];
  private time = 0;
  private state = 0;
  private scale = 1;
  private burstT = 0;
  private flame = 0x1d71;
  private wake = [0x279, 0x28f];
  /** +0x1360: the car wheels' turn. */
  private wheel = 0;
  private items: DrawItem[] = [];
  private readonly t: DataView;
  private readonly model: number;

  constructor(rec: SpawnRecord, w: World) {
    const tail = rec.tail!;
    this.t = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    this.model = this.t.getInt32(0, true);
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    w.boat = this;
  }

  update(w: World) {
    const t = this.t;
    const f = (o: number) => t.getFloat32(o, true);
    w.boat = this;
    if (w.flags[t.getUint8(0x20)] === 1 || t.getInt32(0x18, true) === this.time) this.flags |= 0x10000000;
    if (t.getInt32(0x14, true) !== -0x40800000 && this.time === f(0x14) && !(this.flags & 0x40000000)) {
      const p: Vec3 = [f(0x24), f(0x28), f(0x2c)];
      if (this.model === 0x1e53) w.sound?.(0x523a9);
      w.addObject?.(new GroundEffect(w, { pos: p, kind: this.model === 0x1e53 ? 0x45 : 0x44, facing: this.model === 0x1e53 ? 2 : 0, angles: [t.getInt32(0x30, true), t.getInt32(0x34, true)] }));
      this.burstT = 0;
      this.flags |= 0x40000000;
    }
    this.items = [];
    if (this.flags & 0x40000000 && ++this.burstT >= 0x14) {
      if (this.burstT === 0x14) w.sound?.(0x723a9);
      const p: Vec3 = [f(0x24), f(0x28), f(0x2c)];
      const e = w.player ?? w.eye;
      const yaw = Math.round((Math.atan2(e[0] - p[0], e[2] - p[2]) / RAD)) & 0xffff;
      if (++this.flame > 0x1d98) this.flame = 0x1d71;
      this.items.push({ model: this.flame, world: rotateYLocal(translateLocal(identity(), ...p), yaw) });
    }
    if (w.flags[t.getUint8(0x21)] === 1 || w.camTime === t.getInt32(0x1c, true)) {
      if (this.flags & 0x40000000) w.sound?.(0x823a9);
      this.dead = true;
      if (w.boat === this) w.boat = undefined;
      return;
    }
    // FUN_00421f70
    if (this.state === 0) {
      this.time = w.camTime - 1;
      if (this.model === 0x1e53) w.sound?.(0x423a9);
      this.state = 1;
    }
    if (this.state === 1) {
      this.time = f32(this.time + 1);
      if (f(0x10) <= this.time) this.state = 2;
      else {
        const s = w.path(t.getInt32(0xc, true), this.time);
        if (s) {
          this.pos = [...s.pos];
          this.angles = [s.angles[0] & 0xffff, s.angles[1] & 0xffff, s.angles[2] & 0xffff];
          this.scale = 1;
          if (this.model === 0x1ae9) this.scale = 2.5;
          else if (this.model === 0x1aea) [this.scale, this.angles[1]] = [2.5, s.angles[1] + 0x4000];
          else if (this.model === 0x1e53) this.pos[0] = f32(this.pos[0] - 5);
        }
      }
    }
    const m = place(this.pos, this.angles);
    const k = this.scale;
    this.items.push({ model: this.model, world: k === 1 ? m : scaleLocal(m, k, k, k) });
    if (this.model === 0x1e53) {
      const part = (model: number, x: number, y: number, z: number, turn = 0) => this.items.push({ model, world: rotateXLocal(translateLocal(m, f32(x), f32(y), f32(z)), turn) });
      this.wheel = (this.wheel + 0x2000) & 0xffff;
      part(0x8ca, -5.2664, 8.3328, 6.717, -0x2d3a);
      part(0x8fc, 0, 3.5437, 17.0281, this.wheel);
      part(0x8fc, 0, 3.5437, -12.384, this.wheel);
      part(0x1e4f, 10, 6.216, 6.878);
      part(0x1e52, -10, 6.216, 6.878);
    } else if (this.state === 1) {
      const wm = scaleLocal(translateLocal(m, 0, 0, 25), f32(0.6), 0.5, f32(0.7));
      for (const [i, lo, hi] of [[0, 0x279, 0x28e], [1, 0x28f, 0x2a4]] as const) {
        this.items.push({ model: this.wake[i]!, world: wm });
        if (++this.wake[i]! > hi) this.wake[i] = lo;
      }
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * Type 0x33 hp 3 (`FUN_004221d0`): the wet splash 0x62 facing the eye at the record's place, at once. Hp 5
 * (`FUN_00422210`): the effect 0x44 there when the camera time reaches tail i32 +0.
 */
export class PlacedEffect implements GameObject {
  dead?: boolean;
  private readonly pos: Vec3;
  private readonly at: number | undefined;
  constructor(rec: SpawnRecord) {
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    const t = rec.tail;
    this.at = rec.hp === 5 && t && t.byteLength >= 4 ? new DataView(t.buffer, t.byteOffset).getInt32(0, true) : undefined;
  }
  update(w: World) {
    if (this.at === undefined) w.addObject?.(new GroundEffect(w, { pos: this.pos, kind: 0x62, facing: 1 }));
    else if (w.camTime === this.at) w.addObject?.(new GroundEffect(w, { pos: this.pos, kind: 0x44, facing: 0 }));
    else return;
    this.dead = true;
  }
  draw(): DrawItem[] {
    return [];
  }
}

/**
 * Type 0x33 hp 7 / 8 / 9 (Stage 5), 12 / 13 (Stage 6: `FUN_00422940` hp 8's with sound 0x2725a9 first; `FUN_00422a40` hp
 * 9's without its first sound):
 *   7 `FUN_00422590` — a sound list in the record data: 8-byte entries {i16 mode (0: after n frames, 1: at camera time
 *     n), i16 n, u32 sound}; each plays (FUN_00495660) and the next follows; mode −1 ends it.
 *   8 `FUN_004226e0` — an explosion: sound 0x1523a9, 20 frames later 0x2f16a9; flipbook 0x17fe…0x1839 at T · rotY ·
 *     rotX · rotZ (record angles) · ×10, gone at its end.
 *   9 `FUN_004227f0` — a fire: sound 0x723a9; flipbook 0x1d71…0x1d98 looping, ×10; the record data {i16 mode, i16 n}
 *     ends it (after n frames / at camera time n) with sound 0x823a9.
 */
export class Effect33 implements GameObject {
  dead?: boolean;
  private state = 0;
  private t = 0;
  private entry = 0;
  private model = 0;
  private items: DrawItem[] = [];
  private readonly hp: number;
  private readonly tail: Uint8Array;
  private readonly pos: Vec3;
  private readonly ang: Vec3;

  constructor(rec: SpawnRecord) {
    this.hp = rec.hp;
    this.tail = rec.tail ?? new Uint8Array(0);
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.ang = [...(rec.angles ?? [0, 0, 0])] as Vec3;
  }

  private i16(o: number) {
    return o + 2 <= this.tail.byteLength ? new DataView(this.tail.buffer, this.tail.byteOffset).getInt16(o, true) : -1;
  }
  private u32(o: number) {
    return o + 4 <= this.tail.byteLength ? new DataView(this.tail.buffer, this.tail.byteOffset).getUint32(o, true) : 0;
  }
  /** {mode, n} at `o` reached this frame (mode 0 counts frames on `t`). */
  private due(w: World, o: number) {
    const mode = this.i16(o), n = this.i16(o + 2);
    return (mode === 0 && ++this.t === n) || (mode === 1 && w.camTime === n);
  }

  update(w: World) {
    this.items = [];
    if (this.hp === 7) {
      const o = this.entry * 8;
      if (this.due(w, o)) {
        w.sound?.(this.u32(o + 4));
        this.entry++;
        this.t = 0;
        if (this.i16(this.entry * 8) === -1) this.dead = true;
      }
      return;
    }
    if (this.hp === 8 || this.hp === 12) {
      if (this.state === 0) {
        w.sound?.(this.hp === 8 ? 0x1523a9 : 0x2725a9);
        this.state = 1;
        this.t = 0x14;
        this.model = 0x17fd;
      } else if (this.state === 1 && --this.t < 1) {
        w.sound?.(0x2f16a9);
        this.state = 2;
      }
      if (++this.model > 0x1839) {
        this.dead = true;
        return;
      }
    } else {
      if (this.state === 0) {
        if (this.hp === 9) w.sound?.(0x723a9);
        this.state = 1;
        this.t = 0;
        this.model = 0x1d70;
      } else if (this.state === 1 && this.due(w, 0)) {
        w.sound?.(0x823a9);
        this.dead = true;
        return;
      }
      if (++this.model > 0x1d98) this.model = 0x1d71;
    }
    const [ax, ay, az] = this.ang;
    const m = scaleLocal(rotateZLocal(rotateXLocal(rotateYLocal(translateLocal(identity(), ...this.pos), ay), ax), az), 10, 10, 10);
    this.items = [{ model: this.model, world: m }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * Type 0x33 hp 11 (`FUN_00422b80`, the ending's first script): the ending's music — 0x1000000c when every player's
 * DAT_00a143cc (stats +0xc) grades 0 (FUN_00423f10: ≥ 80000), else 0x1000000d — and gone. In Typing mode that field
 * only counts (FUN_00484b00(p, 1)), so it is always 0x1000000d.
 */
export class EndingMusic implements GameObject {
  dead?: boolean;
  update(w: World) {
    w.sound?.(0x1000000d);
    this.dead = true;
  }
  draw(): DrawItem[] {
    return [];
  }
}
