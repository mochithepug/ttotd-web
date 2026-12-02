import { describe, expect, it } from 'vitest';
import { ItemMessages } from '../src/objects/items.ts';
import type { World } from '../src/core/object.ts';

describe('item messages (FUN_0040b0b0 → FUN_0040b110)', () => {
  it('show one at a time, each for t = 0…0x78, in the order they came', () => {
    const q = new ItemMessages(), w = {} as World;
    q.push(6);
    q.push(9, -160);
    const seen: string[] = [];
    for (let f = 0; f < 260; f++) {
      q.update(w);
      const m = w.itemMessage;
      if (m && (m.t === 0 || m.t === 0x78)) seen.push(`${m.item}:${m.t}:${m.y}`);
      if (f === 259) expect(m).toBeUndefined();
    }
    expect(seen).toEqual(['6:0:0', '6:120:0', '9:0:-160', '9:120:-160']);
  });
});
