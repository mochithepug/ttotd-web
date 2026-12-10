/**
 * Type 0x13 — a placed model (set-up `FUN_0042d670`, task `FUN_0042d6f0`; Stage 2 blocks 16, 17, 20, 39). Tail: i16
 * model, i32 collision mesh (+0x14c), i16 camera path + i16 time that remove it, f32 scale, i32 sub-behaviour
 * (@005a1ce0), then its data. Drawn T(pos) · rotX · rotZ · rotY (record angles, or the sub-behaviour's) · S(scale);
 * the mesh (when not −1) registered with that matrix (FUN_0040f8c0, flags 0x51).
 * Sub-behaviours: 0 none (a fixed model: block 16's 0x13d1, block 17's books 0x1280); 8 (`FUN_0042d9e0`) by its data's
 * first i32 — Stage 2 uses 0 (`FUN_0042da60`, block 16's raft 0x1aea): along object path 0x173 from the camera time
 * to 0x275, its wakes 0x279 … 0x28e at T · R · T(0, 0, 27.5) · S(1, 0.15, 1), then on to 710 without them; at 0x276
 * the splash 0x1011 … 0x106e (×0.6) at (−1181.8, −18.9, −1508.4) turned 0x18e3, sound 0x4116a9.
 * Sub-behaviour 9 (Drill mode's coin, `FUN_00432660`): objects/t13-coin.ts.
 * Not ported: sub-behaviours other than these (other stages').
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { DrillCoin } from './t13-coin.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

export class PlacedModel implements GameObject {
  dead?: boolean;
  flags = 0x51;
  private readonly model: number;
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
    let m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...this.pos), this.angles[0]), this.angles[2]), this.angles[1]);
    if (this.scale !== 1) m = scaleLocal(m, this.scale, this.scale, this.scale);
    this.items = [{ model: this.model, world: m }, ...extra];
    if (this.mesh !== -1) this.collision = { mesh: this.mesh >>> 0, matrix: m, owner: this };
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

export function createType13(rec: SpawnRecord): GameObject | undefined {
  if (!rec.pos || !rec.tail || rec.tail.byteLength < 0x14) return undefined;
  const sub = new DataView(rec.tail.buffer, rec.tail.byteOffset, rec.tail.byteLength).getInt32(16, true);
  return sub === 9 ? new DrillCoin(rec) : new PlacedModel(rec);
}
