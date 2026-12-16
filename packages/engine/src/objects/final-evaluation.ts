/**
 * The final evaluation after the ending (modes 0xb / 0xc: `FUN_0047e450` / `FUN_0047ea30`; re/notes/final-evaluation.md),
 * one player. The record comes from the run (core/stats.ts evaluate); the screen is the book @005e9be8 (objects/book.ts)
 * with the card FUN_004a2860 on it:
 *   the portrait (FUN_004a3450: sprite 0xe2a at (268 − 24, 40) × (0.3, 0.3), the player's sprite 2 + p at (268, 76) ×
 *   (0.288, 0.36), z 0.1, anchor 10); layout @005d6860 on sprite 0xe29's texture — FUN_004a3570 from element 0x54: the
 *   five grades (table @005d4810), the total × 100 in groups of three (table @005d41f0) with its sign element 0x59 moved
 *   to the first shown digit's x − 19, the speed class's letter / mark (table @005da880) and number (table @005e92a0);
 *   the radar (FUN_004a38b0: model 0x156c + p in view space at (−2.304, 0.048, −10) × the contents' alpha, its vertices
 *   pushed out by the grades — DrawItem.radar); per chapter i (elements 14i…): played → its value (4 digits) and place
 *   (3 + the suffix, table @005daf70, FUN_004a37d0), not played → layout @005d6f30's element 0x11 + i, game over →
 *   @005d6bc8's.
 *   The book opens to the card (60 frames, 0x36a9) and holds (36000 frames; Enter / Esc end it); then, with a place in
 *   ranking table 4 (FUN_004a1de0(4, …)), the name entry (FUN_00498be0 / FUN_00498c30) and the record put in
 *   (FUN_004a1e50); the book closes (0x236a9), 0x336a9, the end.
 */
import type { PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { speedClass, type EvaluationRecord } from '../core/stats.ts';
import { drawBook } from './book.ts';
import { LayoutPainter } from './layout-painter.ts';
import { NameEntry } from './name-entry.ts';

const f32 = Math.fround;
const BOOK = 0x005e9be8;
const CARD = 0x005d6860;

/** Ranking table 4 (DAT_00a3d2c8: eight records, best first). */
export interface EvaluationRanking {
  load(): EvaluationRecord[];
  save(list: EvaluationRecord[]): void;
}

/** FUN_004a1de0(4, 0, record): the first place whose total is below the record's, else −1. */
export function evaluationPlace(list: readonly EvaluationRecord[], total: number): number {
  for (let i = 0; i < 8; i++) if ((list[i]?.total ?? 0) < total) return i;
  return -1;
}

export class FinalEvaluation implements GameObject {
  dead?: boolean;
  readonly record: EvaluationRecord;
  private readonly pe: PeImage;
  private readonly L: LayoutPainter;
  /** DAT_00818b00 / b04 / b08 / b0c / b10: the turn's frame, the hold, the page, the page counter, the entry's step. */
  private turn = 0;
  private hold = 0;
  private page = 0;
  private count = 0;
  private entryStep = 0;
  private entry?: NameEntry;
  private place = -1;
  private readonly ranking?: EvaluationRanking;

  constructor(pe: PeImage, record: EvaluationRecord, ranking?: EvaluationRanking) {
    this.pe = pe;
    this.record = record;
    this.ranking = ranking;
    this.L = new LayoutPainter(pe);
  }

  update(w: World) {
    w.sceneOff = true;
    w.nameEntry = undefined;
    let pos: number;
    const key = w.enter || w.key === 'Escape';
    if (this.entryStep < 1) {
      if (this.hold < 1) {
        if (this.turn === 0) w.sound?.(this.page === 0 ? 0x36a9 : this.page === 2 ? 0x236a9 : 0x136a9);
        pos = f32(f32(this.turn * f32(1 / 60)) + this.page);
        this.turn++;
        if (this.page >= 1 && this.turn === 0x1e) this.count += 2;
        else if (this.turn > 0x3c) {
          if (this.page === 0) this.page = 1; // one player: page 1 is skipped
          this.page++;
          this.turn = 0;
          this.hold = 36000;
        }
      } else {
        this.hold--;
        pos = (this.count >> 1) + 1;
        if (key) this.hold = 0;
        // the table-4 entry only in Arcade (FUN_0047ea30: DAT_00a3e760 == 0)
        if (this.hold === 0 && this.page === 2 && this.record.mode === 0) {
          const list = this.ranking?.load() ?? [];
          this.place = evaluationPlace(list, this.record.total);
          if (this.place !== -1) {
            this.entry = new NameEntry(this.place);
            this.entry.panel = 0xb; // _DAT_00839318 = 0xb
            this.entryStep = 1;
          }
        }
      }
    } else {
      if (this.entryStep === 1) {
        const e = this.entry!;
        if (e.step(w)) {
          // FUN_00498f80 / FUN_004a1e50(4, 0, place, record)
          this.record.name = e.name.slice(0, 5);
          if (this.ranking) {
            const list = [...this.ranking.load()];
            list.splice(this.place, 0, { ...this.record, chapters: this.record.chapters.map((c) => ({ ...c })) });
            this.ranking.save(list.slice(0, 8));
          }
          this.entry = undefined;
          this.entryStep++;
        } else w.nameEntry = e.view(w.frame);
      } else if (++this.entryStep === 5) this.entryStep = -1;
      pos = (this.count >> 1) + 1;
    }
    this.card(w, pos);
    if (this.page === 3) {
      w.sound?.(0x336a9);
      this.page = 4;
      w.viewItems = undefined;
      this.dead = true;
    }
  }

  /** FUN_004a2860(pos, …, 0, record, −1). */
  private card(w: World, pos: number) {
    evaluationCard(w, this.pe, this.L, pos, 0, this.record, -1);
  }

  draw(): DrawItem[] {
    return [];
  }
}

/** FUN_004a3450(id, side, alpha, mirror): a player's portrait (2 / 3: under the frame 0xe2a) or a picture, on a page. */
export function pagePortrait(w: World, id: number, side: number, a: number, mirror = false) {
  const s = (w.sprites2d ??= []);
  if (id === 2 || id === 3) {
    const x = side * 300 + 0x10c;
    s.push({ id: 0xe2a, x: x - 24, y: 40, z: f32(0.1), sx: f32(0.3), sy: f32(0.3), alpha: a, anchor: 10 });
    s.push({ id, x, y: 76, z: f32(0.2), sx: mirror ? -f32(0.288) : f32(0.288), sy: f32(0.36), alpha: a, anchor: 10 });
  } else s.push({ id, x: side * 300 + 0xd4, y: 31, z: f32(0.2), sx: mirror ? -0.75 : 0.75, sy: 0.75, alpha: a, anchor: mirror ? 7 : 5 });
}

/**
 * FUN_004a2860(pos, …, flags, record, place): the evaluation card on the book @005e9be8 — flags | 1 (record +0 ≠ 0:
 * Original) or 2; place −1 → | 0x10 / 0x40 by the player, else with a total | 0x20 / 0x80. With a place (the ranking
 * book): layout @005e8a78 — the place + 1 (element 1, table @005db200), its suffix (2: place + 10 below 3, else 13),
 * the name (3, five characters), elements 1 … 7 drawn. With a total: the portrait, layout @005d6860 (FUN_004a3570 from
 * 0x54), the radar (FUN_004a38b0) and the six chapters. Returns the contents' alpha.
 */
export function evaluationCard(w: World, pe: PeImage, L: LayoutPainter, pos: number, extra: number, r: EvaluationRecord, place: number): number {
  let flags = extra | (r.mode === 0 ? 2 : 1);
  if (place === -1) flags |= r.player === 0 ? 0x10 : 0x40;
  else if (r.total > 0) flags |= r.player === 0 ? 0x20 : 0x80;
  const a = drawBook(w, pe, BOOK, pos, flags, L);
  if (a === 0) return 0;
  if (place !== -1) {
    L.use(0xe29, 0x005e8a78, a);
    L.setNumber(0x005e8a78, 1, 1, false, 0x005db200, place + 1);
    L.setDigit(0x005e8a78, 2, 0x005db200, place < 3 ? place + 10 : 13);
    L.text(0x005e8a78, 3, r.name ? r.name : '     ', 5);
    L.draw(w, 1, 7);
  }
  if (r.total <= 0) return a;
  pagePortrait(w, r.player + 2, 0, a);
  L.use(0xe29, CARD, a);
  grades(w, L, r, 0x54);
  // FUN_004a38b0: the radar
  const m = new Float32Array([a, 0, 0, 0, 0, a, 0, 0, 0, 0, a, 0, f32(-23040 * f32(1e-4)), f32(480 * f32(1e-4)), -10, 1]);
  const items: DrawItem[] = [{ model: 0x156c + r.player, world: m, alpha: a, radar: [...r.grades] }];
  if (w.viewItems) w.viewItems.items.push(...items);
  for (let i = 0; i < 6; i++) {
    const c = r.chapters[i]!;
    if (c.status === 1) chapter(w, L, i * 0xe, c.value, c.place);
    else L.element(w, 0xe29, c.status === 2 ? 0x005d6bc8 : 0x005d6f30, i + 0x11, a);
  }
  return a;
}

/** FUN_004a3570(layout, record, base). */
function grades(w: World, L: LayoutPainter, r: EvaluationRecord, base: number) {
  for (let i = 0; i < 5; i++) L.setDigit(CARD, base + i, 0x005d4810, r.grades[i]!);
  L.draw(w, base, 5);
  let v = r.total * 100;
  const cls = speedClass(r.speed), low = cls & 0xf;
  for (let e = base + 6; e < base + 0x10; e++) L.show(CARD, e, false);
  const T = 0x005d41f0;
  if (v < 1000000) {
    if (v > 999) {
      L.setNumber(CARD, base + 10, 3, false, T, Math.trunc(v / 1000));
      L.show(CARD, base + 0xd, true);
      L.setNumber(CARD, base + 0xe, 3, true, T, v % 1000);
    } else L.setNumber(CARD, base + 0xe, 3, false, T, v);
  } else {
    L.setNumber(CARD, base + 6, 3, false, T, Math.trunc(v / 1000000));
    L.show(CARD, base + 9, true);
    L.setNumber(CARD, base + 10, 3, true, T, Math.trunc((v % 1000000) / 1000));
    L.show(CARD, base + 0xd, true);
    v = (v % 1000000) % 1000;
    L.setNumber(CARD, base + 0xe, 3, true, T, v);
  }
  // the sign before the first shown digit
  let first = base + 6;
  for (let e = base + 6; e < base + 0x10; e++)
    if (L.isShown(CARD, e)) {
      first = e;
      break;
    }
  L.setX(CARD, base + 5, Math.trunc(L.x(CARD, first) - 19));
  L.draw(w, base + 5, 0xd);
  L.setDigit(CARD, base + 0x13, 0x005da880, ((cls >> 4) & 0xf) + 1);
  if (low) L.setDigit(CARD, base + 0x14, 0x005da880, low + 6);
  L.show(CARD, base + 0x14, low !== 0);
  L.setNumber(CARD, base + 0x16, 3, false, 0x005e92a0, r.speed);
  L.draw(w, base + 0x12, 7);
}

/** FUN_004a37d0(layout, record, base, i, 0): the chapter's value (4 digits, at most 9999) and place. */
function chapter(w: World, L: LayoutPainter, base: number, value: number, place: number) {
  const T = 0x005daf70;
  const x0 = L.x(CARD, base + 5);
  for (let k = 0; k < 5; k++) L.setX(CARD, base + k, x0 + 12 * k);
  L.setNumber(CARD, base, 4, false, T, Math.min(9999, value));
  L.draw(w, base, 5);
  L.setNumber(CARD, base + 10, 3, false, T, place);
  L.setDigit(CARD, base + 0xd, T, place < 4 ? place + 0xc : 0x10);
  L.draw(w, base + 10, 4);
}
