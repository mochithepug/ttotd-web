/**
 * A player's play statistics (the block at DAT_00a143c0 + p · 0x208) and the stage result value the results screen
 * shows (FUN_004929f0). Typing mode keeps no points score of its own: FUN_00484b00(p, n) only counts when n is 1.
 *   FUN_00484c40(p, points, category): points[category] += points (a negative amount at most down to 0), category > 5
 *     → 0; for categories 1–5 also counts[category] + 1 and counts[0] + 1; total += points.
 *   Categories: 0 everything (word points, bonuses, penalties); 1–5 the word ranks A–E (FUN_00484d10's rank bonus).
 *   Keys (FUN_004b32f0 → FUN_00484d80): every key the targeted word takes; correct ones (result 0x40 / 0x80 →
 *     FUN_00484da0). Accuracy FUN_00484dc0 = correct · 100 / keys (0 with no keys).
 *   Result FUN_004929f0: points[0] · "<Pdnx"[difficulty DAT_00a3c1e0] / 100 (60 / 80 / 100 / 110 / 120 %; the default
 *     setting 2 → 100) + points[1..5] + rescues (DAT_00a3b380[stage]) · 150 + the accuracy bonus FUN_00484e00; at
 *     most 9999.
 */

import type { World } from './object.ts';

export interface PlayerStats {
  /** +0x12a: points per category (u16). */
  points: number[];
  /** +0x136: counts — [0] all ranked words, [1..5] words of rank A–E. */
  counts: number[];
  /** +0x148: the running total. */
  total: number;
  /** +0x142: keys the targeted word took. */
  keys: number;
  /** +0x144: of them correct. */
  correct: number;
  /** +0x26 (DAT_00a143e6): hits landed on enemies — FUN_00436890 counts every part hit (Drill mode's scores). */
  shots: number;
  /**
   * DAT_005f17dc: per key code (the word's character, upper-cased here) the frames it was waited on plus 20 per miss
   * (FUN_00402220 from the English matcher FUN_004013b0; spaces not counted; at most 0xffff). FUN_00402260 reads the
   * five largest (Drill mode's worst keys).
   */
  keyTime: Map<string, number>;
  /** +0x168 / +0x16c / +0x170: a word's appearance frame (0 none), the frames to its first key summed, the count. */
  reactStart: number;
  reactSum: number;
  reactCount: number;
  /** DAT_005f1be4 / DAT_005f1bdc (→ +0x158 / +0x15c, FUN_0040a8b0): finished words' typing frames and keys − 1. */
  typeFrames: number;
  typeKeys: number;
  /** DAT_00839c98 / DAT_00839c9c: words that appeared (FUN_004b1ef0) and words finished (FUN_004b32f0). */
  wordsPicked: number;
  wordsDone: number;
}

export function newStats(): PlayerStats {
  return {
    points: [0, 0, 0, 0, 0, 0], counts: [0, 0, 0, 0, 0, 0], total: 0, keys: 0, correct: 0, shots: 0,
    keyTime: new Map(), reactStart: 0, reactSum: 0, reactCount: 0, typeFrames: 0, typeKeys: 0, wordsPicked: 0, wordsDone: 0,
  };
}

/** FUN_00402220: `n` more for key `c` (not a space). */
export function addKeyTime(s: PlayerStats, c: string | undefined, n: number) {
  if (c === undefined || c === ' ') return;
  const k = c.toUpperCase();
  s.keyTime.set(k, Math.min(0xffff, (s.keyTime.get(k) ?? 0) + n));
}

/** FUN_00402260: the five keys waited on most (largest first; equal ones by key code), each {key, count}. */
export function worstKeys(s: PlayerStats): { key: string; count: number }[] {
  return [...s.keyTime.entries()]
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].charCodeAt(0) - b[0].charCodeAt(0))
    .slice(0, 5)
    .map(([key, count]) => ({ key, count }));
}

/** FUN_00484c40. */
export function addPoints(s: PlayerStats, points: number, category = 0) {
  const c = category > 5 ? 0 : category;
  let n = points;
  if (n < 0 && s.points[c]! < -n) n = -s.points[c]!;
  s.points[c] = (s.points[c]! + n) & 0xffff;
  if (c > 0) {
    s.counts[c]!++;
    s.counts[0]!++;
  }
  s.total += n;
}

/** FUN_00484cb0: a finished word's points by its value (word record +0x9e). */
export function wordPoints(value: number): number {
  if (value < 0x15) return 10;
  if (value < 0x1f) return 12;
  if (value < 0x33) return 15;
  if (value < 0x47) return 17;
  if (value < 0x65) return 20;
  if (value < 0x79) return 25;
  return value > 0x96 ? 0x23 : 0x1e;
}

/** @005b98f7[rank + 1]: the rank bonus (A 35, B 20, C 15, D 10, E 5; no rank 0). */
const RANK_BONUS = [0, 35, 20, 15, 10, 5, 0];

/**
 * FUN_0040aa90 → FUN_00484d10(p, value, rank + 1) for a finished word (rank 0–4 = A–E, 5 = none): the word's points
 * (category 0) and the rank bonus (category rank + 1; none → 0). Word flag 0x10: 10 points instead; flag 0x8000000:
 * nothing.
 */
export function wordFinishedPoints(s: PlayerStats, value: number, rank: number, wordFlags: number) {
  if (wordFlags & 0x8000000) return;
  if (wordFlags & 0x10) {
    addPoints(s, 10);
    return;
  }
  addPoints(s, wordPoints(value));
  addPoints(s, RANK_BONUS[rank + 1] ?? 0, rank + 1);
}

/** FUN_00484dc0: the accuracy, in percent. */
export function accuracy(s: PlayerStats): number {
  return s.keys === 0 ? 0 : Math.trunc((s.correct * 100) / s.keys);
}

/** FUN_00484e00: the accuracy bonus. */
export function accuracyBonus(s: PlayerStats): number {
  const a = accuracy(s);
  if (a < 0x56) return a < 0x51 ? 0 : 100;
  if (a < 0x5b) return 200;
  if (a < 0x5e) return 300;
  if (a < 0x60) return 400;
  if (a < 0x62) return 600;
  return a > 99 ? 1200 : 800;
}

/** "<Pdnx" @ FUN_00484e70: category 0's percentage by the difficulty setting (DAT_00a3c1e0). */
const DIFFICULTY_PERCENT = [60, 80, 100, 110, 120];

/** FUN_004929f0: the stage's result value (0–9999). */
export function resultValue(s: PlayerStats, rescues: number, difficulty = 2): number {
  let v = Math.trunc((DIFFICULTY_PERCENT[difficulty]! * s.points[0]!) / 100);
  for (let c = 1; c < 6; c++) v += s.points[c]!;
  v = (rescues * 0x96 + v) & 0xffff;
  v = (v + accuracyBonus(s)) & 0xffff;
  return Math.min(v, 9999);
}

/** Player p's statistics (made on first use). */
export function statsOf(w: World, p = 0): PlayerStats {
  const all = (w.stats ??= []);
  return (all[p] ??= newStats());
}

/**
 * FUN_00484aa0: a life for player p up to DAT_00a11340 (5); at the limit +150 points instead (FUN_00484c40(p, 0x96);
 * the FUN_00484b00(p, 300) beside it counts nothing). True when a life was added.
 */
export function addLife(w: World, p = 0): boolean {
  const pl = w.players?.[p];
  if (pl && pl.lives < 5) {
    pl.lives++;
    return true;
  }
  addPoints(statsOf(w, p), 0x96);
  return false;
}
