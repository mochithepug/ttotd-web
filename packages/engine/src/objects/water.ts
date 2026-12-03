/**
 * Stage 2's water (the canals).
 * - The registry (type 0x16, `FUN_0042f7f0`): DAT_005fa664 — a count, a slot mask, the base height (the record's y);
 *   it ends at once.
 * - Waves (type 0x17, `FUN_0042f830`): the first free of 8 slots gets a wave task by record hp (@004e517c: 0
 *   `FUN_0042f620`, 1 `FUN_0042f710`) at the record's position / angles, its data the record's +0x24: amplitude A,
 *   wavelength L, speed v. Each frame kind 0 moves its offset by v; kind 1 moves its centre by v along its yaw.
 *   Height (+0x34): kind 0 `FUN_0042f670` A · cos(trunc((d + offset) · 65536 / L)) with d = z · cos(yaw) if
 *   |cos(yaw)| > 0.5, else x · sin(yaw); kind 1 `FUN_0042f770` A · cos(trunc(r · 65536 / L)) · max(0, 1 − 0.01 r),
 *   r the ground distance from the centre.
 * - `FUN_0042f910`: the water height at a point = base + the sum of the waves.
 * - A splash (`FUN_0042d500(pos/angles, kind, scale)` → task `FUN_0042d430`): a flipbook — kind 0 0x1384…0x13a1, 1
 *   0x1795…0x17e3 (both with sound 0x4116a9), 2 0xe14…0xe5f, 3 0x17fe…0x1839 — one model a frame (the first held one
 *   frame), drawn T · rotX · rotZ · rotY · S(scale).
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = 9.587379924285257e-5;

export interface WaterWave {
  height(p: readonly number[]): number;
}

/** DAT_005fa664. */
export interface Water {
  base: number;
  waves: (WaterWave | undefined)[];
}

/** FUN_0042f910: the water height at `p` (undefined without water). */
export function waterHeight(w: World, p: readonly number[]): number | undefined {
  const water = w.water;
  if (!water) return undefined;
  let h = water.base;
  for (const wave of water.waves) if (wave) h = f32(wave.height(p) + h);
  return h;
}

const tailF = (rec: SpawnRecord, o: number) => (rec.tail && o + 4 <= rec.tail.length ? new DataView(rec.tail.buffer, rec.tail.byteOffset + o, 4).getFloat32(0, true) : 0);

/** Type 0x16: the registry. */
export function createWater(rec: SpawnRecord, w: World) {
  w.water = { base: rec.pos?.[1] ?? 0, waves: new Array(8).fill(undefined) };
}

/** Type 0x17: a wave in the first free slot. */
export function createWave(rec: SpawnRecord, w: World): GameObject | undefined {
  const water = w.water;
  if (!water) return undefined;
  const slot = water.waves.findIndex((x) => !x);
  if (slot < 0) return undefined;
  const wave = new Wave(rec);
  water.waves[slot] = wave;
  return wave;
}

class Wave implements GameObject, WaterWave {
  dead?: boolean;
  private readonly kind: number;
  /** +0x3c / +0x44: kind 0 the offset (x), kind 1 the centre (x, z). */
  private x: number;
  private z: number;
  private readonly yaw: number;
  private readonly a: number;
  private readonly len: number;
  private readonly speed: number;

  constructor(rec: SpawnRecord) {
    this.kind = rec.hp;
    const p = rec.pos ?? [0, 0, 0];
    this.x = p[0];
    this.z = p[2];
    this.yaw = rec.angles?.[1] ?? 0;
    [this.a, this.len, this.speed] = [tailF(rec, 0), tailF(rec, 4), tailF(rec, 8)];
  }

  update() {
    if (this.kind === 0) this.x = f32(this.speed + this.x);
    else {
      const t = this.yaw * RAD;
      this.x = f32(Math.sin(t) * this.speed + this.x);
      this.z = f32(Math.cos(t) * this.speed + this.z);
    }
  }

  height(p: readonly number[]): number {
    const t = this.yaw * RAD;
    if (this.kind === 0) {
      const c = Math.cos(t);
      const d = Math.abs(c) > 0.5 ? c * p[2]! : Math.sin(t) * p[0]!;
      return f32(Math.cos(Math.trunc(((d + this.x) * 65536) / this.len) * RAD) * this.a);
    }
    const r = Math.hypot(p[0]! - this.x, p[2]! - this.z);
    const fade = Math.max(0, 1 - r * f32(0.01));
    return f32(Math.cos(Math.trunc((r * 65536) / this.len) * RAD) * this.a * fade);
  }

  draw(): DrawItem[] {
    return [];
  }
}

const SPLASH: Record<number, [number, number, number | undefined]> = {
  0: [0x1384, 0x13a1, 0x4116a9],
  1: [0x1795, 0x17e3, 0x4116a9],
  2: [0xe14, 0xe5f, undefined],
  3: [0x17fe, 0x1839, undefined],
};

/** FUN_0042d500. */
export class Splash implements GameObject {
  dead?: boolean;
  private model: number;
  private hold = 1;
  private readonly last: number;
  private readonly m: Mat4;

  constructor(w: World, pos: Vec3, angles: Vec3, kind: number, scale: number) {
    const [first, last, sound] = SPLASH[kind] ?? SPLASH[0]!;
    this.model = first;
    this.last = last;
    if (sound !== undefined) w.sound?.(sound);
    let m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...pos), angles[0]), angles[2]), angles[1]);
    if (scale !== 1) m = scaleLocal(m, scale, scale, scale);
    this.m = m;
  }

  update() {
    // FUN_0042d430: the first model held for its count (1), then one a frame; past the last it ends
    if (this.hold > 0) {
      if (--this.hold === 0) return;
    } else if (++this.model > this.last) this.dead = true;
  }

  draw(): DrawItem[] {
    return this.dead ? [] : [{ model: this.model, world: this.m }];
  }
}
