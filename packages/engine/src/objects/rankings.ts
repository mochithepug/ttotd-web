/**
 * The mode select's Rankings (screen 0x11, `FUN_004a1d60`): DAT_00a3baa8 0 the set-up (`FUN_004a1f40`: music
 * 0x10000006, DAT_005e9bd0 = 1 → the menu; 2 … 7 open that book at once), 1 the menu (`FUN_004a2010`), 2 … 7 a book
 * (`FUN_004a2320`), back to the menu when it closes.
 *
 * The menu: the picture of 20 tiles 0x8a … (128 × 128, five to a row from (0, 0), z 200, top-left), the title 0xb60
 * at (344, 16) (centred across, from the top); six lines of text (FUN_004a3db0: one sprite a letter, top-left at
 * (16x + 16k, 16y), A–Z by @0058debe[c], a–z 0x7a9 + c 7 lower; red under the selection, z 0.9 then) from the table
 * @0058de78 {x, y, text} and the seventh, Exit, as sprite 0xab9 at (320, 444) centred. Up / Down (0x100010 /
 * 0x200020) move the selection, wrapping (sound 0xa9); Enter (0xc000c, sound 0x121a9) opens book 2 + i, or on Exit
 * leaves; Esc (0x20002) leaves (0x100a0, 0x500a9).
 *
 * A book (FUN_004a2320): DAT_0083945c 0 opening — 60 frames (0x36a9), pos = n / 60; 1 open — left (0x400040) turns
 * back, right (0x880088) on (0x136a9; pos = 1 + n / 60 / 2 + n / 60 back, flag 0x800, the spread changes at frame
 * 30), Esc closes (0x236a9); 2 closing, pos = 2 + n / 60 over 60 frames; 3 gone (0x336a9) → the menu. Each spread
 * shows two entries (DAT_00839468 counts them, two a turn, wrapping):
 *   2 / 3 FUN_004a2590: the score tables @00a3c8c8 (Arcade) / @00a3cdc8 (Original), 8 records of 0xa0 bytes, on book
 *     @005e9bd8 (flags 0xe / 0xd) — layout @005da710 from element @005e9be0[side] (0 / 88): the place (+0, table
 *     @005db200) and its suffix; a record with its check word (+0x9c): the date (+4 / +6 / +7), the three texts (+8,
 *     +0x26, +0x3f: 12, 12, 45 characters), two digits (+0x21 / +0x22) and the score (+0, at most 9999) — elements 0 …
 *     0x57; without one only the place. The portrait of its player (FUN_004a3450).
 *   4 FUN_004a2810: ranking table 4 (the final evaluations, 8 records), one a spread — FUN_004a2860 with its place.
 *   5 FUN_004a2bb0: the stages' top 10s @00a3d508 (5 groups) on book @005e9c08 (flags 2): per page the header
 *     @0058debc[g] at (62 / 361, 34), the picture @0058deb0[g], ten scores (4 digits at @005e9c10[side] + 5j) and
 *     names (5 at @005e9c12[side] + 5j) on layout @005e5e68 (its element 0 hidden), all drawn.
 *   6 FUN_004a2d20: Boss mode's times @00a3d828 (10 groups; the picture @0058dec8[g], negative = mirrored) on book
 *     @005e9c18 (flags 1), times (FUN_004a3320 at @005e9c20[side] + 8j) and names (@005e9c22[side] + 5j) on layout
 *     @005e8930.
 *   7 FUN_004a2ec0: the drills' records @00a3dfa8 (13) on book @005e9c28 (flags 1): header @0058df24[g], picture
 *     @0058df08[g]; layout @005e2bb8 elements @005e9c30[side] … + 9; the top 5 by the drill's kind @0058def8 (6: time
 *     at (side ? 0x1e : 0) + 0x9f + 6j; 5: time at @005e9c32[side] + 8j; else 3 digits and the unit at @005e9c34[side]
 *     + 4j on @005e3c10) and names at @005e9c36[side] + 5j; the plays (2 digits and suffix at @005e9c38[side], none:
 *     @005e3c10's @005e9c3a[side]) and the grade graph (FUN_004a3a20).
 */
import type { PeImage } from '@ttotd/formats';
import type { World } from '../core/object.ts';
import type { EvaluationRecord } from '../core/stats.ts';
import { drawBook } from './book.ts';
import { gradeGraph, layoutTime, layoutTime6, put, type DrillRecord } from './drill.ts';
import { evaluationCard, pagePortrait } from './final-evaluation.ts';
import { LayoutPainter } from './layout-painter.ts';
import type { HighScore } from './name-entry.ts';

const f32 = Math.fround;
const D1 = 0x005db200, D2 = 0x005daf70, BIG = 0x005d41f0;

/** A score table record (0xa0 bytes; FUN_00489d20 makes them at the game's end). */
export interface ScoreRecord {
  /** +0 (FUN_00484ed0), +1 the player, +3 the speed class (FUN_0040a9d0). */
  score: number;
  player: number;
  speed: number;
  /** +4 / +6 / +7 (FUN_004b8890). */
  date: [number, number, number];
  /** +8, +0x26, +0x3f (12, 12, 45 characters) and +0x21 / +0x22 (two digit characters). */
  texts: [string, string, string];
  digits: string;
}

/** What the books show (the save's tables; local storage in the web app). */
export interface RankingData {
  scores(original: boolean): (ScoreRecord | undefined)[];
  evaluations(): EvaluationRecord[];
  /** The stage's top 10 (stage index 0 … 4). */
  stageTop(stage: number): HighScore[];
  /** Boss mode's times per boss (10 groups of 10) — {time in 1/60 s, name}. */
  bossTimes(group: number): { time: number; name: string }[];
  drills(): DrillRecord[];
}

export interface RankingsInput {
  up?: boolean;
  down?: boolean;
  left?: boolean;
  right?: boolean;
  enter?: boolean;
  esc?: boolean;
}

export class RankingsScreen {
  /** DAT_00a3baa8: 1 the menu, 2 … 7 a book. */
  state = 1;
  /** DAT_00839460: the menu's selection. */
  selection = 0;
  /** The screen is left (FUN_00472210). */
  done = false;
  private phase = 0;
  private n = 0;
  private page = 0;
  private readonly pe: PeImage;
  private readonly L: LayoutPainter;
  private readonly data: RankingData;

  constructor(pe: PeImage, data: RankingData) {
    this.pe = pe;
    this.data = data;
    this.L = new LayoutPainter(pe);
  }

  /** FUN_004a22b0(n, 1): open book n (2 … 7) at once, as Drill mode's exit card does with 7. */
  openBook(n: number) {
    this.state = n;
    this.phase = this.n = this.page = 0;
  }

  /** One frame: `w` takes the sprites (sprites2d) and the book (viewItems). */
  step(w: World, input: RankingsInput) {
    w.sprites2d = [];
    w.viewItems = { items: [], light: 1 };
    if (this.state === 1) this.menu(w, input);
    else if (this.book(w, input)) {
      this.state = 1;
      this.phase = 0;
      this.n = 0;
    }
  }

  /** FUN_004a2010. */
  private menu(w: World, input: RankingsInput) {
    const pe = this.pe;
    for (let k = 0; k < 20; k++) put(w, 0x8a + k, (k % 5) * 128, Math.trunc(k / 5) * 128, 200, 1, 1, 1, 0);
    put(w, 0xb60, 344, 16, 1, 1, 1, 1, 6);
    for (let i = 0; i < 7; i++) {
      const e = 0x0058de78 + i * 8, x = (pe.u8(e) << 24) >> 24, y = (pe.u8(e + 1) << 24) >> 24;
      const red: [number, number, number] | undefined = this.selection === i ? [1, 0, 0] : undefined;
      if (i === 6) {
        put(w, 0xab9, 320, y * 16 - 4, 1, 1, 1, 1, 10, red ?? [1, 1, 1]);
        continue;
      }
      // FUN_004a3db0(x, y, text, 0x81 / 0x191): a letter a sprite, 16 apart
      const text = pe.cstr(pe.u32(e + 4));
      const z = this.selection === i ? f32(0.9) : 1;
      for (let k = 0; k < text.length; k++) {
        const c = text.charCodeAt(k), px = (x + k) * 16;
        if (c >= 0x41 && c <= 0x5a) put(w, pe.i16(0x0058debe + c * 2), px, y * 16, z, 1, 1, 1, 0, red ?? [1, 1, 1]);
        else if (c >= 0x61 && c <= 0x7a) put(w, c + 0x7a9, px, y * 16 + 7, z, 1, 1, 1, 0, red ?? [1, 1, 1]);
      }
    }
    if (input.up) {
      w.sound?.(0xa9);
      this.selection = this.selection < 1 ? 6 : this.selection - 1;
    }
    if (input.down) {
      w.sound?.(0xa9);
      this.selection = this.selection < 6 ? this.selection + 1 : 0;
    }
    if (input.enter) {
      w.sound?.(0x121a9);
      if (this.selection === 6) this.done = true;
      else {
        this.state = this.selection + 2;
        this.phase = this.n = this.page = 0;
      }
    }
    if (input.esc) {
      w.sound?.(0x100a0);
      w.sound?.(0x500a9);
      this.done = true;
    }
  }

  /** FUN_004a2320(state): true once the book has closed. */
  private book(w: World, input: RankingsInput): boolean {
    let pos = 1, back = 0;
    if (this.phase !== 1) {
      if (this.phase === 0 && this.n === 1) w.sound?.(0x36a9);
      pos = f32(f32(this.n * f32(1 / 60)) + this.phase);
      this.n++;
      if (this.n > 0x3c) {
        this.phase++;
        this.n = 0;
      }
    } else if (this.n === 0) pos = 1;
    else if (this.n < 1) {
      const k = this.n % 0x3c;
      this.n--;
      back = 0x800;
      pos = f32(f32(k * f32(1 / 60)) + 2);
      if (this.n === -0x1e) this.page -= 2;
      else if (this.n < -0x3b) this.n = 0;
    } else {
      const k = this.n % 0x3c;
      this.n++;
      pos = f32(f32(k * f32(1 / 60)) + 1);
      if (this.n === 0x1e) this.page += 2;
      else if (this.n > 0x3b) this.n = 0;
    }
    this.pages(w, pos, back);
    if (this.phase === 1) {
      if (this.n !== 0) return false;
      if (input.esc) this.phase = 2;
      if (input.left) this.n = -1;
      if (input.right) this.n = 1;
      if (this.n !== 0) w.sound?.(0x136a9);
      if (this.phase !== 1) w.sound?.(0x236a9);
    }
    if (this.phase === 3) {
      w.sound?.(0x336a9);
      return true;
    }
    return false;
  }

  private pages(w: World, pos: number, flags: number) {
    switch (this.state) {
      case 2:
      case 3:
        return this.scorePages(w, pos, flags, this.state === 3, this.page);
      case 4: {
        const p = ((this.page % 16) + 16) % 16, list = this.data.evaluations(), i = p >> 1;
        const r = list[i] ?? emptyEvaluation();
        return void evaluationCard(w, this.pe, this.L, pos, flags, r, i);
      }
      case 5:
        return this.topPages(w, pos, flags);
      case 6:
        return this.bossPages(w, pos, flags);
      case 7:
        return this.drillPages(w, pos, flags);
    }
  }

  /** FUN_004a2590(pos, page, flags, table). */
  scorePages(w: World, pos: number, flags: number, original: boolean, page: number) {
    const L = this.L, LAY = 0x005da710, list = this.data.scores(original);
    const a = drawBook(w, this.pe, 0x005e9bd8, pos, flags | (original ? 0xd : 0xe), L);
    if (a === 0) return;
    let place = ((page % 8) + 8) % 8;
    for (let side = 0; side < 2; side++) {
      const r = list[place];
      pagePortrait(w, (r?.player ?? 0) + 2, side, a);
      const base = this.pe.u8(0x005e9be0 + side);
      L.use(0xe29, LAY, a);
      L.setNumber(LAY, base, 1, false, D1, place + 1);
      L.setDigit(LAY, base + 1, D1, place < 3 ? place + 10 : 13);
      if (!r) L.draw(w, base, 2);
      else {
        L.setNumber(LAY, base + 2, 4, true, D2, r.date[0]);
        L.setNumber(LAY, base + 6, 2, true, D2, r.date[1]);
        L.setNumber(LAY, base + 8, 2, true, D2, r.date[2]);
        L.text(LAY, base + 0xc, r.texts[0], 0xc);
        L.text(LAY, base + 0x18, r.texts[1], 0xc);
        L.text(LAY, base + 0x24, r.texts[2], 0x2d);
        for (let k = 0; k < 2; k++) {
          const c = r.digits.charCodeAt(k) || 0;
          if (c === 0) L.show(LAY, base + 0x51 + k, false);
          else {
            L.setDigit(LAY, base + 0x51 + k, BIG, c - 0x30);
            L.show(LAY, base + 0x51 + k, true);
          }
        }
        L.setNumber(LAY, base + 0x53, 4, false, BIG, Math.min(9999, r.score));
        L.draw(w, base, 0x58);
      }
      place = (place + 1) % 8;
    }
  }

  /** FUN_004a2bb0. */
  private topPages(w: World, pos: number, flags: number) {
    const pe = this.pe, L = this.L, LAY = 0x005e5e68;
    const a = drawBook(w, pe, 0x005e9c08, pos, flags | 2, L);
    if (a === 0) return;
    L.show(LAY, 0, false);
    let g = ((this.page % 5) + 5) % 5;
    for (let side = 0; side < 2; side++, g = (g + 1) % 5) {
      put(w, pe.i16(0x0058debc + g * 2), 62 + 299 * side, 34, f32(0.2), 1, 1, a, 5);
      pagePortrait(w, pe.i16(0x0058deb0 + g * 2), side, a);
      const list = this.data.stageTop(g);
      for (let j = 0; j < 10; j++) {
        const e = list[j];
        L.setNumber(LAY, pe.u8(0x005e9c10 + side) + 5 * j, 4, false, D2, e?.score ?? 0);
        L.text(LAY, pe.u8(0x005e9c12 + side) + 5 * j, e?.name || '     ', 5);
      }
    }
    L.drawAll(w, 0xe29, LAY, a);
  }

  /** FUN_004a2d20. */
  private bossPages(w: World, pos: number, flags: number) {
    const pe = this.pe, L = this.L, LAY = 0x005e8930;
    const a = drawBook(w, pe, 0x005e9c18, pos, flags | 1, L);
    if (a === 0) return;
    L.show(LAY, 0, false);
    let g = ((this.page % 10) + 10) % 10;
    for (let side = 0; side < 2; side++, g = (g + 1) % 10) {
      put(w, pe.i16(0x0058dee0 + g * 2), 62 + 299 * side, 34, f32(0.2), 1, 1, a, 5);
      const pic = pe.i16(0x0058dec8 + g * 2);
      pagePortrait(w, Math.abs(pic), side, a, pic < 0);
      const list = this.data.bossTimes(g);
      for (let j = 0; j < 10; j++) {
        const e = list[j];
        layoutTime(L, LAY, pe.u8(0x005e9c20 + side) + 8 * j, D2, e?.time ?? 0);
        L.text(LAY, pe.u8(0x005e9c22 + side) + 5 * j, e?.name || '     ', 5);
      }
    }
    L.drawAll(w, 0xe29, LAY, a);
  }

  /** FUN_004a2ec0. */
  private drillPages(w: World, pos: number, flags: number) {
    const pe = this.pe, L = this.L, LAY = 0x005e2bb8, NUM = 0x005e3c10;
    const a = drawBook(w, pe, 0x005e9c28, pos, flags | 1, L);
    if (a === 0) return;
    const records = this.data.drills();
    let g = ((this.page % 13) + 13) % 13;
    for (let side = 0; side < 2; side++, g = (g + 1) % 13) {
      const kind = (pe.u8(0x0058def8 + g) << 24) >> 24;
      put(w, pe.i16(0x0058df24 + g * 2), 62 + 299 * side, 34, f32(0.2), 1, 1, a, 5);
      pagePortrait(w, pe.i16(0x0058df08 + g * 2), side, a);
      L.use(0xe29, LAY, a);
      L.draw(w, pe.u8(0x005e9c30 + side), 10);
      const rec = records[g];
      for (let j = 0; j < 5; j++) {
        const v = rec?.top[j]?.score ?? 0;
        if (kind === 6) {
          const e = (side ? 0x1e : 0) + 0x9f + 6 * j;
          layoutTime6(L, LAY, e, D2, v);
          L.draw(w, e, 6);
        } else if (kind === 5) {
          const e = pe.u8(0x005e9c32 + side) + 8 * j;
          layoutTime(L, LAY, e, D2, v);
          L.draw(w, e, 8);
        } else {
          const e = pe.u8(0x005e9c34 + side) + 4 * j;
          L.setNumber(NUM, e, 3, false, D2, v);
          L.setDigit(NUM, e + 3, 0x005e90c0, (v > 1 ? 1 : 0) + kind * 2);
          L.drawRange(w, 0xe29, NUM, e, 4, a);
        }
        const e = pe.u8(0x005e9c36 + side) + 5 * j;
        L.text(LAY, e, rec?.top[j]?.name || '     ', 5);
        L.draw(w, e, 5);
      }
      const n = rec?.plays ?? 0;
      if (n === 0) L.drawRange(w, 0xe29, NUM, pe.u8(0x005e9c3a + side), 2, a);
      else {
        const e = pe.u8(0x005e9c38 + side), u = n % 10;
        L.setNumber(LAY, e, 2, false, D2, n);
        L.setDigit(LAY, e + 2, D2, u === 0 || u > 3 || n < 0x15 ? (n < 4 ? n + 0xc : 0x10) : u + 0xc);
        L.drawRange(w, 0xe29, LAY, e, 4, a);
      }
      if (rec) gradeGraph(w, pe, rec, side, a);
    }
  }
}

function emptyEvaluation(): EvaluationRecord {
  return { mode: 0, player: 0, speed: 0, grades: [4, 4, 4, 4, 4], name: '', total: 0, chapters: Array.from({ length: 6 }, () => ({ status: 0, place: 0, value: 0 })) };
}

/**
 * Screen 8 (`FUN_0047d860`: set-up `FUN_0047e240` → task `FUN_0047e310`): the score table just written to (DAT_005e9bd0
 * 2 Arcade / 3 Original) on its book — it opens over 60 frames (0x36a9), each spread is held 0xf0 frames (a key ends the
 * hold), turned over 60 (0x136a9; the entries + 2 at frame 30) three times, then it closes (0x236a9, 0x336a9) and the
 * next screen comes (FUN_00472210).
 */
export class ScoreTableShow {
  done = false;
  private t = 0;
  private hold = 0;
  private turns = 0;
  private page = 0;
  private readonly screen: RankingsScreen;
  private readonly original: boolean;

  constructor(pe: PeImage, data: RankingData, original: boolean) {
    this.screen = new RankingsScreen(pe, data);
    this.original = original;
  }

  step(w: World, key: boolean) {
    w.sprites2d = [];
    w.viewItems = { items: [], light: 1 };
    let pos: number;
    if (this.hold < 1) {
      if (this.t === 0) w.sound?.(this.turns === 0 ? 0x36a9 : this.turns === 4 ? 0x236a9 : 0x136a9);
      this.t++;
      if (this.turns >= 1 && this.t === 0x1e) this.page += 2;
      else if (this.t > 0x3c) {
        this.t = 0;
        this.turns++;
        this.hold = 0xf0;
      }
      pos = f32(f32(this.t * f32(1 / 60)) + (this.turns === 0 ? 0 : this.turns < 4 ? 1 : 2));
    } else {
      this.hold--;
      if (key) this.hold = 0;
      pos = 1;
    }
    this.screen.scorePages(w, pos, 0, this.original, this.page);
    if (this.turns === 5) {
      this.turns = 6;
      w.sound?.(0x336a9);
      this.done = true;
    }
  }
}
