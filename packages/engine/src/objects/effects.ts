/**
 * Small world effects.
 *
 * GroundEffect — `FUN_00412080` (via `FUN_00412010` / `FUN_00412070`) → task `FUN_00412740`: a flipbook of models
 *   first…last (one a frame, then gone) at a world point, drawn T(pos) · rotY(yaw) · rotX(pitch) · rotZ(roll) ·
 *   S(sx, sy, sz). Kind byte → models and scale (the table below; Stage 1 uses 0x46 dust, 0x61 / 0x62 a wet splash).
 *   Facing (arg 10): 0 = the given angles; 1 = towards the eye (FUN_0040bd10 → pitch, yaw); 2 = the same, pitch 0.
 *   Scale: an explicit (sx, sy, sz) unless sx = −1; else kind 0x53 / other kinds (not 0x63) by the point's view depth
 *   z: others with z > −15 → max(z · −0.0667, 0.25) (smaller up close), kind 0x53 with z > −35 → |max(z, −0.001)| ·
 *   −0.02857; then uniform. Its sound by kind (FUN_00412620: glass, metal, water …). Kinds 0x50 / 0x53 tint the light (FUN_004c2b30, not
 *   ported). Kind 0x5a also starts 0x5b and 0x5c.
 * FlyingHead — `FUN_00437500(obj, model)` → task `FUN_004375f0`: a blown-off head (typing mode; zombie hit at hp < 1,
 *   one time in four). From its joint (world position; the joint's angles), first frame: vy = (rand % 20 + 1) · 0.01 +
 *   0.3, gravity −0.0204, horizontal rotY(camera yaw) · (0, 0, −0.2) (away from the camera); spin yaw ±(rand & 0x7ff
 *   + 0x800) (sign: a rand & 1 first), pitch +(rand & 0x7ff + 0x800). Each frame v += g, angles += spin, pos += v; on
 *   the floor (FUN_00437100): vy · −0.25 and a small pool (FUN_00413050, 0.25 — the green pool at +0.05); once
 *   |vy| ≤ 0.15 it stops there (a pool 0.5), sinks 0.04 a frame and the spin slows by a tenth for 120 frames. Drawn
 *   T(pos) · rotY(yaw) · rotX(pitch) · S(s) — s 1, with the big-heads item 2 (skeleton 0xe: 1.8). A bounce
 *   sounds 0x2616a9, on water 0x4416a9, a helmet (0x23dc / 0x210e) 0x1116a9.
 * PropDebris — `FUN_00458980(prop, player)` → task `FUN_00458a80`: a shot prop's puff, models 0x936…0x94b (one a
 *   frame; the exe ends past 0x94a but still draws that frame), at the player's cursor pushed to the prop's view depth
 *   (+0x78), facing the camera (FUN_004c27f0 clears the rotation of the view matrix), roll 0, scale 1. The exe then
 *   swaps in the prop's +0x1ac as the world z — not followed (its meaning in the port's props is not pinned down).
 * HitBurst — `FUN_00459600(prop, (flags & 2) == 0, s)` → task `FUN_00459700`: a shot prop's burst, models 0xe63…0xe71
 *   (one a frame; the exe ends past 0xe70 but still draws that frame), placed as PropDebris (the cursor at the prop's view depth, facing the
 *   camera), roll 0, scale s · 1.5 (@004dd568). Eighteen prop kinds' shot reactions (with their hit sounds).
 * ViewFlash — `FUN_0041e0a0(obj + 0x40)` → task `FUN_0041e020`: the impact flash models 0x3a…0x52 (one a frame) at the
 *   object's view-space position (+0x70, taken when made — it stays put on the screen), scale 0.3 (0.15 with
 *   DAT_00a3bb42 = 1, not modelled). The water creatures when shot.
 * WaterSplash — `FUN_0042bf90(obj, x, y, z, s)` → tasks `FUN_0042c010` / `FUN_0042c120` (FUN_004c2100(0) /
 *   FUN_004c20c0(1) are a matrix push / pop): T(x, y, z) · rotY(obj yaw +0x68); 120 frames (t 0x77 … 0): a =
 *   trunc(t · 136.53), the puddle 0x1aec scaled (cos a · s · 3, 1, cos a · s · 3) — it spreads — and the bubbles
 *   0x166e + g_rng_counter % 30 (@00a11a48; here the frame counter) scaled sin a · s — they shrink; then 30 frames the
 *   puddle at (3s, 1, 3s) and 30 more fading (alpha (40 − n) · 0.025). The water creatures' death. Sound: 0x118a9 in Stage 1,
 *   0x119a9 elsewhere.
 * BossLandWave — the boss body landing (its intro, `FUN_00489f50` state 2 at frame 0x46) → task `FUN_0048b900`: model
 *   0x187c at the body's position, yaw +8 a frame (from 0), scaled by camera path 0x169's eye point at its frame t
 *   (1, 2, … — FUN_0040e8b0 used as a curve), alpha 1 − that path's target x (FUN_00488360); gone after t 0x50.
 * WaterRing — `FUN_004458e0` → task `FUN_004459a0`: model 0xe60 at a point, scale (s, 0.2, s) with s = base ±
 *   (rand % 3) · 0.1 (sign: a first rand & 1), growing 0.02 a frame, alpha 1 − t/60 (FUN_00488360), 60 frames.
 */
import { identity, invert, lookAngles, mul, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4 } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { BloodPool } from './blood-pool.ts';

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

/** The models of these kinds, the water ring and the prop puff (for preloading; default kinds: the zombies' deaths). */
export function effectModels(kinds: readonly number[] = [0x46, 0x61, 0x62]): number[] {
  const out = new Set<number>([0xe60]);
  for (let m = 0x936; m <= 0x94b; m++) out.add(m); // PropDebris
  for (let m = 0xe63; m <= 0xe71; m++) out.add(m); // HitBurst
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
  /** Not one of FUN_00412080's (a task of its own that looks the same): it makes no sound here. */
  silent?: boolean;
  /** Explicit scale (FUN_00412070's callers); else by the kind and the view depth. */
  scale?: Vec3;
}

/** FUN_00412620: the sound of an effect's kind (0x45: 0x1623a9 in Stage 5). */
const KIND_SOUNDS: Record<number, number> = {
  0x01: 0x1316a9, 0x33: 0x1316a9, 0x02: 0xe16a9, 0x34: 0xe16a9, 0x03: 0x1216a9, 0x35: 0x1216a9,
  0x05: 0x1416a9, 0x37: 0x1416a9, 0x06: 0x1516a9, 0x38: 0x1516a9,
  0x44: 0xb16a9, 0x45: 0xb16a9, 0x53: 0xb16a9, 0x61: 0xc16a9, 0x62: 0xc16a9,
};

export class GroundEffect implements GameObject {
  dead?: boolean;
  private model: number;
  private readonly last: number;
  private readonly world: Mat4;
  private readonly kind: number;

  constructor(w: World, s: GroundEffectSpec) {
    this.kind = s.kind;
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
    const sound = s.kind === 0x45 && w.stage === 5 ? 0x1623a9 : KIND_SOUNDS[s.kind];
    if (sound && !s.silent) w.sound?.(sound);
  }

  private items: DrawItem[] = [];

  update() {
    // the exe draws the model, then ends past the last one; here the end waits a frame (dead objects are not drawn)
    if (this.model > this.last) {
      this.dead = true;
      this.items = [];
      return;
    }
    // FUN_00412740: kind 0x50 under an orange light, 0x53 under a dim one and × 0.75 up to model 0x128
    const small = this.kind === 0x53 && this.model < 0x129;
    const color: Vec3 | undefined = this.kind === 0x50 ? [1, f32(0.3), 0] : this.kind === 0x53 ? [f32(0.85), f32(0.85), 0.75] : undefined;
    const world = small ? scaleLocal(this.world, 0.75, 0.75, 0.75) : this.world;
    this.items = [{ model: this.model++, world, ...(color ? { lightTint: { color } } : {}) }];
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

export class FlyingHead implements GameObject {
  dead?: boolean;
  private state = 0;
  private timer = 0;
  private readonly pos: Vec3;
  private vel: Vec3 = [0, 0, 0];
  private gravity = 0;
  private pitch: number;
  private yaw: number;
  private spinYaw = 0;
  private spinPitch = 0;
  private items: DrawItem[] = [];
  private readonly model: number;
  private readonly scale: number;

  constructor(w: World, pos: Vec3, angles: [number, number], model: number, skeleton: number) {
    this.pos = [...pos];
    [this.pitch, this.yaw] = angles;
    this.model = model;
    this.scale = w.items && w.items.flags & 2 ? (skeleton === 0xe ? f32(1.8) : 2) : 1;
  }

  update(w: World) {
    const p = this.pos;
    if (this.state === 0) {
      this.gravity = f32(-0.020416);
      this.vel[1] = f32(((w.rand() % 0x14) + 1) * f32(0.01) + f32(0.3));
      const h = transformPoint(rotateYLocal(identity(), w.camYaw & 0xffff), [0, 0, f32(-0.2)]);
      this.vel[0] = f32(h[0]!);
      this.vel[2] = f32(h[2]!);
      const sign = 1 - 2 * (w.rand() & 1);
      this.spinYaw = sign * ((w.rand() & 0x7ff) + 0x800);
      this.spinPitch = (w.rand() & 0x7ff) + 0x800;
      this.state = 1;
    }
    if (this.state === 1) {
      const floor = w.floorHit?.(p[0], p[1], p[2]) ?? { y: -Infinity, material: 0 };
      if (p[1] + this.vel[1] <= floor.y) {
        p[1] = floor.y;
        this.vel[1] = f32(this.vel[1] * -0.25);
        // models 0x23dc / 0x210e: only a sound; others a small pool
        const hard = this.model === 0x23dc || this.model === 0x210e;
        w.sound?.(hard ? 0x1116a9 : floor.material === 5 || floor.material === 0x37 ? 0x4416a9 : 0x2616a9);
        if (!hard) w.addObject?.(new BloodPool([p[0], f32(floor.y + f32(0.05)), p[2]], this.yaw, 0.25));
        if (Math.abs(this.vel[1]) <= f32(0.15)) {
          this.gravity = 0;
          this.vel = [0, 0, 0];
          w.addObject?.(new BloodPool([p[0], f32(floor.y + f32(0.05)), p[2]], this.yaw, 0.5));
          this.state = 2;
          this.timer = 0x78;
        }
      }
    }
    if (this.state === 2) {
      if (this.timer < 1) {
        this.dead = true;
        this.items = [];
        return;
      }
      p[1] = f32(p[1] - f32(0.04));
      this.spinYaw -= Math.trunc(this.spinYaw / 10);
      this.spinPitch -= Math.trunc(this.spinPitch / 10);
      this.timer--;
    }
    this.vel[1] = f32(this.vel[1] + this.gravity);
    this.yaw = (this.yaw + this.spinYaw) | 0;
    this.pitch = (this.pitch + this.spinPitch) | 0;
    for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + this.vel[k]!);
    const m = scaleLocal(rotateXLocal(rotateYLocal(translateLocal(identity(), ...p), this.yaw & 0xffff), this.pitch & 0xffff), this.scale, this.scale, this.scale);
    this.items = [{ model: this.model, world: m }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

export class PropDebris implements GameObject {
  dead?: boolean;
  private model = 0x935;
  private items: DrawItem[] = [];
  private readonly world: Mat4;

  /** `depth`: the prop's view-space z; `cursor` the player's (DAT_00a143d0). */
  constructor(w: World, cursor: { x: number; y: number }, depth: number) {
    const P = w.projScale, d = f32(depth);
    const view: Vec3 = [-f32((cursor.x * d) / P), -f32((cursor.y * d) / P), d];
    const inv = invert(w.view);
    const p = transformPoint(inv, view);
    const m = inv.slice() as Mat4;
    m[12] = p[0]!;
    m[13] = p[1]!;
    m[14] = p[2]!;
    this.world = m;
  }

  update() {
    if (this.model > 0x94a) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.items = [{ model: ++this.model, world: this.world }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

export class HitBurst implements GameObject {
  dead?: boolean;
  private model = 0xe62;
  private items: DrawItem[] = [];
  private readonly world: Mat4;

  /** `z`: the world z to put it at (FUN_00459600: the prop's own, +0x1ac), else the cursor ray's. */
  constructor(w: World, cursor: { x: number; y: number }, depth: number, s: number, z?: number) {
    const P = w.projScale, d = f32(depth);
    const view: Vec3 = [-f32((cursor.x * d) / P), -f32((cursor.y * d) / P), d];
    const inv = invert(w.view);
    const p = transformPoint(inv, view);
    const m = inv.slice() as Mat4;
    m[12] = p[0]!;
    m[13] = p[1]!;
    m[14] = z ?? p[2]!;
    const k = f32(s * 1.5);
    this.world = scaleLocal(m, k, k, k);
  }

  update() {
    if (this.model > 0xe70) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.items = [{ model: ++this.model, world: this.world }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * FUN_00459600(prop, (flags & 2) == 0, s): the burst at the shooting player's cursor, at the view depth of `at`, then
 * moved to `at`'s world z (+0x1ac). `ownZ` false: FUN_00459e90's callers (kind 8's crates, kind 24's chain), whose z
 * (+0x48 / +0x19c) is not pinned down — the cursor ray's is kept.
 */
export function hitBurst(w: World, flags: number, at: readonly number[], s: number, ownZ = true) {
  const c = w.cursors?.[(flags & 2) === 0 ? 1 : 0] ?? w.cursors?.[0];
  if (c) w.addObject?.(new HitBurst(w, c, transformPoint(w.view, at)[2]!, s, ownZ ? at[2] : undefined));
}

export class ViewFlash implements GameObject {
  dead?: boolean;
  private model = 0x3a;
  private items: DrawItem[] = [];
  private readonly view: Vec3;

  constructor(view: readonly number[]) {
    this.view = [view[0]!, view[1]!, view[2]!];
  }

  update(w: World) {
    // FUN_0041e0a0: made only with the blood effects on (DAT_00a3c1e3 < 2)
    if ((w.settings?.blood ?? 0) >= 2) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (this.model > 0x52) {
      this.dead = true;
      this.items = [];
      return;
    }
    const k = f32(0.3);
    const local = scaleLocal(translateLocal(identity(), ...this.view), k, k, k);
    this.items = [{ model: this.model++, world: mul(local, invert(w.view)) }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

export class WaterSplash implements GameObject {
  dead?: boolean;
  private t = 0x78;
  private phase = 1;
  private n = 0;
  private items: DrawItem[] = [];
  private readonly base: Mat4;
  private readonly s: number;

  private readonly fade: number;

  /** `pitch` and `fade` (its last frames): the big owl's, FUN_004364d0. */
  constructor(pos: Vec3, yaw: number, s: number, pitch = 0, fade = 0x1e) {
    this.base = rotateXLocal(rotateYLocal(translateLocal(identity(), ...pos), yaw & 0xffff), pitch);
    this.s = s;
    this.fade = fade;
  }

  update(w: World) {
    // FUN_0042bf90: made only with the blood effects on (DAT_00a3c1e3 < 2)
    if ((w.settings?.blood ?? 0) >= 2) {
      this.dead = true;
      this.items = [];
      return;
    }
    const s = this.s, RAD = 9.587379924285257e-5;
    if (this.phase === 1) {
      if (--this.t === 0) this.phase = 2;
      const a = Math.trunc(this.t * f32(136.53334));
      const k = f32(Math.cos(a * RAD) * s * 3), b = f32(Math.sin(a * RAD) * s);
      this.items = [
        { model: 0x1aec, world: scaleLocal(this.base, k, 1, k) },
        { model: 0x166e + ((w.animFrame ?? 0) % 30), world: scaleLocal(this.base, b, b, b) },
      ];
      return;
    }
    // FUN_0042c120: t counts up; past 0x1d the fade counter n too; past 0x1d of that, gone (the exe draws that frame)
    if (++this.t > 0x1d && ++this.n > this.fade) {
      this.dead = true;
      this.items = [];
      return;
    }
    const k = f32(s * 3);
    this.items = [{ model: 0x1aec, world: scaleLocal(this.base, k, 1, k), alpha: f32((0x28 - this.n) * f32(0.025)) }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

export class BossLandWave implements GameObject {
  dead?: boolean;
  private t = 1;
  private yaw = 0;
  private items: DrawItem[] = [];
  private readonly pos: Vec3;

  constructor(pos: readonly number[]) {
    this.pos = [pos[0]!, pos[1]!, pos[2]!];
  }

  update(w: World) {
    if (this.t > 0x50) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.yaw += 8;
    const c = w.sampleCamera?.(0x169, this.t);
    this.items = [];
    if (c) {
      const m = scaleLocal(rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw & 0xffff), c.eye[0]!, c.eye[1]!, c.eye[2]!);
      this.items.push({ model: 0x187c, world: m, alpha: f32(1 - c.target[0]!) });
    }
    this.t++;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
