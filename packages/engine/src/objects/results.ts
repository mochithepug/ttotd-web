/**
 * The stage results screen (spawn type 0x61 → `FUN_00492a60`, task `FUN_00493460`, states 0–10; one player).
 * ScreenLayout @005bbeb0 (formats/layout.ts) drawn with sprite 0x240's texture; its elements are shown / hidden
 * (FUN_00495e60) and fed digits (FUN_00495f00 / FUN_00495eb0) from digit-table layouts.
 *   Set-up FUN_00492b70: the stage number (element 2, table @005c0ea8) and many elements hidden.
 *   The result FUN_00492880: the value FUN_004929f0 (core/stats.ts); the stage's history (100 past values; empty →
 *   seeded FUN_004909d0 from @005c1130[stage] = {best, high, low}: best, and 50 values low + (high − low) · 0.02 · i);
 *   the place = 1 + how many past values beat it (× 100 / (count + 1) while fewer than 100), at most 99; the history
 *   mean (FUN_00492450) for the gauge; then the value is stored (count + 1, at most 100; write index + 1, past 99 → 50)
 *   and the best raised.
 *   0 FUN_00491440: fade in (alpha + 0.02 a frame), then the row timers {0x23, 0x23, 0x32, 0x1e, 0x1e, 0x23, 0, 0}.
 *   1 FUN_00491b50 / FUN_00490b40: rows 1–8 in turn (each after the previous one's timer): word points (0xa9), rescues
 *     × 150 (0xa4) and their count (0xaf), the accuracy bonus (0x9b) and accuracy % (0x9f), ranks E…A (points
 *     0x64 / 0x5a / 0x50 / 0x46 / 0x3c, count / all ranked words at +5 / +7); the running total for the gauge; then
 *     0x1e frames.
 *   2 FUN_00491c60: elements 0x71…0x7b one by one (1, 1, 1, 1, 2, 3, 2, 2, 1, 1, 1 frames), 0x1c frames, the result
 *     (0x94, table 3) and its label 0x8e, 0x1e frames.
 *   3 FUN_004921a0: elements 0x7c…0x87 (1, 1, 1, 1, 2, 4, 3, 2, 1, 1, 1, 1 frames), 0x23 frames, the place (0xb8, table
 *     3) and its suffix (0xbb from @005c1118: st / nd / rd / th), 0x65 frames, a place within the top 10 → a life
 *     (FUN_00484aa0) and "+1" (0x99, 0x9a), 0xf0 frames; live enemies (DAT_00a39546) → 1.
 *   4–5: the stage's top 10 (FUN_00492640) and the name entry (FUN_00492780) — objects/name-entry.ts; 6: 2 frames.
 *   7 FUN_00492560: fade out; 8–10: the end — live enemies → 0.
 *   Every frame the panel FUN_00491560: the gauge (best rounded up to K thousands: thousand marks 5… at 440 − step ·
 *   (i − 4) − 10, step = 400 / K; the best mark 0x2f / 0x2d and the mean mark 0xb0 / 0xb2), sprite 0xdb5 at (61, 240)
 *   and the bar (sprite 0xdb6) up to 56 + total / (K · 1000) · 400; the portrait (sprite 0 for player 1) at (155,
 *   115) × 0.25.
 * Sounds not played.
 */
import { highScorePlace, insertHighScore, NAME_LENGTH, NameEntry, type NameEntryView } from './name-entry.ts';
import { readLayout, type ScreenLayout, type PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { accuracy, accuracyBonus, addLife, resultValue, rollUp, statsOf } from '../core/stats.ts';

const f32 = Math.fround;
const LAYOUT = 0x005bbeb0;
/** FUN_00490df0's digit tables by its last argument. */
const TABLES = [0x005c0b88, 0x005c0d18, 0x005c0ea8, 0x005c1060];

/** A stage's stored results (the save's history @00a3c34e / count @00a3c332 / index @00a3c340 / best @00a3c324). */
export interface ResultHistory {
  best: number;
  values: number[];
  count: number;
  index: number;
}

/** What the screen layer draws (web game.ts). */
export interface ResultsView {
  layout: ScreenLayout;
  /** Per element: the digit table and element in use (FUN_00495eb0), else its own rectangle. */
  digits: ({ table: ScreenLayout; index: number } | undefined)[];
  alpha: number;
  /** The gauge: thousands K (its scale), the bar's top (56 … 456), shown once past state 0. */
  bar?: number;
  player: number;
  /** Two players: player 2's bar (at x 579) and portrait (at (482, 115)). */
  bar2?: number;
  player2?: number;
  /** The high-score name entry, while it is up (results state 5). */
  entry?: NameEntryView;
}

export class Results implements GameObject {
  dead?: boolean;
  private state = 0;
  /** States 5: the name entry (objects/name-entry.ts). */
  private entry?: NameEntry;
  private sub = 0;
  private timer = 0;
  private counter = 0;
  private alpha = 0;
  private readonly timers = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  private rowsDone = false;
  private running = 0;
  private readonly layout: ScreenLayout;
  private readonly digits: ({ table: ScreenLayout; index: number } | undefined)[];
  private readonly tables = new Map<number, ScreenLayout>();
  private readonly pe: PeImage;
  private readonly stage: number;
  /** FUN_00492880's results. */
  readonly value: number;
  readonly place: number;
  private readonly mean: number;
  private readonly best: number;

  constructor(w: World, pe: PeImage, stage = 0) {
    this.pe = pe;
    this.stage = stage;
    const l = readLayout(pe, LAYOUT);
    this.layout = { ...l, elements: l.elements.map((e) => ({ ...e })) };
    this.digits = l.elements.map(() => undefined);
    // FUN_00492a60: the HUD's lives hidden (DAT_00a14048 | 0x10), bars in (mode 4), two "enemies" for the script
    w.setHudMode?.(4);
    w.sound?.(0x80000000); // FUN_00492a60: the music off
    w.enemies = 2;
    w.resultsUp = true;
    // FUN_00492880 (one player)
    const st = statsOf(w, 0);
    const h = w.resultHistory?.load(stage) ?? { best: 0, values: [], count: 0, index: 0 };
    if (h.count === 0) this.seed(h);
    this.value = resultValue(st, w.rescues ?? 0, w.settings?.difficulty ?? 2);
    if (h.best < this.value) h.best = this.value;
    let place = 1;
    for (let k = 0; k < 100; k++) if (this.value < (h.values[k] ?? 0)) place++;
    if (h.count < 100) place = Math.trunc((place * 100) / (h.count + 1));
    this.place = Math.min(place, 99);
    let sum = this.value;
    for (let k = 0; k < h.count; k++) sum += h.values[k] ?? 0;
    this.mean = f32(sum / (h.count + 1));
    h.count = Math.min(h.count + 1, 100);
    h.values[h.index] = this.value;
    if (++h.index > 99) h.index = 50;
    this.best = h.best;
    w.resultHistory?.save(stage, h);
    // FUN_00493510: the run — this chapter's entry (status 1, the place, the value) and the stage's counters
    // (FUN_00484f40); the civilians counted so far (run-wide in the exe)
    const run = w.run;
    if (run) {
      const c = run.chapters[this.stage];
      if (c) Object.assign(c, { status: 1, place: this.place, value: Math.min(0xffff, this.value) });
      rollUp(run, st);
      run.civiliansSaved = w.civiliansSaved ?? 0;
      run.civiliansSeen = w.civiliansSeen ?? 0;
    }
    this.setUp();
  }

  /** FUN_004909d0: an empty history from @005c1130[stage]. */
  private seed(h: ResultHistory) {
    const pe = this.pe, a = 0x005c1130 + this.stage * 6;
    const best = pe.u16(a), hi = pe.u16(a + 2), lo = pe.u16(a + 4);
    h.best = best;
    h.values = Array.from({ length: 100 }, (_, i) => (i < 50 ? Math.trunc(f32(f32((hi - lo) * f32(0.02)) * i) + lo) : 0));
    h.count = 50;
    h.index = 50;
  }

  private table(addr: number): ScreenLayout {
    let t = this.tables.get(addr);
    if (!t) this.tables.set(addr, (t = readLayout(this.pe, addr)));
    return t;
  }

  /** FUN_00495e60 (−1: every element). */
  private show(e: number, on: boolean) {
    const els = this.layout.elements;
    if (e === -1) for (const x of els) x.shown = on;
    else if (e >= 0 && e < els.length) els[e]!.shown = on;
  }

  /** FUN_00495eb0. */
  private setDigit(e: number, tableAddr: number, d: number) {
    const t = this.table(tableAddr);
    if (e < this.layout.elements.length && d < t.elements.length) this.digits[e] = { table: t, index: d };
  }

  /** FUN_00495f00(layout, e, digits, keepZeros, table, value): the last digit at e + digits − 1, leading zeros hidden. */
  private setNumber(e: number, digits: number, keepZeros: boolean, tableAddr: number, value: number) {
    if (digits <= 0 || e - 1 + digits >= this.layout.elements.length) return;
    let at = e - 1 + digits, v = value, unit = 1, mod = 10;
    for (let k = 0; k < digits; k++) {
      const d = Math.trunc((v % mod) / unit);
      this.setDigit(at, tableAddr, d);
      this.show(at, keepZeros || k === 0 || v >= 1);
      v -= d * unit;
      at--;
      unit = mod;
      mod *= 10;
    }
  }

  /** FUN_00490df0 (one player: the 1P layout). */
  private num(e: number, value: number, digits: number, table: number) {
    this.setNumber(e, digits, false, TABLES[table] ?? TABLES[0]!, value);
  }

  /** FUN_00492b70 (one player). */
  private setUp() {
    this.show(1, true);
    this.show(2, true);
    this.setNumber(2, 1, false, 0x005c0ea8, this.stage + 1);
    this.setNumber(0xb4, 1, false, 0x005ba410, 0); // player 1 (+0x36 = 0)
    for (let i = 0x3c; i < 0x40; i++) for (const d of [0x58, 0, 10, 0x14, 0x1e, 0x28, 0x5f, 0x68, 0x6d]) this.show(i + d, false);
    this.show(0x8e, false);
    for (let i = 0x9f; i < 0xa2; i++) for (const d of [0x19, 0]) this.show(i + d, false);
    this.show(0xbb, false);
    for (let i = 0x4b; i < 0x4d; i++) for (const d of [-10, 0, 10, 0x14, 0x1e, -8, 2, 0xc, 0x16, 0x20]) this.show(i + d, false);
    this.show(0xaf, false);
    for (let i = 0; i < 0x17; i++) this.show(i + 0x71, false);
    this.show(0x99, false);
    this.show(0x9a, false);
    for (let i = 3; i < 0x19; i++) this.show(i, false);
    for (let i = 0x2b; i < 0x31; i++) this.show(i, false);
    for (const e of [0xb0, 0xb1, 0xb2, 0xb3]) this.show(e, false);
    for (let i = 0; i < 0xc; i++) this.show(this.pe.u8(0x005c115c + i), false); // a byte list (0x88 … 0x98)
  }

  /** FUN_00490d70: row n's timer — done, or one frame less. */
  private ready(n: number): boolean {
    if (this.timers[n] === 0) return true;
    this.timers[n]!--;
    return false;
  }

  /** FUN_00490b40: rows 1–8 for this frame. */
  private rows(w: World) {
    const st = statsOf(w, 0);
    this.rowsDone = false;
    this.running = Math.trunc((100 * st.points[0]!) / 100); // FUN_00484e70(p, 0) at the default 100 %
    this.num(0xa9, this.running, 4, 0);
    if (!this.ready(1)) return;
    const r = w.rescues ?? 0;
    this.running += r * 0x96;
    this.num(0xa4, r * 0x96, 4, 0);
    this.num(0xaf, r, 1, 0);
    if (!this.ready(2)) return;
    const bonus = accuracyBonus(st);
    this.running += bonus;
    this.num(0x9b, bonus, 4, 0);
    this.num(0x9f, accuracy(st), 3, 0);
    // ranks E (category 5) … A (1): points, count, all ranked words
    const rows = [0x64, 0x5a, 0x50, 0x46, 0x3c];
    for (let k = 0; k < 5; k++) {
      if (!this.ready(3 + k)) return;
      const c = 5 - k, e = rows[k]!;
      this.running += st.points[c]!;
      this.num(e, st.points[c]!, 4, 1);
      this.num(e + 5, st.counts[c]!, 2, 1);
      this.num(e + 7, st.counts[0]!, 2, 1);
    }
    if (!this.ready(8)) return;
    this.rowsDone = true;
  }

  update(w: World) {
    switch (this.state) {
      case 0:
        this.alpha = f32(this.alpha + f32(0.02));
        if (this.alpha >= 1) {
          this.alpha = 1;
          w.sound?.(0x10000003); // FUN_00491440: the music (index 3)
          this.state = 1;
          this.sub = 0;
          // FUN_00491af0
          [this.timers[1], this.timers[2], this.timers[3], this.timers[4], this.timers[5], this.timers[6]] = [0x23, 0x23, 0x32, 0x1e, 0x1e, 0x23];
          this.timers[7] = 0;
          this.timers[8] = 0;
        }
        break;
      case 1:
        this.rows(w);
        if (this.rowsDone) this.waitThen(0x1e);
        break;
      case 2:
        this.revealThen(0x71, 0xb, [1, 1, 1, 1, 2, 3, 2, 2, 1, 1, 1, 1], 0x1c, () => {
          this.num(0x94, this.value, 4, 3);
          this.show(0x8e, true);
          w.sound?.(0x716a9); // BLOOD07: the splat
        }, 0x1e, () => {}, 1); // one player: sub-state 3 → 8 (1 frame) → state 3
        break;
      case 3:
        this.revealThen(0x7c, 0xc, [1, 1, 1, 1, 2, 4, 3, 2, 1, 1, 1, 1], 0x23, () => {
          const r = this.place;
          this.num(0xb8, r, 3, 3);
          let s = (r - 1) % 10;
          if ((r >= 0xb && r <= 0x13) || s > 2) s = 3;
          this.setDigit(0xbb, 0x005c1118, s);
          this.show(0xbb, true);
          w.sound?.(0x716a9);
        }, 0x65, () => {
          // FUN_00491fc0: within the top 10 — a life and "+1"
          if (this.place < 0xb) {
            addLife(w, 0);
            this.setNumber(0x9a, 1, false, 0x005b9fc0, 1);
            this.show(0x99, true);
            w.sound?.(0x716a9);
          }
        }, 0xf0, () => (w.enemies = 1));
        break;
      case 4: {
        // FUN_00492640 (typing mode): the stage's top 10 — a place → the name entry (state 5), else state 6
        const list = w.highScores?.load(this.stage) ?? [];
        const place = w.highScores ? highScorePlace(list, this.value & 0xffff) : -1;
        if (place !== -1) {
          this.entry = new NameEntry(place);
          this.state = 5;
        } else this.state = 6;
        this.sub = 0;
        break;
      }
      case 5:
        // FUN_00492780: the entry until its name is confirmed, then into the table (FUN_004a1e50)
        if (this.entry?.step(w)) {
          const list = w.highScores?.load(this.stage) ?? [];
          w.highScores?.save(this.stage, insertHighScore(list, this.entry.place, { score: this.value & 0xffff, name: this.entry.name.slice(0, NAME_LENGTH) }));
          this.entry = undefined;
          this.state = 6;
        }
        break;
      case 6:
        if (this.sub < 2) this.sub++;
        else this.state = 7;
        break;
      case 7:
        this.alpha = f32(this.alpha - f32(0.02));
        if (this.alpha <= 0) {
          this.alpha = 0;
          this.sub = 0;
          this.state = 8;
        }
        break;
      default:
        if (this.state < 10) this.state++;
        else {
          // FUN_00492830: the end
          w.enemies = 0;
          w.resultsUp = false;
          w.results = undefined;
          this.dead = true;
          return;
        }
    }
    w.results = this.view(w);
  }

  /** FUN_004913f0: wait `n` frames, then the next state. */
  private waitThen(n: number) {
    if (this.sub === 0) {
      this.counter = 0;
      this.sub = 1;
    } else if (this.counter++ === n) {
      this.sub = 0;
      this.counter = 0;
      this.state++;
    }
  }

  /**
   * States 2 / 3: `count` elements from `first`, each after its delay; then `wait1` frames → `then1`; `wait2` frames →
   * `then2` (state 3 only); `wait3` → `then3`; then the next state. (State 2's one-player path skips 4–7.)
   */
  private revealThen(first: number, count: number, delays: number[], wait1: number, then1: () => void, wait2: number, then2?: () => void, wait3?: number, then3?: () => void) {
    switch (this.sub) {
      case 0:
        this.sub = 1;
        this.timer = delays[this.counter] ?? 1;
        return;
      case 1:
        if (--this.timer !== 0) return;
        this.show(first + this.counter, true);
        if (++this.counter === count) {
          this.counter = 0;
          this.timer = wait1;
          this.sub = 2;
        } else this.sub = 0;
        return;
      case 2:
        if (--this.timer !== 0) return;
        then1();
        this.timer = wait2;
        this.sub = 3;
        return;
      case 3:
        if (--this.timer !== 0) return;
        if (then2) {
          then2();
          this.timer = wait3 ?? 1;
          this.sub = 4;
        } else this.next();
        return;
      case 4:
        if (--this.timer !== 0) return;
        then3?.();
        this.next();
    }
  }

  private next() {
    this.sub = 0;
    this.counter = 0;
    this.state++;
  }

  /** FUN_00491560's gauge numbers: K thousands, the thousand marks, the best and mean marks (element positions). */
  private gauge() {
    const els = this.layout.elements;
    const K = Math.trunc(this.best / 1000) + 1, step = Math.trunc(400 / K), full = K * 1000;
    let y = f32(440 - step);
    for (let i = 5; i < K + 5 && i < els.length; i++) {
      els[i]!.y = Math.trunc(y) - 10;
      els[i]!.shown = true;
      y = f32(y - step);
    }
    const yb = Math.trunc(f32(440 - f32(f32(this.best / full) * 400))) - 0x10;
    els[0x2f]!.y = yb;
    els[0x2f]!.shown = true;
    els[0x2d]!.y = yb - 8;
    els[0x2d]!.shown = true;
    const ym = Math.trunc(f32(440 - f32(f32(this.mean / full) * 400)));
    els[0xb0]!.y = ym;
    els[0xb0]!.shown = true;
    els[0xb2]!.y = ym + 5;
    els[0xb2]!.shown = true;
    return f32(f32(this.running / full) * 400 + 56);
  }

  private view(w: World): ResultsView {
    const bar = this.gauge();
    return { layout: this.layout, digits: this.digits, alpha: this.alpha, bar: this.state > 0 ? bar : undefined, player: 0, entry: this.entry?.view(w.frame) };
  }

  draw(): DrawItem[] {
    return [];
  }
}
