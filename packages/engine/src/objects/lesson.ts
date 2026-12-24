/**
 * Tutorial mode (Mode Select → Tutorial: DAT_00a3e760 = 2; stage index 8, lesevtbl.bin; FUN_004515a0 → DAT_00a10c08 = 8).
 *
 * The file: block 0 the lesson menu, blocks 1 / 3 / 5 / 7 / 9 the lessons (block 11 is never reached). Each block's
 * entry 0 spawns the lesson task, type 0x6f (`FUN_0049b4d0`), whose record param (obj +0x11c) picks what it is: 0 the
 * menu (`FUN_0049dce0` → `FUN_0049ddf0`), 1…5 a lesson (`FUN_0049b550`). The menu's five cards, in order
 * (@0058cf14 sprites, @0058cf08 blocks, local list {0, 1, 4, 2, 3} the lesson id DAT_00a39670):
 *   Lesson 1 "basic finger movements" (id 0, block 1), Lesson 2 "key positions" (id 1, block 3), Lesson 3 "select
 *   only the keys you want" (id 4, block 9), Lesson 4 "touch-type quickly" (id 2, block 5), Lesson 5 FREE (id 3,
 *   block 7). How many are open (+0x1370): 2; 3 once lessons 1 and 2 are past their 4th part (DAT_00a3e5da / db > 3);
 *   4 once Lesson 3 has been visited (DAT_00a3e5dc); 5 once Lesson 4's first part is done (DAT_00a3e5dd). These
 *   bytes are saved (the port: local storage).
 *
 * A lesson: the keyboard task (`FUN_0049eed0` / `FUN_0049ef30`, DAT_00839428) flies in and opens; everything waits on
 * its state 4. The instructor (skeleton 0x39, `FUN_0049c0c0`) walks in on the first visit and stands at (14, −12, 0).
 * A part menu (`FUN_0049cd20`, @0058d4d0[id]: parts and "Return") runs the part's script: the lesson task points the
 * event script at entry (part + 2) of its block (`FUN_0049d070` → DAT_00a39668) and sets flag 0xf1 (DAT_00a397b1).
 * While a part runs (`FUN_0049d1b0`) the flags DAT_00a396c0[0…9] the script sets (op 0x48) run their task each frame
 * (@005e9a40): 0 the instructor's motion 0x343, 4 the home-row hands (`FUN_0049b3c0`), 5 the stats cleared, 6 a two
 * frame "clear" pulse (`FUN_00499740`: panels and key prompts end on it), 7 the drill (`FUN_00499770`), 8 lesson
 * figures, 9 the results (`FUN_0049ac40`). Flag 0xf2 ends the part → "RETRY? YES / NO" (`FUN_0049d350`); flag 0xf4
 * (the part "Return") flies the keyboard out and goes back to the menu (`FUN_0049db40`).
 * The camera (`FUN_0049b790`): mode (1, 3), eye (0, 3, −40) looking at (0, 3, 0).
 *
 * 2D sprites (FUN_00493df0 / FUN_00493d60: id, x, y on 640 × 480, z, scale x / y, alpha, flags — 10 centred, 5 / 0
 * top-left, 9 left and middle, 0x17 right-aligned and flipped) — all of them behind the 3D (z 1…300).
 *
 * Lesson 4 (block 5) ends in `FUN_0049d7f0`'s menu; FREE (block 7) starts at its settings (`FUN_0049b8a0`) and runs the
 * zombie words drill (`FUN_0049a140`).
 *
 * The Options' Keyboard Type (DAT_00a3c1e6, 1 = UK) picks the keyboard: other key models (@005e9aa4 + 8), key slots
 * (@0058d8b4), special keys (@0058de3c), Shift sides (@005e9adc), letters (@0058db44), key runs and sets. The pound sign
 * is the character 0x7f there.
 */
import { identity, invert, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type LessonPanel, type PeImage, type SpawnRecord } from '@ttotd/formats';
import { playerCount } from '../core/two-players.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { statsOf } from '../core/stats.ts';
import type { Sprite2D } from './training.ts';
import type { Zombie } from './t30-zombie.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** The menu's cards: block (@0058cf08) and lesson id (FUN_0049ddf0's local list). */
export const LESSON_BLOCKS = [1, 3, 9, 5, 7];
export const LESSON_IDS = [0, 1, 4, 2, 3];
const MENU_CARDS = [0xd07, 0xd08, 0xd0a, 0xd09, 0x7c0]; // @0058cf14
const MENU_TEXT: [number, number, number][] = [[0xcef, 210, 394], [0xcf0, 210, 394], [0xcf3, 210, 377], [0xcf1, 210, 394], [0xcf2, 210, 377]]; // @0058d5e0
/** Part menus (@0058d4d0[id]: first sprite of each pair — +1 not selected) and the after-part menus (@0058d5a0). */
const PARTS = [[0xc27, 0xc29, 0xc2b, 0xc2d, 0xc2f], [0xc84, 0xc86, 0xc88, 0xc8a, 0xc8c], [0xcb1, 0xcb2], [0xcc9, 0xccb, 0xccd, 0xccf, 0xcc7, 0xcd1], [0xc86, 0xc88, 0xc8a, 0xc8c]];
const AFTER = [[0xc72, 0xc55], [0xc72, 0xc55], [0xcb1, 0xcb3, 0xcb5], [0xc72, 0xc55], [0xc72, 0xc55]];
const PART_VOICE = [0x2000009b, 0x200000af]; // @0058d55c
const TITLE = [0xc26, 0xc83, 0xcc6, 0xcec, 0xcb0]; // @0058d040
const SUBTITLE = [0xc20, 0xc77, 0xcad, 0xceb, 0xddd]; // @0058cfe8
const SUBTITLE0 = [0xddd, 0, 0xc21, 0xc23, 0xc24, 0xc25, 0xc22]; // @0058cff8[entry]
const SUBTITLE1 = [0xc75, 0xc74, 0xc76, 0xc78, 0xc79, 0xc7a, 0xc7b, 0xc7c, 0xc7d, 0xc7e, 0xc7e, 0xc7e, 0xc22, 0xc22, 0xc22, 0xc78, 0xc79, 0xc7a, 0xc7b, 0xc7c, 0xc7d, 0xc7f, 0xc80]; // @0058d008
const HINTS = [0, 0xda1, 0xd9f, 0xda3]; // @0058d038
/** Lesson 2's key sets (@005e9a18, entries 2…6), their lengths (@0058d2f2), subsets (@0058d2fa), limits (@0058d312). */
const L2_KEYS = ['FJAIUEOKSTNHMYRWD', 'WERTASDFGCVYUIOHJKNM1234567890QZXPL', "-=[];',./!@#$%^&*()_+{}:\"?", 'FJAIUEOKSTNHMYRWDWERTASDFGCVYUIOHJKNM1234567890QZXCVPL[]!%{}?', '1234567890[]!%{}?#'];
const L2_LEN = [126, 63, 17, 35, 26, 61, 18, 0];
const L2_SUB = [0, 0, 7, 20, 9, 0, 0, 0];
/** The keyboard's per-frame flashes (@005e9a84 groups of key slots, @0058dc60 sizes). */
const GROUPS = [[1, 2, 3, 4, 5, 0x22, 0x29, 0x11, 0x23, 0x26], [0xa, 0x24, 0x10, 0x13, 0x14, 0x2c, 0x2a, 0xe, 0x28, 0xb], [6, 7, 8, 9, 0, 0x16, 0x2b, 0x27, 0x17, 0x1f, 0x20, 0x12, 0x1a, 0x1b], [0x2f, 0x2e, 0xf, 0x15, 0x18, 0x19, 0x1c, 0x1d, 0x1e, 0x21, 0x25, 0x2d]];
/** Key colours (@0058ddf8): 0 white, 1 red, 2 yellow, 3 green, 4 blue. */
const COLOURS: Vec3[] = [[1, 1, 1], [1, f32(0.3), f32(0.3)], [1, 1, f32(0.3)], [f32(0.3), 1, f32(0.3)], [f32(0.3), f32(0.3), f32(1.2)]];
/** Special keys (@0058de34): 0 left Shift, 1 right Shift, 2 the '(' key's model, 3 left Shift (+ right, FUN_0049edb0). */
const SPECIAL = [0x1c17, 0x1c18, 0x1bdf, 0x1c17];
/** Shift side per character (@005e9ab4): 1 left, 0 right; others 2 (none). */
const SHIFT_SIDE: Record<string, number> = { '!': 1, '@': 1, '#': 1, $: 1, '%': 1, '&': 0, '^': 0, '*': 0, '(': 0, ')': 0, _: 0, '+': 0, '{': 0, '}': 0, ':': 0, '"': 0, '<': 0, '>': 0, '?': 0 };
/** The UK keyboard's (@0058de3c, @005e9adc; 0x7f the pound sign). */
const SPECIAL_UK = [0x1cf1, 0x1cf2, 0x1ceb, 0x1cf1];
const SHIFT_SIDE_UK: Record<string, number> = { '!': 1, '"': 1, '\x7f': 1, $: 1, '%': 1, '&': 0, '^': 0, '*': 0, '(': 0, ')': 0, '+': 0, '|': 0, '{': 0, '}': 0, ':': 0, '@': 0, '~': 0, '<': 0, '>': 0, '?': 0 };
/** Its Lesson 1 runs (parts 4 and 5), and Lesson 2's third key set (@0058d2d8), lengths (@0058d302), subsets (@0058d30a). */
const UK_RUNS: Record<number, number> = { 4: 0x0058d150, 5: 0x0058d1ec };
const L2_KEYS_UK = L2_KEYS.map((k, i) => (i === 2 ? "-=[];',./#!\"\x7f$%^&*()_+{}:@~?" : k));
const L2_LEN_UK = [0, 0, 17, 35, 28, 61, 18, 0];
const L2_SUB_UK = [0, 0, 7, 20, 10, 0, 0, 0];
const UK_PANELS: Record<number, number> = { 0xc40: 0xc41, 0xc42: 0xc43, 0xc44: 0xc45 };
/** The rating per slowest key (@0058d074[t / 30], at most 12). */
const RATING_COUNT = 13;

export interface LessonState {
  /** DAT_00a39670. */
  id: number;
  /** DAT_00839428: the keyboard task. */
  kb?: Keyboard;
  /** DAT_00a3e5da + n: parts done per lesson id (saved). */
  progress: number[];
  /** DAT_0083940c: the menu's card. */
  menuCursor: number;
  /** DAT_0083942c: progress to save when the keyboard leaves. */
  dirty: boolean;
  save?: () => void;
  /** The key models' colours (FUN_00489140 on their meshes). */
  keyColor: Map<number, Vec3>;
  /** Shift keys held (FUN_00453eb0 bits 0x02 / 0x20). */
  shiftL: boolean;
  shiftR: boolean;
  /** The other keys held (DAT_00818008), the first pressed first: by physical key, the character it gave. */
  held: Map<string, string>;
  /** DAT_00a3c1e6 = 1: the UK keyboard. */
  uk?: boolean;
  /** DAT_0087b940[5]: presses by time band; DAT_0087b954 their total; DAT_00839324[key] the last time per key. */
  counts: number[];
  total: number;
  perKey: Int32Array;
  /** DAT_00839320: per-slot counters (byte 0xff: the HUD's variant). */
  marks: Uint8Array;
  /** DAT_008393c8: the five slowest keys {time, key}. */
  slowest: { t: number; c: number }[];
  /** DAT_00839328: the next key of a fixed drill. */
  seq: number;
  /** DAT_008393fa / f8: a short pause after a prompt ends. */
  lastCount: number;
  pause: number;
  /** The camera (FUN_0040e1b0's eye / target), while a lesson runs. */
  cam?: { eye: Vec3; target: Vec3 };
  /** Requests to the game: point the script at a block entry, back to op 0x70's place, start a lesson, leave. */
  jump?: number;
  restore?: boolean;
  startBlock?: number;
  exit?: 'menu' | 'modes';
  /** Typing is on (not a menu, a briefing or results): the host keeps Esc for cancelling a word and quits by another key. */
  playing?: boolean;
  /** Lesson 3's keys (FUN_0049c470: up to 8) and repeats. */
  custom: { keys: string; repeats: number };
  /** +0x136c: the hint under the title (0 none, 1 "SELECT / OK", 2 "PRESS Enter", 3 "SKIP Enter"). */
  hint: number;
  /** Flag 9 seen by the lesson (DAT_00a396c9 for Lessons 1 / 4): the figures go. */
  figuresOff?: boolean;
}

export function newLessonState(progress?: number[]): LessonState {
  return {
    id: 0, progress: progress ?? [0, 0, 0, 0, 0], menuCursor: 0, dirty: false, keyColor: new Map(), shiftL: false, shiftR: false, held: new Map(),
    counts: [0, 0, 0, 0, 0], total: 0, perKey: new Int32Array(256), marks: new Uint8Array(256), slowest: [], seq: 0, lastCount: 0, pause: 0,
    custom: { keys: '', repeats: 1 }, hint: 0,
  };
}

// --- input -----------------------------------------------------------------------------------------------------------

/** The pad bits a lesson reads (DAT_00a3ba28): 0x10 up, 0x20 down, 0x40 left, 0x80 right, 8 decide, 2 cancel. */
function pad(w: World): number {
  let b = w.enter ? 8 : 0;
  if (w.key === 'ArrowUp') b |= 0x10;
  else if (w.key === 'ArrowDown') b |= 0x20;
  else if (w.key === 'ArrowLeft') b |= 0x40;
  else if (w.key === 'ArrowRight') b |= 0x80;
  else if (w.key === 'Escape') b |= 2;
  return b;
}
/** A printable key typed this frame (FUN_00453ee0), upper-cased. */
const typed = (w: World) => (w.key && w.key.length === 1 ? w.key : undefined);

// --- 2D sprites --------------------------------------------------------------------------------------------------------

function put(w: World, id: number, x: number, y: number, z: number, sx: number, sy: number, alpha: number, anchor: number) {
  if (!id) return;
  (w.sprites2d ??= []).push({ id, x, y, z, sx, sy, alpha, anchor });
}
/** FUN_0049e740: centred at z 300, opening downwards over 10 frames (scale y n / 10). */
const open = (w: World, id: number, x: number, y: number, n: number) => put(w, id, x, y, 300, 1, f32(Math.min(n, 10) * f32(0.1)), 1, 10);
/** FUN_0049e790: centred, fading 1 − (n % 30) / 60. */
const pulse = (w: World, id: number, x: number, y: number, n: number) => put(w, id, x, y, 300, 1, 1, f32(1 - (n % 30) * f32(1 / 60)), 10);
/** FUN_0049b1b0: a frame of 8-pixel pieces 0xcf5…0xcfc (z 200, top-left); with no bottom only the top bar. */
function frameBox(w: World, x0: number, y0: number, x2: number, y3: number) {
  const p = (id: number, x: number, y: number, sx: number, sy: number) => put(w, id, x, y, 200, sx, sy, 1, 5);
  if (y3 === 0) return p(0xcf6, x0, y0, (x2 - x0) * 0.125, 1);
  const sx = (x2 - x0 - 8) * 0.125, sy = (y3 - y0 - 8) * 0.125;
  p(0xcf5, x0, y0, 1, 1);
  p(0xcf6, x0 + 8, y0, sx, 1);
  p(0xcf7, x2, y0, 1, 1);
  p(0xcf8, x2, y0 + 8, 1, sy);
  p(0xcf9, x2, y3, 1, 1);
  p(0xcfa, x0 + 8, y3, sx, 1);
  p(0xcfb, x0, y3, 1, 1);
  p(0xcfc, x0, y0 + 8, 1, sy);
}

// --- tables from the exe ----------------------------------------------------------------------------------------------

const code = (c: string) => c.charCodeAt(0) & 0xff;
/** The character's sprite (@0058da84[c − 0x20]). */
const glyph = (st: LessonState, pe: PeImage, c: string) => pe.i16((st.uk ? 0x0058db44 : 0x0058da84) - 0x40 + code(c) * 2);
/** Its finger (@0058d9a4) and the finger's picture (@0058d9b4). */
const fingerSprite = (pe: PeImage, c: string) => pe.i16(0x0058d9b4 + pe.u8(0x0058d9a4 + code(c)) * 2);
/** The key's slot in the key lists (@0058d7f4). */
const keySlot = (st: LessonState, pe: PeImage, c: string) => pe.u16((st.uk ? 0x0058d8b4 : 0x0058d7f4) + code(c) * 2);
/** The key models (@005e9aa4: not shifted / shifted), zero-terminated. */
function keyList(pe: PeImage, st: LessonState): number[] {
  const out: number[] = [];
  for (let a = pe.u32(0x005e9aa4 + (st.uk ? 8 : 0) + (shifted(st) ? 4 : 0)); out.length < 80; a += 2) {
    const v = pe.u16(a);
    if (!v) break;
    out.push(v);
  }
  return out;
}
const EXTRA = [0x1bcd, 0x1bce, 0x1bd8, 0x1bd9, 0x1bfa, 0x1bfb, 0x1bfc, 0x1c1b, 0x1c1d]; // @0058d820

/** FUN_0049ed10 / FUN_0049edb0's colour: c 0 plain, else pulsing ×(0.75 … 1.5) on frame % 30. */
function shade(w: World, c: number): Vec3 {
  const k = c === 0 ? 1 : f32((f32((w.frame % 30) * f32(1 / 30)) + 1) * 0.75);
  return COLOURS[c]!.map((v) => f32(k * v)) as Vec3;
}
const shifted = (st: LessonState) => st.shiftL || st.shiftR;
/** FUN_0049ec80(list, c, colour): the key of character c on the current list. */
function colourKey(w: World, st: LessonState, c: string, colour: number) {
  const code0 = code(c);
  if (code0 <= 0x20 || code0 >= 0x80) return;
  const list = keyList(w.pe!, st);
  const m = list[keySlot(st, w.pe!, c)];
  if (m !== undefined && m !== 0x1bd5) st.keyColor.set(m, shade(w, colour));
}
/** FUN_0049ec80(0, k, colour) → FUN_0049edb0: a special key (3: both Shifts). */
function colourSpecial(w: World, st: LessonState, k: number, colour: number) {
  st.keyColor.set((st.uk ? SPECIAL_UK : SPECIAL)[k]!, shade(w, colour));
  if (k === 3) st.keyColor.set(st.uk ? 0x1cf2 : 0x1c18, shade(w, colour));
}
/** FUN_0049f310: every key white again. */
const resetKeys = (st: LessonState) => st.keyColor.clear();
/** The keyboard is up and open (DAT_00839428 state 4). */
const ready = (st: LessonState) => st.kb?.state === 4;

/** The Shift hint of a prompt (+0x49): the Shift to hold blue (or `col`) until held, then both plain. */
function shiftHint(w: World, st: LessonState, side: number, col: number) {
  if (side === 2) return;
  const held = side === 1 ? st.shiftL : st.shiftR;
  if (!held) colourSpecial(w, st, side === 1 ? 0 : 1, col);
  else {
    colourSpecial(w, st, 0, 0);
    colourSpecial(w, st, 1, 0);
  }
}

// --- the keyboard -----------------------------------------------------------------------------------------------------

/**
 * FUN_0049eed0 / FUN_0049ef30: the keyboard at (0, 2.5430, z). State 0 flies it in (z −1 a frame to −35.575, turning
 * −0x400 a frame), 1 waits 30 frames (sound 0x5b17a9), 2 opens the lid (+0x200 a frame to 0x8000), 3 waits 30 (sound
 * 0x5e17a9), 4 ready; DAT_00a397b4 → 5 closes the lid and flies it back out (z +1 a frame to 0), 6 gone (the progress is
 * saved, voice stopped). Drawn T · rotX · rotZ · rotY: the base 0x14aa, the lid 0x14ab (rotX + the lid), the keys (the
 * shifted or plain list, the key held 0.022 lower) and @0058d820; states 2 / 3 / 5 the lid's cover 0x14af; state 4 the
 * lights 0x14ac / 0x14ad / 0x14ae.
 */
export class Keyboard implements GameObject {
  dead?: boolean;
  state = 0;
  private z = 0;
  private rx = 0x5200;
  private rz = 0;
  private ry = 0x1000;
  private lid = 0;
  private t = 0;
  private items: DrawItem[] = [];
  private readonly st: LessonState;

  constructor(st: LessonState) {
    this.st = st;
  }

  update(w: World) {
    const st = this.st;
    if (w.flags[0xf4] === 1 && this.state < 5) this.state = 5;
    const M = () => rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), 0, f32(2.543), this.z), this.rx), this.rz), this.ry);
    const lidM = () => rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), 0, f32(2.543), this.z), (this.rx + this.lid) & 0xffff), this.rz), this.ry);
    const items: DrawItem[] = [];
    switch (this.state) {
      case 0:
        if (this.z <= -35.575) {
          [this.z, this.rx, this.ry, this.t] = [f32(-35.575), 0xc000, 0x8000, 0];
          this.state++;
        } else {
          this.z = f32(this.z - 1);
          this.rx = (this.rx - 0x400) & 0xffff;
          this.ry = (this.ry - 0x400) & 0xffff;
        }
        break;
      case 1:
        if (++this.t > 0x1d) {
          w.sound?.(0x5b17a9);
          [this.t, this.state] = [0, 2];
        }
        break;
      case 2:
        items.push({ model: 0x14af, world: lidM() });
        this.lid += 0x200;
        if (this.lid === 0x8000) {
          resetKeys(st);
          [this.t, this.state] = [0, 3];
        }
        break;
      case 3:
        items.push({ model: 0x14af, world: lidM() });
        if (++this.t > 0x1d) {
          w.sound?.(0x5e17a9);
          [this.t, this.state] = [0, 4];
        }
        break;
      case 4:
        // FUN_0049f540: the lights (two of them blink) and the panel sprites 0xd9c / 0xd9d / 0xd9e
        put(w, 0xd9c, 470, 294, 1, f32(0.86), f32(0.86), f32(0.6), 10);
        if (w.rand() & 1 && w.frame % 600 < 0x78) put(w, 0xd9d, 500, 294, 1, f32(0.86), f32(0.86), f32(0.42), 10);
        if ((w.frame & 1) === 0 && w.frame & 0x400) put(w, 0xd9e, 530, 294, 1, f32(0.86), f32(0.86), f32(0.6), 10);
        for (const m of [0x14ac, 0x14ad, 0x14ae]) items.push({ model: m, world: M() });
        break;
      case 5:
        if (this.lid !== 0) {
          this.lid -= 0x200;
          items.push({ model: 0x14af, world: lidM() });
        } else if (this.z >= 0) {
          this.state = 6;
          if (st.dirty) {
            st.save?.();
            st.dirty = false;
          }
        } else {
          this.z = f32(this.z + 1);
          this.rx = (this.rx + 0x400) & 0xffff;
          this.ry = (this.ry + 0x400) & 0xffff;
        }
        break;
      case 6:
        w.sound?.(0x80000002);
        this.dead = true;
        this.items = [];
        return;
    }
    if (this.z < -3) {
      items.push({ model: 0x14aa, world: M() }, { model: 0x14ab, world: lidM() });
      // FUN_0049f390: the keys; the one held drawn 0.022 lower, red
      const list = keyList(w.pe!, st);
      const k = [...st.held.values()][0] ?? typed(w);
      const held = k ? list[keySlot(st, w.pe!, k)] : undefined;
      const colour = (m: number) => st.keyColor.get(m);
      for (const m of list) {
        if (m === held) continue;
        items.push({ model: m, world: M(), color: colour(m) });
      }
      if (held !== undefined) items.push({ model: held, world: rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), 0, f32(2.543), f32(this.z + 0.022)), this.rx), this.rz), this.ry), color: shade(w, 1) });
      for (const m of EXTRA) items.push({ model: m, world: M(), color: colour(m) });
    }
    this.items = items;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

// --- panels (op 0x72) ---------------------------------------------------------------------------------------------------

/**
 * FUN_0049e7e0: a panel — shown while the keyboard is up and no scene is skipped. 0xc1c blinks with 0xc1d (16 frames),
 * 0x7c0 fades in over 120 frames (z 100); others open over 10 frames (scale y and alpha n / 10), then shown (z as
 * given). Not kept: `frames` + 20 frames, the last 10 fading, counted in DAT_00a39546; kept: until flag 6.
 */
export class Panel implements GameObject {
  dead?: boolean;
  private n = 0;
  private left: number;
  private readonly p: LessonPanel;
  private readonly st: LessonState;

  constructor(p: LessonPanel, st: LessonState, w: World) {
    // FUN_0049ec30: three panels have their own picture for the UK keyboard (@005e9a94)
    this.p = st.uk && UK_PANELS[p.id] ? { ...p, id: UK_PANELS[p.id]! } : p;
    this.st = st;
    this.left = p.frames + 0x14;
    if (!p.kept) w.enemies++;
  }

  update(w: World) {
    const p = this.p, n = ++this.n;
    let alive = !w.sceneSkipped && ready(this.st);
    if (alive) {
      if (p.id === 0xc1c) open(w, (~w.frame & 0x10 | 0xc1c0) >> 4, p.x, p.y, 20);
      else if (p.id === 0x7c0) put(w, 0x7c0, p.x, p.y, 100, 1, 1, f32(Math.min(n, 0x78) * f32(1 / 120)), 10);
      else if (n < 10) put(w, p.id, p.x, p.y, p.z, 1, f32(n * f32(0.1)), f32(n * f32(0.1)), 10);
      else if (this.left < 10 && !p.kept) put(w, p.id, p.x, p.y, p.z, 1, f32(this.left * f32(0.1)), f32(this.left * f32(0.1)), 10);
      else put(w, p.id, p.x, p.y, p.z, 1, 1, 1, 10);
      if (!p.kept) alive = --this.left >= 0;
      else alive = w.flags[6] !== 1;
    }
    if (!alive) {
      if (!p.kept) w.enemies--;
      this.dead = true;
    }
  }

  draw(): DrawItem[] {
    return [];
  }
}

// --- key prompts (FUN_0049f980) -----------------------------------------------------------------------------------------

/**
 * FUN_0049f980(kind, c): a task for one key, counted in DAT_00a39546; on creation kind 0 says the key in Lesson 1
 * (@0058dbf4[c]) or beeps (0x3e16a9). Each frame it ends at once without the keyboard (keys white again).
 *   kind 0 (`FUN_0049fb30`; below '!' `FUN_0049ff60`): the key's letter and box (Lesson 1 at (303, 209) with the finger
 *     picture blinking at (440, 216); others at (376, 152) with the timer bar), its Shift hint, the key yellow (others:
 *     the keyboard flashes, FUN_0049f740); typed → 0x116a9 + 0x3416a9, its time kept (FUN_00499450); once every key is
 *     let go (Shift too), gone 12 frames later — a key down meanwhile starts that again; a wrong key 0x5517a9.
 *   kind 1 (`FUN_004a01c0`): the key yellow until flag 6. kind 2 (`FUN_0049ff60`): wait for the key, no picture.
 *   kind 3 (`FUN_004a03e0`): the letter and its bar, slower, until flag 6. kind 4 (`FUN_004a02c0`): the key yellow and
 *     its finger at (376, 216) until flag 6. kind 5 (`FUN_004a0050`): a special key held (0 left Shift, 1 right, 2 '(',
 *     3 either Shift), blue; every 600 frames a reminder voice.
 */
export class KeyPrompt implements GameObject {
  dead?: boolean;
  private t = 0;
  private step = 0;
  private readonly kind: number;
  private readonly c: string;
  private readonly side: number;
  private readonly group: number;
  private readonly st: LessonState;

  constructor(kind: number, c: string, st: LessonState, w: World) {
    this.kind = kind;
    this.c = c;
    this.st = st;
    this.side = (st.uk ? SHIFT_SIDE_UK : SHIFT_SIDE)[c] ?? 2;
    const slot = c.charCodeAt(0) > 0x20 ? keySlot(st, w.pe!, c) : -1;
    this.group = Math.max(0, GROUPS.findIndex((g) => g.includes(slot)));
    if (kind === 0) w.sound?.(st.id === 0 ? st.uk && c === '\x7f' ? 0x20000130 : w.pe!.u32(0x0058dbf4 + code(c) * 4) : 0x3e16a9);
    w.enemies++;
  }

  private end(w: World) {
    w.enemies--;
    this.dead = true;
  }

  /** FUN_0049fe90: the key typed — right (0x116a9 + 0x3416a9) or wrong (0x5517a9). */
  private hit(w: World): boolean {
    const k = typed(w);
    if (!k) return false;
    if (k.toUpperCase() === this.c.toUpperCase()) {
      w.sound?.(0x116a9);
      w.sound?.(0x3416a9);
      return true;
    }
    w.sound?.(0x5517a9);
    return false;
  }

  update(w: World) {
    const st = this.st, pe = w.pe!;
    if (w.sceneSkipped || !ready(st)) {
      resetKeys(st);
      return this.end(w);
    }
    const flag6 = w.flags[6] === 1;
    const k = this.kind === 0 && this.c.charCodeAt(0) < 0x21 ? 2 : this.kind;
    if (k === 0) {
      if (this.step === 0) {
        const t = ++this.t;
        if (st.id === 0) {
          open(w, glyph(st, pe, this.c), 303, 209, t);
          open(w, 0xd0b, 303, 216, t);
          open(w, w.frame & 0x10 ? fingerSprite(pe, this.c) : 0xcfe, 440, 216, t);
        } else {
          open(w, glyph(st, pe, this.c), 376, 152, t);
          open(w, 0xd0b, 376, 159, t);
          open(w, 0xda6, 376, 231, 20);
          this.timer(w, t);
        }
        shiftHint(w, st, this.side, 4);
        if (st.id === 0) colourKey(w, st, this.c, 2);
        else this.flash(w);
        if (this.hit(w)) {
          keyTime(w, st, t, this.c);
          resetKeys(st);
          [this.t, this.step] = [0, 1];
        }
      } else {
        const down = st.held.size > 0 || shifted(st);
        if (this.step === 1) {
          if (!down) [this.t, this.step] = [0, 2];
        } else if (down) this.step = 1;
        else if (this.t++ >= 0xb) this.end(w);
      }
      return;
    }
    if (k === 2) {
      if (this.step === 0) {
        shiftHint(w, st, this.side, 4);
        colourKey(w, st, this.c, 2);
        if (this.hit(w)) {
          resetKeys(st);
          this.step = 1;
        }
      } else if (this.t++ > 10) this.end(w);
      return;
    }
    if (this.step === 1) return this.end(w);
    if (k === 1 || k === 4) {
      shiftHint(w, st, this.side, k === 1 ? 2 : 4);
      colourKey(w, st, this.c, 2);
      if (k === 4) open(w, w.frame & 0x10 ? fingerSprite(pe, this.c) : 0xcfe, 376, 216, this.t);
    } else if (k === 3) {
      if (w.frame % 6 === 0) this.t++;
      open(w, glyph(st, pe, this.c), 376, 152, this.t);
      open(w, 0xd0b, 376, 159, this.t);
      open(w, 0xda6, 376, 231, 20);
      this.timer(w, this.t, false);
      this.flash(w);
    } else if (k === 5) {
      const sp = this.c.charCodeAt(0);
      colourSpecial(w, st, sp, 4);
      if (++this.t % 600 === 0) w.sound?.([0x20000090, 0x2000008e, 0x2000005b + (w.rand() & 1), 0x20000088][sp] ?? 0);
      const done = sp === 0 ? st.shiftL : sp === 1 ? st.shiftR : sp === 2 ? typed(w) === '(' : st.shiftL || st.shiftR;
      if (done) {
        w.sound?.(0x116a9);
        resetKeys(st);
        this.step = 1;
      }
      return;
    }
    if (flag6) {
      resetKeys(st);
      this.step = 1;
    }
  }

  /** The bar under the letter (@0058dc6a / @0058dc68 by t / 90, z 299.99 / 299.95) and its beeps (0x5a17a9). */
  private timer(w: World, t: number, beep = true) {
    const i = Math.trunc(t / 0x5a);
    if (i >= 4) return;
    if (beep && t % Math.trunc(0x5a / (i * 2 + 3)) === 0) w.sound?.(0x5a17a9);
    put(w, w.pe!.i16(0x0058dc6a + i * 2), 260, 231, f32(299.99), f32(14.5), 1, 1, 9);
    put(w, w.pe!.i16(0x0058dc68 + i * 2), 260, 231, f32(299.95), f32((0x5a - (t % 0x5a)) * f32(0.16111111)), 1, 1, 9);
  }

  /** FUN_0049f740: after 90 frames the key's row flashes, then its group, then the key alone. */
  private flash(w: World) {
    const st = this.st, t = this.t;
    if (t <= 0x59) return;
    const group = (g: number) => {
      for (const s of GROUPS[g]!) {
        const m = keyList(w.pe!, st)[s];
        if (m !== undefined) st.keyColor.set(m, shade(w, 2));
      }
    };
    if (t < 0xb4) {
      if (this.group <= 1) [0, 1].forEach(group);
      else [2, 3].forEach(group);
    } else if (t === 0xb4) {
      resetKeys(st);
      group(this.group);
    } else if (t < 0x10e) group(this.group);
    else if (t === 0x10e) resetKeys(st);
    else colourKey(w, st, this.c, 2);
  }

  draw(): DrawItem[] {
    return [];
  }
}

/** FUN_00499450: a key's time into its band (< 90 / 180 / 270 / 360 frames, more), a voice now and then (@0058d04c). */
function keyTime(w: World, st: LessonState, t: number, c: string) {
  const band = t < 0x5a ? 0 : t < 0xb4 ? 1 : t < 0x10e ? 2 : t < 0x168 ? 3 : 4;
  if (st.id !== 0 && (band > 2 || st.total % 3 === 0)) {
    const pe = w.pe!;
    w.sound?.((w.rand() % pe.i32(0x0058d04c + band * 4)) + pe.i32(0x0058d060 + band * 4));
  }
  st.counts[band]!++;
  st.perKey[code(c)] = t;
  st.total++;
}

/** FUN_00499520: the five slowest keys. */
function slowest(st: LessonState) {
  const k = Int32Array.from(st.perKey);
  st.slowest = [];
  for (let n = 0; n < 5; n++) {
    let best = 0, at = 0;
    for (let i = 0; i < 0xfe; i++) if (best < k[i]!) [best, at] = [k[i]!, i];
    st.slowest.push({ t: best, c: at });
    k[at] = 0;
  }
}

// --- the lesson task ---------------------------------------------------------------------------------------------------

type Step = (w: World) => void;

/**
 * Type 0x6f: the menu (param 0) or a lesson (1…5) — the instructor (skeleton 0x39) and the lesson's flow, as above.
 */
export class Lesson implements GameObject {
  dead?: boolean;
  private readonly st: LessonState;
  private readonly kind: number;
  private rig: CharacterRig;
  private readonly place: Placement = { pos: [0, 0, 0], angles: [0, 0, 0] };
  private items: DrawItem[] = [];
  private stepFn: Step;
  /** +0x1328, +0x1324, +0x132c (the walk-in), +0x1330 (flag 6's pulse), +0x1340. */
  private t = 0;
  private t2 = 0;
  private walk = 0;
  private pulse6 = 0;
  /** +0x1354 / +0x1358 / +0x1370 / +0x1374 / +0x1378: the menu's card, the one shown, how many open, slide, fade. */
  private cursor = 0;
  private shown = 0;
  private open = 2;
  private slide = 0;
  private fade = 0;
  private intro = 0;
  private introDone = false;
  /** +0x4d5 / +0x4d6: the part and the after-part choice. */
  private part = 0;
  private choice = 0;
  /** +0x1368: the results' step. */
  private res = 0;
  private entry = 0;

  constructor(param: number, w: World, st: LessonState) {
    this.st = st;
    this.kind = param;
    this.rig = new CharacterRig(w.skeletons[0x39]!, 0x39, 0x343, w.motions, w.skins[0x39]);
    if (param === 0) {
      // FUN_0049dce0
      st.id = 0;
      st.kb = undefined;
      st.cam = undefined;
      const p = st.progress;
      this.open = 2;
      if (p[0]! > 3 && p[1]! > 3) this.open = 3;
      if (p[2]! > 0) this.open = 4;
      if (p[3]! > 0) this.open = 5;
      this.cursor = this.shown = st.menuCursor;
      w.enemies++;
      w.sound?.(0x10000028);
      this.stepFn = (w2) => this.menu(w2);
      return;
    }
    // FUN_0049b550 (FUN_00451fc0's rank, + 4 a player)
    if (w.words) w.words.rank = 1 + 4 * playerCount(w);
    st.id = [0, 0, 1, 2, 3, 4][param] ?? 0;
    w.enemies++;
    st.counts = [0, 0, 0, 0, 0];
    st.total = 0;
    st.perKey.fill(0);
    st.marks.fill(0);
    st.slowest = [];
    this.resetFlags(w);
    st.kb = new Keyboard(st);
    w.addObject?.(st.kb);
    st.cam = { eye: [0, 3, -40], target: [0, 3, 0] };
    this.stepFn = param === 3 ? (w2) => this.startPart(w2) : param === 4 ? (w2) => this.freeSettings(w2) : param === 5 ? (w2) => this.keyEntry(w2) : (w2) => this.parts(w2);
  }

  /** Lesson 3's screen (FUN_0049c470): +0x135c 0 typing the keys, 1 the frequency / START / EXIT; +0x1358 the frequency. */
  private entryMode = 0;
  private freq = 1;

  private keyEntry(w: World) {
    const st = this.st;
    if (!ready(st)) return;
    if (++this.t === 1) {
      w.sound?.(0x10000027);
      if (st.progress[2] === 0) {
        // the first visit opens the next card (DAT_00a3e5dc)
        st.progress[2] = 1;
        st.dirty = true;
        w.sound?.(0x2000014e);
      } else w.sound?.(0x2000014f);
      [this.cursor, this.entryMode, this.freq] = [0, 0, 0];
      st.custom.keys = '';
    }
    this.instructor(w);
    this.hud(w);
    if (w.key === 'Escape') return this.leave(w);
    frameBox(w, 225, 112, 528, 0);
    const b = pad(w), t = this.t;
    if (this.entryMode === 1) {
      if (b & 0x10 && this.cursor > 0) {
        w.sound?.(0xa9);
        this.cursor--;
      }
      if (b & 0x20 && this.cursor < 2) {
        w.sound?.(0xa9);
        this.cursor++;
      }
      if (this.cursor === 0) {
        if (b & 0x40 && this.freq > 0) {
          w.sound?.(0xa9);
          this.freq--;
        } else if (b & 0x80 && this.freq < 4) {
          w.sound?.(0xa9);
          this.freq++;
        }
        st.custom.repeats = w.pe!.u8(0x0058d550 + this.freq * 2);
      } else if (this.cursor === 1 && b & 8 && t > 0x3c) {
        w.sound?.(0x80000000);
        w.sound?.(0x80000002);
        w.sound?.(0x121a9);
        this.cursor = 0;
        st.marks[0xff] = 0;
        this.go(w, 2);
        return;
      } else if (this.cursor === 2 && b & 8) {
        w.sound?.(0x100a0);
        w.sound?.(0x80000002);
        w.sound?.(0x500a9);
        this.cursor = 1;
        this.entryMode = 0;
        return;
      }
      open(w, 0xdce, 375, 97, t);
      if (this.cursor === 0) {
        open(w, (w.frame % 0x1e < 0xf ? 1 : 0) + 0xcc2, 516, 155, t);
        open(w, (w.frame % 0x1e < 0xf ? 1 : 0) + 0xcc4, 234, 155, t);
      }
      open(w, w.pe!.i16(0x0058d53c + ((this.cursor !== 0 ? 5 : 0) + this.freq) * 2), 375, 155, t);
      open(w, 0xddc - (this.cursor !== 1 ? 1 : 0), 375, 185, t);
      open(w, (this.cursor !== 2 ? 1 : 0) + 0xcd1, 375, 215, t);
      return;
    }
    // typing the keys: letters upper-cased, no repeats (0x20000150), at most 8 (0x20000152), not \ | ` or space
    // (0x20000151); Backspace takes the last off
    const keys = st.custom.keys;
    if (w.key === 'Backspace' && keys.length) {
      this.t = 0xb4;
      w.sound?.(0x21a9);
      st.custom.keys = keys.slice(0, -1);
    } else if (w.key && w.key.length === 1) {
      const c = w.key.toUpperCase();
      if (c === '\\' || c === '|' || c === '`' || c === ' ') w.sound?.(0x20000151);
      else if (keys.length >= 8) w.sound?.(0x20000152);
      else if (keys.includes(c)) {
        w.sound?.(0x20000150);
        w.sound?.(0x200a9);
      } else {
        this.t = 0xb4;
        w.sound?.(0x300a9);
        st.custom.keys = keys + c;
      }
    }
    if (!st.custom.keys) colourSpecial(w, st, 2, 0);
    else {
      open(w, 0xdd9, 120, 112, t);
      colourSpecial(w, st, 2, 4);
      if (b & 8) {
        w.sound?.(0x121a9);
        colourSpecial(w, st, 2, 0);
        this.t = 2;
        [this.freq, this.cursor, this.entryMode] = [1, 1, 1];
        st.custom.repeats = w.pe!.u8(0x0058d552);
      }
    }
    open(w, 0xdcd, 375, 97, t);
    for (let i = 0; i < 8; i++) {
      const x = (i % 4) * 97.5 + 228.75, y = 0x93 + Math.trunc(i / 4) * 0x4b;
      const c = st.custom.keys[i];
      if (c) open(w, glyph(st, w.pe!, c), x, y - 5, t);
      if (i === st.custom.keys.length) pulse(w, 0xd0b, x, y, t);
      else open(w, 0xd0b, x, y, t);
    }
  }

  /** FUN_0049b760: DAT_00a396c0[0…7], 0xf1, 0xf2, 0xf4 and the drill's place cleared. */
  private resetFlags(w: World) {
    for (const i of [0, 1, 2, 3, 4, 5, 6, 7, 0xf1, 0xf2, 0xf4]) w.flags[i] = 0;
    this.st.seq = 0;
  }

  update(w: World) {
    this.extra = [];
    this.st.playing = false;
    this.stepFn(w);
  }

  draw(): DrawItem[] {
    return [...this.items, ...this.extra];
  }

  // the instructor (FUN_0049c0c0) --------------------------------------------------------------------------------------

  private instructor(w: World) {
    const st = this.st, rig = this.rig;
    if (this.kind === 0) {
      // in front of the camera: (−10, −22, −27) · rotX 0 · rotZ 0xfd80 · rotY 0x8e88 in view space
      this.place.matrix = rotateYLocal(rotateZLocal(translateLocal(invert(w.view), -10, -22, -27), 0xfd80), 0x8e88);
    } else {
      if ((w.flags[7] === 1 && w.flags[2] === 1) || w.flags[0x10]) {
        this.items = [];
        return;
      }
      if ((st.id !== 0 || st.progress[0] !== 0) && this.walk === 0) this.walk = 0x2f8;
      if (this.walk === 5) {
        w.sound?.(0x20000099);
        rig.blendTo(0x3eb, 0, 10);
      }
      const p = this.place;
      if (this.walk < 700) {
        p.pos = [0, f32(-11.5), f32(-21)];
        p.angles = [0, 0, 0];
        this.walk++;
      } else if (this.walk < 0x2f8) {
        if (p.pos[0] < 14) p.pos[0] = f32(p.pos[0] + f32(0.23333333));
        if (p.pos[1] > -12) p.pos[1] = f32(p.pos[1] - f32(0.008333334));
        if (p.pos[2] < 0) p.pos[2] = f32(p.pos[2] + f32(0.35));
        if (p.angles[1] < 0x1000) p.angles[1] += 0x800;
        if (p.angles[2] < 0) p.angles[2] += 0x10;
        this.walk++;
      } else {
        p.pos = [14, -12, 0];
        p.angles = [0, 0x1000, 0];
      }
      if (this.walk === 0x2f7) w.sound?.(0x2000003b);
    }
    rig.pose(this.place);
    this.items = [...rig.draw(), ...rig.shadow(this.place.pos)];
    rig.counter++;
    const last = rig.frame === w.motions.frames(rig.motion) - 1;
    if (this.kind === 0) {
      if (last && rig.motion === 0x343) rig.blendTo(0x345, 0, 2);
      else if (last && rig.motion === 0x349) rig.blendTo(0x34a, 0, 2);
    } else if (last) {
      if (this.walk < 0x2f8) rig.blendTo(w.rand() & 1 ? 0x3ef : 0x3eb, 0, 10);
      else if (w.voiceBusy?.()) {
        let r = w.rand() & 7;
        if (r === 2) r = 6;
        rig.blendTo(0x3eb + r, 0, 10);
      } else rig.blendTo(0x3f1, 0, 0x14);
    }
  }

  /**
   * FUN_0049c030: model 0x96f three times (@0058cf90: {x, y, z, rotX, rotZ, rotY, scale}) — at the screen's top and
   * sides, T · rotX · rotZ · rotY · S.
   */
  private screenQuads(w: World) {
    const pe = w.pe!;
    for (let k = 0; k < pe.i32(0x0058cfe4); k++) {
      const a = 0x0058cf90 + k * 28, sc = pe.f32(a + 24);
      const m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), pe.f32(a), pe.f32(a + 4), pe.f32(a + 8)), pe.i32(a + 12) & 0xffff), pe.i32(a + 16) & 0xffff), pe.i32(a + 20) & 0xffff);
      this.extra.push({ model: 0x96f, world: scaleLocal(m, sc, sc, sc) });
    }
  }
  private extra: DrawItem[] = [];

  /** FUN_0049bdf0: the lesson's title, subtitle, hint and frames. */
  private hud(w: World) {
    const st = this.st, id = st.id, e = this.entry;
    this.screenQuads(w);
    if ((id === 2 && w.flags[7] === 1) || w.flags[0x10]) return;
    open(w, TITLE[id]!, 102, 58, 10);
    let sub: number | undefined = SUBTITLE[id];
    if (e >= 2 && id <= 1) {
      sub = undefined;
      if (id === 0) sub = SUBTITLE0[e];
      else {
        const v = Math.min(2, st.marks[0xff]!);
        open(w, SUBTITLE1[(e - 2) * 3 + v] ?? 0, 376, 72, 10);
        if (st.slowest[0]?.c && w.flags[7] === 1) open(w, 0xca8, 376, 100, 10);
      }
    }
    if (sub) open(w, sub, 376, 72, 10);
    open(w, w.skippable ? 0xda3 : HINTS[st.hint] ?? 0, 120, 112, 10);
    frameBox(w, 186, 56, 570, 264);
    frameBox(w, 186, 80, 570, 0);
  }

  private frame(w: World) {
    this.instructor(w);
    this.hud(w);
  }

  // the menu (FUN_0049ddf0) ---------------------------------------------------------------------------------------------

  private menu(w: World) {
    // the picture behind: 20 tiles 0xe83… (128 × 128, five to a row, z 200), "TUTORIAL MODE" 0xd9b at (320, 54)
    for (let i = 0; i < 20; i++) put(w, 0xe83 + i, (i % 5) * 128, Math.trunc(i / 5) * 128, 200, 1, 1, 1, 0);
    put(w, 0xd9b, 320, 54, 1, 1, 1, 1, 10);
    this.instructor(w);
    this.menuText(w);
    if (!this.carousel(w)) return;
    const b = pad(w);
    let moved = false;
    if (b & 0x40) {
      w.sound?.(0xa9);
      if (--this.cursor < 0) this.cursor = 4;
      moved = true;
    } else if (b & 0x80) {
      w.sound?.(0xa9);
      if (++this.cursor > 4) this.cursor = 0;
      moved = true;
    } else if (b & 8 && this.cursor < this.open) {
      w.sound?.(0x80000000);
      w.sound?.(0x121a9);
      this.st.id = LESSON_IDS[this.cursor]!;
      this.st.startBlock = LESSON_BLOCKS[this.cursor]!;
    } else if (b & 2) {
      w.sound?.(0x100a0);
      w.sound?.(0x500a9);
      this.st.exit = 'modes';
    }
    if (moved) this.rig.play(this.open <= this.cursor ? 0x343 : 0x349);
    this.st.menuCursor = this.cursor;
  }

  /** FUN_0049e150: the aim mark, the arrows, the words in the bubble (first 180 frames the greeting). */
  private menuText(w: World) {
    const s = f32(Math.sin(((w.frame % 0x3c) * 0x444 * Math.PI) / 0x8000) * 0.05 + 1);
    put(w, 0xea8, 322, 194, f32(32.1), s, s, 1, 10);
    const n = w.frame % 0x3c;
    if (n < 0x2d) {
      const a = n < 8 ? 1 : f32((45 - n) * f32(0.022222223));
      put(w, 0xeba, 100, 136, 2, 1, 1, a, 0);
      put(w, 0xeba, 543, 136, 2, -1, 1, a, 0x17);
    }
    if (!this.introDone) {
      put(w, 0xcee, 206, 392, f32(0.98), 1, 1, 1, 9);
      put(w, 0xebf, 144, 432, 1, 1, 1, 1, 9);
      if (this.intro++ > 0xb4) this.introDone = true;
      return;
    }
    let [id, x, y] = MENU_TEXT[this.cursor]!;
    if (this.open <= this.cursor) [id, x, y] = [0xcf4, 210, 394];
    put(w, id, x, y, f32(30.98), 1, 1, 1, 9);
    put(w, 0xebe, 144, 365, 31, 1, 1, 1, 9);
  }

  /** FUN_0049e430: the five cards sliding (±210, 21 a frame); true once still. */
  private carousel(w: World): boolean {
    if (this.shown !== this.cursor) {
      const d = Math.abs(this.cursor - this.shown);
      const dir = d === 1 ? (this.shown <= this.cursor ? 1 : -1) : this.shown <= this.cursor ? -1 : 1;
      this.slide = dir * 0xd2;
      this.shown = this.cursor;
      this.fade = f32(0.2);
    }
    if (this.slide !== 0) {
      this.slide += this.slide >= 0 ? -21 : 21;
      this.fade = f32(this.fade + f32(0.08));
    }
    let k = this.cursor > 1 ? this.cursor - 2 : this.cursor + 3;
    for (let i = -1; i < 4; i++) {
      const x = i * 0xd2 - 0xd2 + this.slide + 216;
      put(w, 0xea9, x, 90, 150, 1, 1, 1, 0);
      if (k <= this.open - 1 || this.open > 4) {
        let a: number;
        if (this.slide === 0) a = i === 1 ? 1 : f32(0.2);
        else if (i === 1) a = this.fade;
        else a = i === (this.slide >= 0 ? 0 : 2) ? f32(1.2 - this.fade) : f32(0.2);
        put(w, MENU_CARDS[k]!, x - 24, 131, 100, 1, 1, a, 0);
      }
      k = k === 4 ? 0 : k + 1;
    }
    put(w, this.cursor === 4 ? 0xec5 : 0xd0c + this.cursor, 260, 84, 65, 1, 1, 1, 0);
    return this.slide === 0;
  }

  // a lesson's parts (FUN_0049cd20 → FUN_0049d070 → FUN_0049d1b0 → FUN_0049d350 / FUN_0049dab0 / FUN_0049db40) ---------

  private parts(w: World) {
    const st = this.st;
    if (st.kb && !ready(st)) return;
    this.t++;
    this.instructor(w);
    if (this.walk !== 0x2f8) return;
    this.hud(w);
    const list = PARTS[st.id]!, n = list.length, b = pad(w);
    const shown = (i: number) => i === n - 1 || i <= st.progress[st.id]!;
    if (b & 0x10) {
      if (this.part > 0) {
        w.sound?.(0xa9);
        this.part--;
      }
      if (!shown(this.part)) this.part = 0;
    }
    if (b & 0x20) {
      if (this.part < n - 1) {
        w.sound?.(0xa9);
        this.part++;
      }
      if (!shown(this.part)) this.part = n - 1;
    }
    let decide = (b & 8) !== 0;
    if (b & 2) {
      if (this.part === n - 1) decide = true;
      else {
        w.sound?.(0xa9);
        this.part = n - 1;
      }
    }
    st.hint = 1;
    if (this.t === 1) {
      if (st.id <= 1) w.sound?.(st.id === 0 ? 0x2000003b : 0x2000003c);
      this.rig.blendTo(0x3ec, 0, 10);
    } else if (this.t === 0x5dc || this.t === 0x960 || this.t === 0xe10) {
      w.sound?.(this.t === 0x5dc ? 0x2000003d : this.t === 0x960 ? 0x2000003e : 0x2000003f);
      this.rig.blendTo(this.t === 0xe10 ? 0x3f4 : 0x3f3, 0, 10);
    }
    for (let i = 0; i < n; i++) if (shown(i)) open(w, list[i]! + (i !== this.part ? 1 : 0), 376, 104 + i * 32, this.t);
    if (decide) {
      w.sound?.(0x121a9);
      if (this.part !== n - 1 && st.id <= 1) w.sound?.(PART_VOICE[st.id]! + this.part);
      st.hint = 0;
      this.stepFn = (w2) => this.chosen(w2);
    }
  }

  /** FUN_0049d070: the parts stay up until the voice is done, then the part's script. */
  private chosen(w: World) {
    const st = this.st, list = PARTS[st.id]!;
    this.t++;
    if (!ready(st)) return;
    this.instructor(w);
    this.hud(w);
    for (let i = 0; i < list.length; i++) if (i === list.length - 1 || i <= st.progress[st.id]!) open(w, list[i]! + (i !== this.part ? 1 : 0), 376, 104 + i * 32, 20);
    if (w.voiceBusy?.()) return;
    st.marks[0xff] = 0;
    this.go(w, this.part + 2);
  }

  /** Point the script at `entry` and run it (DAT_00a397b1 = 1). */
  private go(w: World, entry: number) {
    const st = this.st;
    this.entry = entry;
    st.jump = entry;
    this.t = 0;
    w.flags[0xf1] = 1;
    w.flags[0xf4] = 0;
    w.flags[0xf2] = 0;
    this.stepFn = (w2) => this.running(w2);
  }

  /** FUN_0049b820: Lessons 4 and FREE start their first part at once. */
  private startPart(w: World) {
    if (!ready(this.st)) return;
    this.st.marks[0xff] = 0;
    this.go(w, this.part + 2);
  }

  /** FUN_0049d1b0: a part runs — its flags' tasks each frame; Esc back to the menu; flag 0xf2 its end. */
  private running(w: World) {
    const st = this.st;
    st.playing = true;
    if (ready(st)) this.frame(w);
    this.t2++;
    for (let i = 0; i < 10; i++) if (w.flags[i] === 1) this.flagTask(w, i);
    if (w.key === 'Escape') return this.leave(w);
    if (w.flags[0xf2] === 1) {
      this.t = 0;
      if (w.flags[0xf4] === 1) {
        w.flags[6] = 1;
        w.sound?.(0x80000001);
        w.sound?.(0x80000002);
        this.stepFn = (w2) => this.exit(w2);
        return;
      }
      if (st.id === 2) {
        this.choice = 0;
        this.stepFn = (w2) => this.after4(w2);
        return;
      }
      this.choice = 1;
      this.stepFn = (w2) => this.after(w2);
    }
  }

  /** Esc during a part: the keyboard away, back to the lesson menu (block 0). */
  private leave(w: World) {
    const st = this.st;
    st.kb = undefined;
    w.sound?.(0x80000000);
    w.sound?.(0x80000002);
    this.resetFlags(w);
    w.enemies--;
    st.exit = 'menu';
    this.dead = true;
  }

  /** @005e9a40[i]: the flags' tasks. */
  private flagTask(w: World, i: number) {
    const st = this.st;
    switch (i) {
      case 0:
        this.rig.play(0x343);
        w.flags[0] = 0;
        break;
      case 4:
        // FUN_0049b380: the home-row hands (Lesson 1)
        if (st.id === 0) w.addObject?.(new Hands(st, w));
        w.flags[4] = 0;
        break;
      case 5:
        // FUN_004993c0: the stats cleared
        st.counts = [0, 0, 0, 0, 0];
        st.total = 0;
        st.perKey.fill(0);
        st.marks.fill(0);
        st.slowest = [];
        w.flags[5] = 0;
        break;
      case 6:
        // FUN_00499740: on for two frames
        if (this.pulse6 === 1) {
          this.pulse6 = 0;
          w.flags[6] = 0;
        } else this.pulse6 = 1;
        break;
      case 7:
        this.drill(w);
        break;
      case 8:
        // FUN_0049a990: Lesson 1's zombie and man, Lesson 4's zombie (Lesson 2 reads flag 8 in its drill)
        if (st.id === 0 || st.id === 2) {
          st.figuresOff = false;
          if (st.id === 0) {
            w.addObject?.(new Figure(st, w, 7, 0x401, [10, 2, 43], 0x4000));
            w.addObject?.(new Figure(st, w, 57, 0x20c, [-24, 1, 43], 0xe000));
          } else w.addObject?.(new Figure(st, w, 7, 0x401, [0, -9, 20], 0));
          w.flags[8] = 0;
        }
        break;
      case 9:
        this.results(w);
        break;
    }
  }

  // the drills (FUN_00499770) --------------------------------------------------------------------------------------------

  private prompt(w: World, kind: number, c: string) {
    if (w.sceneSkipped) return;
    w.addObject?.(new KeyPrompt(kind, c, this.st, w));
  }

  private drillDone(w: World) {
    w.flags[3] = 0;
    w.flags[7] = 0;
    w.flags[6] = 1;
  }

  private drill(w: World) {
    const st = this.st, e = this.entry;
    st.hint = 0;
    if (st.id === 0) {
      // case 1: Lesson 1's keys in order — @005e9a08[entry − 2] holds runs of keys each ended by −1; every flag 7
      // takes the next run (DAT_00839328 goes on through them); below 8 a special key (3: either Shift)
      const pe = w.pe!, base = (st.uk ? UK_RUNS[e] : undefined) ?? pe.u32(0x005e9a08 + (e - 2) * 4);
      const next = () => {
        const v = (pe.u8(base + st.seq++) << 24) >> 24;
        return v === -1 ? undefined : String.fromCharCode(v & 0xff);
      };
      if (w.flags[2] === 1) {
        for (let c = next(); c !== undefined; c = next()) this.prompt(w, e === 2 ? 1 : e === 5 && c.charCodeAt(0) < 8 ? 5 : 4, c);
        w.flags[7] = 0;
        w.flags[2] = 0;
        return;
      }
      if (w.enemies !== 1) return;
      const c = next();
      if (c === undefined) {
        w.flags[7] = 0;
        w.flags[6] = 1;
        return;
      }
      // (port: a special key one at a time as kind 5 — kind 0 would wait for a character it never gets)
      this.prompt(w, w.flags[3] === 1 ? 2 : c.charCodeAt(0) < 8 ? 5 : 0, c);
      return;
    }
    if (st.id === 1) return this.drill2(w);
    if (st.id === 4) return this.drill5(w);
    if (st.id === 3) return this.freeDrill(w);
    // Lesson 4 (block 5): no drill case — flag 7 stays up (the HUD hidden) until the script or the figure clears it
  }

  /** case 3: Lesson 2 — random keys of the part's set, each twice (with flag 3 the first `sub` only). */
  private drill2(w: World) {
    const st = this.st, e = this.entry;
    if (st.lastCount === w.enemies) {
      if (st.pause > 0) st.pause--;
    } else [st.lastCount, st.pause] = [w.enemies, 10];
    const keys = (st.uk ? L2_KEYS_UK : L2_KEYS)[e - 2] ?? '', len = (st.uk ? L2_LEN_UK : L2_LEN)[e] ?? keys.length, sub = (st.uk ? L2_SUB_UK : L2_SUB)[e] ?? 0;
    if (w.flags[2] === 1) return this.zombieDrill(w, keys, e);
    if (e !== 3 && w.flags[8] !== 1 && w.flags[4] !== 1) {
      const total = st.slowest[0]?.c ? 10 : w.flags[3] === 1 ? sub : e === 1 && len === 0x23 ? 0x1b : len;
      counter(w, st.total, total * 2);
    }
    if (w.enemies !== 1) return;
    if (e === 5) {
      this.prompt(w, 5, '\x02');
      w.flags[7] = 0;
      return;
    }
    if (w.flags[8] === 1) {
      this.prompt(w, 3, 'F');
      w.flags[7] = 0;
      w.flags[8] = 0;
      return;
    }
    if (w.flags[4] === 1) {
      const n = w.flags[3] === 1 ? sub : len;
      st.marks[0xff] = w.flags[3] === 1 ? 0 : 1;
      for (const c of keys.slice(0, n)) this.prompt(w, 1, c);
      w.flags[3] = 0;
      w.flags[4] = 0;
      w.flags[6] = 1;
      w.flags[7] = 0;
      return;
    }
    if (st.slowest[0]?.c) {
      // again: the five slowest keys, four times each
      const left = [0, 1, 2, 3, 4].filter((i) => st.marks[i]! <= 3);
      if (!left.length) return this.drillDone(w);
      const i = left[w.rand() % left.length]!;
      st.marks[i]!++;
      this.prompt(w, 0, String.fromCharCode(st.slowest[i]!.c));
      return;
    }
    let n = len;
    if (w.flags[3] === 1) {
      st.marks[0xff] = 0;
      n = sub;
    } else st.marks[0xff] = 1;
    const left = Array.from({ length: Math.min(n, keys.length) }, (_, i) => i).filter((i) => st.marks[i]! < 2);
    if (e === 3 && st.total === 0x36) return this.drillDone(w);
    if (!left.length) return this.drillDone(w);
    const i = left[w.rand() % left.length]!;
    st.marks[i]!++;
    this.prompt(w, 0, keys[i]!);
  }

  /** Lesson 2's zombies: each with its key, the frames it has lived (box +0x2a8) and whether its kill is counted. */
  private zombies: { z: Zombie; c: string; t: number; done: boolean }[] = [];
  /** DAT_008393c0: the fingers of the last keys (five looked at, six written: DAT_008393f0 wraps after 5). */
  private fingers = new Int16Array(6).fill(-1);
  private fingerAt = 0;
  /** DAT_008393f4: the closing screen's frames. */
  private curtain = 0;

  /** FUN_0049a0e0: a finger not among the last five → kept, true. */
  private freeFinger(f: number): boolean {
    for (let i = 0; i < 5; i++) if (this.fingers[i] === f) return false;
    this.fingers[this.fingerAt++] = f;
    if (this.fingerAt > 5) this.fingerAt = 0;
    return true;
  }

  /**
   * case 3 with flag 2: Lesson 2's zombies — the backdrop 0x1d6f at (0, 0, 40); while fewer than 3 are up (the count
   * steady 10 frames) a zombie drops at (25 − finger · 6.5, 26, 64) onto z 64 (behaviour 26 → it stands, 2) with one
   * key as its word (FUN_004b1cd0), skeleton / kind / word flags by the key's row (@0058da04 → @0058d31c / @0058d32c /
   * @0058d33c), its finger not one of the last keys'; after @0058d312[entry] of them (flag 3) and the last one gone, the
   * screen closes (0x96f sliding down over 180 frames) and the drill is over. A kill's time goes in the stats.
   */
  private zombieDrill(w: World, keys: string, e: number) {
    const st = this.st, pe = w.pe!;
    st.marks[0xff] = 2;
    this.extra.push({ model: 0x1d6f, world: translateLocal(identity(), 0, 0, 40) });
    if (w.flags[3] === 1 && w.enemies === 1) {
      const y = f32(f32(5.74) - f32(f32((this.curtain - 0x78) * f32(1 / 60)) * f32(1.901)));
      const m = rotateXLocal(translateLocal(identity(), 0, y, f32(-34.976)), 0x8000);
      this.extra.push({ model: 0x96f, world: scaleLocal(m, f32(26.9), f32(26.9), f32(26.9)) });
      if (++this.curtain > 0xb3) {
        w.flags[2] = 0;
        w.flags[3] = 0;
        w.flags[6] = 1;
        w.flags[7] = 0;
        this.zombies = [];
      }
      return;
    }
    if (w.enemies < 4 && w.flags[3] !== 1 && st.pause === 0) {
      const n = Math.min(keys.length, e === 4 ? pe.u8(0x0058d2f8) : L2_LEN[e]!);
      if (st.marks[0]!++ >= pe.u8(0x0058d312 + e)) {
        this.curtain = 0;
        w.flags[3] = 1;
        return;
      }
      let c = keys[0]!;
      for (let k = 0; k < 200; k++) {
        c = keys[w.rand() % n]!;
        if (this.freeFinger(pe.u8(0x0058d9a4 + code(c)))) break;
      }
      const row = pe.u8(0x0058da04 + code(c));
      const x = f32(25 - pe.u8(0x0058d9a4 + code(c)) * f32(6.5));
      const tail = new Uint8Array(0x40), dv = new DataView(tail.buffer);
      tail[0] = pe.u8(0x0058d31c + row * 4);
      tail[1] = pe.u8(0x0058d32c + row * 4);
      tail[2] = 0x1a;
      dv.setFloat32(8, x, true);
      dv.setFloat32(16, 64, true);
      dv.setUint32(20, 0x3d1652bd, true);
      const rec: SpawnRecord = { type: 0x30, param: 0x08030000, pos: [x, 26, 64], angles: [0, 0, 0], hp: 10, kind: tail[1]!, skeleton: tail[0]!, source: 'stage', tail };
      const z = w.spawn?.(rec) as Zombie | undefined;
      if (z) {
        z.wordFlags = (z.wordFlags | pe.u32(0x0058d33c + row * 4) | 0x200) >>> 0;
        z.fixedWord = c;
        z.boxStays = true;
        this.zombies.push({ z, c, t: 0, done: false });
      }
    }
    // the targets (DAT_00a3b280): their time; walking (1) → standing (2); a kill counted
    for (const zz of this.zombies) {
      const z = zz.z;
      if (z.dead) continue;
      zz.t++;
      if (z.behaviour === 1) [z.behaviour, z.state] = [2, 0];
      if (z.hp <= 0 && !zz.done) {
        zz.done = true;
        keyTime(w, st, zz.t, zz.c);
        z.wordFlags &= ~0x200;
      }
    }
    this.zombies = this.zombies.filter((zz) => !zz.z.dead);
  }

  /** case 9 (FUN_0049a8d0): Lesson 3 — the chosen keys, each `repeats` times, in random order. */
  private drill5(w: World) {
    const st = this.st, keys = st.custom.keys;
    counter(w, st.total, st.custom.repeats * keys.length);
    if (w.enemies !== 1) return;
    st.marks[0xff] = 0;
    const left = Array.from({ length: keys.length }, (_, i) => i).filter((i) => st.marks[i]! < st.custom.repeats);
    if (!left.length) return this.drillDone(w);
    const i = left[w.rand() % left.length]!;
    st.marks[i]!++;
    this.prompt(w, 0, keys[i]!);
  }

  // the results (FUN_0049ac40) -------------------------------------------------------------------------------------------

  private results(w: World) {
    const st = this.st;
    if (st.id !== 1 && st.id !== 3 && st.id !== 4) {
      // (Lessons 1 / 4: the figures read it — FUN_0049aa80)
      st.figuresOff = true;
      w.flags[9] = 0;
      return;
    }
    this.t++;
    const b = pad(w);
    const next = b & 8 || this.t > 300;
    const head = (grow: boolean) => {
      let y = 112;
      if (grow) y = Math.min(112, this.t + 0x50);
      frameBox(w, 225, y, 528, 0);
      open(w, 0xca6, 375, 96, grow ? this.t : 10);
      return y >= 112;
    };
    switch (this.res) {
      case 0:
        slowest(st);
        st.hint = 3;
        this.t = 0;
        w.flags[0x10] = 0;
        w.sound?.(0x80000000);
        this.res = 1;
      // falls through
      case 1:
        if (head(true) && this.t > 5) {
          this.t = 0;
          w.sound?.(0x2000004c);
          this.res = 2;
        }
        break;
      case 2:
        head(false);
        this.speed(w);
        if (next) {
          this.t = 0;
          w.sound?.(0x2000004d);
          this.res = 3;
        }
        break;
      case 3:
        head(false);
        this.worst(w);
        if (next) {
          this.t = 0;
          if (st.id === 4) this.res = 7;
          else if (st.counts[3] || st.counts[4]) {
            this.res = 4;
            w.sound?.(w.rand() % 4 === 0 ? 0x20000054 + (w.rand() & 1) : 0x200000ef + (w.rand() % 6));
          } else {
            w.sound?.(0x10000025);
            this.res = 6;
            w.sound?.(w.rand() % 4 === 0 ? 0x20000051 + (w.rand() % 3) : !st.counts[2] && !st.counts[1] ? 0x200000e3 + (w.rand() % 6) : 0x200000e9 + (w.rand() % 6));
          }
        }
        break;
      case 4:
        head(false);
        open(w, 0xced, 375, 169, this.t);
        open(w, 0xcab, 376, 216, this.t);
        if (next) this.res = 5;
        break;
      case 5:
        // FAILED: the drill again from op 0x70's place
        w.sound?.(this.retried ? 0x2000004f + (w.rand() & 1) : 0x2000004e);
        this.retried = true;
        this.res = 0;
        w.flags[9] = 0;
        w.flags[6] = 1;
        st.hint = 0;
        st.restore = true;
        break;
      case 6:
        head(false);
        open(w, 0xda5, 375, 169, this.t);
        open(w, 0xcac, 376, 216, this.t);
        if (next) this.res = 7;
        break;
      case 7:
        this.res = 0;
        w.flags[9] = 0;
        w.flags[6] = 1;
        st.hint = 0;
        st.slowest = [];
        st.marks[0xff] = st.marks[0xff]! + 1;
        break;
    }
  }
  private retried = false;

  /** FUN_00499580: "TYPING SPEED ANALYSIS" — the share of keys under 1.5 / 3 / 4.5 / 6 s, stacked bars. */
  private speed(w: World) {
    const st = this.st;
    open(w, 0xca7, 376, 152, this.t);
    open(w, 0xda6, 376, 208, this.t);
    let sum = 0;
    for (let i = 0; i < 4; i++) {
      sum += st.counts[i]!;
      const k = st.total ? f32((sum / st.total) * f32(14.5)) : 0;
      put(w, w.pe!.i16(0x0058dc68 + i * 2), 260, 208, 250 + i * 5, k, 1, 1, 9);
    }
  }

  /** FUN_00499640: "YOUR WORST 5 KEYS" — each key and its rating (@0058d074[t / 30]). */
  private worst(w: World) {
    const st = this.st, pe = w.pe!;
    open(w, 0xc81, 376, 136, this.t);
    open(w, 0xc82, 376, 200, this.t);
    let prev = 0, x = 0xf7;
    for (const s of st.slowest) {
      if (s.c === prev) break;
      const r = Math.min(Math.trunc(s.t / 0x1e), RATING_COUNT - 1);
      open(w, glyph(st, pe, String.fromCharCode(s.c)), x, 208, this.t);
      open(w, pe.i16(0x0058d074 + r * 2), x, 247, this.t);
      prev = s.c;
      x += 0x40;
      if (x > 0x236) break;
    }
  }

  /** FUN_0049d350: "TRAINING IS OVER! RETRY? YES / NO". */
  private after(w: World) {
    const st = this.st, list = AFTER[st.id]!, n = list.length;
    this.t++;
    this.hud(w);
    this.instructor(w);
    const b = pad(w);
    if (b & 0x10 && this.choice > 0) {
      w.sound?.(0xa9);
      this.choice--;
    }
    if (b & 0x22 && this.choice < n - 1) {
      w.sound?.(0xa9);
      this.choice++;
    }
    open(w, 0xc5a, 375, 110, this.t);
    open(w, 0xc57, 372, 160, this.t);
    frameBox(w, 288, 145, 457, 240);
    st.hint = 1;
    for (let i = 0; i < n; i++) open(w, list[i]! + (i !== this.choice ? 1 : 0), 372, 189 + i * 28, this.t);
    if (this.t === 1 && st.id <= 1) w.sound?.(st.id === 0 ? 0x20000040 : 0x20000041);
    if (!(b & 8)) return;
    w.sound?.(0x121a9);
    this.t2 = 0;
    this.resetFlags(w);
    st.hint = 0;
    if (this.choice !== n - 1) {
      // YES: the part again
      w.sound?.(0x20000044 + (w.rand() & 3));
      st.marks[0xff] = 0;
      if (st.id === 4) {
        // Lesson 3: back to its key screen
        [this.t, this.cursor] = [0, 0];
        w.flags[0xf1] = 0;
        this.entry = 1;
        st.jump = 1;
        this.stepFn = (w2) => this.keyEntry(w2);
        return;
      }
      this.go(w, this.entry);
      return;
    }
    if (st.id === 4) {
      if (st.progress[4]! < this.entry - 1) [st.progress[4], st.dirty] = [this.entry - 1, true];
      w.flags[0xf4] = 1;
      w.flags[0xf2] = 1;
      w.sound?.(0x80000001);
      w.sound?.(0x80000002);
      this.t = -600;
      this.stepFn = (w2) => this.exit(w2);
      return;
    }
    if (st.id < 2) {
      w.sound?.(0x20000048 + (w.rand() & 3));
      this.t = 0;
      // FUN_0049dab0: the part counted done, back to the parts
      if (st.progress[st.id]! < this.entry - 1) [st.progress[st.id], st.dirty] = [this.entry - 1, true];
      w.flags[0xf1] = 0;
      this.part = 0;
      this.entry = 1;
      st.jump = 1;
      this.stepFn = (w2) => this.parts(w2);
      return;
    }
    if (st.id === 3) {
      // FREE: back to its settings (the script at entry 1)
      w.flags[0xf1] = 0;
      [this.t, this.cursor, this.part] = [0, 0, 0];
      this.entry = 1;
      st.jump = 1;
      this.stepFn = (w2) => this.freeSettings(w2);
      return;
    }
    this.stepFn = (w2) => this.running(w2);
  }

  /**
   * FUN_0049d7f0: Lesson 4's menu after its part — "SEE IT AGAIN" / "TRY IT" / "NEXT" (@0058d5a0[2]: 0xcb1 / 0xcb3 /
   * 0xcb5) under 0xcc0. Decided: the part counts done (DAT_00a3e5dd); 0 the part again, 1 the zombie walking up (flag 7,
   * FUN_0049a990 — the menu waits for it), 2 the next entry (two on if the part was done before).
   */
  private after4(w: World) {
    const st = this.st, list = AFTER[2]!, n = list.length;
    this.hud(w);
    if (w.flags[7] === 1) {
      this.items = [];
      return;
    }
    this.t++;
    this.instructor(w);
    const b = pad(w);
    if (b & 0x10 && this.choice > 0) {
      w.sound?.(0xa9);
      this.choice--;
    }
    if (b & 0x22 && this.choice < n - 1) {
      w.sound?.(0xa9);
      this.choice++;
    }
    open(w, 0xcc0, 375, 110, this.t);
    st.hint = 1;
    for (let i = 0; i < n; i++) open(w, list[i]! + (i !== this.choice ? 1 : 0), 372, 161 + i * 28, this.t);
    if (!(b & 8)) return;
    w.sound?.(0x121a9);
    if (st.progress[3]! < this.entry - 1) [st.progress[3], st.dirty] = [this.entry - 1, true];
    this.t2 = 0;
    this.resetFlags(w);
    st.hint = 0;
    if (this.choice === 1) {
      w.flags[7] = 1;
      [this.t, this.choice] = [0, 0];
      st.figuresOff = false;
      w.addObject?.(new Figure(st, w, 7, 0x401, [0, -9, 20], 0));
      return;
    }
    this.go(w, this.choice === 0 ? this.entry : this.entry + (st.dirty ? 1 : 2));
  }

  // FREE (FUN_0049b8a0, FUN_0049a140) -----------------------------------------------------------------------------------

  /** +0x13b4: the settings — level (0…4), numbers / symbols (0 on, 1 off), how many zombies (@0058d518: 10…50, 101 ∞). */
  private settings = [0, 0, 0, 0];
  /** +0x1360 the level, +0x1370 how many; DAT_00839400 the next door; DAT_008393fc the end's frames. */
  private freeLevel = 0;
  private freeCount = 10;
  private nextDoor = 0;
  private freeEnd = 0;
  /** DAT_008393b4 / DAT_008393a8: each door's state (0 shut, 1 opening, 2 open, 3 shutting) and its place 0…1. */
  private doors = [0, 0, 0].map(() => ({ s: 0, t: 0 }));

  /** FUN_0049b8a0: FREE's settings — the rows (@0058d4d0[3]) with their values; START / EXIT. */
  private freeSettings(w: World) {
    const st = this.st, pe = w.pe!, list = PARTS[3]!, n = list.length, s = this.settings;
    if (!ready(st)) return;
    if (this.t === 1) {
      w.sound?.(0x10000027);
      w.sound?.(0x20000058);
    }
    const t = ++this.t;
    this.instructor(w);
    this.hud(w);
    let b = pad(w);
    if (b & 0x10 && this.cursor > 0) {
      w.sound?.(0xa9);
      this.cursor--;
    }
    if (b & 0x20 && this.cursor < n - 1) {
      w.sound?.(0xa9);
      this.cursor++;
    }
    if (b & 2) {
      if (this.cursor === n - 1) b |= 8;
      else {
        w.sound?.(0xa9);
        this.cursor = n - 1;
      }
    }
    const c = this.cursor;
    if (c < n - 2) {
      const max = pe.u8(0x0058d520 + c);
      if (b & 0x40) {
        w.sound?.(0xa9);
        if (--s[c]! < 0) s[c] = max;
      }
      if (b & 0x80) {
        w.sound?.(0xa9);
        if (++s[c]! > max) s[c] = 0;
      }
    }
    for (let i = 0; i < n; i++) {
      const off = i !== c ? 1 : 0, y = i * 28 + 104;
      if (i < 4) {
        const v = i === 3 ? pe.i16(0x0058d530 + s[3]! * 2) + off : off + pe.i16(0x0058d528 + i * 2) + s[i]! * 2;
        open(w, list[i]! + off, 312, y, t);
        open(w, v, 440, y, t);
        if (i === c) {
          open(w, (w.frame % 0x1e < 0xf ? 1 : 0) + 0xcc2, 516, y, t);
          open(w, (w.frame % 0x1e < 0xf ? 1 : 0) + 0xcc4, 234, y, t);
        }
      } else open(w, list[i]! + off, 376, y, t);
    }
    if (!(b & 8) || c < n - 2) return;
    if (c === n - 2) {
      // START: numbers / symbols off kept out of the words (FUN_004b1a50(2, …)), the level's words, the count
      w.sound?.(0x121a9);
      w.sound?.(0x10000021);
      let ex = '';
      if (s[1] === 1) ex += '0123456789';
      if (s[2] === 1) ex += pe.cstr?.(0x005e9a68) ?? "\.,?!_[]-%'$#@";
      if (ex && w.words) w.words.exclude = ex;
      this.freeLevel = s[0]!;
      this.wordLevel(w, this.freeLevel);
      this.freeCount = pe.u8(0x0058d518 + s[3]!);
      this.doors = [0, 0, 0].map(() => ({ s: 0, t: 0 }));
      this.part = 0;
    } else {
      // EXIT: the part that leaves
      w.sound?.(0x80000000);
      this.part = 1;
    }
    this.cursor = 0;
    this.startPart(w);
  }

  /** FUN_0049a890: the words of a level — a set-up (FUN_004b1510(−1, …)) at a budget in [@0058d450[l], @0058d450[l + 1]). */
  private wordLevel(w: World, l: number) {
    const pe = w.pe!, lo = pe.i32(0x0058d450 + l * 4), hi = pe.i32(0x0058d454 + l * 4);
    w.words?.setup(0, lo + (w.rand() % (hi - lo)), true);
  }

  /** FREE's zombies (live ones). */
  private freeZombies: Zombie[] = [];

  /**
   * case 7 (FUN_0049a140): FREE — the set 0x1d25 at (0, 0, 16) and its three doors; the camera moves in (eye z to
   * −33.68, 0.2106 a frame) and up (eye and target y to 11.97, 0.299 a frame). Zombies walk out of the doors in turn
   * (@0058d350; skeleton by level + 1, behaviour 1) while fewer than 3 (levels 2…: 2) are up, words from the deck;
   * every 10th waits for the others and takes new words. After the count (101: no end) and the last one gone the
   * camera goes back, the screen closes (0x96f) and the drill is over. "LEFT n" (FUN_004a98a0(0xd)) while counted.
   * A zombie's box always shows once it is nearer than z 38; x held within ±24.81.
   */
  private freeDrill(w: World) {
    const st = this.st, pe = w.pe!, cam = st.cam!, e = cam.eye, tg = cam.target;
    st.marks[0xff] = 2;
    this.extra.push({ model: 0x1d25, world: translateLocal(identity(), 0, 0, 16) });
    this.drawDoors(w);
    let spawn = true;
    if (w.flags[3] === 1 && w.enemies === 1) {
      if (e[1] <= 3) {
        e[1] = 3;
        if (e[2] > -40) e[2] = f32(e[2] - f32(0.2106));
        if (e[2] < -40) e[2] = -40;
        if (tg[1] > 3) tg[1] = f32(tg[1] - f32(0.299));
        if (tg[1] < 3) tg[1] = 3;
        if (this.freeEnd === 1) w.sound?.(0x10000025);
        if (this.freeEnd > 0x3c) {
          const y = f32(f32(5.74) - f32(f32((this.freeEnd - 0x3c) * f32(1 / 60)) * f32(1.901)));
          const m = rotateXLocal(translateLocal(identity(), 0, y, f32(-34.976)), 0x8000);
          this.extra.push({ model: 0x96f, world: scaleLocal(m, f32(26.9), f32(26.9), f32(26.9)) });
        }
        if (++this.freeEnd > 0x77) {
          w.flags[2] = 0;
          w.flags[3] = 0;
          w.flags[7] = 0;
          w.flags[6] = 1;
          return;
        }
        spawn = false;
      } else e[1] = Math.max(3, f32(e[1] - f32(0.299)));
    } else if (e[2] >= -33.6812) {
      if (e[1] < 11.9686) e[1] = f32(e[1] + f32(0.299));
      if (tg[1] < 11.9686) tg[1] = f32(tg[1] + f32(0.299));
      if (this.freeCount < 0x33) this.leftCount(w, this.freeCount - (statsOf0(w) ?? 0));
    } else e[2] = f32(e[2] + f32(0.2106));
    const cap = this.freeLevel < 2 ? 3 : 2;
    if (spawn && w.enemies <= cap && w.flags[3] !== 1) {
      const m0 = st.marks[0]!;
      let go = true;
      if (m0 !== 0 && m0 % 10 === 0) {
        if (w.enemies !== 1) go = false;
        else this.wordLevel(w, this.freeLevel);
      }
      if (go) {
        st.marks[0] = m0 + 1;
        if (this.freeCount < 0x33 && this.freeCount < st.marks[0]!) {
          this.freeEnd = 0;
          w.flags[3] = 1;
          return;
        }
        const row = this.freeLevel + 1 > 3 ? 0 : this.freeLevel + 1, door = this.nextDoor % 3;
        const tail = new Uint8Array(0x40);
        tail[0] = pe.u8(0x0058d31c + row * 4);
        tail[1] = pe.u8(0x0058d32c + row * 4);
        tail[2] = 1;
        const a = 0x0058d350 + door * 12, pos: Vec3 = [pe.f32(a), pe.f32(a + 4), pe.f32(a + 8)];
        const rec: SpawnRecord = { type: 0x30, param: 0x30000, pos, angles: [0, 0, 0], hp: 10, kind: tail[1]!, skeleton: tail[0]!, source: 'stage', tail };
        const z = w.spawn?.(rec) as Zombie | undefined;
        if (z) this.freeZombies.push(z);
        this.doors[door] = { s: 1, t: 0 }; // FUN_0049a620
        this.nextDoor++;
      }
    }
    // the targets: a dead one's box flag 0x200 off; nearer than z 38 on; x held within the doors
    const lim = pe.f32(0x0058d350), low = pe.f32(0x0058d368);
    for (const z of this.freeZombies) {
      if (z.dead) continue;
      if (z.hp < 1) {
        z.hp = 0;
        z.wordFlags &= ~0x200;
      } else if (z.place.pos[2] < 38) z.wordFlags |= 0x200;
      if (z.place.pos[0] > lim) z.place.pos[0] = lim;
      if (z.place.pos[0] < low) z.place.pos[0] = low;
    }
    this.freeZombies = this.freeZombies.filter((z) => !z.dead);
  }

  /** FUN_0049a640: the doors (models 0xb2d + 2·k and the next), shut at @0058d378, open at @0058d408 — sliding. */
  private drawDoors(w: World) {
    const pe = w.pe!;
    for (let k = 0; k < 3; k++) {
      const d = this.doors[k]!, shut = 0x0058d378 + k * 48, opn = 0x0058d408 + k * 24;
      if (d.s === 1) {
        d.t = f32(d.t + f32(0.0667));
        if (d.t >= 1) [d.t, d.s] = [1, 2];
      } else if (d.s === 2) {
        d.t = f32(d.t + 1);
        if (d.t > 120) [d.t, d.s] = [1, 3];
        continue; // (open: not drawn)
      } else if (d.s === 3) {
        d.t = f32(d.t - f32(0.0667));
        if (d.t <= 0) [d.t, d.s] = [0, 0];
      }
      const u = d.s === 0 ? 0 : d.t, v = f32(1 - u);
      const at = (c: number, o: number) => [0, 1, 2].map((i) => f32(v * pe.f32(c + i * 4) + u * pe.f32(o + i * 4))) as Vec3;
      const a = at(shut, opn), b = at(d.s === 0 ? shut : shut + 24, opn + 12);
      this.extra.push({ model: 0xb2d + k * 2, world: translateLocal(identity(), a[0], a[1], a[2]) });
      this.extra.push({ model: 0xb2e + k * 2, world: translateLocal(identity(), b[0], b[1], b[2]) });
    }
  }

  /** FUN_004a98a0(0xd, n): "LEFT" 0xe80 at (232, 76), n in three digits (0xe72…) from (285, 75), 0xe7f / 0xe82. */
  private leftCount(w: World, n: number) {
    const z = f32(40.1);
    put(w, 0xe7f, 365, 75, z, 1, 1, 1, 5);
    put(w, 0xe82, 382, 75, z, 1, 1, 1, 5);
    put(w, 0xe80, 232, 76, z, 1, 1, 1, 5);
    let v = Math.max(0, n);
    for (let i = 0, d = 100; i < 3; i++, d /= 10) {
      put(w, 0xe72 + Math.min(9, Math.trunc(v / d)), 285 + i * 24, 75, z, 1, 1, 1, 5);
      v %= d;
    }
  }

  /** FUN_0049db40: wait for the keyboard to leave, then the menu again. */
  private exit(w: World) {
    const st = this.st;
    this.t++;
    if (st.kb && !st.kb.dead && this.t < 0x78 * 3) return;
    this.resetFlags(w);
    w.enemies--;
    st.kb = undefined;
    st.exit = 'menu';
    this.dead = true;
  }
}

/** DAT_00a144f6: player 1's ranked words (the kills FREE counts). */
const statsOf0 = (w: World) => statsOf(w, 0).counts[0];

/** FUN_00499fc0: "n / total" at (480, 97) and (528, 97), the slash 0xdda at (516, 97). */
function counter(w: World, n: number, total: number) {
  const num = (v: number, x: number) => {
    if (v < 0 || v >= 1000) return;
    if (v > 99) open(w, (Math.trunc(v / 100) % 10) + 0xdcf, x, 97, 0xb4);
    if (v > 9) open(w, (Math.trunc(v / 10) % 10) + 0xdcf, x + 12, 97, 0xb4);
    open(w, (v % 10) + 0xdcf, x + 24, 97, 0xb4);
  };
  num(n, 0x1e0);
  open(w, 0xdda, 516, 97, 0xb4);
  num(total, 0x210);
}

/**
 * FUN_0049b3c0: the hands on the home row, fading in over 60 frames (alpha × 0.8): models 0x1b9e / 0x1b9f at
 * (0.06, 2.44, −35.876) · rotX 0xdec0 · rotY 0x8240 · S 0.8, until flag 6 or the keyboard goes.
 */
export class Hands implements GameObject {
  dead?: boolean;
  private n = 0;
  private items: DrawItem[] = [];
  private readonly st: LessonState;

  constructor(st: LessonState, w: World) {
    this.st = st;
    w.enemies++;
  }

  update(w: World) {
    const n = ++this.n;
    const a = f32((n < 0x3c ? n * f32(1 / 60) : 1) * f32(0.8));
    const m = scaleLocal(rotateYLocal(rotateXLocal(translateLocal(identity(), f32(0.06), f32(2.44), f32(-35.876)), 0xdec0), 0x8240), f32(0.8), f32(0.8), f32(0.8));
    this.items = [{ model: 0x1b9e, world: m, alpha: a }, { model: 0x1b9f, world: m, alpha: a }];
    if (w.flags[6] === 1 || !ready(this.st)) {
      w.enemies--;
      this.dead = true;
      this.items = [];
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * FUN_0049e9a0: op 0x72's panel without a sprite (Lesson 4) — tod_les_blaster's model 0x1bc0 comes in from z 180, 3 a
 * frame, tilted rotX 0xe7a0, S 1.68; its part 0x1bc1 turns open about (0.2027, 2.2032) after 120 frames, 0x100 a frame
 * up to 0x6800. Counted in DAT_00a39546 until flag 6 (its frames are not used).
 */
export class HingedPanel implements GameObject {
  dead?: boolean;
  private n = 0;
  private open = 0;
  private z: number;
  private items: DrawItem[] = [];
  private readonly p: LessonPanel;

  constructor(p: LessonPanel, w: World) {
    this.p = p;
    this.z = p.z;
    w.enemies++;
  }

  update(w: World) {
    this.n++;
    if (this.z > 0) this.z = f32(this.z - 3);
    if (this.n < 0x78) this.open = 0;
    else if (this.open < 0x6800) this.open += 0x100;
    const s = f32(1.68), hy = f32(0.2027), hz = f32(2.2032);
    const at = (y: number, z: number) => scaleLocal(rotateXLocal(translateLocal(identity(), this.p.x, y, z), 0xe7a0), s, s, s);
    const lid = translateLocal(rotateXLocal(translateLocal(at(f32(this.p.y - 0.2027), f32(this.z - 2.2032)), 0, hy, hz), this.open), 0, -hy, -hz);
    this.items = [{ model: 0x1bc1, world: lid }, { model: 0x1bc0, world: at(this.p.y, this.z) }];
    if (w.flags[6] === 1) {
      w.enemies--;
      this.dead = true;
      this.items = [];
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * FUN_0049a9e0 / FUN_0049aa80: a lesson figure (counted in DAT_00a39546) — skeleton, motion, place, yaw; drawn
 * rotX · rotZ · rotY, moved by its motion. Gone on flag 9 or without the keyboard.
 *   Lesson 1, the zombie (7): walks (0x401) until x < −14, then 0x3fc; held at x −14, each time its motion ends another
 *     (@0058cf28: 0x3fc / 0x3fe), the hit 0x316a9, the screen shaking 0x18 frames, a voice 0x20000141 / 142.
 *     The man (57, 0x20c) just stands.
 *   Lesson 4, the zombie (7): walks until z < −21, then 0x3fc; held at z −21, 16 frames before its end the hits
 *     0x316a9 + 0x1ea9, the shake, the voice 0x200000b7, flag 7 cleared and itself gone (flag 9).
 */
export class Figure implements GameObject {
  dead?: boolean;
  private readonly rig: CharacterRig;
  private readonly place: Placement;
  private readonly sk: number;
  private items: DrawItem[] = [];
  private readonly st: LessonState;

  constructor(st: LessonState, w: World, sk: number, motion: number, pos: Vec3, yaw: number) {
    this.st = st;
    this.sk = sk;
    this.rig = new CharacterRig(w.skeletons[sk]!, sk, motion, w.motions, w.skins[sk]);
    this.rig.order = 1;
    this.place = { pos: [...pos], angles: [0, yaw, 0] };
    w.enemies++;
  }

  update(w: World) {
    const st = this.st, rig = this.rig, p = this.place.pos;
    if (st.figuresOff || !ready(st) || !w.skeletons[this.sk]) {
      w.enemies--;
      this.dead = true;
      this.items = [];
      return;
    }
    if (this.sk === 7) {
      const frames = w.motions.frames(rig.motion);
      if (st.id === 0) {
        if (rig.motion !== 0x401) {
          p[0] = -14;
          if (rig.frame === frames - 1) {
            rig.play(w.rand() & 1 ? 0x3fe : 0x3fc);
            w.sound?.(0x316a9);
            w.shakeStart = 0x18;
            w.sound?.(w.rand() & 1 ? 0x20000141 : 0x20000142);
          }
        } else if (p[0] < -14) {
          rig.play(0x3fc);
          w.sound?.(0x17a9);
        }
      } else if (st.id === 2) {
        if (rig.motion !== 0x401) {
          p[2] = -21;
          if (rig.frame === frames - 0x10) {
            w.sound?.(0x316a9);
            w.shakeStart = 0x18;
            w.sound?.(0x1ea9);
            st.figuresOff = true;
            w.flags[7] = 0;
            w.sound?.(0x200000b7);
          }
        } else if (p[2] < -21) {
          rig.play(0x3fc);
          w.sound?.(0x17a9);
        }
      }
    }
    rig.counter++;
    rig.pose(this.place);
    this.items = [...rig.draw(), ...rig.shadow(this.place.pos)];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
