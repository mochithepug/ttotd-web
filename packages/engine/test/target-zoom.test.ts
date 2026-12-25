import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PeImage } from '@ttotd/formats';
import type { WordDeck } from '../src/core/words.ts';
import { WordBox, type WordOwner } from '../src/objects/wordbox.ts';

const dir = process.env.TTOTD_DIR;
describe('the brackets of a box just targeted (FUN_0040a760)', () => {
  it.skipIf(!dir)('close in over 15 frames: five sets and the standing one, then fewer and smaller, then the one that stays', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const box = new WordBox({ flags: 1, wordFlags: 4, hp: 1 } as WordOwner, 0, pe, {} as WordDeck);
    Object.assign(box, { word: 'zoom', width: 6, pos: [0, 0, -30], shown: true, targeted: true, projScale: 554 });
    const sets = (zoom: number) => {
      box.zoom = zoom;
      const cones = box.draw((m) => m).filter((i) => i.model === 0x1ccb);
      return { n: cones.length / 4, far: Math.max(...cones.map((c) => c.world[13]!)) };
    };
    expect([0, 1, 3, 6, 9, 12, 14, 15, 16].map((z) => sets(z).n)).toEqual([6, 5, 4, 3, 2, 1, 1, 0, 1]);
    // the outermost of them at twice the height of the one that stays, about
    expect(sets(0).far / sets(16).far).toBeCloseTo(2, 1);
    // a long phrase: sideways they lie far apart, a fifth of the box's width and more (a capture of the original: at
    // 850, 760, 675, 520, 360, 205 of 1950)
    Object.assign(box, { width: 15, zoom: 0, pos: [5.33, 0, -30], projScale: 576 });
    const left = [...new Set(box.draw((m) => m).filter((i) => i.model === 0x1ccb).map((c) => c.world[12]!))].map((x) => (x * 10 * 576) / 30 + 320);
    const seen = left.sort((a, b) => b - a).filter((x) => x < 300).map((x) => Math.round((x * 1940) / 640 + 10));
    expect(seen).toHaveLength(6);
    [850, 760, 675, 520, 360, 205].forEach((x, i) => expect(Math.abs(seen[i]! - x)).toBeLessThan(40));
    Object.assign(box, { width: 6, pos: [0, 0, -30], projScale: 554 });
    expect(sets(14).far).toBeGreaterThan(sets(16).far);
  });
});
