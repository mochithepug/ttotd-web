/** Bosses with two players, and what a wrong answer / a wrong key costs: Stage 3's heads (t45-boss3.ts), Stage 5's boss (t32-boss5.ts). */
import { describe, expect, it } from 'vitest';
import { Stage5Boss } from '../src/objects/t32-boss5.ts';
import type { World } from '../src/core/object.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR;
type Player = NonNullable<World['players']>[number];
const player = (state: Player['state']) => ({ lives: 5, grace: 0, hits: 0, state }) as Player;

function scene(stage: number, block: number, players: Player[]) {
  const s = loadScene(DIR!, stage, block, Infinity, true);
  s.world.stage = stage;
  s.world.players = players;
  s.world.targets = [-1, -1];
  const hits: number[] = [];
  const hit = s.world.hitPlayer.bind(s.world);
  s.world.hitPlayer = (p, ...rest) => (hits.push(p), hit(p, ...rest));
  /** Steps until `done`, everybody kept alive; whether it came. */
  const until = (done: () => boolean, max = 6000) => {
    for (let f = 0; f < max; f++) {
      if (done()) return true;
      for (const p of players) if (p.state === 'playing') [p.lives, p.grace] = [5, 0];
      s.step(false);
    }
    return done();
  };
  return { s, hits, until };
}

describe.skipIf(!DIR)('Stage 3 boss: the question', () => {
  /** The word of a head whose answer is wrong. */
  const wrong = (s: ReturnType<typeof scene>['s']) => s.boxes.boxes.find((b) => b.shown && b.word && !(b.owner.wordFlags & 0x1000000));

  it('not answered: the bite reaches both players, or the one playing', () => {
    for (const [ps, want] of [[[player('playing'), player('playing')], [0, 1]], [[player('waiting'), player('playing')], [1]]] as const) {
      const { hits, until } = scene(3, 11, [...ps]);
      expect(until(() => hits.length > 0)).toBe(true);
      expect(hits).toEqual(want);
    }
  }, 60000);

  it('a wrong answer: nobody can type until the bite, which is for who gave it', () => {
    const { s, hits, until } = scene(3, 11, [player('playing'), player('playing')]);
    expect(until(() => !!wrong(s))).toBe(true);
    s.stepper.keys2.push(...[...wrong(s)!.word!].filter((c) => c !== ' ').map((c) => c.toUpperCase()));
    expect(until(() => !!((s.world.typingFlags ?? 0) & 0x20), 400)).toBe(true);
    expect(s.world.typingFlags2! & 0x20).toBe(0x20);
    expect(until(() => hits.length > 0, 400)).toBe(true);
    expect(hits).toEqual([1]);
    expect([s.world.typingFlags! & 0x20, s.world.typingFlags2! & 0x20]).toEqual([0, 0]);
  }, 60000);
});

describe.skipIf(!DIR)('Stage 5 boss: a wrong key (FUN_004b3e50)', () => {
  const start = (key: boolean) => {
    const sc = scene(5, 7, [player('playing'), player('playing')]);
    const { s, hits, until } = sc;
    const box = () => s.boxes.boxes.find((b) => b.owner instanceof Stage5Boss && b.shown && b.word);
    expect(until(() => !!box())).toBe(true);
    if (key) {
      const [first, second] = [...box()!.word!.toUpperCase()].filter((c) => c !== ' ');
      s.stepper.keys2.push(first!, second === 'Q' ? 'X' : 'Q');
    }
    let frames = 0, signs = 0;
    until(() => (frames++, (signs += +!!s.world.mistypeSign), hits.length > 0), 3000);
    return { hits, frames, signs, w: s.world };
  };

  it('it dashes at once, at the one who typed it, with the warning; else at both, later', () => {
    const plain = start(false), missed = start(true);
    expect(plain.hits).toEqual([0, 1]);
    expect(plain.signs).toBe(0);
    expect(missed.hits).toEqual([1]);
    expect(missed.frames).toBeLessThan(plain.frames);
    expect(missed.signs).toBeGreaterThan(10);
    expect(missed.w.mistyped).toBeUndefined();
  }, 60000);
});
