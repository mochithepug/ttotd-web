import { describe, expect, it } from 'vitest';
import { transformPoint } from '@ttotd/formats';
import { partSphere, partView } from '../src/core/shot.ts';
import { Zombie } from '../src/objects/t30-zombie.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;
describe('where a typed letter hits', () => {
  it.skipIf(!dir)('the shot flash, the hit flash and the wound are on the same part (FUN_004b31f0, FUN_00411ae0)', () => {
    const s = loadScene(dir!, 1, 3, Infinity, true), w = s.world;
    type In = { hitPart: number[]; sparks: { part: number; frame: number; scale?: number }[]; items: { model: number; world: number[] }[] };
    type Mark = { pos: number[]; frame: number };
    const marks = (s.stepper.shotMarks as unknown as { marks: Mark[][] }).marks[0]!;
    const parts = new Set<number>();
    let shots = 0, flashes = 0, last = 0;
    for (let i = 0; i < 9000 && shots < 40; i++) {
      const b = i % 12 === 0 ? s.boxes.boxes.find((x) => x.shown && x.word && x.finish === 0 && (x.typed > 0 || w.targets[0] === -1)) : undefined;
      const z = b?.owner;
      const key = b && [...b.word!].slice(b.typed).find((c) => c !== ' ');
      w.players![0]!.lives = 3;
      if (key) s.stepper.keys.push(key.toUpperCase());
      if (!(z instanceof Zombie) || !key) {
        s.step(s.player.skippable);
        continue;
      }
      const before = b!.typed;
      s.step(false);
      if (b!.typed === before) continue;
      const me = z as unknown as In, part = me.hitPart[0]!;
      const v = partView(z.rig, part, w)!;
      s.step(false); // the trigger's frame: the mark, the damage and its flash
      const m = marks.filter((x) => x && x.frame <= 1).at(-1)!;
      const px = (k: number) => (-w.projScale * v[k]!) / v[2]!;
      expect(Math.abs(m.pos[0]! * w.projScale - px(0))).toBeLessThanOrEqual(1);
      expect(Math.abs(m.pos[1]! * w.projScale - px(1))).toBeLessThanOrEqual(1);
      parts.add(part);
      if (b!.typed >= b!.word!.length) {
        // the word's last letter: always the head, and the flash with it
        expect(part).toBe(2);
        last++;
      }
      shots++;
      const spark = me.sparks.find((x) => x.part === part && x.frame === 1);
      if (!spark) continue; // a part already done: sparks instead
      const item = me.items.filter((x) => x.model === 0x3a).at(-1)!;
      const c = partView(z.rig, part, w)!, r = partSphere(z.rig, part, w)!.radius;
      const at = transformPoint(w.view, [item.world[12]!, item.world[13]!, item.world[14]!]);
      expect(Math.hypot(at[0]! - c[0], at[1]! - c[1], at[2]! - (c[2] + r))).toBeLessThan(0.01);
      flashes++;
    }
    expect(shots).toBeGreaterThan(15);
    expect(last).toBeGreaterThan(3);
    expect(flashes).toBeGreaterThan(5);
    expect(parts.size).toBeGreaterThan(4); // the head, the chest, both arms
  }, 30000);
});
