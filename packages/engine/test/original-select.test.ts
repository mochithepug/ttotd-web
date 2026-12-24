/** Original mode's chapter select (FUN_00494430 / FUN_00494890 / FUN_004a0a20): no mode prompt, the pieces with Up + Enter. */
import { describe, expect, it } from 'vitest';
import { ChapterSelect } from '../src/index.ts';

const ids = (s: ChapterSelect) => s.sprites().map((o) => o.id);

describe("Original mode's select", () => {
  it('goes straight to the ring; Arcade asks Training or Story first', () => {
    const original = new ChapterSelect([0, 0, 0, 0, 0, 2], true), arcade = new ChapterSelect([0, 0, 0, 0, 0, 2]);
    original.step({}, () => {});
    arcade.step({}, () => {});
    expect(ids(original)).toContain(0xe42);
    expect(ids(original)).toContain(0xe1e);
    expect(ids(original)).not.toContain(0xdbd);
    expect(ids(arcade)).toContain(0xdbd);
  });

  it('Up held and Enter asks for the pieces, not for the chapter; the timer starts again after', () => {
    const s = new ChapterSelect([0, 0, 0, 0, 0, 2], true), sounds: number[] = [];
    const step = (i: Parameters<ChapterSelect['step']>[0]) => s.step(i, (id) => sounds.push(id));
    for (let n = 0; n < 80; n++) step({});
    step({ up: true });
    expect(ids(s)).toContain(0xe1f);
    step({ up: true, enter: true });
    expect(s.showPieces).toBe(true);
    expect(sounds.at(-1)).toBe(0x3016a9);
    expect(ids(s)).toEqual([]);
    s.piecesClosed();
    let r;
    for (let n = 0; n < 0x2d0 - 1; n++) r ??= step({});
    expect(r).toBeUndefined(); // the whole time again
    for (let n = 0; n < 10; n++) r ??= step({});
    expect(r).toEqual({ kind: 'story', stage: 0 });
  });

  it('Esc goes back one level: ring → prompt → menu in Arcade, ring → menu in Original', () => {
    const quiet = () => {};
    const arcade = new ChapterSelect([0, 0, 0, 0, 0, 2]);
    for (let n = 0; n < 80; n++) arcade.step({}, quiet);
    arcade.step({ enter: true }, quiet);
    expect(ids(arcade)).toContain(0xe42);
    expect(arcade.step({ esc: true }, quiet)).toBeUndefined();
    arcade.step({}, quiet);
    expect(ids(arcade)).toContain(0xdbd);
    expect(arcade.step({ esc: true }, quiet)).toEqual({ kind: 'menu' });
    const original = new ChapterSelect([0, 0, 0, 0, 0, 2], true);
    original.step({}, quiet);
    expect(original.step({ esc: true }, quiet)).toEqual({ kind: 'menu' });
  });

  it('between chapters: time to choose, and Esc does not leave the run', () => {
    const s = new ChapterSelect([1, 0, 0, 0, 0, 2], true);
    for (let n = 0; n < 40; n++) expect(s.step({ esc: true }, () => {})).toBeUndefined();
    expect(ids(s)).toContain(0xe42);
  });

  it('Enter counts from a quarter of a second in, on the prompt and on the ring of both modes', () => {
    const quiet = () => {};
    // frames until an Enter pressed on every one is taken
    const wait = (s: ChapterSelect, taken: () => boolean) => {
      for (let n = 1; n < 200; n++) {
        s.step({ enter: true }, quiet);
        if (taken()) return n;
      }
      return -1;
    };
    const arcade = new ChapterSelect([0, 0, 0, 0, 0, 2]);
    expect(wait(arcade, () => ids(arcade).includes(0xe42))).toBe(15);
    for (const original of [false, true]) {
      const s = new ChapterSelect([1, 0, 0, 0, 0, 2], original); // (after a clear: the ring at once, 15 frames of fade)
      let chosen = false;
      for (let n = 1; n <= 29; n++) s.step({ enter: true }, quiet);
      s.step({}, quiet);
      s.step({}, quiet);
      expect(ids(s)).toContain(0xb9a); // not chosen yet
      s.step({ enter: true }, quiet);
      for (let n = 0; n < 5 && !chosen; n++) chosen = s.step({}, quiet)?.kind === 'story';
      expect(chosen).toBe(true);
    }
  });
});
