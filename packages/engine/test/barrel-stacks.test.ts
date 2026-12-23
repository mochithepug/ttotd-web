/** Stage 2's barrel stacks 4 and 7 (FUN_00455ca0 / FUN_00457860) and the frameless words of the staff roll (FUN_004b1100). */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { PeImage } from '@ttotd/formats';
import { createBarrelStack, StackedBarrel, type World } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR ?? '';
const has = existsSync(`${dir}/Tod_e.exe`);

function stack(n: number) {
  const s = loadScene(dir, 2, 14, 0), w = s.world as World, got: StackedBarrel[] = [];
  const pe = new PeImage(new Uint8Array(readFileSync(`${dir}/Tod_e.exe`)));
  const add = w.addObject;
  const rest: unknown[] = [];
  w.addObject = (o) => void (o instanceof StackedBarrel ? got.push(o) : rest.push(o));
  createBarrelStack({ hp: n, skeleton: 100 } as never, w, pe);
  return { w, got, rest, add };
}

describe.skipIf(!has)('barrel stacks', () => {
  it('stack 7 stands 14.9 below y 0; stack 4 at the floor', () => {
    const { got, w } = stack(7);
    expect(got.length).toBe(6);
    expect(got[0]!.pos[1]).toBeCloseTo(-14.9, 3);
    expect(got[5]!.pos[1]).toBeCloseTo(7.5403 - 14.9, 3);
    expect(stack(4).got[0]!.pos[1]).toBeCloseTo((w.defaultFloor ?? 0) - 0.1, 3);
  });

  it('stack 4 cannot be shot down, and goes at once with flag 0x65', () => {
    const { got, w } = stack(4);
    const step = () => got.forEach((b) => !b.dead && b.update(w));
    step();
    got[0]!.wordDone(w, 0);
    step();
    expect(got.every((b) => b.state === 0)).toBe(true);
    w.flags[0x65] = 1;
    step();
    expect(got.map((b) => !!b.dead)).toEqual([false, false, true, true, true]); // the bottom ones play their break
    for (let i = 0; i < 0x4a; i++) step();
    expect(got.every((b) => b.dead)).toBe(true);
  });

  it('flag 0x77 clears any stack in Stage 2', () => {
    const { got, w } = stack(7);
    w.flags[0x77] = 1;
    got.forEach((b) => b.update(w));
    expect(got.every((b) => b.dead)).toBe(true);
  });
});
