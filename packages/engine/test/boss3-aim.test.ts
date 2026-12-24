import { describe, expect, it } from 'vitest';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;
describe('the Stage 3 boss', () => {
  it.skipIf(!dir)("FUN_00403830: the camera's point starts at the big head, not at the world's origin", () => {
    const s = loadScene(dir!, 3, 11, Infinity, false, undefined, true), w = s.world;
    for (let f = 0; f < 3000 && !w.boss3?.heads[2]; f++) s.step(false);
    const b = w.boss3!, p = b.heads[2]!.place.pos;
    expect(Math.hypot(p[0]!, p[2]!)).toBeGreaterThan(50); // (the origin is far off)
    expect(b.aim[0]).toBeCloseTo(p[0]!, 3);
    expect(b.aim[1] - p[1]!).toBeCloseTo(w.pe!.f32(0x004dd4a0), 3);
    expect(b.aim[2]).toBeCloseTo(p[2]!, 3);
  });
});
