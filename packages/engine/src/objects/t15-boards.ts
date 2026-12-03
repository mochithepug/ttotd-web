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
 * Not ported: the bob from the wading ripples (DAT_00a11a80 …: the boss's and the zombies' steps), the screen shake
 * (DAT_00a3b84c) at a splash.
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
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
    const m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), p[0], y, p[2]), this.pitch), this.roll), this.yaw);
    this.items = [{ model: d.getInt16(0, true) & 0xffff, world: m }];
    const mesh = d.getInt32(4, true);
    if (mesh !== -1) this.collision = { mesh: mesh >>> 0, matrix: m, owner: this };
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

/** FUN_0042ecc0: the boards (the first returned, the rest through w.addObject). */
export function createType15(rec: SpawnRecord, w: World): GameObject | undefined {
  const t = rec.tail;
  if (!rec.pos || !t || t.byteLength < 0x28) return undefined;
  const d = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const n = d.getInt8(0x24), stay = d.getInt8(0x25), step = d.getInt16(0x26, true);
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
