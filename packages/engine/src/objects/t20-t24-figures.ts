/**
 * Characters with no word box (re/notes/overview.md "Types 0x20 and 0x24").
 *
 * Type 0x20 (`FUN_00437cb0` → `FUN_00437de0`): background zombies (Stage 1: skeleton 7 "znsam2" — the opening street,
 * block 0 ×4, and block 1 ×1). Extra: byte +0 skeleton, +1 kind, i16 +2 / +4 the camera path / time that removes it,
 * +6 motion (0 → @004ef9cc[rand & 3]); kind 2 also a box f32 +8 x min, +0xc x max, +0x10 z min, +0x14 z max.
 * Rig: order 5, root motion on (+0x1fc | 2), counter random; radius @004e5460[skeleton] (10).
 *   Each frame: not hit → gone at the camera cue; kind 1 turns −0x40 a frame (+0x40 with hp ≠ 0); kind 2 keeps inside
 *   its box (clamped, yaw ±0x100 a frame back in); pose + draw, counter + 1, flag 8 cleared, shot registration while
 *   flag 1. Joints 4, 7, 11, 14 also draw their child node's model at the child's rest offset (the hook
 *   `FUN_004382d0`); joint 2 ×2 with the big-heads item.
 *   Hit by a shot (flag 8): part effects (gun game), flag 1 off, motion 0x415 (blend 5) →
 *   `FUN_00438130`: until the last frame, then `FUN_004381e0`: 0x78 frames sinking 0.04 a frame, gone (the blood
 *   pool `FUN_00412a70`: objects/blood-pool.ts).
 * Type 0x24 (`FUN_004782e0` → kind 0 `FUN_00478590` / `FUN_00478610`): bodies (Stage 1: blocks 1, 2, 10 —
 *   hito_marioaa, hito_gal, hito_man). Extra: +0 → model overrides (codes < 0x24: @00518068[code] = {joint,
 *   model}), byte +4 skeleton, +5 kind, i16 +6 / +8 camera path / time that removes it (with object flag 0x2000000:
 *   flag +6 instead), +0xa motion, +0xc frames before switching to motion +0xe (blend +0x10). Rig order 1, root
 *   motion on (FUN_004742a0 sets flags 3); counter = hp (−1: random). Not shot (no registration).
 *   The opening's (advevtbl / adv2evtbl) also have kinds 1, 2 and 5, and bring effects (objects/opening-effects.ts).
 */
import { BloodPool } from './blood-pool.ts';
import { transformPoint, translateLocal, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { heroSwap } from './items.ts';
import { circlingBats, figureBackdrop, figureEffectModels, figureExtras, FigureEnd, JointSpark, MeetingPictures } from './opening-effects.ts';
import { partTargets, type ShotTarget } from '../core/shot.ts';

const f32 = Math.fround;
type Vec3 = [number, number, number];

/** Type 0x20. */
export class BackgroundZombie implements GameObject {
  dead?: boolean;
  flags: number;
  readonly rig: CharacterRig;
  readonly place: Placement;
  readonly kind: number;
  /** 0 standing about, 1 falling (FUN_00438130), 2 lying (FUN_004381e0). */
  state = 0;
  private readonly cue: [number, number];
  private readonly box: [number, number, number, number];
  private readonly turn: number;
  private sink = 0;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail!;
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const skel = v.getInt8(0);
    this.kind = v.getInt8(1);
    this.cue = [v.getInt16(2, true), v.getInt16(4, true)];
    const m = v.getInt16(6, true);
    const motion = m === 0 ? w.pe!.i32(0x004ef9cc + (w.rand() & 3) * 4) : m;
    this.box = t.byteLength >= 0x18 ? [v.getFloat32(8, true), v.getFloat32(0xc, true), v.getFloat32(0x10, true), v.getFloat32(0x14, true)] : [0, 0, 0, 0];
    this.turn = rec.hp !== 0 ? 0x40 : -0x40;
    this.place = { pos: [...rec.pos!] as Vec3, angles: [...(rec.angles ?? [0, 0, 0])] as Vec3 };
    this.rig = new CharacterRig(w.skeletons[skel]!, skel, motion, w.motions, w.skins[skel]);
    this.rig.order = 5;
    this.rig.rootMotion = true;
    this.rig.counter = w.rand();
    this.flags = (rec.param | 1) >>> 0;
  }

  update(w: World) {
    const p = this.place.pos, a = this.place.angles;
    if (this.state === 0) {
      let next = 0;
      if (!(this.flags & 8)) {
        if (w.camPath === this.cue[0] && this.cue[1] <= w.camTime) {
          this.dead = true;
          this.items = [];
          return;
        }
      } else {
        // FUN_00437de0's hit: part effects are the gun game's; the rest of this frame runs as usual
        this.flags &= ~1;
        this.rig.blendTo(0x415, 0, 5);
        next = 1;
      }
      if (this.kind === 1) a[1] += this.turn;
      if (this.kind === 2) this.keepInBox();
      this.draw0(w);
      this.rig.counter++;
      this.flags &= ~8;
      this.state = next;
      return;
    }
    if (this.state === 1) {
      this.draw0(w);
      const c = this.rig.counter++;
      if (this.rig.frame === w.motions.frames(this.rig.motion)) {
        this.rig.counter = c;
        this.sink = 0x78;
        // FUN_00412a70: the green pool under it, at joint 1 (+0x100, FUN_00475420)
        const j = this.rig.joints[1]?.matrix;
        w.addObject?.(new BloodPool([j?.[12] ?? p[0], f32(p[1] + f32(0.05)), j?.[14] ?? p[2]], this.place.angles[1]));
        this.state = 2;
      }
      return;
    }
    if (this.state === 2) {
      this.draw0(w);
      p[1] = f32(p[1] - f32(0.04));
      if (--this.sink === 0) this.dead = true;
      return;
    }
  }

  /** Kind 2: back inside the box, turning ±0x100 a frame. */
  private keepInBox() {
    const p = this.place.pos, a = this.place.angles;
    const [x0, x1, z0, z1] = this.box;
    let turned = false;
    if (p[0] < x1) {
      if (p[0] <= x0) {
        p[0] = x0;
        a[1] += a[1] > 0x3fff ? 0x100 : -0x100;
        turned = true;
      }
    } else {
      p[0] = x1;
      a[1] += a[1] < 0xc000 ? -0x100 : 0x100;
      turned = true;
    }
    if (p[2] < z1) {
      if (z0 < p[2]) return;
      p[2] = z0;
      if (turned) return;
      a[1] += a[1] < 0x8000 ? 0x100 : -0x100;
    } else {
      p[2] = z1;
      if (turned) return;
      a[1] += a[1] < 0x8000 ? -0x100 : 0x100;
    }
  }

  /** FUN_00474ff0 with the node hook FUN_004382d0. */
  private draw0(w: World) {
    const joints = this.rig.pose(this.place);
    const big = w.items && w.items.flags & 2 ? { joint: 2, s: [2, 2, 2] as [number, number, number] } : undefined;
    this.items = [...this.rig.draw(big), ...this.rig.shadow(this.place.pos, this.flags)];
    for (const j of [4, 7, 11, 14]) {
      const pj = joints[j], c = pj?.node.children[0];
      if (pj && c && c.model > 0) this.items.push({ model: c.model, world: translateLocal(pj.matrix, ...c.offset) });
    }
  }

  /** FUN_0040f8c0 while flag 1: the body parts. */
  shotTargets(w: World): ShotTarget[] {
    return this.flags & 1 && this.state === 0 ? partTargets(this, w) : [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Type 0x24. */
export class LyingBody implements GameObject {
  dead?: boolean;
  private readonly body: CharacterRig;
  private readonly place: Placement;
  private readonly cue: [number, number];
  private readonly byFlag: boolean;
  private wait: number;
  private readonly next: [number, number];
  private frames = 0;
  private items: DrawItem[] = [];
  /**
   * Tail byte +5 (+0x1310): 0 lying; 1 its motion stops at a camera cue (FUN_004786d0); 2 it starts at one and stops at
   * another (FUN_00478770); 3 falling to the floor (FUN_00478850); 4 sliding (FUN_00478950); 5 falling from its motion's
   * frame 0x32 on (FUN_00478a80).
   */
  private readonly mode: number;
  private step = 0;
  private vy = 0;
  private slide = 0x27;
  /** +0x1328: the motion held (modes 3 – 5 at its last frame, 1 / 2 by the camera). */
  private held = false;
  /** Modes 1 / 2: the camera path / time that holds the motion, and (2) the one that lets it go. */
  private readonly holdAt: [number, number] = [-1, 0];
  private readonly goAt: [number, number] = [-1, 0];
  private ay = 0;
  private readonly skel: number;
  /** The rig's flag 1 off (FUN_00479080): nothing of it drawn. */
  private hidden = false;

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail!;
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const hero = heroSwap(w, v.getInt8(4)), skel = hero.skeleton; // items 14 / 15
    this.mode = v.getInt8(5);
    this.cue = [v.getInt16(6, true), v.getInt16(8, true)];
    // (+0xc … only in mode 0; in modes 1 / 2 +0xe … are camera cues)
    this.wait = this.mode === 0 ? v.getInt16(0xc, true) : 0;
    this.next = [v.getInt16(0xe, true), v.getInt16(0x10, true)];
    if (this.mode === 1 || this.mode === 2) this.holdAt = this.next;
    if (this.mode === 2) {
      this.goAt = [v.getInt16(0x12, true), v.getInt16(0x14, true)];
      this.held = true;
    }
    this.skel = skel;
    this.byFlag = (rec.param & 0x2000000) !== 0;
    this.place = { pos: [...rec.pos!] as Vec3, angles: [...(rec.angles ?? [0, 0, 0])] as Vec3 };
    this.body = new CharacterRig(w.skeletons[skel]!, skel, v.getInt16(0xa, true), w.motions, w.skins[skel]);
    this.body.order = 1;
    this.body.rootMotion = true; // FUN_004742a0: rig flags 3 (root motion on)
    this.body.counter = rec.hp === -1 ? w.rand() : rec.hp;
    // FUN_00476360: model overrides; codes ≥ 0x24 drawn at their joints (FUN_004763d0)
    if (hero.body !== undefined) this.body.modelOverride.set(1, hero.body);
    const list = rec.lists?.[0];
    if (hero.parts !== undefined && w.pe) this.body.setParts(w.pe, [w.pe.i16(hero.parts)]);
    else if (list && w.pe) {
      const lv = new DataView(list.buffer, list.byteOffset, list.byteLength);
      this.body.setParts(w.pe, Array.from({ length: list.byteLength >> 1 }, (_, k) => lv.getInt16(k * 2, true)));
    }
    const motion = this.body.motion;
    w.prefetchModels?.([...this.body.modelIds(), ...figureEffectModels(skel, motion)]);
    // the opening: part 2's carriage without its joint 2; part 1's meeting pictures and the bats
    if (w.screen === 0xa && skel === 0x44) this.body.modelOverride.set(2, 0);
    if (w.screen === 0xb && skel === 0x41 && this.body.counter === 0 && motion === 0xee) w.addObject?.(new MeetingPictures());
    if (skel === 0x53 && motion === 0xdd && w.pe) for (const b of circlingBats(w, w.pe)) w.addObject?.(b);
  }

  update(w: World) {
    const gone = this.byFlag ? w.flags[this.cue[0]] === 1 : w.camPath === this.cue[0] && this.cue[1] <= w.camTime;
    if (gone) {
      this.dead = true;
      this.items = [];
      return;
    }
    // FUN_00478610: after +0xc frames, the next motion
    if (this.wait !== 0 && this.frames++ >= this.wait) {
      this.body.blendTo(this.next[0], 0, this.next[1]);
      this.wait = 0;
    }
    const p = this.place.pos;
    if (this.mode === 3 && this.step === 0) {
      // FUN_00478850: falls (−0.0272 a frame) to the default floor
      this.vy = Math.fround(this.vy - Math.fround(0.027222222));
      p[1] = Math.fround(p[1] + this.vy);
      const floor = w.defaultFloor ?? -Infinity;
      if (p[1] <= floor) [p[1], this.step] = [floor, 1];
    } else if (this.mode === 4) {
      // FUN_00478950: slides (0.6463, 0, 0.6135) a frame for 0x27 frames, then 0x19 still
      if (this.step === 0) {
        p[0] = Math.fround(p[0] + Math.fround(0.6462512));
        p[2] = Math.fround(p[2] + Math.fround(0.6135011));
        if (this.slide-- < 1) [this.step, this.slide] = [1, 0x19];
      } else if (this.step === 1 && this.slide-- < 1) this.step = 2;
    } else if (this.mode === 5) {
      if (this.step === 0 && this.body.frame >= 0x32) [this.step, this.vy, this.ay] = [1, 0, 0];
      if (this.step === 1) {
        this.ay = Math.fround(this.ay - Math.fround(0.0034027777));
        this.vy = Math.fround(this.vy + this.ay);
        p[1] = Math.fround(p[1] + this.vy);
        const floor = w.defaultFloor ?? -Infinity;
        if (p[1] <= floor) [p[1], this.step] = [floor, 2];
      }
    } else if (this.mode === 1 || this.mode === 2) {
      const past = (c: [number, number]) => w.camPath === c[0] && c[1] <= w.camTime;
      if (this.mode === 2 && past(this.goAt)) this.held = false;
      if (past(this.holdAt)) this.held = true;
    }
    const joints = this.body.pose(this.place), frame = this.body.frame, motion = this.body.motion;
    this.items = [];
    if (!this.hidden) {
      this.items.push(...this.body.draw(), ...figureExtras(this.skel, motion, frame, w.frame, (j) => (joints[j] && this.body.model(j) > 0 ? joints[j].matrix : undefined)));
      this.items.push(...this.body.shadow(this.place.pos, 0, w));
    }
    this.effects(w, joints);
    // FUN_00478b60: modes 3 / 4 hold the motion's last frame
    if (this.mode >= 3 && this.body.frame === w.motions.frames(this.body.motion) - 1) this.held = true;
    if (!this.held) this.body.counter++;
  }

  /** FUN_00478b60's own: figure 0x55's sparks (every 8th frame) and its end; figure 0x53's backdrop. */
  private effects(w: World, joints: ReturnType<CharacterRig['pose']>) {
    const at = (j: number): Vec3 | undefined => {
      const q = joints[j] && transformPoint(joints[j].matrix, [0, 0, 0]);
      return q && [q[0], q[1], q[2]];
    };
    if (this.skel === 0x55) {
      if (this.body.motion === 0x95 && ((w.animFrame ?? w.frame) & 7) === 0 && w.camTime < 0x13b) {
        const p = at((w.rand() % 0xf) + 1);
        if (p) w.addObject?.(new JointSpark(w, p));
      }
      if (this.body.motion === 0x93 && w.camTime === 0x15d) {
        const p = at(1);
        if (p) w.addObject?.(new FigureEnd(p, () => (this.hidden = true)));
      }
    }
    if (this.skel === 0x53) this.items.push(figureBackdrop());
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
