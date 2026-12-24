import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_SCENE_LIGHT, PeImage, readCharacterTypes, readSkins } from '@ttotd/formats';
import { TitleScene, TITLE_TORSO } from '../src/objects/title.ts';
import { CrtRand } from '../src/index.ts';
import type { MotionLib } from '../src/core/object.ts';

const dir = process.env.TTOTD_DIR;

describe.skipIf(!dir)('the title screen (objects/title.ts, FUN_00497680)', () => {
  const pe = dir ? new PeImage(new Uint8Array(readFileSync(join(dir, 'Tod_e.exe')))) : undefined;
  const motions = { get: () => undefined, frames: () => 1 } as unknown as MotionLib;
  const make = (sounds: number[]) => {
    const rng = new CrtRand(1);
    return new TitleScene({ pe: pe!, skeletons: readCharacterTypes(pe!), skins: readSkins(pe!), motions, rand: () => rng.next(), sound: (id) => sounds.push(id) }, { ...DEFAULT_SCENE_LIGHT, color: [1, 1, 1] });
  };

  it('"TYPE OR DIE!" — the torso\'s ten letters show at 60 … 320 with the typing sound; the voice at 800', () => {
    const sounds: number[] = [];
    const t = make(sounds);
    const hidden = () => t.draw().find((d) => d.model === TITLE_TORSO)?.hiddenMeshes?.length ?? 0;
    expect(hidden()).toBe(0); // not posed yet: no items
    const counts: number[] = [];
    for (let f = 1; f <= 800; f++) {
      expect(t.step(false)).toBeUndefined();
      if ([59, 60, 100, 320].includes(f)) counts.push(sounds.filter((s) => s === 0x836a9).length);
    }
    expect(counts).toEqual([0, 1, 4, 10]);
    expect(sounds).toContain(0x20000131);
    expect(t.overlay().logo).toBe(0);
    for (let f = 0; f < 30; f++) t.step(false);
    expect(t.overlay().logo).toBeCloseTo(0.5, 1);
    expect(t.lightColor[2]).toBeCloseTo(1 - 0.005 * 30, 3);
  });

  it('Enter before 800 jumps to the logo; after it → the mode select; 1380 → the demo', () => {
    const sounds: number[] = [];
    const t = make(sounds);
    t.step(false);
    t.step(true); // not before frame 3 (FUN_0040eae0)
    expect(t.frame).toBe(2);
    expect(sounds).toEqual([]);
    t.step(true);
    expect(t.frame).toBe(800);
    expect(sounds[0]).toBe(0x121a9); // the shot
    for (let f = 0; f < 70; f++) t.step(false);
    expect(t.overlay()).toMatchObject({ logo: 1, credits: true });
    expect(t.step(true)).toBe('menu');
    const u = make([]);
    let r;
    for (let f = 0; f < 1380 && !r; f++) r = u.step(false);
    expect(r).toBe('demo');
  });

  it('opening on the logo (DAT_005f2c88): the voice at once, frame 0x35c, no torso, full light; Enter → the mode select', () => {
    const sounds: number[] = [];
    const rng = new CrtRand(1);
    const t = new TitleScene({ pe: pe!, skeletons: readCharacterTypes(pe!), skins: readSkins(pe!), motions, rand: () => rng.next(), sound: (id) => sounds.push(id) }, { ...DEFAULT_SCENE_LIGHT, color: [1, 1, 1] }, true);
    expect(sounds).toEqual([0x20000131]);
    t.step(false);
    expect(t.overlay()).toMatchObject({ logo: 1, credits: true });
    expect(t.draw().some((d) => d.model === TITLE_TORSO)).toBe(false);
    expect(t.lightColor).toEqual([1, 1, 1]);
    expect(t.step(true)).toBe('menu');
    expect(sounds).toEqual([0x20000131, 0x121a9]);
  });

  it('"PRESS ENTER KEY" blinks 32 on / 32 off from frame 4', () => {
    const t = make([]);
    const on: boolean[] = [];
    for (let f = 0; f < 70; f++) {
      t.step(false);
      on.push(t.overlay().prompt);
    }
    expect(on.slice(0, 3).every((x) => !x)).toBe(true);
    expect(on.slice(3, 31).every(Boolean)).toBe(true);
    expect(on.slice(31, 63).some(Boolean)).toBe(false);
    expect(on[63]).toBe(true);
  });
});
