/** Zombie behaviour 24 (FUN_00446e80): Stage 3's two that come out of the water and attack from where they stand. */
import { describe, expect, it } from 'vitest';
import { Zombie } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

describe.skipIf(!dir)('zombie behaviour 24', () => {
  for (const block of [0, 7])
    it(`Stage 3 block ${block}: rises, attacks on its clock, can be typed`, () => {
      const s = loadScene(dir!, 3, block, Infinity);
      s.world.screen = 6;
      const find = () =>
        s.objects.map((o) => o.obj).find((o) => o instanceof Zombie && (o as unknown as { tail?: Uint8Array }).tail?.[2] === 24) as
          | { behaviour: number; state: number; place: { pos: number[] } }
          | undefined;
      const hits: number[] = [], old = s.world.hitPlayer;
      let n = 0, low = Infinity, died = false, seen = false;
      s.world.hitPlayer = (p, kind, damage) => {
        if (find()?.behaviour === 24 && damage === 7) hits.push(n);
        for (const q of s.world.players ?? []) q.lives = 5; // it has to live through the wait
        return old.call(s.world, p, kind, damage);
      };
      for (; n < 20000 && !s.player.done; n++) {
        const z = find();
        if (z) {
          seen = true;
          if (z.behaviour === 24) low = Math.min(low, z.place.pos[1]!);
          else died = true;
        }
        if (n % 40 === 0 && !(z && hits.length < 2)) {
          const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && x.word);
          if (b?.word) s.type(b.word);
        }
        s.step();
      }
      expect(seen).toBe(true);
      expect(low).toBeLessThan(-8);
      expect(hits.length).toBeGreaterThanOrEqual(2);
      expect(hits[1]! - hits[0]!).toBe(274); // the motion, then 2 · 105 frames
      expect(died).toBe(true);
      expect(s.player.done).toBe(true);
    });
});
