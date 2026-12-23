/**
 * Type 0x13 — a placed model (set-up `FUN_0042d670`, task `FUN_0042d6f0`; Stage 2 blocks 16, 17, 20, 39). Tail: i16
 * model, i32 collision mesh (+0x14c), i16 camera path + i16 time that remove it, f32 scale, i32 sub-behaviour
 * (@005a1ce0), then its data. Drawn T(pos) · rotX · rotZ · rotY (record angles, or the sub-behaviour's) · S(scale);
 * the mesh (when not −1) registered with that matrix (FUN_0040f8c0, flags 0x51).
 * Sub-behaviours: 0 none (a fixed model: block 16's 0x13d1, block 17's books 0x1280); 8 (`FUN_0042d9e0`) by its data's
 * first i32 — Stage 2 uses 0 (`FUN_0042da60`, block 16's raft 0x1aea): along object path 0x173 from the camera time
 * to 0x275, its wakes 0x279 … 0x28e at T · R · T(0, 0, 27.5) · S(1, 0.15, 1), then on to 710 without them; at 0x276
 * the splash 0x1011 … 0x106e (×0.6) at (−1181.8, −18.9, −1508.4) turned 0x18e3, sound 0x4116a9.
 * Stage 3's boats (sub 8 variants 1 `FUN_0042dc20` and 6 `FUN_0042e920`, model 0x1aeb; DAT_00a11920 = it, the frame a
 * type-0x18 zombie rides in): on their own clock from the camera time, along path A (0x181 / 0x183) until the
 * decision time (0x500 / 0x635) — then, with a citizen in play (DAT_00a3e7a8), path B (0x180 / 0x182), the wake
 * fading from 0x501 / 0x672, stopping at 0x528 / 0x6ae; else on along A: the wake fading (0x550 / 0x668), the burst
 * (effect 3: 0x17fe … 0x1839, `FUN_0042d500`) at T · R · T(0, 0, −5 / 8) turned to the camera's yaw with 0xb16a9
 * (0x550 / 0x6a4), and at A's end the fire 0x1d71 … 0x1d98 (looping) at T · R · T(0, 0, −5 / −2), turned back and to
 * the camera's yaw; once the camera's time reaches A's end and it is off the screen (FUN_00433140), gone. The wakes
 * (`FUN_0042dfc0`): models n and n + 0x16 (n 0x279 … 0x28e) on the water below it (FUN_00437100), along its heading,
 * T(0, 0, 27 / 32.5) · S(1, s, s), s falling 0.015 a frame once fading.
 * Stage 4's sub-behaviour 8: variants 2 / 9 the lift (`lift`), 3 `FUN_0042e320` a model that dims to 0.7 and later comes
 * back (`dimming`), 4 / 7 `LAB_0042e470` and 5 / 8 `FUN_0042e6e0` the two on object paths 0x198 / 0x199 (`rising`).
 * Sub-behaviour 9 (Drill mode's coin, `FUN_00432660`): objects/t13-coin.ts.
 * Not ported: sub-behaviours other than these (other stages').
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import { GroundEffect } from './effects.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { DrillCoin } from './t13-coin.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

export class PlacedModel implements GameObject {
  dead?: boolean;
  flags = 0x51;
  private model: number;
  private readonly mesh: number;
  private readonly cue: [number, number];
  private readonly scale: number;
  private readonly sub: number;
  private readonly variant: number;
  private pos: Vec3;
  private angles: Vec3;
  private stage = 0;
  private t = 0;
  private wake = 0x279;
  private splash = 0;
  private items: DrawItem[] = [];
  collision?: { mesh: number; matrix: Mat4; owner: PlacedModel };

  constructor(rec: SpawnRecord) {
    const t = rec.tail!;
    const d = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.model = d.getInt16(0, true) & 0xffff;
    this.mesh = d.getInt32(4, true);
    this.cue = [d.getInt16(8, true), d.getInt16(10, true)];
    this.scale = d.getFloat32(12, true);
    this.sub = d.getInt32(16, true);
    this.variant = t.byteLength >= 0x18 ? d.getInt32(0x14, true) : 0;
    this.pos = [...rec.pos!] as Vec3;
    this.angles = [...(rec.angles ?? [0, 0, 0])] as Vec3;
  }

  update(w: World) {
    if (w.camPath === this.cue[0] && w.camTime === this.cue[1]) {
      this.dead = true;
      this.items = [];
      this.collision = undefined;
      return;
    }
    const extra: DrawItem[] = [];
    if (this.sub === 8 && this.variant === 0) this.raft(w, extra);
    else if (this.sub === 8 && (this.variant === 1 || this.variant === 6)) {
      if (this.boat(w, extra)) return;
    } else if (this.sub === 8 && (this.variant === 2 || this.variant === 9)) this.lift(w, extra);
    else if (this.sub === 8 && this.variant === 3) {
      if (this.dimming(w)) return;
    } else if (this.sub === 8 && [4, 5, 7, 8].includes(this.variant)) this.rising(w, extra);
    let m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...this.pos), this.angles[0]), this.angles[2]), this.angles[1]);
    if (this.scale !== 1) m = scaleLocal(m, this.scale, this.scale, this.scale);
    this.items = [this.alpha === 1 ? { model: this.model, world: m } : { model: this.model, world: m, alpha: this.alpha }, ...extra];
    if (this.mesh !== -1) this.collision = { mesh: this.mesh >>> 0, matrix: m, owner: this };
  }

  /** The ride frame's place for a riding zombie (FUN_0044c550: T(pos) · rotX · rotZ · rotY). */
  get frame(): { pos: Vec3; angles: Vec3 } {
    return { pos: this.pos, angles: this.angles };
  }

  // Stage 4's lift (variants 2 / 9): state, the doors' yaws, the table index
  private ls = 0;
  private doors: [number, number] = [0xc000, 0xc000];
  private di = 0;

  /**
   * FUN_0042e0f0 (variants 2 / 9, Stage 4 — the lift the boss rides in): on object path 0x197 at the camera time
   * clamped to 0xbe…0x168 (FUN_0042d980; sound 0xb16a9 at 0x15e), turned 0x8000 on camera path 0xcb; then, on camera
   * path 0xc4 / 0xcc from time 0xfa, sound 0x2316a9 and its doors open over 59 frames (yaws 0xc000 ± @005a1d08[i]).
   * Variant 9 starts at the path's end, the doors open (@005a1d7c), turned 0x8000 on path 0xcd. The doors: 0x983 at
   * (27.7, −30.08, −24.85) and 0x984 at (27.7, −30.08, 25.18) in its frame, each turned by its yaw.
   */
  private lift(w: World, out: DrawItem[]) {
    const pe = w.pe;
    const place = (t: number) => {
      const s = w.path(0x197, t);
      if (!s) return;
      this.pos = [...s.pos] as Vec3;
      this.angles = [s.angles[0], s.angles[1], s.angles[2]] as Vec3;
    };
    if (this.ls === 0) {
      if (this.variant === 9) {
        place(0x168);
        const d = pe ? pe.i16(0x005a1d7c) : 0;
        this.doors = [(d + 0xc000) | 0, (0xc000 - d) | 0];
        if (w.camPath === 0xcd) this.angles[1] = (this.angles[1] + 0x8000) | 0;
        this.ls = 4;
      } else {
        this.doors = [0xc000, 0xc000];
        this.di = 0;
        this.ls = 1;
      }
    }
    if (this.ls === 1) {
      const t = w.camTime;
      if (t < 0xbe) place(0xbe);
      else if (t < 0x169) {
        if (t === 0x15e) w.sound?.(0xb16a9);
        place(t);
      } else {
        place(0x168);
        this.ls = 2;
      }
      if (w.camPath === 0xcb) this.angles[1] = (this.angles[1] + 0x8000) | 0;
    } else if (this.ls === 2) {
      if ((w.camPath === 0xc4 || w.camPath === 0xcc) && w.camTime >= 0xfa) {
        w.sound?.(0x2316a9);
        this.ls = 3;
      }
    } else if (this.ls === 3 && pe) {
      const d = pe.i16(0x005a1d08 + this.di * 2);
      this.doors = [(d + 0xc000) | 0, (0xc000 - d) | 0];
      if (++this.di >= 0x3b) this.ls = 4;
    }
    const base = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...this.pos), this.angles[0]), this.angles[2]), this.angles[1]);
    out.push(
      { model: 0x983, world: rotateYLocal(translateLocal(base, f32(27.705), f32(-30.079), f32(-24.853)), this.doors[0] & 0xffff) },
      { model: 0x984, world: rotateYLocal(translateLocal(base, f32(27.705), f32(-30.079), f32(25.179)), this.doors[1] & 0xffff) },
    );
  }

  /** State +0x18: how solid it is drawn (FUN_00488360). */
  private alpha = 1;
  private wait = 0;

  /**
   * FUN_0042e320 (variant 3): its sound 0x2f1ba9; from the 7th frame it fades to 0.7 (0.03 a frame), stays so until the
   * camera time passes 0x1de and 185 frames more, comes back, and six frames later is gone. True when it is gone.
   */
  private dimming(w: World): boolean {
    if (this.stage === 0) {
      w.sound?.(0x2f1ba9);
      [this.stage, this.wait] = [1, 5];
    } else if (this.stage === 1) {
      if (this.wait-- === 0) this.stage = 2;
    } else if (this.stage === 2) {
      this.alpha = f32(this.alpha - f32(0.03));
      if (this.alpha <= f32(0.7)) [this.alpha, this.stage] = [f32(0.7), 3];
    } else if (this.stage === 3) {
      if (w.camTime > 0x1de) [this.wait, this.stage] = [0xb9, 4];
    } else if (this.stage === 4) {
      if (this.wait-- === 0) this.stage = 5;
    } else if (this.stage === 5) {
      this.alpha = f32(this.alpha + f32(0.03));
      if (this.alpha >= 1) [this.alpha, this.stage, this.wait] = [1, 6, 5];
    } else if (this.stage === 6) {
      if (this.wait-- === 0) this.stage = 7;
    } else {
      this.dead = true;
      this.items = [];
      this.collision = undefined;
      return true;
    }
    return false;
  }

  private beam = 0x1e36;

  /**
   * LAB_0042e470 (variants 4 / 7) and FUN_0042e6e0 (5 / 8): along object path 0x198 / 0x199 (put off by a constant) at the
   * camera time up to its end (@00598b68 / @00598b6c: 240), shaking the screen, with the flipbook 0x1e36 … 0x1e3f below it
   * turned to the camera — 30 wide, its height by the time; sound 0x1a1ba9 at the start, 0x1b1ba9 and 0x1c1ba9 30 frames
   * before the end. Variants 7 / 8 start at the end. 4 / 7 become model 0x985 at camera time 0x38e.
   */
  private rising(w: World, out: DrawItem[]) {
    const a = this.variant === 4 || this.variant === 7;
    const end = w.pe?.i32(a ? 0x00598b68 : 0x00598b6c) ?? 240, t = w.camTime;
    const place = (at: number) => {
      const s = w.path(a ? 0x198 : 0x199, at);
      if (!s) return;
      const off = a ? [f32(-301.893), f32(-121.721), f32(1586.767)] : [f32(443.97), 0, f32(1489.209)];
      this.pos = [f32(s.pos[0] + off[0]!), f32(s.pos[1] + off[1]!), f32(s.pos[2] + off[2]!)];
      this.angles = [s.angles[0], s.angles[1], s.angles[2]] as Vec3;
    };
    if (this.stage === 0) {
      if (this.variant >= 7) {
        place(end);
        this.stage = 2;
      } else {
        w.sound?.(0x1a1ba9);
        this.stage = 1;
      }
    }
    if (this.stage === 1) {
      if ((w.shake ?? 0) < 0x1e) w.shakeStart = 0x28;
      place(t);
      if (t === end - 0x1e) {
        w.sound?.(0x1b1ba9);
        w.sound?.(0x1c1ba9);
      }
      if (t >= end) this.stage = 2;
      const k = t < 100 ? f32(t * f32(0.1)) : t < 0x96 ? 10 : f32(((end - t) / (end - 0x96)) * 7 + 3);
      const m = translateLocal(rotateYLocal(translateLocal(identity(), a ? -25 : -355, 43, -1625), w.camYaw), 0, k + k, 0);
      out.push({ model: this.beam, world: scaleLocal(m, 30, k, 1) });
      if (++this.beam > 0x1e3f) this.beam = 0x1e36;
    }
    if (a && t === 0x38e) this.model = 0x985;
  }

  // Stage 3's boats: their clock, state (iVar3 + 0xc), wake model / on / scale / fade, fire model
  private bt = 0;
  private bs = 0;
  private wake1 = 0x279;
  private wakeOn = true;
  private wakeScale = 1;
  private wakeFade = 0;
  private fire = 0x1d71;

  /** FUN_0042dc20 (variant 1) / FUN_0042e920 (variant 6); true when it is gone. */
  private boat(w: World, out: DrawItem[]): boolean {
    const v1 = this.variant === 1;
    const [pa, pb, decide, fadeB, stopB, fadeA, burstAt, burstZ, fireZ, wakeZ] = v1
      ? [0x181, 0x180, 0x500, 0x501, 0x528, 0x550, 0x550, -5, -5, 27]
      : [0x183, 0x182, 0x635, 0x672, 0x6ae, 0x668, 0x6a4, 8, -2, 32.5];
    const endA = w.pathLength?.(pa) ?? 0;
    const place = (id: number) => {
      const s = w.path(id, this.bt);
      if (!s) return;
      this.pos = [...s.pos] as Vec3;
      this.angles = [s.angles[0], s.angles[1], s.angles[2]] as Vec3;
    };
    const R = () => rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...this.pos), this.angles[0]), this.angles[2]), this.angles[1]);
    if (this.bs === 0) {
      this.bt = w.camTime;
      this.bs = 1;
    }
    if (this.bs === 1) {
      place(pa);
      if (this.bt === decide) this.bs = (w.civilians ?? 0) !== 0 ? 2 : 4;
      this.bt++;
    } else if (this.bs === 2) {
      place(pb);
      if (this.bt === fadeB) this.wakeFade = f32(-0.015);
      else if (this.bt === stopB) this.bs = 3;
      this.bt++;
    } else if (this.bs === 4) {
      place(pa);
      if (this.bt < endA) {
        if (this.bt === fadeA) this.wakeFade = f32(-0.015);
        if (v1 && this.bt === 0x55a) this.flags = (this.flags | 0x400000) >>> 0; // the burst: riders die with it
        if (this.bt === burstAt) {
          const m = translateLocal(R(), 0, 0, burstZ);
          w.addObject?.(new GroundEffect(w, { pos: [m[12]!, m[13]!, m[14]!], kind: 0x45, facing: 0, angles: [0, w.camYaw], scale: [1, 1, 1], silent: true }));
          w.sound?.(0xb16a9);
        }
      } else {
        this.fire = 0x1d71;
        this.bs = 5;
        if (!v1) this.flags = (this.flags | 0x400000) >>> 0;
      }
      this.bt++;
    } else if (this.bs === 5 || this.bs === 6) {
      let m = translateLocal(R(), 0, 0, fireZ);
      m = rotateYLocal(rotateXLocal(rotateZLocal(rotateYLocal(m, -this.angles[1]), this.angles[2]), this.angles[0]), w.camYaw);
      out.push({ model: this.fire, world: m });
      if (++this.fire > 0x1d98) this.fire = 0x1d71;
      if (this.bs === 5 && w.camTime >= endA) this.bs = 6;
      if (this.bs === 6 && !this.onScreen(w)) {
        this.flags = (this.flags | 0x4000000) >>> 0; // its riders go on in the world
        this.bs = 7;
      }
    } else if (this.bs === 7) {
      this.dead = true;
      this.items = [];
      this.collision = undefined;
      return true;
    }
    if (this.wakeFade !== 0) {
      this.wakeScale = f32(this.wakeScale + this.wakeFade);
      if (this.wakeScale <= 0) this.wakeOn = false;
    }
    if (this.wakeOn) {
      // FUN_0042dfc0: its heading from R's forward, on the water below it (the floor 100 above → 1000 below)
      const f = rotateYLocal(rotateZLocal(rotateXLocal(identity(), this.angles[0]), this.angles[2]), this.angles[1]);
      const yaw = Math.trunc(Math.atan2(f[8]!, f[10]!) * (65536 / (2 * Math.PI)));
      const y = w.floorAt?.(this.pos[0], f32(this.pos[1] + 100), this.pos[2]) ?? w.defaultFloor ?? 0;
      const m = scaleLocal(translateLocal(rotateYLocal(translateLocal(identity(), this.pos[0], y, this.pos[2]), yaw), 0, 0, wakeZ), 1, this.wakeScale, this.wakeScale);
      out.push({ model: this.wake1, world: m }, { model: this.wake1 + 0x16, world: m });
      if (++this.wake1 > 0x28e) this.wake1 = 0x279;
    }
    return false;
  }

  /** FUN_00433140: its view position (radius 40) still reaches into the 640 × 480 screen. */
  private onScreen(w: World): boolean {
    const v = transformPoint(w.view, this.pos);
    const [x, y, z] = [v[0]!, v[1]!, v[2]!], r = 40, P = w.projScale;
    if (z >= 0) return false;
    const ex = x <= 0 ? -x - r : r - x, ey = y <= 0 ? -y - r : r - y;
    const k = P / z;
    const f1 = k * ex, f3 = k * ey, f2 = -((P * x) / z), f4 = -((P * y) / z);
    if ((f1 < 320 || f2 < 320) && (-320 < f1 || -320 < f2) && (f3 < 240 || f4 < 240)) return !(f3 <= -240 && f4 <= -240);
    return false;
  }

  /** FUN_0042da60. */
  private raft(w: World, out: DrawItem[]) {
    const place = (t: number) => {
      const s = w.path(0x173, t);
      if (!s) return;
      this.pos = [...s.pos];
      this.angles = [s.angles[0] & 0xffff, s.angles[1] & 0xffff, s.angles[2] & 0xffff];
    };
    if (this.stage === 0) [this.t, this.stage] = [w.camTime, 1];
    if (this.stage === 1) {
      place(this.t);
      if (this.t > 0x275) this.stage = 2;
      const r = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...this.pos), this.angles[0]), this.angles[2]), this.angles[1]);
      out.push({ model: this.wake, world: scaleLocal(translateLocal(r, 0, 0, 27.5), 1, f32(0.15), 1) });
      if (++this.wake > 0x28e) this.wake = 0x279;
      this.t++;
    } else if (this.stage === 2) {
      place(this.t);
      if (this.t >= 710) this.stage = 3;
      else this.t++;
    }
    if (this.splash === 0) {
      if (this.t === 0x276) {
        this.splash = 0x1011;
        w.sound?.(0x4116a9);
      }
    } else {
      const m = scaleLocal(rotateYLocal(translateLocal(identity(), f32(-1181.71), f32(-18.908), f32(-1508.41)), 0x18e3), f32(0.6), f32(0.6), f32(0.6));
      out.push({ model: this.splash, world: m });
      if (++this.splash > 0x106e) this.splash = 0;
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

export function createType13(rec: SpawnRecord, w?: World): GameObject | undefined {
  if (!rec.pos || !rec.tail || rec.tail.byteLength < 0x14) return undefined;
  const sub = new DataView(rec.tail.buffer, rec.tail.byteOffset, rec.tail.byteLength).getInt32(16, true);
  if (sub === 9) return new DrillCoin(rec);
  const m = new PlacedModel(rec);
  if (sub === 8 && w) w.rideFrame = m; // FUN_0042d9e0 at its set-up: DAT_00a11920
  return m;
}
