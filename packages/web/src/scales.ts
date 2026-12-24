import type { PolModel } from '@ttotd/formats';

/** How a part of the Stage 3 boss is drawn (renderer SCALES_FS, uScales): the big blue neck and head, the two red ones, the teeth. */
export const Scales = { BLUE_NECK: 1, BLUE_HEAD: 2, RED_NECK: 3, RED_HEAD: 4, TEETH: 5 } as const;

/** By texture: the blue one's in boss3l.bin (0x3b3 head, 0x3b4 jaw, 0x3b5…0x3bf neck to tail), the red ones' in boss3.bin (0x3c0…0x3c4). */
const BLUE: Readonly<Record<number, number>> = { 0: Scales.BLUE_NECK, 2: Scales.BLUE_NECK, 1: Scales.BLUE_HEAD, 3: Scales.TEETH };
const RED: Readonly<Record<number, number>> = { 1: Scales.RED_NECK, 4: Scales.RED_NECK, 2: Scales.RED_HEAD, 3: Scales.RED_HEAD, 5: Scales.TEETH };

/** Marks model `id`'s scaly parts, before its upload (the port's own; Stage 6 has the same boss again). */
export function markScales(m: PolModel, id: number) {
  if (id >= 0x3b3 && id <= 0x3bf) m.scales = BLUE;
  else if (id >= 0x3c0 && id <= 0x3c4) m.scales = RED;
}

/** The picture of scales: so many side by side in it, and as many rows of them, every other row half a scale over. */
export const SCALE_COLUMNS = 4;
const ROWS = 8;

/**
 * Overlapping scales, their free ends towards −v, as a picture that repeats (RGBA, size²): the slope along u and v (128:
 * none), how open the place is (dark under a scale's end), and each scale's own shade.
 */
export function scales(size = 256): Uint8Array {
  const S = size, w = S / SCALE_COLUMNS, row = S / ROWS, long = w * 1.5;
  const h = new Float32Array(S * S), shade = new Float32Array(S * S);
  const rand = (x: number, y: number) => {
    let n = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1103515245);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let best = -1, of = 0;
    // the scales whose root lies above this place, up to a scale's length away; the one that ends nearest is on top
    for (let r = Math.floor(y / row); r * row <= y + long; r++) for (const c of [-1, 0, 1]) {
      const shift = r & 1 ? 0.5 : 0, col = Math.floor(x / w - shift) + c;
      const q = (r * row - y) / long, u = (x / w - shift - col - 0.5) * 2; // 0 root … 1 end; −1 … 1 across
      if (q < 0 || q > 1) continue;
      const half = 1.08 * Math.sqrt(1 - Math.max(0, (q - 0.55) / 0.45) ** 2);
      if (Math.abs(u) > half) continue;
      const a = u / half, top = 0.62 * q + 0.3 * (1 - a * a) + 0.1 * Math.max(0, 1 - Math.abs(u) * 5); // (rising to its end, round, a ridge down its middle)
      if (q > best) best = q, h[y * S + x] = top, of = rand(((col % SCALE_COLUMNS) + SCALE_COLUMNS) % SCALE_COLUMNS, r % ROWS);
    }
    shade[y * S + x] = of;
  }
  const at = (a: Float32Array, x: number, y: number) => a[((y + S) % S) * S + ((x + S) % S)]!;
  // the heights a little blurred, twice over: what stands higher around a place shuts out its light
  const blur = (a: Float32Array, n: number) => {
    const pass = (from: Float32Array, dx: number, dy: number) => {
      const to = new Float32Array(S * S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        let s = 0;
        for (let k = -n; k <= n; k++) s += at(from, x + k * dx, y + k * dy);
        to[y * S + x] = s / (2 * n + 1);
      }
      return to;
    };
    return pass(pass(a, 1, 0), 0, 1);
  };
  const soft = blur(h, 1), wide = blur(h, Math.round(S / 40)), out = new Uint8Array(S * S * 4);
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  for (let y = 0, o = 0; y < S; y++) for (let x = 0; x < S; x++, o += 4) {
    out[o] = byte(128 + 127 * (at(soft, x + 1, y) - at(soft, x - 1, y)) * w * 0.1);
    out[o + 1] = byte(128 + 127 * (at(soft, x, y + 1) - at(soft, x, y - 1)) * w * 0.1);
    out[o + 2] = byte(255 * (1 - 3.5 * Math.max(0, at(wide, x, y) - at(soft, x, y))));
    out[o + 3] = byte(255 * shade[y * S + x]!);
  }
  return out;
}
