/** The GPU's 16-bit texels hold the same colours as the RGBA ones, for every possible value. */
import { describe, expect, it } from 'vitest';
import { texelsToGl, texelsToRgba } from '../src/pvr.ts';

/** How OpenGL reads each layout: bits per channel from the top, 0 = no alpha (reads as 1). */
const BITS = { 565: [5, 6, 5, 0], 5551: [5, 5, 5, 1], 4444: [4, 4, 4, 4] };

describe('texelsToGl', () => {
  it.each([[2, '565'], [5, '5551'], [6, '4444']] as const)('D3D format %i → %s', (format, layout) => {
    const all = Uint16Array.from({ length: 0x10000 }, (_, i) => i), rgba = texelsToRgba(all, format);
    const gl = texelsToGl(all.slice(), format);
    expect(gl.layout).toBe(layout);
    let worst = 0;
    for (let i = 0; i < 0x10000; i++) {
      let shift = 16;
      BITS[layout].forEach((n, c) => {
        shift -= n;
        const v = n ? (((gl.texels[i]! >> shift) & ((1 << n) - 1)) / ((1 << n) - 1)) * 255 : 255;
        worst = Math.max(worst, Math.abs(v - rgba[i * 4 + c]!));
      });
    }
    expect(worst).toBeLessThan(1); // of 255: only the rounding of the expansion
  });
});
