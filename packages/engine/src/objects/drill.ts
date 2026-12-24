/**
 * Drill mode (Mode Select → Drill: DAT_00a3e760 = 3; stage index 7, trnevtbl.bin, cameras cp_train …).
 *
 * The file: block 0 the drill select, blocks 1, 3 … 27 the drills. Each block's entry 0 spawns the drill task, type
 * 0x6d (`FUN_004a64c0`), whose record hp (obj +0x11c) picks what it is: 0 the select (`FUN_004a6830`), 1 a drill.
 * A drill's record carries {script pointer, entry} at +0x24: the entry the script goes to when the drill is over
 * (entry 3 in every block).
 *
 * The drills by place in the list (index i): block @0058e018[i] (25 9 21 11 15 13 5 17 19 1 7 23 3; 13 is "exit"),
 * icon @0058e034[i], name @0058e06c[i], kind @0058def8[i] (how the score reads), grade thresholds @0058e0b4 + i · 40
 * (five values, then five comparison kinds). A drill is open (`FUN_004a67d0`): i % 3 = 0, or the one before has a
 * stored grade above 1; 12 needs 2, 5, 8 and 11 above 1; 13 always. The stored grade DAT_00a3b700[i] is 4 − the best
 * grade (grade 0 the best … 4 failed; `FUN_004aa9c0`, saved), 5 read as 4.
 *
 * The select (`FUN_004a64c0` hp 0 → `FUN_004a6830`): the open drills on a film strip 210 apart (DAT_00839490 {x,
 * light, drill}), the chosen one lit 1, the others 0.3; Left / Right (sound 0xa9) slide it 21 a frame for 10 frames
 * (`FUN_004a8fb0`) and fade the lights by 0.07; Enter (after frame 4) chooses: sounds 0x80000000, 0x121a9, the stage
 * starts again at the drill's block; Esc (0x500a9) goes back to the mode select. Drawn: the tiles 0xe83… (z 200),
 * "DRILL MODE" 0xec2, the strip (0xea9 frames, the icons under the card's light — sprite flag 0x2000), the yellow
 * pulse 0xea8, the name, the arrows 0xeba, the instructor (skeleton 0x39, motion 0x343 → 0x345; 0x343 again on a
 * move) and the text box (`FUN_004a9430`: 0x264 for 180 frames, then @0058e2f4[drill] {id, x, y}).
 *
 * A drill (`FUN_004a64c0` hp 1): first the briefing (`FUN_004a6d20` / `FUN_004a9540`) until Enter (Esc: back to the
 * select) — skipped on a retry (DAT_00839554) — then flag 0xf0; "READY" 0xbd3 / "GO" 0xbd0 with their voices
 * (`FUN_004a6f70`, 160 frames), flag 0xf1, the clock; the drill (`FUN_004a7090`, by block) until its end, then flag
 * 0xf2, the script to the ending entry, the grade (`FUN_004a7c60`, saved unless a practice run), flag 0xf4, "DRILL IS
 * OVER!" 0xbd2 (`FUN_004a83c0`: the enemies lose their words and go) until the script's flag 0xf5 and 180 frames; then
 * the results (`FUN_004a8750` / `FUN_004a8900`) and "Do you want to practice your worst keys? YES / NO"
 * (`FUN_004a8c00`): YES plays the drill again on the five worst keys (`FUN_004a8d90`: DAT_00839544, DAT_00839554 = the
 * block; no briefing, no grade, then back to the select), NO goes back to the select.
 *
 * Ported drills: index 9 "Special Key 1" (block 1, `FUN_004a7090` case 1) — lines of axe throwers; the score is the
 * hits landed (DAT_00a143e6) and the first hit taken ends it; the rank from the score. Index 0 "Typing Speed 1" (block
 * 25, case 0x19) — 30 zombies one at a time against the clock (real time, FUN_0040c5c0); a hit costs 5 seconds.
 * Index 1 "Typing Speed 2" (block 9, case 9) — the boss's body (objects/t23-drill-body.ts) flinches at each word and
 * swings when the attack timer runs out; the first hit taken ends it; the grade by the words of rank A and B.
 * Index 2 "Typing Speed 3" (block 0x15, case 0x15) — ten zombies one at a time after a countdown, the box at the
 * screen's foot; the score the typing frames per key; a hit ends it ungraded. Index 3 "Accuracy 1" (block 0xb, case
 * 0xb) — 120 seconds of words; a wrong key costs that zombie its word. Index 4 "Accuracy 2" (block 0xf, case 0xf) —
 * zombies on motorbikes (objects/t21-rider.ts' Drill branch) until the bonus gauge (threshold 50) gives a life; the
 * time. Index 5 "Accuracy 3" (block 0xd, case 0xd) — agile zombies until one wrong key or hit; the words done.
 * Index 6 "Reflex 1" (block 5, case 5) — rolling barrels with one-key words (objects/t41-rolling-barrels.ts) until
 * five get by; the barrels typed. Index 7 "Reflex 2" (block 0x11, case 0x11) — rounds of zombies and citizens (the
 * spawner objects/t1b-peek-spawner.ts); a citizen typed or a zombie left ends it; the words done. Index 8 "Reflex 3"
 * (block 0x13, case 0x13) — keep the coin (objects/t13-coin.ts) up; the time until it falls. Index 10 "Special Key 2"
 * (block 7, case 7) — frogs with one-key words (objects/t11-frog.ts) until a hit; the frogs typed. Index 11
 * "Special Key 3" (block 0x17, case 0x17) — swamp zombies and axe throwers until a hit; the words done. Index 12
 * "Final Exam" (block 3, case 3) — 100 kills without a hit; the time.
 * The results: the record (FUN_004a8750), the book (objects/book.ts) turning to the scores and the records with the
 * name entry (FUN_004a8900 / FUN_004a9de0, objects/layout-painter.ts), the worst keys (FUN_00402260) and their practice.
 */
import { invert, rotateYLocal, rotateZLocal, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { restartAttackTimer } from '../core/player.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { statsOf, worstKeys } from '../core/stats.ts';
import { playerCount } from '../core/two-players.ts';
import { drawBook } from './book.ts';
import { RankingsScreen } from './rankings.ts';
import { LayoutPainter } from './layout-painter.ts';
import { NameEntry } from './name-entry.ts';
import type { Sprite2D } from './training.ts';
import { ThrownItem } from './thrown-item.ts';
import { Zombie } from './t30-zombie.ts';
import { AgileZombie } from './t31-agile.ts';
import { Eel } from './t40-eels.ts';
import { Frog } from './t11-frog.ts';
import { ChestCreature } from './chest-creature.ts';

const f32 = Math.fround;
const i8 = (pe: PeImage, va: number) => (pe.u8(va) << 24) >> 24;
export const DRILL_COUNT = 14;
/** The drill whose card leaves the mode (`FUN_004a6c80`). */
const EXIT = 13;
/** A drill's records (DAT_00a3dfa8 + drill · 0x70): the top 5 {score +0, name +4}, 30 past grades from +0x50 (newest
 * first), the plays +0x6e (at most 99). Saved. */
export interface DrillRecord {
  top: { score: number; name: string }[];
  history: number[];
  plays: number;
}

export function newDrillRecord(): DrillRecord {
  return { top: Array.from({ length: 5 }, () => ({ score: 0, name: '' })), history: [], plays: 0 };
}

export interface DrillState {
  /** DAT_00a3b700[drill]: 4 − the best grade (0 none); saved. */
  grades: number[];
  /** The drills' records; saved. */
  records: DrillRecord[];
  /** The port's own: every drill is on the select, whatever the grades. */
  allOpen?: boolean;
  /** DAT_00839544: the worst keys a practice run's words are picked for (FUN_004a8d90). */
  keys: string;
  /** DAT_00a3b99d: the place on the select's strip. */
  place: number;
  /** DAT_00a3bb3c: the level the select picked (the stored grade at the place). */
  level: number;
  /** DAT_00839554: the block of a worst-keys practice run, 0 none. */
  retry: number;
  /** Requests to the game: point the script at an entry, start the stage at a block, leave the mode. */
  jump?: number;
  startBlock?: number;
  exit?: 'modes';
  /** Typing is on (not a menu, a briefing or results): the host keeps Esc for cancelling a word and quits by another key. */
  playing?: boolean;
  save?: () => void;
}

export function newDrillState(grades?: number[], place = 0, records?: DrillRecord[]): DrillState {
  return {
    grades: grades ?? Array(DRILL_COUNT).fill(0), place, level: 0, retry: 0, keys: '',
    records: Array.from({ length: DRILL_COUNT }, (_, i) => records?.[i] ?? newDrillRecord()),
  };
}

/** FUN_004a67d0 (allOpen: not the original's). */
export function drillOpen(st: DrillState, i: number): boolean {
  const g = (k: number) => st.grades[k] ?? 0;
  if (st.allOpen) return true;
  if (i < 12) return i % 3 === 0 || g(i - 1) > 1;
  if (i !== 12) return true;
  return g(2) > 1 && g(5) > 1 && g(8) > 1 && g(11) > 1;
}

export const drillBlock = (pe: PeImage, i: number) => pe.i16(0x0058e018 + i * 2);

/** The pad bits the drill reads (DAT_00a3ba28 for player 1): 0x40 left, 0x80 right, 8 decide, 2 cancel. */
function pad(w: World): number {
  let b = w.enter ? 8 : 0;
  if (w.key === 'ArrowLeft') b |= 0x40;
  else if (w.key === 'ArrowRight') b |= 0x80;
  else if (w.key === 'Escape') b |= 2;
  return b;
}

export function put(w: World, id: number, x: number, y: number, z: number, sx = 1, sy = 1, alpha = 1, anchor = 0, tint?: [number, number, number]) {
  if (id <= 0) return;
  const s: Sprite2D = { id, x, y, z, sx, sy, alpha, anchor };
  if (tint) s.tint = tint;
  (w.sprites2d ??= []).push(s);
}

/** FUN_00493e80: `n` digits of v (sprites base + digit), the first at x, `step` apart. */
function digits(w: World, v: number, n: number, step: number, base: number, x: number, y: number, z: number, anchor: number, tint?: [number, number, number]) {
  for (let k = n - 1; k >= 0; k--) {
    const p = 10 ** k;
    const d = Math.min(9, Math.trunc(v / p));
    v -= d * p;
    put(w, base + d, x, y, z, 1, 1, 1, anchor, tint);
    x += step;
  }
}

/** FUN_004a8f30: the picture behind, 20 tiles 0xe83… (128 × 128, five to a row, z 200). */
function background(w: World) {
  for (let i = 0; i < 20; i++) put(w, 0xe83 + i, (i % 5) * 128, Math.trunc(i / 5) * 128, 200);
}

type Step = (w: World) => void;

export class DrillTask implements GameObject {
  dead?: boolean;
  private readonly st: DrillState;
  private readonly pe: PeImage;
  private step: Step;
  private items: DrawItem[] = [];
  private t = 0;

  // the select: DAT_00839490 entries, +0x4d5 the place, DAT_00839542 / 3e the slot shown and the one before, DAT_0083953c
  // the slide (1 right, 2 left), DAT_00839540 its frame, +0x4c5 the start counter, +0x1340 the text box's
  private strip: { x: number; light: number; drill: number }[] = [];
  private cursor = 0;
  private slot = 0;
  private oldSlot = 0;
  private slide = 0;
  private slideT = 0;
  private start = 0;
  private textT = 0;
  private prev = -1;
  private rig?: CharacterRig;
  private readonly place: Placement = { pos: [0, 0, 0], angles: [0, 0, 0] };

  // a drill: the index, its block, the ending entry, the hits taken before it, the clock's start, score and grade
  private drill = 0;
  private block = 0;
  private ending = 3;
  private hits0 = 0;
  private clock = 0;
  private score = 0;
  private grade = 4;
  /** Typing Speed 1's penalty (FUN_004a6d20 case 0x19: the 16 bytes at +0x1364 — step, alpha, frames, seconds left). */
  private penalty = { step: 0, alpha: 0, k: 0, n: 0 };
  /** +0x1364 (block 0x15): the frames "GO" is left on after a zombie's countdown. */
  private goT = 0;
  /** DAT_00a11130: the drill ended by a hit before its goal (blocks 3, 0x15 …). */
  private failed = false;
  /** Block 3: DAT_00839538 (how the kills are counted) and +0x4d9 (the attackers last seen). */
  private killPhase = 0;
  private attackersSeen = 0;
  /** +0x1344 of the owners a wrong key was typed on (FUN_004aaab0): the frames "MISS" 0xbd1 blinks over them. */
  private marks = new Map<object, number>();
  private choice = 0;
  private sawFlag5 = false;
  // the results (FUN_004a8750 / FUN_004a8900): the place taken (+0x1368, 5 none), the page turn (+0x1348) and page
  // (+0x1360), the name entry (+0x135c: 0 none / done)
  private rank = 5;
  private turnT = 0;
  private page = 0;
  private entry?: NameEntry;
  private layouts?: LayoutPainter;

  constructor(rec: SpawnRecord, w: World, st: DrillState) {
    this.st = st;
    this.pe = w.pe!;
    if (rec.hp === 0) {
      this.setUpSelect(w);
      this.step = (w2) => this.select(w2);
      return;
    }
    const t = rec.tail;
    if (t && t.byteLength >= 6) this.ending = new DataView(t.buffer, t.byteOffset).getInt16(4, true);
    this.block = w.block ?? 0;
    this.drill = Array.from({ length: DRILL_COUNT }, (_, i) => i).find((i) => drillBlock(this.pe, i) === this.block) ?? 0;
    w.minLives = 1;
    w.barsHidden = true;
    // FUN_004a64c0 hp 1: a practice run's words by the worst keys (FUN_004b1a50(1, DAT_00839544))
    if (st.retry && w.words) w.words.include = st.keys;
    if (st.retry) this.step = (w2) => this.begin(w2);
    else this.step = (w2) => this.briefing(w2);
  }

  /** GetTickCount (ms): the host's real time, else the frames'. */
  private now(w: World): number {
    return w.nowMs?.() ?? (w.frame * 1000) / 60;
  }

  update(w: World) {
    this.items = [];
    this.st.playing = false;
    this.step(w);
  }

  draw(): DrawItem[] {
    return this.items;
  }

  // the select (FUN_004a64c0 hp 0, FUN_004a6830) --------------------------------------------------------------------

  private setUpSelect(w: World) {
    const st = this.st;
    st.retry = 0;
    w.barsHidden = true; // DAT_00a14048 |= 0x10
    w.enemies++; // DAT_00a39546 + 1: the script's "wait_enemies_alive 0" holds
    const open = Array.from({ length: DRILL_COUNT }, (_, i) => i).filter((i) => drillOpen(st, i));
    const n = open.length;
    if (st.place >= n) st.place = 0;
    this.strip = open.map((drill, k) => {
      let x = (k - st.place) * 0xd2;
      if (x > (n - 2) * 0xd2) x -= n * 0xd2;
      else if (x < -0x1a4) x += n * 0xd2;
      return { x, light: k === st.place ? 1 : f32(0.3), drill };
    });
    this.cursor = this.slot = st.place;
    st.level = Math.min(4, st.grades[this.strip[this.cursor]!.drill] ?? 0);
    if (w.skeletons[0x39]) this.rig = new CharacterRig(w.skeletons[0x39], 0x39, 0x343, w.motions, w.skins[0x39]);
  }

  /** DAT_00839488 / DAT_0083954f: frames an arrow is held (it repeats from the 60th), and the way it goes on. */
  private held = 0;
  private repeat = 0;

  private select(w: World) {
    const st = this.st, n = this.strip.length;
    const drill = this.strip[this.cursor]!.drill;
    if (this.start === 0) {
      w.sound?.(0x10000027);
      this.start = 2;
    } else if (this.start < 5) this.start++;
    let b = pad(w);
    const h = w.heldKeys;
    if (!h?.left && !h?.right) this.held = this.repeat = 0;
    else if (++this.held === 0x3c) [this.held, this.repeat] = [0, h.right ? 0x80 : 0x40];
    // going on one way, the other arrow does nothing
    if (this.repeat) b = (b & ~0xc0) | (b & 0x80 || this.repeat === 0x80 ? 0x80 : 0x40);
    if (this.slide === 0) {
      if (b & 0x80) {
        w.sound?.(0xa9);
        if (++this.cursor > n - 1) this.cursor = 0;
        st.level = Math.min(4, st.grades[this.cursor] ?? 0); // the exe reads the stored grade at the place, not the drill
        [this.slide, this.oldSlot, this.slideT] = [1, this.slot, 0];
        if (++this.slot >= n) this.slot = 0;
      } else if (b & 0x40) {
        w.sound?.(0xa9);
        if (--this.cursor < 0) this.cursor = n - 1;
        st.level = Math.min(4, st.grades[drill] ?? 0);
        [this.slide, this.oldSlot, this.slideT] = [2, this.slot, 0];
        if (--this.slot < 0) this.slot = n - 1;
      }
    }
    if (this.cursor !== this.prev && this.rig) this.rig.play(0x343);
    background(w);
    this.strip8fb0(w);
    this.textBox(w);
    const chosen = this.strip[this.cursor]!.drill;
    if (b & 8 && this.start > 4) {
      w.sound?.(0x80000000);
      w.sound?.(0x121a9);
      st.place = this.cursor;
      st.save?.();
      // FUN_004a6c80: the exit card opens the drills' ranking book (FUN_004a22b0(7, 1) / FUN_004a2320(7)); once it
      // is closed, the mode is left (FUN_004a22f0, DAT_00a3baa8 = 1)
      if (chosen === EXIT) {
        const book = new RankingsScreen(this.pe, { scores: () => [], evaluations: () => [], stageTop: () => [], bossTimes: () => [], drills: () => st.records });
        book.openBook(7);
        this.step = (w2) => {
          w2.sceneOff = true;
          book.step(w2, { left: w2.key === 'ArrowLeft', right: w2.key === 'ArrowRight', esc: w2.key === 'Escape', enter: w2.enter });
          if (book.state === 1) {
            w2.viewItems = undefined;
            st.exit = 'modes';
          }
        };
      }
      else {
        statsOf(w).shots = 0; // FUN_004aa910: the player's counters cleared
        st.startBlock = drillBlock(this.pe, chosen);
      }
    } else if (b & 2 && this.start > 4) {
      w.sound?.(0x500a9);
      st.place = this.cursor;
      st.save?.();
      st.exit = 'modes';
    }
    this.instructor(w);
    this.prev = this.cursor;
  }

  /** FUN_004a8fb0: "DRILL MODE", the strip sliding, the pulse, the drill's name and the arrows. */
  private strip8fb0(w: World) {
    const n = this.strip.length;
    put(w, 0xec2, 320, 54, 1, 1, 1, 1, 10);
    if (this.slide !== 0) {
      this.slideT++;
      const dx = this.slide === 1 ? -21 : 21;
      this.strip.forEach((e, k) => {
        if (k === this.slot) e.light = f32(e.light + f32(0.07));
        if (k === this.oldSlot) e.light = f32(e.light - f32(0.07));
        e.x += dx;
        if (this.slide === 1 && e.x < -420) e.x += n * 0xd2;
        if (this.slide === 2 && e.x > (n - 2) * 0xd2) e.x -= n * 0xd2;
      });
      if (this.slideT === 10) [this.slide, this.slideT] = [0, 0];
    }
    // FUN_004a9390 per entry: the frame, and the icon under the entry's light
    for (const e of this.strip) {
      if (e.x + 216 > 740) continue;
      put(w, 0xea9, e.x + 216, 90, 100);
      const v = e.light;
      if (e.drill < DRILL_COUNT) put(w, this.pe.i32(0x0058e034 + e.drill * 4), e.x + 192, 131, 90, 1, 1, 1, 0, [v, v, v]);
    }
    const s = f32(Math.sin(((w.frame % 0x3c) * 0x444 * Math.PI) / 0x8000) * 0.05 + 1);
    put(w, 0xea8, 322, 194, f32(32.1), s, s, 1, 10, [1, 1, f32(0.2)]);
    if (this.cursor < n) put(w, this.pe.i32(0x0058e06c + this.strip[this.cursor]!.drill * 4), 260, 84, 65);
    const f = w.frame % 0x3c;
    if (f < 0x2d) {
      const a = f < 8 ? 1 : f32((45 - f) * f32(0.022222223));
      put(w, 0xeba, 100, 136, 2, 1, 1, a, 0);
      put(w, 0xeba, 543, 136, 2, -1, 1, a, 0x17);
    }
  }

  /** FUN_004a9430: the text box — 0x264 for the first 180 frames, then the drill's own (@0058e2f4). */
  private textBox(w: World) {
    if (this.textT <= 0xb4) {
      put(w, 0x264, 206, 392, f32(0.98), 1, 1, 1, 9);
      put(w, 0xebf, 144, 432, 1, 1, 1, 1, 9);
      this.textT++;
      return;
    }
    const a = 0x0058e2f4 + this.strip[this.cursor]!.drill * 6;
    put(w, this.pe.i16(a), this.pe.i16(a + 2), this.pe.i16(a + 4), f32(30.98), 1, 1, 1, 9);
    put(w, 0xebe, 144, 365, 31, 1, 1, 1, 9);
  }

  /** FUN_004a8e20: the instructor in front of the camera, (−10, −22, −27) · rotZ 0xfd80 · rotY 0x8e88 in view space. */
  private instructor(w: World) {
    const rig = this.rig;
    if (!rig) return;
    this.place.matrix = rotateYLocal(rotateZLocal(translateLocal(invert(w.view), -10, -22, -27), 0xfd80), 0x8e88);
    rig.pose(this.place);
    this.items = [...rig.draw()];
    rig.counter++;
    if (rig.motion === 0x343 && rig.frame === w.motions.frames(0x343) - 1) rig.blendTo(0x345, 0, 2);
  }

  // a drill: the briefing (FUN_004a6d20 / FUN_004a9540) ---------------------------------------------------------------

  private briefing(w: World) {
    background(w);
    this.briefingPage(w);
    const b = pad(w);
    if (b & 8) {
      w.sound?.(0x80000000);
      w.sound?.(0x121a9);
      this.step = (w2) => this.begin(w2);
    } else if (b & 2) {
      w.sound?.(0x100a0);
      w.sound?.(0x500a9);
      this.st.startBlock = 0;
    }
  }

  /** FUN_004a9540. */
  private briefingPage(w: World) {
    const pe = this.pe, i = this.drill;
    // the list @005e9e00 {id, x, y} (to an id ≤ 0), its ids 0 / 2 / 3 the drill's title, icon and text
    const n = i8(pe, 0x0058e348 + i);
    let z = 1;
    for (let a = 0x005e9e00, k = 0; k < 16; a += 6, k++) {
      let id = pe.i16(a);
      if (k === 0) id = n + 0x2a5;
      else if (k === 2) id = pe.i16(0x0058e034 + i * 4);
      else if (k === 3) id = n + 0x27b;
      if (id <= 0) break;
      put(w, id, pe.i16(a + 2), pe.i16(a + 4), z, 1, 1, 1, 5);
      z++;
    }
    put(w, 0x2b4, 403, 67, 3.5, 25.5, 15.75, 1, 5);
    put(w, 0x26c, 34, 135, 3.5, 23, 1, 1, 5);
    put(w, 0x28a, 8, 200, 4.5, 78, 9.75, 1, 5);
    if (i < 12) {
      put(w, 0x2b2, 260, 349, 5.5, 15.625, 1, 1, 5);
      put(w, 0x4ac, 511, 295, 6.5, 1, 1, 1, 5);
    }
    // the grades: per row the threshold, its unit and how it compares (@0058e358), or a dash
    const kind = i8(pe, 0x0058def8 + i), row = 0x0058e0b4 + i * 40;
    for (let k = 0, y = 299; y < 0x199; k++, y += 0x16) {
      const cmp = pe.i32(row + 20 + k * 4), v = pe.i32(row + k * 4);
      if (cmp < 3) {
        if (kind < 7) put(w, pe.i16(0x0058e362 + kind * 4), kind !== 6 ? 442 : 434, y, 6, 1, 1, 1, 5);
        if (kind === 6) {
          // FUN_00493f20 of the frames · 1.6667 (@0058e384: hundredths of a second): hundreds, the mark 0x299, tens
          const c = Math.trunc(f32(v * pe.f32(0x0058e384)));
          put(w, Math.trunc(c / 100) % 10 + 0x28b, 399, y, 6, 1, 1, 1, 5);
          put(w, 0x299, 409, y, 6, 1, 1, 1, 5);
          put(w, Math.trunc(c / 10) % 10 + 0x28b, 419, y, 6, 1, 1, 1, 5);
        } else {
          const nd = v < 10 ? 1 : v < 100 ? 2 : 3;
          digits(w, v, nd, 12, 0x28b, nd === 1 ? 423 : nd === 2 ? 411 : 399, y, 6, 5);
        }
        put(w, pe.i16(0x0058e358 + cmp * 2), 347, y, 6, 1, 1, 1, 5);
      } else put(w, 0x289, 387, y, 6, 1, 1, 1, 5);
    }
  }

  /** FUN_004a6d20's end: one life, flag 0xf0 (the script goes on), then READY / GO (FUN_004a6f70). */
  private begin(w: World) {
    const me = w.players?.[0];
    if (me) [me.lives, me.state] = [1, 'playing'];
    this.hits0 = me?.hits ?? 0;
    w.flags[0xf0] = 1;
    w.barsHidden = false;
    w.drillOver = false;
    this.failed = false;
    w.drillFail = 0;
    this.marks.clear();
    w.missFlag = false; // FUN_00483e50 / FUN_004aa910
    w.drillCount = 0; // FUN_004a6d20: DAT_00a1441c = 0
    if (this.block === 0xf || this.block === 0x11) {
      // FUN_004a6d20: DAT_00839558 = 0; the gauge's threshold 50 (FUN_004adaa0)
      w.drillKills = 0;
      w.gaugeThreshold = 0x32;
    }
    if (this.block === 3) {
      // FUN_004a6d20 case 3: +0x4d9 = 0, DAT_00839538 = 0
      this.killPhase = 0;
      this.attackersSeen = 0;
    }
    if (this.block === 0x15) {
      // FUN_004a6d20 case 0x15: the typing time and keys (+0x158 / +0x15c) zeroed; outside a practice run no word
      // holds a digit or a sign (FUN_004b1a50(2, @005e9e48))
      const st = statsOf(w);
      [st.typeFrames, st.typeKeys] = [0, 0];
      if (!this.st.retry && w.words) w.words.exclude = this.pe.cstr(0x005e9e48);
      this.goT = 0;
    }
    if (this.block === 0x19) {
      // FUN_004a6d20 case 0x19: the penalty record zeroed, DAT_00a3baa4 = 0
      this.penalty = { step: 0, alpha: 0, k: 0, n: 0 };
      w.trainingHit = false;
    }
    this.t = 0;
    this.step = (w2) => this.ready(w2);
  }

  private ready(w: World) {
    const t = ++this.t;
    if (t === 10) w.sound?.(0x20000140);
    if (t > 10 && t < 0x5a) put(w, 0xbd3, 346, 210, f32(0.1), 1, 1, 1, 10);
    if (t === 100) w.sound?.(0x2000013a);
    if (t > 100 && t < 0xa0) put(w, 0xbd0, 346, 210, f32(0.1), 1, 1, 1, 10);
    if (t === 0xa0) {
      if (w.words) w.words.rank = 1 + 4 * playerCount(w); // FUN_00451fc0, + 4 a player
      w.flags[0xf1] = 1;
      this.clock = this.now(w); // FUN_0040c5a0: GetTickCount
      this.step = (w2) => this.play(w2);
    }
  }

  // the drill (FUN_004a7090) -------------------------------------------------------------------------------------------

  private play(w: World) {
    this.st.playing = true;
    const me = w.players?.[0];
    // (the lives are set back to 1 after the drill's own check: block 0xf ends at 2)
    const lives = me?.lives ?? 1;
    if (me) me.lives = 1;
    // FUN_0040c5c0: (now − start) ms · 0.06 + 0.5, in 1/60 s
    let time = Math.min(0x34bbf, Math.trunc(f32(f32((this.now(w) - this.clock) * f32(0.06)) + 0.5)));
    const shots = Math.min(999, statsOf(w).shots);
    let over = false;
    if (this.block === 1) {
      if (w.words) w.words.rank = rankByShots(shots);
      this.scriptTweaks(w, shots);
      this.hud(w, shots);
      over = (me?.hits ?? 0) > this.hits0;
    } else if (this.block === 9) {
      // case 9 (Typing Speed 2): the hits landed on the HUD; past 70 the attack timer runs twice as fast
      // (FUN_004b1410(1)), past 80 it is cleared (FUN_004b1410(0)); the first hit taken ends it
      digits(w, shots, 3, 0x19, 0xe97, 279, 16, f32(0.1), 5);
      if (shots > 0x46) {
        w.attackTimer = Math.max(0, (w.attackTimer ?? 0) - 1);
        if (shots > 0x50) w.attackTimer = 0;
      }
      over = (me?.hits ?? 0) > this.hits0;
    } else if (this.block === 0x15) {
      over = this.typingSpeed3(w, me?.hits ?? 0);
    } else if (this.block === 0xf) {
      // case 0xf (Accuracy 2): the clock; the MISS marks (FUN_004aaab0 / FUN_004aab10, 48 higher); a full gauge's
      // life (2 lives) ends it; its time one less with no enemy left
      this.clockHud(w, time);
      this.takeMiss(w);
      this.missMarks(w);
      if (w.enemies === 0) time--;
      over = lives >= 2;
    } else if (this.block === 5) {
      // case 5 (Reflex 1): the hits (DAT_00a143e6: each barrel typed) and "5 − passed" (DAT_00a1441c, each barrel past
      // the edge); five past end it
      this.hud(w, shots, 0xea2);
      this.wordsLeftHud(w, 5 - (w.drillCount ?? 0), 0xe7d);
      over = (w.drillCount ?? 0) >= 5;
    } else if (this.block === 0x17) {
      over = this.specialKey3(w, me?.hits ?? 0);
    } else if (this.block === 3) {
      over = this.finalExam(w, time, me?.hits ?? 0);
    } else if (this.block === 7) {
      // case 7 (Special Key 2): the rank by the frogs typed (DAT_00a143e6: below 10 → 6, 19 → 8, 31 → 10, 43 → 12,
      // 51 → 6, 61 → 14, 71 → 15; past 80, 15 with no attack wait for 20 of every 30, else 8); the HUD (FUN_004a98a0
      // 0xb) the frogs; a hit ends it
      const h = shots;
      let rank: number;
      if (h < 10) rank = 6;
      else if (h < 0x13) rank = 8;
      else if (h < 0x1f) rank = 10;
      else if (h < 0x2b) rank = 12;
      else if (h < 0x33) rank = 6;
      else if (h < 0x3d) rank = 14;
      else if (h < 0x47) rank = 15;
      else if (h < 0x51 || (h - 0x50) % 0x1e > 0x14) rank = 8;
      else {
        rank = 15;
        w.attackTimer = 0;
      }
      if (w.words) w.words.rank = rank;
      this.hud(w, shots, 0xea3);
      over = (me?.hits ?? 0) > this.hits0;
    } else if (this.block === 0x13) {
      // case 0x13 (Reflex 3): the coin (objects/t13-coin.ts) puts its frames in the air on the clock; its fall
      // (DAT_00a11130 = 1) ends it
      this.clockHud(w, w.coinAir ?? 0);
      over = w.drillFail === 1;
    } else if (this.block === 0x11) {
      // case 0x11 (Reflex 2): every owner's word shown while on screen (FUN_004aaa40: +0x8800, box +0x4c | 0x400); a
      // citizen typed (DAT_00a11130 = 2) takes her word off the count and ends it, a zombie left at a round's end or a
      // hit (1) ends it. The HUD: the words done (FUN_004a98a0 7)
      for (const o of w.boxOwners?.() ?? []) {
        const x = o as { wordFlags?: number; flags?: number; boxStays?: boolean };
        if (x.wordFlags !== undefined && (x.flags ?? 0) & 1) [x.wordFlags, x.boxStays] = [(x.wordFlags | 0x8800) >>> 0, true];
      }
      if ((me?.hits ?? 0) > this.hits0 && w.drillFail !== 2) w.drillFail = 1; // FUN_00483770
      const st = statsOf(w);
      if (w.drillFail === 2 && !this.failed) {
        st.counts[0] = Math.max(0, (st.counts[0] ?? 0) - 1);
        this.failed = true;
      }
      this.hud(w, Math.min(999, st.counts[0] ?? 0), 0xea7);
      over = w.drillFail === 1 || w.drillFail === 2;
    } else if (this.block === 0xd) {
      // case 0xd (Accuracy 3): the rank by the words done (+0x136: below 13 → 2, 31 → 4, 61 → 6, 91 → 10, else 12,
      // past 120 15); past 210 no attack waits (FUN_004b1410(0)); a wrong key (FUN_004aaab0: the word taken, 0x5417a9)
      // or a hit ends it. No HUD of its own: the typing HUD's PERFECT shows three digits
      const n = Math.min(999, statsOf(w).counts[0] ?? 0);
      if (w.words) w.words.rank = n < 0xd ? 2 : n < 0x1f ? 4 : n < 0x3d ? 6 : n < 0x5b ? 10 : n > 0x78 ? 15 : 12;
      if (n > 0xd2) w.attackTimer = 0;
      const o = this.takeMiss(w) as { wordFlags?: number; dropWord?: boolean } | undefined;
      if (o && o.wordFlags !== undefined) {
        o.wordFlags = (o.wordFlags | 0x400) >>> 0;
        o.dropWord = true;
        w.sound?.(0x5417a9);
      }
      this.missMarks(w);
      over = o !== undefined || (me?.hits ?? 0) > this.hits0;
    } else if (this.block === 0xb) {
      // case 0xb (Accuracy 1): the words done (+0x136) and the time left of 120 s on the HUD; a wrong key on a zombie
      // takes its word for good (word flag 0x400, FUN_004b3cb0) and makes it run (+0x34 | 0x8000000), sound 0x5417a9;
      // the time's end ends it (hits don't)
      this.hud(w, Math.min(999, statsOf(w).counts[0] ?? 0), 0xea7);
      this.timeLeftHud(w, 0x1c20 - time);
      const o = this.takeMiss(w) as { wordFlags?: number; dropWord?: boolean; flags?: number } | undefined;
      if (o && o.wordFlags !== undefined) {
        o.wordFlags = (o.wordFlags | 0x400) >>> 0;
        o.dropWord = true;
        o.flags = ((o.flags ?? 0) | 0x8000000) >>> 0;
        w.sound?.(0x5417a9);
      }
      this.missMarks(w);
      over = time >= 0x1c20;
    } else if (this.block === 0x19) {
      const end = this.typingSpeed(w, time);
      if (end !== undefined) {
        over = true;
        time = end;
      }
    }
    // FUN_004a7090: the script's flag 0xf2 (DAT_00a397b2) ends it too
    if (w.flags[0xf2]) over = true;
    // '<' with 0x44 (here Esc with nothing typed): the drill is left for the select
    if (w.key === 'Escape') {
      w.drillOver = true;
      w.sound?.(0x80000000);
      w.script?.resetCamera();
      this.st.startBlock = 0;
      return;
    }
    if (!over) return;
    this.score = time;
    w.flags[0xf2] = 1;
    w.sound?.(0x80000000);
    // the script to the ending entry; the camera dropped (the queue, the fight) for the ending's own
    this.st.jump = this.ending;
    w.script?.resetCamera();
    if (w.words) w.words.exclude = ''; // FUN_004b1a50(2, 0)
    this.t = 0;
    this.step = (w2) => this.grading(w2);
  }

  /**
   * FUN_004ab5e0 (block 1): at "wait_camera_time 0x117" / "0x1a3" with the camera there and 160 hits or more, the
   * script passes the wait and the line's first spawn (24 bytes); at 0x123 / 0x1af the line's zombies move along x
   * (skeleton 0x13 +, 0x14 −) by 0, 20 or 40 by the hits. At "wait_frames 0xff" with more than 60 frames left, the
   * wait is held at 255 while a thrower still has an axe in hand or an axe flies (FUN_004ab710), else cut to 60 — the
   * next line comes 60 frames after the last axe.
   */
  private scriptTweaks(w: World, shots: number) {
    const c = w.script?.current();
    if (c?.[0] === 0x42 && c[1] === 0xff) {
      const left = w.script!.waitLeft();
      if (left !== undefined && left > 0x3c) w.script!.setWaitLeft(axesLeft(w) ? 0xff : 0x3c);
      return;
    }
    if (!c || c[0] !== 0x41 || c[1] !== w.camTime) return;
    if (c[1] === 0x117 || c[1] === 0x1a3) {
      if (shots > 0x9f) w.script!.skip(24);
    } else if (c[1] === 0x123 || c[1] === 0x1af) {
      const d = shots < 0x40 ? 0 : shots < 0xa0 ? 20 : 40;
      w.eachObject?.((o) => {
        const z = o as { skeleton?: number; place?: Placement };
        if (!z.place || (z.skeleton !== 0x13 && z.skeleton !== 0x14)) return;
        z.place.pos[0] = f32(z.place.pos[0] + (z.skeleton === 0x13 ? d : -d));
      });
    }
  }

  /**
   * FUN_004a7090 case 0x19 (Typing Speed 1): the words done (+0x136, all ranked words) set the rank (below 4 → 4, 8 → 6,
   * else 8, past 22 → 10); the clock and "30 − words" on the HUD; a hit's penalty (FUN_004aabe0). At 30 words the
   * drill is over: its time is the clock plus the penalty seconds not yet added (+0x1364's count × 60).
   */
  private typingSpeed(w: World, time: number): number | undefined {
    const n = Math.min(999, statsOf(w).counts[0] ?? 0);
    if (w.words) w.words.rank = n < 4 ? 4 : n < 8 ? 6 : n > 0x16 ? 10 : 8;
    this.clockHud(w, time);
    this.wordsLeftHud(w, 0x1e - n);
    this.stepPenalty(w);
    if (n < 0x1e) return undefined;
    return Math.trunc(f32(f32(this.penalty.n * 60) + time));
  }

  /**
   * FUN_004a7090 case 0x15 (Typing Speed 3): every owner's box held at the screen's foot (FUN_004aaa40: word flag
   * 0x4000, FUN_004ae960); FUN_004aad30: while a zombie walks its frames (behaviour 14) the countdown 0xb90 / 0xb8f /
   * 0xb8e (each second fading, sound 0xa00a9 at 179 / 119 / 59 left) with its box shown but not typed (0x10200), then
   * "GO" 0xbd0 fading over 60 frames; a zombie beyond x 435 (@0058e37c) holds the attack timer at 120 at least
   * (FUN_004b1410(3)). "10 − words" on the HUD; 10 words end it, a hit before that too (DAT_00a11130 = 1: no grade).
   */
  private typingSpeed3(w: World, hits: number): boolean {
    let sprite = 0, alpha = 0, x = 0;
    w.eachObject?.((o) => {
      const own = o as { wordFlags?: number; flags?: number; dead?: boolean; place?: Placement };
      if (own.wordFlags === undefined || own.dead || !((own.flags ?? 0) & 1)) return;
      own.wordFlags = (own.wordFlags | 0x4000) >>> 0;
      if (o instanceof Zombie && o.behaviour === 14) {
        const n = o.walkLeft;
        // +0x1364 = 60 at the countdown's first frame (n 0) — kept here all through it (one zombie at a time)
        this.goT = 0x3c;
        if (n !== 0) {
          sprite = Math.trunc((n - 1) / 0x3c) + 0xb8e;
          alpha = f32(((n - 1) % 0x3c) * f32(1 / 60));
          if (n === 0xb3 || n === 0x77 || n === 0x3b) w.sound?.(0xa00a9);
        }
        own.wordFlags = (own.wordFlags | 0x10200) >>> 0;
      } else {
        if (this.goT !== 0) {
          this.goT--;
          sprite = 0xbd0;
          alpha = f32(this.goT * f32(1 / 60));
        }
        x = own.place?.pos[0] ?? 0;
        own.wordFlags = (own.wordFlags & ~0x10200) >>> 0;
      }
    });
    if (sprite !== 0 && sprite < 0xb91) put(w, sprite, 320, 150, 1, 1, 1, alpha, 10);
    if (x > 435) w.attackTimer = Math.max(w.attackTimer ?? 0, 0x78);
    const n = Math.min(999, statsOf(w).counts[0] ?? 0);
    this.wordsLeftHud(w, 10 - n);
    if (n >= 10) return true;
    if (hits > this.hits0) this.failed = true;
    return this.failed;
  }

  /**
   * FUN_004a7090 case 3 (the Final Exam): the clock, rank 0; the kills (DAT_00a1441c) counted by phase (DAT_00839538):
   * 0 — the words done (+0x136) until 4, then 1 — each drop of the attackers (DAT_00a3ba4a) adds to them until 8, then
   * 2 — the words done − 8 until 70, then 3 — the attackers' drops again until they equal the words done (back to 0).
   * "Rest 100 − kills"; a hit ends it ungraded (DAT_00a11130 = 1); 100 kills end it.
   */
  private finalExam(w: World, time: number, hits: number): boolean {
    this.clockHud(w, time);
    if (w.words) w.words.rank = 0;
    const words = Math.min(999, statsOf(w).counts[0] ?? 0), att = w.attackers;
    const prev = w.drillCount ?? 0;
    let k = prev;
    const drops = () => {
      if (att !== this.attackersSeen) {
        if (att < this.attackersSeen) k = this.attackersSeen - att + k;
        this.attackersSeen = att;
      }
    };
    if (this.killPhase === 0) {
      k = words;
      if (words === 4) [this.attackersSeen, this.killPhase] = [att - 1, 1];
    } else if (this.killPhase === 1) {
      drops();
      if (k === 8) this.killPhase = 2;
    } else if (this.killPhase === 2) {
      k = words - 8;
      if (words - 8 === 0x3e) [this.attackersSeen, this.killPhase] = [att - 1, 3];
    } else if (prev === words) this.killPhase = 0;
    else drops();
    w.drillCount = k;
    this.wordsLeftHud(w, 100 - k);
    if (hits > this.hits0) {
      this.failed = true;
      return true;
    }
    if (k < 100) return false;
    this.failed = false;
    return true;
  }

  /**
   * FUN_004a7090 case 0x17 (Special Key 3): with every word that appeared done and the script just into its
   * "wait_frames 0x14" (DAT_00a3b2c4 = 20), a new word budget by the words done (+0x136: below 17 → 200, 25 → 300,
   * 41 → 400, 51 → 500, else 600, past 60 700) when it differs from the last (DAT_00839cbc); the rank by them (0 / 4 /
   * 8 / 10 / 12, past 60 15); a hit landed with no target held counts one more (DAT_00a1441c) and the hits are cleared
   * each frame; the HUD the words done (FUN_004a98a0 7); a hit taken ends it.
   */
  private specialKey3(w: World, hits: number): boolean {
    const st = statsOf(w), n = Math.min(999, st.counts[0] ?? 0);
    const c = w.script?.current();
    if (st.wordsPicked === st.wordsDone && c?.[0] === 0x42 && c[1] === 0x14 && w.script?.waitLeft() === 0x14) {
      const b = n < 0x11 ? 200 : n < 0x19 ? 300 : n < 0x29 ? 400 : n < 0x33 ? 500 : n > 0x3c ? 700 : 600;
      if (b !== w.words?.lastSetup?.[1]) w.words?.setup(0, b, true);
    }
    if (w.words) w.words.rank = n < 9 ? 0 : n < 0x11 ? 4 : n < 0x29 ? 8 : n < 0x33 ? 10 : n > 0x3c ? 15 : 12;
    if (st.shots > 0 && w.targets[0] === -1) w.drillCount = (w.drillCount ?? 0) + 1;
    st.shots = 0;
    this.hud(w, n, 0xea7);
    return hits > this.hits0;
  }

  /**
   * FUN_004aabe0: a hit (DAT_00a3baa4, set by FUN_004846d0) shows 0xba9 0xba8 0xbaa at (277 / 295 / 320, 150) for 90
   * frames, then every third frame they fade by 0.05 and a second goes on the clock (FUN_0040c620(1000)), five times.
   */
  private stepPenalty(w: World) {
    const p = this.penalty;
    if (p.step === 0) {
      if (w.trainingHit) {
        w.trainingHit = false;
        [p.alpha, p.k, p.n, p.step] = [1, 0x5a, 5, 1];
      }
    } else if (p.step === 1) {
      if (--p.k === 0) p.step = 2;
    } else {
      p.alpha = p.alpha < 0 ? 0 : f32(p.alpha - f32(0.05));
      if (++p.k === 3) {
        p.k = 0;
        if (p.n === 0) [p.alpha, p.step] = [0, 0];
        else {
          this.clock -= 1000; // FUN_0040c620(1000): the clock's start 1000 ms back
          p.n--;
        }
      }
    }
    if (p.alpha > 0) {
      const z = f32(0.1);
      put(w, 0xba9, 277, 150, z, 1, 1, p.alpha, 9);
      put(w, 0xba8, 295, 150, z, 1, 1, p.alpha, 9);
      put(w, 0xbaa, 320, 150, z, 1, 1, p.alpha, 9);
    }
  }

  /** FUN_004a98a0(0, time): minutes, seconds and hundredths (0xe97… two digits each, 0x18 apart) with 0xea5 / 0xea6. */
  private clockHud(w: World, t: number) {
    const z = f32(0.1);
    put(w, 0xea5, 268, 16, z, 1, 1, 1, 5);
    put(w, 0xea6, 340, 16, z, 1, 1, 1, 5);
    digits(w, Math.trunc(t / 3600), 2, 0x18, 0xe97, 220, 16, z, 5);
    digits(w, Math.trunc((t % 3600) / 60), 2, 0x18, 0xe97, 292, 16, z, 5);
    digits(w, Math.trunc((((t % 3600) % 60) * 100) / 60), 2, 0x18, 0xe97, 364, 16, z, 5);
  }

  /**
   * FUN_004a98a0(0x12, frames left): 0xe80 at (232, 76), 0xe81 at (364, 76), the seconds (rounded up) in three digits
   * 0xe72… at (285, 75) under the light colour (0x2005); the last three yellow, orange, red (@004a9dc4), each one's
   * first frame with 0xa00a9 (the 0 one's 0x20000149, at −59).
   */
  private timeLeftHud(w: World, left: number) {
    const z = f32(0.1), secs = Math.trunc((left + 0x3b) / 0x3c);
    put(w, 0xe80, 232, 76, z, 1, 1, 1, 5);
    put(w, 0xe81, 364, 76, z, 1, 1, 1, 5);
    let tint: [number, number, number] = [1, 1, 1];
    if (secs < 4) {
      if (left + 0x3b === secs * 0x3c) w.sound?.(secs === 0 ? 0x20000149 : 0xa00a9);
      tint = secs < 2 ? [1, f32(0.2), f32(0.2)] : secs === 2 ? [1, f32(0.7), f32(0.2)] : [1, 1, f32(0.2)];
    }
    digits(w, Math.max(0, secs), 3, 0x18, 0xe72, 285, 75, z, 5, tint);
  }

  /** FUN_004aaab0: a wrong key on player 1's target (DAT_00a1450e) — the flag cleared, the owner marked for 16 frames. */
  private takeMiss(w: World): object | undefined {
    if (!w.missFlag) return undefined;
    const o = w.targetOwner?.();
    if (!o) return undefined;
    w.missFlag = false;
    this.marks.set(o, 0x10);
    return o;
  }

  /**
   * FUN_004aab10: each marked owner's frames counted down; while left, "MISS" 0xbd1 blinks (frame & 4) over its view
   * anchor (+0x10c…: 320 − P · x / z, 240 − P · y / z; block 0xf 48 higher).
   */
  private missMarks(w: World) {
    for (const [o, n] of this.marks) {
      if (n < 1) {
        this.marks.delete(o);
        continue;
      }
      this.marks.set(o, n - 1);
      const a = (o as { anchor?: number[] }).anchor;
      if (!a || !(w.frame & 4)) continue;
      const P = w.projScale;
      let y = f32(240 - f32(f32(P * a[1]!) / a[2]!));
      if (this.block === 0xf) y = f32(y - 48);
      put(w, 0xbd1, f32(320 - f32(f32(P * a[0]!) / a[2]!)), y, 1, 1, 1, 1, 10);
    }
  }

  /**
   * FUN_004a98a0(0xd / 0xe / 0x10 / 0x11, n): 0xe7f and the label (0xe82 / 0xe7d / 0xe7c / 0xe7e) at (365 / 382, 75),
   * 0xe80 at (232, 76), three digits 0xe72… at (285, 75).
   */
  private wordsLeftHud(w: World, n: number, label = 0xe82) {
    const z = f32(0.1);
    put(w, 0xe7f, 365, 75, z, 1, 1, 1, 5);
    put(w, label, 382, 75, z, 1, 1, 1, 5);
    put(w, 0xe80, 232, 76, z, 1, 1, 1, 5);
    digits(w, n, 3, 0x18, 0xe72, 285, 75, z, 5);
  }

  /**
   * FUN_004a98a0(10 / 7 / 8 / 0xb, v): 0xea4 and the label (0xea1 / 0xea7 / 0xea2 / 0xea3) at the top right, the three
   * digits 0xe97… at (279, 16).
   */
  private hud(w: World, v: number, label = 0xea1) {
    const z = f32(0.1);
    put(w, 0xea4, 362, 34, z, 1, 1, 1, 5);
    put(w, label, 380, 34, z, 1, 1, 1, 5);
    digits(w, v, 3, 0x19, 0xe97, 279, 16, z, 5);
  }

  // the end -------------------------------------------------------------------------------------------------------------

  /** FUN_004a7c60: five frames on, the score and grade (not on a retry), flag 0xf4, the music 0x10000025. */
  private grading(w: World) {
    if (++this.t !== 5) return;
    const st = this.st;
    if (!st.retry && this.block === 1) {
      const v = Math.min(999, statsOf(w).shots), row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2, 3].map((k) => this.pe.i32(row + k * 4));
      this.score = v;
      this.grade = v >= th[0]! ? 0 : v >= th[1]! ? 1 : v >= th[2]! ? 2 : v >= th[3]! ? 3 : 4;
    } else if (!st.retry && this.block === 3) {
      // the time (1/60 s): ungraded (E) after a hit; else at most 280 / 320 / 360 s for A / B / C, D beyond
      const v = this.score, row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2].map((k) => this.pe.i32(row + k * 4) * 0x3c);
      this.grade = this.failed ? 4 : v <= th[0]! ? 0 : v <= th[1]! ? 1 : v <= th[2]! ? 2 : 3;
    } else if (!st.retry && this.block === 0x13) {
      // a time (1/60 s): at least the thresholds' seconds × 60
      const v = this.score, row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2, 3].map((k) => this.pe.i32(row + k * 4) * 0x3c);
      this.grade = v >= th[0]! ? 0 : v >= th[1]! ? 1 : v >= th[2]! ? 2 : v >= th[3]! ? 3 : 4;
    } else if (!st.retry && (this.block === 5 || this.block === 7)) {
      // the hits against the thresholds
      const v = Math.min(999, statsOf(w).shots), row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2, 3].map((k) => this.pe.i32(row + k * 4));
      this.score = v;
      this.grade = v >= th[0]! ? 0 : v >= th[1]! ? 1 : v >= th[2]! ? 2 : v >= th[3]! ? 3 : 4;
    } else if (!st.retry && this.block === 9) {
      // the words of rank A and B (+0x138 + +0x13a)
      const c = statsOf(w).counts, v = (c[1] ?? 0) + (c[2] ?? 0), row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2, 3].map((k) => this.pe.i32(row + k * 4));
      this.score = v;
      this.grade = v >= th[0]! ? 0 : v >= th[1]! ? 1 : v >= th[2]! ? 2 : v >= th[3]! ? 3 : 4;
    } else if (!st.retry && this.block === 0xf) {
      // a time (1/60 s): at most the thresholds' seconds × 60 for A–D, else E
      const v = this.score, row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2, 3].map((k) => this.pe.i32(row + k * 4) * 0x3c);
      this.grade = v <= th[0]! ? 0 : v <= th[1]! ? 1 : v <= th[2]! ? 2 : v <= th[3]! ? 3 : 4;
    } else if (!st.retry && (this.block === 0xb || this.block === 0xd || this.block === 0x11 || this.block === 0x17)) {
      // the words done (+0x136) against the thresholds
      const v = Math.min(999, statsOf(w).counts[0] ?? 0), row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2, 3].map((k) => this.pe.i32(row + k * 4));
      this.score = v;
      this.grade = v >= th[0]! ? 0 : v >= th[1]! ? 1 : v >= th[2]! ? 2 : v >= th[3]! ? 3 : 4;
    } else if (!st.retry && this.block === 0x15) {
      // FUN_0040a930: the frames per key (+0x158 / +0x15c) · 1000 + 0.5; under a hit 0 and E; else at most the
      // thresholds · 1000 for A / B / C, D beyond
      const s2 = statsOf(w), r = s2.typeFrames && s2.typeKeys ? f32(s2.typeFrames / s2.typeKeys) : 0;
      const v = Math.trunc(f32(f32(r * 1000) + 0.5)), row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2].map((k) => f32(this.pe.i32(row + k * 4) * 1000));
      this.score = this.failed ? 0 : v;
      this.grade = this.failed ? 4 : v <= th[0]! ? 0 : v <= th[1]! ? 1 : v <= th[2]! ? 2 : 3;
    } else if (!st.retry && this.block === 0x19) {
      // a time (in 1/60 s): at most the thresholds' seconds × 60
      const v = this.score, row = 0x0058e0b4 + this.drill * 40;
      const th = [0, 1, 2, 3].map((k) => this.pe.i32(row + k * 4) * 0x3c);
      this.grade = v <= th[0]! ? 0 : v <= th[1]! ? 1 : v <= th[2]! ? 2 : v <= th[3]! ? 3 : 4;
    }
    this.t = 0;
    w.sound?.(0x10000025);
    if (!st.retry) {
      // FUN_004aa9c0
      const g = 4 - this.grade;
      if ((st.grades[this.drill] ?? 0) < g && g < 5) st.grades[this.drill] = g;
      st.save?.();
    }
    w.flags[0xf4] = 1;
    w.barsHidden = true;
    w.drillOver = true;
    this.sawFlag5 = false;
    this.step = (w2) => this.finish(w2);
  }

  /**
   * FUN_004a83c0: "FINISH" 0xbd2; the enemies lose their words and no attack starts (the attack timer, 300 frames of
   * grace); after the script's flag 0xf5 and 180 frames on — a retry back to the select, else the results.
   * From frame 30 the enemies go: zombies behaviour 10 (removed at once, +0x1370 | 0x80000000), the agile
   * skeleton 0x19 behaviour 6 (gone at once), the water creatures 0x1d state 6, the thrown axes their fly-off (state 3), chest creatures
   * fall (6), frogs are knocked away (8).
   */
  private finish(w: World) {
    this.t++;
    put(w, 0xbd2, 320, 210, f32(0.1), 1, 1, 1, 10);
    if (this.block === 0xd) {
      // FUN_004a83c0, Accuracy 3: no attack waits; while the camera's time is below 0x5b every owner loses its word,
      // and a skeleton-6 zombie standing (behaviour 2) goes to its attack (3) on player 1
      restartAttackTimer(w);
      if (w.camTime < 0x5b) {
        for (const o of w.boxOwners?.() ?? []) {
          const x = o as { wordFlags?: number; dropWord?: boolean };
          if (x.wordFlags === undefined) continue;
          x.wordFlags = (x.wordFlags | 0x400) >>> 0;
          x.dropWord = true;
          if (o instanceof Zombie && o.skeleton === 6 && o.behaviour === 2) {
            [o.behaviour, o.state] = [3, 0];
            o.victim = 0;
          }
        }
      }
    }
    if (!this.sawFlag5 && [1, 3, 7, 0x15, 0x17].includes(this.block)) {
      restartAttackTimer(w);
      const me = w.players?.[0];
      if (me) me.grace = 300;
      w.eachObject?.((o) => {
        const owner = o as { wordFlags?: number; dropWord?: boolean };
        if (owner.wordFlags === undefined) return;
        owner.wordFlags = (owner.wordFlags | 0x400) >>> 0;
        owner.dropWord = true;
        if (this.t <= 0x1d) return;
        if (o instanceof ThrownItem) {
          if (o.model >= 0x271 && o.model <= 0x278 && o.behaviour !== 3) [o.behaviour, o.state] = [3, 0];
        } else if (o instanceof Frog) {
          o.knockAway(); // skeleton 0x1b: state data +4 = 8
        } else if (o instanceof ChestCreature) {
          o.drop(); // model 0x207e: +0x1314 = 6
        } else if (o instanceof Zombie) {
          o.stopHum(w); // FUN_00445700
          if (o.behaviour !== 6) {
            [o.behaviour, o.state] = [10, 0];
            o.flags2 = (o.flags2 | 0x80000000) >>> 0;
          }
        } else if (o instanceof AgileZombie) {
          // skeleton 0x19: 6, gone at once
          if (o.behaviour !== 6) {
            const lean = o.skeleton === 0x19;
            [o.behaviour, o.state] = [lean ? 6 : 10, 0];
            o.flags2 = (o.flags2 | (lean ? 0x200000 : 0x80000000)) >>> 0;
          }
        } else if (o instanceof Eel) {
          o.state = 6; // skeleton 0x1d: no more attacks
        }
      });
    }
    if (!this.sawFlag5 && w.flags[0xf5]) {
      // FUN_004a83c0 at the script's flag 0xf5: DAT_00a14048 | 0x20; outside a practice run the stage's models are
      // unloaded (FUN_004884b0) and the results' loaded — the scene goes
      this.sawFlag5 = true;
      if (!this.st.retry) w.sceneOff = true;
    }
    if (this.t > 0xb4 && this.sawFlag5) {
      if (this.st.retry) {
        this.st.startBlock = 0;
        w.flags[0xf6] = 1;
        return;
      }
      w.setHudMode?.(7); // DAT_00a3e7b4 = 7: the letterbox back to its mode before the ending's 8 (4, hidden here)
      this.enterRecord(w);
      this.step = (w2) => this.results(w2);
    }
  }

  // the results (FUN_004a8750, FUN_004a8900, FUN_004a9de0) ---------------------------------------------------------------

  /**
   * FUN_004a8750: the score into the drill's top 5 — higher is better in blocks 1 5 7 9 0xb 0xd 0x11 0x13 0x17, lower
   * (an empty place counts as beaten) in 3 0xf 0x15 0x19; 0 never goes in; the ones below move down, the name empty.
   * The grade goes first in the 30 past grades, the plays + 1 (at most 99); then the pages (the name entry when a place
   * was taken; sound 0x36a9).
   */
  private enterRecord(w: World) {
    const rec = this.st.records[this.drill]!, v = this.score;
    const higher = [1, 5, 7, 9, 0xb, 0xd, 0x11, 0x13, 0x17].includes(this.block);
    const lower = [3, 0xf, 0x15, 0x19].includes(this.block);
    this.rank = 5;
    for (let i = 0; i < 5 && (higher || lower); i++) {
      const cur = rec.top[i]!.score;
      if ((higher ? cur < v : cur === 0 || v < cur) && v !== 0) {
        rec.top.splice(i, 0, { score: v, name: '' });
        rec.top.length = 5;
        this.rank = i;
        break;
      }
    }
    rec.history.unshift(this.grade);
    rec.history.length = Math.min(rec.history.length, 30);
    rec.plays = Math.min(99, rec.plays + 1);
    this.turnT = 1;
    this.page = 0;
    this.entry = this.rank < 5 ? new NameEntry(this.rank, { insert: 0x736a9, ask: 0x536a9 }) : undefined;
    this.layouts = new LayoutPainter(this.pe);
    w.sound?.(0x36a9);
  }

  /**
   * FUN_004a8900: the book turns a page in 60 frames (0x136a9 to pages 1–2, 0x236a9 on); on page 2 with a place taken
   * the name entry (FUN_00402310: letters 0x736a9, deleting 0x936a9; Enter asks "Is this name OK?" — 0x536a9, NO
   * circled; YES stores it, 0x3016a9); else Enter / Esc turn on. Closed (page 3): 0x336a9, the records saved, the
   * practice question.
   */
  private results(w: World) {
    const e = this.entry;
    w.nameEntry = undefined;
    if (this.turnT > 0) {
      if (++this.turnT > 0x3c) {
        this.turnT = 0;
        this.page++;
      }
    } else if (this.page === 2 && e) {
      if (e.step(w)) {
        this.st.records[this.drill]!.top[this.rank]!.name = e.name.slice(0, 5);
        this.entry = undefined;
      } else if (e.view(w.frame).mode !== 0) w.nameEntry = e.view(w.frame); // FUN_00498fb0 in mode 0x20
    } else if (w.enter || w.key === 'Escape') {
      this.turnT = 1;
      w.sound?.(this.page < 2 ? 0x136a9 : 0x236a9);
    }
    this.drawPage(w, f32(f32(this.turnT * f32(1 / 60)) + this.page));
    if (this.page === 3 && !this.entry) {
      w.sound?.(0x336a9);
      this.st.save?.();
      w.viewItems = undefined;
      w.sound?.(0x536a9);
      this.choice = 2;
      this.step = (w2) => this.practiceMenu(w2);
    }
  }

  /** FUN_004a9de0: the book and the page at `pos` (below 1.5 the scores, past it the records). */
  private drawPage(w: World, pos: number) {
    const pe = this.pe, L = this.layouts!, drill = this.drill, kind = i8(pe, 0x0058def8 + drill);
    const L1 = 0x005dda90, L2 = 0x005de8c8, L3 = 0x005e0198, L4 = 0x005e0cc0, DASH = 0x005dee90;
    const D1 = 0x005db200, D2 = 0x005daf70, UNITS = 0x005e90c0, Z = f32(30.2);
    const a = drawBook(w, pe, 0x005e9e40, pos, 4, L);
    put(w, pe.i16(0x0058df24 + drill * 2), 361, 34, Z, 1, 1, a, 5);
    put(w, pe.i16(0x0058df08 + drill * 2), 511, 31, Z, 0.75, 0.75, a, 5);
    put(w, 0xe2e, 49, 157, Z, 1, 1, a, 5);
    put(w, 0xe30, 49, 208, Z, 1, 1, a, 5);
    put(w, 0xe2f, 49, 261, Z, 1, 1, a, 5);
    L.use(0xe29, L1, a);
    L.setDigit(L1, 3, 0x005da880, this.grade + 2);
    L.draw(w, 0, 4);
    if (this.rank < 5) {
      L.setNumber(L1, 5, 1, true, D1, this.rank + 1);
      L.setDigit(L1, 4, D1, this.rank < 4 ? this.rank + 10 : 13);
      L.draw(w, 4, 2);
    } else L.element(w, 0xe29, 0x005e8c10, 0, a);
    const v = this.score;
    if (kind === 5) {
      L.use(0xe29, L1, a);
      this.time(L1, 6, D1, v);
      L.draw(w, 6, 8);
    } else if (kind === 6) {
      L.use(0xe29, L1, a);
      this.time6(L1, 0x68, D1, v);
      L.draw(w, 0x68, 6);
    } else {
      L.use(0xe29, L2, a);
      L.setNumber(L2, 0x38, 3, false, D1, v);
      L.draw(w, 0x38, 3);
      L.setDigit(L2, 0x3b, UNITS, (v > 1 ? 1 : 0) + 0xb + kind * 2);
      L.drawOne(w, 0x3b);
    }
    const st = statsOf(w);
    if (pos < 1.5) {
      // the scores: the grade's mark, the grade thresholds, the words, accuracy, reaction, frames per key, worst keys
      put(w, 0xb12, 39, 327, Z, 1, 1, a, 5);
      put(w, 0xe2d, 111, this.grade * 0x16 + 0x148, Z, 1, 1, a, 5);
      L.drawRange(w, 0xe29, L1, 0xe, 10, a);
      L.use(0xe29, L2, a);
      for (let k = 0; k < 5; k++) {
        if (k === 4 && (drill === 0xc || drill === 2)) {
          L.drawAll(w, 0xe29, 0x005e9110, a);
          continue;
        }
        const th = pe.i32(0x0058e0b4 + (drill * 10 + k) * 4);
        if (kind === 6) {
          const t = Math.trunc((th * 10) / 6);
          L.setNumber(L2, 0x50 + k * 4, 1, false, D2, Math.trunc(t / 100) % 10);
          L.setNumber(L2, 0x52 + k * 4, 1, false, D2, Math.trunc(t / 10) % 10);
          L.draw(w, 0x50 + k * 4, 4);
        } else {
          L.setNumber(L2, 0x3c + k * 4, 3, false, D2, th);
          L.draw(w, 0x3c + k * 4, 3);
          L.setDigit(L2, 0x3f + k * 4, UNITS, (kind === 5 || th < 2 ? 0 : 1) + kind * 2);
          L.drawOne(w, 0x3f + k * 4);
        }
      }
      L.setNumber(L2, 0x10, 3, false, D2, Math.min(999, st.wordsPicked));
      L.draw(w, 0x10, 3);
      L.setNumber(L2, 0x13, 3, false, D2, Math.min(999, st.wordsDone));
      L.draw(w, 0x13, 3);
      const flags = pe.u8(0x0058e2e4 + drill);
      if (flags & 1) {
        // FUN_00484dc0: the accuracy, correct keys · 100 / keys
        L.setNumber(L2, 0x16, 3, false, D2, st.keys ? Math.trunc((st.correct * 100) / st.keys) : 0);
        L.draw(w, 0x16, 4);
      } else L.drawRange(w, 0xe29, DASH, 0xc, 3, a);
      if (flags & 2) {
        // the frames from a word's appearance to its first key, on average (+0x16c / +0x170): s.cc
        const r = st.reactCount ? Math.trunc(st.reactSum / st.reactCount) : 0;
        L.setNumber(L2, 0x1a, 2, false, D2, Math.trunc(r / 60));
        L.setNumber(L2, 0x1d, 2, true, D2, Math.trunc(((r % 60) * 100) / 60));
        L.draw(w, 0x1a, 5);
      } else L.drawRange(w, 0xe29, DASH, 0x11, 3, a);
      if (flags & 4 && kind === 6) {
        // kind 6: the score · 0.001 as trunc(q / 60) and trunc((q − that) · 1.6667 + 0.5)
        const q = f32(v * f32(0.001)), x = Math.trunc(f32(q * f32(1 / 60)));
        L.setNumber(L2, 0x1f, 2, false, D2, x);
        L.setNumber(L2, 0x22, 2, true, D2, Math.trunc(f32(f32(f32(q - x) * f32(1.6666666)) + 0.5)));
        L.draw(w, 0x1f, 5);
      } else if (flags & 4) {
        // FUN_0040a930: typing frames per key; shown as trunc(v / 60) and trunc((v − v / 60) · 1.6667) as the exe has it
        const r = st.typeFrames && st.typeKeys ? f32(st.typeFrames / st.typeKeys) : 0, q = f32(r * f32(1 / 60));
        L.setNumber(L2, 0x1f, 2, false, D2, Math.trunc(q));
        L.setNumber(L2, 0x22, 2, true, D2, Math.trunc(f32(f32(r - q) * f32(1.6666666))));
        L.draw(w, 0x1f, 5);
      } else L.drawRange(w, 0xe29, DASH, 0x16, 3, a);
      // FUN_00402260: the five keys waited on most, each with its share of their sum
      const worst = worstKeys(st), sum = worst.reduce((n, k) => n + k.count, 0);
      for (let i = 0; i < 5; i++) {
        const e = 0x24 + i * 3, k = worst[i];
        if (!k) {
          L.drawRange(w, 0xe29, DASH, e - 0xb, 3, a);
          continue;
        }
        L.setNumber(L2, e, 3, false, D2, Math.trunc((k.count * 100) / sum));
        L.draw(w, e, 3);
        L.text(L2, 0x33 + i, k.key, 1);
        L.draw(w, 0x33 + i, 1);
      }
      return;
    }
    // the records: the name being typed, the top 5, the plays and the grade graph
    const rec = this.st.records[drill]!;
    L.use(0xe29, L3, this.entry ? a : f32(a * 0.5));
    for (const k of [0, 1, 2, 4]) L.show(L3, k, false);
    L.draw(w, 0, 7);
    if (this.entry && this.entry.view(w.frame).mode === 0) {
      const c = w.frame & 0x1f, b = w.frame & 0x10 ? c : 0x1f - c;
      put(w, 0x288, 40, 352, Z, 1, 1, f32(b * f32(1 / 31) * a), 5);
    }
    if (this.rank < 5) {
      L.text(L3, 7, this.entry ? this.entry.name : (rec.top[this.rank]?.name ?? ''), 5);
      L.draw(w, 7, 5);
    }
    L.use(0xe29, L3, a);
    L.draw(w, 0x11, 10);
    for (let r = 0; r < 5; r++) {
      const e = rec.top[r]!;
      L.use(0xe29, L3, a);
      L.text(L3, 0x1b + r * 5, e.name || '     ', 5);
      L.draw(w, 0x1b + r * 5, 5);
      if (kind === 5) {
        this.time(L3, 0x3c + r * 8, D2, e.score);
        L.draw(w, 0x3c + r * 8, 8);
      } else if (kind === 6) {
        this.time6(L3, 0x68 + r * 6, D2, e.score);
        L.draw(w, 0x68 + r * 6, 6);
      } else {
        L.use(0xe29, L4, a);
        L.setNumber(L4, 0x3a + r * 4, 3, false, D2, e.score);
        L.draw(w, 0x3a + r * 4, 3);
        L.setDigit(L4, 0x3d + r * 4, UNITS, (e.score > 1 ? 1 : 0) + kind * 2);
        L.drawOne(w, 0x3d + r * 4);
      }
    }
    const n = rec.plays;
    if (n === 0) L.drawRange(w, 0xe29, L4, 0x34, 2, a);
    else {
      L.setNumber(L3, 100, 2, false, D2, n);
      const u = n % 10;
      L.setDigit(L3, 0x66, D2, u === 0 || u > 3 || n < 0x15 ? (n < 4 ? n + 0xc : 0x10) : u + 0xc);
      L.drawRange(w, 0xe29, L3, 100, 4, a);
    }
    this.graph(w, rec, a);
  }

  private time(addr: number, e: number, table: number, v: number) {
    layoutTime(this.layouts!, addr, e, table, v);
  }

  private time6(addr: number, e: number, table: number, v: number) {
    layoutTime6(this.layouts!, addr, e, table, v);
  }

  /** FUN_004a3a20(record, 1). */
  private graph(w: World, rec: DrillRecord, a: number) {
    gradeGraph(w, this.pe, rec, 1, a);
  }

  /**
   * FUN_004a8c00 with FUN_00498fb0(0, choice = 1, 1) in mode 0x40: "Do you want to practice your worst keys?" 0xbc5,
   * YES (1) / NO (2), NO first; Enter takes it, Esc is NO, Up / Down move the circle.
   */
  private practiceMenu(w: World) {
    if (this.choice < 3) {
      put(w, 0xe36, 0, 0, f32(30.186), 80, 60, 0.5, 5);
      put(w, 0xbc6, 320, 240, f32(10.185), 1, 1, 1, 10);
      put(w, 0xbc7, 192, 237, f32(10.1830), 1, 1, 1, 5);
      put(w, 0xbc5, 192, 179, f32(10.1830), 1, 1, 1, 5);
      put(w, 0xbcd, 289, 242, f32(10.1830), 1, 1, 1, 5);
      put(w, 0xbc9, 288, 268, f32(10.1830), 1, 1, 1, 5);
      put(w, 0xbcc, 258, this.choice === 1 ? 243 : 270, f32(10.1840), 1, 1, 1, 5);
      if (w.enter) {
        w.sound?.(0x3016a9);
        this.choice += 2;
      } else if (w.key === 'Escape') {
        w.sound?.(0x3016a9);
        this.choice = 4;
      } else if (w.key === 'ArrowDown') {
        w.sound?.(0x3e16a9);
        this.choice = 2;
      } else if (w.key === 'ArrowUp') {
        w.sound?.(0x3e16a9);
        this.choice = 1;
      }
      if (this.choice === 3) this.t = 0x1e;
      return;
    }
    if (this.choice === 3) {
      // FUN_004a8d90: 30 frames, then the practice run (DAT_00839554 = its block; the briefing skipped)
      if (--this.t > 0) return;
      // the five worst keys (FUN_00402260, with a count) → DAT_00839544
      this.st.keys = worstKeys(statsOf(w)).map((k) => k.key).join('');
      this.st.retry = this.block;
      statsOf(w).shots = 0;
      w.flags[0xf6] = 1;
      this.st.startBlock = this.block;
      this.choice = 5;
      return;
    }
    if (this.choice === 4) {
      w.flags[0xf6] = 1;
      this.st.startBlock = 0;
      this.choice = 5;
    }
  }
}

/** FUN_004a7090 case 1: the rank DAT_00a3b856 by the hits landed. */
export function rankByShots(v: number): number {
  const steps: [number, number][] = [[0x11, 0], [0x21, 2], [0x31, 2], [0x41, 4], [0x51, 4], [0x61, 6], [0x71, 6], [0x81, 8], [0x91, 8], [0xa1, 10], [0xad, 11], [0xb9, 12], [0xc5, 13]];
  for (const [lim, r] of steps) if (v < lim) return r;
  return v > 0xd0 ? 15 : 14;
}

/**
 * FUN_004ab710: over DAT_00a3b280's owners, the items in kind-7 throwers' hands (skeletons 0x13 / 0x14) and the axes
 * (models 0x271–0x278) not yet typed (+0x1314 ≠ 3).
 */
function axesLeft(w: World): number {
  let n = 0;
  for (const o of w.boxOwners?.() ?? []) {
    if (o instanceof Zombie) n += o.itemsInHand();
    else if (o instanceof ThrownItem && o.behaviour !== 3 && o.model > 0x270 && o.model < 0x279) n++;
  }
  return n;
}

/** FUN_004a3320: a time in 1/60 s as minutes, seconds and hundredths (two digits each, three elements apart). */
export function layoutTime(L: LayoutPainter, addr: number, e: number, table: number, v: number) {
  L.setNumber(addr, e, 2, false, table, Math.trunc(v / 3600));
  L.setNumber(addr, e + 3, 2, true, table, Math.trunc((v % 3600) / 60));
  L.setNumber(addr, e + 6, 2, true, table, Math.trunc((((v % 3600) % 60) * 100) / 60));
}

/** FUN_004a33e0: q = v · 0.001; trunc(q / 60) in two digits, trunc((q − that) · 16.667 + 0.5) in three (zeros kept). */
export function layoutTime6(L: LayoutPainter, addr: number, e: number, table: number, v: number) {
  const q = f32(v * f32(0.001)), x = Math.trunc(f32(q * f32(1 / 60)));
  L.setNumber(addr, e, 2, false, table, x);
  L.setNumber(addr, e + 3, 3, true, table, Math.trunc(f32(f32(f32(q - x) * f32(16.666666)) + 0.5)));
}

/**
 * FUN_004a3a20(record, side): the last plays' grades (at most 30, the newest at the right): points 0x4b0 (0x4b1 past 8
 * plays) at x = 226 − (226i / n + 113 / n) + (side ? 365 : 64), y = @005e9cb4[grade % 5], turned half round; joined by
 * lines (FUN_004a3b70: sprite 0x4ad from the point before, rotated, 1/8 of its length and of the width 8 — 4 past 8
 * plays — times the alpha, under the light (0.25, 0.58, 0.21)).
 */
export function gradeGraph(w: World, pe: PeImage, rec: DrillRecord, side: number, a: number) {
  const plays = rec.plays, n = Math.min(plays, 30, rec.history.length);
  const width = plays > 8 ? 4 : 8, id = plays !== 8 && plays > 7 ? 0x4b1 : 0x4b0;
  let px = 0, py = 0;
  for (let i = 0; i < n; i++) {
    const x = f32(f32(226 - f32(Math.trunc((i * 0xe2) / n) + f32(113 / n))) + (side ? 365 : 64));
    const y = pe.i16(0x005e9cb4 + (rec.history[i]! % 5) * 2);
    put(w, id, x, y, f32(30.2), -1, -1, a, 10);
    if (i > 0) {
      const dx = f32(x - px), dy = f32(py - y);
      const rot = (Math.trunc(Math.atan2(dy, dx) * 10430.378350470453) << 16) >> 16;
      (w.sprites2d ??= []).push({
        id: 0x4ad, x: px, y: py, z: f32(30.21), sx: f32(Math.hypot(dx, dy) * 0.125), sy: f32(width * a * 0.125), alpha: 1, anchor: 9,
        rot, tint: [f32(0.2509804), f32(0.5803922), f32(0.21176471)],
      });
    }
    px = x;
    py = y;
  }
}
