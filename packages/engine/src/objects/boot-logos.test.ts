import { describe, expect, it } from 'vitest';
import { BootLogos, BOOT_LOGOS } from './boot-logos.ts';

describe('start-up logos (FUN_004afa30)', () => {
  it('shows each logo 240 frames: 60 fading in, 120 full, 60 fading out', () => {
    const b = new BootLogos();
    const seen: ({ id: number; alpha: number } | undefined)[] = [];
    let n = 0;
    while (!b.step()) {
      seen.push(b.draw());
      n++;
    }
    expect(n).toBe(480);
    expect(seen[0]).toEqual({ id: BOOT_LOGOS[0], alpha: 0 });
    expect(seen[30]!.alpha).toBeCloseTo(0.5, 5);
    expect(seen[60]!.alpha).toBe(1);
    expect(seen[179]!.alpha).toBe(1);
    expect(seen[210]!.alpha).toBeCloseTo(0.5, 5);
    expect(seen[236]).toBeUndefined(); // t = 4: not drawn
    expect(seen[240]!.id).toBe(BOOT_LOGOS[1]);
    expect(seen[479]).toBeUndefined();
  });
});
