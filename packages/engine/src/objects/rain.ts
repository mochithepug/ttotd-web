/**
 * Rain (`FUN_0047f3c0` at the stage's start, task `FUN_0047f1c0`): 50 drops around the camera, shown while
 * DAT_00a3b804 = 1 (event op 0x1D, `FUN_0044ef10`; Stage 1 turns it on in the street, blocks 0 and 1).
 *   Start: each drop at (rand % 20 − 10, rand % 50 − 25, rand % 25 − 35) — camera-relative, before the turn.
 *   Each frame while it rains (render group 0xe): y −= 2; at y ≤ −7 a new drop (the same three rand calls). The drop
 *   is turned by the camera yaw (DAT_00a149f0, rotY), moved to the eye (DAT_00a149e0..e8), and drawn facing the eye
 *   (FUN_0040bd10 of (dx, 0, dz) → yaw): T(p) · rotY(yaw) · rotZ(0x100) · S(1.5, 3.5, 1), model 0x53, alpha 0.5.
 * Nothing moves while it does not rain.
 */
import { identity, lookAngles, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

const f32 = Math.fround;
const DROPS = 50;

export class Rain implements GameObject {
  private readonly drops: [number, number, number][] = [];
  private items: DrawItem[] = [];

  /** FUN_0047f3c0: the drops placed at the stage's start. */
  constructor(rand: () => number) {
    for (let i = 0; i < DROPS; i++) this.drops.push(Rain.drop(rand));
  }

  private static drop(rand: () => number): [number, number, number] {
    const x = f32((rand() % 0x14) - 10), y = f32((rand() % 0x32) - 25), z = f32((rand() % 0x19) - 35);
    return [x, y, z];
  }

  update(w: World) {
    this.items = [];
    if (w.rain !== 1) return;
    const e = w.eye, turn = rotateYLocal(identity(), w.camYaw & 0xffff);
    for (let i = 0; i < DROPS; i++) {
      const d = this.drops[i]!;
      d[1] = f32(d[1] - 2);
      if (d[1] <= -7) this.drops[i] = Rain.drop(w.rand);
      const q = transformPoint(turn, this.drops[i]!);
      const p: [number, number, number] = [f32(q[0]! + e[0]), f32(q[1]! + e[1]), f32(q[2]! + e[2])];
      const yaw = lookAngles(f32(p[0] - e[0]), 0, f32(p[2] - e[2]))[1];
      const m = scaleLocal(rotateZLocal(rotateYLocal(translateLocal(identity(), ...p), yaw & 0xffff), 0x100), 1.5, 3.5, 1);
      this.items.push({ model: 0x53, world: m, alpha: 0.5, group: 0xe });
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
