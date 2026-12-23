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
 *                                      path 0x3a time 500), two 0x17e9; gone in block 14. 0x17e5 … 0x17e8 wave (DrawItem.sheet).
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
 * intact. Not ported: kinds 0 (stacked barrels), 3 (the opening car's vertex patch).
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, poseProp, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { outlived, type LifeTime } from './items.ts';
import type { ShotTarget } from '../core/shot.ts';
import { hitBurst } from './effects.ts';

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
  /** A prop skeleton pose instead of a model (at the object's break frame). */
  prop?: { type: number; motion: number };
  /** A round shadow at (x, default floor + 0.2, z), scale (s, 1, s). */
  shadow?: { x: number; z: number; s: number };
  /** Drawn under this light colour (FUN_004c2b30). */
  light?: Vec3;
  /** Its vertices move (DrawItem.sheet). */
  sheet?: DrawItem['sheet'];
}

export class Scenery implements GameObject {
  /** Kind 12 (FUN_0045a800): FUN_004883c0 while the second light set is on. */
  secondLight?: boolean;
  dead?: boolean;
  /** +0x34: flag 8 = hit by the player's shot (core/shot.ts). */
  flags = 0x80000001;
  /** Separate exe objects made by one record (books, stacks, signs): updated and drawn with it. */
  children: Scenery[] = [];
  /** Where it registers for the shot (FUN_0040f8c0): a world point and the radius +0x124, while `on` allows. */
  target?: { at: Vec3; radius: number; on?: () => boolean };
  /** Per frame before drawing: the reaction to a hit (kinds 41, 44, 57). */
  react?: (w: World) => void;
  /** +0x334: the break frame of a prop part. */
  breakFrame = 0;
  /** Script changes allowed (FUN_00454a20); undefined = no lifetime. */
  life?: LifeTime;
  /** Removed at these camera (path, time) pairs. */
  removeAt: [number, number][] = [];
  /** Runs once when it is removed (kind 48 frees its light). */
  onRemove?: () => void;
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
    for (const c of this.children) if (!c.dead) c.update(w);
    if (this.life && outlived(w, this.life)) return this.remove();
    if (this.removeAt.some(([p, t]) => w.camPath === p && w.camTime === t)) return this.remove();
    if (this.removeInBlock !== undefined && w.block === this.removeInBlock) return this.remove();
    if (w.camPath === 0x3a && w.camTime === 500) this.late = true;
    this.react?.(w);
    this.items = [];
    for (const p of this.parts) {
      if (p.when && !p.when(w)) continue;
      if (p.shadow) {
        const { x, z, s: k } = p.shadow;
        this.items.push({ model: p.model, world: scaleLocal(translateLocal(identity(), x, f32((w.defaultFloor ?? 0) + f32(0.2)), z), k, 1, k) });
      } else if (p.prop) {
        const m = w.motions.prop?.(p.prop.motion, p.prop.type);
        const f = m?.wrapFrame(this.breakFrame) ?? 0;
        if (m) for (const n of poseProp(m, f, p.m, f - 1, () => w.rand())) if (n.node.model > 0) this.items.push({ model: n.node.model, world: n.matrix });
      } else this.items.push({ model: p.model, world: p.m, ...(p.light ? { lightTint: { color: p.light } } : {}), ...(p.sheet ? { sheet: p.sheet } : {}) });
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
    this.onRemove?.();
    this.items = [];
  }

  shotTargets(w: World): ShotTarget[] {
    const out: ShotTarget[] = [];
    const t = this.target;
    if (t && !this.dead && (!t.on || t.on())) out.push({ view: transformPoint(w.view, t.at) as Vec3, radius: t.radius, obj: this });
    for (const c of this.children) if (!c.dead) out.push(...c.shotTargets(w));
    return out;
  }

  draw(w: World): DrawItem[] {
    return this.children.length ? [...this.items, ...this.children.flatMap((c) => (c.dead ? [] : c.draw(w)))] : this.items;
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
      // FUN_00459880: a shot — 0xe16a9
      s.react = (w2) => {
        if (s.flags & 8) {
          s.flags &= ~8;
          w2.sound?.(0xe16a9);
          hitBurst(w2, s.flags, pos, 1.5);
        }
      };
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
      // one object per book (FUN_004567f0 / FUN_0045e8e0): shot → model 0x127f, it jumps (0.75, gravity 0.04083)
      // spinning about y and z (±(rand % 129 + 128)); falling, a hull point (@005b5d68, 8 · 0.001) below its rest
      // height → it lands on that point (spins ×−2), rocks back (spins ×1.05 a frame) to yaw 0 / z 0x4000 and rests
      for (let a = 0x005b5bd0; a < 0x005b5cac - 4; a += 24) {
        const v = [0, 4, 8, 12, 16, 20].map((k) => pe.f32(a + k));
        const hull = Array.from({ length: 8 }, (_, i) => [0, 2, 4].map((k) => f32(pe.i16(0x005b5d68 + i * 6 + k) * f32(0.001))) as Vec3);
        const c = new Scenery();
        c.life = lifetime(w, rec.hp);
        const pos: Vec3 = [v[0]!, v[1]!, v[2]!], rest = v[1]!;
        const an = v.slice(3).map((d) => Math.trunc(f32(d * DEG))) as Vec3;
        const st = { state: 0, model: 0x1280, vy: 0, sy: 0, sz: 0, n: 0, idx: 0, pivot: [0, 0, 0] as Vec3 };
        const sign = (w2: World) => 1 - 2 * (w2.rand() & 1);
        c.react = (w2) => {
          if (c.flags & 8 && st.state === 0) {
            w2.sound?.(0x1d16a9); // FUN_0045e8e0
            hitBurst(w2, c.flags, pos, f32(0.7));
            st.model = 0x127f;
            st.state = 1;
            st.vy = 0.75;
            const s1 = sign(w2);
            st.sy = s1 * ((w2.rand() % 0x81) + 0x80);
            const s2 = sign(w2);
            st.sz = s2 * ((w2.rand() % 0x81) + 0x80);
          }
          c.flags = (c.flags & 0xfffffff1) >>> 0;
          if (st.state === 1) {
            st.vy = f32(st.vy - f32(0.04083));
            an[1] += st.sy;
            an[2] += st.sz;
            pos[1] = f32(st.vy + pos[1]);
            if (st.vy < 0) {
              const R = place([0, 0, 0], an);
              hull.forEach((p, i) => {
                const q = transformPoint(R, p);
                if (f32(q[1] + pos[1]) < rest) {
                  st.state = 2;
                  st.pivot = [f32(q[0] + pos[0]), rest, f32(q[2] + pos[2])];
                  st.sy = Math.trunc(f32(st.sy * -2));
                  st.sz = Math.trunc(f32(st.sz * -2));
                  st.n = 0;
                  st.idx = i;
                }
              });
            }
          } else if (st.state === 2) {
            st.sy = Math.trunc(f32(st.sy * f32(1.05)));
            st.sz = Math.trunc(f32(st.sz * f32(1.05)));
            an[1] += st.sy;
            an[2] += st.sz;
            if ((st.sy > 0 && an[1] > 0) || (st.sy < 0 && an[1] < 0)) {
              st.sy = 0;
              an[1] = 0;
              st.n++;
            }
            if ((st.sz > 0 && an[2] > 0x4000) || (st.sz < 0 && an[2] < 0x4000)) {
              st.sz = 0;
              an[2] = 0x4000;
              st.n++;
            }
            if (st.n === 2) {
              st.state = 0;
              pos[1] = rest;
            }
          }
          let m: Mat4;
          if (st.state === 2) {
            const h = hull[st.idx]!;
            m = translateLocal(place([st.pivot[0], f32(st.pivot[1] - 0.5), st.pivot[2]], an), -h[0], -h[1], -h[2]);
            pos[0] = m[12]!;
            pos[1] = m[13]!;
            pos[2] = m[14]!;
          } else m = place(pos, an);
          c.parts = [{ model: st.model, m }];
          c.target = { at: [pos[0], f32(pos[1] - 1), pos[2]], radius: 3 };
        };
        c.target = { at: [pos[0], f32(pos[1] - 1), pos[2]], radius: 3 };
        c.parts = [{ model: 0x1280, m: place(pos, an) }];
        s.children.push(c);
      }
      return s;
    case 39: {
      // one object per stack (FUN_004568e0 / FUN_0045ee20): shot → the books slide off towards −z (0.3 a frame)
      // one after another (book k from frame 2k: turning 0x300 a frame, falling 0.4083), landing on the default
      // floor (the first + 0.463, the others + 1.6205, 1.2 apart, turned 0x17c0 − k); once the last is down the
      // stack blinks for 0x3c frames and goes
      let i = 0;
      for (let a = 0x005b5ca8; a < 0x005b5d6c - 4; a += 24, i++) {
        const v = [0, 4, 8, 12, 16, 20].map((k) => pe.f32(a + k));
        const an = v.slice(3).map((d) => Math.trunc(f32(d * DEG)));
        const books = Array.from({ length: 8 }, (_, k) => ({ p: [v[0]!, f32(f32(k * f32(0.926)) + v[1]!), v[2]!] as Vec3, tx: (w.rand() % 0x1001) - 0x800, ty: 0 }));
        const n = Math.trunc(f32(8 - f32(i * f32(0.4))));
        const c = new Scenery();
        c.life = lifetime(w, rec.hp);
        const st = { state: 0, t: 0, gone: 0 };
        c.react = (w2) => {
          if (st.gone !== 0 && st.gone++ > 0x3c) {
            c.dead = true;
            return;
          }
          if (c.flags & 8 && st.state === 0) {
            w2.sound?.(0x1d16a9); // FUN_0045ee20
            hitBurst(w2, c.flags, [v[0]!, v[1]!, v[2]!], 1);
            st.state = 1;
            st.t = 0;
          }
          c.flags = (c.flags & ~8) >>> 0;
          const floor = w2.defaultFloor ?? 0;
          if (st.state === 1) {
            st.t++;
            for (let k = 0; k < n; k++) {
              const b = books[k]!;
              let landed = false;
              if (k === 0 ? b.p[1] <= f32(floor + f32(0.463)) : !(b.p[1] > f32(floor + f32(1.6205)))) {
                landed = true;
                if (k === 0) {
                  b.p[1] = f32(floor + f32(0.463));
                  b.ty = 0;
                } else {
                  b.p[2] = f32(books[0]!.p[2] - f32(k * f32(1.2)));
                  b.p[1] = f32(floor + f32(1.6205));
                  b.ty = 0x17c0 - k;
                }
              } else {
                b.p[2] = f32(b.p[2] - f32(0.3));
                if (k * 2 < st.t) {
                  b.ty = ((b.ty + 0x300) << 16) >> 16;
                  b.p[1] = f32(b.p[1] - f32(0.4083));
                }
              }
              if (landed && k === n - 1 && st.gone === 0) st.gone = 1;
            }
          }
          c.parts = st.gone & 1 ? [] : books.slice(0, n).map((b) => ({ model: 0x1280, m: place(b.p, [an[0]! + b.tx, an[1]! + b.ty, an[2]!]) }));
        };
        c.target = { at: [v[0]!, f32(v[1]! + 3), v[2]!], radius: 5, on: () => st.state === 0 };
        c.parts = books.slice(0, n).map((b) => ({ model: 0x1280, m: place(b.p, [an[0]! + b.tx, an[1]! + b.ty, an[2]!]) }));
        s.children.push(c);
      }
      return s;
    }
    case 41: {
      // FUN_0045f760: shot → the two shutters swing open about z (+0x208 to 0x3800, then +0x20e to 0x3f00)
      s.life = lifetime(w, rec.hp);
      const st = { open: false, a1: 0, a2: 0, v1: 0, v2: 0, once: false };
      const leaf = (dx: number, dz: number, a: number) => rotateXLocal(rotateZLocal(rotateYLocal(translateLocal(identity(), f32(pos[0] + dx), pos[1], f32(pos[2] + dz)), ang[1]), a), ang[0]);
      s.react = (w2) => {
        if (s.flags & 8 && !st.open) {
          st.open = true;
          st.v1 = 0x200;
          w2.sound?.(0xe16a9); // FUN_0045f760: the shot
          hitBurst(w2, s.flags, pos, f32(1.2));
        }
        if (st.open) {
          if (st.a1 < 0x3800) {
            st.v1 += 0x30;
            st.a1 = (((st.a1 + st.v1) << 16) >> 16);
            if (st.a1 > 0x37ff) {
              st.a1 = 0x3800;
              w2.sound?.(0x1416a9); // the first shutter bangs open
            }
          }
          if (st.a2 < 0x3f00) {
            if (st.a1 > 0x800) {
              if (!st.once) {
                st.once = true;
                st.v1 -= 0x200;
              }
              st.v2 += 0x20;
              st.a2 = (((st.a2 + st.v2) << 16) >> 16);
            }
            if (st.a2 > 0x3eff) {
              st.a2 = 0x3f00;
              w2.sound?.(0x1416a9); // the second
            }
          }
        }
        s.parts = [{ model: 0x961, m: leaf(0, 0, st.a1) }, { model: 0x961, m: leaf(8, -1, st.a2) }];
      };
      s.target = { at: [pos[0], f32(pos[1] + 5), pos[2]], radius: 7 };
      return s;
    }
    case 44:
      // one object per entry (FUN_00456dc0); shot → the prop's break motion, held at its end (FUN_0045fe90)
      for (let i = 0; i < 7; i++) {
        const e = 0x005b6458 + i * 20;
        const p = [0, 2, 4].map((k) => f32(pe.i16(e + k) * f32(0.01)));
        const a = [8, 12, 16].map((k) => pe.i32(e + k));
        const m = place(p, a);
        const c = new Scenery();
        c.life = lifetime(w, rec.hp);
        c.parts.push(i < 2 ? { model: 0, m, prop: { type: 0x13, motion: 0x1fb } } : { model: 0x10a1, m });
        c.parts.push({ model: 0x110e, m, shadow: { x: p[0]!, z: p[2]!, s: 8 } });
        c.react = (w2) => {
          if (c.breakFrame === 0 && c.flags & 8) {
            w2.sound?.(0x1a16a9); // FUN_0045fe90
            hitBurst(w2, c.flags, p, 1.5);
            c.breakFrame = 1;
            c.flags &= ~8;
          }
          if (c.breakFrame > 0 && ++c.breakFrame > w2.motions.frames(0x1fb) - 2) c.breakFrame = w2.motions.frames(0x1fb) - 2;
        };
        c.target = { at: [p[0]!, f32(p[1]! + 5), p[2]!], radius: 5, on: () => c.breakFrame === 0 };
        s.children.push(c);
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
      // the wave (+0x1d8, from the record's yaw): each of the four models in turn, 0x200 on after each
      let phase = rec.angles?.[1] ?? 0;
      s.react = () => {
        for (const p of s.parts) if (p.model >= 0x17e5 && p.model <= 0x17e8) p.sheet = { banner: [(p.model - 0x17e5) * 5, phase + (p.model - 0x17e5) * 0x200] };
        phase = (phase + 0x800) & 0xffff;
      };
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
      // FUN_004618b0: shot → a shake (1, ×0.85 a frame while above 0.01: offsets (rand % 101 − 50)·s·0.01)
      const sh = { s: 0, o: [0, 0, 0, 0] };
      s.react = (w2) => {
        if (s.flags & 8) {
          w2.sound?.(0x1516a9); // FUN_004618b0
          s.flags &= ~8;
          sh.s = 1;
        }
        s.flags &= ~6;
        sh.o = [0, 0, 0, 0];
        if (sh.s > f32(0.01)) {
          sh.o = sh.o.map(() => f32(f32(f32((w2.rand() % 0x65) - 50) * sh.s) * f32(0.01)));
          sh.s = f32(sh.s * f32(0.85));
        }
        const [a, b, c, d] = sh.o as [number, number, number, number];
        const m = rotateYLocal(translateLocal(identity(), f32(a - 697.042), f32(-12.701), f32(b - 529.244)), -0xb00);
        s.parts = [{ model: 0xd7f, m }, { model: 0xd80, m: translateLocal(m, f32(c - a), f32(5.68), f32(d - b)) }];
      };
      s.removeAt.push([0x3f, 0x96]);
      s.target = { at: [f32(-697.042), f32(-9.861), f32(-529.244)], radius: 5 };
      return s;
    }
    case 66: {
      // one object per sign (FUN_00457740 / FUN_004622d0); only the hanging ones (0x1119–0x111b) take shots
      const [t, n] = rec.skeleton > 0 ? [0x005b71e8, 0x1d] : [0x005b6f68, 0x14];
      for (let i = 0; i < n; i++) {
        const e = t + i * 32, model = pe.u16(e);
        const p = [4, 8, 12].map((k) => pe.f32(e + k)), sc = [20, 24, 28].map((k) => pe.f32(e + k));
        let m = translateLocal(identity(), p[0]!, p[1]!, p[2]!);
        if (model === 0x111b) m = translateLocal(m, 0, 1.5, 0);
        m = rotateXLocal(rotateYLocal(rotateZLocal(m, 0), pe.i32(e + 16)), model === 0x10ee ? -0x4000 : 0);
        if (model === 0x111b) m = translateLocal(m, 0, -1.5, 0);
        const c = new Scenery();
        c.life = lifetime(w, rec.hp);
        c.parts.push({ model, m: scaleLocal(m, sc[0]!, sc[1]!, sc[2]!) });
        if (model === 0x1119 || model === 0x111a || model === 0x111b) {
          // the hanging signs swing about x: a shot → spin rand % 513 + 0x600; a screen shake just started
          // (DAT_00a3b84c 0x17 / 0x2f) → ±(rand % 513 + 0x20·shake); v −= (a + v) / 24
          const big = model === 0x1119, yaw = pe.i32(e + 16);
          let ax = 0, v = 0;
          c.react = (w2) => {
            if (c.flags & 8) {
              c.flags &= ~8;
              w2.sound?.(0x1116a9); // FUN_004622d0
              hitBurst(w2, c.flags, p, 1);
              v = (w2.rand() % 0x201) + 0x600;
            }
            const k = w2.shake ?? 0;
            if (k === 0x17 || k === 0x2f) {
              const sgn = 1 - 2 * (w2.rand() & 1);
              v = sgn * ((w2.rand() % 0x201) + k * 0x20);
            }
            v -= Math.trunc((ax + v) / 0x18);
            ax += v;
            c.flags &= ~6;
            let mm = translateLocal(identity(), p[0]!, p[1]!, p[2]!);
            if (model === 0x111b) mm = translateLocal(mm, 0, 1.5, 0);
            mm = rotateXLocal(rotateYLocal(rotateZLocal(mm, 0), yaw), ax);
            if (model === 0x111b) mm = translateLocal(mm, 0, -1.5, 0);
            c.parts = [{ model, m: scaleLocal(mm, sc[0]!, sc[1]!, sc[2]!) }];
          };
          c.target = { at: [p[0]!, f32(p[1]! + (big ? -5 : -3.5)), p[2]!], radius: big ? 6.5 : 4 };
        }
        s.children.push(c);
      }
      return s;
    }
    case 40:
      return glassPanes(rec, w, pe);
    case 77:
      return s;
  }
  return undefined;
}

/**
 * Kind 40 — window panes (`FUN_00456a70` / `FUN_0045f100`; the record's skeleton byte picks the set, count
 * @005b6338[set]): set 0 the church windows (0x1287 at T(16.473, 16.82, 4.749) · rotY(0x278d) · (@005b5eb8[i], 0)),
 * set 1 @005b5d98 {x y z, degrees} with 0x187a while DAT_008180f0[i] (0x01010101 at the stage start: panes 0–3)
 * else 0x187b, sets ≥ 6 @005b634c[set] {x y z} with model @005b63a8[set − 6]. Shot → the broken model (set 0
 * 0x1288, else +1; set 1 clears its flag) and 40 shards 0xcdc + k from (x, y + 3.5 (set 0: + 2), z): v = (rand % 26 ·
 * 0.01 · sin(rand % 513 + k·0x666), rand % 81 · 0.01, … cos), spins rand % 1025 − 0x200, gravity 0.02722, the default
 * floor + 1 at ×−0.4, scale @005b63fc[set] · 0.01, for 100 frames. Registered while whole at (x, y + 2.5 (set 0) /
 * 8 (0x187a) / 5 (0x183a, 0x1764) / 0, z), radius 5.5. Removed at camera path 0x74 time 0x50 / 0x77 time 10.
 * The shards fly under their own light colour (FUN_004c2b30). The sets' own yaws and sizes: `paneShape`; set 9's panes
 * each with a second model (+0x96) at (86.268 / 127.832, −11.476, −232.219). In Stage 2 flag 0x77 removes them, and in
 * its block 0x10 the shards fall past the floor.
 */
const PLAIN: Vec3 = [1, 1, 1];

/** FUN_00456a70's switch (and FUN_0045f100's for sets 13 / 14): pane `i` of `set` — angles x y z, scale. */
function paneShape(pe: PeImage, set: number, i: number): { an: Vec3; size: Vec3 } {
  const u = (k: number): Vec3 => [f32(k), f32(k), f32(k)];
  switch (set) {
    case 6: return { an: [0, i < 3 ? 0x4000 : 0xc000, 0], size: u(1.5) };
    case 9: return { an: [0, 0, 0], size: u(0.8) };
    case 11: return { an: [0, pe.i32(0x005b63e0 + i * 4), 0], size: u(pe.f32(0x005b63c4 + i * 4)) };
    case 12: return { an: [0, pe.i32(0x005b63ec + i * 4), 0], size: u(pe.f32(0x005b63d0 + i * 4)) };
    case 13: return { an: [0, -0x5660, 0], size: [f32(0.8058), f32(1.282), 1] };
    case 14: return { an: [-0x13dd, -0x4127, 0x13de], size: [f32(1.1958), f32(0.8459), f32(0.8)] };
    case 17: case 18: return { an: [0, -0x4000, 0], size: PLAIN };
    case 19: return { an: [0, i === 0 ? 0x298e : -0x4000, 0], size: PLAIN };
    default: return { an: [0, 0, 0], size: PLAIN };
  }
}

const paneFlags = new WeakMap<object, Uint8Array>();

function glassPanes(rec: SpawnRecord, w: World, pe: PeImage): Scenery {
  const set = rec.skeleton;
  const n = (pe.u8(0x005b6338 + set) << 24) >> 24;
  const flags = paneFlags.get(w.flags) ?? new Uint8Array([1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  paneFlags.set(w.flags, flags);
  const g = new Scenery();
  const shardScale = f32(pe.u8(0x005b63fc + set) * f32(0.01));
  for (let i = 0; i < n; i++) {
    let pos: Vec3, { an, size } = paneShape(pe, set, i), model: number;
    if (set === 0) {
      const m = translateLocal(rotateYLocal(translateLocal(identity(), f32(16.473), f32(16.8210), f32(4.7490)), 0x278d), pe.f32(0x005b5eb8 + i * 8), 0, pe.f32(0x005b5ebc + i * 8));
      pos = [m[12]!, m[13]!, m[14]!];
      model = 0x1287;
    } else if (set === 1) {
      const v = [0, 4, 8, 12, 16, 20].map((k) => pe.f32(0x005b5d98 + i * 24 + k));
      pos = [v[0]!, v[1]!, v[2]!];
      an = v.slice(3).map((d) => Math.trunc(f32(d * DEG))) as Vec3;
      model = flags[i] === 1 ? 0x187a : 0x187b;
    } else {
      const t = pe.u32(0x005b634c + set * 4);
      pos = [pe.f32(t + i * 12), pe.f32(t + i * 12 + 4), pe.f32(t + i * 12 + 8)];
      model = pe.u16(0x005b63a8 + (set - 6) * 2);
    }
    const c = new Scenery();
    c.life = lifetime(w, rec.hp);
    c.removeAt.push([0x74, 0x50], [0x77, 10]);
    let broken = false, t = 0;
    const pane = () => {
      const parts = [{ model, m: place(pos, an, size) }];
      if (set === 9) parts.push({ model: model + 0x96, m: place([i === 0 ? f32(86.2678) : f32(127.8322), f32(-11.4758), f32(-232.219)], [0, 0, 0]) });
      return parts;
    };
    const shards: { p: Vec3; a: Vec3; v: Vec3; s: Vec3 }[] = [];
    const lift = set === 0 ? 2.5 : model === 0x187a ? 8 : model === 0x183a || model === 0x1764 ? 5 : 0;
    c.react = (w2) => {
      if (w2.stage === 2 && w2.flags[0x77]) {
        c.dead = true;
        c.parts = [];
        return;
      }
      if (c.flags & 8 && !broken && (set !== 1 || flags[i] !== 0)) {
        const RAD = (2 * Math.PI) / 65536;
        for (let k = 0, a = 0; a < 0xfff0; k++, a += 0x666) {
          const y = f32(pos[1] + f32(3.5)) - (set === 0 ? f32(1.5) : 0);
          const ang = [0, 0, 0].map(() => ((w2.rand() << 16) >> 16)) as Vec3;
          const sx = Math.sin(((w2.rand() % 0x201) + a) * RAD);
          const vx = f32(f32((w2.rand() % 0x1a) * f32(0.01)) * f32(sx));
          const vy = f32((w2.rand() % 0x51) * f32(0.01));
          const cz = Math.cos(((w2.rand() % 0x201) + a) * RAD);
          const vz = f32(f32((w2.rand() % 0x1a) * f32(0.01)) * f32(cz));
          const sp = [0, 0, 0].map(() => (w2.rand() % 0x401) - 0x200) as Vec3;
          shards.push({ p: [pos[0], f32(y), pos[2]], a: ang, v: [vx, vy, vz], s: sp });
        }
        // FUN_0045f100: the break sound by rand & 1 (0 → 0x2d16a9)
        w2.sound?.(w2.rand() & 1 ? 0x2c16a9 : 0x2d16a9);
        broken = true;
        c.flags &= ~8;
        if (set === 0) model = 0x1288;
        else {
          model++;
          if (set === 1) flags[i] = 0;
        }
      }
      c.parts = pane();
      if (broken && t < 100) {
        const floor = f32((w2.defaultFloor ?? 0) + 1);
        shards.forEach((q, k) => {
          q.v[1] = f32(q.v[1] - f32(0.02722));
          for (let j = 0; j < 3; j++) {
            q.p[j] = f32(q.v[j]! + q.p[j]!);
            q.a[j] = ((q.a[j]! + q.s[j]!) << 16) >> 16;
          }
          if (q.p[1] < floor && !(w2.stage === 2 && w2.block === 0x10)) {
            q.p[1] = floor;
            q.v[1] = f32(q.v[1] * f32(-0.4));
          }
          c.parts.push({ model: 0xcdc + k, m: place(q.p, q.a, [shardScale, shardScale, shardScale]), light: w2.stage === 1 && w2.block === 1 ? [0.5, 1, 0.5] : [1, 1, f32(0.8)] });
        });
        t++;
      }
    };
    c.parts = pane();
    c.target = { at: [pos[0], f32(pos[1] + lift), pos[2]], radius: 5.5, on: () => !broken };
    g.children.push(c);
  }
  return g;
}
