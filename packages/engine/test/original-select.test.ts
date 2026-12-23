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
});
