/**
 * Original mode's puzzle pieces (DAT_00a3e760 = 1). After a chapter is cleared FUN_00451ac0 goes to game state 0x11
 * (`FUN_004a0680`) instead of back to the select: FUN_004a0bb0(chapter) awards the chapter's pieces not yet held (five
 * a chapter, bits of DAT_00a3e5cc[chapter], saved):
 *   0 the clear; 1 the chapter's result value (its entry's +2) ≥ @005e9b10[chapter]; 2 the accuracy (FUN_00484dc0)
 *   ≥ @005e9b1c[chapter]; 3 the rank-A words (+0x138) ≥ @005e9b24[chapter]; 4 no continue in the run (+0x4: FUN_00483690
 *   sets it at a continue, FUN_00495430 clears it at the run's start — RunStats.continued).
 * None new → straight on (FUN_004a0b80: the select, or the ending after chapter 6). Else every five pieces held passes
 * a step (DAT_00839441 = the new total / 5 when it went up) and the screen (state 0x12, task `FUN_004a07e0`, voice
 * 0x2000013c) shows:
 *   the chapter's name 0xe20 + chapter at (63, 47) z 10; the band 0xdf6 at (0, 124) × (80, 18.875) z 20, the headings
 *   0xdf7 (64, 103) / 0xdf8 (64, 154), 0xdf5 (482, 91), the five conditions 0xe12 … 0xe16 at (287, 138 + 26.5i) z 10;
 *   digits (FUN_00493e80, sprites 0xe08 + d, 13 apart, z 5): the pieces held (2) at (529, 104), the thresholds — the
 *   value (4) at (479, 166), the accuracy (2) at (534, 192), the A words (2) at (480, 219); the held pieces 0xdf4 at
 *   (68 + 37i, 132 + 26i) z 5 (a new one at +16 centred, turning: scale x sin((n % 90) · 0x2d8)); 0xdfa + 3 at (210, …)
 *   and 0xebe at (144, 365), the new pieces' count 0xdfe + n % 10 at (314, 353). Enter (pad 8 / key 0x80000): with a
 *   step passed, its page (voice 0x20000144): @005e9b2c[step − 1] at (64, 151), 0xe1d at (64, 119), 0xdfa at (210, …);
 *   Enter there sets the step's unlock bits in DAT_00a3e5c8 (6: 0x10, 5: 4, 4: 0x20, 3: 2, 2: 8, 1: 1 — each with those
 *   below) and ends; else it ends.
 *   Behind it the tiles 0xe83… (FUN_004a8f30).
 * From the chapter select (`FUN_004a0a20`; Up held and Enter): the front chapter's pieces as they stand, 0xdfa + 1 (2 with all
 * five); Enter or Esc closes it (0x500a9).
 *   A character (skeleton 0x39, motion 0x343 then 0x345; rig order 1) stands at view (−10, −22, −27) turned z 0xfd80,
 *   y 0x8e88 (FUN_004a0d60 / FUN_004a0dd0), lit by light set 1.
 */
import type { PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';

const f32 = Math.fround;

/** The save's pieces (DAT_00a3e5cc[6]) and unlocks (DAT_00a3e5c8). */
export interface PieceStore {
  pieces: number[];
  unlocks: number;
  save(): void;
}

/** What the chapter earned (FUN_004a0bb0's inputs for that chapter). */
export interface ChapterResult {
  chapter: number;
  value: number;
  accuracy: number;
  wordsA: number;
  continued: boolean;
}

/** FUN_004a0d30: the pieces held. */
export function piecesHeld(store: PieceStore): number {
  let n = 0;
  for (let c = 0; c < 6; c++) for (let k = 0; k < 5; k++) if (store.pieces[c]! & (1 << k)) n++;
  return n;
}

/** FUN_004a0bb0: the new pieces' bits (and they are put in the store). */
export function awardPieces(pe: PeImage, store: PieceStore, r: ChapterResult): number {
  const c = r.chapter;
  let bits = 0;
  const has = (k: number) => (store.pieces[c]! & (1 << k)) !== 0;
  if (!has(0)) bits |= 1;
  if (!has(1) && pe.u16(0x005e9b10 + c * 2) <= r.value) bits |= 2;
  if (!has(2) && pe.u8(0x005e9b1c + c) <= r.accuracy) bits |= 4;
  if (!has(3) && pe.u8(0x005e9b24 + c) <= r.wordsA) bits |= 8;
  if (!has(4) && !r.continued) bits |= 0x10;
  store.pieces[c] = store.pieces[c]! | bits;
  return bits;
}

const UNLOCKS = [0, 1, 8, 2, 0x20, 4, 0x10];

export class PuzzleScreen implements GameObject {
  dead?: boolean;
  private readonly pe: PeImage;
  private readonly store: PieceStore;
  private readonly chapter: number;
  /** DAT_0083943c the new pieces' count, DAT_00839440 their bits, DAT_00839441 the step passed (0 none). */
  private readonly count: number;
  private readonly bits: number;
  private readonly step: number;
  /** Opened from the chapter select. */
  private readonly viewing: boolean;
  /** +0x1358 the page, +0x1334 its frames. */
  private page = 0;
  private t = 0;
  private readonly rig?: CharacterRig;
  private readonly place: Placement = { pos: [-10, -22, -27], angles: [0, 0x8e88, 0xfd80] };
  private items: DrawItem[] = [];

  /** `r`: the chapter just cleared (its pieces are awarded), or only the chapter to look at. */
  constructor(pe: PeImage, w: World, store: PieceStore, r: ChapterResult | { chapter: number }) {
    this.pe = pe;
    this.store = store;
    this.chapter = r.chapter;
    const before = piecesHeld(store);
    this.viewing = !('value' in r);
    this.bits = 'value' in r ? awardPieces(pe, store, r) : 0;
    let n = 0;
    for (let k = 0; k < 5; k++) if (this.bits & (1 << k)) n++;
    this.count = n;
    const after = before + n;
    this.step = Math.trunc(after / 5) > Math.trunc(before / 5) ? Math.trunc(after / 5) : 0;
    if (!this.viewing) store.save();
    if (n > 0) w.sound?.(0x2000013c);
    const sk = w.skeletons[0x39];
    if (sk) {
      this.rig = new CharacterRig(sk, 0x39, 0x343, w.motions, w.skins[0x39]);
      this.rig.order = 1;
    }
  }

  /** No new piece: nothing to show (FUN_004a0b80 at once). */
  get empty(): boolean {
    return this.count === 0;
  }

  update(w: World) {
    w.sceneOff = true;
    w.viewItems = { items: [], light: 1 };
    const s = (w.sprites2d ??= []);
    const put = (id: number, x: number, y: number, z: number, sx = 1, sy = 1, anchor = 5) => s.push({ id, x, y, z: f32(z), sx, sy, alpha: 1, anchor });
    this.t++;
    for (let i = 0; i < 20; i++) put(0xe83 + i, (i % 5) * 128, Math.trunc(i / 5) * 128, 200, 1, 1, 0);
    // the character (FUN_004a0dd0): 0x343, then 0x345 looping
    const r = this.rig;
    if (r) {
      r.pose(this.place);
      r.counter++;
      if (r.motion === 0x343 && r.frame === w.motions.frames(0x343) - 1) r.blendTo(0x345, 0, 2);
      this.items = r.draw().map((d) => ({ ...d, lightSet: 1 as const }));
      w.viewItems.items.push(...this.items);
    }
    put(0xe20 + this.chapter, 63, 47, 10);
    const enter = w.enter;
    if (this.viewing) {
      this.pieces(w, put);
      this.prompt(put, this.store.pieces[this.chapter] === 0x1f ? 2 : 1);
      if (enter || w.key === 'Enter' || w.key === 'Escape') {
        w.sound?.(0x500a9);
        this.dead = true;
      }
    } else if (this.page === 0) {
      this.pieces(w, put);
      this.prompt(put, 3);
      if (enter) this.page = this.step ? 1 : 3;
    } else if (this.page === 1 || this.page === 2) {
      if (this.page === 1) {
        w.sound?.(0x20000144);
        this.page = 2;
      }
      put(this.pe.i16(0x005e9b2c + (this.step - 1) * 2), 64, 151, 10);
      put(0xe1d, 64, 119, 20);
      this.prompt(put, 0);
      if (enter) {
        let u = 0;
        for (let k = this.step; k >= 1; k--) u |= UNLOCKS[k]!;
        this.store.unlocks |= u;
        this.store.save();
        this.dead = true;
      }
    } else this.dead = true;
  }

  /** FUN_004a1070. */
  private pieces(w: World, put: (id: number, x: number, y: number, z: number, sx?: number, sy?: number, anchor?: number) => void) {
    const pe = this.pe, c = this.chapter;
    put(0xdf6, 0, 124, 20, 80, f32(18.875));
    put(0xdf7, 64, 103, 10);
    put(0xdf8, 64, 154, 10);
    put(0xdf5, 482, 91, 10);
    for (let i = 0; i < 5; i++) put(0xe12 + i, 287, [138, 165, 191, 218, 244][i]!, 10);
    const digits = (v: number, n: number, x: number, y: number) => {
      for (let k = n - 1, i = 0; k >= 0; k--, i++) put(0xe08 + (Math.trunc(v / 10 ** k) % 10), x + 13 * i, y, 5);
    };
    digits(piecesHeld(this.store), 2, 529, 104);
    digits(pe.u16(0x005e9b10 + c * 2), 4, 479, 166);
    digits(pe.u8(0x005e9b1c + c), 2, 534, 192);
    digits(pe.u8(0x005e9b24 + c), 2, 480, 219);
    for (let i = 0; i < 5; i++) {
      if (!(this.store.pieces[c]! & (1 << i))) continue;
      const x = 68 + 37 * i, y = 132 + 26 * i;
      if (this.bits & (1 << i)) put(0xdf4, x + 16, y + 16, 5, f32(Math.sin(((w.frame % 0x5a) * 0x2d8 * Math.PI * 2) / 65536)), 1, 10);
      else put(0xdf4, x, y, 5);
    }
  }

  /** FUN_004a0f90(page). */
  private prompt(put: (id: number, x: number, y: number, z: number, sx?: number, sy?: number, anchor?: number) => void, k: number) {
    const pe = this.pe;
    put(0xdfa + k, 210, (k !== 2 ? pe.f32(0x0058d648) : 0) + pe.f32(0x0058de68), f32(30.96), 1, 1, 9);
    put(0xebe, 144, 365, 31, 1, 1, 9);
    if (k === 3) put(0xdfe + (this.count % 10), 314, 353, 30);
  }

  draw(): DrawItem[] {
    return [];
  }
}
