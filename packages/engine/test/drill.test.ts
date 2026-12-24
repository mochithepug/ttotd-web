import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PeImage } from '@ttotd/formats';
import { DrillTask, drillBlock, drillOpen, newDrillState, rankByShots } from '../src/objects/drill.ts';
import { WordDeck } from '../src/core/words.ts';
import { CrtRand } from '../src/core/rand.ts';
import { addKeyTime, newStats, worstKeys } from '../src/core/stats.ts';
import { drawBook } from '../src/objects/book.ts';
import { LayoutPainter } from '../src/objects/layout-painter.ts';
import type { World } from '../src/core/object.ts';

describe('Drill mode (objects/drill.ts)', () => {
  it('FUN_004a67d0: every third drill and the exit are open; the next opens once the one before is above 1', () => {
    const st = newDrillState();
    const open = () => Array.from({ length: 14 }, (_, i) => i).filter((i) => drillOpen(st, i));
    expect(open()).toEqual([0, 3, 6, 9, 13]);
    st.grades[0] = 2;
    st.grades[1] = 1;
    expect(open()).toEqual([0, 1, 3, 6, 9, 13]);
    st.grades[1] = 4;
    expect(open()).toEqual([0, 1, 2, 3, 6, 9, 13]);
    // drill 12 needs 2, 5, 8 and 11 above 1
    for (const k of [2, 5, 8]) st.grades[k] = 2;
    expect(drillOpen(st, 12)).toBe(false);
    st.grades[11] = 2;
    expect(drillOpen(st, 12)).toBe(true);
    // the port's own: all of them
    const all = { ...newDrillState(), allOpen: true };
    expect(Array.from({ length: 14 }, (_, i) => drillOpen(all, i))).toEqual(Array(14).fill(true));
  });

  it('FUN_004a7090 case 1: the rank by the hits landed', () => {
    expect([0, 0x10, 0x11, 0x40, 0x41, 0xa0, 0xa1, 0xac, 0xc4, 0xc5, 0xd0, 0xd1].map(rankByShots)).toEqual([0, 0, 2, 4, 4, 10, 11, 11, 13, 14, 14, 15]);
  });

  const dir = process.env.TTOTD_DIR;
  it.skipIf(!dir)('@0058e018: the drills by place are blocks 25 9 21 11 15 13 5 17 19 1 7 23 3 27', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    expect(Array.from({ length: 14 }, (_, i) => drillBlock(pe, i))).toEqual([25, 9, 21, 11, 15, 13, 5, 17, 19, 1, 7, 23, 3, 27]);
    // drill 9's grade thresholds (@0058e0b4 + 9 · 40): A 128, B 64, C 32, D 17
    expect([0, 1, 2, 3].map((k) => pe.i32(0x0058e0b4 + 9 * 40 + k * 4))).toEqual([128, 64, 32, 17]);
    // drill 0 (Typing Speed 1, block 25)'s are seconds, at most: A 60, B 90, C 130, D 200
    expect([0, 1, 2, 3].map((k) => pe.i32(0x0058e0b4 + k * 4))).toEqual([60, 90, 130, 200]);
  });

  it.skipIf(!dir)('FUN_004b1f80 in the axe drills: one-key words are letters or the special keys 1–9 0 ( ) * : $ ? ! % #', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const deck = new WordDeck(pe, () => undefined, new CrtRand(1));
    const seen = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const p = deck.pick(0, 0x38000a12, 1, i, true);
      seen.add(p!.entry.text);
      deck.release(0);
    }
    const special = [...seen].filter((c) => !/^[A-Z]$/.test(c)).sort().join('');
    expect(special).toBe([...'!#$%()*0123456789:?'].sort().join(''));
  });

  it('FUN_00402220 / FUN_00402260: frames waited plus 20 a miss per key; the five largest, equal ones by key code', () => {
    const st = newStats();
    for (const [k, n] of [['B', 30], ['A', 30], [' ', 99], ['c', 5], ['D', 1], ['E', 2], ['F', 40]] as const) addKeyTime(st, k, n);
    expect(worstKeys(st)).toEqual([{ key: 'F', count: 40 }, { key: 'A', count: 30 }, { key: 'B', count: 30 }, { key: 'C', count: 5 }, { key: 'E', count: 2 }]);
  });

  it.skipIf(!dir)('FUN_004a6830: an arrow held down goes on by itself from its 60th frame, until it is let go', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const st = newDrillState();
    const heldKeys = { left: false, right: true };
    let moves = 0;
    const w = { pe, frame: 0, drill: st, heldKeys, skeletons: [], motions: undefined, skins: [], flags: [], enemies: 0, stats: [newStats()], rand: () => 0, sound: (id: number) => (moves += +(id === 0xa9)) } as unknown as World;
    const d = new DrillTask({ hp: 0 } as never, w, st);
    const run = (n: number) => {
      moves = 0;
      for (let i = 0; i < n; i++) (w.frame++, (w.sprites2d = []), d.update(w));
      return moves;
    };
    expect(run(59)).toBe(0);
    expect(run(60)).toBeGreaterThan(4);
    heldKeys.right = false;
    run(1);
    expect(run(60)).toBe(0);
  });

  it.skipIf(!dir)('FUN_00498610: the drill book at rest on page 1 — both pages at 0x8000, the contents shown', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const w = { pe } as unknown as World;
    const a = drawBook(w, pe, 0x005e9e40, 1, 4);
    expect(a).toBe(1);
    expect(w.viewItems!.light).toBe(1);
    // covers open (0x2a5 left at −0x8000, 0x2a6 right at 0x8000), page 0x156e (x > 0) turned left, 0x1571 (x < 0) right
    expect(w.viewItems!.items.map((d) => d.model)).toEqual([0x2a5, 0x2a6, 0x156e, 0x1571]);
    const m = w.viewItems!.items[3]!.world;
    expect([Math.round(m[0]!), Math.round(m[14]!)]).toEqual([-1, -17]);
    expect(w.sprites2d?.[0]).toMatchObject({ id: 0xac3, x: 106, y: 34, alpha: 1 });
  });

  it.skipIf(!dir)('FUN_00495f00 / FUN_004a3320: a time as minutes, seconds and hundredths in a layout', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const w = {} as World, L = new LayoutPainter(pe);
    // 1 min 5.5 s = 3930 in 1/60 s on the first page's layout (element 6 on: m m _ s s _ c c)
    L.setNumber(0x005dda90, 6, 2, false, 0x005db200, Math.trunc(3930 / 3600));
    L.setNumber(0x005dda90, 9, 2, true, 0x005db200, Math.trunc((3930 % 3600) / 60));
    L.setNumber(0x005dda90, 12, 2, true, 0x005db200, Math.trunc(((3930 % 60) * 100) / 60));
    L.drawRange(w, 0xe29, 0x005dda90, 6, 8, 1);
    expect(w.sprites2d!.length).toBe(7); // the minutes' leading zero hidden
  });
});
