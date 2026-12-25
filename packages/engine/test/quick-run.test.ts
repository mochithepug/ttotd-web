/** A direct start at a block plays the blocks before it, so what they placed is there. Needs TTOTD_DIR. */
import { describe, expect, it } from 'vitest';
import { QuickRun } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

function run(stage: number, block: number) {
  const s = loadScene(dir!, stage, 0, Infinity, true);
  s.world.stage = stage;
  if (!s.player.takeRoute(block)) return undefined;
  const q = new QuickRun(s.player, s.world, s.boxes, s.stepper, block);
  while (!q.arrived && !q.failed) q.frame(() => s.step(false));
  q.finish();
  return { s, q };
}

describe.skipIf(!dir)('a start part-way through a stage', () => {
  it("Stage 5's car is there at block 5, and the lives and rank are a new game's", () => {
    const { s, q } = run(5, 5)!;
    expect(q.arrived).toBe(true);
    expect(s.objects.some(({ obj }) => obj.constructor.name === 'Stage5Car')).toBe(true);
    expect(s.world.players![0]!.lives).toBe(3);
    expect(s.world.words!.rank).toBe(1);
  }, 60000);
  it('takes a branch the typist would not, and the block can be played to its end', () => {
    for (const [stage, block] of [[1, 12], [3, 1]] as const) {
      const { s, q } = run(stage, block)!;
      expect(q.arrived, `Stage ${stage} block ${block}`).toBe(true);
      let f = 0;
      for (; f < 9000 && s.player.block === block && !s.player.done; f++) {
        for (const p of s.world.players!) p.lives = 5;
        const b = f % 30 === 0 && !s.stepper.keys.length && s.boxes.boxes.find((x) => x.shown && x.word);
        if (b) s.type([...b.word!].slice(b.typed).filter((c) => c !== ' ').join(''));
        s.step(false);
      }
      expect(f, `Stage ${stage} block ${block} ends`).toBeLessThan(9000);
    }
  }, 60000);
  it('a block that is not there is no start', () => {
    expect(run(5, 8)).toBeUndefined();
  });
});
