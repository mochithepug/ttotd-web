/**
 * Stage 6's placed props (type 0x41, `FUN_00454d30` / the kind's own set-up → @005b52d4[kind]).
 *
 *   61  FUN_00457430 → 9 tasks FUN_00464410  standing figures, frame 0 of their motion (799; skeleton 19 0x423, 22
 *                                            0x413), skeletons @005b6dac: four at x 79 + 24i, z −9605, yaw 0x8000, five
 *                                            at x 41 + 24(i − 4), z −9568, yaw 0; y 2510 (2507 for skeletons 25 / 22;
 *                                            19 at z −9608, 22 at −9566.1). Gone at flag 0. The characters' light, from the
 *                                            view's own (1, 0, 0) (FUN_0046d780(0, 0x4000) → FUN_004c2b70).
 *   63  FUN_00462060                         once: at the 12 places @005b6ed8 {group, x, z} (y 2498.7, z − 3) the
 *                                            group's box is broken (FUN_00458220 — its item may come out); then ends.
 *   55  FUN_00457220 → task FUN_0046140a       800 pieces (models 0x19e + i % 48, alpha 0.5) from the record's place:
 *                                            piece i < 48 at the offset @005b6c8a[i] · 0.001 (y + 10.5) with scale 0
 *                                            (never set), the rest at a random entry, scale (rand % 41) · 0.01 + 0.1;
 *                                            velocity ((rand % 101) · 0.001 · ox · 0.001, (rand % 301) · 0.01 + 1,
 *                                            (rand % 101) · 0.001 · oz · 0.001), spins ±0x300. From flag 0x31: vy −
 *                                            0.05444 a frame, below y 2782.09 they bounce (vy · −((rand % 21) · 0.01
 *                                            + 0.3), new spins); drawn T · rotZ · rotY · rotX · ×scale for 111 frames,
 *                                            gone after 141.
 *   62  FUN_00461f20: its flipbooks draw only while DAT_00a12ccc = 2, which nothing sets — nothing; gone at flag 0.
 */
import { identity, invert, lookAngles, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformDir, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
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
  if (rec.kind === 55) return new Burst55(rec, w, pe);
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
    const v = transformDir(rotateYLocal(invert(w.view), 0x4000), [0, 0, 1]);
    const [pitch, yaw] = lookAngles(v[0]!, v[1]!, v[2]!);
    this.items = this.rig.draw().map((d) => (d.lightSet === 1 ? { ...d, lightSet: undefined, lightTint: { set: 1 as const, dir: [pitch, yaw] as [number, number] } } : d)).concat(this.rig.shadow(this.place.pos));
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Kind 55 (FUN_00457220 / FUN_0046140a): the burst at the final boss's arrival. */
class Burst55 implements GameObject {
  dead?: boolean;
  private t = 0;
  private readonly p: Vec3[] = [];
  private readonly v: Vec3[] = [];
  private readonly a: Vec3[] = [];
  private readonly da: Vec3[] = [];
  private readonly scale: number[] = [];

  constructor(rec: SpawnRecord, w: World, pe: PeImage) {
    const [bx, by, bz] = rec.pos ?? [0, 0, 0];
    for (let i = 0; i < 800; i++) {
      let e = i, sc = 0;
      if (i > 0x2f) {
        e = w.rand() % 0x30;
        sc = f32((w.rand() % 0x29) * f32(0.01) + f32(0.1));
      }
      const ox = pe.i16(0x005b6c8a + e * 6), oy = pe.i16(0x005b6c8c + e * 6), oz = pe.i16(0x005b6c8e + e * 6);
      const k = f32(0.001);
      this.p.push([f32(ox * k + bx), f32(oy * k + by + f32(10.5)), f32(oz * k + bz)]);
      const vx = f32((w.rand() % 0x65) * k * ox * k);
      const vz = f32((w.rand() % 0x65) * k * oz * k);
      const vy = f32((w.rand() % 0x12d) * f32(0.01) + 1);
      this.v.push([vx, vy, vz]);
      this.da.push([(w.rand() % 0x601) - 0x300, (w.rand() % 0x601) - 0x300, (w.rand() % 0x601) - 0x300]);
      this.a.push([0, 0, 0]);
      this.scale.push(sc);
    }
  }

  update(w: World) {
    if (!w.flags[0x31]) return;
    if (this.t++ > 0x8c) {
      this.dead = true;
      return;
    }
    for (let i = 0; i < 800; i++) {
      const p = this.p[i]!, v = this.v[i]!, a = this.a[i]!, d = this.da[i]!;
      v[1] = f32(v[1] - f32(0.05444));
      for (let k = 0; k < 3; k++) {
        p[k] = f32(p[k]! + v[k]!);
        a[k] = ((a[k]! + d[k]!) << 16) >> 16;
      }
      if (p[1] < f32(2782.09)) {
        v[1] = f32(-(f32((w.rand() % 0x15) * f32(0.01) + f32(0.3)) * v[1]));
        this.da[i] = [(w.rand() % 0x601) - 0x300, (w.rand() % 0x601) - 0x300, (w.rand() % 0x601) - 0x300];
      }
    }
  }

  draw(w: World): DrawItem[] {
    if (!w.flags[0x31] || this.dead || (this.t >= 0x6f && (w.animFrame ?? 1) !== 0)) return [];
    const out: DrawItem[] = [];
    for (let i = 0; i < 800; i++) {
      const s = this.scale[i]!;
      if (s === 0) continue;
      const a = this.a[i]!;
      const m = scaleLocal(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.p[i]!), a[2]), a[1]), a[0]), s, s, s);
      out.push({ model: 0x19e + (i % 0x30), world: m, alpha: 0.5 });
    }
    return out;
  }
}
