/**
 * Boss mode (DAT_00a3e760 = 4; re/notes/boss-mode.md). The mode select's Boss plays Stage 1's table from block 0x10
 * (FUN_004515a0), whose entry 0 spawns the select (type 0x6c, `FUN_004090a0`); a boss chosen, its {stage, block}
 * (@004dd5e4) is played from entry 0 (FUN_0044e780 takes entry 0 in mode 4) with Boss mode's title card and clock
 * (`FUN_00423250`); cleared → the levels (`FUN_0040a030`), then the next boss of a run in a row, or the result page
 * (game states 0xf / 0x10: `FUN_004088f0` / `FUN_00408a90` / `FUN_00408d70`) and back to the select.
 */
import type { PeImage } from '@ttotd/formats';
import { identity, invert, mul, rotateYLocal, rotateZLocal, translateLocal } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { drawBook } from './book.ts';
import { layoutTime, put } from './drill.ts';
import { pagePortrait } from './final-evaluation.ts';
import { LayoutPainter } from './layout-painter.ts';
import { NameEntry } from './name-entry.ts';

const f32 = Math.fround;

/** A boss's top-10 entry (table 6 @00a3d828 + boss · 0xa0: {i32 time in 1/60 s, name 5}). */
export interface BossTime {
  time: number;
  name: string;
}

/** Boss mode's run and the save's part of it. */
export interface BossModeState {
  /** DAT_00a118b0[0 … 11]: the level each card has reached (saved; DAT_00a3c1fc …). */
  levels: number[];
  /** DAT_00a11168 the boss, DAT_00a3b99c the level, DAT_00a11858 the run in a row. */
  boss: number;
  level: number;
  chain: boolean;
  /** The select's choice: a boss to play, the ending (cards 10 / 11), or back to the mode select. */
  result?: { kind: 'boss'; stage: number; block: number } | { kind: 'ending' } | { kind: 'menu' };
  /** DAT_00a3e7aa: the clock runs (set / cleared by the bosses), DAT_00a395c0 its time (frames), the base. */
  clockOn: boolean;
  time: number;
  /** The boss title card has finished (the stage picture cleared): the fight may start (Stage 3 boss's boss-mode start). */
  introDone?: boolean;
  /** The Stage 3 boss's flipping-book intro has been spawned / has finished (boss mode: book plays, then the fight). */
  bookShown?: boolean;
  bookDone?: boolean;
  /** The select is up (the host routes the arrows and Esc to it). */
  selecting?: boolean;
  /** The table and the save. */
  times(boss: number): BossTime[];
  saveTimes(boss: number, list: BossTime[]): void;
  save(): void;
}

/** @004dd5e4[card]: {stage index, block}. */
export function bossBlock(pe: PeImage, card: number): { stage: number; block: number } {
  return { stage: pe.i16(0x004dd5e4 + card * 4) + 1, block: pe.i16(0x004dd5e6 + card * 4) };
}

/** FUN_0040a0f0: the level's rank range {0–4, 4–7, 7–10, 10–13, 12–15}. */
const RANKS: [number, number][] = [[0, 4], [4, 7], [7, 10], [10, 13], [12, 15]];
export function clampBossRank(rank: number, level: number): number {
  const [lo, hi] = RANKS[Math.max(0, Math.min(4, level))]!;
  return Math.max(lo, Math.min(hi, rank));
}

/** FUN_0040a030 at a clear: a boss beaten at a level ≥ its card's raises the card (the run in a row: card 9, after boss 8). */
export function raiseLevel(st: BossModeState) {
  const card = st.chain ? 9 : st.boss;
  if (st.chain && st.boss !== 8) return;
  const v = st.levels[card] ?? 0;
  if (st.level >= v && st.level <= 4) st.levels[card] = v + 1;
  st.save();
}

/** The cards shown (+0x1334): 7, 9 with 8 cards reached, 11 with all 10. The port shows the Emperor and the run in a row (9) from the start. */
function shownCards(st: BossModeState): number {
  const n = st.levels.slice(0, 10).filter((v) => v !== 0).length;
  return n < 10 ? 9 : 11;
}

/** Type 0x6c (`FUN_004090a0`): the select. */
export class BossSelect implements GameObject {
  dead?: boolean;
  private readonly pe: PeImage;
  private readonly st: BossModeState;
  /** +0x1354 the card, +0x1358 the level, +0x1370 the last frame's card, +0x1334 the cards shown, +0x1314 frames. */
  private card: number;
  private level: number;
  private prev: number;
  private readonly shown: number;
  private frames = 0;
  /** DAT_005f1b40…: the strip ({x, light} per card), DAT_005f1bda the card in front, bd0 the last, bd4 / bd2 the turn. */
  private readonly strip: { x: number; light: number }[] = [];
  private front: number;
  private old = 0;
  private turn = 0;
  private turnT = 0;
  /** DAT_005f1bd6: the level marks' spin. */
  private spin = 0;
  private readonly rig?: CharacterRig;
  private readonly place: Placement = { pos: [0, 0, 0], angles: [0, 0, 0] };
  private items: DrawItem[] = [];

  constructor(w: World, st: BossModeState) {
    this.pe = w.pe!;
    this.st = st;
    w.sound?.(0x10000024);
    w.barsHidden = true; // DAT_00a14048 |= 0x18
    w.enemies = 1; // DAT_00a39546 = 1: the script's wait holds
    st.chain = false;
    st.selecting = true;
    this.card = this.prev = this.front = st.boss;
    this.level = Math.min(4, st.levels[st.boss] ?? 0);
    this.shown = shownCards(st);
    for (let k = 0; k < 12; k++) {
      const i = (st.boss + k) % 12;
      this.strip[i] = { x: k * 0xd2 > 2100 ? k * 0xd2 - 2520 : k * 0xd2, light: k === 0 ? 1 : f32(0.3) };
    }
    const sk = w.skeletons[0x3a];
    if (sk) this.rig = new CharacterRig(sk, 0x3a, 0x343, w.motions, w.skins[0x3a]);
  }

  update(w: World) {
    this.items = [];
    w.barsHidden = true;
    if (this.frames < 5) this.frames++;
    const k = w.key;
    const left = k === 'ArrowLeft', right = k === 'ArrowRight', up = k === 'ArrowUp', down = k === 'ArrowDown';
    if (this.turn === 0 && (left || right)) {
      w.sound?.(0xa9);
      if (right) this.card = this.card + 1 > 11 ? 0 : this.card + 1;
      else this.card = this.card - 1 < 0 ? 11 : this.card - 1;
      this.level = Math.min(4, this.st.levels[this.card] ?? 0);
      this.turn = right ? 1 : 2;
      this.old = this.front;
      this.front = right ? (this.front + 1) % 12 : (this.front + 11) % 12;
      this.spin = this.turnT = 0;
    }
    // the level: up to the card's (at most 4)
    if (this.card < 10 && this.card <= this.shown) {
      if (up && this.level < (this.st.levels[this.card] ?? 0) && this.level < 4) {
        w.sound?.(0x700a9);
        this.level++;
      } else if (down && this.level > 0) {
        w.sound?.(0x600a9);
        this.level--;
      }
    }
    // the presenter: 0x343 → 0x345 on a shown card, 0x349 → 0x34a past them
    const r = this.rig;
    if (r) {
      if (this.card === this.prev) {
        if (r.motion === 0x343 && r.frame === w.motions.frames(0x343) - 1) r.blendTo(0x345, 0, 2);
        else if (r.motion === 0x349 && r.frame === w.motions.frames(0x349) - 1) r.blendTo(0x34a, 0, 2);
      } else r.play(this.card <= this.shown ? 0x343 : 0x349);
      this.place.matrix = rotateYLocal(rotateZLocal(translateLocal(invert(w.view), -10, -22, -27), 0xfd80), 0x8e88);
      r.pose(this.place);
      this.items.push(...r.draw());
      r.counter++;
    }
    this.draw2d(w);
    if (w.enter && this.frames > 4) {
      if (this.card > this.shown) w.sound?.(0x200a9);
      else {
        w.sound?.(0x80000000);
        w.sound?.(0x121a9);
        const st = this.st;
        st.boss = this.card;
        st.level = this.level;
        if (this.card === 10 || this.card === 11) st.result = { kind: 'ending' };
        else {
          if (this.card === 9) [st.boss, st.chain] = [0, true];
          st.result = { kind: 'boss', ...bossBlock(this.pe, st.boss) };
        }
        w.enemies = 0;
        w.barsHidden = false; // the first boss goes on in this scene: its letterbox, then the lives and the gauge
        st.selecting = false;
        this.dead = true;
      }
    } else if (k === 'Escape' && this.frames > 4) {
      w.sound?.(0x100a0);
      w.sound?.(0x500a9);
      this.st.result = { kind: 'menu' };
      this.st.selecting = false;
      this.dead = true;
    }
    this.prev = this.card;
  }

  /** FUN_00409830. */
  private draw2d(w: World) {
    const pe = this.pe;
    for (let i = 0; i < 20; i++) put(w, 0xe83 + i, (i % 5) * 128, Math.trunc(i / 5) * 128, 200);
    put(w, 0xec1, 320, 54, 1, 1, 1, 1, 10);
    if (this.turn !== 0) {
      this.turnT++;
      const dx = this.turn === 1 ? -21 : 21;
      this.strip.forEach((e, k) => {
        if (k === this.front) e.light = f32(e.light + f32(0.07));
        if (k === this.old) e.light = f32(e.light - f32(0.07));
        e.x += dx;
        if (this.turn === 1 && e.x < -420) e.x += 2520;
        if (this.turn === 2 && e.x > 2100) e.x -= 2520;
      });
      if (this.turnT === 10) [this.turn, this.turnT] = [0, 0];
    }
    // FUN_00409c80 per card: the frame, the picture under its light (2 / 4 / 6 mirrored), the level marks
    this.spin = (this.spin + 0x1fe) & 0xffff;
    this.strip.forEach((e, i) => {
      if (e.x + 216 > 740) return;
      put(w, 0xea9, e.x + 216, 90, 100);
      if (i <= this.shown) {
        const id = pe.i32(0x004dd614 + i * 4), m = i === 2 || i === 4 || i === 6;
        put(w, id, m ? e.x + 221 - 56 : e.x + 221, 130, 90, m ? -1 : 1, 1, 1, 0, [e.light, e.light, e.light]);
      }
      if (i >= 10 || i > this.shown) return;
      const saved = this.st.levels[i] ?? 0;
      for (let k = 0; k < saved + 1 && k < 5; k++) {
        const chosen = i === this.front && k < this.level + 1;
        const a = i !== this.front || chosen ? 1 : f32(0.3);
        // FUN_00409ec0: model 0x1d10 in view space, (x − 83, 32k − 2) on the screen at depth 36, turned when chosen
        const P = w.projScale, d = 36;
        const local = rotateYLocal(translateLocal(identity(), f32(((e.x - 83) / P) * d), f32(((k * 32 - 2) / P) * d), -d), i === this.front && chosen ? this.spin : 0);
        this.items.push({ model: 0x1d10, world: mul(local, invert(w.view)), alpha: a, group: 0xf });
      }
    });
    const s = f32(Math.sin(((w.frame % 0x3c) * 0x444 * Math.PI) / 0x8000) * f32(0.05) + 1);
    put(w, 0xea8, 322, 194, f32(32.1), s, s, 1, 10, [1, 1, f32(0.2)]);
    if (this.card <= this.shown) put(w, pe.i32(0x004dd644 + this.card * 4), 321, 100, 65, 1, 1, 1, 10);
    const f = w.frame % 0x3c;
    if (f < 0x2d) {
      const a = f < 8 ? 1 : f32((45 - f) * f32(0.022222223));
      put(w, 0xeba, 100, 136, 2, 1, 1, a, 0);
      put(w, 0xeba, 543, 136, 2, -1, 1, a, 0x17);
    }
    put(w, 0xebe, 144, 365, 31, 1, 1, 1, 9);
    put(w, this.card > this.shown ? 0xebd : 0xebc, 219, 361, f32(30.98), 1, 1, 1, 9);
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** One of the boss clock's sprites (scale 1 × `sy`, centred: anchor 10) on the 2D layer, in front of the bars — see BossClock.update. */
function clockSprite(w: World, id: number, x: number, y: number, sy: number) {
  (w.sprites2d ??= []).push({ id, x, y, sx: 1, sy, alpha: 1, anchor: 10 });
}

/**
 * Type 0x60 in Boss mode (`FUN_00423250`): the rank from the level ({0, 4, 7, 10, 12}); the stage's picture (@004dece4
 * [stage] + 5r + c, z 2) until the stage's flag @004decf0[stage]; then the clock — from the boss's start (DAT_00a3e7aa)
 * it runs (a run in a row goes on from the time so far), shown as minutes / seconds / hundredths at the bottom (sprites
 * 0xe72 + d, 0x6ad / 0x6b5 between, z 0.8); stopped, it blinks for 120 frames.
 */
export class BossClock implements GameObject {
  dead?: boolean;
  private state = 0;
  private t = 0;
  private startMs = 0;
  private base = 0;
  private readonly st: BossModeState;
  private readonly stage: number;

  constructor(st: BossModeState, stage: number) {
    this.st = st;
    this.stage = stage;
  }

  update(w: World) {
    const pe = w.pe!, st = this.st;
    switch (this.state) {
      case 0:
        if (w.words) w.words.rank = [0, 4, 7, 10, 12][st.level] ?? 0;
        st.introDone = st.bookShown = st.bookDone = false; // this fight's (the state lasts the whole session)
        this.state = 1;
      // falls through
      case 1:
        w.titleUp = true;
        for (let r = 0, id = pe.i16(0x004dece4 + (this.stage - 1) * 2); r < 4; r++) for (let c = 0; c < 5; c++) put(w, id + r * 5 + c, c * 128, r * 128, 2);
        if (w.flags[pe.u8(0x004decf0 + (this.stage - 1))] === 1) this.state = 2;
        break;
      case 2:
        w.titleUp = false;
        st.introDone = true; // the fight may now start (the Stage 3 boss has no cut-scene opening in boss mode)
        this.state = 3;
        break;
      case 3:
        if (!st.clockOn) break;
        this.state = 4;
        this.startMs = w.nowMs?.() ?? (w.frame * 1000) / 60;
        this.base = st.chain && st.boss !== 0 ? st.time : 0;
      // falls through
      case 4:
        if (!st.clockOn) {
          this.state = 5;
          this.t = 0;
        } else st.time = this.base + Math.trunc((((w.nowMs?.() ?? (w.frame * 1000) / 60) - this.startMs) * 60) / 1000);
        break;
      case 5:
        if (this.t++ > 0x78) this.state = 6;
        break;
    }
    // Shown from state 3 (FUN_00423250: state > 2) — in boss mode that is the flipping-book intro, where the clock
    // stands still at the time it will count from (DAT_00a395c0 is only restarted on entering state 4) — and blinking
    // once stopped.
    if ((this.state > 2 && this.state !== 5) || (this.state === 5 && this.t % 0x1e < 0x14)) {
      const time = this.state === 3 ? (st.chain && st.boss !== 0 ? st.time : 0) : st.time;
      const v = time % 0x34bc0, m = Math.trunc(v / 0xe10), sec = Math.trunc((v % 0xe10) / 0x3c), cs = Math.trunc(((v % 0x3c) * 100) / 0x3c);
      // The exe queues these sprites at z 0.8 and draws them after everything, the letterbox bars included (model
      // 0x96f, FUN_0047f4a0, drawn with the z-buffer off), so the clock sits in front of the bottom bar. Here the bars
      // are a layer over the 3D canvas, so the clock goes on the 2D layer above them (no z) — in front, as in the exe.
      const d = (n: number, x: number) => clockSprite(w, 0xe72 + n, x, 420, 1);
      if (m >= 10) d(Math.trunc(m / 10), 220);
      d(m % 10, 248);
      clockSprite(w, 0x6ad, 270, 438, f32(0.6));
      d(Math.trunc(sec / 10), 292);
      d(sec % 10, 320);
      clockSprite(w, 0x6b5, 342, 438, f32(0.6));
      d(Math.trunc(cs / 10), 364);
      d(cs % 10, 392);
    }
  }

  draw(): DrawItem[] {
    return [];
  }
}

/**
 * Game states 0xf / 0x10 (`FUN_004088f0` / `FUN_00408a90` / `FUN_00408d70`): with lives left the time goes into the
 * boss's top 10 (the first place it beats or an empty one) and its name is asked (5 letters; Enter → "Is this name
 * OK?"); the book @00597a00 turns to the page (the boss's header @0058dee0, picture @0058dec8, the place, the time, the
 * name being typed, the ten times) and closes; then back to the select.
 */
export class BossResult implements GameObject {
  dead?: boolean;
  private readonly pe: PeImage;
  private readonly st: BossModeState;
  private readonly L: LayoutPainter;
  /** DAT_005979f8 the turn's frames, DAT_005f1b2c the page, DAT_005f1b30 the entry (0 none, 1 typing, 2 / 3 asked). */
  private turnT = 1;
  private page = 0;
  private entry?: NameEntry;
  private place = 10;
  private list: BossTime[];
  private saved = false;

  constructor(w: World, st: BossModeState, livesLeft: boolean) {
    this.pe = w.pe!;
    this.st = st;
    this.L = new LayoutPainter(this.pe);
    this.list = st.times(st.boss).slice(0, 10);
    while (this.list.length < 10) this.list.push({ time: 0, name: '' });
    if (livesLeft) {
      const i = this.list.findIndex((e) => e.time === 0 || st.time < e.time);
      if (i >= 0) {
        this.list.splice(i, 0, { time: st.time, name: '' });
        this.list.length = 10;
        this.place = i;
        this.entry = new NameEntry(i, { insert: 0x736a9, ask: 0x536a9 });
      }
    }
    w.sound?.(0x36a9);
  }

  update(w: World) {
    w.sceneOff = true;
    w.viewItems = { items: [], light: 1 };
    w.nameEntry = undefined;
    if (this.turnT > 0) {
      if (++this.turnT > 0x3c) [this.turnT, this.page] = [0, this.page + 1];
    } else if (this.page === 1 && this.entry) {
      if (this.entry.step(w)) {
        this.list[this.place]!.name = this.entry.name.slice(0, 5);
        this.saved = true;
        this.entry = undefined;
      } else if (this.entry.view(w.frame).mode !== 0) w.nameEntry = { ...this.entry.view(w.frame), panel: 0x20 };
    } else if (w.enter || w.key === 'Escape') {
      this.turnT = 1;
      w.sound?.(this.page < 1 ? 0x136a9 : 0x236a9);
    }
    this.pageDraw(w, f32(this.turnT * f32(1 / 60) + this.page));
    if (this.page === 2 && !this.entry) {
      w.sound?.(0x336a9);
      if (this.saved) this.st.saveTimes(this.st.boss, this.list);
      this.dead = true;
    }
  }

  /** FUN_00408d70(pos). */
  private pageDraw(w: World, pos: number) {
    const pe = this.pe, L = this.L, LAY = 0x005dcaf0, b = this.st.boss;
    const a = drawBook(w, pe, 0x00597a00, pos, 4, L);
    if (a === 0) return;
    put(w, pe.i16(0x0058dee0 + b * 2), 361, 34, f32(30.2), 1, 1, a, 5);
    const pic = pe.i16(0x0058dec8 + b * 2);
    pagePortrait(w, Math.abs(pic), 1, a, pic < 0);
    put(w, 0xe2e, 49, 157, f32(30.2), 1, 1, a, 5);
    put(w, 0xe30, 49, 208, f32(30.2), 1, 1, a, 5);
    put(w, 0xe2f, 49, 261, f32(30.2), 1, 1, a, 5);
    L.use(0xe29, LAY, a);
    L.draw(w, 0, 2);
    if (this.place < 10) {
      L.setNumber(LAY, 0x10, 1, false, 0x005db200, this.place + 1);
      L.setDigit(LAY, 0xf, 0x005db200, this.place < 4 ? this.place + 10 : 13);
      L.draw(w, 0xf, 2);
    } else L.element(w, 0xe29, 0x005e8c10, 0, a);
    layoutTime(L, LAY, 0x11, 0x005db200, this.st.time);
    L.draw(w, 0x11, 8);
    L.use(0xe29, LAY, this.entry ? a : f32(a * 0.5));
    for (let k = 0; k < 3; k++) L.show(LAY, k + 2, false);
    L.draw(w, 2, 5);
    L.drawOne(w, 7);
    if (this.entry && this.entry.view(w.frame).mode === 0) {
      const c = w.frame & 0x1f, v = w.frame & 0x10 ? c : 0x1f - c;
      put(w, 0x288, 40, 352, f32(30.2), 1, 1, f32(v * f32(1 / 31) * a), 5);
    }
    if (this.place < 10) {
      L.text(LAY, 8, this.entry ? this.entry.name : this.list[this.place]!.name, 5);
      L.draw(w, 8, 5);
    }
    L.use(0xe29, LAY, a);
    L.draw(w, 0x19, 0x15);
    for (let j = 0; j < 10; j++) {
      const e = 0x2e + 13 * j;
      layoutTime(L, LAY, e + 5, 0x005daf70, this.list[j]!.time);
      L.text(LAY, e, this.list[j]!.name || '     ', 5);
      L.draw(w, e, 13);
    }
  }

  draw(): DrawItem[] {
    return [];
  }
}

