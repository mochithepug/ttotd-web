/**
 * The high-score name entry after a stage's results (results states 4–5: FUN_00492640 / FUN_00492780).
 *
 * Each stage keeps a top 10 (DAT_00a3d508 + stage · 0xa0: entries of 16 bytes {i32 score, name}; zeroed at start —
 * FUN_004a1da0). FUN_004a1de0(5, stage, record): the first place whose score is below the result, else −1 (no entry).
 * Only in typing mode and without the pause menu having been opened (DAT_009e63a0).
 *
 * The entry (set-up FUN_00498be0, a frame FUN_00498c30, drawn by FUN_00498fb0): a text buffer (FUN_004022f0) edited by
 * FUN_00402310 — a typed letter is inserted at the cursor (FUN_00402960), Backspace deletes before it, Delete at it,
 * the arrows / Home / End move it; a name longer than 5 is cut back to 5 (FUN_004029c0). Sound 0x836a9 for a letter,
 * 0x936a9 for a deletion. Enter asks "Is this name OK?" with NO circled (mode 2); Up → YES (mode 1), Down → NO
 * (0x3e16a9 each); Enter on YES → done (0x3016a9), on NO or Esc → back to typing (0x500a9). Done: the name's first
 * five characters (FUN_00498f80) and the score go into the table at the place (FUN_004a1e50, the rest moved down).
 */
import type { World } from '../core/object.ts';

export interface HighScore {
  score: number;
  name: string;
}

/** The per-stage top 10 (local storage in the web app). */
export interface HighScoreStore {
  load(stage: number): HighScore[] | undefined;
  save(stage: number, list: HighScore[]): void;
}

export const NAME_LENGTH = 5;
const TABLE_SIZE = 10;

/** FUN_004a1de0(5, …): the place (0 = first) a score takes in the table, or −1. */
export function highScorePlace(list: readonly HighScore[], score: number): number {
  for (let i = 0; i < TABLE_SIZE; i++) if ((list[i]?.score ?? 0) < score) return i;
  return -1;
}

/** FUN_004a1e50(5, …): the entry put in at `place`, the ones below moved down, the last dropped. */
export function insertHighScore(list: readonly HighScore[], place: number, e: HighScore): HighScore[] {
  const out = Array.from({ length: TABLE_SIZE }, (_, i) => list[i] ?? { score: 0, name: '' });
  out.splice(place, 0, e);
  return out.slice(0, TABLE_SIZE);
}

/** The characters the English charset has a code for (FUN_00402b50: letters, digits, the punctuation table). */
const TYPABLE = /^[A-Za-z0-9?!%' $#@.,\-"&/():*]$/;

/** What the screen shows (FUN_00498fb0). */
export interface NameEntryView {
  /** 0 typing, 1 confirm with YES circled, 2 confirm with NO circled (DAT_0083931c). */
  mode: number;
  /** 0 … 9: "1st" … "10th" (sprite 0xbb2 + place). */
  place: number;
  name: string;
  /** The cursor's column (FUN_004a1c80), shown below 5. */
  cursor: number;
  /**
   * DAT_00839318's low byte (FUN_00498fb0's panel): 0xd a stage's results — "CHAPTER RANKING" 0xbbd, "AC MODE" 0xbbc —,
   * 0xb the final evaluation — 0xbcb and the same 0xbbc (bit 2: label + 0xe; ((~v & 8) | 0x2ef0) >> 2 is 0xbbe only with
   * bit 8 clear, which neither panel has: the exe's evaluation entry only runs in Arcade, DAT_00a3e760 = 0).
   */
  panel: number;
  /** The cursor's alpha this frame (FUN_00498c30: a triangle wave on the frame counter). */
  cursorAlpha: number;
}

export class NameEntry {
  name = '';
  /** FUN_00498fb0's panel (NameEntryView.panel). */
  panel = 0xd;
  private cursor = 0;
  private mode = 0;
  readonly place: number;
  /** Sounds: a letter in (0x836a9; Drill mode's FUN_004a8900 0x736a9) and Enter to the question (Drill mode 0x536a9). */
  private readonly sounds: { insert: number; ask?: number };

  constructor(place: number, sounds: { insert: number; ask?: number } = { insert: 0x836a9 }) {
    this.place = place;
    this.sounds = sounds;
  }

  /** One frame (FUN_00498c30) with this frame's key (`w.key`: a character, or a key name) and Enter. True: done. */
  step(w: World): boolean {
    const k = w.enter ? 'Enter' : w.key;
    if (this.mode === 0) {
      if (k === 'Enter') {
        if (this.sounds.ask) w.sound?.(this.sounds.ask);
        this.mode = 2;
        return false;
      }
      if (k === undefined) return false;
      let edited: 'insert' | 'delete' | undefined;
      switch (k) {
        case 'Backspace':
          if (this.cursor > 0) {
            this.name = this.name.slice(0, this.cursor - 1) + this.name.slice(this.cursor);
            this.cursor--;
            edited = 'delete';
          }
          break;
        case 'Delete':
          if (this.cursor < this.name.length) {
            this.name = this.name.slice(0, this.cursor) + this.name.slice(this.cursor + 1);
            edited = 'delete';
          }
          break;
        case 'Home':
          this.cursor = 0;
          break;
        case 'End':
          this.cursor = this.name.length;
          break;
        case 'ArrowLeft':
          this.cursor = Math.max(0, this.cursor - 1);
          break;
        case 'ArrowRight':
          this.cursor = Math.min(this.name.length, this.cursor + 1);
          break;
        default:
          if (TYPABLE.test(k)) {
            this.name = this.name.slice(0, this.cursor) + k + this.name.slice(this.cursor);
            this.cursor++;
            edited = 'insert';
          }
      }
      if (edited) {
        // FUN_004029c0(buffer, 5): a sixth character is cut off again
        if (this.name.length > NAME_LENGTH) {
          this.name = this.name.slice(0, NAME_LENGTH);
          this.cursor = Math.min(this.cursor, NAME_LENGTH);
        }
        w.sound?.(edited === 'insert' ? this.sounds.insert : 0x936a9);
      }
      return false;
    }
    switch (k) {
      case 'Enter':
        if (this.mode === 1) {
          w.sound?.(0x3016a9);
          return true;
        }
        w.sound?.(0x500a9);
        this.mode = 0;
        break;
      case 'Escape':
        w.sound?.(0x500a9);
        this.mode = 0;
        break;
      case 'ArrowDown':
        w.sound?.(0x3e16a9);
        this.mode = 2;
        break;
      case 'ArrowUp':
        w.sound?.(0x3e16a9);
        this.mode = 1;
        break;
    }
    return false;
  }

  view(frame: number): NameEntryView {
    // FUN_00498c30: |20 − frame % 40| · 0.05 · 0.8 + 0.19
    const t = Math.abs(0x14 - (frame % 0x28));
    return { mode: this.mode, place: this.place, name: this.name, cursor: this.cursor, cursorAlpha: t * 0.05 * 0.8 + 0.19, panel: this.panel };
  }
}
