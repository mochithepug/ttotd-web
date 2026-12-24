/** The barrels and crates zombies throw (held-item.ts), and Stage 4's placed models on their paths (t13-model.ts). */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HeldItem } from '../src/objects/held-item.ts';
import { createType46, Creature } from '../src/objects/t46-creatures.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR ?? '';
const run = existsSync(`${DIR}/Tod_e.exe`) ? describe : describe.skip;

type Scene = ReturnType<typeof loadScene>;
const items = (s: Scene) => s.objects.map((o) => o.obj).filter((o): o is HeldItem => o instanceof HeldItem);
const step = (s: Scene, f: number, typeItems: boolean) => {
  for (const p of s.world.players ?? []) p.lives = 5;
  if (f % 30 === 0) {
    const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && x.word && (typeItems || !(x.owner instanceof HeldItem)));
    if (b) s.type(b.word!);
  }
  s.step(false);
};

run('held items', () => {
  it('Stage 2 block 6: thrown at the player (mode 4), the barrel comes down in front of the camera, hits for 7 and frees the slot 90 frames later', () => {
    const s = loadScene(DIR, 2, 6, Infinity, true);
    const hit = s.world.hitPlayer.bind(s.world), hits: { f: number; d?: number }[] = [];
    let f = 0, freed = -1;
    s.world.hitPlayer = (p, h, d) => {
      if (d === 7) hits.push({ f, d });
      hit(p, h, d);
    };
    let it: HeldItem | undefined;
    for (; f < 700 && freed < 0; f++) {
      for (const p of s.world.players ?? []) p.lives = 5;
      s.step(false);
      it ??= items(s)[0];
      if (it?.state === 8) expect(it.anchor![2]).toBeGreaterThanOrEqual(-15);
      if (it?.dead) freed = f;
    }
    expect(hits.length).toBe(1);
    expect(freed - hits[0]!.f).toBe(91);
  });

  it('Stage 2 block 28: the crates bounce off the floor to the player; typed they break in the hands', () => {
    for (const typed of [false, true]) {
      const s = loadScene(DIR, 2, 28, Infinity, true);
      let hits = 0, bounced = 0;
      const hit = s.world.hitPlayer.bind(s.world);
      s.world.hitPlayer = (p, h, d) => {
        if (d === 7) hits++;
        hit(p, h, d);
      };
      const seen = new Map<HeldItem, { vy: number; broke: boolean }>();
      for (let f = 0; f < 1300; f++) {
        step(s, f, typed);
        for (const it of items(s)) {
          const e = seen.get(it) ?? { vy: 0, broke: false };
          if (it.state === 5 && e.vy < -0.3 && it.vel[1] > 0) bounced++;
          e.vy = it.vel[1];
          if (it.state === 7) e.broke = true;
          seen.set(it, e);
        }
      }
      expect(seen.size).toBe(2);
      if (typed) expect(bounced).toBe(0);
      else expect(bounced).toBeGreaterThanOrEqual(2);
      expect(hits).toBe(typed ? 0 : 2);
      expect([...seen.values()].every((e) => e.broke === typed)).toBe(true);
    }
  });

  it('Stage 3 blocks 3 and 9: two barrel throwers — one word breaks a barrel in the hands: no throw, no hit, no second word', () => {
    for (const block of [3, 9]) {
      const s = loadScene(DIR, 3, block, Infinity, true);
      let hits = 0, first = 0;
      const hit = s.world.hitPlayer.bind(s.world);
      s.world.hitPlayer = (p, h, d) => {
        if (d === 7) hits++;
        hit(p, h, d);
      };
      const seen = new Map<HeldItem, { words: number; states: Set<number> }>();
      for (let f = 0; f < 6000 && (!first || f < first + 900); f++) {
        for (const p of s.world.players ?? []) p.lives = 5;
        const its = items(s);
        if (its.length) first ||= f;
        if (f % 5 === 0) {
          // the barrels only, once they are there
          const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && x.word && !x.finish && (x.owner instanceof HeldItem || !first));
          if (b) {
            if (b.owner instanceof HeldItem) seen.get(b.owner)!.words++;
            s.type(b.word!);
          }
        }
        s.step(false);
        for (const it of items(s)) {
          const e = seen.get(it) ?? { words: 0, states: new Set<number>() };
          e.states.add(it.state);
          seen.set(it, e);
        }
      }
      expect(seen.size).toBe(2);
      for (const e of seen.values()) {
        expect(e.words).toBe(1);
        expect([...e.states]).toEqual([1, 7]);
      }
      expect(hits).toBe(0);
    }
  });

  it('dropped on level ground a barrel comes to rest lying on it', () => {
    const s = loadScene(DIR, 1, 6, Infinity, true);
    s.step(false);
    const it = items(s)[0]!;
    const w = Object.assign(Object.create(s.world), { floorHit: () => ({ y: 0, material: 0 }), defaultFloor: 0, projScale: 1e9, view: s.world.view });
    it.state = 6;
    it.flags = 0;
    it.pos = [0, 20, 0];
    it.angles = [0, 0, 0x900];
    it.vel = [0.15, 0, 0];
    (it as unknown as { spin: number[] }).spin = [-0x200, 0, -0x100];
    let lowest = Infinity;
    for (let f = 0; f < 900; f++) {
      it.dead = false;
      it.update(w);
      lowest = Math.min(lowest, it.pos[1]);
      expect(it.pos.every(Number.isFinite)).toBe(true);
    }
    expect(lowest).toBeGreaterThan(1);
    expect(it.pos[1]).toBeGreaterThan(2);
    expect(it.pos[1]).toBeLessThan(4.5);
    expect(Math.abs(it.vel[1])).toBeLessThan(0.1);
  });

  it('two players: more of the flying creatures', () => {
    const s = loadScene(DIR, 3, 2, Infinity, true);
    s.step(false);
    const count = (n: number) => {
      const made: unknown[] = [];
      const players = Array.from({ length: n }, () => ({ ...s.world.players?.[0], state: 'playing' }));
      const w = Object.assign(Object.create(s.world), { players, addObject: (o: unknown) => made.push(o), freeBoxSlots: () => 14 });
      createType46({ type: 0x46, param: 0, pos: [0, 0, 0], angles: [0, 0, 0], hp: 1, kind: 2, skeleton: 1, source: 'stage' }, w);
      return made.filter((o) => o instanceof Creature).length;
    };
    expect([count(1), count(2)]).toEqual([4, 6]);
  });
});
