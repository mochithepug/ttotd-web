/** Two zombies with a second act: Stage 2's crawling half (behaviour 0x34), Stage 5's chest creature (0x19). */
import { describe, expect, it } from 'vitest';
import { ChestCreature } from '../src/objects/chest-creature.ts';
import { Zombie } from '../src/index.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR;

describe.skipIf(!DIR)('zombies in two parts', () => {
  it('a crawling half has no legs, leaps at the player and backs off', () => {
    const sc = loadScene(DIR!, 2, 22, Infinity, true);
    sc.world.stage = 2;
    let hits = 0;
    sc.world.hitPlayer = () => void hits++;
    let half: Zombie | undefined;
    const seen = new Set<number>();
    for (let f = 0; f < 3000 && !(hits && seen.has(4)); f++) {
      // the others are typed away, the halves left alone
      const box = f % 30 === 0 && !sc.stepper.keys.length && sc.boxes.boxes.find((b) => b.shown && b.word && (b.owner as Zombie).kind !== 4);
      if (box) sc.type([...box.word!].slice(box.typed).filter((c) => c !== ' ').join(''));
      sc.step(false);
      half ??= sc.objects.map((o) => o.obj).find((o): o is Zombie => o instanceof Zombie && o.skeleton === 0xc && o.kind === 4);
      if (half) seen.add(half.behaviour);
    }
    expect(half!.rig.model(9)).toBe(0x20f0);
    expect(seen.has(0x34)).toBe(true);
    expect(seen.has(4)).toBe(true);
    expect(hits).toBeGreaterThan(0);
  }, 60000);

  it('the chest creature bites when left alone, falls when typed, and leaves the counts as they were', () => {
    for (const typed of [false, true]) {
      const sc = loadScene(DIR!, 5, 0, Infinity, true);
      for (let f = 0; f < 60; f++) sc.step(false);
      const w = sc.world, lives = w.players![0]!.lives, enemies = w.enemies, attackers = w.attackers;
      const c = new ChestCreature(w, [w.eye[0], w.eye[1], w.eye[2] - 30]);
      expect(w.enemies).toBe(enemies + 1);
      if (typed) {
        for (let k = 0; k < 5; k++) c.update(w);
        c.wordDone(w, 0);
      }
      for (let k = 0; k < 600 && !c.dead; k++) c.update(w);
      expect(c.dead).toBe(true);
      expect(w.players![0]!.lives).toBe(typed ? lives : lives - 1);
      expect([w.enemies, w.attackers]).toEqual([enemies, attackers]);
    }
  }, 60000);

  it('FUN_004a83c0: at a drill\'s end the creature falls in mid-leap and does not bite', () => {
    const sc = loadScene(DIR!, 5, 0, Infinity, true);
    for (let f = 0; f < 60; f++) sc.step(false);
    const w = sc.world, lives = w.players![0]!.lives, enemies = w.enemies;
    const c = new ChestCreature(w, [w.eye[0], w.eye[1], w.eye[2] - 30]);
    for (let k = 0; k < 5; k++) c.update(w);
    for (let k = 0; k < 600 && !c.dead; k++) {
      c.drop(); // (every frame, as the drill does)
      c.update(w);
    }
    expect(c.dead).toBe(true);
    expect([w.players![0]!.lives, w.enemies]).toEqual([lives, enemies]);
  }, 60000);
});
