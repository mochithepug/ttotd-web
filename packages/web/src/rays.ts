/** Test lines against models' triangles: how far the walls around the shiny metal are, and how closed in its corners are (metal.ts). */
import type { Mat4, PolMesh, PolModel } from '@ttotd/formats';

export type V3 = [number, number, number];
export interface Box {
  min: V3;
  max: V3;
}

/** The triangles of `models` in the world, 9 floats each; `keep` leaves meshes out. */
export function trianglesOf(models: readonly { model: PolModel; world: Mat4 }[], keep: (m: PolMesh) => boolean = () => true): Float32Array {
  const out: number[] = [];
  for (const { model, world: w } of models) for (const mesh of model.meshes) {
    if (!keep(mesh)) continue;
    for (const p of mesh.prims) {
      const v = p.vertices, n = v.length / 8;
      const put = (i: number) => {
        const x = v[i * 8]!, y = v[i * 8 + 1]!, z = v[i * 8 + 2]!;
        for (let k = 0; k < 3; k++) out.push(w[k]! * x + w[4 + k]! * y + w[8 + k]! * z + w[12 + k]!);
      };
      for (let i = 0; i + 2 < n; i += p.list ? 3 : 1) put(i), put(i + 1), put(i + 2);
    }
  }
  return new Float32Array(out);
}

/** The distance from `o` along the unit vector `d` to the nearest triangle within `far`, else `far`. */
export function hit(tris: Float32Array, o: ArrayLike<number>, d: ArrayLike<number>, far: number): number {
  const ox = o[0]!, oy = o[1]!, oz = o[2]!, dx = d[0]!, dy = d[1]!, dz = d[2]!;
  for (let i = 0; i < tris.length; i += 9) {
    const ax = tris[i]!, ay = tris[i + 1]!, az = tris[i + 2]!;
    const e1x = tris[i + 3]! - ax, e1y = tris[i + 4]! - ay, e1z = tris[i + 5]! - az;
    const e2x = tris[i + 6]! - ax, e2y = tris[i + 7]! - ay, e2z = tris[i + 8]! - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9) continue;
    const tx = ox - ax, ty = oy - ay, tz = oz - az;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t > 1e-4 && t < far) far = t;
  }
  return far;
}

/** A box standing for the scenery around `at`: on each side the middle one of some test lines' distances. */
export function boxAround(tris: Float32Array, at: V3): Box {
  const FAR = 4000, box: Box = { min: [0, 0, 0], max: [0, 0, 0] };
  for (let k = 0; k < 3; k++) for (const side of [-1, 1]) {
    const dist: number[] = [];
    for (const a of [-0.4, 0, 0.4]) for (const b of [-0.15, 0.1, 0.35]) {
      const d: V3 = [0, 0, 0];
      d[k] = side;
      d[k === 1 ? 0 : (k + 2) % 3 === 1 ? (k + 1) % 3 : (k + 2) % 3] = a;
      d[k === 1 ? 2 : 1] = b;
      const l = Math.hypot(...d);
      dist.push(hit(tris, at, d.map((x) => x / l), FAR) / l); // along the side's own axis
    }
    dist.sort((x, y) => x - y);
    (side < 0 ? box.min : box.max)[k] = at[k]! + side * Math.max(4, dist[4]!);
  }
  return box;
}
