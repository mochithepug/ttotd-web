/** The opening's figures and effects (type 0x24's kinds 1, 2, 5, type 0x50) in its two parts. */
import { describe, expect, it } from 'vitest';
import { LyingBody, NameCard } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

function run(stage: number, screen: number, evt: string, cam: string, frames: number) {
  const s = loadScene(dir!, stage, 0, Infinity, false, { evt, cam, op: 'op_st1.bin' }, true);
  s.world.screen = screen;
  const kinds = new Map<string, number>(), sprites = new Set<number>(), models = new Set<number>();
  let bodies = 0, cards = 0, bad = 0, n = 0;
  const seen = new Set<object>();
  for (; n < frames && !s.player.done; n++) {
    s.step();
    for (const { obj } of s.objects) {
      if (!seen.has(obj)) {
        seen.add(obj);
        kinds.set(obj.constructor.name, (kinds.get(obj.constructor.name) ?? 0) + 1);
        if (obj instanceof LyingBody) bodies++;
        if (obj instanceof NameCard) cards++;
      }
      for (const d of obj.draw(s.world)) {
        models.add(d.model);
        if (d.world.some((v) => !Number.isFinite(v))) bad++;
      }
    }
    for (const p of s.world.sprites2d ?? []) sprites.add(p.id);
  }
  return { kinds, sprites, models, bodies, cards, bad, n };
}

describe.skipIf(!dir)('the opening', () => {
  it('part 1: every figure is there, with its pictures, bats, sparks and burst', () => {
    const r = run(14, 0xb, 'adv2evtbl.bin', 'cp_demo2.bin', 9000);
    expect(r.bodies).toBe(12);
    expect(r.kinds.get('CirclingBat')).toBe(30);
    expect(r.kinds.get('MeetingPictures')).toBe(1);
    expect(r.kinds.get('JointSpark') ?? 0).toBeGreaterThan(5);
    expect(r.kinds.get('FigureEnd')).toBe(1);
    for (const m of [0xb6a, 0x13d0, 0x825, 0x846, 0xc8b, 0xa06, 0x37d, 0x40a, 0x3cb, 0x43d]) expect(r.models.has(m), m.toString(16)).toBe(true);
    expect(r.bad).toBe(0);
  });
  it('part 2: the five name cards', () => {
    const r = run(13, 0xa, 'advevtbl.bin', 'cp_demo.bin', 12000);
    expect(r.cards).toBe(5);
    expect(r.kinds.get('ParkedCar')).toBe(1);
    for (const m of [0x1603, 0x160a, 0x1482 + 1, 0x1d71, 0xb9e]) expect(r.models.has(m), m.toString(16)).toBe(true);
    for (let id = 0x29; id <= 0x3c; id++) expect(r.sprites.has(id), id.toString(16)).toBe(true);
    expect(r.bad).toBe(0);
  });
});
