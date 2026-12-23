/** Original mode's item slots (FUN_004ae220 / FUN_004ae370), the random items' stage tables, items 13–15. */
import { describe, expect, it } from 'vitest';
import { heroSwap, itemState, newChapters, randomItem, setUpItem, startItemSlots } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

/** Stage 1 block 1 in Original mode, run up to a fight with a word on the screen. */
function fight() {
  const s = loadScene(dir!, 1, 1, Infinity);
  const w = s.world;
  w.gameMode = 1;
  startItemSlots(w, 0);
  const words = () => s.boxes.boxes.filter((b) => b.shown && b.word);
  for (let n = 0; n < 4000 && !(words().length && w.hud?.wordsOn && w.hud.mode === 2); n++) s.step();
  expect(words().length).toBeGreaterThan(0);
  const press = (k: string) => {
    s.stepper.keys.push(k);
    s.step();
  };
  return { s, w, words, press };
}

describe.skipIf(!dir)('items', () => {
  it('random items come from their own stage’s table', () => {
    const s = loadScene(dir!, 4, 0, Infinity), w = s.world, pe = w.pe!;
    const of = (stage: number, a: number) => new Set(Array.from({ length: 300 }, () => randomItem(w, pe, stage, a)));
    expect([...of(3, 1)].sort()).toEqual([14, 15]);
    w.stage = 4;
    expect([...new Set(Array.from({ length: 300 }, () => setUpItem(w, pe, 16, 1)))].sort()).toEqual([14, 15]);
  });

  it('0x12: any key is right for 900 frames; F1 is no typing key', () => {
    const { s, w, words, press } = fight();
    itemState(w).collected = [0x12, 0, 0, 0];
    press('F1');
    expect(itemState(w).collected).toEqual([0, 0, 0, 0]);
    expect(itemState(w).used & 0x400).toBe(0x400);
    const n = [...words()[0]!.word!].length, done = s.world.targets[0];
    expect(done).toBe(-1);
    press('~');
    const t = s.boxes.boxes.find((b) => b.slot === w.targets[0]);
    expect(t?.typedBy[0]).toBe(1);
    expect(t?.missedBy[0]).toBe(false);
    expect(n).toBeGreaterThan(0);
    for (let k = 0; k < 10; k++) s.step();
    expect(w.itemLight?.color).toEqual([1, 1, 0]);
    for (let k = 0; k < 900; k++) s.step();
    expect(itemState(w).used & 0x400).toBe(0);
    s.step();
    expect(w.itemLight).toBeUndefined();
  });

  it('0x14 finishes one word, 0x13 all; an empty slot does nothing', () => {
    const { s, w, press } = fight();
    itemState(w).collected = [0x14, 0, 0, 0];
    const count = () => s.boxes.boxes.filter((b) => b.finish > 0).length;
    expect(count()).toBe(0);
    press('F2');
    expect(itemState(w).collected[0]).toBe(0x14);
    press('F1');
    let most = 0;
    for (let k = 0; k < 40; k++) {
      s.step();
      most = Math.max(most, count());
    }
    expect(most).toBe(1);
    expect(w.typingFlags).toBe(0);
    itemState(w).collected = [0, 0x13, 0, 0];
    for (let k = 0; k < 2000 && !s.boxes.boxes.some((b) => b.shown && b.word); k++) s.step();
    press('F2');
    expect(itemState(w).used & 0x800).toBe(0x800);
    for (let k = 0; k < 3000 && itemState(w).used & 0x800; k++) s.step();
    expect(itemState(w).used & 0x800).toBe(0);
    expect((w.typingFlags ?? 0) & 0x4c).toBe(0);
  });

  it('0x15 keeps the grace up, 0x11 takes 6 off the rank; the coins’ unlocks', () => {
    const { s, w, press } = fight();
    itemState(w).collected = [0x15, 0x11, 0, 0];
    w.words!.rank = 9;
    press('F2');
    expect(w.words!.rank).toBe(3);
    press('F1');
    for (let k = 0; k < 30; k++) s.step();
    expect(w.players![0]!.grace).toBeGreaterThan(0);
    startItemSlots(w, 8);
    expect(itemState(w).collected).toEqual([0x13, 0x13, 0, 0]);
    startItemSlots(w, 0x18);
    expect(itemState(w).collected).toEqual([0, 0x13, 0x13, 0]);
    startItemSlots(w, 0x18, [0, 0, 0x15, 0]);
    s.step();
    expect(itemState(w).collected).toEqual([0x12, 0, 0x15, 0]);
    expect([newChapters(), newChapters(1, 0x20), newChapters(0, 0x20)].map((c) => c[5])).toEqual([2, 0, 2]);
  });

  it('items 14 / 15 change the heroes of the cut scenes', () => {
    const s = loadScene(dir!, 1, 1, Infinity), w = s.world;
    itemState(w).flags = 0x40;
    expect([heroSwap(w, 0x39).skeleton, heroSwap(w, 0x3a).skeleton, heroSwap(w, 0x41).skeleton]).toEqual([7, 8, 0x41]);
    itemState(w).flags = 0x80;
    expect([heroSwap(w, 0x39).skeleton, heroSwap(w, 0x3a).skeleton]).toEqual([0x34, 0x21]);
  });
});
