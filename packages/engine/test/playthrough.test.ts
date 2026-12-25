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
      // (not the dimmed ones, which can't be typed: picking them in step with the Stage 4 boss's chain never ends)
      const open = sc.boxes.boxes.filter((b) => b.shown && b.word && !(b.owner.wordFlags & 0x10000));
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

describe.skipIf(!dir)('playthrough: other modes', () => {
  it('Boss mode: every card’s fight runs its clock and ends', () => {
    const st = { levels: Array<number>(12).fill(0), boss: 0, level: 0, chain: false, clockOn: false, time: 0, times: () => [], saveTimes: () => {}, save: () => {} };
    for (const [card, [stage, block]] of ([[1, 16], [2, 41], [2, 39], [3, 15], [3, 17], [4, 27], [4, 29], [5, 9], [6, 19]] as const).entries()) {
      const sc = loadScene(dir!, stage, block, Infinity), p = sc.player;
      Object.assign(sc.world, { stage, gameMode: 4, bossMode: st });
      Object.assign(st, { boss: card, clockOn: false });
      let clock = 0, f = 0;
      for (; f < 30000 && !p.done; f++) {
        for (const q of sc.world.players!) q.lives = 5;
        if (f % 30 === 0 && !sc.stepper.keys.length) {
          const open = sc.boxes.boxes.filter((b) => b.shown && b.word);
          // (the Tower’s quiz: the right answer)
          const box = open.find((b) => b.typed > 0) ?? open.find((b) => stage === 3 && b.owner.wordFlags & 0x1000000) ?? open[Math.trunc(f / 30) % Math.max(1, open.length)];
          if (box) sc.type([...box.word!].slice(box.typed).filter((c) => c !== ' ').join(''));
        }
        sc.step(false);
        if (st.clockOn) clock++;
      }
      expect({ card, done: p.done, fought: clock > 600 }).toEqual({ card, done: true, fought: true });
    }
  }, 240000);
  it('Two players: player 2 alone can kill the agile zombies (Stage 4)', () => {
    const sc = loadScene(dir!, 4, 0, Infinity, true), p = sc.player;
    sc.world.stage = 4;
    sc.world.players = [0, 1].map(() => ({ lives: 3, grace: 0, hits: 0, startLives: 3 }));
    let f = 0;
    for (; f < 60000 && !p.done; f++) {
      for (const q of sc.world.players) q.lives = 5;
      if (f % 30 === 0 && !sc.stepper.keys2.length) {
        // (not the dimmed ones, which can't be typed)
        const open = sc.boxes.boxes.filter((b) => b.shown && b.word && !(b.owner.wordFlags & 0x10000));
        const box = open.find((b) => b.typedBy[1] > 0) ?? open[Math.trunc(f / 30) % Math.max(1, open.length)];
        if (box) sc.type2([...box.word!].slice(box.typedBy[1]).filter((c) => c !== ' ').join(''));
      }
      sc.step(false);
    }
    expect(p.done, `stuck in block ${p.block}`).toBe(true);
  }, 120000);
});
