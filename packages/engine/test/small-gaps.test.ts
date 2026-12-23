/** Small things: the curved throw, the two players' hit marks and their sounds, the waves, a boss kept in place. */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ThrownItem } from '../src/objects/thrown-item.ts';
import { HitOverlay } from '../src/objects/hit-overlay.ts';
import { hurtPlayer } from '../src/core/player.ts';
import { CharacterRig } from '../src/core/rig.ts';
import { Zombie } from '../src/objects/t30-zombie.ts';
import { Challenge } from '../src/objects/challenge.ts';
import { identity, rotateXLocal, rotateYLocal, transformDir } from '@ttotd/formats';
import type { DrawItem } from '../src/core/object.ts';
import { ShotMarks } from '../src/objects/shot-marks.ts';
import { Scenery } from '../src/objects/t41-scenery.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR ?? '';
const run = existsSync(`${DIR}/Tod_e.exe`) ? describe : describe.skip;

run('small gaps', () => {
  it('an item that is no axe flies in a curve (FUN_00449240), spins about y, ends at the player and hits for 6', () => {
    for (const hand of [5, 8]) {
      const s = loadScene(DIR, 1, 1, Infinity, true);
      for (let f = 0; f < 5; f++) s.step(false);
      const w = s.world, hits: number[] = [];
      w.hitPlayer = (_p, _h, d) => void hits.push(d ?? 0);
      const e = w.eye, it = new ThrownItem(w, { pos: [e[0] + 3, e[1] - 2, e[2] - 40], model: 0x279, player: 0, strong: false, hand, from: [e[0], e[1] - 5, e[2] - 40] });
      const target = (it as unknown as { target: number[] }).target.slice(), start = [...it.pos];
      let bend = 0;
      for (let f = 0; f < 2000 && !hits.length; f++) {
        it.update(w);
        const t = (it.pos[2] - start[2]!) / (target[2]! - start[2]!);
        const off = it.pos[0] - (start[0]! + (target[0]! - start[0]!) * t);
        if (Math.abs(off) > Math.abs(bend)) bend = off;
      }
      expect(hits).toEqual([6]);
      expect(Math.sign(bend)).toBe(hand === 5 ? -1 : 1);
      expect(Math.abs(bend)).toBeGreaterThan(0.5);
      expect(it.angles[1]).not.toBe(0);
    }
  });

  it('a hit marks the screen of the player hit, with its sound and at frame 5 their cry', () => {
    const s = loadScene(DIR, 1, 1, Infinity, true);
    const w = s.world, sounds: number[] = [];
    w.sound = (id) => void sounds.push(id);
    const o = new HitOverlay(1);
    o.start(w, 6);
    expect(sounds).toEqual([w.pe!.u32(0x005b9a48 + 24)]);
    for (let f = 0; f < 60; f++) {
      o.update(w);
      expect(o.draw().length).toBe(f < 59 ? 1 : 0);
      expect(sounds.length).toBe(f < 4 ? 1 : 2);
    }
    expect([0x1da9, 0x11da9]).toContain(sounds[1]);
    s.step(false);
    sounds.length = 0;
    w.players![0]!.grace = 0;
    expect(hurtPlayer(w, 0, 1, 9)).toBe(true);
    s.step(false);
    expect(sounds).toContain(w.pe!.u32(0x005b9a48 + 36));
    expect(w.hitDamage).toBeUndefined();
  });

  it('the banners wave (FUN_004600b0) and Stage 2 water drifts (FUN_00460950)', () => {
    const sheets = (stage: number, block: number, n: number) => {
      const s = loadScene(DIR, stage, block, Infinity, true);
      const seen: string[] = [];
      for (let f = 0; f < n; f++) {
        s.step(false);
        seen.push(JSON.stringify(s.objects.flatMap((o) => o.obj.draw(s.world)).map((d) => d.sheet).filter(Boolean)));
      }
      return seen;
    };
    const banners = sheets(1, 4, 3).map((j) => JSON.parse(j) as { banner: [number, number] }[]);
    expect(new Set(banners[2]!.map((b) => b.banner[0]))).toEqual(new Set([0, 5, 10, 15]));
    expect(banners[2]![0]!.banner[1] - banners[1]![0]!.banner[1]).toBe(0x800);
    const water = sheets(2, 15, 3).map((j) => JSON.parse(j) as { drift: { sin: number; cos: number } }[]);
    expect(water[2]![0]!.drift).not.toEqual(water[1]![0]!.drift);
  });

  it('keepPlace (FUN_0044c630): joint 1 does not move when a new motion is blended in', () => {
    const s = loadScene(DIR, 2, 0, Infinity, true);
    let done = false;
    for (let f = 0; f < 600 && !done; f++) {
      s.step(false);
      for (const { obj } of s.objects) {
        const { rig, place } = obj as unknown as { rig?: CharacterRig; place?: { pos: number[]; angles: number[] } };
        if (!(rig instanceof CharacterRig) || !place || !rig.joints[1] || !rig.frameData(rig.motion, 30, 0)) continue;
        const at = () => [12, 13, 14].map((k) => rig.joints[1]!.matrix[k]!);
        rig.rootMotion = false;
        rig.pose(place as never);
        const before = at();
        rig.keepPlace(place as never, rig.motion);
        rig.blendTo(rig.motion, 0, 0);
        rig.pose(place as never);
        at().forEach((v, k) => expect(Math.abs(v - before[k]!)).toBeLessThan(0.5));
        done = true;
        break;
      }
    }
    expect(done).toBe(true);
  });

  /** Plays a block, typing all but the zombies whose record has behaviour `want`; their behaviours in order. */
  const follow = (stage: number, block: number, want: number, frames: number, each?: (z: Zombie, s: ReturnType<typeof loadScene>) => void) => {
    const s = loadScene(DIR, stage, block, Infinity, true);
    s.world.stage = stage;
    const seen = new Map<Zombie, number[]>();
    const has = (o: unknown): o is Zombie => {
      const t = o instanceof Zombie ? (o as unknown as { tail?: Uint8Array }).tail : undefined;
      return !!t && (t[2] === want || t[3] === want);
    };
    for (let f = 0; f < frames; f++) {
      for (const p of s.world.players ?? []) p.lives = 5;
      if (f % 7 === 0 && !s.stepper.keys.length) {
        const b = s.boxes.boxes.find((q) => q.shown && q.word && !has(q.owner));
        if (b) s.type([...b.word!].slice(b.typed).filter((c) => c !== ' ').join(''));
      }
      s.step(false);
      for (const { obj } of s.objects)
        if (has(obj)) {
          const l = seen.get(obj) ?? [];
          if (l.at(-1) !== obj.behaviour) l.push(obj.behaviour);
          seen.set(obj, l);
          each?.(obj, s);
        }
    }
    return [...seen.values()];
  };

  it('behaviour 32: the zombies on Stage 5 boats swing once by the clock and go with the boat', () => {
    let swings = 0;
    const last = new Map<Zombie, number>();
    const seen = follow(5, 2, 32, 900, (z) => {
      if (z.behaviour === 32 && z.state === 5 && last.get(z) !== 5) swings++;
      last.set(z, z.state);
    });
    expect(swings).toBe(2);
    expect(seen.every((l) => l[0] === 32 && l.at(-1) === 10)).toBe(true);
  });

  it('behaviours 41 and 42: past the dead civilian they walk on, out of the fight, and join it at the camera cue', () => {
    let hidden = 0;
    const seen = follow(2, 32, 41, 1000, (z) => {
      if (z.behaviour === 41 || z.behaviour === 42) {
        expect(z.flags & 0x10000).not.toBe(0);
        hidden++;
      } else if (z.behaviour === 1) expect(z.flags & 0x10000).toBe(0);
    });
    expect(hidden).toBeGreaterThan(50);
    expect(seen.length).toBe(2);
    for (const l of seen) expect(l.join()).toContain('45,41,42,1,2');
  });

  it('behaviour 44: a crawler leaps on the civilian, who dies; the other one waits', () => {
    let killed = false;
    const waited = new Set<Zombie>();
    const seen = follow(2, 17, 44, 800, (z) => {
      const civ = z.parent as unknown as { flags: number };
      if (z.behaviour === 44 && z.state === 0 && z.rig.motion === 0x458) waited.add(z);
      if (z.behaviour === 44 && z.state === 4) killed = (civ.flags & 0x4000000) !== 0;
      expect(z.place.pos.every(Number.isFinite)).toBe(true);
    });
    expect(killed).toBe(true);
    expect(waited.size).toBe(1);
    expect(seen.every((l) => l.includes(1))).toBe(true);
  });

  it("Stage 6 block 3's challenge sends its two kinds by turns, the second first; Stage 4's waits while more than three are up", () => {
    const rec = (hp: number) => ({ type: 0x30, param: 0, hp, kind: 0, skeleton: 1, source: 'stage' as const });
    const play = (stage: number, block: number, enemies: number) => {
      const s = loadScene(DIR, 1, 1, Infinity, true), sent: number[] = [];
      const w = Object.assign(Object.create(s.world), { stage, block, enemies, attackers: 0, freeBoxSlots: () => 14, spawn: (r: { hp: number }) => void sent.push(r.hp) });
      const c = new Challenge({ time: -1, delay: 10, maxAlive: 2, count: 0, records: [rec(1), rec(2)], slots: [0, 0, 0, 0, 0, 1, 1, 1, 1, 1] }, w, () => {});
      w.enemies = enemies;
      for (let f = 0; f < 600; f++) c.update(w);
      return sent;
    };
    expect(play(6, 3, 1).slice(0, 6)).toEqual([2, 1, 2, 1, 2, 1]);
    expect(play(4, 1, 4)).toEqual([]);
    expect(play(4, 1, 3).length).toBeGreaterThan(3);
  });

  it('the word rank, its timer and the change to come go on into the next chapter', () => {
    const a = loadScene(DIR, 1, 1, Infinity, true).world.words!, b = loadScene(DIR, 2, 0, Infinity, true).world.words!, c = loadScene(DIR, 2, 0, Infinity, true).world.words!;
    expect([a.rank, b.rank]).toEqual([1, 1]);
    for (let f = 0; f < 0x708 * 5 + 100; f++) a.tick(5);
    expect(a.rank).toBe(11);
    a.adjustRank(-2);
    b.putRank(a.keepRank());
    c.putRank(a.keepRank());
    for (let f = 0; f < 0x708; f++) for (const d of [a, b]) d.tick(3);
    c.tick(3);
    expect(c.rank).toBe(9);
    expect(b.rank).toBe(a.rank);
  });

  it('window panes: each set turned and sized as its own, broken by a shot, gone at Stage 2 flag 0x77', () => {
    const panes = (stage: number, block: number) => {
      const sc = loadScene(DIR, stage, block, Infinity, false);
      for (let f = 0; f < 4; f++) sc.step(false);
      const g = sc.objects.map((o) => o.obj).filter((o) => o instanceof Scenery && o.children.length > 0 && o.children.every((c) => c.target?.radius === 5.5)).at(-1) as Scenery;
      return { sc, g, size: g.children.map((c) => Math.hypot(...(Array.from(c.parts[0]!.m).slice(0, 3) as number[]))) };
    };
    const a = panes(2, 7); // set 6
    expect(a.size.map((x) => +x.toFixed(3))).toEqual([1.5, 1.5, 1.5, 1.5, 1.5, 1.5]);
    expect(Math.sign(a.g.children[0]!.parts[0]!.m[2]!)).toBe(-Math.sign(a.g.children[3]!.parts[0]!.m[2]!));
    const c = a.g.children[0]!, whole = c.parts[0]!.model;
    c.flags |= 8;
    a.sc.step(false);
    expect([c.parts[0]!.model, c.parts.length]).toEqual([whole + 1, 41]);
    a.sc.world.flags[0x77] = 1;
    a.sc.step(false);
    expect(a.g.children.every((x) => x.dead)).toBe(true);
    expect(new Set(panes(2, 12).size.map((x) => x.toFixed(2))).size).toBe(3); // set 11
  });

  it("player 2's shots have their own marks; the Stage 5 car its parts; the Stage 6 figures the view's light", () => {
    const sc = loadScene(DIR, 1, 1, Infinity, false);
    sc.step(false);
    const marks = new ShotMarks();
    const models = () => (marks.update(sc.world), marks.draw().map((d) => d.model));
    marks.addView([0, 0, -1], 1);
    expect(models()).toEqual([0x17f, 0xbbb]);
    marks.addView([0.1, 0, -1]);
    expect(models()).toEqual([0x175, 0xbad, 0x180, 0xbbc]);

    const b = loadScene(DIR, 5, 2, Infinity, false);
    let boat: DrawItem[] | undefined;
    for (let f = 0; f < 2500 && !boat; f++) {
      b.world.players?.forEach((p) => (p.lives = 5));
      b.step(false);
      boat = b.objects.map((o) => o.obj.draw(b.world)).find((d) => d.some((i) => i.model === 0x1e53));
    }
    expect(boat!.map((d) => d.model).filter((m) => m < 0x1d71 || m > 0x1d98)).toEqual([0x1e53, 0x8ca, 0x8fc, 0x8fc, 0x1e4f, 0x1e52]);

    const s6 = loadScene(DIR, 6, 2, Infinity, false);
    let lit: DrawItem[] = [];
    for (let f = 0; f < 900 && !lit.length; f++) {
      s6.step(false);
      lit = s6.objects.flatMap((o) => o.obj.draw(s6.world)).filter((d) => d.lightTint?.set === 1 && !d.lightTint.color);
    }
    // seen from the view it is along x: rotY(yaw) · rotX(pitch) · (0, 0, 1), as the light sets are
    const [pitch, yaw] = lit[0]!.lightTint!.dir!;
    const v = transformDir(s6.world.view, transformDir(rotateXLocal(rotateYLocal(identity(), yaw), pitch), [0, 0, 1]));
    expect(v[0]).toBeCloseTo(1, 2);
  });
});
