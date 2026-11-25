/**
 * Placed props (type 0x41) that are scenery — no word box: their intact look, animation and lifetime.
 * (Breakables with words: t41-breakable.ts.)
 *
 * Kind → set-up / task (Stage 1 uses):
 *   6   FUN_00454d30 / FUN_004597f0   fountain splash: models 0x106f… looping (0x10a0 → 0x106f), translate · rotY.
 *   7   case 7 / FUN_00459880          a hanging sign 0x17ea: translate · rotZ · rotX; gone after 5 script changes.
 *   9   case 9 / FUN_00464260          the church window: 0x1284 (world space, moved to z −5) until
 *                                      flag 31 (event op 0x48), then 0x1285 and the shards (prop types 8 / 9,
 *                                      motions 0x1f7 / 0x1f8, frame +0x334 up to 0x4e); gone after 6 script changes.
 *   31  case 0x1f / FUN_0045cff0       an animated loop: model (record hp) + frame, frame 0 … record angle z;
 *                                      removed at camera path 0x94 time 0x1d6.
 *   38  FUN_004567f0 / FUN_0045e8e0    9 books (0x1280) from @005b5bd0 {x y z, angles in degrees}.
 *   39  FUN_004568e0 / FUN_0045ee20    8 stacks of books from @005b5ca8: stack i has trunc(8 − 0.4·i) books 0.926
 *                                      apart, each tilted by rand % 0x1001 − 0x800 about x.
 *   41  case 0x29 / FUN_0045f760       two shutters 0x961 at the record position and (+8, 0, −1): translate · rotY ·
 *                                      rotZ (+0x208 / +0x20e, 0 when closed) · rotX.
 *   44  FUN_00456dc0 / FUN_0045fe90    7 things from @005b6458 {i16 x y z ·0.01, i32 angles}: the first two the prop
 *                                      skeleton type 0x13 (motion 0x1fb, frame 0), the rest 0x10a1; shadow 0x110e.
 *   45  case 0x2d / FUN_004600b0       banners at y 65 from @005b6758 / @005b67b0 (the first five only after camera
 *                                      path 0x3a time 500), two 0x17e9; gone in block 14.
 *   50  FUN_00456f70 / FUN_0045a800    a set of models (@005b6c68[record skeleton byte], 0x1c bytes; set 5's z scales
 *                                      @005b6c50): translate · rotZ · rotY · rotX · scale.
 *   52  FUN_004570f0 / FUN_0045a800    two models 0x1848 / 0x1849 at (±9.29, 11.5, 22.68) from the record, yaw +0 / 0x8000.
 *   57  case 0x39 / FUN_004618b0       two models 0xd7f / 0xd80 at a fixed place; removed at camera path 0x3f time 0x96.
 *   66  FUN_00457740 / FUN_004622d0    signs from @005b6f68 (20) or, with a record skeleton byte > 0, @005b71e8 (29):
 *                                      {model, x y z, yaw, scale}; 0x10ee turned −0x4000 about x, 0x111b turned about
 *                                      its centre 1.5 up.
 *   77  case 0x4d / nothing            no draw.
 * Lifetime (FUN_00454a20): the record hp counts script changes. Most of these react when the player's shot hits
 * them (flag 8: books fall, shutters open, signs swing) — the shot hit test (FUN_0040ed70) is not ported, so they stay
 * intact. Not ported: kinds 0 (stacked barrels), 3 (the opening car's vertex patch), 40, the banners' wave (vertex
 * animation of 0x17e5–0x17e8).
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, poseProp, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { outlived, type LifeTime } from './items.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const DEG = f32(182.04444885253906); // _DAT_004f8000

/** translate · rotZ · rotY · rotX (· scale). */
function place(p: readonly number[], a: readonly number[], s?: readonly number[]): Mat4 {
  let m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), p[0]!, p[1]!, p[2]!), a[2]!), a[1]!), a[0]!);
  if (s) m = scaleLocal(m, s[0]!, s[1]!, s[2]!);
  return m;
}

interface Part {
  model: number;
  m: Mat4;
  /** Shown only once this returns true. */
  when?: (w: World) => boolean;
  /** A prop skeleton pose instead of a model. */
  prop?: { type: number; motion: number };
  /** A round shadow at (x, default floor + 0.2, z), scale (s, 1, s). */
  shadow?: { x: number; z: number; s: number };
}

export class Scenery implements GameObject {
  dead?: boolean;
  /** Script changes allowed (FUN_00454a20); undefined = no lifetime. */
  life?: LifeTime;
  /** Removed at these camera (path, time) pairs. */
  removeAt: [number, number][] = [];
  /** Removed in this block (DAT_00a11874). */
  removeInBlock?: number;
  /** Animated model: base + frame, frame 0 … last (kinds 6 / 31). */
  anim?: { base: number; last: number; frame: number; m: Mat4 };
  parts: Part[] = [];
  /** Kind 45: shown after camera path 0x3a time 500. */
  private late = false;
  private items: DrawItem[] = [];
  /** Kind 9's state. */
  glass?: { frame: number };

  update(w: World) {
    if (this.life && outlived(w, this.life)) return this.remove();
    if (this.removeAt.some(([p, t]) => w.camPath === p && w.camTime === t)) return this.remove();
    if (this.removeInBlock !== undefined && w.block === this.removeInBlock) return this.remove();
    if (w.camPath === 0x3a && w.camTime === 500) this.late = true;
    this.items = [];
    for (const p of this.parts) {
      if (p.when && !p.when(w)) continue;
      if (p.shadow) {
        const { x, z, s: k } = p.shadow;
        this.items.push({ model: p.model, world: scaleLocal(translateLocal(identity(), x, f32((w.defaultFloor ?? 0) + f32(0.2)), z), k, 1, k) });
      } else if (p.prop) {
        const m = w.motions.prop?.(p.prop.motion, p.prop.type);
        if (m) for (const n of poseProp(m, m.wrapFrame(0), p.m, 0, () => w.rand())) if (n.node.model > 0) this.items.push({ model: n.node.model, world: n.matrix });
      } else this.items.push({ model: p.model, world: p.m });
    }
    const a = this.anim;
    if (a) {
      this.items.push({ model: a.base + a.frame, world: a.m });
      if (++a.frame > a.last) a.frame = 0;
    }
    if (this.glass) this.drawGlass(w);
  }

  get lateShown() {
    return this.late;
  }

  /** FUN_00464260: the window (its models are in world space, moved 5 along −z). */
  private drawGlass(w: World) {
    const g = this.glass!;
    if (w.flags[31] === 1 && g.frame < 0x4e) g.frame++;
    const at = translateLocal(identity(), 0, 0, -5);
    if (g.frame === 0) {
      this.items.push({ model: 0x1284, world: at });
      return;
    }
    this.items.push({ model: 0x1285, world: at });
    const shards = translateLocal(at, f32(-0.7741), f32(-0.0591), f32(-171.08));
    for (const [type, motion] of [[8, 0x1f7], [9, 0x1f8]] as const) {
      const m = w.motions.prop?.(motion, type);
      if (!m) continue;
      for (const n of poseProp(m, m.wrapFrame(g.frame), shards, g.frame - 1, () => w.rand())) if (n.node.model > 0) this.items.push({ model: n.node.model, world: n.matrix });
    }
  }

  private remove() {
    this.dead = true;
    this.items = [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

const lifetime = (w: World, hp: number): LifeTime => ({ hp, scene: w.scene ?? 0, count: 0 });

/** The scenery for a type 0x41 record, or undefined when the kind is not scenery / not ported. */
export function createScenery(rec: SpawnRecord, w: World, pe: PeImage): Scenery | undefined {
  const pos = rec.pos ?? [0, 0, 0], ang = rec.angles ?? [0, 0, 0];
  const s = new Scenery();
  switch (rec.kind) {
    case 6:
      s.life = lifetime(w, 1);
      s.anim = { base: 0x106f, last: 0x10a0 - 0x106f - 1, frame: 0, m: rotateYLocal(translateLocal(identity(), ...pos), ang[1]) };
      return s;
    case 7:
      s.life = lifetime(w, 4); // removed when the count passes 4
      s.parts.push({ model: 0x17ea, m: rotateXLocal(rotateZLocal(translateLocal(identity(), ...pos), ang[2]), ang[0]) });
      return s;
    case 9:
      s.life = lifetime(w, 5);
      s.glass = { frame: 0 };
      return s;
    case 31:
      s.life = lifetime(w, rec.skeleton);
      s.removeAt.push([0x94, 0x1d6]);
      s.anim = { base: rec.hp & 0xffff, last: ang[2], frame: 0, m: place(pos, ang, [1, 1, 1]) };
      return s;
    case 38:
      s.life = lifetime(w, rec.hp);
      for (let a = 0x005b5bd0; a < 0x005b5cac - 4; a += 24) {
        const v = [0, 4, 8, 12, 16, 20].map((k) => pe.f32(a + k));
        s.parts.push({ model: 0x1280, m: place(v.slice(0, 3), v.slice(3).map((d) => Math.trunc(f32(d * DEG)))) });
      }
      return s;
    case 39: {
      s.life = lifetime(w, rec.hp);
      let i = 0;
      for (let a = 0x005b5ca8; a < 0x005b5d6c - 4; a += 24, i++) {
        const v = [0, 4, 8, 12, 16, 20].map((k) => pe.f32(a + k));
        const an = v.slice(3).map((d) => Math.trunc(f32(d * DEG)));
        const tilt = Array.from({ length: 8 }, () => (w.rand() % 0x1001) - 0x800);
        const n = Math.trunc(f32(8 - f32(i * f32(0.4))));
        for (let k = 0; k < n; k++) {
          const p = [v[0]!, f32(f32(k * f32(0.926)) + v[1]!), v[2]!];
          s.parts.push({ model: 0x1280, m: place(p, [an[0]! + tilt[k]!, an[1]!, an[2]!]) });
        }
      }
      return s;
    }
    case 41: {
      s.life = lifetime(w, rec.hp);
      const leaf = (dx: number, dz: number) => rotateXLocal(rotateZLocal(rotateYLocal(translateLocal(identity(), f32(pos[0] + dx), pos[1], f32(pos[2] + dz)), ang[1]), 0), ang[0]);
      s.parts.push({ model: 0x961, m: leaf(0, 0) }, { model: 0x961, m: leaf(8, -1) });
      return s;
    }
    case 44:
      s.life = lifetime(w, rec.hp);
      for (let i = 0; i < 7; i++) {
        const e = 0x005b6458 + i * 20;
        const p = [0, 2, 4].map((k) => f32(pe.i16(e + k) * f32(0.01)));
        const a = [8, 12, 16].map((k) => pe.i32(e + k));
        const m = place(p, a);
        s.parts.push(i < 2 ? { model: 0, m, prop: { type: 0x13, motion: 0x1fb } } : { model: 0x10a1, m });
        s.parts.push({ model: 0x110e, m, shadow: { x: p[0]!, z: p[2]!, s: 8 } });
      }
      return s;
    case 45: {
      s.life = lifetime(w, rec.hp);
      s.removeInBlock = 14;
      for (let i = 0; i < 11; i++) {
        const a = 0x005b6758 + i * 8;
        const m = rotateYLocal(translateLocal(identity(), pe.f32(a), 65, pe.f32(a + 4)), i < 5 ? 0x145e : 0x3c4d);
        s.parts.push({ model: pe.u16(0x005b67b0 + i * 2), m, when: i < 5 ? () => s.lateShown : undefined });
      }
      s.parts.push({ model: 0x17e9, m: rotateYLocal(translateLocal(identity(), f32(-515.82), 65, f32(-454.82)), 0x3c4d) });
      s.parts.push({ model: 0x17e9, m: rotateYLocal(translateLocal(identity(), f32(-654.8), 65, f32(-504.37)), 0x145e) });
      return s;
    }
    case 50: {
      const set = rec.skeleton;
      const n = (pe.u8(0x005b6c80 + set) << 24) >> 24, t = pe.u32(0x005b6c68 + set * 4);
      for (let i = 0; i < n; i++) {
        const e = t + i * 0x1c;
        const p = [4, 8, 12].map((k) => pe.f32(e + k)), a = [16, 20, 24].map((k) => pe.i32(e + k));
        const sc = [1, 1, set === 5 ? pe.f32(0x005b6c50 + i * 4) : 1];
        s.parts.push({ model: pe.u16(e), m: place(p, a, sc) });
      }
      s.life = lifetime(w, rec.hp);
      s.removeAt.push([0x3f, 0x96]);
      return s;
    }
    case 52: {
      const base = rotateYLocal(translateLocal(identity(), ...pos), ang[1]);
      for (let k = 0; k < 2; k++) {
        const p = transformPoint(base, [f32((k * 2 - 1) * f32(9.29)), 11.5, 22.68]);
        s.parts.push({ model: 0x1848 + k, m: place(p, [0, ang[1] + k * 0x8000, 0], [1, 1, 1]) });
      }
      s.life = lifetime(w, rec.hp);
      s.removeAt.push([0x3f, 0x96]);
      return s;
    }
    case 57: {
      const m = rotateYLocal(translateLocal(identity(), f32(-697.042), f32(-12.7013), f32(-529.244)), -0xb00);
      s.parts.push({ model: 0xd7f, m }, { model: 0xd80, m: translateLocal(m, 0, f32(5.68), 0) });
      s.removeAt.push([0x3f, 0x96]);
      return s;
    }
    case 66: {
      const [t, n] = rec.skeleton > 0 ? [0x005b71e8, 0x1d] : [0x005b6f68, 0x14];
      for (let i = 0; i < n; i++) {
        const e = t + i * 32, model = pe.u16(e);
        const p = [4, 8, 12].map((k) => pe.f32(e + k)), sc = [20, 24, 28].map((k) => pe.f32(e + k));
        let m = translateLocal(identity(), p[0]!, p[1]!, p[2]!);
        if (model === 0x111b) m = translateLocal(m, 0, 1.5, 0);
        m = rotateXLocal(rotateYLocal(rotateZLocal(m, 0), pe.i32(e + 16)), model === 0x10ee ? -0x4000 : 0);
        if (model === 0x111b) m = translateLocal(m, 0, -1.5, 0);
        s.parts.push({ model, m: scaleLocal(m, sc[0]!, sc[1]!, sc[2]!) });
      }
      s.life = lifetime(w, rec.hp);
      return s;
    }
    case 77:
      return s;
  }
  return undefined;
}
