import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PeImage } from '@ttotd/formats';
import { awardPieces, piecesHeld, type PieceStore } from '../src/objects/puzzle-pieces.ts';
import { insertScore, scorePlace, textColumn } from '../src/objects/score-entry.ts';
import type { ScoreRecord } from '../src/objects/rankings.ts';

const dir = process.env.TTOTD_DIR;
const rec = (score: number): ScoreRecord => ({ score, player: 0, speed: 0, date: [2026, 1, 1], texts: ['', '', ''], digits: '' });

describe('score tables (FUN_00484b80 / FUN_00489d20)', () => {
  it('a score takes the first place whose record is below it; it goes in there, the last drops out', () => {
    const list = [rec(900), rec(500), rec(100)];
    expect(scorePlace(list, 600)).toBe(1);
    expect(scorePlace(list, 0)).toBe(-1);
    expect(scorePlace(Array.from({ length: 8 }, () => rec(1000)), 999)).toBe(-1);
    const out = insertScore(list, 1, rec(600));
    expect(out.map((r) => r?.score)).toEqual([900, 600, 500, 100, undefined, undefined, undefined, undefined]);
  });

  it('a comment line break moves on to the next multiple of 15 (FUN_004a1ca0)', () => {
    expect(textColumn('ab\ncd', 5)).toBe(17);
    expect(textColumn('abc', 3)).toBe(3);
  });
});

describe.skipIf(!dir || !existsSync(join(dir ?? '', 'Tod_e.exe')))('Original mode pieces (FUN_004a0bb0)', () => {
  it('awards the clear always and the others by the chapter thresholds, once each', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const store: PieceStore = { pieces: [0, 0, 0, 0, 0, 0], unlocks: 0, save: () => {} };
    expect(awardPieces(pe, store, { chapter: 0, value: 0, accuracy: 0, wordsA: 0, continued: true })).toBe(1);
    expect(awardPieces(pe, store, { chapter: 0, value: 9999, accuracy: 100, wordsA: 99, continued: false })).toBe(0x1e);
    expect(awardPieces(pe, store, { chapter: 0, value: 9999, accuracy: 100, wordsA: 99, continued: false })).toBe(0);
    expect(piecesHeld(store)).toBe(5);
  });
});
