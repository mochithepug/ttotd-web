import { describe, expect, it } from 'vitest';
import { TypingHud } from '../src/objects/typing-hud.ts';
import type { World } from '../src/core/object.ts';

const world = (lives = 3) => ({ projScale: 640, frame: 0, hud: { mode: 2, bars: 0 }, players: [{ lives, grace: 0, hits: 0 }], words: { rank: 1 } }) as unknown as World;

describe('typing HUD (FUN_0040aa90, FUN_004b3b30, FUN_004ad520, FUN_004adb50)', () => {
  it('ranks a word by frames / (value · 0.01)', () => {
    const h = new TypingHud(), w = world();
    // value 14 → base 0.14: 27 frames → 192.9 (A), 28 → 200 (B), 53 → 378.6 (D), 54 → 385.7 (E)
    for (const [frames, rank] of [[27, 0], [28, 1], [36, 1], [37, 2], [53, 3], [54, 4]] as const) {
      h.rankWord(w, [0, 0, -30], 2, 14, frames, false);
      expect(h.popups.at(-1)!.rank, `${frames} frames`).toBe(rank);
    }
    h.rankWord(w, [0, 0, -30], 1, 14, 5, false);
    expect(h.popups.at(-1)!.rank).toBe(5); // one character: no rank
  });

  it('raises the game rank at 100 rank points (40 30 20 20 20)', () => {
    const h = new TypingHud(), w = world();
    h.rankWord(w, [0, 0, -30], 2, 14, 10, false); // A: 40
    h.rankWord(w, [0, 0, -30], 2, 14, 10, false); // 80
    expect(w.words!.rank).toBe(1);
    h.rankWord(w, [0, 0, -30], 2, 14, 30, false); // B: 110 → rank + 1, points 0
    expect(w.words!.rank).toBe(2);
  });

  it('counts perfect words, breaks on a wrong key, gives a life past the gauge threshold', () => {
    const h = new TypingHud(), w = world(3);
    let sum = 0;
    for (let n = 1; sum + n <= 400; n++) {
      h.wordFinished(false, false);
      h.update(w);
      sum += n;
    }
    expect(h.perfect).toBe(27); // 1 + … + 27 = 378
    expect(w.players![0]!.lives).toBe(3);
    h.wordFinished(false, false); // + 28 → 406 > 400
    h.update(w);
    expect(w.players![0]!.lives).toBe(4);
    h.miss();
    expect(h.perfect).toBe(0);
    h.wordFinished(true, false); // finished after a wrong key: stays 0
    expect(h.perfect).toBe(0);
  });
});
