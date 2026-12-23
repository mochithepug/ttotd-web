import type { PolModel } from '@ttotd/formats';
import { ripplePatch, type Ripple, type VertexPatch } from '@ttotd/engine';

/** A copy of a skin model with this frame's vertex positions/normals written into its records. */
export function patchedModel(m: PolModel, patch: VertexPatch[]): PolModel {
  const at = new Map<number, VertexPatch>();
  for (const p of patch) for (const o of p.offsets) at.set(o, p);
  return {
    ...m,
    meshes: m.meshes.map((me) => ({
      ...me,
      prims: me.prims.map((pr) => {
        const v = new Float32Array(pr.vertices);
        pr.sources.forEach((src, k) => {
          const p = at.get(src);
          if (!p) return;
          v.set(p.pos, k * 8);
          v.set(p.nrm, k * 8 + 3);
        });
        return { ...pr, vertices: v };
      }),
    })),
  };
}

/** The rug over the creatures under it (DrawItem.ripple): the model's own vertices moved by ripplePatch. */
export function rippledModel(m: PolModel, r: Ripple): PolModel {
  const rest = (offset: number): [number, number, number] | undefined => {
    for (const me of m.meshes)
      for (const pr of me.prims) {
        const k = pr.sources.indexOf(offset);
        if (k >= 0) return [pr.vertices[k * 8]!, pr.vertices[k * 8 + 1]!, pr.vertices[k * 8 + 2]!];
      }
    return undefined;
  };
  return patchedModel(m, ripplePatch(r, rest));
}

/** A model in a shape between two others built alike (DrawItem.morph, FUN_0047a6f0); its own texture coordinates stay. */
export function morphedModel(m: PolModel, from: PolModel, to: PolModel, t: number): PolModel {
  return {
    ...m,
    meshes: m.meshes.map((me, i) => {
      const a = from.meshes[i], b = to.meshes[i];
      if (!a || !b) return me;
      return {
        ...a,
        prims: me.prims.map((pr, j) => {
          const va = a.prims[j]?.vertices, vb = b.prims[j]?.vertices;
          if (!va || !vb || va.length !== pr.vertices.length || vb.length !== va.length) return pr;
          const v = new Float32Array(pr.vertices);
          for (let k = 0; k < v.length; k += 8) for (let c = 0; c < 6; c++) v[k + c] = va[k + c]! * (1 - t) + vb[k + c]! * t;
          return { ...pr, vertices: v };
        }),
      };
    }),
  };
}
