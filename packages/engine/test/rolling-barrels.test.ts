import { describe, expect, it } from 'vitest';
import { identity, translateLocal } from '@ttotd/formats';
import { RollingBarrel, type RollingBarrels } from '../src/objects/t41-rolling-barrels.ts';
import type { World } from '../src/core/object.ts';

describe("Reflex 1's barrels (FUN_00462830)", () => {
  it('show no word until they are inside the window: one that starts outside hides its box at once', () => {
    const set = { variant: 1, base: identity() } as unknown as RollingBarrels;
    const w = { view: identity(), drillCount: 0 } as unknown as World;
    const b = new RollingBarrel(set, [0, 0, 0]);
    const at = (x: number) => {
      set.base = translateLocal(identity(), x, 0, -95);
      b.update(w); // its place is seen by the next frame's check
      b.update(w);
      return { shown: !!(b.wordFlags & 0x8000), taken: !!(b.wordFlags & 0x400) };
    };
    expect(at(64)).toEqual({ shown: false, taken: true });
    expect(at(46)).toEqual({ shown: false, taken: true });
    expect(at(44)).toEqual({ shown: true, taken: false });
    expect(at(-41)).toEqual({ shown: false, taken: true });
    expect(w.drillCount).toBe(0);
    at(-55);
    expect([b.dead, w.drillCount]).toEqual([true, 1]);
  });
});
