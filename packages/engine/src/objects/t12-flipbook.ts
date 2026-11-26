/**
 * Type 0x12 (`FUN_0042d260` → `FUN_0042d2f0`; Stage 1 block 6): a model flipbook — block 6's door (door_1.bin #41,
 * then #42…#95 as it opens). Data (record +0x24): i16 +0 first model, +2 delay (−1: never starts), +4 → collision mesh
 * (props' meshes not ported), +8 per-frame function @005a1ce0[i] (Stage 1: 0 = none), +0xa / +0xc the camera cue that
 * removes it, +0xe the model it starts from, +0x10 the last model, +0x12 the flag that starts it (−1: none),
 * f32 +0x14 step, +0x18 scale.
 *   Each frame: at the camera cue (exact time) → gone; else once the flag is set the delay counts down — at 0 the
 *   model becomes +0xe (flag 0x8000: no longer shot) — then the model advances by the step; past +0x10 → gone.
 *   Drawn T(pos) · rotX · rotZ · rotY (· S(scale) when ≠ 1); registered for the shot (FUN_0040f8c0).
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

const f32 = Math.fround;

export class Flipbook implements GameObject {
  dead?: boolean;
  flags: number;
  private frame: number;
  private delay: number;
  private readonly cue: [number, number];
  private readonly from: number;
  private readonly to: number;
  private readonly flag: number;
  private readonly step: number;
  private readonly scale: number;
  private readonly pos: [number, number, number];
  private readonly angles: [number, number, number];
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord) {
    const t = rec.tail!;
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const i16 = (o: number) => v.getInt16(o, true);
    this.frame = i16(0);
    this.delay = i16(2);
    this.cue = [i16(0xa), i16(0xc)];
    this.from = i16(0xe);
    this.to = i16(0x10);
    this.flag = i16(0x12);
    this.step = v.getFloat32(0x14, true);
    this.scale = v.getFloat32(0x18, true);
    this.pos = [...(rec.pos ?? [0, 0, 0])];
    this.angles = [...(rec.angles ?? [0, 0, 0])];
    this.flags = (rec.param | 1) >>> 0;
  }

  update(w: World) {
    if (w.camPath === this.cue[0] && w.camTime === this.cue[1]) this.dead = true;
    else if (this.delay >= 0 && (this.flag === -1 || w.flags[this.flag] !== 0)) {
      if (this.delay !== 0) {
        if (--this.delay === 0) {
          this.frame = this.from;
          this.flags |= 0x8000;
        }
      } else {
        this.frame = f32(this.frame + this.step);
        if (this.frame > this.to) this.dead = true;
      }
    }
    let m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...this.pos), this.angles[0]), this.angles[2]), this.angles[1]);
    if (this.scale !== 1) m = scaleLocal(m, this.scale, this.scale, this.scale);
    this.items = this.dead ? [] : [{ model: Math.trunc(this.frame), world: m }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
