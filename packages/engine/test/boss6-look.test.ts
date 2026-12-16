import { describe, expect, it } from 'vitest';
import { identity } from '@ttotd/formats';
import { boss6Overlays, type Boss6Look } from '../src/objects/t2d-boss6.ts';

describe('the final boss draw hook (FUN_00416110)', () => {
  const joint = (model: number) => ({ model, world: identity() });

  it('0x7f9 without the charge: the model and its overlay 0x814', () => {
    const out = boss6Overlays([joint(0x7f9)], 0, { charge: 0, chargeN: 0, orb2: false, animFrame: 0 });
    expect(out.map((d) => d.model)).toEqual([0x7f9, 0x814]);
  });

  it('the charge grows 0x786 + k to 0x3b with the flipbook stretched k · 0.042373, then shrinks back and ends', () => {
    const look: Boss6Look = { charge: 1, chargeN: 0, orb2: false, animFrame: 5 };
    let out = boss6Overlays([joint(0x7f9)], 0, look);
    expect(out.map((d) => d.model)).toEqual([0x787, 0x1a67 - 5]);
    for (let i = 0; i < 80; i++) out = boss6Overlays([joint(0x7f9)], 0, look);
    expect(out[0]!.model).toBe(0x786 + 0x3b);
    expect(out[1]!.world[5]).toBeCloseTo(0x3b * 0.04237288, 4);
    expect(out[1]!.world[0]).toBeCloseTo(0.5);
    look.charge = 2;
    const seen: number[] = [];
    for (let i = 0; i < 0x40 && look.charge; i++) seen.push(boss6Overlays([joint(0x7f9)], 0, look)[0]!.model);
    expect(seen[0]).toBe(0x786 + 0x3a);
    expect(seen.at(-1)).toBe(0x786);
    expect(look.charge).toBe(0);
  });

  it('0x7f4: 0x80f, 0x817, the orb 0x7c2 and, with +0x1368, the second flipbook 0x7c3 + n % 30', () => {
    const out = boss6Overlays([joint(0x7f4)], 37, { charge: 0, chargeN: 0, orb2: true, animFrame: 0 });
    expect(out.map((d) => d.model)).toEqual([0x7f4, 0x80f, 0x817, 0x7c2, 0x7c3 + 7]);
  });
});
