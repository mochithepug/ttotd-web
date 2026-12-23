/** Type 0x40 kind 1 in Stage 2: the path variants 3, 4 and 2 (FUN_00429940), the last with its rug (FUN_0042cb70). */
import { describe, expect, it } from 'vitest';
import { Eel, EelRug, ripplePatch } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

function run(block: number, frames = 9000) {
  const s = loadScene(dir!, 2, block, Infinity);
  s.world.screen = 6;
  const eels = new Set<Eel>(), states = new Set<number>(), bulges: number[] = [];
  let rug = 0, fell = false, sinceEels = 0;
  for (let n = 0; n < frames && !s.player.done; n++) {
    // everyone else typed at once; the creatures only after 15 s
    if (n % 40 === 0) {
      const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && x.word && (!(x.owner instanceof Eel) || sinceEels > 900));
      if (b?.word) s.type(b.word);
    }
    s.step();
    for (const { obj } of s.objects) {
      if (obj instanceof Eel) {
        eels.add(obj);
        states.add(obj.state);
        if (obj.idx === 3 && obj.pos[1] < 41) fell = true;
      }
      if (obj instanceof EelRug)
        for (const d of obj.draw()) {
          rug++;
          if (d.ripple && n % 50 === 0) bulges.push(Math.max(0, ...ripplePatch(d.ripple, () => [0, 0, 0]).map((p) => p.pos[1])));
        }
    }
    if ([...eels].some((e) => e.state > 0)) sinceEels++;
  }
  return { eels: [...eels], states, rug, bulges, fell, done: s.player.done };
}

describe.skipIf(!dir)("Stage 2's creatures", () => {
  it.each([[14, 5], [18, 5]])('block %i: %i of them, near their record, attacking', (block, count) => {
    const r = run(block);
    expect(r.eels.length).toBe(count);
    expect(r.states.has(3)).toBe(true);
    expect(r.rug).toBe(0);
    expect(r.done).toBe(true);
  });
  it('block 25: three under the rug, a fourth falling to the floor; the fight ends', () => {
    const r = run(25);
    expect(r.eels.length).toBe(4);
    expect(r.states.has(3)).toBe(true);
    expect(r.rug).toBeGreaterThan(300);
    expect(Math.max(...r.bulges)).toBeLessThanOrEqual(1.2001);
    expect(r.fell).toBe(true);
    expect(r.done).toBe(true);
  });
});
