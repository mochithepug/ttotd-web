/** Boss mode's fights 4, 6, 7 and 9: what each does differently from the story (see boss-mode.test.ts for the select). */
import { describe, expect, it } from 'vitest';
import type { World } from '../src/core/object.ts';
import { Stage4Boss } from '../src/objects/t19-boss4.ts';
import { Stage6Piece } from '../src/objects/t26-boat.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR;

function bossFight(stage: number, block: number, boss: number) {
  const s = loadScene(DIR!, stage, block, Infinity, false, undefined, true), w = s.world;
  w.stage = stage;
  w.gameMode = 4;
  w.bossMode = { levels: Array(12).fill(4), boss, level: 0, chain: false, clockOn: false, time: 0, times: () => [], saveTimes() {}, save() {} } as unknown as World['bossMode'];
  w.players = [{ lives: 5, grace: 0, hits: 0, state: 'playing' }] as World['players'];
  const step = (n: number) => {
    for (let i = 0; i < n; i++) {
      w.players![0]!.lives = 5;
      s.step(false);
    }
  };
  return { s, w, step };
}

describe.skipIf(!DIR)('Boss mode fights', () => {
  it("the first Tower's clock waits for the script's go: with the letterbox's end, not the book's", () => {
    const { w, step } = bossFight(3, 15, 3);
    let clock = 0, bars = 0;
    for (let f = 1; f < 500 && !(clock && bars); f++) {
      step(1);
      if (!clock && w.bossMode!.clockOn) clock = f;
      if (!bars && w.hud?.mode === 1) bars = f;
    }
    expect(bars).toBeGreaterThan(300);
    expect(clock).toBe(bars);
  }, 60000);

  it.each([[27, 5], [29, 6]])('Strength (block %i): the camera stays near him when he falls', (block, boss) => {
    const { s, w, step } = bossFight(4, block, boss);
    step(700);
    const o = s.objects.map((x) => x.obj).find((x): x is Stage4Boss => x instanceof Stage4Boss)!;
    const b = o as unknown as { hp: number; flags: number; state: number; place: { pos: number[] } };
    b.hp = 0;
    b.flags |= 8; // the last box typed
    step(3);
    expect(b.state).toBe(0x16);
    const p = b.place.pos;
    for (let f = 0; f < 60; f++) {
      step(1);
      expect(Math.hypot(w.eye[0]! - p[0]!, w.eye[2]! - p[2]!)).toBeLessThan(200); // it stood 240–380 away before
    }
  }, 60000);

  it("the Emperor's platform pieces are in place at once (FUN_004867c0)", () => {
    const { s, step } = bossFight(6, 19, 8);
    step(5);
    const at = s.objects.map((x) => x.obj).filter((x) => x instanceof Stage6Piece).flatMap((x) => x.draw());
    expect(at.map((d) => d.model).sort()).toEqual([0x19c0, 0x19c8]);
    for (const d of at) {
      expect(d.world[12]).toBeCloseTo(667.45, 1);
      expect(d.world[13]).toBeCloseTo(2781.1, 1);
    }
  }, 60000);
});
