/** Drill mode's own branches in the shared code (the enemies, the word popups, the attack timer, the shot marks). */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { identity } from '@ttotd/formats';
import { restartAttackTimer } from '../src/core/player.ts';
import type { World } from '../src/core/object.ts';
import { newDrillState } from '../src/objects/drill.ts';
import { ShotMarks } from '../src/objects/shot-marks.ts';
import { Zombie } from '../src/objects/t30-zombie.ts';
import { AgileZombie } from '../src/objects/t31-agile.ts';
import { TypingHud } from '../src/objects/typing-hud.ts';
import { WordBox, type WordDeck, type WordOwner } from '../src/index.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR ?? '';
const run = existsSync(`${DIR}/Tod_e.exe`) ? describe : describe.skip;

describe("Drill mode's branches in the shared code", () => {
  it('FUN_0040aa90: a finished word sounds in blocks 9 (by its rank) and 0x11 only', () => {
    const heard = (block: number, frames: number, drill = true) => {
      const out: number[] = [];
      const w = { projScale: 640, frame: 0, hud: { mode: 2, bars: 0 }, players: [{ lives: 1, grace: 0, hits: 0 }], words: { rank: 1 }, block, drill: drill ? newDrillState() : undefined, sound: (id: number) => out.push(id) } as unknown as World;
      new TypingHud().rankWord(w, [0, 0, -30], 2, 14, frames, false);
      return out;
    };
    expect(heard(9, 10)).toEqual([0x3616a9]); // A
    expect(heard(9, 30)).toEqual([0x3616a9]); // B
    expect(heard(9, 40)).toEqual([0x5417a9]); // C
    expect(heard(0x11, 40)).toEqual([0x3616a9]);
    expect(heard(0xb, 10)).toEqual([]);
    expect(heard(9, 10, false)).toEqual([]);
  });
});

run("Drill mode's branches on the user's data", () => {
  it('FUN_004b1410: the attack timer goes by one table whatever the difficulty', () => {
    const { world } = loadScene(DIR, 1, 1, Infinity, true);
    const timer = (difficulty: number, drill: boolean) => {
      const w = { pe: world.pe, words: { effectiveRank: 0 }, settings: { difficulty }, drill: drill ? newDrillState() : undefined } as unknown as World;
      restartAttackTimer(w);
      return w.attackTimer;
    };
    expect([0, 2, 4].map((d) => timer(d, true))).toEqual([390, 390, 390]);
    expect([0, 2, 4].map((d) => timer(d, false))).toEqual([570, 390, 330]);
  });

  it('FUN_004b32f0: an owner shown by word flag 0x8000 gets no other word once its word is typed', () => {
    const { world } = loadScene(DIR, 1, 1, Infinity, true);
    const picks: number[] = [];
    const deck = { release: () => {}, pick: () => (picks.push(1), { entry: { text: 'AB', value: 12, codes: new Uint8Array() }, category: 1 }) } as unknown as WordDeck;
    const owner = { flags: 1, wordFlags: 0x30008801, hp: 5, anchor: [0, 0, -40], wordDone() { owner.flags = 0; owner.hp = -35; } } as unknown as WordOwner;
    const box = new WordBox(owner, 0, world.pe!, deck);
    const w = Object.assign(world, { sceneryWords: 1, inFight: true, hud: undefined, targets: [-1, -1], projScale: 640 });
    const step = (key?: string) => {
      w.frame++;
      w.key = key;
      box.update(w);
    };
    for (let k = 0; k < 4; k++) step();
    expect(box.word).toBe('AB');
    step('A');
    step('B');
    expect(box.finish).toBeGreaterThan(0);
    for (let k = 0; k < 200; k++) step();
    expect([picks.length, box.word, box.shown]).toEqual([1, undefined, false]);
  });

  it('FUN_00483770: no shot marks once a drill is over (flag 0xf2)', () => {
    const { world } = loadScene(DIR, 1, 1, Infinity, true);
    const flags = new Uint8Array(0x400);
    const w = { pe: world.pe, view: identity(), drill: newDrillState(), flags } as unknown as World;
    const m = new ShotMarks();
    m.add(0, 0, 640);
    m.update(w);
    expect(m.draw().length).toBe(2);
    flags[0xf2] = 1;
    m.update(w);
    expect(m.draw()).toEqual([]);
  });

  /** Runs a stage until an enemy of `kind` moves its frames, then makes it a drill with `flags` set: does it still move? */
  const moves = (stage: number, block: number, kind: typeof Zombie | typeof AgileZombie, drillBlock: number, flags: number[]) => {
    const s = loadScene(DIR, stage, block, Infinity, true);
    s.world.stage = stage;
    const find = () => {
      let z: Zombie | AgileZombie | undefined;
      s.world.eachObject?.((o) => {
        if (!z && o instanceof kind && !o.dead && !(o.flags & 0x4004000)) z = o as Zombie | AgileZombie;
      });
      return z;
    };
    for (let f = 0; f < 9000; f++) {
      for (const p of s.world.players ?? []) p.lives = 5;
      if (f % 6 === 0 && !s.stepper.keys.length) {
        const b = s.boxes.boxes.find((q) => q.shown && q.word && !(q.owner instanceof kind));
        if (b) s.type([...b.word!].slice(b.typed).filter((c) => c !== ' ').join(''));
      }
      s.step(false);
      const z = find();
      if (!z) continue;
      const a = z.rig.counter;
      s.step(false);
      if (z.rig.counter !== a + 1) continue;
      s.world.drill = newDrillState();
      Object.defineProperty(s.world, 'block', { get: () => drillBlock, set: () => {} }); // (the stepper sets it each frame)
      for (const n of flags) s.world.flags[n] = 1;
      // (over a few frames: a motion that starts again sets the counter back)
      const seen = new Set([z.rig.counter]);
      for (let k = 0; k < 6; k++) {
        s.step(false);
        seen.add(z.rig.counter);
      }
      return seen.size > 1;
    }
    return undefined;
  };

  it('FUN_004438b0: zombies hold their pose before GO and once the ending script runs (0xf3)', () => {
    expect(moves(1, 1, Zombie, 0x19, [])).toBe(false);
    expect(moves(1, 1, Zombie, 0x19, [0xf1])).toBe(true);
    expect(moves(1, 1, Zombie, 0x19, [0xf1, 0xf2])).toBe(true);
    expect(moves(1, 1, Zombie, 0x19, [0xf1, 0xf2, 0xf3])).toBe(false);
  });

  it('FUN_00438ca0: agile zombies hold it from the end on (0xf2), but not in block 0xd', () => {
    expect(moves(2, 14, AgileZombie, 0xb, [0xf1])).toBe(true);
    expect(moves(2, 14, AgileZombie, 0xb, [0xf1, 0xf2])).toBe(false);
    expect(moves(2, 14, AgileZombie, 0xd, [0xf1, 0xf2])).toBe(true);
  });
});
