/** Widescreen (World.sideRoom): the word boxes may go further out; with none they stay as in the original. */
import { describe, expect, it } from 'vitest';
import { fitToScreen } from '../src/objects/wordbox.ts';

const P = 579.4;
const fit = (x: number, side?: number) => {
  const p = { x, y: 0, z: -30, s: 1 };
  fitToScreen(p, 4, P, side);
  return (p.x * P) / 30;
};

describe('widescreen', () => {
  it('a box is held at 238 points from the middle, further out by the room at the sides', () => {
    expect(fit(100)).toBeCloseTo(238, 0);
    expect(fit(-100)).toBeCloseTo(-238, 0);
    expect(fit(100, 106.7)).toBeCloseTo(238 + 106.7, 0);
    expect(fit(-100, 106.7)).toBeCloseTo(-238 - 106.7, 0);
    expect(fit(5, 106.7)).toBeCloseTo(fit(5), 5); // one in the middle does not move
  });
});
