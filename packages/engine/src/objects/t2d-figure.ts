/**
 * Type 0x2d (set-up `FUN_004134f0`; skeleton 0x4c, motion record extra +2 from frame +4, rig order 5, draw hook
 * `FUN_00416110`: each joint model and, for some, a paired overlay). Kind 0 (`FUN_00415e80`, Stage 5 block 0): a
 * figure standing at (752.9, 2595, −9872.1), angles (0x8000, 0xfaa8, 0), drawn unless the title card is up
 * (FUN_00416040: under its own white light at 0.7 — its fade-in starts at 1, so it never shows; the hook's overlays
 * as t2d-boss6.ts boss6Overlays); gone at the record's camera cue
 * (extra +6 path, +8 time). Kind 1 (the boss with its book and typable parts) is Stage 6's — t2d-boss6.ts.
 */
import type { SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { boss6Overlays } from './t2d-boss6.ts';

const f32 = Math.fround;

export class Figure2d implements GameObject {
  dead?: boolean;
  private readonly rig: CharacterRig;
  private readonly place: Placement;
  private readonly cue: [number, number];
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail!;
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.rig = new CharacterRig(w.skeletons[0x4c]!, 0x4c, dv.getInt16(2, true), w.motions, w.skins[0x4c]);
    this.rig.counter = dv.getInt16(4, true);
    this.cue = [dv.getInt16(6, true), dv.getInt16(8, true)];
    this.place = { pos: [f32(752.8753), 2595, f32(-9872.09)], angles: [0x8000, 0xfaa8, 0] };
  }

  update(w: World) {
    this.items = [];
    if (w.camPath === this.cue[0] && this.cue[1] <= w.camTime) {
      this.dead = true;
      return;
    }
    if (w.titleUp) return;
    this.rig.pose(this.place);
    this.items = boss6Overlays(this.rig.draw(), w.frame).map((d) => ({ ...d, lightTint: { intensity: f32(0.7), color: [1, 1, 1] } }));
    this.items.push(...this.rig.shadow(this.place.pos, 0, w));
    this.rig.counter++;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
