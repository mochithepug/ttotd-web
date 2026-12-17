/**
 * The stage results with two players (`FUN_00492a60` → +0x36 = 2, re/notes/two-players.md): both players' rows on
 * page 1 (layout @005bded0), then page 2 (@005c09f8) — the two result values, the 12 closing elements, WIN / LOSE
 * (`FUN_00492130`, @005ba030) and a life to the winner (both on a draw; `FUN_00491fc0`, "+1" @005b9fc0); no place and
 * no top 10 (DAT_009e63a0 set). Each frame `FUN_00491560` for both players: the gauge marks on both pages, the bar
 * 0xdb6 at x 61 / 579 by the player's running total, the panel 0xdb5; on page 1 the portraits 0 / 1 at (155 / 482,
 * 115).
 * The values go into the stage's history one after the other (FUN_00492880(0) / (1)).
 */
import { readLayout, type ScreenLayout, type PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { accuracy, accuracyBonus, addLife, resultValue, statsOf } from '../core/stats.ts';
import type { ResultHistory, ResultsView } from './results.ts';

const f32 = Math.fround;
const PAGE1 = 0x005bded0;
const PAGE2 = 0x005c09f8;
const TABLES = [0x005c0b88, 0x005c0d18, 0x005c0ea8, 0x005c1060];

/** A layout being shown, with its digit choices (FUN_00495e60 / FUN_00495eb0 / FUN_00495f00). */
class Page {
  readonly layout: ScreenLayout;
  readonly digits: ({ table: ScreenLayout; index: number } | undefined)[];
  private readonly table: (a: number) => ScreenLayout;
  constructor(pe: PeImage, addr: number, table: (a: number) => ScreenLayout) {
    this.table = table;
    const l = readLayout(pe, addr);
    this.layout = { ...l, elements: l.elements.map((e) => ({ ...e })) };
    this.digits = l.elements.map(() => undefined);
  }
  show(e: number, on: boolean) {
    const els = this.layout.elements;
    if (e >= 0 && e < els.length) els[e]!.shown = on;
  }
  setDigit(e: number, tableAddr: number, d: number) {
    const t = this.table(tableAddr);
    if (e < this.layout.elements.length && d < t.elements.length) this.digits[e] = { table: t, index: d };
  }
  setNumber(e: number, digits: number, tableAddr: number, value: number) {
    if (digits <= 0 || e - 1 + digits >= this.layout.elements.length) return;
    let at = e - 1 + digits, v = value, unit = 1, mod = 10;
    for (let k = 0; k < digits; k++) {
      const d = Math.trunc((v % mod) / unit);
      this.setDigit(at, tableAddr, d);
      this.show(at, k === 0 || v >= 1);
      v -= d * unit;
      at--;
      unit = mod;
      mod *= 10;
    }
  }
  y(e: number, y: number) {
    const el = this.layout.elements[e];
    if (el) {
      el.y = y;
      el.shown = true;
    }
  }
}

/** Each row's elements: [player 1, player 2] (FUN_00490da0 … FUN_00491320, sides 1 / 2). */
const RANK_ROWS: [number, number][] = [
  [0x55, 0xb8],
  [0x4b, 0xae],
  [0x41, 0xa4],
  [0x37, 0x9a],
  [0x2d, 0x90],
];
const DELAYS = [1, 1, 1, 1, 2, 3, 2, 2, 1, 1, 1, 1];

export class ResultsTwo implements GameObject {
  dead?: boolean;
  private state = 0;
  private sub = 0;
  private timer = 0;
  private counter = 0;
  private alpha = 0;
  private readonly timers = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  private rowsDone = false;
  /** DAT_0087b968[p]: the running totals (the bars). */
  private readonly running = [0, 0];
  private readonly tables = new Map<number, ScreenLayout>();
  private readonly pe: PeImage;
  private readonly p1: Page;
  private readonly p2: Page;
  /** FUN_00492880's results, per player. */
  readonly values: [number, number];
  private readonly mean: number;
  private readonly best: number;

  constructor(w: World, pe: PeImage, stage = 0) {
    this.pe = pe;
    const table = (a: number) => {
      let t = this.tables.get(a);
      if (!t) this.tables.set(a, (t = readLayout(pe, a)));
      return t;
    };
    this.p1 = new Page(pe, PAGE1, table);
    this.p2 = new Page(pe, PAGE2, table);
    w.setHudMode?.(4);
    w.sound?.(0x80000000);
    w.enemies = 2;
    w.resultsUp = true;
    // FUN_00492880(0) / (1): both values into the history (the mean taken with both)
    const h: ResultHistory = w.resultHistory?.load(stage) ?? { best: 0, values: [], count: 0, index: 0 };
    if (h.count === 0) {
      const a = 0x005c1130 + stage * 6, hi = pe.u16(a + 2), lo = pe.u16(a + 4);
      h.best = pe.u16(a);
      h.values = Array.from({ length: 100 }, (_, i) => (i < 50 ? Math.trunc(f32(f32((hi - lo) * f32(0.02)) * i) + lo) : 0));
      h.count = h.index = 50;
    }
    const d = w.settings?.difficulty ?? 2;
    this.values = [resultValue(statsOf(w, 0), w.rescues ?? 0, d), resultValue(statsOf(w, 1), w.rescues ?? 0, d)];
    let mean = 0;
    for (const v of this.values) {
      if (h.best < v) h.best = v;
      let sum = v;
      for (let k = 0; k < h.count; k++) sum += h.values[k] ?? 0;
      mean = f32(sum / (h.count + 1));
      h.count = Math.min(h.count + 1, 100);
      h.values[h.index] = v;
      if (++h.index > 99) h.index = 50;
    }
    this.mean = mean;
    this.best = h.best;
    w.resultHistory?.save(stage, h);
    this.setUp(stage);
  }

  /** FUN_00492b70's two-player half. */
  private setUp(stage: number) {
    const [a, b] = [this.p1, this.p2], pe = this.pe;
    for (const p of [a, b]) {
      p.show(1, true);
      p.show(2, true);
      p.setNumber(2, 1, 0x005c0ea8, stage + 1);
    }
    for (let i = 0x2d; i < 0x32; i++) {
      b.show(i + 0x51, false);
      for (const d of [0, 10, 0x14, 0x1e, 0x28, 0x35, 0x3e, 0x43, 99, 0x6d, 0x77, 0x81, 0x8b, 0x98, 0xa1, 0xa6]) a.show(i + d, false);
      b.show(i + 0x18, false);
    }
    b.show(0x78, false);
    b.show(0x3f, false);
    for (let i = 0xc9; i < 0xcd; i++) {
      a.show(i - 99, false);
      a.show(i, false);
    }
    for (let i = 0x3c; i < 0x3f; i++)
      for (const d of [-10, 0, 10, 0x14, 0x1e, -8, 2, 0xc, 0x16, 0x20, 0x59, 99, 0x6d, 0x77, 0x81, 0x5b, 0x65, 0x6f, 0x79, 0x83]) a.show(i + d, false);
    a.show(0x76, false);
    a.show(0xd9, false);
    for (const e of [0x97, 0x98, 0x83, 0x84, 0x4a, 0x4b]) b.show(e, false);
    for (let i = 0x22; i < 0x39; i++) {
      b.show(i + 0x39, false);
      b.show(i, false);
    }
    for (let i = 3; i < 0x19; i++) {
      a.show(i, false);
      b.show(i, false);
    }
    for (let i = 0x77; i < 0x7d; i++) a.show(i, false);
    for (let i = 0x4c; i < 0x52; i++) b.show(i, false);
    for (const e of [0xdf, 0xe0, 0xe1, 0xe2]) a.show(e, false);
    for (const e of [0x85, 0x86, 0x87, 0x88]) b.show(e, false);
    for (let i = 0; i < 2; i++) a.show(pe.u8(0x005c1168 + i), false);
    for (let i = 0; i < 0x24; i++) b.show(pe.u8(0x005c116c + i), false);
  }

  private ready(n: number): boolean {
    if (this.timers[n] === 0) return true;
    this.timers[n]!--;
    return false;
  }

  /** FUN_00490b40 with +0x36 = 2: each row for both players (sides 1 / 2 of page 1). */
  private rows(w: World) {
    const a = this.p1;
    this.rowsDone = false;
    const side = [0, 1] as const;
    for (const p of side) {
      const st = statsOf(w, p);
      this.running[p] = Math.trunc((100 * st.points[0]!) / 100);
      a.setNumber([0x70, 0xd3][p]!, 4, TABLES[0]!, this.running[p]!);
    }
    if (!this.ready(1)) return;
    const r = w.rescues ?? 0;
    for (const p of side) {
      this.running[p] = this.running[p]! + r * 0x96;
      a.setNumber([0x6b, 0xce][p]!, 4, TABLES[0]!, r * 0x96);
      a.setNumber([0x76, 0xd9][p]!, 1, TABLES[0]!, r);
    }
    if (!this.ready(2)) return;
    for (const p of side) {
      const st = statsOf(w, p), bonus = accuracyBonus(st);
      this.running[p] = this.running[p]! + bonus;
      a.setNumber([0x62, 0xc5][p]!, 4, TABLES[0]!, bonus);
      a.setNumber([0x66, 0xc9][p]!, 3, TABLES[0]!, accuracy(st));
    }
    for (let k = 0; k < 5; k++) {
      if (!this.ready(3 + k)) return;
      const c = 5 - k;
      for (const p of side) {
        const st = statsOf(w, p), e = RANK_ROWS[k]![p]!;
        this.running[p] = this.running[p]! + st.points[c]!;
        a.setNumber(e, 4, TABLES[1]!, st.points[c]!);
        a.setNumber(e + 5, 2, TABLES[1]!, st.counts[c]!);
        a.setNumber(e + 7, 2, TABLES[1]!, st.counts[0]!);
      }
    }
    if (!this.ready(8)) return;
    this.rowsDone = true;
  }

  update(w: World) {
    const b = this.p2;
    switch (this.state) {
      case 0:
        this.alpha = f32(this.alpha + f32(0.02));
        if (this.alpha >= 1) {
          this.alpha = 1;
          w.sound?.(0x10000003);
          this.state = 1;
          this.sub = 0;
          [this.timers[1], this.timers[2], this.timers[3], this.timers[4], this.timers[5], this.timers[6]] = [0x23, 0x23, 0x32, 0x1e, 0x1e, 0x23];
          this.timers[7] = this.timers[8] = 0;
        }
        break;
      case 1:
        this.rows(w);
        // FUN_00491b50: then 0x82 frames (two players)
        if (this.rowsDone) {
          if (this.sub === 0) [this.sub, this.counter] = [1, 0];
          else if (this.counter++ === 0x82) [this.sub, this.counter, this.state] = [0, 0, 2];
        }
        break;
      case 2:
        // FUN_00491c60, two players (page 2)
        switch (this.sub) {
          case 0:
          case 4:
            this.timer = DELAYS[this.counter] ?? 1;
            this.sub++;
            break;
          case 1:
            if (--this.timer !== 0) break;
            b.show(this.counter + 0x5b, true);
            b.show(this.counter + 0x22, true);
            if (++this.counter === 0xb) [this.counter, this.timer, this.sub] = [0, 0x1c, 2];
            else this.sub = 0;
            break;
          case 2:
            if (--this.timer !== 0) break;
            b.setNumber(0x7e, 4, TABLES[3]!, this.values[0] & 0xffff);
            b.setNumber(0x45, 4, TABLES[3]!, this.values[1] & 0xffff);
            b.show(0x78, true);
            b.show(0x3f, true);
            w.sound?.(0x716a9);
            [this.timer, this.sub] = [0x1e, 3];
            break;
          case 3:
            if (--this.timer === 0) [this.timer, this.sub] = [0x3c, 4];
            break;
          case 5:
            if (--this.timer !== 0) break;
            b.show(this.counter + 0x66, true);
            b.show(this.counter + 0x2d, true);
            if (++this.counter === 0xc) [this.timer, this.sub] = [0x28, 6];
            else this.sub = 4;
            break;
          case 6:
            if (--this.timer !== 0) break;
            this.winLose(w);
            [this.timer, this.sub] = [100, 7];
            break;
          case 7:
            if (--this.timer !== 0) break;
            this.lives(w);
            [this.timer, this.sub] = [0x3c, 8];
            break;
          case 8:
            if (--this.timer !== 0) break;
            // (two players: the place page and the top 10 skipped)
            [this.state, this.counter, this.sub] = [6, 0, 0];
            w.enemies = 1;
            break;
        }
        break;
      case 6:
        if (this.sub < 2) this.sub++;
        else this.state = 7;
        break;
      case 7:
        this.alpha = f32(this.alpha - f32(0.02));
        if (this.alpha <= 0) [this.alpha, this.sub, this.state] = [0, 0, 8];
        break;
      default:
        if (this.state < 10) this.state++;
        else {
          w.enemies = 0;
          w.resultsUp = false;
          w.results = undefined;
          this.dead = true;
          return;
        }
    }
    w.results = this.view();
  }

  /** FUN_00492130: WIN / LOSE (@005ba030: 0 / 1) — 0x97 player 1's, 0x98 player 2's; a draw → both 0. */
  private winLose(w: World) {
    const [v1, v2] = [this.values[0] & 0xffff, this.values[1] & 0xffff];
    let a = 0, c = 1;
    if (v1 !== v2) {
      if (v2 <= v1) [a, c] = [0, 1];
      else [a, c] = [1, 0];
    } else [a, c] = [0, 0];
    this.p2.setNumber(0x97, 1, 0x005ba030, a);
    this.p2.setNumber(0x98, 1, 0x005ba030, c);
    w.sound?.(0x716a9);
  }

  /** FUN_00491fc0: a life to the winner ("+1" 0x84 player 1 / 0x4b player 2, "+0" for the other); both on a draw. */
  private lives(w: World) {
    const b = this.p2, [v1, v2] = [this.values[0] & 0xffff, this.values[1] & 0xffff];
    if (v1 === v2) {
      addLife(w, 0);
      b.setNumber(0x84, 1, 0x005b9fc0, 1);
      addLife(w, 1);
      b.setNumber(0x4b, 1, 0x005b9fc0, 1);
    } else {
      const p2wins = v1 <= v2;
      addLife(w, p2wins ? 1 : 0);
      b.setNumber(0x84, 1, 0x005b9fc0, p2wins ? 0 : 1);
      b.setNumber(0x4b, 1, 0x005b9fc0, p2wins ? 1 : 0);
    }
    b.show(0x83, true);
    b.show(0x4a, true);
    w.sound?.(0x716a9);
  }

  /** FUN_00491560 for both players: the gauge marks on both pages, the bars' tops. */
  private gauge(): [number, number] {
    const [a, b] = [this.p1, this.p2];
    const K = Math.trunc(this.best / 1000) + 1, step = Math.trunc(400 / K), full = K * 1000;
    let y = f32(440 - step);
    for (let i = 5; i < K + 5; i++) {
      for (const p of [a, b]) {
        p.y(i, Math.trunc(y) - 10);
        p.y(i + 10, Math.trunc(y) - 10);
      }
      y = f32(y - step);
    }
    const yb = Math.trunc(f32(440 - f32(f32(this.best / full) * 400))) - 0x10;
    for (const e of [0x7b, 0x7c]) a.y(e, yb);
    for (const e of [0x50, 0x51]) b.y(e, yb);
    for (const e of [0x79, 0x7a]) a.y(e, yb - 8);
    for (const e of [0x4e, 0x4f]) b.y(e, yb - 8);
    const ym = Math.trunc(f32(440 - f32(f32(this.mean / full) * 400)));
    for (const e of [0xdf, 0xe0]) a.y(e, ym);
    for (const e of [0xe1, 0xe2]) a.y(e, ym + 5);
    for (const e of [0x85, 0x86]) b.y(e, ym);
    for (const e of [0x87, 0x88]) b.y(e, ym + 5);
    return [f32(f32(this.running[0]! / full) * 400 + 56), f32(f32(this.running[1]! / full) * 400 + 56)];
  }

  private view(): ResultsView {
    const bars = this.gauge();
    const page = this.state >= 2 ? this.p2 : this.p1;
    // (page 2 — FUN_00491c60 and after — draws no portraits)
    const portraits = this.state < 2;
    return { layout: page.layout, digits: page.digits, alpha: this.alpha, bar: this.state > 0 ? bars[0] : undefined, bar2: this.state > 0 ? bars[1] : undefined, player: portraits ? 0 : -1, player2: portraits ? 1 : -1 };
  }

  draw(): DrawItem[] {
    return [];
  }
}
