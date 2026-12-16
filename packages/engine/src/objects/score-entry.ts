/**
 * The score table entry after the ending (game states 0xd / 0xe: set-up `FUN_004893e0` → `FUN_00489a70`, then each
 * frame): when the evaluation ends (FUN_0047ea30) on the ending (DAT_00a10c08 = 0xb) and the player's score
 * FUN_00484ed0 beats a record of the mode's table (FUN_00484b80: the first of the eight @00a3c8c8 Arcade / @00a3cdc8
 * Original whose score is below it; the player's state must be 7) — else straight to the next screen.
 *
 * Four text buffers (@00818df0, 0x8c apart: FUN_004022f0) — the name (12), the age (2, digits only), the job (12) and
 * the comment (45, lines of 15: Enter below column 30 starts a new one) — and a fifth row, OK (@005b9d9c / @005b9d98).
 * Tab goes down a row, Shift+Tab up; Enter on OK ends it, on another row goes down. A row's text is edited by
 * FUN_00402310 (mode 1 any character, 2 digits only, 0 none past the row's length): a character in at the cursor (sound
 * 0x836a9), Backspace / Delete out (0x936a9), the arrows / Home / End move; then cut back to the row's length
 * (FUN_004a1d10 / FUN_004029c0).
 * Drawn: the strip 0x976 … 0x97a at (128i, −16) z 100.5, the player's mark 0x62b + p at (485, 38) and 0x975 at (68,
 * 39) (z 100.4); each row's label @005b9da0 {sprite, x, y} at (x, y − 16) z 100.1, the current row's second sprite
 * (+1) over it at z 50.05 blinking (|128 − b| / 128 · 0.8 + 0.2, b += 6 a frame, restarting on a row change); the
 * letters as glyph models at view (col · 0.58 + x, y, −15) turned x 0x4000 × 0.75, alpha 0.99 (@005b9dc8; the comment
 * by lines of 15, 0.62 apart); the cursor "＿" (0x1e35, @005b9de8) at its column, |64 − b % 128| / 64 · 0.8 + 0.19; the
 * seconds left (60 − t / 60) as the HUD's digits (FUN_004add00) at view (5400 / P, 4920 / P, −30).
 * After 0xe10 frames or OK: the record goes in (FUN_00489d20: the score, the player, the speed class, the date, the
 * four texts) and the table is shown (FUN_00489b70 → screen 8, DAT_005e9bd0 = 2 Arcade / 3 Original).
 */
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { ScoreRecord } from './rankings.ts';
import { hudModel } from './typing-hud.ts';

const f32 = Math.fround;

/** @005b9d9c: each row's length. */
export const SCORE_FIELDS = [12, 2, 12, 45] as const;
const ROWS: readonly [number, number, number][] = [
  [0x7b8, 110, 95],
  [0x5d, 224, 160],
  [0x720, 111, 224],
  [0x7a2, 86, 291],
  [0x39d, 257, 419],
];
const POS: readonly [number, number][] = [
  [f32(-3.16), f32(2.7)],
  [-0.25, f32(1.18)],
  [f32(-3.16), f32(-0.35)],
  [f32(-4.03), f32(-1.91)],
];

/** FUN_00484b80: the place (0 = first) a score takes in an 8-record table, or −1. */
export function scorePlace(list: readonly (ScoreRecord | undefined)[], score: number): number {
  for (let i = 0; i < 8; i++) if ((list[i]?.score ?? 0) < score) return i;
  return -1;
}

/** FUN_00489d20: the record put in at `place`, the ones below moved down, the last dropped. */
export function insertScore(list: readonly (ScoreRecord | undefined)[], place: number, r: ScoreRecord): (ScoreRecord | undefined)[] {
  const out = Array.from({ length: 8 }, (_, i) => list[i]);
  out.splice(place, 0, r);
  return out.slice(0, 8);
}

/** FUN_004a1ca0: the display column of character `i` (a newline moves on to the next multiple of 15). */
export function textColumn(text: string, i: number): number {
  let c = 0;
  for (let k = 0; k < i && k < text.length; k++) c = text[k] === '\n' ? c + 15 - (c % 15) : c + 1;
  return c;
}

/** What the 2D layer draws: each row's letters at their screen places and the cursor. */
export interface ScoreEntryView {
  glyphs: { ch: string; x: number; y: number; alpha: number }[];
  cursor?: { x: number; y: number; alpha: number };
}

const TYPABLE = /^[A-Za-z0-9?!%' $#@.,\-"&/():*]$/;

export class ScoreEntry implements GameObject {
  dead?: boolean;
  readonly texts = ['', '', '', ''];
  /** DAT_008190b2: the row (4 = OK). */
  row = 0;
  private readonly cursors = [0, 0, 0, 0];
  /** DAT_00a143a4: frames; DAT_00819020: the blink. */
  private t = 0;
  private blink = 0;
  /** The record made at the end. */
  record?: ScoreRecord;
  view?: ScoreEntryView;
  private readonly player: number;
  private readonly score: number;
  private readonly speed: number;
  private readonly date: [number, number, number];

  constructor(player: number, score: number, speed: number, date: [number, number, number]) {
    this.player = player;
    this.score = score;
    this.speed = speed;
    this.date = date;
  }

  update(w: World) {
    w.sceneOff = true;
    w.viewItems = { items: [], light: 1 };
    const k = w.enter ? 'Enter' : w.key;
    const before = this.row;
    let finish = false;
    if (k === 'Tab') this.row = Math.min(4, this.row + 1);
    else if (k === 'BackTab') this.row = Math.max(0, this.row - 1);
    else if (k === 'Enter') {
      if (this.row === 4) finish = true;
      else if (this.row === 3 && textColumn(this.texts[3]!, this.texts[3]!.length) < 0x1e) this.insert(w, '\n');
      else this.row++;
    } else if (k !== undefined && this.row < 4) this.edit(w, k);
    if (this.row !== before) this.blink = 0;
    this.draw2d(w);
    this.blink = (this.blink + 6) & 0xff;
    if (this.t > 0xe0f || finish) {
      this.record = { score: this.score, player: this.player, speed: this.speed, date: this.date, texts: [this.texts[0]!, this.texts[2]!, this.texts[3]!], digits: this.texts[1]! };
      this.dead = true;
      this.view = undefined;
      return;
    }
    this.t++;
  }

  /** FUN_00402960 / FUN_00402310's insertion, then the cut back to the row's length. */
  private insert(w: World, ch: string) {
    const r = this.row, s = this.texts[r]!, c = this.cursors[r]!;
    this.texts[r] = s.slice(0, c) + ch + s.slice(c);
    this.cursors[r] = c + 1;
    this.cut(r);
    w.sound?.(0x836a9);
  }

  private cut(r: number) {
    const s = this.texts[r]!, max = SCORE_FIELDS[r]!;
    let n = s.length;
    while (n > 0 && textColumn(s, n) > max) n--;
    if (n < s.length) this.texts[r] = s.slice(0, n);
    this.cursors[r] = Math.min(this.cursors[r]!, this.texts[r]!.length);
  }

  /** FUN_00402310(buffer, player, mode): mode 0 past the row's length, 2 digits only on the age, else 1. */
  private edit(w: World, k: string) {
    const r = this.row, s = this.texts[r]!, c = this.cursors[r]!;
    const mode = SCORE_FIELDS[r]! < textColumn(s, s.length) ? 0 : r === 1 ? 2 : 1;
    switch (k) {
      case 'Backspace':
        if (c > 0) {
          this.texts[r] = s.slice(0, c - 1) + s.slice(c);
          this.cursors[r] = c - 1;
          w.sound?.(0x936a9);
        }
        return;
      case 'Delete':
        if (c < s.length) {
          this.texts[r] = s.slice(0, c) + s.slice(c + 1);
          w.sound?.(0x936a9);
        }
        return;
      case 'Home':
        this.cursors[r] = 0;
        return;
      case 'End':
        this.cursors[r] = s.length;
        return;
      case 'ArrowLeft':
        this.cursors[r] = Math.max(0, c - 1);
        return;
      case 'ArrowRight':
        this.cursors[r] = Math.min(s.length, c + 1);
        return;
    }
    if (mode === 0 || !TYPABLE.test(k) || (mode === 2 && !/^[0-9]$/.test(k))) return;
    this.insert(w, k);
  }

  private draw2d(w: World) {
    const s = (w.sprites2d ??= []);
    for (let i = 0; i < 5; i++) s.push({ id: 0x976 + i, x: i * 128, y: -16, z: f32(100.5), alpha: 1, anchor: 0 });
    s.push({ id: 0x62b + this.player, x: 485, y: 38, z: f32(100.4), alpha: 1, anchor: 0 });
    s.push({ id: 0x975, x: 68, y: 39, z: f32(100.4), alpha: 1, anchor: 0 });
    for (let i = 0; i < 5; i++) {
      const [id, x, y] = ROWS[i]!;
      s.push({ id, x, y: y - 16, z: f32(100.1), alpha: 1, anchor: 0 });
    }
    const [id, x, y] = ROWS[this.row]!;
    s.push({ id: id + 1, x, y: y - 16, z: f32(50.05), alpha: f32(f32(f32(Math.abs(0x80 - this.blink) * f32(0.0078125)) * f32(0.8)) + f32(0.2)), anchor: 0 });
    // the letters and the cursor: view (x, y, −15) → 640 / 15 pixels a unit
    const at = (r: number, col: number) => {
      const [px, py] = POS[r]!;
      const vx = r === 3 ? f32((col % 15) * f32(0.58) + px) : f32(col * f32(0.58) + px);
      const vy = r === 3 ? f32(py - Math.trunc(col / 15) * f32(0.62)) : py;
      return { x: 320 + (vx * 640) / 15, y: 240 - (vy * 640) / 15 };
    };
    const glyphs: ScoreEntryView['glyphs'] = [];
    for (let r = 0; r < 4; r++) {
      const t = this.texts[r]!;
      for (let i = 0; i < t.length; i++) if (t[i] !== '\n') glyphs.push({ ch: t[i]!, ...at(r, textColumn(t, i)), alpha: f32(0.99) });
    }
    let cursor: ScoreEntryView['cursor'];
    if (this.row < 4) {
      const col = textColumn(this.texts[this.row]!, this.cursors[this.row]!);
      if (col < SCORE_FIELDS[this.row]!) cursor = { ...at(this.row, col), alpha: f32(f32(f32(Math.abs(0x40 - (this.blink & 0x7f)) * f32(0.015625)) * f32(0.8)) + f32(0.19)) };
    }
    this.view = { glyphs, cursor };
    // the seconds left (FUN_004add00)
    const left = 0x3c - Math.trunc(this.t / 0x3c);
    if (left >= 0 && left <= 0x3c) {
      const p = { x: f32(5400 / w.projScale), y: f32(4920 / w.projScale), z: -30, s: 1, alpha: 1, sx: 1, sy: 1 };
      const items: DrawItem[] = [];
      if (left > 9) items.push(hudModel(p, Math.trunc(left / 10) + 0x1cac, (m) => m));
      items.push(hudModel(p, (left % 10) + 0x1cb6, (m) => m));
      w.viewItems!.items.push(...items);
    }
  }

  draw(): DrawItem[] {
    return [];
  }
}
