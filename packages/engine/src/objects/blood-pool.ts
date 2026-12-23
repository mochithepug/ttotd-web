/**
 * The green pool a dead zombie leaves (`FUN_00412a70`, started by the sinking corpse `FUN_00443f70` in typing mode
 * with the gore setting DAT_00a3c1e3 < 1). At the corpse's aim point x / z (+0x100 / +0x108), its height + 0.05,
 * turned by its yaw; scale +0x118 = 1. Drawn in render mode 0xC.
 *   `FUN_00412b10` (+0x1334 from 0x78 down to 0): a = trunc(t · 136.53) (0x4000 → 0), the puddle 0x1AEC scaled
 *     (cos a · 4, 1, cos a · 4) — it spreads — and four bubble patches 0x166E + (DAT_00a143b0 + 0 / 8 / 0x18 / 0x10)
 *     % 30 at (±d, 0, 2d) / (±d, 0, −2d), d = 2 sin a, scaled 0.5 — they gather at the middle;
 *   `FUN_00412de0` (30 frames): the puddle at (4, 1, 4), one bubble patch at the middle scaled 0.3;
 *   `FUN_00412f00` (40 frames): alpha 1 − 0.025 a frame, the puddle (cos a · 4, 1, cos a · 4) with a = trunc(t ·
 *     409.6) — it shrinks — and the middle bubbles; then gone.
 */
import { identity, rotateYLocal, scaleLocal, translateLocal, type Mat4 } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = 9.587379924285257e-5;
const PUDDLE = 0x1aec, BUBBLES = 0x166e;

/** FUN_00412a70 with rig flag +0x1fc & 4 (zombies): the floor below y + 20, else y. */
export function poolFloor(w: World, p: readonly number[]): number {
  const y = w.floorAt?.(p[0]!, Math.fround(p[1]! + 20), p[2]!);
  return y !== undefined && Number.isFinite(y) ? y : p[1]!;
}

export class BloodPool implements GameObject {
  dead?: boolean;
  private phase = 0;
  private t = 0x78;
  private alpha = 1;
  private items: DrawItem[] = [];
  private readonly pos: Vec3;
  private readonly yaw: number;
  private readonly scale: number;

  /** `scale` +0x118: 1 from a corpse (FUN_00412a70); FUN_00413050's argument from a flying head (0.25 / 0.5). */
  constructor(pos: Vec3, yaw: number, scale = 1) {
    this.pos = pos;
    this.yaw = yaw;
    this.scale = scale;
  }

  update(w: World) {
    // FUN_00412a70 / FUN_00413050: only with the blood effects fully on (DAT_00a3c1e3 < 1) in the game screen
    if ((w.settings?.blood ?? 0) >= 1) {
      this.dead = true;
      this.items = [];
      return;
    }
    const frame = w.animFrame ?? 0, s = this.scale;
    const base = rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw & 0xffff);
    const put = (model: number, m: Mat4) => this.items.push(this.alpha < 1 ? { model, world: m, alpha: this.alpha } : { model, world: m });
    const bubbles = (n: number) => BUBBLES + (n % 0x1e);
    this.items = [];
    if (this.phase === 0) {
      if (--this.t === 0) this.phase = 1;
      const a = Math.trunc(f32(this.t * f32(136.53334))) * RAD;
      const x = f32(Math.cos(a) * s * 4);
      put(PUDDLE, scaleLocal(base, x, s, x));
      const d = f32(f32(Math.sin(a) * s) * 2), b = f32(s * 0.5);
      for (const [dx, dz, k] of [[d, 2 * d, 0], [-d, 2 * d, 8], [d, -2 * d, 0x18], [-d, -2 * d, 0x10]] as const)
        put(bubbles(frame + k), scaleLocal(translateLocal(base, dx, 0, dz), b, b, b));
      return;
    }
    if (this.phase === 1) {
      if (++this.t === 0x1e) {
        this.phase = 2;
        this.t = 0;
      }
      put(PUDDLE, scaleLocal(base, s * 4, s, s * 4));
      put(bubbles(frame), scaleLocal(base, s * 0.3, s * 0.3, s * 0.3));
      return;
    }
    if (++this.t === 0x28) {
      this.dead = true;
      return;
    }
    const a = Math.trunc(f32(this.t * f32(409.6))) * RAD;
    const x = f32(Math.cos(a) * s * 4);
    this.alpha = f32(this.alpha - f32(0.025));
    put(PUDDLE, scaleLocal(base, x, s, x));
    put(bubbles(frame), scaleLocal(base, s * 0.3, s * 0.3, s * 0.3));
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
