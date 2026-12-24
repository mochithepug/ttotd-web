import { describe, expect, it } from 'vitest';
import { separateBoxes, type WordBox } from '../src/objects/wordbox.ts';

/** Two boxes 20 px apart in height at the same place across (P 640, depth −40). */
const pair = (a: object, b: object) => {
  const box = (y: number, owner: object) => ({ pos: [0, (y * -40) / 640, -40], width: 3, owner: { wordFlags: 0, ...owner } }) as unknown as WordBox;
  const boxes = [box(0, a), box(20, b)];
  const y = boxes.map((x) => x.pos[1]);
  separateBoxes(boxes, 640);
  return boxes.map((x, i) => x.pos[1] !== y[i]);
};

describe('FUN_004aec20: overlapping word boxes', () => {
  it('are pushed apart', () => expect(pair({}, {})).toEqual([true, true]));
  it('box flag 0x400: stays on its owner, the other still moves', () => expect(pair({ boxStays: true }, {})).toEqual([false, true]));
  it("box flag 0x200: the staff roll's words stay", () => expect(pair({ wordFlags: 0x2000000 }, { wordFlags: 0x2000000 })).toEqual([false, false]));
});
