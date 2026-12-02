/**
 * Small world effects.
 *
 * GroundEffect — `FUN_00412080` (via `FUN_00412010` / `FUN_00412070`) → task `FUN_00412740`: a flipbook of models
 *   first…last (one a frame, then gone) at a world point, drawn T(pos) · rotY(yaw) · rotX(pitch) · rotZ(roll) ·
 *   S(sx, sy, sz). Kind byte → models and scale (the table below; Stage 1 uses 0x46 dust, 0x61 / 0x62 a wet splash).
 *   Facing (arg 10): 0 = the given angles; 1 = towards the eye (FUN_0040bd10 → pitch, yaw); 2 = the same, pitch 0.
 *   Scale: an explicit (sx, sy, sz) unless sx = −1; else kind 0x53 / other kinds (not 0x63) by the point's view depth
 *   z: others with z > −15 → max(z · −0.0667, 0.25) (smaller up close), kind 0x53 with z > −35 → |max(z, −0.001)| ·
 *   −0.02857; then uniform. Sounds (FUN_00412620) not played; kinds 0x50 / 0x53 tint the light (FUN_004c2b30, not
 *   ported). Kind 0x5a also starts 0x5b and 0x5c.
 * WaterRing — `FUN_004458e0` → task `FUN_004459a0`: model 0xe60 at a point, scale (s, 0.2, s) with s = base ±
 *   (rand % 3) · 0.1 (sign: a first rand & 1), growing 0.02 a frame, alpha 1 − t/60 (FUN_00488360), 60 frames.
 */
import { identity, lookAngles, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4 } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** FUN_00412080's kinds: [first model, last model, scale]. */
const KINDS: Record<number, [number, number, number]> = {
  0x01: [0x94b, 0x960, 1], 0x33: [0x94b, 0x960, 1],
  0x02: [0xe00, 0xe0e, 1], 0x34: [0xe00, 0xe0e, 1],
  0x03: [0xe62, 0xe70, 1], 0x35: [0xe62, 0xe70, 1], 0x52: [0xe62, 0xe70, 1],
  0x05: [0x929, 0x934, 4], 0x37: [0x929, 0x934, 4],
  0x06: [0x935, 0x94a, 1], 0x38: [0x935, 0x94a, 1],
  0x41: [0xe14, 0xe5f, 1], 0x44: [0x1011, 0x106e, 1], 0x45: [0x17fe, 0x1839, 1],
  0x46: [0x94, 0xa2, f32(0.7)], 0x4b: [0x94, 0xa2, f32(0.7)],
  0x50: [0x262, 0x270, 1], 0x51: [0x54, 0x62, 1], 0x53: [0x125, 0x13d, 1],
  0x5a: [0xad5, 0xae7, 2], 0x5b: [0xad5, 0xae7, 2], 0x5c: [0xab8, 0xad4, 2], 0x5d: [0xae8, 0xb04, 1],
  0x61: [0x1384, 0x13a1, 1], 0x62: [0x1384, 0x13a1, f32(1.5)], 0x63: [0x94b, 0x960, 5],
};
const DEFAULT_KIND: [number, number, number] = [0x935, 0x935, f32(0.1)];

/** The models of these kinds and the water ring (for preloading; default: what the zombies' deaths use). */
export function effectModels(kinds: readonly number[] = [0x46, 0x61, 0x62]): number[] {
  const out = new Set<number>([0xe60]);
  for (const k of kinds) {
    const [a, b] = KINDS[k] ?? DEFAULT_KIND;
    for (let m = a; m <= b; m++) out.add(m);
  }
  return [...out];
}

export interface GroundEffectSpec {
  pos: Vec3;
  kind: number;
  /** 0: `angles`; 1: face the eye; 2: face the eye, pitch 0. */
  facing: 0 | 1 | 2;
  angles?: [number, number];
  /** Explicit scale (FUN_00412070's callers); else by the kind and the view depth. */
  scale?: Vec3;
}

export class GroundEffect implements GameObject {
  dead?: boolean;
  private model: number;
  private readonly last: number;
  private readonly world: Mat4;

  constructor(w: World, s: GroundEffectSpec) {
    const [first, last, base] = KINDS[s.kind] ?? DEFAULT_KIND;
    this.model = first;
    this.last = last;
    let [pitch, yaw] = s.angles ?? [0, 0];
    let roll = 0;
    if (s.facing !== 0) {
      const e = w.eye;
      [pitch, yaw] = lookAngles(f32(e[0] - s.pos[0]), f32(e[1] - s.pos[1]), f32(e[2] - s.pos[2]));
      if (s.facing === 2) pitch = 0;
    }
    if (s.kind === 0x53) roll = w.rand() % 0xffff;
    if (s.kind >= 0x5a && s.kind <= 0x5c) roll = 0xc000;
    if (s.kind === 0x5a) {
      w.addObject?.(new GroundEffect(w, { ...s, kind: 0x5b }));
      w.addObject?.(new GroundEffect(w, { ...s, kind: 0x5c }));
    }
    let sc: Vec3;
    if (s.scale) sc = s.scale;
    else {
      let k = base;
      if (s.kind !== 0x63) {
        const z = transformPoint(w.view, s.pos)[2]!;
        if (s.kind === 0x53) {
          if (-35 < z) k = f32(Math.abs(f32(Math.min(z, -0.001) * f32(-0.02857143))));
        } else if (-15 < z) k = Math.max(f32(z * f32(-0.0667)), 0.25);
      }
      sc = [k, k, k];
    }
    this.world = scaleLocal(rotateZLocal(rotateXLocal(rotateYLocal(translateLocal(identity(), ...s.pos), yaw & 0xffff), pitch & 0xffff), roll & 0xffff), ...sc);
  }

  private items: DrawItem[] = [];

  update() {
    // the exe draws the model, then ends past the last one; here the end waits a frame (dead objects are not drawn)
    if (this.model > this.last) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.items = [{ model: this.model++, world: this.world }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

export class WaterRing implements GameObject {
  dead?: boolean;
  private t = 0;
  private s: number;
  private alpha = 1;
  private items: DrawItem[] = [];
  private readonly pos: Vec3;

  constructor(w: World, pos: Vec3, base: number) {
    const sign = 1 - 2 * (w.rand() & 1);
    this.s = f32((w.rand() % 3) * f32(0.1) * sign + base);
    this.pos = [...pos];
  }

  update() {
    if (this.t >= 0x3c) {
      this.dead = true;
      this.items = [];
      return;
    }
    const m = scaleLocal(translateLocal(identity(), ...this.pos), this.s, f32(0.2), this.s);
    this.items = [{ model: 0xe60, world: m, alpha: this.alpha }];
    this.s = f32(this.s + f32(0.02));
    this.alpha = f32(this.alpha - f32(1 / 60));
    this.t++;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
