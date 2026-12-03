import { describe, expect, it } from 'vitest';
import { highScorePlace, insertHighScore, NameEntry, type HighScore } from '../src/objects/name-entry.ts';
import type { World } from '../src/core/object.ts';

/** Feed one key (or Enter) per frame; collect the sounds. */
function driver() {
  const sounds: number[] = [];
  const w = { frame: 0, enter: false, key: undefined as string | undefined, sound: (id: number) => sounds.push(id) } as unknown as World & { key?: string };
  const press = (e: NameEntry, k: string) => {
    w.enter = k === 'Enter';
    w.key = k === 'Enter' ? undefined : k;
    return e.step(w);
  };
  return { w, sounds, press };
}

describe('high-score name entry (objects/name-entry.ts)', () => {
  it('FUN_004a1de0(5): the first place whose score is below; an empty table takes any score above 0', () => {
    expect(highScorePlace([], 1)).toBe(0);
    expect(highScorePlace([], 0)).toBe(-1);
    const list: HighScore[] = [5000, 4000, 3000, 2000, 1000, 900, 800, 700, 600, 500].map((score) => ({ score, name: 'X' }));
    expect(highScorePlace(list, 3500)).toBe(2);
    expect(highScorePlace(list, 3000)).toBe(3); // a tie goes below
    expect(highScorePlace(list, 500)).toBe(-1);
    expect(highScorePlace(list, 501)).toBe(9);
  });

  it('FUN_004a1e50(5): put in at the place, the rest moved down, ten kept', () => {
    const list: HighScore[] = Array.from({ length: 10 }, (_, i) => ({ score: 1000 - i * 100, name: `N${i}` }));
    const out = insertHighScore(list, 2, { score: 850, name: 'NEW' });
    expect(out).toHaveLength(10);
    expect(out.map((e) => e.name)).toEqual(['N0', 'N1', 'NEW', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8']);
  });

  it('FUN_00402310: letters go in at the cursor, five at most; Backspace / Delete / arrows edit; sounds 0x836a9 / 0x936a9', () => {
    const { sounds, press } = driver();
    const e = new NameEntry(0);
    for (const k of ['a', 'B', 'c', 'D', 'e', 'F']) press(e, k);
    expect(e.name).toBe('aBcDe'); // the sixth is cut off again (FUN_004029c0) — it still sounds
    expect(sounds).toEqual([0x836a9, 0x836a9, 0x836a9, 0x836a9, 0x836a9, 0x836a9]);
    press(e, 'Backspace');
    expect(e.name).toBe('aBcD');
    press(e, 'Home');
    press(e, 'Delete');
    expect(e.name).toBe('BcD');
    press(e, 'ArrowRight');
    press(e, 'z');
    expect(e.name).toBe('BzcD');
    press(e, '~'); // no code in the English charset
    press(e, 'Backspace'); // at 2 → deletes the z
    expect(e.name).toBe('BcD');
    expect(sounds.slice(6)).toEqual([0x936a9, 0x936a9, 0x836a9, 0x936a9]);
    expect(e.view(0).cursor).toBe(1);
  });

  it('FUN_00498c30: Enter asks with NO circled; Enter on NO / Esc goes back; Up → YES and Enter is done', () => {
    const { sounds, press } = driver();
    const e = new NameEntry(3);
    press(e, 'A');
    sounds.length = 0;
    expect(press(e, 'Enter')).toBe(false);
    expect(e.view(0).mode).toBe(2);
    expect(sounds).toEqual([]); // no sound going into the question
    expect(press(e, 'Enter')).toBe(false); // NO → typing again
    expect(e.view(0).mode).toBe(0);
    press(e, 'Enter');
    press(e, 'Escape');
    expect(e.view(0).mode).toBe(0);
    press(e, 'Enter');
    press(e, 'ArrowUp');
    expect(e.view(0).mode).toBe(1);
    press(e, 'ArrowDown');
    press(e, 'ArrowUp');
    expect(press(e, 'Enter')).toBe(true);
    expect(sounds).toEqual([0x500a9, 0x500a9, 0x3e16a9, 0x3e16a9, 0x3e16a9, 0x3016a9]);
    expect(e.name).toBe('A');
  });

  it('the cursor blinks |20 − frame % 40| · 0.04 + 0.19', () => {
    const e = new NameEntry(0);
    expect(e.view(0).cursorAlpha).toBeCloseTo(0.99);
    expect(e.view(20).cursorAlpha).toBeCloseTo(0.19);
  });
});
