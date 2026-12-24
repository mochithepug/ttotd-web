import type { PolModel } from '@ttotd/formats';

/**
 * The water drawn with the port's own shader (renderer WATER_FS), by model and texture.
 * Stage 2: the canal, in the scenery and as the sheets that drift (type 0x41 kind 1); not the flooded warehouse's
 * (0x1a33), which ripples by itself and whose stretched picture the bending smears.
 * Stage 3: the river and canals around the boat, and the first boss's flooded hall (0x18f0). (The second boss's 0x1904
 * is sand.)
 */
const WATER: Readonly<Record<number, readonly number[]>> = {
  0x13f4: [89], 0x13f5: [89], 0x18a5: [20], 0x18a7: [20], 0x18aa: [2], 0x18be: [20], 0x18d0: [20], 0x18d8: [3],
  0x13ef: [89], 0x13f1: [47], 0x13f3: [2], 0x13f6: [3], 0x13f8: [3], 0x13fb: [3], 0x1404: [89], 0x1406: [2],
  0x1401: [47], 0x13fc: [47], 0x13fd: [47], 0x13ff: [47], 0x18eb: [7], 0x18f0: [26],
};

/** Marks model `id`'s water, before its upload. */
export function markWater(m: PolModel, id: number) {
  if (WATER[id]) m.water = WATER[id];
}

/** Ripples as a picture that repeats: `size`² texels, the slope along x and z in red and green (128: none). */
export function ripples(size = 256): Uint8Array {
  // sines with whole numbers of waves to the picture, in all directions; the same picture every time
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const waves = Array.from({ length: 28 }, () => {
    const a = rand() * 2 * Math.PI, k = 2 + 13 * rand() ** 1.5;
    return { x: Math.round(Math.cos(a) * k), z: Math.round(Math.sin(a) * k), at: rand() * 2 * Math.PI };
  }).filter((w) => w.x || w.z);
  const slope = new Float32Array(size * size * 2);
  let sum = 0;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let sx = 0, sz = 0;
    for (const w of waves) {
      // (the slopes of all the waves alike: the longer, the higher)
      const c = Math.cos(((w.x * i + w.z * j) / size) * 2 * Math.PI + w.at) / Math.hypot(w.x, w.z);
      sx += w.x * c;
      sz += w.z * c;
    }
    slope[(j * size + i) * 2] = sx;
    slope[(j * size + i) * 2 + 1] = sz;
    sum += sx * sx + sz * sz;
  }
  const scale = 40 / Math.sqrt(sum / (size * size * 2)); // a third of the range on average
  const out = new Uint8Array(size * size * 4).fill(255);
  for (let i = 0; i < size * size; i++) for (let c = 0; c < 2; c++) out[i * 4 + c] = Math.max(0, Math.min(255, Math.round(128 + slope[i * 2 + c]! * scale)));
  return out;
}
