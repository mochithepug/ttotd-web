import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PeImage } from '@ttotd/formats';
import type { WordDeck } from '../src/core/words.ts';
import { WordBox, type WordOwner } from '../src/objects/wordbox.ts';

const dir = process.env.TTOTD_DIR;
describe('the brackets of a box just targeted (FUN_0040a760)', () => {
  it.skipIf(!dir)('close in over 15 frames: five sets, then fewer and smaller, then the one that stays', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const box = new WordBox({ flags: 1, wordFlags: 4, hp: 1 } as WordOwner, 0, pe, {} as WordDeck);
    Object.assign(box, { word: 'zoom', width: 6, pos: [0, 0, -30], shown: true, targeted: true, projScale: 554 });
    const sets = (zoom: number) => {
      box.zoom = zoom;
      const cones = box.draw((m) => m).filter((i) => i.model === 0x1ccb);
      return { n: cones.length / 4, far: Math.max(...cones.map((c) => c.world[13]!)) };
    };
    expect([0, 1, 3, 6, 9, 12, 14, 15].map((z) => sets(z).n)).toEqual([5, 5, 4, 3, 2, 1, 1, 1]);
    // the outermost of them at twice the height of the one that stays, about
    expect(sets(0).far / sets(15).far).toBeCloseTo(2, 1);
    expect(sets(14).far).toBeGreaterThan(sets(15).far);
  });
});
