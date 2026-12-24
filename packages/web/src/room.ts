/** The character viewer's simple stage: a room to be mirrored by the shiny metal — a chequered floor, four walls of their own colour with windows, a ceiling with lamps. */
import type { PolMesh, PolModel } from '@ttotd/formats';

type V3 = [number, number, number];

/** `centre`: the middle of the floor; the walls `half` away, `height` high. Its faces show from the inside only. */
export function roomModel(centre: V3, half: number, height: number): PolModel {
  const byColour = new Map<string, { color: V3; data: number[] }>();
  /** A rectangle from `o` along `u` and `v` (in halves / heights), seen from the side `n` points to. */
  const rect = (color: V3, o: V3, u: V3, v: V3, n: V3) => {
    const p = (a: number, b: number): V3 => [0, 1, 2].map((k) => centre[k]! + (o[k]! + u[k]! * a + v[k]! * b) * (k === 1 ? height : half)) as V3;
    const [a, b, c, d] = [p(0, 0), p(1, 0), p(1, 1), p(0, 1)];
    const e = b.map((x, k) => x - a[k]!), f = c.map((x, k) => x - a[k]!);
    const facing = (e[1]! * f[2]! - e[2]! * f[1]!) * n[0] + (e[2]! * f[0]! - e[0]! * f[2]!) * n[1] + (e[0]! * f[1]! - e[1]! * f[0]!) * n[2] > 0;
    const key = color.join();
    let g = byColour.get(key);
    if (!g) byColour.set(key, (g = { color, data: [] }));
    for (const q of facing ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) g.data.push(...q, ...n, 0, 0);
  };
  const N = 10;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) rect((i + j) & 1 ? [0.16, 0.16, 0.17] : [0.42, 0.41, 0.39], [-1 + (2 * i) / N, 0, -1 + (2 * j) / N], [2 / N, 0, 0], [0, 0, 2 / N], [0, 1, 0]);
  rect([0.1, 0.1, 0.12], [-1, 1, -1], [2, 0, 0], [0, 0, 2], [0, -1, 0]);
  for (const x of [-0.5, 0.5]) rect([1, 0.97, 0.88], [x - 0.12, 0.998, -0.7], [0.24, 0, 0], [0, 0, 1.4], [0, -1, 0]);
  const walls: [V3, V3, V3, V3][] = [
    [[0.45, 0.2, 0.14], [-1, 0, -1], [0, 0, 2], [1, 0, 0]],
    [[0.15, 0.27, 0.45], [1, 0, -1], [0, 0, 2], [-1, 0, 0]],
    [[0.2, 0.36, 0.22], [-1, 0, -1], [2, 0, 0], [0, 0, 1]],
    [[0.44, 0.36, 0.16], [-1, 0, 1], [2, 0, 0], [0, 0, -1]],
  ];
  for (const [color, o, u, n] of walls) {
    rect(color, o, u, [0, 1, 0], n);
    for (const t of [0.14, 0.42, 0.7]) rect([0.86, 0.92, 1], [0, 1, 2].map((k) => o[k]! + u[k]! * t + n[k]! * 0.004 + (k === 1 ? 0.35 : 0)) as V3, u.map((x) => x * 0.16) as V3, [0, 0.4, 0], n);
  }
  const meshes = [...byColour.values()].map(({ color, data }): PolMesh => ({
    pcw: 0, isp: 0x80000000, tsp: 0x880000, tcw: 0, center: centre, radius: half * 2, texture: -1, specularPower: 0, ambientScale: 1, alpha: 1, color, specular: [0, 0, 0],
    prims: [{ flags: 0, list: true, cull: 3, smooth: true, vertices: new Float32Array(data), sources: new Int32Array(data.length / 8) }],
  }));
  return { index: 0, offset: 0, flags: 0, center: centre, radius: half * 2, meshes };
}
