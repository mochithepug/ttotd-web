/**
 * The mode select's Options (screen 0xc, `FUN_0047b910`: set-up `FUN_0047b930`, the menu `FUN_0047bab0` with the tasks
 * `FUN_0047bb70` (the row) and `FUN_0047bc30` (the rows' draw and handlers), the end `FUN_0047ba80` → the mode select).
 * The settings live in the save (DAT_00a3bb60 + 0x680…: DAT_00a3c1e0 …); the screen edits a copy and writes it back
 * on EXIT (`FUN_0047c600`, the save written); Esc (0x500a9) leaves without it. Defaults `FUN_004030a0` (@004dd3f0 …).
 *
 * Rows (@00506188: {x, y, label} and a handler each; 11 rows, Up / Down 0x100010 / 0x200020 wrap, sound 0xa9):
 *   0 Difficulty (DAT_00a3c1e0, 0–4, Left / Right wrap; "Very Easy" … @005061f4 + 10v at x 29): the zombies' attack
 *     timer table @005ea674[v] (FUN_004b1410) and the score's percentage "<Pdnx"[v] (FUN_00484e70).
 *   1 Life (c1e1: 0 / 2 / 4 — 4 with unlock bit 1; the digit @005061e2 + 2v at x 37): the start lives @004f2ba0[v].
 *   2 Continue (c1ea: 3 / 5 / 9 (unlock 2) / Free Play (unlock 4, saved 0xff); "Free Play" at x 29, else the digit at
 *     x 37): the continues (FUN_00498500 → DAT_00a3b820).
 *   3 Keyboard Type (c1e6: 0 US / 1 UK @00506240 + 3v, x 36): Tutorial mode's keyboard.
 *   4 Word Size (c1e7: "Normal" / the other @00506228 + 7v, x 32): the rank popup's size (FUN_0040a550).
 *   5 Sound Test Special Effects ("No." at x 32, the number at x 35: 0 … 0x40e; Enter plays @00506248[v]).
 *   6 Sound Test Music (0 … 0x26; Enter plays @005b8fdc[v]). Leaving 5 / 6 stops the sounds (0x80000000 / 2 / 1).
 *   7 Blood Effects (c1e3: 0 " On" / 2 "Off", x 35): the hit flashes and splashes (< 2) and the green pools (< 1).
 *   8 Display Adjustment: the HUD's screen offsets (FUN_0047ccb0) — not ported (no TV overscan in a browser).
 *   9 Default (0x3e16a9): the copy back to the defaults.
 *  10 EXIT (sprite 0x87f at (320, 428), red when chosen; 0x121a9): saved, back to the mode select.
 * Drawn: the 20 tiles 0x8a … (z 200), the title 0xec3 at (344, 16); a label a row at (32, 24y) — red and z 0.9 when
 * chosen (FUN_0047c700: a sprite a character from @00508304, 16 apart, a–z 7 lower, C / G 3 left; flags 0x2000 the
 * light colour); the values at their x (in 16s), the numbers from @00508364 (FUN_0047c940).
 */
import type { PeImage } from '@ttotd/formats';
import type { World } from '../core/object.ts';
import { put } from './drill.ts';

/** The game settings (the save's DAT_00a3c1e0 …). */
export interface GameSettings {
  difficulty: number;
  life: number;
  /** 0 Free Play, else 3 / 5 / 9. */
  continues: number;
  keyboard: number;
  wordSize: number;
  /** 0 on, 2 off. */
  blood: number;
}

/** FUN_004030a0's defaults (@004dd3f0 / @004dd3f1 / @004dd3f2 / @004dd49a / @004dd498 / @004dd499). */
export function defaultSettings(pe?: PeImage): GameSettings {
  if (!pe) return { difficulty: 2, life: 2, continues: 5, keyboard: 1, wordSize: 0, blood: 0 };
  const c = pe.u8(0x004dd3f2);
  return { difficulty: pe.u8(0x004dd3f0), life: pe.u8(0x004dd3f1), continues: c === 0xff ? 0 : c, keyboard: pe.u8(0x004dd498), wordSize: pe.u8(0x004dd499), blood: pe.u8(0x004dd49a) };
}

export interface OptionsInput {
  up?: boolean;
  down?: boolean;
  left?: boolean;
  right?: boolean;
  enter?: boolean;
  esc?: boolean;
}

const f32 = Math.fround;
const WHITE: [number, number, number] = [1, 1, 1];
const RED: [number, number, number] = [1, 0, 0];

export class OptionsScreen {
  /** DAT_00a3b7e0: the row. */
  row = 0;
  /** The copy being edited. */
  readonly settings: GameSettings;
  /** The screen is over: 'save' (EXIT) or 'cancel' (Esc). */
  done?: 'save' | 'cancel';
  /** DAT_00a3b7e8 / DAT_00a3b7ea: the sound tests' numbers. */
  private se = 0;
  private music = 0;
  private readonly pe: PeImage;
  /** DAT_00a3e5c8: the unlocks (Original mode's coins). */
  private readonly unlocks: number;

  constructor(pe: PeImage, settings: GameSettings, unlocks: number) {
    this.pe = pe;
    this.settings = { ...settings };
    this.unlocks = unlocks;
  }

  step(w: World, input: OptionsInput) {
    w.sprites2d = [];
    const pe = this.pe, s = this.settings, u = this.unlocks;
    // FUN_0047bb70: the row
    const was = this.row;
    if (input.up) {
      w.sound?.(0xa9);
      this.row = this.row < 1 ? 10 : this.row - 1;
    }
    if (input.down) {
      w.sound?.(0xa9);
      this.row = this.row < 10 ? this.row + 1 : 0;
    }
    if (this.row !== was && was > 4 && was < 7) {
      for (const id of [0x80000000, 0x80000002, 0x80000001, 0xa9]) w.sound?.(id);
    }
    // FUN_0047bc30: the background, the title, the rows
    for (let k = 0; k < 20; k++) put(w, 0x8a + k, (k % 5) * 128, Math.trunc(k / 5) * 128, 200, 1, 1, 1, 0);
    put(w, 0xec3, 344, 16, 1, 1, 1, 1, 6);
    const lr = input.left ? -1 : input.right ? 1 : 0;
    for (let i = 0; i < 10; i++) {
      const e = pe.u32(0x00506188 + i * 8), y = (pe.u8(e + 1) << 24) >> 24;
      this.text(w, 2, y, pe.cstr(pe.u32(e + 4)), this.row === i);
      const on = this.row === i;
      switch (i) {
        case 0:
          if (on && lr) {
            w.sound?.(0xa9);
            s.difficulty = (s.difficulty + lr + 5) % 5;
          }
          this.text(w, 29, y, pe.cstr(0x005061f4 + s.difficulty * 10));
          break;
        case 1:
          if (on && lr) {
            w.sound?.(0xa9);
            const top = u & 1 ? 4 : 2;
            s.life = lr > 0 ? (s.life >= top ? 0 : s.life + 2) : s.life <= 0 ? top : s.life - 2;
          }
          this.text(w, 37, y, pe.cstr(0x005061e2 + s.life * 2));
          break;
        case 2:
          if (on && lr) {
            w.sound?.(0xa9);
            // FUN_0047bf80: 3 → 5 → 9 (unlock 2) → Free Play (unlock 4) → 3
            const order = [3, 5, ...(u & 2 ? [9] : []), ...(u & 4 ? [0] : [])];
            const k = Math.max(0, order.indexOf(s.continues));
            s.continues = order[(k + lr + order.length) % order.length]!;
          }
          if (s.continues === 0) this.text(w, 29, y, pe.cstr(0x005b9120));
          else this.text(w, 37, y, pe.cstr(0x005061e0 + s.continues * 2));
          break;
        case 3:
          if (on && lr) {
            w.sound?.(0xa9);
            s.keyboard = 1 - s.keyboard;
          }
          this.text(w, 36, y, pe.cstr(0x00506240 + s.keyboard * 3));
          break;
        case 4:
          if (on && lr) {
            w.sound?.(0xa9);
            s.wordSize = 1 - s.wordSize;
          }
          this.text(w, 32, y, pe.cstr(0x00506228 + s.wordSize * 7));
          break;
        case 5:
        case 6: {
          const n = i === 5 ? 0x40f : 0x27;
          let v = i === 5 ? this.se : this.music;
          if (on && lr) v = (v + lr + n) % n;
          this.text(w, 32, y, pe.cstr(0x005b912c));
          this.number(w, 35, y, v);
          if (on && input.enter) {
            if (i === 5) {
              for (const id of [0x80000002, 0x80000001]) w.sound?.(id);
              w.sound?.(pe.u32(0x00506248 + v * 8));
            } else w.sound?.(pe.u32(0x005b8fdc + v * 4));
          }
          if (i === 5) this.se = v;
          else this.music = v;
          break;
        }
        case 7:
          if (on && lr) {
            w.sound?.(0xa9);
            s.blood = s.blood !== 0 ? 0 : 2;
          }
          this.text(w, 35, y, pe.cstr(s.blood === 0 ? 0x0050623c : 0x00506238));
          break;
        case 8:
          if (on && input.enter) w.sound?.(0x3016a9); // (the adjustment screen is not ported)
          break;
        case 9:
          if (on && input.enter) {
            w.sound?.(0x3e16a9);
            Object.assign(s, defaultSettings(pe));
            this.se = this.music = 0;
          }
          break;
      }
    }
    // EXIT
    put(w, 0x87f, 320, 18 * 24 - 4, 1, 1, 1, 1, 10, this.row === 10 ? RED : WHITE);
    if (this.row === 10 && input.enter) {
      w.sound?.(0x121a9);
      this.done = 'save';
    }
    if (input.esc) {
      w.sound?.(0x500a9);
      this.done = 'cancel';
    }
  }

  /** FUN_0047c700(x, y, text, 1 / 0x111): a sprite a character, 16 apart; red and z 0.9 when chosen. */
  private text(w: World, x: number, y: number, t: string, chosen = false) {
    const pe = this.pe, z = chosen ? f32(0.9) : 1, tint = chosen ? RED : WHITE;
    let px = x * 16;
    for (const ch of t) {
      const c = ch.charCodeAt(0);
      let id = c < 0x80 ? pe.i16(0x00508304 + c * 2) : 0, dx = 0, dy = 0;
      if (c >= 0x61 && c <= 0x7a) dy = 7;
      else if (c === 0x43 || c === 0x47) dx = -3;
      else if (c === 0x7e) id = 0x86f;
      if (id > 0) put(w, id, px + dx, y * 24 + dy, z, 1, 1, 1, 0, tint);
      px += 16;
    }
  }

  /** FUN_0047c940(x, y, v): up to four digits (@00508364), the units at x + 32. */
  private number(w: World, x: number, y: number, v: number) {
    const pe = this.pe, px = x * 16, py = y * 24;
    const d = (k: number, at: number) => put(w, pe.i16(0x00508364 + k * 2), at, py, 1, 1, 1, 1, 0);
    const th = Math.trunc((v % 10000) / 1000), h = Math.trunc((v % 1000) / 100), t = Math.trunc((v % 100) / 10);
    if (th > 0) d(th, px - 16);
    if (h > 0 || v > 99) d(h, px);
    if (t > 0 || v > 99) d(t, px + 16);
    d(v % 10, px + 32);
  }
}
