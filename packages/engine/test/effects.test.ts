import { describe, expect, it } from 'vitest';
import { identity } from '@ttotd/formats';
import { CrtRand } from '../src/core/rand.ts';
import { BloodPool } from '../src/objects/blood-pool.ts';
import { FlyingHead, GroundEffect, WaterRing } from '../src/objects/effects.ts';
import type { GameObject, World } from '../src/core/object.ts';

function fakeWorld(): { w: World; added: GameObject[] } {
  const rand = new CrtRand(7), added: GameObject[] = [];
  const w = {
    rand: () => rand.next(),
    camYaw: 0,
    eye: [0, 10, 30],
    view: identity(),
    floorHit: () => ({ y: 0, material: 0 }),
    addObject: (o: GameObject) => added.push(o),
  } as unknown as World;
  return { w, added };
}

describe('effects (objects/effects.ts)', () => {
  it('ground effect (FUN_00412080 → FUN_00412740): kind 0x46 plays models 0x94…0xa2, one a frame, then is gone', () => {
    const { w } = fakeWorld();
    const e = new GroundEffect(w, { pos: [0, 0, 0], kind: 0x46, facing: 2, scale: [0.5, 1.5, 1.5] });
    const models: number[] = [];
    for (let f = 0; f < 40 && !e.dead; f++) {
      e.update();
      models.push(...e.draw().map((d) => d.model!));
    }
    expect(models).toEqual(Array.from({ length: 0xa2 - 0x94 + 1 }, (_, i) => 0x94 + i));
    expect(e.dead).toBe(true);
  });

  it('water ring (FUN_004458e0 → FUN_004459a0): model 0xe60 for 60 frames, fading', () => {
    const { w } = fakeWorld();
    const r = new WaterRing(w, [0, 0, 0], 1);
    let n = 0, last = 1;
    for (let f = 0; f < 100 && !r.dead; f++) {
      r.update();
      const d = r.draw()[0];
      if (d) {
        n++;
        expect(d.model).toBe(0xe60);
        expect(d.alpha!).toBeLessThanOrEqual(last);
        last = d.alpha!;
      }
    }
    expect(n).toBe(60);
  });

  it('flying head (FUN_00437500 → FUN_004375f0): up, away from the camera, bounces with small pools, stops (a pool 0.5), sinks 120 frames', () => {
    const { w, added } = fakeWorld();
    const h = new FlyingHead(w, [0, 10, 0], [0, 0], 0x1234, 0);
    let top = 0, frames = 0;
    for (; frames < 1000 && !h.dead; frames++) {
      h.update(w);
      const m = h.draw()[0]?.world;
      if (m) top = Math.max(top, m[13]!);
    }
    expect(top).toBeGreaterThan(10); // thrown upwards first
    const pools = added.filter((o): o is BloodPool => o instanceof BloodPool);
    expect(pools.length).toBeGreaterThanOrEqual(2); // a small one per bounce, the big one where it stops
    expect(h.dead).toBe(true);
  });
});
