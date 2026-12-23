/**
 * Type 0x15 — a row of floating boards (set-up `FUN_0042ecc0`, task `FUN_0042ee30`; Stage 2 blocks 16, 20, 39).
 * Tail: i16 model, i32 collision mesh, i16 sub-behaviour (@005a1ce0; Stage 2: 0, none), i16 camera path + i16 time
 * that remove them, …, i16 flag (+0x12), f32 ×3 the spacing (+0x18), byte count (+0x24), byte how many stay (+0x25),
 * i16 the sinking step (+0x26). Board i (from the last) at the record + i · spacing; the ones beyond the first
 * "stay" get a countdown 0, step, 2·step … that runs once the flag is set — at 0 the board is gone (every third with
 * the splash kind 1 ×0.7, facing the player's way).
 * Each frame: the water height (objects/water.ts, + 2.5) at (x ± 20, z ± 5); the board at their mean, turned towards
 * the plane of the highest corner and its two neighbours by at most 0x60 a frame; drawn T · rotX · rotZ · rotY, the
 * mesh registered with that matrix (flags 0x51).
 * The Stage 2 boss's feet (World.footWeights) press on the board they stand over (its z ± 5): it tilts towards them, by
 * distance · weight · 0.65536, and sinks by weight · 0.005, a quarter of the way a frame. Let go, it rocks by a cosine
 * (0x400 a frame; the exe means it to die down but tests the cosine for exactly 0, so it goes on).
 */
import { identity, mul, rotateXLocal, rotateYLocal, rotateZLocal, transformDir, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { waterHeight, Splash } from './water.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const SEGA = 65536 / (2 * Math.PI);

export class Board implements GameObject {
  dead?: boolean;
  flags = 0x51;
  private readonly pos: Vec3;
  private pitch: number;
  private roll: number;
  private readonly yaw: number;
  private timer: number;
  private items: DrawItem[] = [];
  collision?: { mesh: number; matrix: Mat4; owner: Board };

  /** The boss's weight on it (task +0x10 … +0x30): the tilt about an axis, the sinking, and the rocking after it. */
  private tilt = 0;
  private axis: Vec3 = [1, 0, 0];
  private sink = 0;
  private pressed = false;
  private rock = { tilt: 0, sink: 0, phase: 0 };

  private readonly idx: number;
  private readonly d: DataView;

  constructor(rec: SpawnRecord, idx: number, d: DataView, timer: number) {
    this.idx = idx;
    this.d = d;
    const s = [d.getFloat32(0x18, true), d.getFloat32(0x1c, true), d.getFloat32(0x20, true)];
    this.pos = [0, 1, 2].map((k) => f32(idx * s[k]! + rec.pos![k]!)) as Vec3;
    const a = rec.angles ?? [0, 0, 0];
    [this.pitch, this.yaw, this.roll] = [a[0], a[1], a[2]];
    this.timer = timer;
  }

  update(w: World) {
    const d = this.d;
    if (w.camPath === d.getInt16(0xa, true) && w.camTime === d.getInt16(0xc, true)) return this.remove();
    if (this.timer >= 0 && w.flags[d.getInt16(0x12, true)]) {
      if (this.timer-- === 0) {
        if ((d.getInt8(0x24) - this.idx) % 3 === 1) {
          const e = w.player ?? w.eye;
          const yaw = Math.round(Math.atan2(this.pos[0] - e[0], this.pos[2] - e[2]) * SEGA) & 0xffff;
          w.addObject?.(new Splash(w, [...this.pos], [0, yaw, 0], 1, f32(0.7)));
          w.shakeStart = 6; // DAT_00a3b84c
        }
        return this.remove();
      }
    }
    const p = this.pos;
    const h = (x: number, z: number) => f32((waterHeight(w, [x, p[1], z]) ?? p[1] - 2.5) + 2.5);
    // corners: (+20, +5), (+20, −5), (−20, −5), (−20, +5) — FUN_0042f910 each
    const c: Vec3[] = [[p[0] + 20, h(p[0] + 20, p[2] + 5), p[2] + 5], [p[0] + 20, h(p[0] + 20, p[2] - 5), p[2] - 5], [p[0] - 20, h(p[0] - 20, p[2] - 5), p[2] - 5], [p[0] - 20, h(p[0] - 20, p[2] + 5), p[2] + 5]];
    const y = f32((c[0]![1] + c[1]![1] + c[2]![1] + c[3]![1]) * 0.25);
    // the surface's slopes → the angles it eases to
    const sx = ((c[0]![1] + c[1]![1]) - (c[2]![1] + c[3]![1])) / 2 / 40, sz = ((c[0]![1] + c[3]![1]) - (c[1]![1] + c[2]![1])) / 2 / 10;
    const ease = (cur: number, want: number) => {
      const dd = ((((Math.round(want) - cur) % 0x10000) + 0x18000) % 0x10000) - 0x8000;
      return (cur + Math.max(-0x60, Math.min(0x60, dd))) & 0xffff;
    };
    this.pitch = ease(this.pitch, -Math.atan(sz) * SEGA);
    this.roll = ease(this.roll, Math.atan(sx) * SEGA);
    this.press(w, y);
    let m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), p[0], f32(y - this.sink), p[2]), this.pitch), this.roll), this.yaw);
    if (this.tilt !== 0) m = mul(aboutAxis(this.axis, this.tilt), m);
    this.items = [{ model: d.getInt16(0, true) & 0xffff, world: m }];
    const mesh = d.getInt32(4, true);
    if (mesh !== -1) this.collision = { mesh: mesh >>> 0, matrix: m, owner: this };
  }

  private press(w: World, y: number) {
    const p = this.pos;
    let m = this.tilt !== 0 ? aboutAxis(this.axis, -this.tilt) : identity(), sink = 0;
    for (const f of w.footWeights ?? []) {
      const [x, fy, z] = f.at;
      if (f.weight === 0 || z > p[2] + 5 || z < p[2] - 5) continue;
      const d = Math.hypot(x - p[0], fy - y, z - p[2]);
      m = mul(aboutAxis([z - p[2], 0, p[0] - x], Math.trunc(d * f.weight * f32(0.65536))), m);
      sink = f32(f.weight * f32(0.005) + sink);
    }
    if (sink === 0) {
      const r = this.rock;
      if (this.pressed) [r.tilt, r.sink, r.phase] = [this.tilt, this.sink, 0];
      this.pressed = false;
      const c = Math.cos((r.phase += 0x400) / SEGA);
      if (r.tilt !== 0) this.tilt = Math.trunc(c * r.tilt);
      if (r.sink !== 0) this.sink = f32(c * r.sink);
      return;
    }
    this.pressed = true;
    this.rock.tilt = this.rock.sink = 0;
    const lean = (a: Mat4) => {
      const v = transformDir(a, [0, 1, 0]);
      return { axis: [v[2]!, 0, -v[0]!] as Vec3, angle: Math.trunc(Math.atan(Math.hypot(v[0]!, v[2]!)) * SEGA) };
    };
    const want = lean(m), part = Math.trunc(want.angle / 4);
    if (this.tilt === 0) {
      this.tilt = part;
      if (part !== 0) this.axis = want.axis;
    } else {
      let a = aboutAxis(this.axis, this.tilt);
      if (part !== 0) a = mul(aboutAxis(want.axis, part), a);
      const now = lean(a);
      [this.tilt, this.axis] = [now.angle, now.axis];
    }
    this.sink = f32((sink - this.sink) * 0.25 + this.sink);
  }

  private remove() {
    this.dead = true;
    this.items = [];
    this.collision = undefined;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_004c2150: a turn by `angle` about an axis (none for a zero axis). */
function aboutAxis(axis: Vec3, angle: number): Mat4 {
  const n = Math.hypot(...axis);
  if (n === 0) return identity();
  const [x, y, z] = axis.map((v) => v / n) as Vec3, c = Math.cos(angle / SEGA), s = Math.sin(angle / SEGA), k = 1 - c;
  const m = identity();
  [m[0], m[1], m[2]] = [x * x * k + c, z * s + y * x * k, z * x * k - y * s];
  [m[4], m[5], m[6]] = [y * x * k - z * s, y * y * k + c, x * s + z * y * k];
  [m[8], m[9], m[10]] = [y * s + z * x * k, z * y * k - x * s, z * z * k + c];
  return m;
}

/** FUN_0042ecc0: the boards (the first returned, the rest through w.addObject). */
export function createType15(rec: SpawnRecord, w: World): GameObject | undefined {
  const t = rec.tail;
  if (!rec.pos || !t || t.byteLength < 0x28) return undefined;
  const d = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const n = d.getInt8(0x24), stay = d.getInt8(0x25), step = d.getInt16(0x26, true);
  w.footWeights = undefined;
  const boards: Board[] = [];
  let timer = 0;
  for (let left = n; left > 0; left--) {
    const i = left - 1;
    let tm = -1;
    if (stay < left) {
      tm = timer;
      timer += step;
    }
    boards.push(new Board(rec, i, d, tm));
  }
  const [first, ...rest] = boards;
  for (const b of rest) w.addObject?.(b);
  return first;
}
