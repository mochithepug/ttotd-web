/**
 * Character rig: a skeleton playing motions the way game objects do it in Tod_e.exe (the object motion
 * state at obj +0x198). See re/notes/overview.md "Object motion system".
 *
 *   setup        FUN_004742a0 / FUN_004744f0   pose = frame 0 of the start motion; size by skeleton
 *   play         FUN_00475890                  hard switch to a motion from frame 0
 *   blendTo      FUN_00475900 / FUN_00475950   switch with a blend of N frames from the current pose
 *   step         FUN_00475100                  frame = counter % (F + 1); odd frames halfway between two
 *                                              stored frames; blends run (counter − start) / (N + 1)
 *   pose         FUN_00474880 / FUN_00474bb0   root: object translate·rotate·scale, root motion (x/z of the
 *                                              root moves the object), then the root's own angles
 *                FUN_00475420 / FUN_00475660   joints: translate(rest offset), angles; blends use
 *                                              blendAngles (FUN_00476550), half frames lerpAngle
 *   skins        FUN_00475030 → FUN_0048fd70   skin pieces after the joints: each group's vertices moved
 *                / FUN_0048ff30               by joint · reference⁻¹, model drawn at the reference joint
 *   channel 1    FUN_00475ad0 / FUN_00475a80   a second motion on one joint's subtree (zombie flinches): its own
 *                / FUN_00475240               counter (+4), frame (+0xc), index (+0x1c), motion (+0x24), blend
 *                                              (+0x2c, +0x31), repeats (+0x33), flags (+0x38); +0x36 = the active
 *                                              channel (0 again cancels it); each joint's channel (+0x8e of its
 *                                              record, FUN_00476160) picks whose frame / blend it shows (the slot
 *                                              loads FUN_00475b80 only fill that channel's joints)
 * The object advances `counter` itself after posing, as each task function does (`*piVar1 += 1`).
 */
import {
  identity,
  invert,
  mul,
  rotateXLocal,
  rotateYLocal,
  rotateZLocal,
  scaleLocal,
  transformPoint,
  translateLocal,
  type CharacterType,
  type CharNode,
  type Mat4,
  type Motion,
  type SkinPiece,
  transformDir,
} from '@ttotd/formats';
import { blendAngles, lerpAngle } from './angles.ts';
import type { DrawItem, MotionLib, VertexPatch, World } from './object.ts';

const BLEND = 1;
const HALF = 0x20;

type Vec3 = [number, number, number];

const bits = new Float32Array(1), word = new Uint32Array(bits.buffer);
/** The exe ORs 1 into a float's bit pattern when it writes a skin vertex. */
function setBit0(v: number): number {
  bits[0] = v;
  word[0]! |= 1;
  return bits[0]!;
}

/** Size factor by skeleton (FUN_004742a0 → +0x116c). */
function skeletonScale(skel: number): number {
  if (skel === 0x1e) return Math.fround(0.6);
  if (skel === 0x1f) return Math.fround(0.7);
  if (skel >= 0x20 && skel <= 0x38) return Math.fround(0.9);
  return 1;
}

export interface Placement {
  /** Object position (obj +0x40); root motion moves it. */
  pos: Vec3;
  /** Object Sega angles x, y, z (obj +0x64, +0x68, +0x6c). */
  angles: Vec3;
  /** A whole placement matrix in place of T(pos) · the angles (the tutorial's instructor on the menu, FUN_0049c0c0). */
  matrix?: Mat4;
}

export interface PosedJoint {
  node: CharNode;
  matrix: Mat4;
}

export class CharacterRig {
  readonly type: CharacterType;
  readonly skel: number;
  readonly lib: MotionLib;
  /** Motion state (obj +0x198 …). */
  counter = 0; // [0]
  frame = 0; // [2]
  prevIndex = 0; // [4]
  index = 0; // [6]
  motion: number; // [8]
  blendStart = 0; // [10]
  blendLen = 0; // byte +0x30 (blend + 1)
  flags = 0; // byte +0x37
  /** Frame ≥ F (+0x5d) / ≥ F − 1 (+0x5e) after the last step. */
  ended = false;
  nearEnd = false;
  /** Root motion on (+0x64 & 2): the root's x/z movement moves the object. */
  rootMotion = true;
  /** Order of the object rotation (+0x68, FUN_00474bb0): 5 = rotZ, rotY, rotX; 1 = rotX, rotZ, rotY; 2 = rotY, rotX, rotZ. */
  order = 5;
  scale: number;
  private rootCur: Vec3 = [0, 0, 0];
  /** The motion's root offset y this frame (rig +0x70: the object's +0x208). */
  get rootY(): number {
    return this.rootCur[1];
  }
  private rootA: Vec3 = [0, 0, 0];
  private rootB: Vec3 = [0, 0, 0];
  private lastRoot: Vec3 = [0, 0, 0];
  readonly cur: Int32Array;
  private readonly A: Int32Array;
  private readonly B: Int32Array;
  private ready = false;
  /**
   * An object's own joint angles (the Stage 3 boss's FUN_004058c0): `pre` turns first (rotZ, rotY, rotX), then `ang`
   * (default the motion's) in the usual order — or rotX, rotY, rotZ with `xyz`.
   */
  jointHook?: (joint: number, ang: readonly number[]) => { pre?: readonly number[]; ang?: readonly number[]; xyz?: boolean } | undefined;
  /** The root at its node's offset, not the motion's root position (the Stage 3 boss's last form, FUN_004058c0). */
  rootAtOffset = false;
  /** Last pose, by joint. */
  joints: PosedJoint[] = [];
  /** Per-joint model override (node block +0, e.g. the daemon's mouth). */
  readonly modelOverride = new Map<number, number>();
  /** Extra models drawn at a joint after the rig (the parts list's codes ≥ 0x24: hair, hats — FUN_004763d0). */
  readonly attached: { joint: number; model: number }[] = [];

  /**
   * The parts list (rig +0x1170, i16 codes until a negative one) into the {joint, model} pairs @00518068[code]:
   * `FUN_00476360` at the set-up puts codes < 0x24 in place of the joint's model (faces); the draw hook (rig
   * +0x1174 = `FUN_004763d0`) draws codes ≥ 0x24 at their joint's matrix — ×(1.5, 1, 1.5) on joint 2 with the
   * big-heads item.
   */
  setParts(pe: { u32(a: number): number; i32(a: number): number }, codes: Iterable<number>) {
    for (const code of codes) {
      if (code < 0) break;
      const e = pe.u32(0x00518068 + code * 4);
      const joint = pe.i32(e), model = pe.i32(e + 4);
      if (code < 0x24) this.modelOverride.set(joint, model);
      else this.attached.push({ joint, model });
    }
  }

  /** FUN_004763d0: the attached models at their joints (`big`: the big-heads item). */
  attachedItems(big = false): DrawItem[] {
    const out: DrawItem[] = [];
    for (const a of this.attached) {
      const p = this.joints[a.joint];
      if (!p || a.model <= 0) continue;
      out.push({ model: a.model, world: big && a.joint === 2 ? scaleLocal(p.matrix, 1.5, 1, 1.5) : p.matrix });
    }
    return out;
  }

  /** Skin pieces of this skeleton (@0055ac90). */
  readonly skins: SkinPiece[];
  /** Each joint's channel (+0x8e of its record; FUN_00476160). */
  readonly jointCh: Int8Array;
  /** Channel 1 (rig +4 …): counter, frame, index, motion, blend start / length, repeats, flags. */
  counter1 = 0;
  frame1 = 0;
  index1 = 0;
  motion1 = 0;
  blendStart1 = 0;
  blendLen1 = 0;
  repeats1 = 0;
  flags1 = 0;
  /** +0x36: the active channel (1 while channel 1 runs). */
  active = 0;

  constructor(type: CharacterType, skel: number, motion: number, lib: MotionLib, skins: SkinPiece[] = []) {
    this.skins = skins;
    this.type = type;
    this.skel = skel;
    this.motion = motion;
    this.lib = lib;
    this.scale = skeletonScale(skel);
    this.cur = new Int32Array(type.joints * 3);
    this.A = new Int32Array(type.joints * 3);
    this.B = new Int32Array(type.joints * 3);
    this.jointCh = new Int8Array(type.joints);
  }

  /** FUN_00476160: joint `root`'s subtree (0: every joint) shows channel `ch`. */
  assign(root: number, ch: number) {
    if (root === 0) {
      this.jointCh.fill(ch);
      return;
    }
    const find = (n: CharNode): CharNode | undefined => (n.joint === root ? n : n.children.map(find).find(Boolean));
    const node = this.type.root.children.map(find).find(Boolean);
    const mark = (n: CharNode) => {
      if (n.joint < this.jointCh.length) this.jointCh[n.joint] = ch;
      n.children.forEach(mark);
    };
    if (node) mark(node);
    if (root < this.jointCh.length) this.jointCh[root] = ch;
  }

  private data(id = this.motion): Motion | undefined {
    return this.lib.get(id, this.type.joints);
  }
  private F(id = this.motion) {
    return this.lib.frames(id);
  }

  /** FUN_00475b80: copy stored frame i of motion `id` into the slots of channel `ch`'s joints (and the root, channel 0). */
  private load(id: number, i: number, root: Vec3 | undefined, ang: Int32Array, ch = 0): boolean {
    const m = this.data(id);
    if (!m) return false;
    if (root && ch === 0) {
      const p = m.framePos(i);
      root[0] = p[0]; root[1] = p[1]; root[2] = p[2];
    }
    for (let j = 0; j < this.type.joints; j++) if (this.jointCh[j] === ch) ang.set(m.frameRot(i, j), j * 3);
    return true;
  }

  /** FUN_00475b80(0xc): A = cur for channel `ch`'s joints (and the root, channel 0). */
  private curToA(ch: number) {
    if (ch === 0) this.rootA = [...this.rootCur];
    for (let j = 0; j < this.type.joints; j++) if (this.jointCh[j] === ch) for (let k = 0; k < 3; k++) this.A[j * 3 + k] = this.cur[j * 3 + k]!;
  }

  /** FUN_004744f0: the pose of frame 0 of the start motion. Retried until the motion is loaded. */
  private setup(): boolean {
    if (this.ready) return true;
    if (!this.load(this.motion, 0, this.rootCur, this.cur)) return false;
    this.lastRoot = [...this.rootCur];
    this.ready = true;
    return true;
  }

  /** FUN_00475890: switch to `id` from frame 0, no blend (channel 1 ends). */
  play(id: number) {
    this.motion = id;
    this.counter = this.prevIndex = this.index = this.frame = 0;
    this.flags = 0;
    this.active = 0;
    this.assign(0, 0);
    if (this.rootMotion) {
      const m = this.data(id);
      if (m) this.lastRoot = [...m.framePos(0)];
    }
  }

  /** FUN_00475900: switch to `id` at `start`, blending from the current pose over `blend` (+1) frames (channel 1 ends). */
  blendTo(id: number, start: number, blend: number) {
    this.frame = start;
    this.index = Math.trunc(start / 2);
    this.blendStart = this.counter - 1;
    this.motion = id;
    this.blendLen = blend + 1;
    this.flags = (this.flags & ~HALF) | BLEND;
    this.start(0, id, 0);
  }

  /** FUN_00475a20: as blendTo, but only joint 9's subtree (and the root) — a running channel 1 keeps the rest. */
  blendLower(id: number, start: number, blend: number) {
    const was = this.active;
    this.frame = start;
    this.index = Math.trunc(start / 2);
    this.blendStart = this.counter - 1;
    this.motion = id;
    this.blendLen = blend + 1;
    this.flags = (this.flags & ~HALF) | BLEND;
    this.start(9, id, 0);
    if (was === 1) this.active = 1;
  }

  /** FUN_00475ad0: channel 1 plays `id` on joint `root`'s subtree from `start`, blend `blend`, then `repeats` + 1 frames back. */
  overlay(root: number, id: number, start: number, blend: number, repeats: number) {
    this.frame1 = start;
    this.index1 = Math.trunc(start / 2);
    this.blendStart1 = this.counter1 - 1;
    this.blendLen1 = blend + 1;
    this.repeats1 = repeats + 1;
    this.motion1 = id;
    this.flags1 = (this.flags1 & 0xc7) | BLEND;
    this.start(root, id, 1);
  }

  /** FUN_00475a80: channel 1 plays `id` and holds it (flag 8: no end). */
  overlayHold(root: number, id: number, start: number, blend: number) {
    this.frame1 = start;
    this.index1 = Math.trunc(start / 2);
    this.blendStart1 = this.counter1 - 1;
    this.blendLen1 = blend + 1;
    this.motion1 = id;
    this.flags1 = (this.flags1 & ~HALF) | 9;
    this.start(root, id, 1);
  }

  /**
   * FUN_00475950: channel `ch` takes joint `root`'s subtree and becomes the active channel; A = the current pose of its
   * joints, B = motion `id`'s frame at its index (odd frames: halfway to the next, FUN_00475e80).
   */
  private start(root: number, id: number, ch: number) {
    this.active = ch;
    this.assign(root, ch);
    const frame = ch === 0 ? this.frame : this.frame1;
    const motion = ch === 0 ? this.motion : this.motion1;
    if (frame & 1 && frame === this.F(motion)) {
      if (ch === 0) this.index++;
      else this.index1++;
    }
    const index = ch === 0 ? this.index : this.index1;
    this.curToA(ch);
    if (!(frame & 1) || frame === this.F(motion)) {
      this.load(id, index, this.rootB, this.B, ch);
    } else {
      const r1: Vec3 = [0, 0, 0], a1 = new Int32Array(this.cur.length);
      if (this.load(id, index, this.rootB, this.B, ch) && this.load(id, index + 1, r1, a1, ch)) {
        if (ch === 0) for (let k = 0; k < 3; k++) this.rootB[k] = Math.fround((r1[k]! - this.rootB[k]!) * 0.5 + this.rootB[k]!);
        for (let j = 0; j < this.type.joints; j++) if (this.jointCh[j] === ch) for (let k = j * 3; k < j * 3 + 3; k++) this.B[k] = lerpAngle(this.B[k]!, a1[k]!, 0.5);
      }
    }
  }

  /** Channel 1 ends: every joint back on channel 0. */
  private stop1() {
    this.active = 0;
    this.assign(0, 0);
  }

  /** FUN_00475240: channel 1's frame. */
  private step1() {
    if (this.active !== 1) return;
    if (!(this.flags1 & 0x10)) {
      if (this.flags1 & BLEND) {
        const d = this.counter1 - this.blendStart1, L = this.blendLen1 + 1;
        if (L < d || d < 0) {
          this.flags1 &= ~BLEND;
          this.stop1();
        } else if (d === L) {
          this.counter1 = this.frame1 + 1;
          this.flags1 &= ~BLEND;
        }
      }
    } else {
      if (this.blendLen1 + 1 <= this.counter1 - this.blendStart1) this.flags1 &= ~BLEND;
      if (!(this.flags1 & BLEND) && this.frame === this.frame1) {
        this.flags1 &= ~0x10;
        this.stop1();
      }
    }
    if (this.active !== 1) return;
    const F = this.F(this.motion1);
    if (!(this.flags1 & BLEND)) {
      if (!(this.flags1 & 0x10)) {
        this.frame1 = this.counter1 % (F + 1);
        this.index1 = Math.trunc(this.frame1 / 2);
      }
      if (this.frame1 & 1 && this.frame1 !== F) {
        let i0 = this.index1, i1 = this.index1 + 1;
        if (i0 < 0) i0 = Math.trunc(F / 2);
        if (Math.trunc(F / 2) < i1) i1 = 0;
        this.load(this.motion1, i0, undefined, this.A, 1);
        this.load(this.motion1, i1, undefined, this.B, 1);
        this.blendLen1 = 2;
        this.flags1 |= HALF;
        this.blendStart1 = this.counter1 - 1;
      } else {
        if (this.frame1 & 1) this.index1++;
        this.flags1 &= ~HALF;
        this.load(this.motion1, this.index1, undefined, this.cur, 1);
      }
    }
    if (F <= this.frame1 && !(this.flags1 & 8)) {
      if (this.repeats1 > 0) {
        // FUN_00475b30: blend back to the main motion over `repeats` frames
        const n = this.repeats1;
        this.frame1 = this.index1 = this.repeats1 = 0;
        this.motion1 = this.motion;
        this.blendStart1 = this.counter1 - 1;
        this.blendLen1 = n + 1;
        this.flags1 = (this.flags1 & 0xd7) | 0x11;
        this.start(1, this.motion, 1);
        return;
      }
      if (!(this.flags1 & 0x10)) this.stop1();
    }
  }

  /** FUN_00475100: work out what this frame shows. */
  private step() {
    this.ended = this.nearEnd = false;
    if (this.flags & BLEND) {
      const d = this.counter - this.blendStart, L = this.blendLen + 1;
      if (d <= L && d >= 0) {
        if (d === L) {
          this.counter = this.frame + 1;
          this.flags &= ~BLEND;
        }
      } else this.flags &= ~BLEND;
    }
    const F = this.F();
    if (!(this.flags & BLEND)) {
      const f = this.counter % (F + 1);
      this.frame = f;
      this.index = Math.trunc(f / 2);
      let half = false;
      if (f & 1) {
        if (f !== F) {
          let i0 = this.index, i1 = this.index + 1;
          if (i0 < 0) i0 = Math.trunc(F / 2);
          if (Math.trunc(F / 2) < i1) i1 = 0;
          this.load(this.motion, i0, this.rootA, this.A);
          this.load(this.motion, i1, this.rootB, this.B);
          this.flags |= HALF;
          this.blendStart = this.counter - 1;
          this.blendLen = 2;
          half = true;
        } else this.index++;
      }
      if (!half) {
        this.flags &= ~HALF;
        this.load(this.motion, this.index, this.rootCur, this.cur);
      }
    }
    if (F <= this.frame) this.ended = true;
    if (F - 1 <= this.frame) this.nearEnd = true;
  }

  /** Blend fraction (FUN_00474b30), channel 0. */
  private t() {
    return Math.fround((this.counter - this.blendStart) / this.blendLen);
  }
  /** Channel 1's blend fraction. */
  private t1() {
    return Math.fround((this.counter1 - this.blendStart1) / this.blendLen1);
  }

  /** FUN_00475660's angles of joint j: by its channel's flags and blend fraction. */
  private jointAngles(j: number, t: number): [number, number, number] {
    const k = j * 3;
    const ch1 = this.jointCh[j] === 1 && this.active === 1;
    const flags = ch1 ? this.flags1 : this.flags;
    if (ch1) t = this.t1();
    if (!(flags & (BLEND | HALF))) return [this.cur[k]!, this.cur[k + 1]!, this.cur[k + 2]!];
    const a = [this.A[k]!, this.A[k + 1]!, this.A[k + 2]!], b = [this.B[k]!, this.B[k + 1]!, this.B[k + 2]!];
    if (!(flags & BLEND)) return [lerpAngle(a[0]!, b[0]!, t), lerpAngle(a[1]!, b[1]!, t), lerpAngle(a[2]!, b[2]!, t)];
    return blendAngles(a, b, t);
  }

  /** The root joint's world position after `pose` (the hips). */
  rootPosition(): [number, number, number] {
    const m = this.joints[0]?.matrix;
    if (!m) return [0, 0, 0];
    const p = transformPoint(m, [0, 0, 0]);
    return [p[0], p[1], p[2]];
  }

  /** Stored frame `frame` (60 Hz) of motion `id`: root position and the angles of joint `j`; undefined if not loaded. */
  frameData(id: number, frame: number, j: number): { pos: Vec3; rot: [number, number, number] } | undefined {
    const m = this.data(id);
    if (!m) return undefined;
    const i = Math.trunc(frame / 2);
    const p = m.framePos(i), r = m.frameRot(i, j);
    return { pos: [p[0], p[1], p[2]], rot: [r[0]!, r[1]!, r[2]!] };
  }

  /**
   * FUN_0044c630: before the switch to motion `id`, move the object so that joint 1 stays where it is now in `id`'s
   * frame 0, and take that frame's root (the blend then turns the joints only).
   */
  keepPlace(obj: Placement, id: number) {
    const now = this.joints[1]?.matrix, f = this.frameData(id, 0, 0);
    if (!now || !f) return;
    const [ax, ay, az] = obj.angles, off = (this.type.root.children[0] ?? this.type.root).offset;
    let m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...obj.pos), ax), az), ay);
    m = translateLocal(m, f.pos[0], f.pos[1], f.pos[2]);
    m = translateLocal(rotateXLocal(rotateYLocal(rotateZLocal(m, f.rot[2]), f.rot[1]), f.rot[0]), off[0], off[1], off[2]);
    for (let k = 0; k < 3; k++) obj.pos[k] = Math.fround(now[12 + k]! - m[12 + k]! + obj.pos[k]!);
    this.setRoot(f.pos[0], f.pos[2], f.pos[1]);
  }

  /**
   * The current root (+0x6c..+0x74 — what a blend starts from; the root-motion reference is +0x1160): set x / z (and
   * y when given). FUN_00481970 sets it to the new motion's frame so the blend does not slide the root across.
   */
  setRoot(x: number, z: number, y?: number) {
    this.rootCur[0] = x;
    this.rootCur[2] = z;
    if (y !== undefined) this.rootCur[1] = y;
  }

  /** One frame: step the motion, apply root motion to `obj`, pose every joint. Call before `counter++`. */
  pose(obj: Placement): PosedJoint[] {
    if (!this.setup()) return this.joints;
    this.step();
    this.step1();
    const t = this.t();
    // FUN_00474880: root position and angles
    let root: Vec3;
    if (!(this.flags & (BLEND | HALF))) {
      root = [...this.rootCur];
    } else {
      root = [0, 1, 2].map((k) => Math.fround((this.rootB[k]! - this.rootA[k]!) * t + this.rootA[k]!)) as Vec3;
    }
    const rootAng = this.jointAngles(0, t);
    this.rootCur = root;
    this.cur.set(rootAng, 0);
    // FUN_00474bb0: root motion (the root's x/z travel moves the object)
    const F = this.F();
    if (Math.trunc(F / 4) < Math.abs(this.prevIndex - this.index)) {
      for (let k = 0; k < 3; k++) this.lastRoot[k] = Math.fround((root[k]! - this.lastRoot[k]!) / F + root[k]!);
    }
    if (this.flags & BLEND && !(this.flags & HALF)) this.lastRoot = [...root];
    const objRot = (m: Mat4) => {
      const [ax, ay, az] = obj.angles;
      if (this.order === 1) return rotateYLocal(rotateZLocal(rotateXLocal(m, ax), az), ay);
      if (this.order === 2) return rotateZLocal(rotateXLocal(rotateYLocal(m, ay), ax), az);
      return rotateXLocal(rotateYLocal(rotateZLocal(m, az), ay), ax);
    };
    if (this.rootMotion) {
      let m = translateLocal(identity(), ...obj.pos);
      m = scaleLocal(objRot(m), this.scale, this.scale, this.scale);
      const p = transformPoint(m, [root[0] - this.lastRoot[0], root[1] - this.lastRoot[1], root[2] - this.lastRoot[2]]);
      obj.pos[0] = p[0];
      obj.pos[2] = p[2];
      this.lastRoot = [...root];
    }
    this.prevIndex = this.index;
    let base = obj.matrix ?? translateLocal(identity(), ...obj.pos);
    base = scaleLocal(obj.matrix ? base : objRot(base), this.scale, this.scale, this.scale);
    if (this.rootAtOffset) base = translateLocal(base, ...this.type.root.offset);
    else base = this.rootMotion ? translateLocal(base, 0, root[1], 0) : translateLocal(base, ...root);
    const turn = (m: Mat4, j: number, ang: readonly number[]) => {
      const h = this.jointHook?.(j, ang);
      if (h?.pre) m = rotateXLocal(rotateYLocal(rotateZLocal(m, h.pre[2]!), h.pre[1]!), h.pre[0]!);
      const a = h?.ang ?? ang;
      return h?.xyz ? rotateZLocal(rotateYLocal(rotateXLocal(m, a[0]!), a[1]!), a[2]!) : rotateXLocal(rotateYLocal(rotateZLocal(m, a[2]!), a[1]!), a[0]!);
    };
    const rootM = turn(base, 0, rootAng);
    // FUN_00475420 / FUN_00475660: the joints
    const out: PosedJoint[] = [{ node: this.type.root, matrix: rootM }];
    const walk = (n: CharNode, parent: Mat4) => {
      const ang = this.jointAngles(n.joint, t);
      this.cur.set(ang, n.joint * 3);
      const m = turn(translateLocal(parent, n.offset[0], n.offset[1], n.offset[2]), n.joint, ang);
      out[n.joint] = { node: n, matrix: m };
      n.children.forEach((c) => walk(c, m));
    };
    this.type.root.children.forEach((c) => walk(c, rootM));
    this.joints = out;
    return out;
  }

  /** Nodes in joint order (root, then depth first — as `pose` lists them), for use before the first pose. */
  private nodeOrder?: CharNode[];

  /** Model of a joint's node, with any override (also before the first pose). */
  /** Every model this rig can draw (joint defaults + skins): prefetched when it appears so no part pops in a frame late. */
  modelIds(): number[] {
    const ids = new Set<number>();
    const walk = (n: CharNode) => {
      if (n.model > 0) ids.add(n.model);
      n.children.forEach(walk);
    };
    walk(this.type.root);
    for (const sk of this.skins) if (sk.model > 0) ids.add(sk.model);
    return [...ids];
  }

  model(j: number): number {
    const o = this.modelOverride.get(j);
    if (o !== undefined) return o;
    if (this.joints[j]) return this.joints[j]!.node.model;
    if (!this.nodeOrder) {
      const out: CharNode[] = [this.type.root];
      const walk = (n: CharNode) => {
        out.push(n);
        n.children.forEach(walk);
      };
      this.type.root.children.forEach(walk);
      this.nodeOrder = out;
    }
    return this.nodeOrder[j]?.model ?? 0;
  }

  /** Default per-node draw (FUN_00474fb0): each non-root node's model at its matrix, then the skins. */
  /** `scale`: one joint's own model drawn scaled in its frame (the big-heads item: node 2 ×2, FUN_00442bc0). */
  draw(scale?: { joint: number; s: [number, number, number] }): DrawItem[] {
    const out: DrawItem[] = [];
    for (let j = 1; j < this.joints.length; j++) {
      const p = this.joints[j];
      const model = this.model(j);
      if (!p || model <= 0) continue;
      out.push({ model, world: scale && j === scale.joint ? scaleLocal(p.matrix, ...scale.s) : p.matrix });
    }
    out.push(...this.skinItems(), ...this.attachedItems(scale !== undefined));
    // FUN_004af880 … FUN_004af8d0 around FUN_00474ff0: the whole rig is lit by light set 1 (the shadow is not)
    for (const d of out) d.lightSet = 1;
    return out;
  }

  /**
   * FUN_00474ff0 → FUN_00437950 / FUN_004379e0: the round shadow drawn after the character — model 0x110d at the
   * object's position (+0x40..+0x48) with y + 0.1, scaled (11, 1, 10); skeletons 0x44 / 0x47 (50, 1, 30). None with
   * object flag 0x80000 or while not drawn (+0x1fc & 1; every rig starts with 3, FUN_004742a0). With +0x1fc & 4 (`w`
   * given: zombies, agile zombies, the frog, type 0x2d) it lies on the floor below y + 3 (FUN_00437100) instead.
   */
  shadow(pos: readonly number[], flags = 0, w?: World): DrawItem[] {
    if (flags & 0x80000) return [];
    const [sx, sz] = this.skel === 0x44 || this.skel === 0x47 ? [50, 30] : [11, 10];
    const floor = w?.floorAt?.(pos[0]!, Math.fround(pos[1]! + 3), pos[2]!);
    const y = floor !== undefined && Number.isFinite(floor) ? floor : pos[1]!;
    return [{ model: 0x110d, world: scaleLocal(translateLocal(identity(), pos[0]!, Math.fround(y + Math.fround(0.1)), pos[2]!), sx, 1, sz), group: 0xd }];
  }

  /** Skin pieces drawn after the joints (see skinItems). */
  skinItems(): DrawItem[] {
    return skinItems(this.skins, (j) => this.joints[j]?.matrix);
  }
}

/**
 * Skin pieces (FUN_0048fd70 then FUN_0048ff30): for each applied group, L = joint · reference⁻¹; each slot
 * bound to an entry gets position·L and normal·L (x / normal z with bit 0 set, as the exe writes them);
 * the model is drawn at the reference joint.
 */
export function skinItems(skins: SkinPiece[], joint: (j: number) => Mat4 | undefined): DrawItem[] {
  const out: DrawItem[] = [];
  for (const piece of skins) {
    const ref = joint(piece.joints[4]);
    if (!ref) continue;
    const inv = invert(ref);
    const patch: VertexPatch[] = [];
    for (const g of piece.apply) {
      const group = piece.groups[g], J = joint(piece.joints[g]!);
      if (!group || !J) continue;
      const L = mul(J, inv);
      group.slotEntry.forEach((e, i) => {
        if (e < 0) return;
        const at = e * 6, v = group.entries;
        const pos = transformPoint(L, [v[at]!, v[at + 1]!, v[at + 2]!]);
        const nrm = transformDir(L, [v[at + 3]!, v[at + 4]!, v[at + 5]!]);
        pos[0] = setBit0(pos[0]);
        nrm[2] = setBit0(nrm[2]);
        patch.push({ offsets: piece.slots[i] ?? [], pos, nrm });
      });
    }
    out.push({ model: piece.model, world: ref, patch });
  }
  return out;
}
