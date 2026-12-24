/** Stage 3's opening: the zombie on the other boat jumps over to the player's (behaviour 0x30). Needs TTOTD_DIR. */
import { expect, it } from 'vitest';
import { Zombie } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

it.skipIf(!dir)('the jumper off the other boat comes down on the player\'s boat, in view, and stays there', () => {
  const s = loadScene(dir!, 3, 0, Infinity, true);
  s.world.players = [{ lives: 9, grace: 0, hits: 0, startLives: 9, state: 'playing' }] as unknown as typeof s.world.players;
  let jumper: Zombie | undefined, since = 0;
  for (let f = 0; f < 5000 && since < 60; f++) {
    for (const p of s.world.players!) p.lives = 9;
    // type the first box that is up, civilians' aside (after 200 frames), a letter every 5 frames
    const box = s.boxes.boxes.find((b) => b.shown && b.word && !b.finish && !/Civil/.test(b.owner.constructor.name));
    if (box && !jumper && f % 5 === 0 && !s.stepper.keys.length) {
      const c = [...box.word!].slice(box.typedBy[0]).find((x) => x !== ' ');
      if (c) s.stepper.keys.push(c.toUpperCase());
    }
    s.step(false);
    jumper ??= s.objects.map((o) => o.obj).find((o): o is Zombie => o instanceof Zombie && o.behaviour === 0x30);
    if (jumper && jumper.behaviour !== 0x30) since++;
  }
  expect(jumper).toBeDefined();
  expect(since).toBe(60);
  const [x, y, z] = jumper!.place.pos, e = s.world.eye;
  expect(Math.hypot(x - -1068.2, z - -2845.4)).toBeLessThan(6); // its target (the event data), just ahead of the eye
  expect(y).toBeGreaterThan(e[1] - 12); // on the deck, not in the water
}, 60000);
