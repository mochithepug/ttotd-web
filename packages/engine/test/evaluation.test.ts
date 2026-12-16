import { describe, expect, it } from 'vitest';
import { addRankTotals, evaluate, newRun, speedClass, wordDifficulty } from '../src/core/stats.ts';

describe('final evaluation (FUN_0047e450)', () => {
  it('grades a strong run 0 and totals its two best chapters', () => {
    const run = newRun();
    Object.assign(run, { words: 20, keys: 100, correct: 100, reactSum: 500, reactCount: 10, civiliansSaved: 10, civiliansSeen: 8, rankBase: 100, rankScore: 95, typeKeys: 1000, typeFrames: 100 });
    for (const c of run.chapters) Object.assign(c, { status: 1, place: 1, value: 1000 });
    const r = evaluate(run, 0, 0);
    expect(r.grades).toEqual([0, 0, 0, 0, 0]);
    expect(r.speed).toBe(999);
    // (35 + 28) · 0.1 · 1000 · 500 · 1.2 · Π(@00508448[i] · 0.1 · 20 · 0.1) · 0.0001 ≈ 25946
    expect(Math.abs(r.total - 25946)).toBeLessThanOrEqual(1);
  });

  it('adds 3 to every grade with fewer than 5 ranked words, at most 4', () => {
    const run = newRun();
    Object.assign(run, { words: 2, keys: 100, correct: 99 });
    const r = evaluate(run, 0, 0);
    expect(r.grades[1]).toBe(3); // 99 % → 0, + 3
    expect(r.grades.every((g) => g >= 3 && g <= 4)).toBe(true);
    expect(r.total).toBe(100); // nothing cleared: the floor
  });

  it('scores word difficulty and rank totals as FUN_00485030 / FUN_004850e0', () => {
    expect(wordDifficulty('ab12345')).toBe(4); // digits capped at 4
    expect(wordDifficulty('why?')).toBe(1 + 3); // W 1, ? 3
    const run = newRun();
    addRankTotals(run, 0, 2);
    expect([run.rankBase, run.rankScore]).toEqual([10, 10]); // 2 · 5, 2 · (4 + 1)
    run.missed = true;
    addRankTotals(run, 4, 1);
    expect([run.rankBase, run.rankScore]).toEqual([15, 11]);
    addRankTotals(run, 5, 3); // rank 5: not counted
    expect(run.rankBase).toBe(15);
  });

  it('maps the speed number to its class (FUN_0040a9d0)', () => {
    expect(speedClass(30)).toBe(0);
    expect(speedClass(25)).toBe(0x11);
    expect(speedClass(6)).toBe(0x40);
    expect(speedClass(0)).toBe(0x52);
  });
});
