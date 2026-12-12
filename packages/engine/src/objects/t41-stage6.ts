/**
 * Stage 6's placed props (type 0x41, `FUN_00454d30` / the kind's own set-up → @005b52d4[kind]).
 *
 *   61  FUN_00457430 → 9 tasks FUN_00464410  standing figures, frame 0 of their motion (799; skeleton 19 0x423, 22
 *                                            0x413), skeletons @005b6dac: four at x 79 + 24i, z −9605, yaw 0x8000, five
 *                                            at x 41 + 24(i − 4), z −9568, yaw 0; y 2510 (2507 for skeletons 25 / 22;
 *                                            19 at z −9608, 22 at −9566.1). Gone at flag 0. (Their own light not ported.)
 *   63  FUN_00462060                         once: at the 12 places @005b6ed8 {group, x, z} (y 2498.7, z − 3) the
 *                                            group's box is broken (FUN_00458220 — its item may come out); then ends.
 * Not ported: 55 (FUN_00457220 → task 0x461410: 800 pieces of a shattering model), 62 (FUN_00461f20: eight flipbooks
 * turned to the camera while DAT_00a12ccc = 2).
 */
import type { PeImage, SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { boxBroken } from './items.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

export function createStage6Prop(rec: SpawnRecord, w: World, pe: PeImage): GameObject | undefined {
  if (rec.kind === 61) {
    for (let i = 0; i < 9; i++) {
      const skel = pe.u8(0x005b6dac + i);
      if (w.skeletons[skel]) w.addObject?.(new StandingFigure(w, i, skel));
    }
    return undefined;
  }
  if (rec.kind === 63) {
    for (let a = 0x005b6ed8; a < 0x005b6f68; a += 12) {
      const pos: Vec3 = [pe.f32(a + 4), f32(2498.7), f32(pe.f32(a + 8) - 3)];
      boxBroken(w, pe, pe.u8(a), pos, { hp: rec.hp, scene: w.scene ?? 0, count: 0 });
    }
    return undefined;
  }
  return undefined;
}

class StandingFigure implements GameObject {
  dead?: boolean;
  private readonly rig: CharacterRig;
  private readonly place: Placement;
  private items: DrawItem[] = [];

  constructor(w: World, i: number, skel: number) {
    const front = i < 4;
    let z = front ? -9605 : -9568;
    let motion = 799;
    if (skel === 0x13) {
      motion = 0x423;
      z = -9608;
    }
    if (skel === 0x16) {
      motion = 0x413;
      z = f32(-9566.1);
    }
    const x = front ? 79 + 24 * i : 41 + 24 * (i - 4);
    const y = skel === 0x19 || skel === 0x16 ? 2507 : 2510;
    this.place = { pos: [x, y, z], angles: [0, front ? 0x8000 : 0, 0] };
    this.rig = new CharacterRig(w.skeletons[skel]!, skel, motion, w.motions, w.skins[skel]);
  }

  update(w: World) {
    if (w.flags[0]) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.rig.pose(this.place);
    this.items = this.rig.draw();
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
