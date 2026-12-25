import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeWordList, PeImage } from '@ttotd/formats';
import { CrtRand } from '../src/core/rand.ts';
import { WordDeck } from '../src/core/words.ts';
import { fitToScreen } from '../src/objects/wordbox.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;
const open = (stageIndex = 0) => {
  const deck = new WordDeck(new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe')))), (name) => {
    const f = join(dir!, 'word', name);
    return existsSync(f) ? decodeWordList(new Uint8Array(readFileSync(f))) : undefined;
  }, new CrtRand(1), stageIndex);
  return deck;
};
const level = (d: WordDeck, budget: number, rank: number, group = 0) => {
  d.rank = rank;
  d.setup(group, budget);
  return d.level;
};

describe('the word level (FUN_004b16b0, FUN_004aea10)', () => {
  it.skipIf(!dir)("the difficulty: 60 % / 80 % of the budget on Very Easy / Easy, Normal's words on Hard and Very Hard", () => {
    const at = (difficulty: number) => {
      const d = open();
      d.scale = d.difficultyScale(difficulty);
      return [25, 100, 150, 600].map((b) => level(d, b, 4));
    };
    expect(at(0)).toEqual([0, 1, 1, 3]);
    expect(at(1)).toEqual([0, 1, 1, 4]);
    expect(at(2)).toEqual([0, 1, 2, 5]);
    expect(at(3)).toEqual(at(2));
    expect(at(4)).toEqual(at(2));
    // Drill mode and the lessons: no difficulty
    expect(open(7).difficultyScale(0)).toBe(0.1);
  });

  it.skipIf(!dir)("Stage 1's first set-up (budget 25) gives two letters at the starting rank on every difficulty", () => {
    for (let k = 0; k < 5; k++) {
      const d = open();
      d.scale = d.difficultyScale(k);
      expect(level(d, 25, 1)).toBe(0);
      expect(d.pick(0, 1, 100)!.entry.text).toHaveLength(2);
    }
  });

  it.skipIf(!dir)("a boss's fight (op 0x2f): the level stays within 20 of the budget's own, and so on after it", () => {
    const d = open(4);
    const free = level(d, 700, 15);
    d.op2f = true;
    expect(level(d, 700, 15)).toBe(9); // (70 + 20 + 5) / 10
    expect(free).toBeGreaterThan(9);
    expect(level(d, 700, 0)).toBe(5);
    d.op2f = false;
    expect(level(d, 700, 15)).toBe(9);
    d.putClamp([2000, 0]); // event op 0x68
    expect(level(d, 700, 15)).toBe(free);
  });

  it.skipIf(!dir)('FUN_00437c60: read above 12 in Stage 1 (14 in Stage 2) the rank itself comes down; not in Boss mode', () => {
    const d = open(0);
    d.rank = 15;
    expect(d.effectiveRank).toBe(12);
    d.adjustRank(-2);
    d.tick();
    expect(d.rank).toBe(10);
    const b = open(0);
    b.bossMode = true;
    b.rank = 15;
    expect(b.effectiveRank).toBe(15);
  });

  it.skipIf(!dir)("FUN_00451ff0: a player leaving (rank − 4) starts the rank's 30 seconds again", () => {
    const d = open(3);
    d.rank = 6;
    const two = (count: number) => ({ set: 2, lives2: 1, count });
    for (let i = 0; i < 1000; i++) d.tick(1, two(2));
    d.tick(1, two(1));
    expect(d.rank).toBe(2);
    for (let i = 0; i < 1799; i++) d.tick(1, two(1));
    expect(d.rank).toBe(2);
    d.tick(1, two(1));
    expect(d.rank).toBe(3);
  });

  it.skipIf(!dir)("a list in order: its first key is not kept from other boxes, but Stage 4's block 1 passes over a taken one", () => {
    const run = (block: number) => {
      const d = open(3);
      d.setup(0, 600);
      d.ordered = 0;
      const first = d.fileEntry(0)!.text;
      d.slots[5] = first[0]!.toUpperCase();
      return { same: d.pick(0, 1, 100, 0, false, block)!.entry.text === first, slot: d.slots[0] };
    };
    expect(run(2)).toEqual({ same: true, slot: '' });
    expect(run(1).same).toBe(false);
  });

  it.skipIf(!dir)("Stage 1's fight: op 0x2f saves the rank, and the stage's end puts it back for the next chapter (FUN_0044e980)", () => {
    const s = loadScene(dir!, 1, 14, 0);
    const deck = s.world.words!;
    let seen = false;
    for (let i = 0; i < 4000 && !seen; i++) {
      s.step();
      seen = s.player.op2f === 1;
    }
    expect(seen).toBe(true);
    expect(deck.op2f).toBe(true);
    expect(deck.savedRank).toBe(1);
    deck.rank = 5; // (moved in the fight)
    s.player.done = true;
    s.step();
    expect(deck.rank).toBe(1);
  });
});

describe('the word size (Options, FUN_004affd0)', () => {
  it('Large: some 20 % bigger at every depth; a word over 23 characters is centred (Normal: over 25)', () => {
    const size = (z: number, large: boolean) => {
      const p = { x: 0, y: 0, z, s: 1 };
      fitToScreen(p, 4, 576, 0, large);
      return p.s / -p.z;
    };
    for (const z of [-12, -20, -40, -80, -200]) {
      expect(size(z, true) / size(z, false)).toBeGreaterThan(1.17);
      expect(size(z, true) / size(z, false)).toBeLessThan(1.23);
    }
    const x = (large: boolean) => {
      const p = { x: 30, y: 0, z: -30, s: 1 };
      fitToScreen(p, 24, 576, 0, large);
      return p.x;
    };
    expect(x(true)).toBe(0);
    expect(x(false)).not.toBe(0);
  });
});
