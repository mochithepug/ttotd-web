import { describe, expect, it } from 'vitest';
import { accuracy, accuracyBonus, addLife, addPoints, newStats, resultValue, statsOf, wordFinishedPoints, wordPoints } from '../src/core/stats.ts';
import type { World } from '../src/core/object.ts';

describe('play statistics (core/stats.ts)', () => {
  it('FUN_00484cb0: word points by the word value', () => {
    expect([0x14, 0x15, 0x1e, 0x1f, 0x32, 0x33, 0x46, 0x47, 0x64, 0x65, 0x78, 0x79, 0x96, 0x97].map(wordPoints)).toEqual([
      10, 12, 12, 15, 15, 17, 17, 20, 20, 25, 25, 30, 30, 35,
    ]);
  });

  it('FUN_0040aa90 → FUN_00484d10: word points in category 0, the rank bonus (A 35 … E 5) in category rank + 1', () => {
    const s = newStats();
    wordFinishedPoints(s, 0x40, 0, 0); // 17 + A 35
    wordFinishedPoints(s, 0x10, 4, 0); // 10 + E 5
    wordFinishedPoints(s, 0x10, 5, 0); // no rank: 10 + 0 (category 6 → 0)
    wordFinishedPoints(s, 0x40, 0, 0x10); // flag 0x10: 10
    wordFinishedPoints(s, 0x40, 0, 0x8000000); // nothing
    expect(s.points).toEqual([17 + 10 + 10 + 10, 35, 0, 0, 0, 5]);
    expect(s.counts).toEqual([2, 1, 0, 0, 0, 1]);
  });

  it('FUN_00484c40: a penalty takes the category down to 0 at most', () => {
    const s = newStats();
    addPoints(s, 100);
    addPoints(s, -150);
    expect(s.points[0]).toBe(0);
    expect(s.total).toBe(0);
  });

  it('FUN_00484dc0 / FUN_00484e00: accuracy and its bonus', () => {
    const s = newStats();
    expect(accuracy(s)).toBe(0);
    const at = (correct: number) => {
      s.keys = 100;
      s.correct = correct;
      return accuracyBonus(s);
    };
    expect([80, 81, 85, 86, 90, 91, 93, 94, 95, 96, 97, 98, 99, 100].map(at)).toEqual([
      0, 100, 100, 200, 200, 300, 300, 400, 400, 600, 600, 800, 800, 1200,
    ]);
  });

  it('FUN_004929f0: the result — category 0 at 100 %, ranks, rescues × 150, the accuracy bonus; at most 9999', () => {
    const s = newStats();
    addPoints(s, 1000);
    addPoints(s, 35, 1);
    s.keys = 10;
    s.correct = 10;
    expect(resultValue(s, 2)).toBe(1000 + 35 + 300 + 1200);
    expect(resultValue(s, 2, 0)).toBe(600 + 35 + 300 + 1200); // difficulty 0: 60 %
    addPoints(s, 9000);
    expect(resultValue(s, 2)).toBe(9999);
  });

  it('FUN_00484aa0: a life up to 5, else +150 points', () => {
    const w = { players: [{ lives: 4 }] } as unknown as World;
    expect(addLife(w)).toBe(true);
    expect(addLife(w)).toBe(false);
    expect(w.players![0]!.lives).toBe(5);
    expect(statsOf(w).points[0]).toBe(150);
  });
});
