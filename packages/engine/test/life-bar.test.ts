import { describe, expect, it } from 'vitest';
import { LifeBar } from '../src/objects/life-bar.ts';
import type { World } from '../src/core/object.ts';

describe('the boss life bar (FUN_00423ca0 → FUN_00423ae0)', () => {
  it('fills blue over 101 frames (100 × f32 0.01 is 0.9999993), drops at once on a hit, then the yellow runs down 0.001 a frame', () => {
    const bar = new LifeBar(320, 35), w = { bossBar: 1 } as World;
    for (let f = 0; f < 100; f++) bar.update(w);
    expect(w.lifeBar!.shown).toBeLessThan(1);
    expect(w.lifeBar!.trail).toBe(w.lifeBar!.shown); // no yellow while it fills
    bar.update(w);
    expect(w.lifeBar).toMatchObject({ x: 320, y: 43, shown: 1, trail: 1, visible: true });
    // a word: 35 of 300 hp
    w.bossBar = 265 / 300;
    bar.update(w);
    expect(w.lifeBar!.shown).toBeCloseTo(265 / 300, 6);
    expect(w.lifeBar!.trail).toBeCloseTo(0.999, 5); // yellow from blue to here, red after
    for (let f = 0; f < 50; f++) bar.update(w);
    expect(w.lifeBar!.trail).toBeCloseTo(0.949, 4);
    for (let f = 0; f < 100; f++) bar.update(w);
    expect(w.lifeBar!.trail).toBe(w.lifeBar!.shown); // the yellow has caught up
  });

  it('at 0 it blinks (off while the counter % 10 < 5) and is gone on the 120th frame', () => {
    const bar = new LifeBar(320, 35), w = { bossBar: 1 } as World;
    for (let f = 0; f < 101; f++) bar.update(w);
    w.bossBar = 0;
    const on: boolean[] = [];
    let f = 0;
    for (; f < 200 && !bar.dead; f++) {
      bar.update(w);
      on.push(w.lifeBar?.visible ?? false);
    }
    expect(f).toBe(0x78); // the counter starts at 1; the task ends when it was 120
    expect(on.slice(0, 10)).toEqual([false, false, false, true, true, true, true, true, false, false]); // counter 2, 3, 4 off; 5–9 on…
    expect(w.lifeBar).toBeUndefined();
  });
});
