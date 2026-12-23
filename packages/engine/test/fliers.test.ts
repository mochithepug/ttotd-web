/** Stage 2's owls (t43-owl.ts), bats (t51-bat.ts) and hopping blobs (t42-hopper.ts): their flights, victims, the camera. */
import { describe, expect, it } from 'vitest';
import { Owl, createType43 } from '../src/objects/t43-owl.ts';
import type { World } from '../src/core/object.ts';
import type { SpawnRecord } from '@ttotd/formats';
import { loadScene } from './scene.ts';
import { createType42 } from '../src/objects/t42-hopper.ts';

const DIR = process.env.TTOTD_DIR;
type V = [number, number, number];
type Inside = { state: number; pos: V; sunk: boolean; victim: number; sub: number };
const REC: Record<string, { block: number; pos: V; yaw: number; kind: number; hp: number; eye: V }> = {
  'kind 0': { block: 5, pos: [-742, 49, -1109], yaw: 0x4000, kind: 0, hp: 1, eye: [-700, 60, -1100] },
  'kind 1, first': { block: 5, pos: [-627, 135.8, -964.8], yaw: 0xd000, kind: 1, hp: 1, eye: [-725, 60, -890] },
  'kind 1, second': { block: 5, pos: [-627, 135.8, -964.8], yaw: 0xd000, kind: 1, hp: 2, eye: [-725, 60, -890] },
  'kind 2': { block: 14, pos: [-1125, -10, -1150], yaw: 0x8000, kind: 2, hp: 1, eye: [-1095, 15, -1075] },
};

function run(name: string, frames: number, players?: World['players'], killAt?: number) {
  const r = REC[name]!;
  const w = loadScene(DIR!, 2, r.block, Infinity, true).world;
  w.players = players;
  [w.eye, w.inFight, w.camTime] = [r.eye, true, 1000];
  const hits: [number, number][] = [];
  w.hitPlayer = (p, _h, d) => void hits.push([p, d]);
  const [e0, a0] = [w.enemies, w.attackers];
  const owl = createType43({ type: 0x43, param: 0, pos: r.pos, angles: [0, r.yaw, 0], flagsWord: 0, hp: r.hp, kind: r.kind, skeleton: 0, source: 'stage' } as SpawnRecord, w) as Owl;
  expect([w.enemies - e0, w.attackers - a0]).toEqual([1, 1]);
  const f = owl as unknown as Inside;
  const states = [f.state];
  let jump = 0;
  for (let n = 0; n < frames && !owl.dead; n++) {
    const was = [...f.pos];
    if (n === killAt) owl.flags |= 8;
    owl.update(w);
    jump = Math.max(jump, Math.hypot(...f.pos.map((x, c) => x - was[c]!)));
    expect(f.pos.every(Number.isFinite)).toBe(true);
    if (states.at(-1) !== f.state) states.push(f.state);
  }
  return { owl, f, w, states, hits, jump, left: [w.enemies - e0, w.attackers - a0] };
}

const player = (state: string) => ({ lives: 3, grace: 0, hits: 0, state }) as NonNullable<World['players']>[number];

describe.skipIf(!DIR)('the Stage 2 big owls', () => {
  it('go through the exe’s states, hit, back off and come again', () => {
    const want: Record<string, number[]> = { 'kind 0': [4, 5, 4, 5], 'kind 1, first': [0, 3, 4, 5, 4, 5], 'kind 1, second': [0, 2, 1, 3, 4, 5, 4, 5], 'kind 2': [3, 4, 5, 4, 5] };
    for (const name in want) {
      const { states, hits, jump } = run(name, 1500);
      expect(states.slice(0, want[name]!.length), name).toEqual(want[name]);
      expect(hits[0], name).toEqual([0, 9]);
      expect(jump, name).toBeLessThan(6);
    }
  });

  it('typed: counted out at once, falls into the water and is gone after 120 frames', () => {
    for (const name in REC) {
      const { owl, f, left } = run(name, 400, undefined, 60);
      expect([owl.dead, ...left], name).toEqual([true, 0, 0]);
    }
  });

  it('goes for player 2 playing alone', () => {
    expect(run('kind 2', 600, [player('waiting'), player('playing')]).hits[0]).toEqual([1, 9]);
  });
});

describe.skipIf(!DIR)('the Stage 2 bats and hopping blobs', () => {
  it('a bat’s swoop reaches the player: measured from the camera’s eye (FUN_004270d0)', () => {
    const s = loadScene(DIR!, 2, 28, Infinity, true), w = s.world;
    let hits = 0;
    const hit = w.hitPlayer.bind(w);
    w.hitPlayer = (p, h, d) => {
      if (w.updating?.constructor.name === 'FlyingCreature') hits++;
      hit(p, h, d);
    };
    for (let f = 0; f < 4000 && !hits; f++) {
      for (const p of w.players ?? []) [p.lives, p.grace] = [5, 0];
      s.step(false);
      if (f % 60 === 0)
        for (const { obj } of s.objects as { obj: { constructor: { name: string }; anchor?: unknown; wordDone?(w: World, p: number): void } }[])
          if (obj.constructor.name !== 'FlyingCreature' && obj.anchor) obj.wordDone?.(w, 0);
    }
    expect(hits).toBeGreaterThan(0);
  }, 60000);

  it('the blobs leap at the one playing, and the fight camera looks at each of them', () => {
    const w = loadScene(DIR!, 2, 26, Infinity, true).world;
    w.players = [player('waiting'), player('playing')];
    [w.eye, w.inFight] = [[-450, 30, -1310], true];
    const hits: number[] = [], pack: { update(w: World): void; dead?: boolean }[] = [];
    w.hitPlayer = (p) => void hits.push(p);
    w.addObject = (o) => void pack.push(o as (typeof pack)[number]);
    pack.push(createType42({ type: 0x42, param: 0, pos: [-482, 29, -1333], angles: [0, 18730, 0], flagsWord: 0, hp: 1, kind: 2, skeleton: 0, source: 'stage' } as SpawnRecord, w) as (typeof pack)[number]);
    w.aims = [];
    for (const o of [...pack]) o.update(w);
    expect(w.aims).toHaveLength(4);
    for (let f = 0; f < 900; f++) for (const o of [...pack]) if (!o.dead) o.update(w);
    expect(hits).toEqual([1, 1, 1, 1]);
  });
});
