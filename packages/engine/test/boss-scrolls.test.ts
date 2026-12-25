/** The bosses' introduction scrolls (FUN_00425420's table @004dedf0, FUN_00425370) and the chest that opens. Needs TTOTD_DIR. */
import { describe, expect, it } from 'vitest';
import { BossFile } from '../src/index.ts';
import { Zombie } from '../src/index.ts';
import type { World } from '../src/core/object.ts';
import { Boss3Book } from '../src/objects/t45-boss3.ts';
import { identity } from '@ttotd/formats';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

describe.skipIf(!dir)("the bosses' scrolls", () => {
  const { pe } = loadScene(dir!, 1, 0);
  /** Frames of the card's scroll, and the frames until the book lets the fight begin. */
  const book = (stage: number, gameMode?: number) => {
    const modes: number[] = [];
    const w = { stage, gameMode, flags: { [pe.i16(0x005b8aa8)]: 1 }, view: identity(), setHudMode: (m: number) => modes.push(m), sampleCamera: () => ({ eye: [0, 0, 0], target: [0, 0, 1] }) } as unknown as World;
    const b = new BossFile(pe, 0x005b8aa8);
    let f = 0, scroll = 0, base = 0;
    for (; f < 1000 && !b.dead; f++) {
      b.update(w);
      if (w.bossCard !== undefined && w.bossCard >= 0x1e && w.bossCard <= 0x96) [scroll, base] = [scroll + 1, w.bossCardBase!];
    }
    expect([modes, w.bossCard, w.cameraOverride]).toEqual([[1], undefined, undefined]);
    return { f, scroll, base };
  };
  it('Chapters 2, 4 and 5 show theirs after the book; 1, 6 and Boss mode none', () => {
    const plain = book(1);
    expect(plain.scroll).toBe(0);
    for (const [stage, base] of [[2, 0xbdc], [4, 0xe48], [5, 0xdad]] as const) expect(book(stage)).toEqual({ f: plain.f + 0xb3, scroll: 121, base });
    expect(book(6)).toEqual(plain);
    expect(book(5, 4)).toEqual(plain);
  });
  it("Chapter 3's is held 120 frames longer", () => {
    const w = { stage: 3, view: identity() } as unknown as World, b = new Boss3Book(pe);
    let scroll = 0;
    for (let f = 0; f < 1000 && !b.dead; f++) {
      b.update(w);
      if (w.bossCard !== undefined && w.bossCard >= 0x1e && w.bossCard <= 0x96) scroll++;
    }
    expect(scroll).toBe(121 + 0x78);
  });
});

it.skipIf(!dir)('the zombie with the heart: letters never open its chest, the whole word does', () => {
  const s = loadScene(dir!, 5, 0, Infinity, true), w = s.world;
  w.stage = 5;
  const opened = new Set<Zombie>(), done = new Set<Zombie>();
  for (let f = 0; f < 3500; f++) {
    for (const p of w.players!) p.lives = 5;
    // one letter every 8 frames, so the letters' hits come in long before the end
    const b = f % 8 === 0 && !s.stepper.keys.length && (s.boxes.boxes.find((x) => x.shown && x.word && x.typed) ?? s.boxes.boxes.find((x) => x.shown && x.word));
    if (b) {
      const left = [...b.word!].slice(b.typed).filter((c) => c !== ' ');
      if (left.length === 1 && b.owner instanceof Zombie) done.add(b.owner);
      s.type(left[0]!);
    }
    s.step(false);
    for (const { obj } of s.objects)
      if (obj instanceof Zombie && obj.skeleton === 10 && obj.behaviour === 0x19 && !opened.has(obj)) {
        expect(done.has(obj), `frame ${f}: open before its word was typed`).toBe(true);
        opened.add(obj);
      }
  }
  expect(opened.size).toBeGreaterThan(0);
  expect([...done].filter((z) => z.skeleton === 10 && !opened.has(z))).toEqual([]);
}, 60000);
