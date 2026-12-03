import { describe, expect, it } from 'vitest';
import { OpeningCard, OPENING_CARD_PICTURES, openingCardTiles } from './opening-card.ts';

describe('opening title card (FUN_004236d0)', () => {
  it('runs 200 frames, the picture following the frame counter, the second table while 60 < count < 73', () => {
    const c = new OpeningCard();
    const pics: number[] = [];
    let counter = 0, n = 0;
    for (;;) {
      n++;
      const over = c.step(++counter);
      pics.push(c.picture()!);
      if (over) break;
    }
    expect(n).toBe(200);
    // counter 1…: (counter % 10) / 2 → 0 1 1 2 2 3 3 4 4 0 …
    expect(pics.slice(0, 10)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4, 0].map((i) => OPENING_CARD_PICTURES[i]));
    // count 72 (frame 129) … 61 (frame 140): the late table (0x54a never shows)
    expect(pics.slice(128, 140)).not.toContain(0x54a);
    expect(pics.slice(128, 140)).toContain(0x5e0);
  });

  it('tiles a picture 5 × 15 from the top-left', () => {
    const t = openingCardTiles(0x4b4);
    expect(t).toHaveLength(75);
    expect(t[0]).toEqual({ id: 0x4b4, x: 0, y: 0 });
    expect(t[6]).toEqual({ id: 0x4b4 + 6, x: 128, y: 32 });
    expect(t[74]).toEqual({ id: 0x4b4 + 74, x: 512, y: 448 });
  });
});
