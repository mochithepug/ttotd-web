/**
 * Objects pushing each other (`FUN_00410230`; re/notes/overview.md "Pushing").
 *
 * Every frame an object registers (`FUN_0040f8c0`: not flags 0x8000, in front of the camera) with its sphere — centre
 * +0x12c..+0x134 (zombies: (x, y + 3.5 + 1, z), +0.5 with +0x1370 bit 0x2000000; the chair: (x, y + r, z); the agile
 * zombie: (x, y + 1.4r, z) on the ground) and radius +0x128 (or +0x124 when 0). The next frame a mover tests its own
 * sphere (centre P, radius r) against that list, skipping itself, flags 0x80008000 and mesh objects (0x10): an
 * overlap |P − Q| ≤ r + R gives A = P + r·(Q − P)/|Q − P| and B = Q + R·(P − Q)/|P − Q|; the nearest (key
 * trunc(|P − Q|·10)) wins: n = (B − A) normalised, depth = |A − B| ≤ R ? r − |P − B| : |P − B| + r. The mover moves
 * by n·depth·0.1 (x, z; ×1.8 with its flags 0x18000000) and the other object is told (+0x138 by, +0x13c depth, +0x140
 * −n), moving by −n·depth·0.1 (×1.8 when the pusher has flags 0x18000000) on its next frame.
 * Movers: zombies with +0x1370 bit 0x40000000 (all from the set-up), the chair once flag 0x8000 is cleared, the agile
 * zombie on the ground (radius ×2/3; it only moves if the other has no flag 0x200000 or it is skeleton 0x18).
 * The frog's own (`FUN_00427e70`): objects/t11-frog.ts; out of walls and props' meshes (`FUN_0040ff10`): World.pushOut.
 */
import { transformPoint } from '@ttotd/formats';
import type { World } from './object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** An object that takes part in pushing. */
export interface Pushable {
  flags: number;
  dead?: boolean;
  /** Its sphere this frame (FUN_0040f8c0's +0x12c / +0x128), or undefined when not registered. */
  pushSphere(w: World): { centre: Vec3; radius: number } | undefined;
  /** +0x138 / +0x13c / +0x140: who pushed it, how deep, which way (set by another's test). */
  pushedBy?: { by: Pushable; depth: number; dir: Vec3 };
}

export interface PushEntry {
  obj: Pushable;
  flags: number;
  centre: Vec3;
  radius: number;
}

export const isPushable = (o: unknown): o is Pushable => typeof o === 'object' && o !== null && typeof (o as Pushable).pushSphere === 'function';

/** FUN_0040f8c0's list for the next frame: registered, not flags 0x8000, in front of the camera. */
export function collectPushList(objects: readonly unknown[], w: World): PushEntry[] {
  const out: PushEntry[] = [];
  for (const o of objects) {
    if (!isPushable(o) || o.dead || o.flags & 0x8000) continue;
    const s = o.pushSphere(w);
    if (!s) continue;
    if (transformPoint(w.view, s.centre)[2] > 0 && !(o.flags & 0x10)) continue;
    out.push({ obj: o, flags: o.flags, centre: [...s.centre] as Vec3, radius: s.radius });
  }
  return out;
}

/** FUN_00410230: the nearest overlap of sphere (p, r) in last frame's list; tells that object it was pushed. */
export function pushTest(w: World, self: Pushable, p: Vec3, r: number): { dir: Vec3; depth: number; other: Pushable } | undefined {
  let best: { key: number; A: Vec3; n: Vec3; dPB: number; dAB: number; e: PushEntry } | undefined;
  for (const e of w.pushList ?? []) {
    if (e.obj === self || e.flags & 0x80008000 || e.flags & 0x10) continue;
    const q = e.centre, R = e.radius;
    const dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2];
    const d = f32(Math.hypot(dx, dy, dz));
    if (d > f32(r + R) || d === 0) continue;
    const A: Vec3 = [p[0] - (dx / d) * r, p[1] - (dy / d) * r, p[2] - (dz / d) * r];
    const B: Vec3 = [q[0] + (dx / d) * R, q[1] + (dy / d) * R, q[2] + (dz / d) * R];
    const key = Math.trunc(f32(d * 10));
    if (best && best.key <= key) continue;
    best = {
      key, A, n: [B[0] - A[0], B[1] - A[1], B[2] - A[2]],
      dPB: Math.hypot(p[0] - B[0], p[1] - B[1], p[2] - B[2]),
      dAB: Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]),
      e,
    };
  }
  if (!best) return undefined;
  const depth = f32(best.dAB <= best.e.radius ? r - best.dPB : best.dPB + r);
  const len = Math.hypot(...best.n);
  if (len === 0) return undefined;
  const dir = best.n.map((v) => f32(v / len)) as Vec3;
  best.e.obj.pushedBy = { by: self, depth, dir: [-dir[0], -dir[1], -dir[2]] };
  return { dir, depth, other: best.e.obj };
}

/** The pushed move (+0x138 set): −n·depth·0.1, ×1.8 when the pusher has flags 0x18000000. Returns the move. */
export function takePush(o: Pushable, pos: Vec3): boolean {
  const p = o.pushedBy;
  if (!p) return false;
  let k = f32(p.depth * f32(0.1));
  if (p.by.flags & 0x18000000) k = f32(k * f32(1.8));
  for (let i = 0; i < 3; i++) pos[i] = f32(k * p.dir[i]! + pos[i]!);
  o.pushedBy = undefined;
  return true;
}
