/**
 * Small scenery types (re/notes/overview.md "Types 0x28 and 0x29").
 *
 * Type 0x28 (`FUN_00420d10`, draw `FUN_00420f40`; Stage 1 blocks 5 and 11, record hp 0 / 1): a burning figure
 * (char_adv04 #8, model 0x33) on object path @00599070[hp] (path 359 / 360 from time 671 / 667): placed at the path's
 * start time; once camera path 0x3f reaches that time it follows the path at the camera time; gone when the camera
 * time reaches the path's length (@00598508). Drawn T · rotZ · rotY · rotX (path angles), with flames facing the
 * player: T(pos + (0, 5, 0)) · rotY · S(1.5, 2, 1) model 0x13ad + frame % 15, and T(pos + (0, 8, 0)) · rotY ·
 * T(0, 0, 12) · S(7) model 0xb9e + (frame & 7) (eff_1.bin).
 * Type 0x29 (`FUN_00421380`; Stage 1 blocks 3 and 8): model sets in the canal from tables @00599080 (hp 0),
 * @00599170 (hp 1), @00599218 (hp 2): {model, x, y, z, yaw, scale} until −1; gone at the camera cue extra +0 / +2.
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';

const f32 = Math.fround;

/** Type 0x28. */
export class BurningCar implements GameObject {
  dead?: boolean;
  private state = 0;
  private moving = false;
  private readonly path: number;
  private readonly start: number;
  private pos: [number, number, number] = [0, 0, 0];
  private angles: [number, number, number] = [0, 0, 0];
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, pe: PeImage) {
    this.path = pe.i16(0x00599070 + rec.hp * 4);
    this.start = pe.i16(0x00599072 + rec.hp * 4);
  }

  private place(w: World, t: number) {
    const s = w.path(this.path, t);
    if (!s) return;
    this.pos = [...s.pos];
    this.angles = [...s.angles];
  }

  update(w: World) {
    if (this.state === 0) {
      this.place(w, this.start);
      this.state = 1;
    } else if (this.state === 2 && w.pathLength(this.path) <= w.camTime) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (this.state === 1 && w.camPath === 0x3f && this.start <= w.camTime) {
      this.state = 2;
      this.moving = true;
    }
    if (this.moving) this.place(w, w.camTime);
    const p = this.pos;
    let m = translateLocal(identity(), ...p);
    m = rotateXLocal(rotateYLocal(rotateZLocal(m, this.angles[2]), this.angles[1]), this.angles[0]);
    const yaw = toAngle(Math.atan2(w.eye[0] - p[0], w.eye[2] - p[2]));
    const f1 = scaleLocal(rotateYLocal(translateLocal(identity(), p[0], f32(p[1] + 5), p[2]), yaw), 1.5, 2, 1);
    const f2 = scaleLocal(translateLocal(rotateYLocal(translateLocal(identity(), p[0], f32(p[1] + 8), p[2]), yaw), 0, 0, 12), 7, 7, 7);
    this.items = [
      { model: 0x33, world: m },
      { model: (w.frame % 0xf) + 0x13ad, world: f1 },
      { model: (w.frame & 7) + 0xb9e, world: f2 },
    ];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Type 0x29. */
export class ModelSet implements GameObject {
  dead?: boolean;
  private readonly cue: [number, number];
  private readonly items: DrawItem[] = [];

  constructor(rec: SpawnRecord, pe: PeImage) {
    const t = rec.tail!;
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.cue = [v.getInt16(0, true), v.getInt16(2, true)];
    let a = [0x00599080, 0x00599170, 0x00599218][rec.hp] ?? 0;
    for (let k = 0; a && pe.i32(a) !== -1 && k < 64; k++, a += 24) {
      const s = pe.f32(a + 20);
      const m = rotateYLocal(translateLocal(identity(), pe.f32(a + 4), pe.f32(a + 8), pe.f32(a + 12)), pe.i32(a + 16));
      this.items.push({ model: pe.i32(a), world: scaleLocal(m, s, s, s) });
    }
  }

  update(w: World) {
    if (w.camPath === this.cue[0] && this.cue[1] <= w.camTime) this.dead = true;
  }

  draw(): DrawItem[] {
    return this.dead ? [] : this.items;
  }
}
