/** What the drill and Boss-mode bot (tools/mode-bot.ts) found, on the user's data. */
import { describe, expect, it } from 'vitest';
import { newDrillState } from '../src/objects/drill.ts';
import { drillFiles, loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;
type Any = any;

/** One frame, a key every `every` frames for the word begun, else the first that can be typed (no citizens). */
function typeOn(s: Any, f: number, every: number) {
  if (f % every || s.stepper.keys.length) return;
  const open = s.boxes.boxes.filter((b: Any) => b.shown && b.word && !b.finish && !(b.owner.wordFlags & 0x10000) && !/Civil/.test(b.owner.constructor.name));
  const b = open.find((x: Any) => s.world.targets[0] === x.slot) ?? open[0];
  const c = b && [...b.word].slice(b.typedBy[0]).find((x: string) => x !== ' ');
  if (c) s.stepper.keys.push(c.toUpperCase());
}

describe.skipIf(!dir)('Drill and Boss mode, as the bot plays them', () => {
  it("the Stage 4 boss's chain: the four lines of a file, in the file's order (FUN_0048c1a0)", () => {
    const s = loadScene(dir!, 4, 27, Infinity, true, undefined, true) as Any, w = s.world, done: string[] = [];
    w.gameMode = s.player.opts.gameMode = 4;
    w.bossMode = { levels: Array(12).fill(0), boss: 5, level: 0, chain: false, clockOn: false, time: 0, times: () => [], saveTimes() {}, save() {} };
    let file: string[] = [];
    for (let f = 0; f < 2000 && done.length < 4; f++) {
      typeOn(s, f, 4);
      const before = new Set(s.boxes.boxes.filter((b: Any) => b.finish));
      s.step(false);
      for (const b of s.boxes.boxes as Any[]) if (b.finish && !before.has(b)) {
        if (!done.length) file = [0, 1, 2, 3].map((i) => w.words.fileEntry(i).text);
        done.push(b.word);
      }
    }
    expect(done.length).toBe(4);
    expect(done.every((t, i) => t === file[i])).toBe(true);
  });

  it('item 6: a bonus list word after word, then the usual lists again (FUN_004b1510, FUN_004b1f80)', () => {
    for (const stage of [1, 5]) {
      const deck = (loadScene(dir!, stage, 0) as Any).world.words, items = { flags: 4 | 2 };
      deck.items = () => items;
      deck.setup(0, 100);
      const list: Any[] = [];
      for (let i = 0; deck.fileEntry(i); i++) list.push(deck.fileEntry(i));
      const picked = list.map((_, i) => {
        if (i === 3) deck.setup(0, 100); // passed over while the list lasts
        return deck.pick(0, 0, 100).entry;
      });
      expect(list.length).toBeGreaterThan(3);
      expect(picked.every((e, i) => e === list[i])).toBe(true);
      deck.pick(0, 0, 100);
      expect(items.flags).toBe(2); // used up; the big heads stay
      deck.setup(0, 100);
      expect(deck.fileEntry(0) === list[0]).toBe(false);
      // the lists of stages 4–6 are in a table of their own (@0058edf0)
      const pe = deck.pe, [t, n] = stage < 4 ? [0x0058ed50, 0x0058eec4] : [0x0058edf0, 0x0058eec8];
      const levels = Array.from({ length: pe.i32(n) }, (_, k) => pe.i32(t + k * 4));
      for (let k = 0; k < 20; k++) {
        deck.setup(7, -2);
        expect(levels).toContain(deck.level);
      }
    }
  });

  it('Special Key 2 (block 7): single keys, then two letters, single keys again and three letters (op 0x61: groups 9, 4, 10)', () => {
    const s = loadScene(dir!, 8, 7, Infinity, true, drillFiles(7), true) as Any, w = s.world, lengths: number[] = [];
    w.drill = newDrillState();
    for (let f = 0; f < 9000 && !w.flags[0xf2]; f++) {
      typeOn(s, f, 4);
      const before = new Set(s.boxes.boxes.filter((b: Any) => b.finish));
      s.step(f === 60);
      for (const b of s.boxes.boxes as Any[]) if (b.finish && !before.has(b) && lengths.at(-1) !== b.word.length) lengths.push(b.word.length);
    }
    expect(lengths.slice(0, 4)).toEqual([1, 2, 1, 3]);
  });

  it('Reflex 2: a round waits 4 to 5 seconds at first, not the 10 of its script (FUN_004ab500)', () => {
    const s = loadScene(dir!, 8, 0x11, Infinity, true, drillFiles(0x11), true) as Any, w = s.world;
    w.drill = newDrillState();
    let longest = 0, waited = 0;
    for (let f = 0; f < 2400; f++) {
      typeOn(s, f, 5);
      s.step(f === 60);
      const left = s.player.waitLeft();
      waited = w.drill.playing && left !== undefined ? waited + 1 : 0;
      longest = Math.max(longest, waited);
    }
    expect(w.drillFail ?? 0).toBe(0);
    expect(w.drillKills).toBeGreaterThan(3);
    expect(longest).toBeGreaterThan(200);
    expect(longest).toBeLessThan(310);
  });
});
