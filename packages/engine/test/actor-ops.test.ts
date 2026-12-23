/** The cut-scene actors' ops 0xd (sound), 0x10 (hit) and 0x11 (their own tasks), FUN_004798b0. */
import { describe, expect, it } from 'vitest';
import { Actor } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;
type Inside = { special?: number; flashes: unknown[]; place: { pos: number[] } };

function run(stage: number, block: number, until: (camPath: number, camTime: number) => boolean) {
  const s = loadScene(dir!, stage, block, Infinity);
  s.world.screen = 6;
  const sounds = new Set<number>(), old = s.world.sound;
  s.world.sound = (id) => {
    sounds.add(id);
    old?.(id);
  };
  const tasks = new Map<Actor, { task: number; low: number; high: number }>(), morphs = new Set<number>();
  let flashes = 0;
  for (let n = 0; n < 9000 && !s.player.done && !until(s.world.camPath, s.world.camTime); n++) {
    if (n % 40 === 0) {
      const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && x.word);
      if (b?.word) s.type(b.word);
    }
    s.step();
    for (const { obj } of s.objects) {
      if (!(obj instanceof Actor)) continue;
      const a = obj as unknown as Inside, y = a.place.pos[1]!;
      flashes += a.flashes.length;
      if (a.special !== undefined) {
        const t = tasks.get(obj) ?? { task: a.special, low: y, high: y };
        tasks.set(obj, { task: t.task, low: Math.min(t.low, y), high: Math.max(t.high, y) });
      }
      for (const d of obj.draw()) if (d.morph) morphs.add(d.morph.from);
    }
  }
  return { tasks: [...tasks.values()], flashes, morphs, sounds };
}

describe.skipIf(!dir)("the actors' own tasks", () => {
  it('Stage 2 block 20: a hit, their sounds, two falling into the water', () => {
    const r = run(2, 20, () => false);
    expect(r.flashes).toBeGreaterThan(0);
    expect(r.tasks.map((t) => t.task)).toEqual([0, 0]);
    for (const t of r.tasks) expect(t.low).toBeLessThan(-27);
    for (const id of [0x3216a9, 0x3016a9, 0xc16a9]) expect(r.sounds.has(id)).toBe(true);
  });
  it('Stage 2 block 37: five thrown up and off', () => {
    const r = run(2, 37, (p, t) => p === 0x78 && t > 460);
    expect(r.tasks.map((t) => t.task)).toEqual([1, 1, 1, 1, 1]);
    for (const t of r.tasks) expect(t.high).toBeGreaterThan(150);
  });
  it('Stage 6 block 17: the cloth goes through its shapes', () => {
    const r = run(6, 17, () => false);
    expect(r.tasks.map((t) => t.task)).toEqual([7]);
    expect(Math.min(...r.morphs)).toBeGreaterThanOrEqual(0x1cf);
    expect(Math.max(...r.morphs)).toBeLessThanOrEqual(0x1f4);
    expect(r.morphs.size).toBeGreaterThan(10);
  });
});
