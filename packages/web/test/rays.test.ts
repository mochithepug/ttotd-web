import { describe, expect, it } from 'vitest';
import { identity } from '@ttotd/formats';
import { shadeParts } from '../src/metal.ts';
import { boxAround, hit, trianglesOf } from '../src/rays.ts';
import { roomModel } from '../src/room.ts';

const room = () => ({ model: roomModel([10, 0, -5], 50, 80), world: identity() });

describe('test lines', () => {
  it('meet the nearest triangle, or nothing', () => {
    const t = new Float32Array([-1, -1, 5, 1, -1, 5, 0, 1, 5, -1, -1, 3, 1, -1, 3, 0, 1, 3]);
    expect(hit(t, [0, 0, 0], [0, 0, 1], 100)).toBeCloseTo(3);
    expect(hit(t, [0, 0, 0], [0, 0, -1], 100)).toBe(100);
  });
  it('find the walls of a room from a place in it', () => {
    const b = boxAround(trianglesOf([room()]), [15, 30, 0]);
    [-40, 0, -55].forEach((v, k) => expect(Math.abs(b.min[k]! - v)).toBeLessThan(0.5));
    [60, 80, 45].forEach((v, k) => expect(Math.abs(b.max[k]! - v)).toBeLessThan(0.5));
  });
});

describe('the shade between parts', () => {
  it('is dark close behind the walls of another part, and none where nothing is near', async () => {
    // the second room's walls stand 1 outside the first one's: they close its corners in on three sides of four
    const r = room(), outer = { model: roomModel([10, -10, -5], 51, 100), world: identity() };
    await shadeParts([r, outer], [-1]);
    const near = (at: number[]) => {
      const out: number[] = [];
      for (const m of r.model.meshes) for (const p of m.prims) p.open!.forEach((o, i) => {
        if (at.every((x, k) => Math.abs(p.vertices[i * 8 + k]! - x) < 0.01) && p.vertices[i * 8 + 4] === 1) out.push(o);
      });
      return out;
    };
    const middle = near([10, 0, -5]), corner = near([-40, 0, -55]);
    expect(Math.min(...middle)).toBeGreaterThan(0.99);
    expect(Math.max(...corner)).toBeLessThan(0.6);
  });
});
