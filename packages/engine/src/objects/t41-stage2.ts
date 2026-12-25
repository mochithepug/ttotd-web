/**
 * Stage 2's placed props (type 0x41): the set-up FUN_00454d30 (or the kind's own @005b5198[kind]) and the task
 * @005b52d4[kind]. Common to all (FUN_00454d30): position +0x1a4 = the record's, angles +0x1d4 / +0x1d8 / +0x1dc =
 * the record's x / y / z, model +0x294 and lifetime +0x11c = the record hp, the lifetime counted in script changes
 * (FUN_00454a20, from 0). A word box only for kinds whose flags @005b5410[kind] are set and a record skeleton byte
 * (the item) ≠ 0 — kinds 19 and 25 make theirs in their own set-up case, always.
 * Flags below are the event flags DAT_00a396c0 + n (w.flags[n]); the script counter DAT_00a11850 is w.scene.
 *
 *   1   FUN_004562b0 / FUN_00460950   a world-space model @005b5afc[skeleton byte]; 0x13f6 adds 0x13f4, 0x13f8 adds
 *                                     0x13fb; flag 9: 0x13f6 → 0x13f8, 0x13ef → 0x13f1. Gone with flag 0x77, or in
 *                                     block 35 at script 2. Water: its texture drifts (DrawItem.sheet).
 *   5   — / FUN_00459770              model (record hp) at translate · rotZ · rotY · rotX; gone with flag 0x13.
 *   8   case 8 / FUN_00459a60         a raft 0x1aea − hp (×2.5) bobbing: its centre circles 0.15 (+0x180 a frame),
 *                                     x / z tilt sin / cos (+0x100 a frame) · 384, about the circle's point; three
 *                                     crates 0x1d70 (FUN_00459c70) on it from @005b6418 / @005b6440 — shot, a crate
 *                                     falls (−0.006805 a frame, turning) and splashes below y −25. 11 script changes.
 *   10  case 10 / FUN_004597f0        flipbook 0x1101 … 0x1109 at translate · rotY.
 *   11  case 0xb / FUN_0045a630       a fly 0x1f7 / 0x1f8 circling (radius sin · 0.5 + 3, height sin · 1.5); shot →
 *                                     it drops to the floor. Radius 2.
 *   12  case 0xc / FUN_0045a800       model (record hp) at translate · rotZ · rotY · rotX; lifetime = skeleton byte.
 *   13  case 0xd / FUN_0045a900       a lamp: world-space 0x1d0d / 0x1d0e blinking every 40 frames, 0x1d07 at the
 *                                     place; flag 0x6d: it falls to y −6 and bounces. Gone with flag 0x77.
 *   14  case 0xe / FUN_0045ab10       a bottle 0x110f (×0.4) at y 36 with a word (flags 8; 0x200 after 0x81 frames;
 *                                     at 0xe5 untyped the word goes); typed → route 1, it jumps (0.45, −0.02722)
 *                                     spinning and topples. Counts in DAT_00a3ba4a while up.
 *   16  FUN_00456320 / FUN_0045b010   six floats 0xa81 at y −1.9 (@005b5a78 ×0.1, random yaw); shot → 0xa87 flies
 *                                     off (along the camera's yaw + 0x8000) and floats, 0xa86 left at the spot.
 *   17  FUN_004563f0 / FUN_0045b680   three pieces 0x873 + i (×0.05) falling (−0.05444) to the floor.
 *   18  case 0x12 / FUN_0045b7b0      what the boss breaks through: the prop skeleton type 1 motion 0x1ff, played with
 *                                     flag 0x5f (0x6b frames), then gone. Stage 5's bridge: type 0x19, flag 0xb.
 *   19  case 0x13 / FUN_0045b860      a chest 0x1f6 and its lid 0x1110 with a word (flags 8): the lid opens at 30 /
 *                                     70 frames (yaw sin · 1536, lid sin(a − 0x2000) · −4096); open once → 0x200 (the word
 *                                     shows); typed → route 1, the lid falls; four openings untyped → gone.
 *                                     One enemy while open.
 *   20  case 0x14 / FUN_0045bd10      a sign 0x20a spinning (yaw +0x100 a frame, a shot +0x400, back to 0x180).
 *   21  — / FUN_0045be30              a fire 0x137a + rand % 10 at translate · rotY.
 *   24  FUN_004564a0 / FUN_0045be90   a chain of 20 links 0x127d, each 1.5 below the last, swinging (a shot kicks the
 *                                     links from two above it).
 *   25  case 0x19 / FUN_0045c8b0      a lever: the prop skeleton type 10 motion 0x1f0, a word (flags 0x208); typed in
 *                                     block 23 → route 1 and the motion; one enemy until then (or 0xfe frames).
 *   26  FUN_00456550 / FUN_0045cac0   world-space 0x1a33 at half alpha — a water sheet, its waves
 *                                     and drifting texture made by the web layer (DrawItem.sheet). Gone with flag 0x77.
 *   27  case 0x1b / FUN_0045cc90      a box 0x185d; flag 0x61 → the prop skeleton type 7 motion 0x1fc plays.
 *   28  case 0x1c / FUN_0045cd80      the prop skeleton type 10 motion 0x1f0 at T · rotY · rotX(a) · T(0, 0, −6.5);
 *                                     flag 0x60: it falls flat (a +0x10, +0x20 a frame to 0x4000).
 *   29  FUN_00456590 / FUN_0045ce60   nine models 0x1cfe + i at @005b5a90 + (17, −5, 0) turning (−0x80 a frame;
 *                                     3 and 7 not drawn).
 *   30  — / FUN_0045cf20              model 0x207; flag 0x67: it falls (−0.02722) tumbling.
 *   32  case 0x20 / FUN_0045d190      a lift 0x1a2e with two gates (0x1a2f pairs) and a bar 0x1a35: flag 0x37 → the
 *                                     player's height − 15, flags 0x6b / 0x6c open the gates, then the bar.
 *   33  case 0x21 / FUN_00464380      flipbook (record hp) + frame, to frame (angle z), then gone.
 *   35  — / FUN_0045dfb0              two shutters 0x18c6 / 0x18c7 flapping while flag 0x68 and not 0x69.
 *   37  FUN_00456610 / FUN_0045e250   two crates 0x185d stacked (+0.05, +7.197, +0.05); the item's crate has the
 *                                     word (flags 0x400018); typed / shot → it breaks (prop type 7, motion 0x1fc);
 *                                     the lower one first → the upper tips and drops onto it.
 *   42  FUN_00456da0 / FUN_0045f950   world-space 0x18d7, gone at script 2.
 *   47  FUN_00456eb0 / FUN_00460300   0x13d2 (×0.4, turned −0x4000 about x) at alpha 0.8; gone with flag 0x11 / script 2.
 *   48  FUN_00456ef0 / FUN_00460390   a lamp 0x1860 (×3, 2 up); shot → 30 shards 0xcdc + k (×0.5) for 90 frames,
 *                                     0x1861 (×2) left. While it is there a flickering
 *                                     point light of the second set shines from it (none 90 frames after the shot).
 *   49  case 0x31 / FUN_00460c70      a pot 0x1fa with its shadow; shot → it rocks (springs back, /32 a frame).
 *   58  case 0x3a / FUN_00461ae0      0x1f9; shot → it slides off (+0.5 x / z a frame, falling after 9) spinning.
 *   60  case 0x3c / FUN_00461d50      0x200 (×(0.25, 0.5, 0.25)); shot → it flies (0.3 up, x ±0.5) spinning.
 *   64  case 0x40 / FUN_004620c0      0x1cfd and 0xc5e 18 above it swinging about z (±0x3c a frame).
 *   70 / 71 / 72                      FUN_00459f80 / FUN_00462d90 remove themselves at their first frame.
 * Shots burst (FUN_00459600 / FUN_00459e90: effects.ts HitBurst). Not ported: the hit statistics (FUN_004581a0),
 * the lights some of them turn.
 */
import { freeLightSlot, takeLightSlot } from './t2b-light.ts';
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { Scenery } from './t41-scenery.ts';
import { boxBroken, itemState, setUpItem, type LifeTime } from './items.ts';
import type { WordOwner } from './wordbox.ts';
import { Splash } from './water.ts';
import { hitBurst } from './effects.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const SEGA = (2 * Math.PI) / 65536;
const sin = (a: number) => Math.sin(a * SEGA);
const cos = (a: number) => Math.cos(a * SEGA);

const T = (p: readonly number[]) => translateLocal(identity(), p[0]!, p[1]!, p[2]!);
/** translate · rotZ · rotY · rotX (· scale) — FUN_004c2600, 2450, 2360, 2270, 2540. */
function place(p: readonly number[], a: readonly number[], s?: number | readonly number[]): Mat4 {
  let m = rotateXLocal(rotateYLocal(rotateZLocal(T(p), a[2]!), a[1]!), a[0]!);
  if (s !== undefined) m = typeof s === 'number' ? scaleLocal(m, s, s, s) : scaleLocal(m, s[0]!, s[1]!, s[2]!);
  return m;
}
const life = (w: World, hp: number): LifeTime => ({ hp, scene: w.scene ?? 0, count: 0 });
/** crt_rand() & 1 ? −1 : 1 … ((rand & 1) · −0xa0 + 0x60) − rand % 0x21: a spin of ±(0x40…0x60). */
const spin = (w: World) => (w.rand() & 1) * -0xa0 + 0x60 - (w.rand() % 0x21);

/** A placed prop with a word (kinds 14, 19, 25 and the item's crate of 37). */
class WordProp extends Scenery implements WordOwner {
  wordFlags = 0;
  hp = 0;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  /** The word's anchor (world), set by the kind each frame; undefined = none. */
  at?: Vec3;
  /** Kind 37's upper crate: tip it over. */
  tip?: (w: World) => void;

  override update(w: World) {
    super.update(w);
    if (this.at) {
      this.worldAnchor = this.at;
      this.anchor = transformPoint(w.view, this.at) as Vec3;
    }
  }

  /**
   * FUN_004b32f0: the hit flags (8 and the player's) — the task reacts to flag 8. No more words for it: the exe leaves
   * flag 0x200 on, and the bottle / lever get a second word for a few frames once the popup is over.
   */
  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.wordFlags = ((this.wordFlags & ~0x200) | 0x400) >>> 0;
  }
}

/** One more frame of a sheet's texture drift (DrawItem.sheet). */
function drift(d: { sin: number; cos: number }, frame: number) {
  const a = (frame * 0x180 * Math.PI) / 0x8000;
  d.sin += Math.sin(a);
  d.cos += Math.cos(a);
}

/** The word flags of a kind (@005b5410). */
const kindWords = (pe: PeImage, kind: number) => pe.u32(0x005b5410 + kind * 4);

export function createStage2Prop(rec: SpawnRecord, w: World, pe: PeImage): GameObject | undefined {
  const pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
  const ang = [...(rec.angles ?? [0, 0, 0])] as Vec3;
  const sk = rec.skeleton;
  switch (rec.kind) {
    case 1: {
      const s = new Scenery();
      let model = pe.u16(0x005b5afc + sk * 2);
      s.life = life(w, rec.hp);
      const flow = { sin: 0, cos: 0, k: 0.00075, maxZ: sk ? undefined : -1870 };
      s.react = (w2) => {
        if (w2.flags[0x77] || (w2.block === 0x23 && w2.scene === 2)) s.dead = true;
        // FUN_00460950: the texture of its vertices drifts, but for a few moments
        // (in Drill mode only from GO to the end: flags 0xf1 / 0xf2)
        if ((!w2.drill || (w2.flags[0xf1] && !w2.flags[0xf2])) && (model !== 0x13f6 || w2.flags[8]) && (model !== 0x13ef || w2.camPath === 0x7e) && !w2.flags[0x6a] && !(w2.camPath === 0x8e && w2.camTime === 0x163)) drift(flow, w2.frame);
        const out: Scenery['parts'] = [{ model, m: identity(), sheet: { drift: { ...flow } } }];
        if (model === 0x13f6) out.push({ model: 0x13f4, m: identity() });
        if (model === 0x13f8) out.push({ model: 0x13fb, m: identity() });
        s.parts = out;
        if (w2.flags[9]) model = model === 0x13f6 ? 0x13f8 : model === 0x13ef ? 0x13f1 : model;
        if (model === 0x13f1 && w2.camPath === 0x7e) model = 0x13ef;
      };
      return s;
    }
    case 5: {
      const s = new Scenery();
      s.parts.push({ model: rec.hp & 0xffff, m: place(pos, ang) });
      s.react = (w2) => {
        if (w2.flags[0x13]) s.dead = true;
      };
      return s;
    }
    case 8:
      return raft(rec, w, pe, pos, ang);
    case 10: {
      const s = new Scenery();
      s.life = life(w, 2);
      s.anim = { base: 0x1101, last: 0x110a - 0x1101 - 1, frame: 0, m: rotateYLocal(T(pos), ang[1]) };
      return s;
    }
    case 11: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      let ax = ang[0], ay = ang[1], ph = 0, r = 0, h = 0, vy = 0, hit = false;
      const p: Vec3 = [...pos];
      s.target = { at: p, radius: 2 };
      s.react = (w2) => {
        if (s.flags & 8 && !hit) hit = true;
        if (!hit) {
          ay += 0x400;
          ax += 0x1000;
          ph += (w2.rand() % 0x501) + 0x900;
          r = f32(sin(ph) * 0.5 + 3);
          h = f32(sin(ph) * 1.5);
        } else {
          vy = f32(vy - f32(0.02722));
          p[1] = f32(p[1] + vy);
          const floor = w2.defaultFloor ?? 0;
          if (p[1] < floor) p[1] = floor;
        }
        const at: Vec3 = [f32(sin(ay) * r + p[0]), f32(sin(ax) * h + p[1]), f32(cos(ay) * r + p[2])];
        s.parts = [{ model: 0x1f7 + (w2.frame & 1), m: rotateYLocal(T(at), -ay) }];
        s.target!.at = [...p];
      };
      return s;
    }
    case 12: {
      const s = new Scenery();
      s.secondLight = !w.drill; // FUN_0045a800: never in Drill mode
      s.life = life(w, sk);
      s.removeAt.push([0x3f, 0x96]);
      s.parts.push({ model: rec.hp & 0xffff, m: place(pos, ang, 1) });
      return s;
    }
    case 13:
      return lamp(rec, w, pos);
    case 14:
      return bottle(rec, w, pe, pos, ang);
    case 16:
      return floats(rec, w, pe);
    case 17: {
      const s = new Scenery();
      for (let i = 0; i < 3; i++) {
        const c = new Scenery();
        const a = i * 0x4000;
        // FUN_004563f0: (sin a · 0, sin a · 0, sin a · 0) from the record — the factors are 0 in the exe
        void a;
        const p: Vec3 = [...pos];
        let vy = f32(-0.1);
        c.target = { at: p, radius: 2 };
        c.react = (w2) => {
          if (c.flags & 8) {
            hitBurst(w2, c.flags, p, f32(1.2)); // FUN_0045b680
            c.flags &= ~8;
            w2.sound?.(0xe16a9);
            vy = f32(0.3);
          }
          vy = f32(vy - f32(0.05444));
          p[1] = f32(p[1] + vy);
          if (p[1] < (w2.defaultFloor ?? 0)) c.dead = true;
          c.parts = [{ model: 0x873 + i, m: scaleLocal(T(p), 0.05, 0.05, 0.05) }];
          c.target!.at = [...p];
        };
        s.children.push(c);
      }
      return s;
    }
    case 18: {
      const s = new Scenery();
      const type = w.stage === 2 ? 1 : 0x19;
      let frame = 0;
      s.react = (w2) => {
        s.parts = [{ model: 0, m: T(pos), prop: { type, motion: 0x1ff } }];
        s.breakFrame = frame;
        if (!(w2.stage === 2 ? w2.flags[0x5f] : w2.stage === 5 && w2.flags[0xb])) return;
        if (++frame > 0x6b) {
          if (w2.stage === 2 && w2.block !== 0x25) w2.flags[0x5f] = 0;
          s.dead = true;
        }
      };
      return s;
    }
    case 19:
      return chest(rec, w, pe, pos, ang);
    case 20: {
      const s = new Scenery();
      let yaw = ang[1], spinV = 0x100;
      s.life = life(w, rec.hp);
      s.target = { at: [pos[0], f32(pos[1] - 1), pos[2]], radius: 7 };
      s.react = (w2) => {
        if (s.flags & 8) {
          s.flags &= ~8;
          w2.sound?.(0xe16a9);
          hitBurst(w2, s.flags, pos, 1); // FUN_0045bd10
          spinV += 0x400;
        }
        if (spinV > 0x180) spinV -= 0x20;
        yaw += spinV;
        s.parts = [{ model: 0x20a, m: rotateYLocal(T(pos), yaw) }];
      };
      return s;
    }
    case 21: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      s.react = (w2) => {
        s.parts = [{ model: 0x137a + (w2.rand() % 10), m: rotateYLocal(T(pos), ang[1]) }];
      };
      return s;
    }
    case 24:
      return chain(rec, w, pos);
    case 25:
      return lever(rec, w, pe, pos, ang);
    case 26: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      const flow = { sin: 0, cos: 0, k: 0.0004 };
      let n = 0;
      s.react = (w2) => {
        if (w2.flags[0x77]) s.dead = true;
        drift(flow, w2.frame);
        n++;
      };
      s.draw = () => (s.dead || n === 0 ? [] : [{ model: 0x1a33, world: identity(), alpha: 0.5, sheet: { heights: (n - 1) * 0x200, drift: { ...flow } } }]);
      return s;
    }
    case 27: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      let frame = 0;
      s.react = (w2) => {
        const base = rotateYLocal(T(pos), ang[1]);
        if (!w2.flags[0x61]) {
          s.parts = [{ model: 0x185d, m: base }];
          return;
        }
        if (frame < w2.motions.frames(0x1fc) - 2) frame++;
        s.breakFrame = frame;
        s.parts = [{ model: 0, m: base, prop: { type: 7, motion: 0x1fc } }];
      };
      return s;
    }
    case 28: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      let ax = ang[0], v = 0;
      s.react = (w2) => {
        if (w2.flags[0x60] && ax === 0) v = 0x10;
        if (v > 0 && ax < 0x4000) {
          v += 0x20;
          ax += v;
          if (ax > 0x4000) {
            w2.sound?.(0x1a16a9);
            ax = 0x4000;
          }
        }
        s.parts = [{ model: 0, m: translateLocal(rotateXLocal(rotateYLocal(T(pos), ang[1]), ax), 0, 0, -6.5), prop: { type: 10, motion: 0x1f0 } }];
      };
      return s;
    }
    case 29: {
      const s = new Scenery();
      for (let i = 0; i < 9; i++) {
        const c = new Scenery();
        const e = 0x005b5a90 + i * 12;
        const p: Vec3 = [f32(pe.f32(e) + 17), f32(pe.f32(e + 4) - 5), pe.f32(e + 8)];
        c.life = life(w, rec.hp);
        const a: Vec3 = [0, 0, 0];
        c.react = () => {
          if (i === 4 || i === 5) a[1] -= 0x80;
          else a[0] -= 0x80;
          c.parts = i === 3 || i === 7 ? [] : [{ model: 0x1cfe + i, m: place(p, a) }];
        };
        s.children.push(c);
      }
      return s;
    }
    case 30: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      const p: Vec3 = [...pos], a: Vec3 = [...ang];
      let vy = 0;
      s.react = (w2) => {
        if (w2.flags[0x67]) {
          vy = f32(vy - f32(0.02722));
          a[0] -= 0x100;
          a[2] += 0x100;
          p[1] = f32(p[1] + vy);
          p[2] = f32(p[2] + f32(0.8));
        }
        s.parts = [{ model: 0x207, m: place(p, a) }];
      };
      return s;
    }
    case 32:
      return lift(rec, w, pos);
    case 33: {
      const s = new Scenery();
      let frame = 0;
      const last = ang[2];
      s.react = () => {
        s.parts = [{ model: (rec.hp & 0xffff) + frame, m: place(pos, ang) }];
        if (++frame > last) s.dead = true;
      };
      return s;
    }
    case 35: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      let st = 0, t = 0, ph = 0, yaw = 0;
      s.react = (w2) => {
        if (w2.flags[0x68] === 1 && !w2.flags[0x69]) {
          if (st === 0) {
            if (++t === 0x14 || t === 0x32) {
              st = 1;
              if (t === 0x32) t = 0;
              w2.sound?.(0x1c16a9);
            }
          } else {
            ph += ph < 0x4000 ? 0x2000 : 0x1000;
            yaw = Math.trunc(sin(ph) * 1536);
            if (ph > 0x8000) [ph, yaw, st] = [0, 0, 0];
          }
        } else yaw = 0;
        s.parts = [
          { model: 0x18c6, m: rotateYLocal(T([f32(-620.552), f32(66.294), f32(-997.982)]), yaw) },
          { model: 0x18c7, m: rotateYLocal(T([f32(-620.552), f32(66.294), f32(-980.818)]), -yaw) },
        ];
      };
      return s;
    }
    case 37:
      return crates(rec, w, pe, pos, ang);
    case 42: {
      const s = new Scenery();
      s.parts.push({ model: 0x18d7, m: identity() });
      s.react = (w2) => {
        if (w2.scene === 2) s.dead = true;
      };
      return s;
    }
    case 47: {
      const s = new Scenery();
      s.parts.push({ model: 0x13d2, m: scaleLocal(rotateXLocal(T(pos), 0xc000), 0.4, 0.4, 0.4) });
      s.react = (w2) => {
        if (w2.flags[0x11] === 1 || w2.scene === 2) s.dead = true;
      };
      return s;
    }
    case 48:
      return gasLamp(rec, w, pos, ang);
    case 49:
      return pot(rec, w, pe, pos, ang);
    case 58: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      const p: Vec3 = [...pos], a: Vec3 = [...ang];
      let st = 0, t = 0, vy = 0;
      s.target = { at: p, radius: 3 };
      s.react = (w2) => {
        if (s.flags & 8 && st === 0) {
          w2.sound?.(0x1516a9);
          s.flags &= ~8;
          st = 1;
        }
        if (st === 1) {
          p[0] = f32(p[0] + 0.5);
          p[2] = f32(p[2] + 0.5);
          if (t++ > 8) {
            vy = f32(vy - f32(0.02722));
            p[1] = f32(p[1] + vy);
          }
          a[0] += 0x200;
          a[2] += 0x200;
        }
        s.parts = [{ model: 0x1f9, m: place(p, a) }];
        s.target!.at = [...p];
      };
      return s;
    }
    case 60: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      const p: Vec3 = [...pos], a: Vec3 = [...ang];
      let st = 0, vx = 0, vy = 0, vz = 0;
      s.target = { at: p, radius: 2 };
      s.react = (w2) => {
        if (st === 0 && s.flags & 8) {
          w2.sound?.(0x1116a9);
          hitBurst(w2, s.flags, p, 1); // FUN_00461d50
          [vy, vz, st] = [f32(0.3), 0.5, 1];
          vx = f32((w2.rand() % 0xb) * f32(0.1) - 0.5);
        } else if (st === 1) {
          vy = f32(vy - f32(0.02722));
          a[0] += 0x400;
          a[2] += 0x400;
          p[0] = f32(p[0] + vx);
          p[1] = f32(p[1] + vy);
          p[2] = f32(p[2] + vz);
        }
        s.parts = [{ model: 0x200, m: place(p, a, [0.25, 0.5, 0.25]) }];
        s.target!.at = [...p];
      };
      return s;
    }
    case 64: {
      const s = new Scenery();
      s.life = life(w, rec.hp);
      let v = -32, dv = -2, az = 0x400;
      s.react = () => {
        if (Math.abs(v) > 0x3c) dv = -dv;
        az += v;
        v += dv;
        const base = scaleLocal(rotateYLocal(T(pos), ang[1]), f32(0.7), f32(0.7), f32(0.7));
        s.parts = [
          { model: 0x1cfd, m: base },
          { model: 0xc5e, m: rotateZLocal(translateLocal(base, 0, 18, 0), az) },
        ];
      };
      return s;
    }
    case 70:
    case 71:
    case 72:
      return undefined;
  }
  return undefined;
}

/** Kind 8 (FUN_00459a60) and its crates (FUN_00459c70). */
function raft(rec: SpawnRecord, w: World, pe: PeImage, pos: Vec3, ang: Vec3): Scenery {
  const s = new Scenery();
  s.life = life(w, 11);
  let ph = w.rand() & 0xffff, tx = w.rand() & 0xffff, tz = w.rand() & 0xffff;
  let m = identity();
  const model = 0x1aea - (rec.hp & 0xffff);
  s.react = () => {
    ph += 0x180;
    tx += 0x100;
    tz += 0x100;
    const off: Vec3 = [f32(sin(ph) * f32(0.15)), 0, f32(cos(ph) * f32(0.15))];
    const ax = Math.trunc(sin(tx) * 384), az = Math.trunc(cos(tz) * 384);
    const r = rotateXLocal(rotateZLocal(rotateYLocal(identity(), ang[1]), az), ax);
    const ro = transformPoint(r, off);
    m = scaleLocal(translateLocal(rotateXLocal(rotateZLocal(rotateYLocal(T([pos[0] + off[0], pos[1], pos[2] + off[2]]), ang[1]), az), ax), -ro[0], -ro[1], -ro[2]), 2.5, 2.5, 2.5);
    s.parts = [{ model, m }];
  };
  for (let i = 0; i < 3; i++) {
    const c = new Scenery();
    c.life = life(w, 11);
    const p: Vec3 = [pe.f32(0x005b6418 + i * 12), pe.f32(0x005b641c + i * 12), pe.f32(0x005b6420 + i * 12)];
    const a: Vec3 = [pe.i16(0x005b6440 + i * 6), pe.i16(0x005b6442 + i * 6), pe.i16(0x005b6444 + i * 6)];
    let vy = 0, falling = false;
    c.target = { at: [0, 0, 0], radius: 2.5 };
    c.react = (w2) => {
      if (c.flags & 8) {
        c.flags &= ~8;
        w2.sound?.(0x1d16a9);
        hitBurst(w2, c.flags, c.target!.at, 1, false); // FUN_00459c70 → FUN_00459e90
        falling = true;
      }
      if (falling) {
        vy = f32(vy - f32(0.006805));
        a[2] -= 0x200;
        p[1] = f32(p[1] + vy);
      }
      const cm = place(p, a);
      const world = mulLocal(m, cm);
      const at = transformPoint(world, [0, 0, 0]) as Vec3;
      c.parts = [{ model: 0x1d70, m: world }];
      c.target!.at = at;
      if (at[1] < -25) {
        w2.addObject?.(new Splash(w2, at, [0, 0, 0], 0, 1));
        w2.sound?.(0x4316a9);
        c.dead = true;
      }
    };
    s.children.push(c);
  }
  return s;
}

/** parent · child (both row-vector D3D matrices: child first). */
function mulLocal(parent: Mat4, child: Mat4): Mat4 {
  const o = new Float32Array(16);
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += child[r * 4 + k]! * parent[k * 4 + c]!;
      o[r * 4 + c] = v;
    }
  return o;
}

/** Kind 13 (FUN_0045a900). */
function lamp(rec: SpawnRecord, w: World, pos: Vec3): Scenery {
  const s = new Scenery();
  s.life = life(w, rec.hp);
  const p: Vec3 = [...pos];
  let st = 0, blink = 0, model = 0x1d0e, vy = 0, dz = 0, changed = false;
  const lt = s.life;
  s.react = (w2) => {
    if (lt.scene !== (w2.scene ?? 0) || changed) {
      changed = false;
      model = 0x1d0e;
    }
    if (w2.flags[0x77]) s.dead = true;
    if (st === 0) {
      if (w2.frame % 0x28 === 0) {
        blink = 1 - blink;
        model = 0x1d0d + blink;
      }
      if (w2.flags[0x6d] === 1) {
        w2.sound?.(0x19a9);
        w2.sound?.(0x3517a9);
        st = 1;
        model = 0x1d0d;
      }
    } else if (st === 1) {
      vy = f32(vy - f32(0.02));
      p[1] = f32(p[1] + vy);
      if (p[1] < -6) {
        p[1] = -6;
        st = 2;
        dz = f32(0.4);
        w2.sound?.(0x1916a9);
      }
    } else if (st === 2) {
      dz = f32(dz * f32(-0.925));
      if (dz < 0 && -dz < 0.05) [dz, st] = [0, 3];
      else if (dz >= 0 && dz < 0.05) [dz, st] = [0, 3];
    }
    s.parts = [
      { model, m: identity() },
      { model: 0x1d07, m: T([p[0], p[1], f32(p[2] + dz)]) },
    ];
  };
  return s;
}

/** Kind 14 (case 0xe / FUN_0045ab10): the bottle. */
function bottle(rec: SpawnRecord, w: World, pe: PeImage, pos: Vec3, ang: Vec3): WordProp {
  const s = new WordProp();
  const words = kindWords(pe, 14);
  if (words && rec.skeleton) {
    s.wordFlags = words;
    setUpItem(w, pe, rec.skeleton, ang[0]);
  }
  s.hp = rec.hp;
  const p: Vec3 = [pos[0], 36, pos[2]];
  const a: Vec3 = [...ang];
  let t = 0, st = 0, vy = 0, g = 0, sx = 0;
  w.attackers = (w.attackers ?? 0) + 1;
  s.react = (w2) => {
    if (t === 0x81 && !(s.flags & 8)) s.wordFlags |= 0x200;
    if (++t === 0xe5 && st === 0) {
      w2.attackers--;
      s.flags |= 0x40000000;
      s.wordFlags &= ~0x200;
      s.dropWord = true;
    }
    if (w2.block === 6 || t > 0x1c1) s.dead = true;
    if (s.flags & 8 && !(s.flags & 0x40000000)) {
      w2.route?.(1 - s.hp);
      w2.sound?.(0x1116a9);
      vy = f32(0.45);
      s.flags |= 0x40000000;
      g = f32(-0.02722);
      st = 1;
      sx = (w2.rand() % 0x81) + 0xc0;
      hitBurst(w2, s.flags, p, f32(0.7)); // FUN_0045ab10
    }
    if (st > 0) {
      if (st === 1) {
        vy = f32(vy + g);
        p[1] = f32(p[1] + vy);
      }
      a[0] += sx;
    }
    if (st === 1 && vy <= 0) {
      // an end (0, ±0.96, 0) of the turned bottle below y 36: it lies there, rolling to 0x4000 about x
      for (const k of [-1, 1]) {
        const r = rotateXLocal(rotateZLocal(rotateYLocal(identity(), a[1]), a[2]), a[0]);
        const e = transformPoint(r, [0, k * 0.96, 0]);
        if (e[1] + p[1] < 36) {
          st = 2;
          sx = a[0] < 0x4001 ? 0x600 : -0x600;
          p[0] = f32(p[0] + e[0]);
          p[1] = 36;
          p[2] = f32(p[2] + e[2]);
          break;
        }
      }
    } else if (st === 2 && ((sx > 0 && a[0] > 0x4000) || (sx < 0 && a[0] < 0x4000))) {
      [a[0], sx, st] = [0x4000, 0, 3];
      w2.attackers--;
    }
    s.parts = [{ model: 0x110f, m: place(p, a, 0.4) }];
    s.at = st < 2 ? [...p] : undefined;
  };
  return s;
}

/** Kind 16 (FUN_00456320 / FUN_0045b010): six floats. */
function floats(rec: SpawnRecord, w: World, pe: PeImage): Scenery {
  const s = new Scenery();
  for (let i = 0; i < 6; i++) {
    const c = new Scenery();
    const p: Vec3 = [f32(pe.i16(0x005b5a78 + i * 4) * f32(0.1)), f32(-1.9), f32(pe.i16(0x005b5a7a + i * 4) * f32(0.1))];
    const home: Vec3 = [...p];
    const a: Vec3 = [0, w.rand() & 0xffff, 0];
    let model = 0xa81, up = 2, vx = 0, vy = 0, vz = 0, sx = 0, sz = 0, ph = 0, dph = 0, amp = 0, rest = 0;
    c.life = life(w, rec.hp);
    c.target = { at: p, radius: 8 };
    c.react = (w2) => {
      if (w2.flags[0x77]) c.dead = true;
      if (c.flags & 8) {
        c.flags &= ~8;
        sx = spin(w2);
        if (up === 0) {
          w2.sound?.(0xe16a9);
          [dph, ph, amp] = [0x800, 0, 0.5];
        } else {
          w2.sound?.(0x1616a9);
          model = 0xa87;
          // FUN_0045b010: along the player's camera yaw + 0x8000 (DAT_00a149f0), 0.1 a frame
          const yaw = w2.camYaw + 0x8000;
          vx = f32(sin(yaw) * 0.1);
          vz = f32(cos(yaw) * 0.1);
          vy = f32((w2.rand() & 3) * f32(0.1) + 0.5);
        }
        sz = spin(w2);
        hitBurst(w2, c.flags, p, 1.5); // FUN_0045b010
      }
      if (model === 0xa87 && up !== 0) {
        vy = f32(vy - f32(0.05444));
        a[0] += sx;
        a[2] += sz;
        p[0] = f32(p[0] + vx);
        p[1] = f32(p[1] + vy);
        p[2] = f32(p[2] + vz);
        if (p[1] < -5) {
          [up, rest, dph, ph, amp] = [0, -5, 0x800, 0, 1.5];
          w2.sound?.(0x4616a9);
        }
      }
      if (up === 0) {
        const was = ph;
        ph = (ph + dph) & 0xffff;
        p[1] = f32(sin(was) * amp + rest);
        if (ph === 0) amp = f32(amp * f32(0.35));
        sx = sx - Math.trunc((sx + a[0]) / 0x30);
        sz = sz - Math.trunc((a[2] + sz) / 0x30);
        a[0] += Math.trunc(sx / 2);
        a[2] += Math.trunc(sz / 2);
      }
      const yrot = rotateYLocal(T(p), a[1]);
      c.parts = [{ model, m: rotateXLocal(rotateZLocal(yrot, a[2]), a[0]) }];
      if (model === 0xa87) c.parts.push({ model: 0xa86, m: rotateYLocal(T([home[0], -7.5, home[2]]), a[1]) });
      c.target!.at = [...p];
    };
    s.children.push(c);
  }
  return s;
}

/** Kind 19 (case 0x13 / FUN_0045b860): the chest and its lid. */
function chest(rec: SpawnRecord, w: World, pe: PeImage, pos: Vec3, ang: Vec3): WordProp {
  const s = new WordProp();
  s.wordFlags = kindWords(pe, 19);
  s.hp = rec.hp;
  const shake = pe.u32(0x005b7eb4);
  let st = 0, t = 0, opens = 0, ph = 0, yaw = 0, lid = 0, lidY = 0, vy = 0, frames = 0, shakeN = 0, shook = false, changes = 0;
  const a: Vec3 = [ang[0], 0, ang[2]];
  let scene = w.scene ?? 0;
  w.enemies++;
  s.react = (w2) => {
    if ((w2.scene ?? 0) !== scene) {
      scene = w2.scene ?? 0;
      if (changes === 0) {
        s.wordFlags &= ~0x200;
        s.dropWord = true;
      }
      if (++changes > 2) s.dead = true;
      st = 2;
    }
    if (frames++ === 0x14) w2.sound?.(0x2000001f);
    if (s.flags & 8 && !(s.flags & 0x40000000) && st < 2) {
      w2.route?.(1 - s.hp);
      w2.sound?.(0xf16a9);
      s.flags |= 0x40000000;
      hitBurst(w2, s.flags, s.at ?? pos, f32(0.75)); // FUN_0045b860
      w2.enemies--;
    }
    if (s.flags & 0x40000000) {
      vy = f32(vy - f32(0.02722));
      lidY = f32(lidY + vy);
    }
    if (w2.flags[0x21] === 1 && !shook) {
      [st, shook] = [3, true];
      w2.sound?.(0x2116a9);
    }
    if (st === 0) {
      if (++t === 0x1e || t === 0x46) {
        st = 1;
        if (t === 0x46) t = 0;
        w2.sound?.(0x1c16a9);
      }
    } else if (st === 1) {
      if (opens > 0 && !(s.flags & 8)) s.wordFlags |= 0x200;
      ph += ph < 0x4000 ? 0x1000 : 0x800;
      yaw = Math.trunc(sin(ph) * 1536);
      lid = Math.trunc(sin(ph - 0x2000) * -4096);
      if (ph > 0x8000) {
        [ph, yaw, st] = [0, 0, 0];
        if (++opens > 3) {
          if (w2.enemies > 0) w2.enemies--;
          st = 2;
          w2.sound?.(0x20000015);
          w2.civiliansSeen = (w2.civiliansSeen ?? 0) + 1; // FUN_0045b860: left shut, it counts as one not saved
        }
      }
    } else if (st === 3 && shakeN < 0x3c) {
      const e = shake + shakeN * 6;
      a[2] = pe.i16(e + 4) + ang[2];
      a[0] = pe.i16(e) + ang[0];
      yaw = pe.i16(e + 2);
      shakeN++;
    }
    const base = rotateXLocal(rotateYLocal(rotateZLocal(rotateYLocal(T(pos), 0xc000), a[2]), yaw), a[0]);
    const lidM = translateLocal(rotateXLocal(translateLocal(base, -9, f32(lidY + 11), 0.5), lid), 0, -2, 0);
    s.parts = [
      { model: 0x1f6, m: base },
      { model: 0x1110, m: lidM },
    ];
    const at = transformPoint(translateLocal(rotateXLocal(translateLocal(base, -9, 11, 0.5), lid), 0, -2, 0), [0, 0, 0]);
    s.at = at as Vec3;
    s.target = { at: s.at, radius: 12 };
  };
  return s;
}

/** Kind 24 (FUN_004564a0 / FUN_0045be90): a chain of 20 links. */
function chain(rec: SpawnRecord, w: World, pos: Vec3): Scenery {
  const s = new Scenery();
  const links = Array.from({ length: 20 }, (_, i) => ({ ax: 0, az: 0, vx: 0, vz: 0, yaw: (i << 14) & 0xffff }));
  s.life = life(w, rec.hp);
  const targets: Scenery[] = [];
  for (let i = 0; i < 20; i++) {
    const c = new Scenery();
    c.target = { at: [0, 0, 0], radius: 2 };
    targets.push(c);
    s.children.push(c);
  }
  s.react = (w2) => {
    if (w2.flags[0x77]) s.dead = true;
    for (let i = 0; i < 20; i++) {
      const c = targets[i]!;
      if (c.flags & 8) {
        c.flags &= ~8;
        w2.sound?.(0xf16a9);
        hitBurst(w2, c.flags, c.target!.at, f32(1.25), false); // FUN_0045be90 → FUN_00459e90
        // FUN_0045be90: kicks R = rand % 0x51 − (rand & 1) · 0x180 + 0x98, scaled 1 − 0.25·(i − k) above the link
        // hit, 1 + 0.25·d − 0.09·d² from it down
        const kick = () => {
          const b = w2.rand() & 1;
          return (w2.rand() % 0x51) - b * 0x180 + 0x98;
        };
        const r1 = kick(), r2 = kick();
        for (let k = Math.max(0, i - 2); k < 20; k++) {
          const d = k - i, f = k < i ? 1 - (i - k) * 0.25 : d * 0.25 + 1 - d * d * f32(0.09);
          links[k]!.vx = Math.trunc(r1 * f);
          links[k]!.vz = Math.trunc(r2 * f);
        }
      }
    }
    let m = T(pos);
    const parts: typeof s.parts = [];
    for (let i = 0; i < 20; i++) {
      const l = links[i]!;
      l.vx = l.vx - Math.trunc((l.ax + l.vx) / 0x30);
      l.vz = l.vz - Math.trunc((l.az + l.vz) / 0x30);
      l.ax = (((l.ax + l.vx) << 16) >> 16);
      l.az = (((l.az + l.vz) << 16) >> 16);
      const r = rotateXLocal(rotateZLocal(m, l.az), l.ax);
      parts.push({ model: 0x127d, m: rotateYLocal(r, l.yaw) });
      m = translateLocal(r, 0, -1.5, 0);
      targets[i]!.target!.at = transformPoint(m, [0, 0, 0]) as Vec3;
    }
    s.parts = parts;
  };
  return s;
}

/** Kind 25 (case 0x19 / FUN_0045c8b0): the lever. */
function lever(rec: SpawnRecord, w: World, pe: PeImage, pos: Vec3, _ang: Vec3): WordProp {
  const s = new WordProp();
  s.wordFlags = kindWords(pe, 25) | 0x200;
  s.hp = rec.hp;
  s.life = life(w, rec.hp);
  w.route?.(0);
  w.enemies++;
  let t = 0, frame = 0, held = 0, scene = w.scene ?? 0;
  s.react = (w2) => {
    if ((w2.scene ?? 0) !== scene && !(s.wordFlags & 0x400)) {
      s.wordFlags = (s.wordFlags & ~0x200) | 0x400;
      s.dropWord = true;
    }
    scene = w2.scene ?? 0;
    if (++t === 0xfe && !(s.flags & 0x40000000)) {
      w2.enemies--;
      s.flags |= 0x40000000;
      s.wordFlags = (s.wordFlags & ~0x200) | 0x400;
      s.dropWord = true;
    }
    if (s.flags & 8 && !(s.flags & 0x40000000) && w2.block === 0x17) {
      w2.route?.(1);
      w2.sound?.(0x2f16a9);
      w2.enemies--;
      s.flags |= 0x44000000;
    }
    const last = w2.motions.frames(0x1f0) - 2;
    if (s.flags & 0x4000000 && frame < last) frame++;
    else if (frame === last) held++;
    s.breakFrame = frame;
    const show = held < 0x1e ? held <= 0 || held % 2 === 0 : false;
    if (held >= 0x1e || (held > 0 && held % 2 !== 0)) s.wordFlags = (s.wordFlags & ~0x200) | 0x400;
    s.parts = show ? [{ model: 0, m: T(pos), prop: { type: 10, motion: 0x1f0 } }] : [];
    if (!(s.flags & 0x4000000)) {
      s.at = [pos[0], f32(pos[1] + 12), pos[2]];
      s.target = { at: s.at, radius: 12 };
    } else s.target = undefined;
  };
  return s;
}

/** Kind 32 (case 0x20 / FUN_0045d190): the lift and its gates. */
function lift(rec: SpawnRecord, w: World, pos: Vec3): Scenery {
  const s = new Scenery();
  s.life = life(w, rec.hp);
  const p: Vec3 = [...pos];
  let g1 = 0x4000, g2 = 0x8000, bar = 0, t = 0;
  s.react = (w2) => {
    if (w2.flags[0x37] === 1 && w2.player) p[1] = f32(w2.player[1] - 15);
    if (w2.flags[0x6b] === 1) {
      if (g1 < 0x8001) {
        if (g1 === 0x4000) w2.sound?.(0x2216a9);
        g1 += 0x200;
      }
      t++;
    }
    if (w2.flags[0x6c] === 1 && g2 < 0xc001) {
      if (g2 === 0x8000) w2.sound?.(0x2216a9);
      g2 += 0x200;
    }
    if (t > 0x27 && bar < 0x1001) {
      if (bar === 0) w2.sound?.(0x2516a9);
      bar += 0x200;
    }
    const base = T(p);
    const gate1 = rotateYLocal(translateLocal(base, f32(9.6190), f32(0.0451), f32(-8.4127)), g1);
    const gate1b = rotateYLocal(translateLocal(gate1, -6.5, 0, 0), (-0x4000 - g1) * 2);
    const gate2 = rotateYLocal(translateLocal(base, f32(-3.9880), f32(0.0451), f32(-9.6331)), g2);
    const gate2b = rotateYLocal(translateLocal(gate2, -6.5, 0, 0), g2 * -2);
    const barM = translateLocal(rotateXLocal(translateLocal(gate2b, f32(-3.2134), 13, -2), bar), 0, 1, 0);
    s.parts = [
      { model: 0x1a2e, m: base },
      { model: 0x1a2f, m: gate1 },
      { model: 0x1a2f, m: gate1b },
      { model: 0x1a2f, m: gate2 },
      { model: 0x1a2f, m: gate2b },
      { model: 0x1a35, m: barM },
    ];
  };
  return s;
}

/** Kind 37 (FUN_00456610 / FUN_0045e250): two stacked crates; the item's one has the word. */
function crates(rec: SpawnRecord, w: World, pe: PeImage, pos: Vec3, ang: Vec3): GameObject {
  const words = kindWords(pe, 37);
  const item = rec.skeleton;
  // FUN_00456610, per crate k (0, 1): its group +0x19a = the item (16: FUN_004674c0's random item, counter 1), the
  // counter DAT_00a39560[group] = 1, or rand % (angle x) + 1 for a count ≥ 2 — set again by each crate, so the second
  // one's stands; the word goes on crate k when the counter just set is k + 1. Each crate's break counts its group
  // down; the one that takes it to 0 lets the item out (FUN_00458220) at the crates' rest height.
  const groups = [0, 0];
  let which = -1;
  for (let k = 0; k < 2 && item > 0; k++) {
    groups[k] = setUpItem(w, pe, item, ang[0]);
    if (which < 0 && itemState(w).counts[groups[k]!] === k + 1) which = k;
  }
  const group = groups[0]!;
  const boxes: WordProp[] = [];
  const rest = pos[1];
  const hull = Array.from({ length: 8 }, (_, i) => [0, 2, 4].map((k) => f32(pe.i16(0x005b5ba0 + i * 6 + k) * f32(0.001))) as Vec3);
  for (let k = 0; k < 2; k++) {
    const s = new WordProp();
    if (k === which && words && item) s.wordFlags = words;
    s.hp = rec.hp;
    s.life = life(w, rec.hp);
    const p: Vec3 = [f32(pos[0] + k * f32(0.05)), f32(pos[1] + k * f32(7.197)), f32(pos[2] + k * f32(0.05))];
    const a: Vec3 = [0, ang[1], 0];
    let st = 0, vy = 0, vx = 0, vz = 0, frame = 0, settle = 0, corner = 0, pivot: Vec3 = [0, 0, 0];
    s.react = (w2) => {
      if (s.flags & 8 && st !== 3) {
        s.flags &= ~8;
        st = 3;
        w2.sound?.(0x1d16a9);
        hitBurst(w2, s.flags, p, 1.5); // FUN_0045e250
        if (k === 0 && boxes[1] && !boxes[1].dead) boxes[1].tip?.(w2);
        boxBroken(w2, pe, groups[k]!, [p[0], rest, p[2]], { hp: rec.hp, scene: w2.scene ?? 0, count: -1 }, s.flags);
      }
      if (st === 1) {
        vy = f32(vy - f32(0.02722));
        a[0] += vx;
        a[2] += vz;
        p[1] = f32(p[1] + vy);
        const r = rotateXLocal(rotateYLocal(rotateZLocal(identity(), a[2]), a[1]), a[0]);
        for (let i = 0; i < hull.length; i++) {
          const e = transformPoint(r, hull[i]!);
          if (e[1] + p[1] < rest) {
            st = 2;
            corner = i;
            pivot = [f32(e[0] + p[0]), rest, f32(e[2] + p[2])];
            settle = 0;
            break;
          }
        }
      } else if (st === 2) {
        const nx = a[0] + vx, nz = a[2] + vz;
        if ((vx > 0 && nx > 0) || (vx < 0 && nx < 0)) [vx, a[0], settle] = [0, 0, settle + 1];
        else a[0] = nx;
        if ((vz > 0 && nz > 0) || (vz < 0 && nz < 0)) [vz, a[2], settle] = [0, 0, settle + 1];
        else a[2] = nz;
        if (settle >= 2 || (vx === 0 && vz === 0)) {
          st = 0;
          p[1] = rest;
        }
      } else if (st === 3 && (frame += 2) > 0x45) s.dead = true;
      let m: Mat4;
      if (st === 2) {
        const h = hull[corner]!;
        m = translateLocal(rotateXLocal(rotateZLocal(rotateYLocal(T(pivot), a[1]), a[2]), a[0]), -h[0], -h[1], -h[2]);
        const c = transformPoint(m, [0, 0, 0]);
        [p[0], p[1], p[2]] = c;
      } else m = place(p, a);
      if (st === 3) {
        s.breakFrame = frame;
        s.parts = [{ model: 0, m: rotateYLocal(T(p), a[1]), prop: { type: 7, motion: 0x1fc } }];
        s.at = undefined;
        s.target = undefined;
      } else {
        s.parts = [{ model: 0x185d, m }];
        s.at = [p[0], f32(p[1] + 6), p[2]];
        s.target = { at: s.at, radius: 6 };
      }
    };
    s.tip = (w2) => {
      if (st !== 0) return;
      st = 1;
      vx = (1 - 2 * (w2.rand() & 1)) * ((w2.rand() % 0x81) + 0x80);
      vz = (1 - 2 * (w2.rand() & 1)) * ((w2.rand() % 0x81) + 0x80);
    };
    boxes.push(s);
  }
  // one object for the game loop; the crate with the word is the owner the box attaches to
  const owner = boxes[which] ?? boxes[0]!;
  const other = boxes.find((b) => b !== owner)!;
  owner.children.push(other);
  return owner;
}


/** Kind 48 (FUN_00456ef0 / FUN_00460390): a gas lamp that bursts. */
function gasLamp(rec: SpawnRecord, w: World, pos: Vec3, ang: Vec3): Scenery {
  const s = new Scenery();
  s.life = life(w, rec.hp);
  let burst = -1;
  const shards: { p: Vec3; a: Vec3; v: Vec3; s: Vec3 }[] = [];
  s.target = { at: [pos[0], f32(pos[1] - f32(1.2)), pos[2]], radius: 3 };
  // its light (DAT_00a10c20's slots): diffuse (20, 20, 15), attenuation (0.15, 0, k), range 1024
  const slot = takeLightSlot(w);
  let phase = 0;
  s.onRemove = () => freeLightSlot(w, slot);
  const shine = (w2: World, k: number | undefined) => {
    if (slot >= 16) return;
    (w2.pointLights ??= Array<undefined>(16).fill(undefined))[slot] =
      k === undefined ? undefined : { type: 1, pos: [...pos], dir: [0, 0, 0], diffuse: [20, 20, 15], att: [f32(0.15), 0, f32(k)], range: 1024 };
  };
  s.react = (w2) => {
    if (s.flags & 8 && burst < 0) {
      s.flags &= ~8;
      w2.sound?.(0x2b16a9);
      burst = 0;
      s.target = undefined;
      for (let k = 0, a0 = 0; a0 < 0xfff0; k++, a0 += 0x888) {
        const r1 = (w2.rand() % 0x201) + a0, h = (w2.rand() % 0x1a) * 0.01;
        const vy = (w2.rand() % 0x1f) * 0.01 + 0.2;
        const r2 = (w2.rand() % 0x201) + a0, h2 = (w2.rand() % 0x1a) * 0.01;
        shards.push({
          p: [pos[0], f32(pos[1] - 1.5), pos[2]],
          a: [w2.rand() & 0xffff, w2.rand() & 0xffff, w2.rand() & 0xffff],
          v: [f32(h * sin(r1)), f32(vy), f32(h2 * cos(r2))],
          s: [(w2.rand() % 0x401) - 0x200, (w2.rand() % 0x401) - 0x200, (w2.rand() % 0x401) - 0x200],
        });
      }
    }
    if (burst < 0) {
      shine(w2, Math.sin(((phase & 0x7fff) * 2 * Math.PI) / 65536) * 0.01 + 0.02);
      phase += 0x800;
      s.parts = [{ model: 0x1860, m: scaleLocal(rotateYLocal(T([pos[0], pos[1] + 2, pos[2]]), ang[1]), 3, 3, 3) }];
      return;
    }
    const parts: typeof s.parts = [];
    shine(w2, burst < 0x59 ? burst * 0.01 + 0.02 : undefined);
    if (++burst < 0x5a)
      shards.forEach((d, k) => {
        d.v[1] = f32(d.v[1] - f32(0.02722));
        for (let i = 0; i < 3; i++) {
          d.p[i] = f32(d.p[i]! + d.v[i]!);
          d.a[i] = (d.a[i]! + d.s[i]!) & 0xffff;
        }
        parts.push({ model: 0xcdc + k, m: place(d.p, d.a, 0.5) });
      });
    parts.push({ model: 0x1861, m: scaleLocal(rotateYLocal(T(pos), ang[1]), 2, 2, 2) });
    s.parts = parts;
  };
  return s;
}

/** Kind 49 (case 0x31 / FUN_00460c70): the pot. */
function pot(rec: SpawnRecord, w: World, pe: PeImage, pos: Vec3, ang: Vec3): Scenery {
  const s = new Scenery();
  s.life = life(w, rec.hp);
  const a: Vec3 = [ang[0], ang[1], ang[2]];
  let vx = 0, vz = 0;
  void pe;
  s.target = { at: [pos[0], pos[1] + 1, pos[2]], radius: 5 };
  s.react = (w2) => {
    if (s.flags & 8) {
      s.flags &= ~8;
      w2.sound?.(0x1516a9);
      hitBurst(w2, s.flags, pos, 1); // FUN_00460c70
      vx = (1 - 2 * (w2.rand() & 1)) * ((w2.rand() % 0x101) + 0x100);
      vz = (1 - 2 * (w2.rand() & 1)) * ((w2.rand() % 0x101) + 0x100);
    }
    vx -= (a[0] + vx) >> 5;
    vz -= (a[2] + vz) >> 5;
    a[0] += vx;
    a[2] += vz;
    const floor = w2.defaultFloor ?? pos[1];
    s.parts = [
      { model: 0x1fa, m: place(pos, a) },
      { model: 0x110d, m: scaleLocal(T([pos[0], f32(floor + f32(0.1)), pos[2]]), 10, 1, 10) },
    ];
  };
  return s;
}
