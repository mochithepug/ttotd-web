/**
 * The second rig system (`FUN_00472910` set-up, `FUN_00473350` → `FUN_00473380` per frame), used by type 0x40's
 * creatures (skeleton 29, mol.bin). State: the rig block (obj state +0x70) and one 0x70-byte record per joint
 * (state +0xa4). See re/notes/overview.md "Type 0x40".
 *
 *   counter  rig[0] — the object adds 1 after drawing; frame rig[1] = counter % F (F = @00503510[motion])
 *   motion   rig[2]; blend length rig[3] (byte, N + 1), flags +0xd (1 = blending)
 *   step     FUN_00473470: not blending → frame = counter % F; blending and counter ≥ N + 1 → counter = frame (the
 *            blend's start frame), blend off
 *   root     FUN_00472e10: stored frame frame/2; not blending: position (odd frames halfway to the next stored
 *            frame), the stored angles; blending: position (f − saved)·counter / (N + 1) + saved, angles
 *            FUN_00473e30 from joint 0's saved angles (taken as FUN_00476550 — core/angles.ts blendAngles)
 *   object   FUN_00473080: T(pos) · rotY · rotX · rotZ (+0x68, +0x64, +0x6c) · S(+0x1350) (· S(1, (0x3d − t)/61, 1)
 *            while dying, +0x1360) · T(root) · rotZ · rotY · rotX (root angles)
 *   joints   FUN_00473610 (mode rig[8] & 3 = 3) → FUN_00472b90: T(offset) · rotZ · rotY · rotX; the angles: blending
 *            → blend(saved, frame, counter / (N + 1)); frame 0 or odd → the stored angles; else halfway from the
 *            last ones (wrapped difference / 2, truncated). Typing mode, skeleton 0x1d, object flag 0x10000000:
 *            joint 8 x = 0xffff − trunc(t·16384), joint 9 x = trunc(t·20480) − trunc(t·−16384) − 0xffff (t = +0x1348)
 *   blendTo  FUN_004736c0: counter 0, start frame, N + 1, saved angles = last (FUN_00473760), saved root = root
 *   play     FUN_004736a0: motion, counter 0, frame 0, no blend
 *   models   FUN_00472ab0: joint j's model @00504d90[j + kind·10]
 */
import { blendAngles } from './angles.ts';
import { identity, invert, mul, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type CharacterType, type CharNode, type Mat4, type PeImage } from '@ttotd/formats';
import type { DrawItem, MotionLib, VertexPatch, World } from './object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** What FUN_00473080 reads from the object. */
export interface ChainPlacement {
  pos: Vec3;
  /** +0x64 x, +0x68 y, +0x6c z. */
  angles: Vec3;
  /** +0x1350. */
  scale: number;
  /** +0x1360 set: squashed in y by (0x3d − timer) / 61 (DAT_00504dc4). */
  squash?: number;
  /** Object flags (+0x34): 0x10000000 bends the tail joints (leaping). */
  flags: number;
  /** +0x1348: the leap fraction. */
  leap: number;
}

export class ChainRig {
  counter = 0;
  frame = 0;
  motion: number;
  private blendLen = 0;
  private blending = false;
  private readonly type: CharacterType;
  private readonly skel: number;
  private readonly lib: MotionLib;
  private readonly pe: PeImage;
  private ready = false;
  private savedRoot: Vec3 = [0, 0, 0];
  private root: Vec3 = [0, 0, 0];
  /** Per joint: the last angles (+4) and the angles a blend starts from (+0x10). */
  private last: number[][];
  private saved: number[][];
  /** Per joint: its model (record +0) and matrix (+0x1c) after the last pose. */
  readonly models: number[];
  matrices: (Mat4 | undefined)[] = [];

  constructor(type: CharacterType, skel: number, motion: number, lib: MotionLib, pe: PeImage, kind: number) {
    this.type = type;
    this.skel = skel;
    this.motion = motion;
    this.lib = lib;
    this.pe = pe;
    this.last = Array.from({ length: type.joints }, () => [0, 0, 0]);
    this.saved = Array.from({ length: type.joints }, () => [0, 0, 0]);
    this.models = Array.from({ length: type.joints }, (_, j) => pe.i16(0x00504d90 + (j + kind * 10) * 2));
  }

  private data() {
    return this.lib.get(this.motion, this.type.joints);
  }

  /** Stored frame `i` (clamped to the stored range). */
  private frameAt(i: number) {
    const m = this.data();
    if (!m) return undefined;
    const k = Math.max(0, Math.min(m.stored - 1, i));
    return { pos: m.framePos(k), rot: (j: number) => [...m.frameRot(k, j)] as number[] };
  }

  /** FUN_004729a0 / FUN_00472ab0: frame 0's pose. */
  private setup(): boolean {
    if (this.ready) return true;
    const f = this.frameAt(0);
    if (!f) return false;
    this.root = [f.pos[0], f.pos[1], f.pos[2]];
    for (let j = 0; j < this.type.joints; j++) this.last[j] = f.rot(j);
    this.ready = true;
    return true;
  }

  /** FUN_004736c0: blend into `motion` at frame `start` over `n` + 1 frames. */
  blendTo(motion: number, start: number, n: number) {
    for (let j = 0; j < this.type.joints; j++) this.saved[j] = [...this.last[j]!];
    this.blending = true;
    this.savedRoot = [...this.root];
    this.frame = start;
    this.motion = motion;
    this.blendLen = n + 1;
    this.counter = 0;
  }

  /** FUN_004736a0: switch to `motion` from frame 0. */
  play(motion: number) {
    this.motion = motion;
    this.frame = 0;
    this.counter = 0;
  }

  /** FUN_00473380 without the drawing: step, root, joints. Returns the joint matrices (index = joint). */
  pose(o: ChainPlacement): (Mat4 | undefined)[] {
    if (!this.setup()) return (this.matrices = []);
    // FUN_00473470
    const F = this.lib.frames(this.motion) || 1;
    if (!this.blending) this.frame = this.counter % F;
    else if (this.blendLen <= this.counter) {
      this.counter = this.frame;
      this.blending = false;
    }
    const f = this.frameAt(this.frame >> 1);
    if (!f) return this.matrices;
    // FUN_00472e10: the root
    let pos: Vec3, ang: number[];
    if (!this.blending) {
      if (this.frame & 1) {
        const g = this.frameAt((this.frame >> 1) + 1) ?? f;
        pos = [0, 1, 2].map((k) => f32((g.pos[k]! - f.pos[k]!) * 0.5 + f.pos[k]!)) as Vec3;
      } else pos = [f.pos[0], f.pos[1], f.pos[2]];
      ang = f.rot(0);
    } else {
      const s = f32(this.counter / this.blendLen);
      pos = [0, 1, 2].map((k) => f32(((f.pos[k]! - this.savedRoot[k]!) * this.counter) / this.blendLen + this.savedRoot[k]!)) as Vec3;
      ang = blendAngles(this.saved[0]!, f.rot(0), s);
    }
    this.root = pos;
    // FUN_00473080: the object
    let m = translateLocal(identity(), ...o.pos);
    m = rotateZLocal(rotateXLocal(rotateYLocal(m, o.angles[1]), o.angles[0]), o.angles[2]);
    m = scaleLocal(m, o.scale, o.scale, o.scale);
    if (o.squash !== undefined) m = scaleLocal(m, 1, f32((0x3d - o.squash) * f32(0.016393442)), 1);
    m = translateLocal(m, ...pos);
    this.last[0] = ang;
    m = rotateXLocal(rotateYLocal(rotateZLocal(m, ang[2]!), ang[1]!), ang[0]!);
    const out: (Mat4 | undefined)[] = [m];
    // FUN_00473610 → FUN_00472b90: the joints
    const bend = this.skel === 0x1d && (o.flags & 0x10000000) !== 0; // game mode 6 (typing) always
    const walk = (n: CharNode, parent: Mat4) => {
      const j = n.joint;
      let a: number[];
      if (this.blending) a = blendAngles(this.saved[j]!, f.rot(j), f32(this.counter / this.blendLen));
      else if (this.frame === 0 || this.frame & 1) a = f.rot(j);
      else {
        const t = f.rot(j), l = this.last[j]!;
        a = [0, 1, 2].map((k) => {
          let d = (t[k]! - l[k]!) & 0xffff;
          if (d > 0x8000) d -= 0x10000;
          return Math.trunc(d / 2) + l[k]!;
        });
      }
      if (bend && j === 8) a[0] = 0xffff - Math.trunc(f32(o.leap * 16384));
      if (bend && j === 9) a[0] = Math.trunc(f32(o.leap * 20480)) - Math.trunc(f32(o.leap * -16384)) - 0xffff;
      this.last[j] = a;
      let mj = translateLocal(parent, ...n.offset);
      mj = rotateXLocal(rotateYLocal(rotateZLocal(mj, a[2]!), a[1]!), a[0]!);
      out[j] = mj;
      n.children.forEach((c) => walk(c, mj));
    };
    this.type.root.children.forEach((c) => walk(c, m));
    this.matrices = out;
    return out;
  }

  /**
   * FUN_004737c0 for joints 1–9 (joints after 7 skipped while `stopAt7`): each joint's model at its matrix; the seams
   * between segments — a joint's flagged vertices moved onto points given in a neighbour joint's space (tables
   * @00504b50 + j·0x40: +0 points (12 bytes each), +4 the neighbour joint, +6 one byte per vertex (1 = moved),
   * +0x29 the point index of each moved vertex, −1 ends; joint 7 has a second set @00504d10 / @00504d41 /
   * neighbour @00504d54). The vertex count runs over the model's own (inline) vertex records in file order.
   * `seams` false: the reflection pass (object flag 0x1000000) — the exe leaves the last seams in the model data.
   */
  draw(w: World, opts: { stopAt7?: boolean; head7?: number; seams: boolean }, cache: Map<number, VertexPatch[]>): DrawItem[] {
    const out: DrawItem[] = [];
    for (let j = 1; j < 10 && j < this.matrices.length; j++) {
      const M = this.matrices[j];
      if (!M) continue;
      const model = opts.stopAt7 && j === 7 && opts.head7 !== undefined ? opts.head7 : this.models[j]!;
      if (opts.seams && j < 8) {
        const p = this.seams(j, model, w);
        if (p) cache.set(model, p);
      }
      if (model > 0) out.push({ model, world: M, patch: cache.get(model), lightSet: 1 }); // set 1 (FUN_00429ef0 → FUN_004af880)
      if (opts.stopAt7 && j === 7) break;
    }
    return out;
  }

  private seams(j: number, model: number, w: World): VertexPatch[] | undefined {
    const pe = this.pe, M = this.matrices;
    const pm = w.polModel?.(model);
    if (!pm || !M[j]) return undefined;
    const pts = new Map<number, [number, number, number]>();
    const fill = (from: Mat4, ref: number, ptsAt: number, list: number) => {
      const R = M[ref];
      if (!R) return;
      const L = mul(R, invert(from)); // row vectors (p · M): the neighbour's space → world → this joint's space
      for (let k = 0; ; k++) {
        const i = (pe.u8(list + k) << 24) >> 24;
        if (i === -1 || k > 0x40) break;
        const p = ptsAt + i * 12;
        const v = transformPoint(L, [pe.f32(p), pe.f32(p + 4), pe.f32(p + 8)]);
        pts.set(i, [v[0], v[1], v[2]]);
      }
    };
    const base = 0x00504b50 + j * 0x40;
    fill(M[j]!, (pe.u8(base + 4) << 24) >> 24, pe.u32(base), base + 0x29);
    if (j === 7) fill(M[7]!, (pe.u8(0x00504d54) << 24) >> 24, pe.u32(0x00504d10), 0x00504d41);
    // the model's inline vertex records in file order (references point back at earlier ones)
    const patch: VertexPatch[] = [];
    let k = 0, moved = 0, maxSeen = -1;
    for (const me of pm.meshes)
      for (const pr of me.prims)
        pr.sources.forEach((src, vi) => {
          if (src <= maxSeen) return;
          maxSeen = src;
          if (pe.u8(base + 6 + k) === 1) {
            const i = (pe.u8(base + 0x29 + moved) << 24) >> 24;
            const p = pts.get(i);
            if (p) patch.push({ offsets: [src], pos: p, nrm: [pr.vertices[vi * 8 + 3]!, pr.vertices[vi * 8 + 4]!, pr.vertices[vi * 8 + 5]!] });
            moved++;
          }
          k++;
        });
    return patch;
  }
}
