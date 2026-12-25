import type { PolModel, PolPrim } from '@ttotd/formats';

/** How a part of the Stage 6 boss is drawn (renderer GLASS_FS, uGlass): see-through glass, a solid ball of it, or his heart. */
export const Glass = { BODY: 1, SOLID: 2, HEART: 3 } as const;

/** His heart: the ball in his chest, whose light the glass around it takes. */
export const HEART = 0x7c2;

/**
 * Marks model `id`'s glass parts, before its upload (the port's own; the original puts one picture of a blue sky on all
 * of them, turned by their normals). boss6.bin: his balls and what they turn into (0x75c…0x7c1) and his body (0x7e1…0x7fb);
 * the small bosses he sends (0xce…0x124). Over each part of his body the original lays the same part again, with the scene's
 * inverse on it (0x7fc…0x816): of that only what the part itself has not (`under`; its cut ends) stays, as glass.
 */
export function markGlass(m: PolModel, id: number, under?: PolModel) {
  if ((id >= 0x75c && id <= 0x7c1) || id === 0x817) m.glass = { 1: Glass.SOLID };
  else if (id === HEART) m.glass = { 2: Glass.HEART };
  else if (id >= 0x7e1 && id <= 0x7fb) m.glass = { 1: Glass.BODY };
  else if (id >= 0x7fc && id <= 0x816 && under) uncovered(m, under);
  else if (id >= 0xce && id <= 0x124) m.glass = { 0: Glass.SOLID, 1: Glass.SOLID };
}

/** The first model of the part of his body that layer model `id` lies over, or none. */
export const underLayer = (id: number) => (id >= 0x7fc && id <= 0x816 ? id - 0x1b : undefined);

/** Leaves of layer `m` the triangles that `under` has not, in its texture. */
function uncovered(m: PolModel, under: PolModel) {
  if (m.glass) return; // (done: the file's models are kept)
  const triangles = (p: PolPrim) => {
    const n = p.vertices.length / 8, out: number[][] = [];
    if (p.list) for (let i = 0; i + 2 < n; i += 3) out.push([i, i + 1, i + 2]);
    else for (let i = 0; i + 2 < n; i++) out.push(i & 1 ? [i, i + 2, i + 1] : [i, i + 1, i + 2]);
    return out;
  };
  const key = (p: PolPrim, t: number[]) => t.map((i) => [...p.vertices.subarray(i * 8, i * 8 + 3)].map((x) => x.toFixed(3)).join()).sort().join('|');
  const has = new Set(under.meshes.flatMap((me) => me.prims.flatMap((p) => triangles(p).map((t) => key(p, t)))));
  for (const me of m.meshes) {
    me.texture = under.meshes[0]!.texture;
    me.prims = me.prims.map((p) => {
      const left = triangles(p).filter((t) => !has.has(key(p, t))).flat();
      return { ...p, list: true, open: undefined, vertices: Float32Array.from(left.flatMap((i) => [...p.vertices.subarray(i * 8, i * 8 + 8)])), sources: Int32Array.from(left, (i) => p.sources[i]!) };
    });
  }
  m.glass = { [under.meshes[0]!.texture]: Glass.BODY };
}
