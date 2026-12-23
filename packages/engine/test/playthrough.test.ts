/**
 * Every stage played from its start to its end, block to block, by a simple typist (one word every half second, never
 * out of lives) — so a script waiting for ever, an enemy that can't be reached or an endless loop shows up here.
 * Skipped unless TTOTD_DIR is set.
 */
import { describe, expect, it } from 'vitest';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

function play(stage: number, every: number) {
  const sc = loadScene(dir!, stage, 0, Infinity, true), p = sc.player, blocks: number[] = [];
  sc.world.stage = stage;
  let f = 0;
  for (; f < 60000 && !p.done; f++) {
    for (const q of sc.world.players!) q.lives = 5;
    if (blocks.at(-1) !== p.block) blocks.push(p.block);
    if (f % every === 0 && !sc.stepper.keys.length) {
      const open = sc.boxes.boxes.filter((b) => b.shown && b.word);
      const box = open.find((b) => b.typed > 0) ?? open[Math.trunc(f / every) % Math.max(1, open.length)];
      if (box) sc.type([...box.word!].slice(box.typed).filter((c) => c !== ' ').join(''));
    }
    sc.step(false);
  }
  return { done: p.done, frames: f, blocks };
}

describe.skipIf(!dir)('playthrough', () => {
  for (const stage of [1, 2, 3, 4, 5, 6])
    it(`Stage ${stage} reaches its end`, () => {
      const r = play(stage, 30);
      expect(r, `stuck in block ${r.blocks.at(-1)}`).toMatchObject({ done: true });
    }, 120000);
  it('Stage 3 with a slow typist: the throwers run out of things to throw and leap', () => {
    expect(play(3, 90)).toMatchObject({ done: true });
  }, 120000);
});
