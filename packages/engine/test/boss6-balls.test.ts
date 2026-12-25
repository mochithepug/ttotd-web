import { describe, expect, it } from 'vitest';
import { transformPoint } from '@ttotd/formats';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR;

/** The Emperor's fight, `each` called after every frame with him there until it returns true. */
function fight(players: number, each: (b: any, objects: any[], w: any) => boolean | void) {
  const s = loadScene(DIR!, 6, 12, Infinity, false, undefined, true), w = s.world;
  w.stage = 6;
  const all = Array.from({ length: players }, () => ({ lives: 5, grace: 0, hits: 0, state: 'playing' }));
  w.players = all as never;
  for (let f = 0; f < 9000; f++) {
    for (const p of all) p.lives = 5;
    s.step(false);
    const objects = s.objects.map((o) => o.obj as any), b = objects.find((o) => o?.constructor?.name === 'Stage6Boss');
    if (b && each(b, objects, w)) return;
  }
}

describe.skipIf(!DIR)('Stage 6 boss: his balls', () => {
  it('pattern 2: the light between two balls points from one to the other', () => {
    let forced = false;
    const cos: number[] = [];
    fight(1, (b) => {
      if (!forced && b.state === 3 && b.sub === 0) [forced, b.pattern] = [true, 2];
      for (const p of b.parts) for (const d of p.items) {
        if (d.model < 0x75e || d.model > 0x784) continue;
        const mate = b.table[p.idx + 1].save, to = [0, 1, 2].map((k) => mate[k] - p.pos[k]);
        const o = transformPoint(d.world, [0, 0, 0]), y = transformPoint(d.world, [0, 1, 0]), dir = [0, 1, 2].map((k) => y[k]! - o[k]!);
        cos.push(Math.abs(dir.reduce((a, x, k) => a + x * to[k]!, 0)) / Math.hypot(...dir) / Math.hypot(...to));
      }
      return cos.length > 60;
    });
    expect(cos.length).toBeGreaterThan(60);
    expect(Math.min(...cos)).toBeGreaterThan(0.99);
  }, 60000);

  for (const [players, balls] of [[1, 3], [2, 4]] as const)
    it(`pattern 1: ${balls} balls come with ${players} player(s)`, () => {
      let forced = false, most = 0, n = 0;
      fight(players, (b) => {
        if (!forced && b.state === 3 && b.sub === 0) [forced, b.pattern] = [true, 1];
        if (!forced) return;
        most = Math.max(most, b.table.filter((e: any) => e.active).length);
        return ++n > 700;
      });
      expect(most).toBe(balls);
    }, 60000);

  it('the last phase: he faces the player level, and his balls draw trails', () => {
    let forced = false, n = 0, trails = 0, pitch = 0;
    fight(1, (b, objects) => {
      if (!forced && b.state === 3 && b.sub === 0) [forced, b.state, b.sub, b.step, b.spot] = [true, 5, 5, 0, 0];
      if (!b.parts.some((p: any) => p.state === 7)) return;
      trails = Math.max(trails, objects.filter((o) => o?.constructor?.name === 'PartTrail').length);
      if (b.state === 5) pitch = Math.max(pitch, Math.abs((b.place.angles[0] << 16) >> 16));
      return ++n > 120;
    });
    expect(n).toBeGreaterThan(120);
    expect(trails).toBeGreaterThanOrEqual(8);
    expect(pitch).toBeLessThanOrEqual(1);
  }, 60000);
});
