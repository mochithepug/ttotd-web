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

/** FUN_00484ed0: the player's score — category 0 by the difficulty, the others, the rescues · 150, the accuracy bonus. */
export function liveScore(s: PlayerStats, rescues: number, difficulty = 2): number {
  let v = Math.trunc((DIFFICULTY_PERCENT[difficulty]! * s.points[0]!) / 100);
  for (let c = 1; c < 6; c++) v += s.points[c]!;
  return v + accuracyBonus(s) + rescues * 0x96;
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

/**
 * A chapter's entry in the run (player block +0x184 + 8 · stage, FUN_00493510 after the stage's results): status 1
 * played through (2: the game ended there), +1 the results' place, +2 the result value (u16).
 */
export interface ChapterEntry {
  status: number;
  place: number;
  value: number;
}

/**
 * The run's statistics (the player block's fields that last from the game's start, FUN_00483e50, to the final
 * evaluation, FUN_0047e450 — re/notes/final-evaluation.md). The port keeps them across Arcade's chapters; the stage's
 * own PlayerStats are added at its end (FUN_00484f40).
 */
export interface RunStats {
  /** +0x150 ranked words, +0x158 / +0x15c the speed counters, +0x160 / +0x164 keys / correct keys. */
  words: number;
  typeFrames: number;
  typeKeys: number;
  keys: number;
  correct: number;
  /** +0x16c / +0x170 the reaction frames and count (the exe adds them as they come; here at the stage's end). */
  reactSum: number;
  reactCount: number;
  /** +0x154 hits taken, +0x174 by an attacker with word flag 0x10, +0x17a by one that was not the target. */
  hits: number;
  hitsFlagged: number;
  hitsOther: number;
  /** +0x176 / +0x178: scenery words (flag 0x400000) shown / typed. */
  sceneryShown: number;
  sceneryTyped: number;
  /** +0x17c / +0x180: FUN_004850e0's difficulty-weighted ranks. */
  rankBase: number;
  rankScore: number;
  /** +0x14e: the current word was mistyped. */
  missed: boolean;
  /** DAT_00a3e7ac / DAT_00a110b8: civilians saved / seen (reset at the game's start, FUN_004515a0). */
  civiliansSaved: number;
  civiliansSeen: number;
  chapters: ChapterEntry[];
  /** FUN_00484ed0 at the ending: Stage 6's points carry into it (the ending's state 7 resets nothing). */
  endScore?: number;
  /** DAT_00a3e760: 0 Arcade, 1 Original. */
  mode?: number;
  /** DAT_00a143c4 (Original mode): a continue was taken in the run (FUN_00483690; cleared at its start). */
  continued?: boolean;
}

export function newRun(): RunStats {
  return {
    words: 0, typeFrames: 0, typeKeys: 0, keys: 0, correct: 0, reactSum: 0, reactCount: 0, hits: 0, hitsFlagged: 0, hitsOther: 0,
    sceneryShown: 0, sceneryTyped: 0, rankBase: 0, rankScore: 0, missed: false, civiliansSaved: 0, civiliansSeen: 0,
    chapters: Array.from({ length: 6 }, () => ({ status: 0, place: 0, value: 0 })),
  };
}

/** FUN_00484f40 (+ FUN_0040a8b0) at a stage's end: its counters into the run. */
export function rollUp(run: RunStats, s: PlayerStats) {
  run.words += s.counts[0] ?? 0;
  run.keys += s.keys;
  run.correct += s.correct;
  run.typeFrames += s.typeFrames;
  run.typeKeys += s.typeKeys;
  run.reactSum += s.reactSum;
  run.reactCount += s.reactCount;
}

/** FUN_00485030: a finished word's difficulty — 2 a digit (at most 4) plus @00518204 for the characters @005181f4. */
export function wordDifficulty(word: string): number {
  const special = "\\.,?!_%[]'QWPZXV", weight = [2, 2, 2, 3, 3, 3, 3, 2, 2, 3, 1, 1, 1, 1, 1, 1];
  let digits = 0, extra = 0;
  for (const ch of word) {
    const c = ch.toUpperCase();
    if (c >= '0' && c <= '9') digits += 2;
    else {
      const i = special.indexOf(c);
      if (i >= 0) extra += weight[i]!;
    }
  }
  return (Math.min(4, digits) + extra) & 0xff;
}

/** FUN_004850e0(p, rank): rank 0–4 of a word of difficulty d — +0x17c += 5d, +0x180 += d · ({4, 3, 2, 1, 1}[rank] + no miss). */
export function addRankTotals(run: RunStats, rank: number, d: number) {
  if (rank >= 5) return;
  run.rankBase += d * 5;
  run.rankScore += d * ([4, 3, 2, 1, 1][rank]! + (run.missed ? 0 : 1));
}

/** The final evaluation's record (FUN_0047e450: DAT_00818a68 + p · 0x48; ranking table 4's entries). */
export interface EvaluationRecord {
  /** +0 DAT_00a3e760 ≠ 0 (not Arcade), +1 the player. */
  mode: number;
  player: number;
  /** +2 the typing speed number 0…999. */
  speed: number;
  /** +3…+7: speed, accuracy, reaction, rescues, hard words — 0 best … 4. */
  grades: number[];
  /** +8 the name (5). */
  name: string;
  /** +0x14. */
  total: number;
  /** +0x18: the six chapters. */
  chapters: ChapterEntry[];
}

/** FUN_0040a9d0: the speed number's class (high nibble the letter 1 best … 5, low nibble a mark). */
export function speedClass(s: number): number {
  if (s < 0) return 0x52;
  if (s > 999 || s > 0x1a) return 0;
  const steps: [number, number][] = [[0x18, 0x11], [0x16, 0x10], [0x14, 0x12], [0x12, 0x21], [0x10, 0x20], [0xe, 0x22], [0xc, 0x31], [10, 0x30], [8, 0x32], [6, 0x41], [5, 0x40], [4, 0x42], [3, 0x51], [2, 0x50]];
  for (const [over, c] of steps) if (s > over) return c;
  return 0x52;
}

/**
 * FUN_0047e450 for one player: the grades and the total (re/notes/final-evaluation.md). `liveValue` is FUN_00484ed0 —
 * the current stage's result value — for a chapter the game ended in (status 2).
 */
export function evaluate(run: RunStats, player: number, liveValue: number, mode = 0, bonus = false): EvaluationRecord {
  const f32 = Math.fround;
  const cleared = run.chapters.filter((c) => c.status === 1).length;
  const adj = (g: number) => Math.min(4, g + (run.words < 5 ? 3 : run.words < 10 ? 2 : run.words < 15 ? 1 : 0));
  // FUN_0040a990: keys / (frames / 36000) / 4.7, × 0.0222 — 0…999
  const ratio = run.typeFrames && run.typeKeys ? Math.trunc(f32(f32(run.typeKeys / f32(run.typeFrames * f32(2.7777778e-5))) / f32(4.7))) : 0;
  const speed = Math.max(0, Math.min(999, Math.trunc(f32(ratio * f32(0.022222223)))));
  let a = speedClass(speed) >> 4;
  if (a > 0) a--;
  const pct = (n: number, d: number) => (d ? Math.trunc((n * 100) / d) : -1);
  const acc = pct(run.correct, run.keys);
  const b = acc < 0 ? 4 : acc >= 98 ? 0 : acc >= 95 ? 1 : acc >= 90 ? 2 : acc >= 80 ? 3 : 4;
  let c = 4;
  if (run.reactCount) {
    const r = Math.trunc(run.reactSum / run.reactCount);
    c = r < 61 ? 0 : r < 91 ? 1 : r < 121 ? 2 : r <= 150 ? 3 : 4;
    if (cleared * 2 <= run.hitsFlagged) c++;
  }
  let d = run.civiliansSeen > 0 ? Math.trunc((run.civiliansSaved * 100) / run.civiliansSeen) : 0;
  if (run.sceneryShown) d = Math.trunc(f32(f32(Math.trunc((run.sceneryTyped * 100) / run.sceneryShown) * f32(1.2)) + d));
  if (run.hitsOther) d += Math.trunc((run.hitsOther * -5) / Math.max(1, cleared));
  const dg = d >= 120 ? 0 : d >= 100 ? 1 : d >= 70 ? 2 : d >= 50 ? 3 : 4;
  const e = pct(run.rankScore, run.rankBase);
  const eg = e < 0 ? 4 : e >= 91 ? 0 : e >= 81 ? 1 : e >= 61 ? 2 : e >= 41 ? 3 : 4;
  const grades = [a, b, c, dg, eg].map(adj);
  // the total: the two best chapters (@00508438 weights × 500), × 1.2 with two or more cleared, the bonus; then the grades
  const weights = [10, 13, 18, 22, 28, 35];
  const v = run.chapters.map((ch, i) => Math.trunc(f32(f32(f32(weights[i]! * f32(0.1)) * (ch.status === 1 ? ch.value : ch.status === 2 ? liveValue : 0)) * 500)));
  v.push(0);
  let best = 6;
  for (let i = 0; i < 6; i++) if (v[best]! <= v[i]!) best = i;
  let second = 6;
  for (let i = 0; i < 6; i++) if (i !== best && v[second]! <= v[i]!) second = i;
  let t = v[best]! + v[second]!;
  if (cleared > 1) t *= 1.2000000476837158;
  if (bonus) t += 2000000;
  const gw = [15, 13, 11, 10, 10], byGrade = [20, 15, 10, 8, 6];
  for (let i = 0; i < 5; i++) t = gw[i]! * f32(0.1) * byGrade[grades[i]!]! * f32(0.1) * t;
  const scaled = t * 0.0001;
  const total = scaled < 100 ? 100 : scaled >= 1e8 ? 99999999 : Math.trunc(scaled);
  return { mode, player, speed, grades, name: '', total, chapters: run.chapters.map((ch) => ({ ...ch })) };
}
