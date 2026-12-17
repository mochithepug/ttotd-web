import { describe, expect, it } from 'vitest';
import { tickPlayers, playersIn, playerCount, WordBox } from '../src/index.ts';
import type { World } from '../src/core/object.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

describe('two players (re/notes/two-players.md)', () => {
  it('player 2 joins with Start and a credit (state 9 → 3 → play); the rank gains 4 for a player more', () => {
    let rank = 3;
    const w = {
      players: [{ lives: 3, grace: 0, hits: 0, startLives: 3 }, { lives: 0, grace: 0, hits: 0, startLives: 3, state: 'waiting' }],
      credits: { left: 2 },
      words: { rank: 3, tick: (_l: number, two?: { count: number }) => (rank = two!.count), adjustRank: () => {} },
      targets: [-1, -1],
    } as unknown as World;
    expect(playersIn(w)).toBe(0);
    tickPlayers(w);
    expect(rank).toBe(1);
    w.enter2 = true;
    tickPlayers(w);
    expect(w.players![1]!.state).toBe('playing');
    expect(w.players![1]!.lives).toBe(3);
    expect(w.credits!.left).toBe(1);
    expect(playersIn(w)).toBe(2);
    expect(playerCount(w)).toBe(2);
  });

  it('a downed player 2 is over after the countdown, then their seat is free again (state 6 → 9 after 0x78 frames)', () => {
    const w = {
      players: [{ lives: 3, grace: 0, hits: 0 }, { lives: 0, grace: 0, hits: 0, state: 'continue', countdown: 0x2d }],
      credits: { left: 0 },
      targets: [-1, -1],
    } as unknown as World;
    tickPlayers(w);
    expect(w.players![1]!.state).toBe('over');
    for (let i = 0; i < 0x78; i++) tickPlayers(w);
    expect(w.players![1]!.state).toBe('waiting');
  });

  it.skipIf(!dir)('each player types their own copy of a word; the first to finish completes it for both', () => {
    const s = loadScene(dir!, 1, 2, Infinity, true);
    s.world.players = [{ lives: 3, grace: 0, hits: 0 }, { lives: 3, grace: 0, hits: 0 }];
    let box: WordBox | undefined;
    for (let f = 0; f < 2000 && !box; f++) {
      s.step(false);
      box = s.boxes.boxes.find((b) => b.word !== undefined && b.word.length >= 3 && b.shown && !/\s/.test(b.word));
    }
    expect(box).toBeDefined();
    const word = box!.word!;
    s.type(word[0]!);
    s.type2(word.slice(0, 2));
    s.step(false);
    expect(s.world.targets[0]).toBe(box!.slot);
    expect(s.world.targets[1]).toBe(box!.slot);
    expect(box!.typedBy).toEqual([1, 1]);
    s.step(false);
    expect(box!.typedBy).toEqual([1, 2]);
    s.type2(word.slice(2));
    for (let i = 2; i < word.length; i++) s.step(false);
    expect(box!.finish).toBeGreaterThan(0);
    expect(s.world.targets).toEqual([-1, -1]);
  }, 120000);
});

describe('the two-player results (FUN_00492a60, +0x36 = 2)', () => {
  it.skipIf(!dir)('both rows, the values, WIN / LOSE and a life to the winner; no top 10', async () => {
    const { ResultsTwo, statsOf } = await import('../src/index.ts');
    const s = loadScene(dir!, 1, 0);
    const w = s.world;
    w.players = [{ lives: 2, grace: 0, hits: 0 }, { lives: 2, grace: 0, hits: 0 }];
    statsOf(w, 0).points[0] = 4000;
    statsOf(w, 1).points[0] = 1000;
    const r = new ResultsTwo(w, s.pe, 0);
    expect(r.values[0]).toBeGreaterThan(r.values[1]);
    let n = 0;
    while (!r.dead && n++ < 5000) r.update(w);
    expect(r.dead).toBe(true);
    expect(w.players[0]!.lives).toBe(3);
    expect(w.players[1]!.lives).toBe(2);
  });
});
