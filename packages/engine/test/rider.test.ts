import { describe, expect, it } from 'vitest';
import { identity, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { World } from '../src/core/object.ts';
import type { WordDeck } from '../src/core/words.ts';
import { newDrillState } from '../src/objects/drill.ts';
import { BloodPool } from '../src/objects/blood-pool.ts';
import { Rider } from '../src/objects/t21-rider.ts';
import { WordBox, type WordOwner } from '../src/objects/wordbox.ts';
import { loadScene } from './scene.ts';

describe('a word box whose owner goes', () => {
  it('FUN_004b3cb0: gives the player typing it their target back, not the other one', () => {
    const freed: number[] = [];
    const owner = { flags: 1, wordFlags: 0x200, hp: 1, dead: true } as unknown as WordOwner;
    const box = new WordBox(owner, 4, undefined as unknown as PeImage, { release: (n: number) => freed.push(n) } as unknown as WordDeck);
    box.word = 'word';
    const w = { targets: [4, 2] } as unknown as World;
    box.update(w);
    expect(w.targets).toEqual([-1, 2]);
    expect(box.dead).toBe(true);
    expect(freed).toEqual([4]);
  });
});

const dir = process.env.TTOTD_DIR;
describe('the riders of Drill mode (Accuracy 2)', () => {
  it.skipIf(!dir)('a dead one takes no new word while it falls and sinks', () => {
    const w = loadScene(dir!, 2).world;
    w.drill = newDrillState();
    const r = new Rider({ type: 0x21, param: 0, pos: [0, 0, 0], angles: [0, 0, 0], hp: 3, kind: 0, skeleton: 0, source: 'stage', tail: new Uint8Array(24) } as SpawnRecord, w);
    w.camTime = 0;
    for (let i = 0; i < 40 && !(r.wordFlags & 0x200); i++) {
      r.update(w);
      w.camTime++;
    }
    expect(r.wordFlags & 0x600).toBe(0x200); // riding: its box always shown
    r.wordDone(w, 0);
    r.update(w);
    expect(r.hp).toBe(0);
    expect(w.drillKills).toBe(1);
    expect(r.wordFlags & 0x600).toBe(0x400); // not any more
  });
  it.skipIf(!dir)('the pool is under the body where it stops, not where it was hit (FUN_00412a70 at +0x100)', () => {
    const w = loadScene(dir!, 2).world, pools: BloodPool[] = [];
    w.drill = newDrillState();
    w.view = identity();
    w.addObject = (o) => void (o instanceof BloodPool && pools.push(o));
    const r = new Rider({ type: 0x21, param: 0, pos: [0, 0, 0], angles: [0, 0, 0], hp: 3, kind: 0, skeleton: 0, source: 'stage', tail: new Uint8Array(24) } as SpawnRecord, w);
    // straight on at 3 a frame, before the camera
    w.path = (_id: number, t: number) => ({ pos: [0, 0, -2000 + 3 * t], angles: [0, 0, 0] });
    w.camTime = 0;
    for (let i = 0; i < 40 && !(r.wordFlags & 0x200); i++, w.camTime++) r.update(w);
    for (let i = 0; i < 5; i++) r.update(w);
    const hitAt = r.place.pos[2]!;
    r.wordDone(w, 0);
    for (let i = 0; i < 600 && !pools.length; i++) r.update(w);
    const j = r.rig.joints[1]!.matrix, at = (pools[0] as unknown as { pos: number[] }).pos;
    expect([at[0], at[2]]).toEqual([j[12], j[14]]);
    expect(r.place.pos[2]! - hitAt).toBeGreaterThan(30); // it went on
    expect(at[2]! - hitAt).toBeGreaterThan(30); // and the pool with it
  });
});
