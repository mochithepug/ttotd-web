/** How many of the game's units the damage repeats after (the boss is some 40 tall). */
export const DAMAGE_PERIOD = 16;
/** The farthest from a crack that is told, in the same units. */
export const CRACK_RANGE = 1.2;

/**
 * The marks of the blows on the Stage 1 boss's armour (renderer METAL_FS, uWear) as two solid pictures that repeat,
 * `size`³ texels: looked up by the place on the piece, so that they stay where they are and have no seams.
 * shape: the dents' slope along x, y, z (128: none); marks: where the damage begins (0 first … 255 last), soot, and a
 * fine grain for the scratches. The fourth of both: how far to one side of a crack or the other (128: on it). With the
 * side, a crack stays thin and whole however coarse the picture; the distance alone never comes down to 0 in it.
 */
export function damage(size = 48): { shape: Uint8Array; marks: Uint8Array } {
  const P = DAMAGE_PERIOD, shape = new Uint8Array(size ** 3 * 4), marks = new Uint8Array(size ** 3 * 4);
  /** 0 … 1 for a cell of a grid of k³ that repeats; the same every time. */
  const rand = (x: number, y: number, z: number, k: number, s: number) => {
    let h = Math.imul(((x % k) + k) % k, 374761393) ^ Math.imul(((y % k) + k) % k, 668265263) ^ Math.imul(((z % k) + k) % k, 1440662683) ^ Math.imul(s + 1, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = (t: number) => t * t * (3 - 2 * t);
  /** Smooth noise with k cells to the period, at every texel. */
  const noise = (k: number, s: number) => {
    const cells = new Float32Array(k ** 3), out = new Float32Array(size ** 3);
    for (let c = 0; c < cells.length; c++) cells[c] = rand(c % k, Math.trunc(c / k) % k, Math.trunc(c / k / k), k, s);
    // for each texel along an axis: the cells on both sides, and how far between them
    const lo = new Int32Array(size), hi = new Int32Array(size), t = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      const v = ((i + 0.5) / size) * k;
      lo[i] = Math.floor(v) % k;
      hi[i] = (lo[i]! + 1) % k;
      t[i] = smooth(v % 1);
    }
    for (let z = 0, o = 0; z < size; z++) for (let y = 0; y < size; y++) {
      const a = (lo[z]! * k + lo[y]!) * k, b = (lo[z]! * k + hi[y]!) * k, c = (hi[z]! * k + lo[y]!) * k, d = (hi[z]! * k + hi[y]!) * k, v = t[y]!, w = t[z]!;
      const at = (x: number) => (cells[a + x]! * (1 - v) + cells[b + x]! * v) * (1 - w) + (cells[c + x]! * (1 - v) + cells[d + x]! * v) * w;
      for (let x = 0; x < size; x++) out[o++] = at(lo[x]!) * (1 - t[x]!) + at(hi[x]!) * t[x]!;
    }
    return out;
  };
  const points = (k: number, s: number) => Float32Array.from({ length: k ** 3 * 3 }, (_, i) => {
    const c = Math.trunc(i / 3), at = [c % k, Math.trunc(c / k) % k, Math.trunc(c / k / k)];
    return ((at[i % 3]! + 0.1 + 0.8 * rand(at[0]!, at[1]!, at[2]!, k, s + (i % 3))) / k) * P;
  });
  const CELLS = 4, plates = points(CELLS, 10), dents = points(CELLS, 20);
  // which side of a crack the plate of each point is on, in two ways: where the side changes lies the crack
  const sides = [40, 41].map((s) => Array.from({ length: CELLS ** 3 }, (_, c) => rand(c % CELLS, Math.trunc(c / CELLS) % CELLS, Math.trunc(c / CELLS / CELLS), CELLS, s) < 0.5));
  const near = (d: number) => (d > P / 2 ? d - P : d < -P / 2 ? d + P : d);
  const warp = [1, 3, 5].map((s) => [noise(6, s), noise(13, s + 1)] as const), first = noise(3, 30), soot = [noise(4, 31), noise(9, 32), noise(19, 33)] as const;
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  for (let k = 0, o = 0; k < size; k++) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++, o += 4) {
    const n = o / 4, x = ((i + 0.5) / size) * P, y = ((j + 0.5) / size) * P, z = ((k + 0.5) / size) * P;
    // cracks: the borders between the cells of scattered points, made uneven
    const [wx, wy, wz] = [x, y, z].map((v, c) => v + 1.6 * (warp[c]![0][n]! - 0.5) + 0.8 * (warp[c]![1][n]! - 0.5)) as [number, number, number];
    const crack = [0, 1].map((way) => {
      // the nearest point on either side
      let a = Infinity, b = Infinity, ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
      for (let c = 0; c < plates.length; c += 3) {
        const dx = near(wx - plates[c]!), dy = near(wy - plates[c + 1]!), dz = near(wz - plates[c + 2]!), d = dx * dx + dy * dy + dz * dz;
        if (sides[way]![c / 3]) d < a && ((a = d), (ax = dx), (ay = dy), (az = dz));
        else if (d < b) (b = d), (bx = dx), (by = dy), (bz = dz);
      }
      return byte(0.5 + (b - a) / 2 / Math.max(0.1, Math.hypot(ax - bx, ay - by, az - bz)) / (2 * CRACK_RANGE));
    }) as [number, number];
    let gx = 0, gy = 0, gz = 0;
    for (let c = 0; c < dents.length; c += 3) {
      const R = 1.2 + 1.4 * ((c * 7) % 11) / 10;
      const dx = near(x - dents[c]!), dy = near(y - dents[c + 1]!), dz = near(z - dents[c + 2]!), q = (dx * dx + dy * dy + dz * dz) / (R * R);
      if (q < 1) (gx += (dx * (1 - q)) / R), (gy += (dy * (1 - q)) / R), (gz += (dz * (1 - q)) / R);
    }
    shape[o] = byte(0.5 + gx);
    shape[o + 1] = byte(0.5 + gy);
    shape[o + 2] = byte(0.5 + gz);
    shape[o + 3] = crack[0];
    marks[o] = byte((first[n]! - 0.2) / 0.6);
    marks[o + 1] = byte((0.5 * soot[0][n]! + 0.3 * soot[1][n]! + 0.2 * soot[2][n]! - 0.2) / 0.6);
    marks[o + 2] = byte(rand(i, j, k, size, 34));
    marks[o + 3] = crack[1];
  }
  return { shape, marks };
}
