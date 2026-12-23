/**
 * The rug the creatures of Stage 2's block 0x19 crawl under (`FUN_0042cad0` → `FUN_0042cb70`): model 0x110c, its
 * vertices (table @004df218: each one's records in the model, and the triangles) rising over the first three of the pack.
 */
import { identity, translateLocal, type PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, VertexPatch, World } from '../core/object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const K = 9.587379924285257e-5; // @004dd510

/** A mesh table (FUN_00490710): each vertex's records in the model (byte offsets), each triangle's vertices. */
export interface MeshTable {
  vertices: number[][];
  triangles: [number, number, number][];
  /** Each vertex's triangles. */
  around: number[][];
}

export function readMeshTable(pe: PeImage, a: number): MeshTable {
  const triAt = a + pe.i32(a + 4), triBytes = pe.i32(a + 8), vertAt = a + pe.i32(a + 0xc), vertBytes = pe.i32(a + 0x10);
  const lists = pe.i16(a + 0x14), copies = pe.i16(a + 0x16), stride = lists * 2 + copies * 4;
  // (a triangle names a vertex by its place in the vertex list)
  const triangles = Array.from({ length: Math.floor(triBytes / 0x14) }, (_, i) => [0xc, 0xe, 0x10].map((o) => pe.i16(triAt + i * 0x14 + o)) as [number, number, number]);
  const vertices: number[][] = [], around: number[][] = [];
  for (let i = 0; i < Math.floor(vertBytes / stride); i++) {
    const at = vertAt + i * stride, tris: number[] = [], recs: number[] = [];
    for (let k = 0; k < lists && pe.i16(at + k * 2) !== -1; k++) tris.push(pe.i16(at + k * 2));
    for (let k = 0; k < copies && pe.i32(at + lists * 2 + k * 4) !== -1; k++) recs.push(pe.i32(at + lists * 2 + k * 4));
    around.push(tris);
    vertices.push(recs);
  }
  return { vertices, triangles, around };
}

/** The moving mesh of a DrawItem: the swimmers under it, and what its vertices came to (kept between frames). */
export interface Ripple {
  mesh: MeshTable;
  /** Relative to the mesh: x, z, and how much of the height is left (a dying one's sinks over its 60 frames). */
  swimmers: { x: number; z: number; k: number }[];
  /** Whether it moves this frame (else it stays as it was). */
  on: boolean;
  frame: number;
  done?: { frame: number; patch: VertexPatch[] };
}

const unit = (v: Vec3): Vec3 => {
  const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
  return [f32(v[0] / l), f32(v[1] / l), f32(v[2] / l)];
};

/** FUN_0042cb70's heights, then FUN_0042ce40 / FUN_0042cf40's normals; `rest`: a record's position in the model. */
export function ripplePatch(r: Ripple, rest: (offset: number) => Vec3 | undefined): VertexPatch[] {
  if (r.done && (!r.on || r.done.frame === r.frame)) return r.done.patch;
  if (!r.on) return [];
  const old = r.done?.patch;
  const pos = r.mesh.vertices.map((recs, i): Vec3 => {
    const p = old?.[i]?.pos ?? rest(recs[0] ?? -1) ?? [0, 0, 0];
    let y = p[1];
    for (const s of r.swimmers) {
      const dx = p[0] - s.x, dz = p[2] - s.z, d = Math.sqrt(dx * dx + dz * dz);
      if (d >= 5) {
        y = 0;
        continue;
      }
      // (two more cases, x below −540 of the mesh or above 11.5, cannot happen in this block)
      const h = Math.max(0, Math.sin(Math.trunc((5 - d) * f32(3276.8)) * K) * 1.2);
      y = f32(f32(Math.min(1, (5 - Math.abs(dz)) * f32(0.2)) * h) * s.k);
      break;
    }
    return [p[0], y, p[2]];
  });
  const faces = r.mesh.triangles.map(([a, b, c]): Vec3 => {
    const A = pos[a], B = pos[b], C = pos[c];
    if (!A || !B || !C) return [0, 0, 0];
    const u = [A[0] - B[0], A[1] - B[1], A[2] - B[2]] as Vec3, v = [B[0] - C[0], B[1] - C[1], B[2] - C[2]] as Vec3;
    return unit([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
  });
  const patch = pos.map((p, i): VertexPatch => {
    const n: Vec3 = [0, 0, 0];
    for (const t of r.mesh.around[i]!) for (let k = 0; k < 3; k++) n[k]! += faces[t]?.[k] ?? 0;
    return { offsets: r.mesh.vertices[i]!, pos: p, nrm: unit([n[0] * 4, n[1], n[2] * 4]) };
  });
  r.done = { frame: r.frame, patch };
  return patch;
}

/** What the rug needs of a creature. */
interface Swimmer {
  readonly pos: readonly number[];
  flags: number;
  state: number;
  /** +0x1334: the frames since it died (state 6). */
  readonly deadFrames: number;
}

export class EelRug implements GameObject {
  dead?: boolean;
  private scene: number;
  private changes = 0;
  private readonly at: Vec3;
  private readonly ripple: Ripple;
  private readonly members: () => readonly (Swimmer | undefined)[];

  constructor(w: World, at: readonly number[], members: () => readonly (Swimmer | undefined)[]) {
    this.at = [at[0]!, f32(at[1]! + 0.5), at[2]!];
    this.members = members;
    this.scene = w.scene ?? 0;
    this.ripple = { mesh: readMeshTable(w.pe!, 0x004df218), swimmers: [], on: false, frame: 0 };
    w.prefetchModels?.([0x110c]);
  }

  update(w: World) {
    // gone at the fourth change of script, still from the second
    if ((w.scene ?? 0) !== this.scene) {
      this.scene = w.scene ?? 0;
      if (++this.changes > 3) this.dead = true;
    }
    const r = this.ripple, t = w.camTime;
    r.frame = w.frame;
    r.on = this.changes < 2 && w.camPath !== 0x57 && !(w.camPath === 0x50 && t >= 0x10c && t <= 0x168);
    // the first three that have not leapt yet (flag 0x8000000)
    r.swimmers = [];
    for (const e of this.members().slice(0, 3))
      if (e && !(e.flags & 0x8000000)) r.swimmers.push({ x: f32(e.pos[0]! - this.at[0]), z: f32(e.pos[2]! - this.at[2]), k: e.state === 6 ? f32((60 - e.deadFrames) * f32(1 / 60)) : 1 });
  }

  draw(): DrawItem[] {
    return this.dead ? [] : [{ model: 0x110c, world: translateLocal(identity(), ...this.at), ripple: this.ripple, lightSet: 1 }];
  }
}
