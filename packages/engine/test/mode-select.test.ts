import { describe, expect, it } from 'vitest';
import { ModeSelect, MODE_MODEL } from '../src/objects/mode-select.ts';

describe('the mode select (objects/mode-select.ts, FUN_004980e0)', () => {
  it('nine modes (no VS CPU), Arcade first and large; ten once VS CPU is unlocked', () => {
    const m = new ModeSelect();
    expect(m.modes).toEqual([0, 1, 2, 3, 4, 6, 7, 8, 9]);
    expect(new ModeSelect(0, true).modes).toHaveLength(10);
    m.step({});
    const items = m.draw();
    expect(items.map((i) => i.model)).toEqual([0, 1, 2, 3, 4, 6, 7, 8, 9].map((c) => MODE_MODEL + c));
    expect(items[0]!.light).toBe(1);
    expect(items[1]!.light).toBe(0.5);
    // the selected one ×1.6 (column length of the matrix)
    const len = (i: number) => Math.hypot(items[i]!.view[0]!, items[i]!.view[1]!, items[i]!.view[2]!);
    expect(len(0)).toBeCloseTo(1.6, 5);
    expect(len(1)).toBeCloseTo(1, 5);
  });

  it('Up from Arcade wraps to Network; the turn takes 8 frames and hands the scale / light over; sound 0x3e16a9', () => {
    const sounds: number[] = [];
    const m = new ModeSelect();
    m.step({ up: true }, (id) => sounds.push(id));
    expect(m.selected).toBe(8);
    expect(sounds).toEqual([0x3e16a9]);
    for (let f = 0; f < 8; f++) {
      expect(m.step({ up: true, enter: true }, (id) => sounds.push(id))).toBeUndefined(); // ignored while turning
    }
    m.step({});
    const items = m.draw();
    expect(items[8]!.light).toBeCloseTo(1, 6);
    expect(items[0]!.light).toBeCloseTo(0.5, 6);
    expect(sounds).toEqual([0x3e16a9]);
  });

  it('Enter while still returns the mode code (sound 0x121a9)', () => {
    const sounds: number[] = [];
    const m = new ModeSelect();
    m.step({ down: true });
    for (let f = 0; f < 8; f++) m.step({});
    expect(m.step({ enter: true }, (id) => sounds.push(id))).toBe(1); // Original
    expect(sounds).toEqual([0x121a9]);
    const n = new ModeSelect();
    for (let k = 0; k < 5; k++) {
      n.step({ down: true });
      for (let f = 0; f < 8; f++) n.step({});
    }
    expect(n.step({ enter: true })).toBe(6); // Rankings: code 5 (VS CPU) is not in the ring
  });
});
