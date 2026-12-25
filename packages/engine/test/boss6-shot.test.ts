import { describe, expect, it } from 'vitest';
import { transformPoint } from '@ttotd/formats';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR;

/** Phase two: the Emperor steps out of the fight and sends a monster; the camera has only the monster to look at. */
describe.skipIf(!DIR)('Stage 6 boss: the monster he sends', () => {
  for (const kind of [0, 1, 2, 3])
    it(`kind ${kind}: the camera looks at it and his balls make it`, () => {
      const s = loadScene(DIR!, 6, 12, Infinity, false, undefined, true), w = s.world;
      w.stage = 6;
      const me = { lives: 5, grace: 0, hits: 0, state: 'playing' };
      w.players = [me] as never;
      const find = (n: string) => s.objects.find((o) => o.obj?.constructor?.name === n)?.obj as any;
      let forced = false, seen = 0, behind = 0, off = 0, gathered = Infinity;
      for (let f = 0; f < 9000; f++) {
        me.lives = 5;
        s.step(false);
        const b = find('Stage6Boss'), m = find('Boss6Shot');
        if (!b) continue;
        if (!forced && b.state === 3 && b.sub === 0) {
          forced = true;
          b.state = 4;
          b.pattern = kind;
        }
        // the balls in place, at the joints of the monster to come
        if (m && b.parts.every((p: any) => p.state === 6 && (p.sub === 2 || p.sub === 3)))
          gathered = Math.min(gathered, Math.max(...b.parts.map((p: any, i: number) => Math.hypot(...[0, 1, 2].map((k) => p.at[k] - m.rig.joints[(kind === 2 ? [26, 25, 24, 23, 22, 21, 20, 19] : [1, 2, 4, 5, 7, 9, 11, 14])[i]!].matrix[12 + k])))));
        if (m && m.sub >= 1 && m.sub <= 3) {
          seen++;
          const j = m.rig.joints[1].matrix, v = transformPoint(w.view, [j[12], j[13], j[14]]);
          if (v[2]! > 0) behind++;
          else if (Math.abs(v[0]! / v[2]!) > 0.7) off++; // out at a side (it may leap over the top)
        } else if (seen) break;
      }
      expect(seen).toBeGreaterThan(30);
      expect(behind).toBe(0);
      expect(off).toBe(0);
      expect(gathered).toBeLessThan(3);
    }, 60000);
});
