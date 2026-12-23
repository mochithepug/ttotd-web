/** The agile zombies of the later stages (type 0x31, skeletons 0x16–0x18): the weapons, the entrances, the ends. */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AgileZombie } from '../src/objects/t31-agile.ts';
import { ThrownWeapon } from '../src/objects/t31-weapon.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR ?? '';
const run = existsSync(`${DIR}/Tod_e.exe`) ? describe : describe.skip;

type Scene = ReturnType<typeof loadScene>;
/** Types the other enemies away; the agile zombies only when `kill` says so. */
function play(stage: number, block: number, frames: number, each: (s: Scene, z: AgileZombie[], weapons: ThrownWeapon[], f: number) => boolean | void, typed: (o: unknown) => boolean = () => false) {
  const s = loadScene(DIR, stage, block, Infinity, true);
  s.world.stage = stage;
  for (let f = 0; f < frames; f++) {
    for (const p of s.world.players ?? []) p.lives = 5;
    if (f % 6 === 0 && !s.stepper.keys.length) {
      const b = s.boxes.boxes.find((q) => q.shown && q.word && (typed(q.owner) || !(q.owner instanceof AgileZombie || q.owner instanceof ThrownWeapon)));
      if (b) s.type([...b.word!].slice(b.typed).filter((c) => c !== ' ').join(''));
    }
    s.step(false);
    const own = s.boxes.boxes.map((b) => b.owner as unknown);
    if (each(s, own.filter((o): o is AgileZombie => o instanceof AgileZombie), own.filter((o): o is ThrownWeapon => o instanceof ThrownWeapon), f)) return s;
  }
  return undefined;
}

run('agile zombies', () => {
  it('skeleton 0x16 throws a weapon: it leaves the hand, hits the player, and both gone they grow again', () => {
    let hits = 0, seen = 0, stumps = 0, grown = false, hooked = false;
    const hands = new Set<number>();
    const end = play(2, 14, 9000, (s, z, weapons) => {
      if (!hooked) {
        hooked = true;
        const h = s.world.hitPlayer.bind(s.world);
        s.world.hitPlayer = (p, hit, damage) => {
          if (damage === 6 && weapons) hits++;
          h(p, hit, damage);
        };
      }
      const o = z.find((q) => q.skeleton === 0x16);
      if (!o) return;
      if (o.behaviour === 7 && !weapons.length) s.world.attackTimer = 0; // no wait between the attacks
      for (const c of weapons) hands.add(c.model);
      seen = Math.max(seen, weapons.length);
      const gone = [o.rig.model(5) === 0x2369, o.rig.model(8) === 0x2362].filter(Boolean).length;
      if (stumps === 2 && gone === 0) grown = true;
      stumps = gone;
      return grown && hits >= 2;
    });
    expect(end).toBeDefined();
    expect(seen).toBeGreaterThan(0);
    expect(hands.size).toBe(2);
    for (const m of hands) expect(m >= 0x2351 && m <= 0x2358).toBe(true);
  });

  it('a weapon typed does not hit, and gives the attack back', () => {
    let typed = false;
    const end = play(2, 14, 9000, (s, z, weapons) => {
      const o = z.find((q) => q.skeleton === 0x16);
      if (o?.behaviour === 7 && !weapons.length && !typed) s.world.attackTimer = 0;
      const c = weapons[0];
      if (c && !typed) {
        c.wordDone(s.world, 0);
        typed = true;
        s.step(false);
        expect(c.behaviour).toBe(1);
        expect(s.world.attackSlots[0]).toBe(0);
        return true;
      }
    });
    expect(end).toBeDefined();
  });

  it('skeleton 0x18 (Stage 6) comes out of the air, 30 ahead a step, and throws weapons with a trail', () => {
    let hidden = 0, start: number[] | undefined, moved = 0, trail = 0;
    const end = play(6, 0, 6000, (s, z, weapons) => {
      const o = z.find((q) => q.skeleton === 0x18);
      if (!o) return;
      if (o.behaviour === 34) {
        start ??= [...o.place.pos];
        moved = Math.max(moved, Math.hypot(o.place.pos[0] - start[0]!, o.place.pos[2] - start[2]!));
        if (!o.draw().length) hidden++;
      }
      if (o.behaviour === 7 && !weapons.length) s.world.attackTimer = 0;
      for (const c of weapons) trail = Math.max(trail, c.trails);
      return trail > 1;
    });
    expect(end).toBeDefined();
    expect(hidden).toBeGreaterThan(20);
    expect(Math.round(moved)).toBe(60); // first seen at its first place, 90 ahead; ends 30 ahead
  });

  it.each([[2, 18, 32], [12, 20, 24]])('skeleton 0x17 (Stage 4 block %i) comes in (%i), strikes (%i) and dies', (block, entrance, strike) => {
    const did = new Set<number>();
    let struck = false;
    const end = play(4, block, 9000, (s, z) => {
      for (const o of z) {
        if (o.behaviour === strike && s.world.hitEffect) struck = true;
        did.add(o.behaviour);
      }
      return struck && did.has(4);
    }, (o) => o instanceof AgileZombie && struck);
    expect(end, [...did].join()).toBeDefined();
    expect(did.has(entrance)).toBe(true);
  });

  it('skeleton 0x18 (Stage 5) shows beside the player, strikes and is gone, off every count', () => {
    let o: AgileZombie | undefined, was = 0;
    const end = play(5, 2, 4000, (s, z) => {
      if (!o && z[0]) {
        o = z[0];
        was = s.world.attackers;
      }
      return !!o?.dead && s.world.attackers < was;
    });
    expect(end).toBeDefined();
    expect(o!.behaviour).toBe(27);
  });
});
