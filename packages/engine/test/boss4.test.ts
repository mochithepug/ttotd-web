/** The Stage 4 boss (t19-boss4.ts) with two players, and with nobody playing for a while. */
import { describe, expect, it } from 'vitest';
import { Stage4Boss } from '../src/objects/t19-boss4.ts';
import type { World } from '../src/core/object.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR;
type Player = NonNullable<World['players']>[number];
const player = (state: Player['state'], lives = 3) => ({ lives, grace: 0, hits: 0, state }) as Player;

/** The fight (Boss mode's block for it) up to its first swipe, or `max` frames; the lives stay up. */
function fight(players: Player[], max = 3000) {
  const s = loadScene(DIR!, 4, 27, Infinity, true);
  s.world.players = players;
  const hits: number[] = [];
  const hit = s.world.hitPlayer.bind(s.world);
  s.world.hitPlayer = (p, ...rest) => (hits.push(p), hit(p, ...rest));
  let boss: Stage4Boss | undefined;
  for (let f = 0; f < max && !hits.length; f++) {
    for (const p of players) if (p.state === 'playing') [p.lives, p.grace] = [3, 0];
    s.step(false);
    boss = s.objects.map((o) => o.obj).find((o): o is Stage4Boss => o instanceof Stage4Boss) ?? boss;
  }
  return { s, boss: boss!, hits };
}

describe.skipIf(!DIR)('Stage 4 boss', () => {
  it('swipes at the one playing: player 1, or player 2 alone (FUN_0040a270)', () => {
    expect(fight([player('playing')]).hits).toEqual([0]);
    expect(fight([player('waiting', 0), player('playing')]).hits).toEqual([1]);
  }, 60000);

  it('knocked away while nobody plays it waits (state 0xd), and goes on once someone does (FUN_0048f790)', () => {
    const ps = [player('playing')];
    const { s, boss } = fight(ps);
    const b = boss as unknown as { state: number; sub: number };
    ps[0]!.state = 'continue';
    ps[0]!.lives = 0;
    [b.state, b.sub] = [0x15, 0];
    for (let f = 0; f < 200; f++) {
      ps[0]!.countdown = 0x100;
      s.step(false);
    }
    expect(b.state).toBe(0xd);
    ps[0]!.state = 'playing';
    ps[0]!.lives = 3;
    s.step(false);
    s.step(false);
    expect([4, 7]).toContain(b.state);
  }, 60000);
});
