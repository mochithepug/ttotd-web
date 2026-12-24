/** What the play-through bot (tools/play-bot.ts) found, on the user's data. */
import { describe, expect, it } from 'vitest';
import type { SpawnRecord } from '@ttotd/formats';
import { createObject } from '../src/registry.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;
type Any = any;

/** Plays a block typing what `want` lets through (a `first` before others); returns the block that follows and the words each owner showed (on through block `through`). */
function play(stage: number, block: number, want: (o: Any) => boolean, max: number, first?: string, through?: number) {
  const s = loadScene(dir!, stage, block, Infinity, true), p = s.player as Any, words = new Map<object, Set<string>>(), end = through ?? block;
  if (block) p.hudMode = 2;
  for (let f = 0; f < max && (s.player.block === block || s.player.block === end); f++) {
    for (const q of (s.world as Any).players) q.lives = 5;
    const boxes = s.boxes.boxes as Any[], open = boxes.filter((b) => b.shown && b.word && !b.finish && want(b.owner));
    if (f % 5 === 0 && !s.stepper.keys.length && open.length) {
      const b = open.find((x) => (s.world as Any).targets[0] === x.slot) ?? open.find((x) => x.owner.constructor.name === first) ?? open[0];
      const c = [...b.word].slice(b.typedBy[0]).find((x: string) => x !== ' ');
      if (c) s.stepper.keys.push(c.toUpperCase());
    }
    s.step(false);
    for (const b of s.boxes.boxes as Any[]) if (b.shown && b.word && !b.finish) words.set(b.owner, (words.get(b.owner) ?? new Set()).add(b.word));
  }
  return { next: s.player.block, words, world: s.world };
}
const named = (m: Map<object, Set<string>>, n: string) => [...m].filter(([o]) => o.constructor.name === n).map(([, c]) => c.size);

describe.skipIf(!dir)('Stage 2, as the bot plays it', () => {
  it('the rider typed: the road by block 1, one saved of one (FUN_00440aa0)', () => {
    const r = play(2, 0, () => true, 3000);
    expect(r.next).toBe(1);
    expect([r.world.civiliansSaved, r.world.civiliansSeen, r.world.rescues]).toEqual([1, 1, 1]);
  });
  it('the rider missed: block 11, none saved of one', () => {
    const r = play(2, 0, () => false, 3000);
    expect(r.next).toBe(11);
    expect([r.world.civiliansSaved ?? 0, r.world.civiliansSeen]).toEqual([0, 1]);
  });
  it('the lever takes one word, and typing it changes the road (block 23)', () => {
    const r = play(2, 22, () => true, 8000, 'WordProp', 23);
    expect(r.next).toBe(26);
    expect(named(r.words, 'WordProp')).toEqual([1]);
    expect(play(2, 23, (o) => o.constructor.name !== 'WordProp', 4000).next).toBe(24);
  });
  it("block 8's animal never appears (FUN_0041e6c0, mode 2)", () => {
    const w = loadScene(dir!, 2, 8).world;
    const rec = (mode: number) => ({ type: 0x53, param: 0, pos: [0, 0, 0], angles: [0, 0, 0], hp: 1, kind: 0, skeleton: 0, source: 'stage', tail: new Uint8Array([0, 0, mode, 0]) }) as unknown as SpawnRecord;
    expect(createObject(rec(2), w)).toBeUndefined();
    expect(createObject(rec(0), w)).toBeDefined();
  });
});
