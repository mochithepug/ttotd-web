/**
 * The opening's title card: object type 0x60 on screen 0xb (`FUN_00422c00` → `FUN_004236d0` when DAT_00a3b858 =
 * 0xb), spawned by the first script of adv2evtbl.bin (stage 13), which then waits for flag 248.
 *
 * Set-up: count (obj +0x11c) = 200. Every frame: a full-screen picture of 75 tiles (128 × 32, five to a row from
 * (0, 0), FUN_00493d60: z 2, scale 1, top-left, alpha 1), tile id = picture + 5 · row + column. The picture is
 * picked by the frame counter g_rng_counter (+1 every frame, main loop): table[(counter % 10) / 2] — @004decf8
 * (0x4b4, 0x4ff, 0x54a, 0x595, 0x5e0) normally, @004ded04 (0x5e0, 0x4ff, 0x595, 0x5e0, 0x4ff) while 60 < count < 73.
 * Then count − 1; below 1: flag 248 (DAT_00a397b8), texture set 0x1fd released, DAT_00a14048 & ~0x20, gone.
 */

import type { DrawItem, GameObject, World } from '../core/object.ts';
import { TITLE_CARD_FLAG } from './t60-titlecard.ts';

export const OPENING_CARD_PICTURES = [0x4b4, 0x4ff, 0x54a, 0x595, 0x5e0];
const LATE_PICTURES = [0x5e0, 0x4ff, 0x595, 0x5e0, 0x4ff];
const LENGTH = 200;

/** Every tile id the card can draw. */
export const OPENING_CARD_TILES = OPENING_CARD_PICTURES.flatMap((p) => Array.from({ length: 75 }, (_, k) => p + k));

/** The 75 tiles of a picture: {id, x, y}, top-left anchored in 640 × 480. */
export function openingCardTiles(picture: number): { id: number; x: number; y: number }[] {
  return Array.from({ length: 75 }, (_, k) => ({ id: picture + k, x: (k % 5) * 128, y: Math.trunc(k / 5) * 32 }));
}

export class OpeningCard implements GameObject {
  /** obj +0x11c. */
  count = LENGTH;
  dead?: boolean;
  private shown?: number;

  /** As a game object: DAT_00a14048 bit 0x20 while up (the scenery is not drawn), flag 248 when over. */
  update(w: Pick<World, 'frame' | 'titleUp' | 'flags'>) {
    const over = this.step(w.frame);
    w.titleUp = !over;
    if (over) {
      w.flags[TITLE_CARD_FLAG] = 1;
      this.dead = true;
    }
  }

  /** One frame with the game's frame counter. True once over (the frame flag 248 is set). */
  step(counter: number): boolean {
    if (this.count < 1) return true;
    const table = this.count < 0x49 && this.count > 0x3b ? LATE_PICTURES : OPENING_CARD_PICTURES;
    this.shown = table[((counter % 10) & ~1) / 2]!;
    return --this.count < 1;
  }

  /** The picture drawn this frame. */
  picture(): number | undefined {
    return this.shown;
  }

  draw(): DrawItem[] {
    return [];
  }
}
