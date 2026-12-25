/** Stage 5's Hierophant breaks out through the bridge: its own bridge pieces, on its own flag. Needs TTOTD_DIR. */
import { readPropTypes } from '@ttotd/formats';
import { expect, it } from 'vitest';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

it.skipIf(!dir)('the bridge is whole until the boss comes, breaks, and leaves the hole', () => {
  const s = loadScene(dir!, 5, 2, Infinity, true), w = s.world;
  w.stage = 5;
  const models = new Set<number>();
  const walk = (n: { model: number; children: readonly unknown[] }) => {
    models.add(n.model);
    (n.children as (typeof n)[]).forEach(walk);
  };
  readPropTypes(w.pe!)[0x19]!.roots.forEach(walk);
  models.delete(0);
  const pieces = () => s.objects.flatMap(({ obj }) => (obj.constructor.name === 'Scenery' ? (obj.draw(w) ?? []) : [])).filter((d) => models.has(d.model)).length;
  let whole = 0, broke = -1, gone = -1;
  for (let f = 0; f < 4000 && gone < 0; f++) {
    for (const p of w.players!) p.lives = 5;
    if (f % 30 === 0 && !s.stepper.keys.length) {
      const b = s.boxes.boxes.find((x) => x.shown && x.word && x.typed === 0);
      if (b) s.type([...b.word!].filter((c) => c !== ' ').join(''));
    }
    s.step(false);
    const n = pieces();
    if (broke < 0 && n) whole++;
    if (broke < 0 && w.flags[0xb]) broke = f;
    if (broke >= 0 && !n) gone = f;
  }
  expect(whole).toBeGreaterThan(100);
  expect(broke).toBeGreaterThan(0);
  expect(gone - broke).toBeGreaterThan(0x60);
  expect(gone - broke).toBeLessThan(0x70);
}, 60000);
