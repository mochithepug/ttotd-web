/** Sounds of the effects (FUN_00412620), the bullet's mark on a wall (FUN_0040f980), the Stage 5 boss's last burst. */
import { describe, expect, it } from 'vitest';
import { identity } from '@ttotd/formats';
import { GroundEffect } from '../src/objects/effects.ts';
import { resolveShot } from '../src/core/shot.ts';
import { Boss5End, type Stage5Boss } from '../src/objects/t32-boss5.ts';
import type { World } from '../src/core/object.ts';

function world(more: Partial<World> = {}) {
  const sounds: number[] = [], added: unknown[] = [];
  const w = { view: identity(), eye: [0, 0, 0], projScale: 640, stage: 1, rand: () => 0, sound: (s: number) => sounds.push(s), addObject: (o: unknown) => added.push(o), ...more } as unknown as World;
  return { w, sounds, added };
}

describe('effects', () => {
  it('each kind has its sound; dust has none; 0x45 is another in Stage 5', () => {
    const { w, sounds } = world();
    for (const kind of [1, 2, 3, 5, 6, 0x44, 0x45, 0x61, 0x62, 0x46]) new GroundEffect(w, { pos: [0, 0, -50], kind, facing: 0 });
    expect(sounds).toEqual([0x1316a9, 0xe16a9, 0x1216a9, 0x1416a9, 0x1516a9, 0xb16a9, 0xb16a9, 0xc16a9, 0xc16a9]);
    w.stage = 5;
    new GroundEffect(w, { pos: [0, 0, -50], kind: 0x45, facing: 0 });
    new GroundEffect(w, { pos: [0, 0, -50], kind: 0x45, facing: 0, silent: true });
    expect(sounds.slice(9)).toEqual([0x1623a9]);
  });

  it('a shot that meets a wall first leaves the mark of its material; a word’s owner in front takes it silently', () => {
    const wall = { point: [0, 0, -50] as [number, number, number], material: 2, normal: [0, 0, 1] as [number, number, number] };
    const { w, sounds, added } = world({ segment: () => wall });
    const shot = { player: 0, x: 0, y: 0 }, owner = { flags: 0 };
    expect(resolveShot(shot, [{ view: [0, 0, -20], radius: 5, obj: owner }], w, () => true)).toBeUndefined();
    expect(added.length).toBe(0);
    expect(resolveShot(shot, [{ view: [0, 0, -80], radius: 5, obj: owner }], w, () => true)).toBe('wall');
    expect(added[0]).toBeInstanceOf(GroundEffect);
    expect(sounds).toEqual([0xe16a9]);
  });

  it('the Stage 5 boss’s end: the ball shrinks, then the burst hides the boss', () => {
    const { w, sounds } = world();
    const boss = { hidden: false, worldAnchor: [1, 2, 3], place: { pos: [0, 0, 0] } } as unknown as Stage5Boss;
    const e = new Boss5End(boss);
    const models = new Set<number>();
    let at = 0;
    for (let f = 1; !e.dead && f < 400; f++) {
      e.update(w);
      for (const d of e.draw()) models.add(d.model);
      if (boss.hidden && !at) at = f;
    }
    expect(at).toBe(48); // 34 frames to nothing, 15 more (the first of them the same frame)
    expect(sounds).toEqual([0xe23a9]);
    expect(models.size).toBe(39);
    expect(e.dead).toBe(true);
  });
});
