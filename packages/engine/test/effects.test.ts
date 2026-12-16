import { describe, expect, it } from 'vitest';
import { identity } from '@ttotd/formats';
import { CrtRand } from '../src/core/rand.ts';
import { BloodPool } from '../src/objects/blood-pool.ts';
import { FlyingHead, GroundEffect, HitBurst, hitBurst, ViewFlash, WaterRing, WaterSplash } from '../src/objects/effects.ts';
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

  it('hit burst (FUN_00459600 → FUN_00459700): models 0xe63…0xe71 at the cursor, prop depth and z, scale s · 1.5', () => {
    const { w, added } = fakeWorld();
    Object.assign(w, { projScale: 100, cursors: [{ x: 10, y: -20 }] });
    hitBurst(w, 0, [3, 4, -50], 0.75);
    const b = added[0] as HitBurst;
    expect(b).toBeInstanceOf(HitBurst);
    const models: number[] = [];
    let world: Float32Array | undefined;
    for (let f = 0; f < 40 && !b.dead; f++) {
      b.update();
      for (const d of b.draw()) {
        models.push(d.model);
        world = d.world;
      }
    }
    expect(models).toEqual(Array.from({ length: 0xe71 - 0xe63 + 1 }, (_, i) => 0xe63 + i));
    // identity view: x = −cursor.x · d / P, y = −cursor.y · d / P at d = −50; z the prop's; scale 1.125
    expect(world![12]).toBeCloseTo(5);
    expect(world![13]).toBeCloseTo(-10);
    expect(world![14]).toBeCloseTo(-50);
    expect(world![0]).toBeCloseTo(1.125);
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

  it('view flash (FUN_0041e0a0 → FUN_0041e020): models 0x3a…0x52 at a fixed view point, scale 0.3', () => {
    const { w } = fakeWorld();
    const f = new ViewFlash([1, 2, -10]);
    const models: number[] = [];
    for (let i = 0; i < 40 && !f.dead; i++) {
      f.update(w);
      const d = f.draw()[0];
      if (d) {
        models.push(d.model!);
        expect([d.world[12], d.world[13], d.world[14]]).toEqual([1, 2, -10]); // identity view
        expect(d.world[0]).toBeCloseTo(0.3, 6);
      }
    }
    expect(models).toEqual(Array.from({ length: 0x19 }, (_, i) => 0x3a + i));
  });

  it('water splash (FUN_0042bf90 → FUN_0042c010 / FUN_0042c120): 120 frames spreading (t 0x77 … 0), then 29 holding, 30 fading', () => {
    const { w } = fakeWorld();
    const sp = new WaterSplash([0, 0, 0], 0, 1);
    const puddle: { k: number; alpha: number }[] = [];
    for (let i = 0; i < 400 && !sp.dead; i++) {
      sp.update(w);
      const d = sp.draw().find((x) => x.model === 0x1aec);
      if (d) puddle.push({ k: d.world[0]!, alpha: d.alpha ?? 1 });
    }
    expect(puddle.length).toBe(120 + 29 + 30);
    expect(puddle[0]!.k).toBeLessThan(0.1); // starts small
    expect(puddle[119]!.k).toBeCloseTo(3, 4); // spread to 3s (t 0: cos 0)
    expect(puddle.at(-1)!.alpha).toBeCloseTo(0.25, 4); // faded
  });
});

