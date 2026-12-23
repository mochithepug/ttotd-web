/**
 * Type 0x2b (set-up `FUN_004259f0` → by record hp): a light of the second light set. Each takes a slot (FUN_00472610:
 * the first free from 3 of 16, @00a10c20) and, while the set is on (event op 0x14, DAT_00a11852), fills it each frame;
 * off, the slot is disabled. Gone (slot freed, FUN_00472650) at its end:
 *   0 `FUN_00425a40` (Stage 2 block 11): a flickering point light at (−896.8, 4.1, −1071.4), diffuse (0.2, 0.6, 8),
 *     attenuation (0.1, 0, k·1e-4) with k = rand & 7 picked again every (rand & 15) + 3 frames, range 100; ends at flag
 *     0xe1.
 *   1 `FUN_00425bb0` (Stage 4 block 10): a spot at (−125, −25, −670) along rotX(0x4000)·(0, 0, 1), diffuse 10,
 *     attenuation (0.1, 0, 0), range 65536; ends at camera path 0xbf time ≥ 0x6e or 0xc2 time ≥ 0x82.
 *   2 `FUN_00425d20` (Stage 5 block 0): a spot at (762.2, 2616, −9778.5) along rotY(0x400)·rotX(0x6f00)·(0, 0, 1),
 *     diffuse 4, attenuation (0.5, 0, 0), range 65536; ends on camera path 0xde.
 * (The slot's +0x38 word — 0x1000 / 0x800 — goes to FUN_00403090, an empty function.)
 */
import { identity, rotateXLocal, rotateYLocal, transformPoint, type PointLight, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** @00a10c20: the slots taken (FUN_00472610 / FUN_00472650), per world. */
const taken = new WeakMap<World, Set<number>>();

/** FUN_00472610: takes the first free slot from 3 (16: none). */
export function takeLightSlot(w: World): number {
  let used = taken.get(w);
  if (!used) taken.set(w, (used = new Set()));
  let k = 3;
  while (k < 16 && used.has(k)) k++;
  if (k < 16) used.add(k);
  return k;
}

/** FUN_00472650, with the slot disabled. */
export function freeLightSlot(w: World, slot: number) {
  if (slot <= 2 || slot >= 16) return;
  if (w.pointLights) w.pointLights[slot] = undefined;
  taken.get(w)?.delete(slot);
}

export class PointLightObject implements GameObject {
  dead?: boolean;
  private readonly kind: number;
  private slot = -1;
  private flicker = 0;
  private timer = 0;
  private readonly dir: Vec3;

  constructor(rec: SpawnRecord, w: World) {
    this.kind = rec.hp;
    this.dir =
      rec.hp === 1
        ? (transformPoint(rotateXLocal(rotateYLocal(identity(), 0), 0x4000), [0, 0, 1]) as Vec3)
        : rec.hp === 2
          ? (transformPoint(rotateXLocal(rotateYLocal(identity(), 0x400), 0x6f00), [0, 0, 1]) as Vec3)
          : [0, 0, 0];
    if (rec.hp === 0) this.pick(w);
  }

  private pick(w: World) {
    this.flicker = w.rand() & 7;
    this.timer = (w.rand() & 0xf) + 3;
  }

  private end(w: World) {
    freeLightSlot(w, this.slot);
    this.dead = true;
  }

  update(w: World) {
    const lights = (w.pointLights ??= Array<undefined>(16).fill(undefined));
    const ends =
      this.kind === 0 ? !!w.flags[0xe1] : this.kind === 1 ? (w.camPath === 0xbf && w.camTime >= 0x6e) || (w.camPath === 0xc2 && w.camTime >= 0x82) : w.camPath === 0xde && w.camTime >= 0;
    if (ends) {
      this.end(w);
      return;
    }
    if (this.slot < 0) this.slot = takeLightSlot(w);
    if (this.slot >= 16) return;
    if (!w.light2On) {
      lights[this.slot] = undefined;
      return;
    }
    let l: PointLight;
    if (this.kind === 0) {
      l = { type: 1, pos: [f32(-896.8), f32(4.1), f32(-1071.4)], dir: [0, 0, 0], diffuse: [f32(0.2), f32(0.6), 8], att: [f32(0.1), 0, f32(this.flicker * f32(1e-4))], range: 100 };
      if (--this.timer < 1) this.pick(w);
    } else if (this.kind === 1) {
      l = { type: 2, pos: [-125, -25, -670], dir: this.dir, diffuse: [10, 10, 10], att: [f32(0.1), 0, 0], range: 65536 };
    } else {
      l = { type: 2, pos: [f32(762.2), 2616, f32(-9778.5)], dir: this.dir, diffuse: [4, 4, 4], att: [0.5, 0, 0], range: 65536 };
    }
    lights[this.slot] = l;
  }

  draw(): DrawItem[] {
    return [];
  }
}
