import { describe, expect, it } from 'vitest';
import { StaffRoll } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

/** Plays the roll to its end; types the words as they show when `typing`. */
function play(set: 0 | 1, typing: boolean, bossMode = false) {
  const s = loadScene(dir!, 12, 0, Infinity, false, { evt: 'endevtbl.bin', cam: 'cp_end.bin', op: 'op_st6.bin' });
  const w = s.world, sounds: number[] = [], words: string[] = [], seen = new Set<object>();
  w.sound = (id) => sounds.push(id >>> 0);
  w.players![0]!.state = 'ending';
  w.screen = 6;
  s.player.halted = true;
  const roll = new StaffRoll(w, set, bossMode);
  for (const obj of [roll, ...roll.figures(w)]) s.stepper.objects.push({ obj, type: -1 });
  const st = roll.state;
  let frames = 0, page = 0, bad = 0;
  const centre = new Set<number>();
  for (; frames < 20000 && !st.over; frames++) {
    // (an untyped word is still falling when the next ones come)
    for (const x of s.boxes.boxes) if (x.word && !seen.has(x)) (seen.add(x), words.push(x.word));
    const b = s.boxes.boxes.find((x) => x.word);
    if (typing && b?.word && b.shown && !s.stepper.keys.length && frames % 3 === 0) {
      const c = b.word[b.typed];
      if (c) s.stepper.keys.push(c.toUpperCase());
    }
    s.stepper.step(false);
    centre.add(Math.round(st.centreY));
    if (roll.shared.phase === roll.n + 5) page++;
    for (const o of s.stepper.objects) for (const d of o.obj.draw(w)) if (d.world.some((v) => !Number.isFinite(v))) bad++;
  }
  return { roll, st, frames, sounds, words, page, bad, centre, w };
}

describe.skipIf(!dir)('the staff roll', () => {
  it('Arcade: every word typed opens the cells, shows the code page and gives the bonus', () => {
    const r = play(0, true);
    expect(r.st.over).toBe(true);
    expect(r.words.length).toBe(21);
    expect(r.roll.shared.typed).toBe(21);
    expect(r.roll.shared.doors.filter((d) => d > 0).length).toBeGreaterThanOrEqual(6);
    expect(r.page).toBeGreaterThan(200);
    expect(r.st.bonus).toBe(true);
    expect(r.st.dark).toBeCloseTo(1);
    expect(r.bad).toBe(0);
    expect(r.centre.has(180) && r.centre.has(240)).toBe(true);
    // the player has no gun here: the shot heard is the word's own (flag 8), once a key — not a second one with it
    expect(r.sounds.filter((x) => x === 0x3416a9).length).toBe(r.words.join('').length);
  });
  it('nothing typed: no cell opens, no page, no bonus', () => {
    const r = play(0, false);
    expect(r.st.over).toBe(true);
    expect(r.words.length).toBe(21);
    expect(r.roll.shared.doors.every((d) => d === 0)).toBe(true);
    expect(r.page).toBe(0);
    expect(r.st.bonus).toBe(false);
  });
  it('Original: the longer list; Boss mode never shows the page', () => {
    const r = play(1, true, true);
    expect(r.st.over).toBe(true);
    expect(r.roll.shared.typed).toBe(27);
    expect(r.page).toBe(0);
    expect(r.st.bonus).toBe(false);
  });
});
