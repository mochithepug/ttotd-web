/** Ported objects in Stage 1 against the user's install (skipped unless TTOTD_DIR is set). */
import { describe, expect, it } from 'vitest';
import { SMOKE_PUFF, CANCEL_KEY, AgileZombie, PlayerBody, StackedBarrel, Breakable, cursorAt, resolveShot, OilDrum, Scenery, createScenery, BossBody, BossDaemon, blendAngles, Civilian, Frog, HeldItem, hurtPlayer, ThrownItem, Daemon, heading, OpeningCar, OPENING_CAR_MODELS, TitleCard, turnTowards, Zombie, Eel, Panel, BackgroundZombie, LyingBody, Actor, ModelSet, BurningCar, Flipbook, BloodPool, Door, BossFile, HeldItems, GroundEffect, PropDebris, ViewFlash, WaterSplash, BossLandWave, statsOf, resultValue, Results, type ResultHistory, type HighScore } from '../src/index.ts';
import { identity, mul, transformPoint } from '@ttotd/formats';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

describe('title card timing (FUN_00422c00)', () => {
  it('stays up 0xB4 frames; Enter ends it only once fewer than 0xA0 are left', () => {
    const t = new TitleCard();
    let n = 0;
    while (t.tick(false)) n++;
    expect(n + 1).toBe(0xb4);
    const k = new TitleCard();
    for (let i = 0; i < 10; i++) k.tick(true); // too early: ignored
    expect(k.done).toBe(false);
    for (let i = 0; i < 15; i++) k.tick(false);
    k.tick(true);
    expect(k.done).toBe(true);
  });
});

describe('the player\'s shot (FUN_0040ed70)', () => {
  const w = { projScale: 1000, eye: [0, 0, 0], view: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } as never;
  it('the nearest sphere on the ray takes it; a word owner not yet hit absorbs it; walls are not in this world', () => {
    const zombie = { flags: 1 }, urn = { flags: 0x80000001 }, far = { flags: 1 };
    const shot = { player: 0, ...cursorAt([2, 1, -40], 1000) };
    expect(shot).toEqual({ player: 0, x: 50, y: 25 });
    const targets = [
      { view: [2, 1, -40] as [number, number, number], radius: 1, obj: zombie },
      { view: [1.1, 0.5, -20] as [number, number, number], radius: 3, obj: urn },
      { view: [4, 2, -80] as [number, number, number], radius: 5, obj: far },
    ];
    const owner = (o: unknown) => o === zombie;
    expect(resolveShot(shot, targets, w, owner)).toBe(urn); // in front of the zombie
    expect(urn.flags & 0xa).toBe(0xa); // player 1's hit bit 2 and 8
    expect(resolveShot(shot, targets.filter((t) => t.obj !== urn), w, owner)).toBeUndefined(); // the zombie absorbs it
    expect(zombie.flags & 8).toBe(0);
    zombie.flags |= 8; // already hit by the letter: it takes it
    expect(resolveShot(shot, targets.filter((t) => t.obj !== urn), w, owner)).toBe(zombie);
  });
});

describe('rotation blend (FUN_00476550)', () => {
  it('starts at A, ends at B, and goes the short way between', () => {
    const a = [0x1000, -0x2000, 0x0800], b = [-0x0800, 0x1800, 0x3000];
    const close = (x: number[], y: number[]) => x.every((v, i) => Math.abs(((v - y[i]! + 0x18000) % 0x10000) - 0x8000) <= 3);
    expect(close(blendAngles(a, b, 0), a)).toBe(true);
    expect(close(blendAngles(a, b, 1), b)).toBe(true);
    expect(close(blendAngles([0, 0, 0], [0, 0x2000, 0], 0.5), [0, 0x1000, 0])).toBe(true);
  });
});

describe('turning (FUN_004371d0)', () => {
  it('steps towards the target the short way, and lands on it when close', () => {
    expect(turnTowards(0x1000, 0x2000, 0x100)).toBe(0x1100);
    expect(turnTowards(0x2000, 0x1000, 0x100)).toBe(0x1f00);
    expect(turnTowards(0xff00, 0x0100, 0x100)).toBe(0x10000); // across 0: up, not all the way round
    expect(turnTowards(0x1000, 0x1050, 0x100)).toBe(0x1050);
  });
});

describe.skipIf(!dir)('Stage 1 opening with the ported objects (real data)', () => {
  const run = (frames: number, block = 0) => {
    const s = loadScene(dir!, 1, block);
    const log: { f: number; path: number; t: number; title: boolean }[] = [];
    const daemon: { f: number; behaviour: number; motion: number; pos: number[]; items: number; dead?: boolean }[] = [];
    for (let f = 0; f < frames; f++) {
      s.step();
      log.push({ f, path: s.world.camPath, t: s.world.camTime, title: s.world.titleUp });
      const d = s.objects.find((o) => o.obj instanceof Daemon)?.obj as Daemon | undefined;
      if (d) daemon.push({ f, behaviour: d.behaviour, motion: d.body.motion, pos: [...d.place.pos], items: d.draw().length, dead: d.dead });
    }
    return { s, log, daemon };
  };

  it('the car drives on paths 48–49, hides for the title card, parks with the doors open on path 50', () => {
    const { s, log } = run(60 * 30);
    const car = s.objects.find((o) => o.obj instanceof OpeningCar)!.obj as OpeningCar;
    expect(log.filter((e) => e.title).length).toBe(0xb4 - 1);
    expect(car.moving).toBe(false);
    expect(car.pos[0]).toBeCloseTo(-64, 0);
    expect(car.pos[2]).toBeCloseTo(137.5, 0);
    expect(car.door).toBeGreaterThan(0x3000);
    const parked = car.draw({ frame: 0, titleUp: false }).map((d) => d.model);
    expect(parked).toEqual([0x1603, 0x1608, 0x8c9, 0x8fd, 0x1606, 0x1607, 0x1604, 0x1605, 0x1609, 0x160a]);
    for (const m of parked) expect(OPENING_CAR_MODELS).toContain(m);
    expect(car.draw({ frame: 0, titleUp: true })).toEqual([]);
  });

  it('the daemon: rooftop, motion 0x448 at camera time 70, hidden for the title card, path 1, flies off, gone at path 50 time 400', () => {
    const { s, daemon } = run(60 * 30);
    const first = daemon[0]!;
    expect(first.pos.map(Math.round)).toEqual([-406, 153, 142]); // on the rooftop
    expect(first.motion).toBe(1102); // record +0x26
    expect(first.items).toBe(27); // + the shadow (FUN_00437950); body 15 parts + 2 eyes + body skin + wings 6 + 2 wing skins
    expect(daemon.some((d) => d.motion === 0x448)).toBe(true);
    expect(daemon.some((d) => d.motion === 1092)).toBe(true); // after 0x448 ends
    const b1 = daemon.filter((d) => d.behaviour === 1 && d.items > 0);
    expect(b1.length).toBeGreaterThan(0);
    expect(daemon.some((d) => d.motion === 1103)).toBe(true); // talking, camera time 280 on path 49
    expect(daemon.some((d) => d.motion === 1099)).toBe(true); // camera time 240 on path 50
    const flying = b1.filter((d) => d.pos[1]! > 100);
    expect(flying.length).toBeGreaterThan(0); // rises on path 50
    // gone at path 50 time 400: dropped from the objects (as in PLAY) well before the end of the run
    expect(daemon[daemon.length - 1]!.f).toBeLessThan(60 * 30 - 1);
    expect(s.objects.some((o) => o.obj instanceof Daemon)).toBe(false);
  });

  it('the first wave: three znsam2 zombies (one-player list), waiting motions, feet on the ground', () => {
    const s = loadScene(dir!, 1, 0);
    let zombies: Zombie[] = [];
    for (let f = 0; f < 60 * 30 && zombies.length === 0; f++) {
      s.step();
      zombies = s.objects.map((o) => o.obj).filter((o): o is Zombie => o instanceof Zombie);
    }
    for (let f = 0; f < 10; f++) s.step();
    expect(zombies.length).toBe(3);
    expect(zombies.map((z) => z.skeleton)).toEqual([7, 7, 7]);
    expect(zombies.map((z) => z.rig.motion).sort()).toEqual([1052, 1053, 1064]);
    for (const z of zombies) {
      const feet = Math.min(...z.rig.joints.filter(Boolean).map((j) => j!.matrix[13]!));
      expect(Math.abs(feet - z.place.pos[1])).toBeLessThan(1.5);
      expect(z.draw().length).toBe(17); // 15 parts + the belly skin + the shadow
      expect(z.draw()[15]!.patch!.length).toBe(8);
    }
  });

  it('the attack timer (DAT_005ea728): no zombie starts an attack until it runs out after the last word appears', () => {
    const s = loadScene(dir!, 1, 0, Infinity);
    let lastPick = -1, firstAttack = -1;
    for (let f = 0; f < 60 * 45 && firstAttack < 0; f++) {
      s.step();
      if (s.world.wordPickedFrame === s.world.frame - 1) lastPick = f;
      if (s.objects.some((o) => (o.obj as unknown as { behaviour?: number }).behaviour === 3)) firstAttack = f;
    }
    expect(lastPick).toBeGreaterThan(0);
    expect(firstAttack - lastPick).toBeGreaterThanOrEqual(360); // 390 at rank 0–1, 360 at rank 2 (@005ea674[2])
  });

  it('the first wave (event op 0x0F 1 2 3): only the nearest comes in to attack, the others wait (behaviour 5) further out; the next comes in once it is typed', () => {
    const s = loadScene(dir!, 1, 0, Infinity);
    const zombies = () => s.objects.map((o) => o.obj).filter((o): o is Zombie => o instanceof Zombie);
    let first: Zombie | undefined, maxAttackers = 0;
    for (let f = 0; f < 60 * 45 && !first; f++) {
      s.step();
      first = zombies().find((z) => z.behaviour === 3);
    }
    expect(first).toBeDefined();
    expect(s.world.attackCounts).toEqual([1, 2, 3]);
    for (let f = 0; f < 120; f++) s.step();
    const e = s.world.eye;
    const others = zombies().filter((z) => z !== first);
    expect(others.length).toBe(2);
    for (const z of others) {
      expect(z.behaviour).toBe(5); // wait: too far back in the queue for the near band (allowance 1)
      expect(Math.hypot(z.place.pos[0] - e[0], z.place.pos[2] - e[2])).toBeGreaterThan(30);
    }
    s.type(s.boxes.boxes.find((b) => b.owner === (first as unknown))!.word!);
    let next: Zombie | undefined;
    for (let f = 0; f < 60 * 20 && !next; f++) {
      s.step();
      const zs = zombies();
      maxAttackers = Math.max(maxAttackers, zs.filter((z) => z.behaviour === 3 || z.behaviour === 4).length);
      next = zs.find((z) => z !== first && z.behaviour === 3);
    }
    expect(next).toBeDefined(); // the queue moved up
    expect(maxAttackers).toBeLessThanOrEqual(1); // one attack slot for the player
    expect(s.hits.length).toBeGreaterThanOrEqual(1);
    for (const h of s.hits) expect([h.player, h.hit, h.damage]).toEqual([0, 1, 9]);
  });

  it('hits cost a life and lower the word rank by 2 (FUN_004846d0 / FUN_00451ff0); 0x5A frames of grace', () => {
    const s = loadScene(dir!, 1, 0, Infinity);
    const me = s.world.players![0]!;
    expect(me.lives).toBe(3); // @004f2ba0[2]
    const counted: { frame: number; rank: number }[] = [];
    let lastHits = 0, rankBefore = 0;
    for (let f = 0; f < 60 * 120 && me.lives > 0; f++) {
      rankBefore = s.world.words!.rank;
      s.step(); // nobody types: the zombies keep hitting
      if (me.hits > lastHits) {
        counted.push({ frame: f, rank: rankBefore });
        lastHits = me.hits;
      }
    }
    expect(counted.length).toBe(3); // three lives, then 0 (game over not ported)
    expect(me.lives).toBe(0);
    // after a hit the attack timer restarts (≥ 150 frames at any rank, FUN_004b1410(2)) before the next attack can start
    for (let i = 1; i < counted.length; i++) expect(counted[i]!.frame - counted[i - 1]!.frame).toBeGreaterThanOrEqual(150);
    // a second hit within the grace time does not count
    const t = loadScene(dir!, 1, 0, Infinity), p = t.world.players![0]!;
    expect([hurtPlayer(t.world, 0), hurtPlayer(t.world, 0), p.lives]).toEqual([true, false, 2]);
    for (let i = 0; i < 0x5a; i++) t.step();
    expect(hurtPlayer(t.world, 0)).toBe(true);
    // each counted hit: rank −2 on the next update (never below 0)
    expect(s.world.words!.rank).toBeLessThanOrEqual(Math.max(0, counted[0]!.rank - 2 * 3 + 2));
  });

  it('the fight ends when its enemies are dead (FUN_0040cda0), not before — last body sinks first (flag 0x800000)', () => {
    const s = loadScene(dir!, 1, 0, Infinity);
    let fightFrames = 0, words: string[] = [], over = -1, lastSunk = -1;
    let lastKilled: Zombie | undefined;
    for (let f = 0; f < 60 * 70 && over < 0; f++) {
      s.step();
      if (s.world.inFight) fightFrames++;
      const shown = s.boxes.boxes.filter((b) => b.shown);
      if (!words.length && shown.length === 3 && fightFrames > 60 * 20) {
        words = shown.map((b) => b.word!);
        lastKilled = shown[shown.length - 1]!.owner as unknown as Zombie; // its word is typed last
        s.type(words.join('')); // after 20 s of fighting: no hold ends it any more
      }
      const zs = s.objects.map((o) => o.obj).filter((o): o is Zombie => o instanceof Zombie);
      // the last one killed (flag 0x800000, the last enemy) keeps the fight going until its body has sunk and it is
      // dropped from the objects; bodies that started dying earlier may still be sinking
      if (lastKilled && lastSunk < 0 && !zs.includes(lastKilled)) lastSunk = f;
      if (s.player.log.some((e) => e.text.startsWith('fight over'))) over = f;
    }
    expect(fightFrames).toBeGreaterThan(60 * 20);
    expect(over).toBeGreaterThan(0);
    expect(lastSunk).toBeGreaterThan(0);
    expect(over - lastSunk).toBeGreaterThan(0); // not before the last body is gone …
    expect(over - lastSunk).toBeLessThanOrEqual(120); // … then the camera turns back to the path (FUN_0040ce90)
    expect([s.world.attackers, s.world.enemies]).toEqual([0, 0]);
  });

  it('typing the first wave: first key targets, letters hide, words kill — death motions, sink, enemies 3 → 0', () => {
    const s = loadScene(dir!, 1, 0, 60 * 40);
    let words: string[] = [];
    let partly = false;
    const deaths = new Set<number>();
    for (let f = 0; f < 60 * 45; f++) {
      s.step();
      const shown = s.boxes.boxes.filter((b) => b.shown);
      if (!words.length && shown.length === 3) {
        words = shown.map((b) => b.word!);
        expect(s.world.enemies).toBe(3);
        s.type(words[0]![0]!); // one key: target + first letter
      } else if (words.length && !partly) {
        partly = true;
        const b = s.boxes.boxes.find((x) => x.word === words[0])!;
        expect(b.targeted).toBe(true);
        expect(b.typed).toBe(1);
        expect(s.world.targets[0]).toBe(b.slot);
        s.type(words[0]!.slice(1) + words[1] + words[2]);
      }
      for (const o of s.objects) if (o.obj instanceof Zombie && o.obj.behaviour === 6) deaths.add(o.obj.rig.motion);
    }
    expect(words.length).toBe(3);
    expect(s.world.enemies).toBe(0);
    expect(s.world.targets[0]).toBe(-1);
    expect(s.objects.filter((o) => o.obj instanceof Zombie && !o.obj.dead).length).toBe(0);
    expect(s.boxes.boxes.length).toBe(0);
    for (const m of deaths) expect([0x412, 0x413, 0x414, 0x415, 0x416, 0x417, 0x418, 0x419]).toContain(m);
  });

  it('Esc (the exe key ")", CANCEL_KEY here) cancels the target: the word starts again and another zombie can be picked', () => {
    const s = loadScene(dir!, 1, 0, 60 * 40);
    let step = 0;
    let words: string[] = [];
    for (let f = 0; f < 60 * 35 && step < 4; f++) {
      s.step();
      const shown = s.boxes.boxes.filter((b) => b.shown);
      const box = (w: string) => s.boxes.boxes.find((b) => b.word === w)!;
      if (step === 0 && shown.length === 3) {
        words = shown.map((b) => b.word!);
        s.type(words[0]![0]!);
        step = 1;
      } else if (step === 1 && box(words[0]!).typed === 1) {
        s.key(CANCEL_KEY);
        step = 2;
      } else if (step === 2 && s.world.targets[0] === -1) {
        expect(box(words[0]!).typed).toBe(0);
        expect(box(words[0]!).targeted).toBe(false);
        s.type(words[1]![0]!);
        step = 3;
      } else if (step === 3 && s.world.targets[0] !== -1) {
        expect(s.world.targets[0]).toBe(box(words[1]!).slot);
        expect(box(words[1]!).typed).toBe(1);
        step = 4;
      }
    }
    expect(step).toBe(4);
  });

  it('third wave (block 1): one zombie, then op 0x44/0x31, two rise at camera times 265 / 304 in moving fight 6', () => {
    const s = loadScene(dir!, 1, 1, Infinity);
    let busy = 0;
    const rose: { t: number; fight?: number }[] = [];
    const spawned: number[] = [];
    const seen = new Set<Zombie>();
    for (let f = 0; f < 1300 && !s.player.done; f++) {
      s.step();
      if (busy > 0) busy--;
      if (s.world.inFight && s.world.targets[0] === -1 && !busy) {
        const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0);
        if (b) {
          s.type(b.word!);
          busy = b.word!.length + 2;
        }
      }
      for (const o of s.objects) {
        const z = o.obj;
        if (!(z instanceof Zombie) || z.skeleton !== 8 || seen.has(z)) continue;
        if (z.behaviour === 13 && !spawned.includes(f)) spawned.push(f);
        const box = s.boxes.boxes.find((b) => b.owner === z);
        if (z.behaviour === 13 && z.state === 1) expect(box?.shown ?? false).toBe(false); // lying: no word box
        if (z.behaviour === 13 && z.state === 2) {
          rose.push({ t: s.world.camTime, fight: s.player.shot?.fightKind });
          seen.add(z);
        }
      }
    }
    const ops = s.player.log.map((e) => e.text);
    const firstFightOver = s.player.log.find((e) => e.text.startsWith('fight ends') && e.frame > 400)!.frame;
    expect(Math.min(...spawned)).toBeGreaterThanOrEqual(firstFightOver); // spawned after the first zombie
    expect(rose.length).toBe(2);
    expect(rose[0]!.t).toBeGreaterThanOrEqual(265); // record cues: camera time 265 and 304
    expect(rose[0]!.t).toBeLessThanOrEqual(267);
    expect(rose[1]!.t).toBeGreaterThanOrEqual(304);
    expect(rose[1]!.t).toBeLessThanOrEqual(306);
    expect(rose.every((r) => r.fight === 6 && r.t >= 265)).toBe(true);
    expect(ops.some((t) => t.startsWith('camera path 52, time 306'))).toBe(true); // the stage moves on
  });

  /** Block 1 with a typing bot; `saveHer`: type the second civilian's zombie as soon as it shows. */
  const civilianRun = (saveHer: boolean) => {
    const s = loadScene(dir!, 1, 1, Infinity);
    let busy = 0;
    let killedAt = -1, firstAt = -1, secondKind = -1, herLog: string[] = [];
    let chased = false;
    for (let f = 0; f < 5200 && !s.player.done; f++) {
      s.step();
      if (busy > 0) busy--;
      if (s.world.inFight && s.world.targets[0] === -1 && !busy) {
        // ordinary zombies at once; a civilian's attacker once she is dead (or the second one's at once if saving)
        const b = s.boxes.boxes.find((x) => {
          if (!x.shown || x.typed !== 0) return false;
          const p = (x.owner as Zombie).parent as Civilian | undefined;
          return !p || (p.flags & 0x4000000) !== 0 || (saveHer && p.kind === 1);
        });
        if (b) {
          s.type(b.word!);
          busy = b.word!.length + 2;
        }
      }
      for (const o of s.objects) {
        if (o.obj instanceof Zombie && (o.obj as unknown as { behaviour: number }).behaviour === 0x22 && o.obj.place.pos[0] > -79) chased = true;
        if (!(o.obj instanceof Civilian)) continue;
        const c = o.obj;
        if (c.kind === 0) {
          if (firstAt < 0) firstAt = f;
          if (killedAt < 0 && c.log.includes('killed')) killedAt = f;
        } else {
          secondKind = c.kind;
          herLog = c.log;
        }
      }
    }
    return { s, firstAt, killedAt, secondKind, herLog, chased };
  };

  it('civilians (block 1): the first is killed by her zombie (behaviour 35, kill frame 64); the second dies if her zombie is not typed', () => {
    const { s, firstAt, killedAt, secondKind, herLog, chased } = civilianRun(false);
    expect(firstAt).toBeGreaterThan(0);
    expect(killedAt - firstAt).toBeGreaterThan(40); // the lunge reaches her on frame 64 of motion 0x33d
    expect(killedAt - firstAt).toBeLessThan(90);
    expect(secondKind).toBe(1);
    expect(chased).toBe(true); // behaviour 34: her zombie runs after her
    expect(herLog).toContain('segment 0x140100 passed over'); // FUN_00480860: her "if hit" script is kept …
    expect(herLog).toContain('killed'); // … so the grab kills her
    expect(s.player.log.some((e) => e.text === 'block 1 done → block 10')).toBe(true); // route 0
  });

  it('civilians (block 1): the second is saved when her zombie is typed in time — route 1 (block 9)', () => {
    const { s, herLog } = civilianRun(true);
    expect(herLog.some((l) => l.startsWith('rescued'))).toBe(true);
    expect(herLog).not.toContain('killed');
    expect(herLog).toContain('route 1');
    expect(s.player.log.some((e) => e.text === 'block 1 done → block 9')).toBe(true);
  });

  /** Block 9 (the man at the well) with a typing bot; `saveHim`: type his zombies too. */
  const manRun = (saveHim: boolean) => {
    const s = loadScene(dir!, 1, 9, Infinity);
    let busy = 0, log: string[] = [];
    const seen = { hidden: false, chased: false, paused: false, attackedPlayer: false };
    for (let f = 0; f < 1200 && !s.player.done; f++) {
      s.step();
      if (busy > 0) busy--;
      if (s.world.inFight && s.world.targets[0] === -1 && !busy) {
        const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && (saveHim || !(x.owner as Zombie).parent));
        if (b) {
          s.type(b.word!);
          busy = b.word!.length + 2;
        }
      }
      const c = s.objects.map((o) => o.obj).find((o): o is Civilian => o instanceof Civilian);
      if (!c) continue;
      log = c.log;
      for (const z of c.attackers as unknown as { behaviour: number; hidden: boolean }[]) {
        if (z.behaviour === 39 && z.hidden) seen.hidden = true;
        if (z.behaviour === 0x22) seen.chased = true;
        if (z.behaviour === 0x2d) seen.paused = true;
        if (z.behaviour === 3) seen.attackedPlayer = true;
      }
    }
    return { s, log, seen };
  };

  it('the man at the well (block 9): hidden zombies (39) released by his script into the chase (op 0x1A 34 2); killed if not typed — a short pause (45), then they come for the player', () => {
    const { s, log, seen } = manRun(false);
    expect(seen).toEqual({ hidden: true, chased: true, paused: true, attackedPlayer: true });
    expect(log).toContain('release 2 attacker(s) as behaviour 34');
    expect(log).toContain('killed');
    expect(s.player.flags[35]).toBe(1); // his "if hit" script sets the flag block 9 waits for
  });

  it('the man at the well (block 9): typed in time → rescued, route 1, block 9 goes on', () => {
    const { s, log } = manRun(true);
    expect(log.some((l) => l.startsWith('rescued'))).toBe(true);
    expect(log).not.toContain('killed');
    expect(s.player.log.some((e) => /^block 9 done/.test(e.text))).toBe(true);
  });

  /** Block 3 with a bot that types everything except the thrower; `typeAxes`: the thrown axes too. */
  const throwerRun = (typeAxes: boolean) => {
    const s = loadScene(dir!, 1, 3, Infinity);
    let busy = 0, thrower: Zombie | undefined, maxItems = 0, left = false;
    const axes = new Set<ThrownItem>(), words = new Set<string>();
    for (let f = 0, after = 0; f < 60 * 60 && after < 2; f++) {
      s.step();
      if (busy > 0) busy--;
      const objs = s.objects.map((o) => o.obj);
      if (left && !objs.some((o) => o instanceof ThrownItem)) after++; // the last axe is gone too
      thrower ??= objs.find((o): o is Zombie => o instanceof Zombie && o.behaviour === 33);
      const items = objs.filter((o): o is ThrownItem => o instanceof ThrownItem);
      items.forEach((i) => axes.add(i));
      maxItems = Math.max(maxItems, items.length);
      for (const b of s.boxes.boxes) if (b.shown && b.owner instanceof ThrownItem && b.word) words.add(b.word);
      if (s.world.inFight && s.world.targets[0] === -1 && !busy) {
        const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && x.owner !== thrower && (typeAxes || !(x.owner instanceof ThrownItem)));
        if (b) {
          s.type(b.word!);
          busy = b.word!.length + 2;
        }
      }
      if (thrower && !objs.includes(thrower)) left = true;
    }
    return { s, thrower, axes: [...axes], maxItems, words: [...words], left };
  };

  it('the thrower (behaviour 33, block 3): two axes, one at a time, each a one-letter word; untyped ones hit for 4; then it backs off and leaves', () => {
    const { s, thrower, axes, maxItems, words, left } = throwerRun(false);
    expect(thrower).toBeDefined();
    expect(axes.length).toBe(2);
    expect(maxItems).toBe(1); // the axe keeps the attack slot until it is gone
    expect(axes.every((a) => a.model === 0x271)).toBe(true);
    expect(words.length).toBeGreaterThan(0);
    for (const w of words) expect(w).toMatch(/^[A-Z]$/);
    expect(s.hits.filter((h) => h.damage === 4).length).toBe(2);
    expect(left).toBe(true); // backed off (behaviour 15, flag 0x20000000) and left the fight
  });

  it('the thrower: a typed axe breaks off — no hit, the attack slot is free again', () => {
    const { s, axes } = throwerRun(true);
    expect(axes.length).toBeGreaterThanOrEqual(1);
    expect(axes.every((a) => a.behaviour === 3)).toBe(true);
    expect(s.hits.filter((h) => h.damage === 4).length).toBe(0);
  });

  it('the thrower typed on its ledge falls (behaviour 9): a small pop, gravity, lands on the default floor (op 0x1A), sinks', () => {
    const s = loadScene(dir!, 1, 3, Infinity);
    let busy = 0, th: Zombie | undefined, top = -Infinity, fromY = 0, landed: number | undefined;
    for (let f = 0; f < 60 * 40 && landed === undefined; f++) {
      s.step();
      if (busy > 0) busy--;
      th ??= s.objects.map((o) => o.obj).find((o): o is Zombie => o instanceof Zombie && o.behaviour === 33);
      const thrown = th && (th as unknown as { rig: { modelOverride: Map<number, number> } }).rig.modelOverride.size > 0;
      if (s.world.inFight && s.world.targets[0] === -1 && !busy) {
        const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && !(x.owner instanceof ThrownItem) && (x.owner !== th || thrown));
        if (b) {
          s.type(b.word!);
          busy = b.word!.length + 2;
        }
      }
      if (th?.behaviour === 9) {
        if (top === -Infinity) fromY = th.place.pos[1];
        top = Math.max(top, th.place.pos[1]);
      }
      if (th?.behaviour === 7 && top > -Infinity) landed = th.place.pos[1];
    }
    expect(top).toBeGreaterThan(fromY); // knocked up a little …
    expect(top - fromY).toBeLessThan(6); // … not thrown into the air
    expect(landed).toBeCloseTo(s.player.defaultFloor, 1); // no collision meshes yet: the default floor
  });

  it('a bridge thrower typed (block 4, flag 0x1000000): death motion 0x432 over the railing, then falls into the canal (behaviour 12)', () => {
    const s = loadScene(dir!, 1, 4, Infinity);
    let busy = 0, th: Zombie | undefined, motion = 0, fromY = 0, landed: number | undefined;
    for (let f = 0; f < 60 * 60 && landed === undefined; f++) {
      s.step();
      if (busy > 0) busy--;
      th ??= s.objects.map((o) => o.obj).find((o): o is Zombie => o instanceof Zombie && o.behaviour === 33);
      const thrown = th && (th as unknown as { rig: { modelOverride: Map<number, number> } }).rig.modelOverride.size > 0;
      if (s.world.inFight && s.world.targets[0] === -1 && !busy) {
        const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && !(x.owner instanceof ThrownItem) && (x.owner !== th || thrown));
        if (b) {
          s.type(b.word!);
          busy = b.word!.length + 2;
        }
      }
      if (th?.behaviour === 12 && !motion) {
        motion = th.rig.motion;
        fromY = th.place.pos[1];
      }
      if (motion && th?.behaviour === 7) landed = th.place.pos[1];
    }
    expect(motion).toBe(0x432);
    expect(landed).toBeCloseTo(s.player.defaultFloor, 1); // the canal (block 3's default floor, carried on)
    expect(fromY - landed!).toBeGreaterThan(10);
  });

  it('block 6: the ledge zombie (37) throws its box at frame 15 of 295 and it kills the woman; then it walks off (38)', () => {
    const s = loadScene(dir!, 1, 6, Infinity);
    let thrownAt = -1, deadAt = -1, walkOff = false;
    for (let f = 0; f < 400; f++) {
      s.step();
      const os = s.objects.map((o) => o.obj);
      const it = os.find((o): o is HeldItem => o instanceof HeldItem);
      const civ = os.find((o): o is Civilian => o instanceof Civilian)!;
      if (it && it.state === 3 && thrownAt < 0) thrownAt = f;
      if (civ && civ.flags & 0x4000000 && deadAt < 0) deadAt = f;
      if (os.some((o) => o instanceof Zombie && o.behaviour === 38)) walkOff = true;
    }
    expect(thrownAt).toBeGreaterThan(150);
    expect(deadAt).toBeGreaterThan(thrownAt);
    expect(deadAt - thrownAt).toBeLessThan(10);
    expect(walkOff).toBe(true);
  });

  it('block 6: typed in time, the ledge zombie falls off (12) and drops the box; the woman lives, the route goes to block 11; the zombie she then releases (36) sets flag 34', () => {
    const s = loadScene(dir!, 1, 6, Infinity);
    let dropped = false, fell = false;
    for (let f = 0; f < 700; f++) {
      s.step();
      const os = s.objects.map((o) => o.obj);
      if (f === 140) {
        const b = s.boxes.boxes.find((x) => x.shown && x.owner instanceof Zombie && (x.owner as Zombie).behaviour === 37)!;
        s.type(b.word!);
      }
      if (os.some((o) => o instanceof HeldItem && o.state === 6)) dropped = true;
      if (os.some((o) => o instanceof Zombie && o.behaviour === 12)) fell = true;
      if (f === 300) expect((os.find((o) => o instanceof Civilian) as Civilian).flags & 0x4000000).toBe(0);
    }
    expect(dropped && fell).toBe(true);
    expect(s.player.log.some((e) => e.text === 'block 6 done → block 11')).toBe(true);
    expect(s.world.flags[34]).toBe(1);
  });

  it('block 4: the agile zombie (type 0x31) jumps onto a wall and leaps at the camera; three words kill it and the fight ends', () => {
    const s = loadScene(dir!, 1, 4, Infinity);
    const seen = new Set<number>();
    let hp: number[] = [], gone = false, spawned = false;
    for (let f = 0; f < 60 * 70 && !gone; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const a = s.objects.map((o) => o.obj).find((o): o is AgileZombie => o instanceof AgileZombie);
      if (a) {
        spawned = true;
        seen.add(a.behaviour);
        if (hp.at(-1) !== a.hp) hp.push(a.hp);
      } else if (spawned) gone = true;
    }
    expect(hp).toEqual([100, 65, 30, -5]);
    for (const b of [19, 7, 2, 4]) expect(seen.has(b)).toBe(true);
    expect(gone).toBe(true);
  });

  it('block 4: left alone, the agile zombie leaps at the camera and hits', () => {
    const s = loadScene(dir!, 1, 4, Infinity);
    const seen = new Set<number>();
    for (let f = 0; f < 60 * 70; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && !(b.owner instanceof AgileZombie) && f % 40 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const a = s.objects.map((o) => o.obj).find((o): o is AgileZombie => o instanceof AgileZombie);
      if (a) seen.add(a.behaviour);
    }
    expect(seen.has(9) || seen.has(13)).toBe(true);
    expect(seen.has(10)).toBe(true);
    expect(s.hits.length).toBeGreaterThan(0);
  });

  it('camera mode 0x60 (block 3 script 1): the held fight rests on path 57 at time 270, cleared by fight over', () => {
    const s = loadScene(dir!, 1, 3, Infinity);
    const inFight = new Set<string>();
    for (let f = 0; f < 600; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 20 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      if (s.world.inFight) inFight.add(`${s.world.camPath}@${s.world.camTime}`);
    }
    expect(inFight.has('57@270')).toBe(true);
    expect(s.player.fightBase).toBeUndefined();
  });

  it('out of lives: the continue countdown holds the script; Enter continues with full lives and rank − 1; letting it run out is game over', () => {
    const run = (enterAt: number) => {
      const s = loadScene(dir!, 1, 1, Infinity);
      const me = s.world.players![0]!;
      let contAt = -1, digits = new Set<number>(), logAt = 0;
      for (let f = 0; f < 60 * 60; f++) {
        const enter = contAt >= 0 && f === contAt + enterAt;
        s.step(enter);
        if (me.state === 'continue' && contAt < 0) {
          contAt = f;
          logAt = s.player.log.length;
        }
        if (me.state === 'continue') digits.add((me.countdown ?? 0) >> 12);
        if (me.state === 'over' || (contAt >= 0 && f > contAt + enterAt + 5)) break;
      }
      return { s, me, contAt, digits, held: s.player.log.length === logAt };
    };
    const over = run(10_000);
    expect(over.contAt).toBeGreaterThan(0);
    expect(over.me.state).toBe('over');
    expect([...over.digits].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(over.held).toBe(true);
    const cont = run(100);
    expect(cont.me.state).toBe('playing');
    expect(cont.me.lives).toBe(3);
  });

  it('the boss (block 14): six words end phase one (the body collapses), three more kill the daemon; then flag 3', () => {
    const s = loadScene(dir!, 1, 14, Infinity);
    const hp: number[] = [], wear: number[] = [], glow: number[] = [], smoke: number[] = [];
    let collapsed = false;
    for (let f = 0; f < 60 * 120 && s.world.flags[3] !== 1; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const os = s.objects.map((o) => o.obj);
      const d = os.find((o): o is BossDaemon => o instanceof BossDaemon);
      const body = os.find((o): o is BossBody => o instanceof BossBody);
      if (d && hp.at(-1) !== d.hp) hp.push(d.hp);
      if (body && body.behaviour >= 2) collapsed = true;
      if (d && body) wear[hp.length - 1] = body.wear; // (as it was at the end of each hp)
      if (body) glow[body.behaviour] = Math.max(glow[body.behaviour] ?? 0, body.glow);
      if (d && body) smoke[hp.length - 1] = body.draw().filter((i) => i.model === SMOKE_PUFF).length;
    }
    expect(hp).toEqual([300, 260, 220, 180, 140, 100, 90, 50, 10, -30]); // FUN_004b6c90: 40 a word with one player
    expect(collapsed).toBe(true);
    // the port's own: the armour wears with the hp, new at the start, wrecked as the body falls
    expect(wear.slice(0, 7).map((x) => x.toFixed(2))).toEqual(['0.00', '0.19', '0.38', '0.57', '0.76', '0.95', '1.00']);
    // hot in the cracks as he fights, flaring as he falls, out once he lies
    expect(glow[1]).toBeGreaterThan(0.9);
    expect(glow[2]).toBeGreaterThan(1.2);
    expect(glow[3]).toBe(0);
    // smoke once the cracks are open, never too much of it
    expect(smoke.slice(0, 3)).toEqual([0, 0, 0]);
    expect(smoke[5]).toBeGreaterThan(8);
    expect(Math.max(...smoke)).toBeLessThan(30);
    expect(s.world.flags[3]).toBe(1);
  });

  it("G's file (FUN_00425420): the book is fixed on the screen while the camera flies path 64", () => {
    const s = loadScene(dir!, 1, 14, Infinity);
    const at: number[][] = [], eyes: number[][] = [];
    for (let f = 0; f < 60 * 30 && at.length < 60; f++) {
      s.step();
      const book = s.objects.map((o) => o.obj).find((o): o is BossFile => o instanceof BossFile);
      const cover = book?.draw().find((d) => d.model === 0x81e);
      if (!cover) continue;
      // the cover's origin in the view this frame is drawn with
      at.push(transformPoint(mul(cover.world, s.world.view), [0, 0, 0]).slice(0, 3));
      eyes.push([...s.world.eye]);
    }
    expect(at.length).toBe(60);
    expect(Math.hypot(...eyes[0]!.map((v, k) => v - eyes.at(-1)![k]!))).toBeGreaterThan(1); // the camera moves
    for (const p of at) {
      expect(p[0]).toBeCloseTo(0.18, 4);
      expect(p[1]).toBeCloseTo(-0.07, 4);
      // −1, then −1.08 once it has turned to −0x4200 (pushed behind the pages)
      expect(Math.min(Math.abs(p[2]! + 1), Math.abs(p[2]! + 1.08))).toBeLessThan(1e-4);
    }
  });

  it('phase two: the second scroll (0xb89…) once, then "3, 2, 1" (0xb90 → 0xb8e, fading) and 0xb8d before each run', () => {
    const s = loadScene(dir!, 1, 14, Infinity);
    const seen: string[] = [];
    let cardFrames = 0, last = '';
    for (let f = 0; f < 60 * 120 && seen.filter((x) => x === 'b8d').length < 2; f++) {
      const d = s.objects.map((o) => o.obj).find((o): o is BossDaemon => o instanceof BossDaemon);
      const two = d && d.behaviour === 2;
      for (const b of s.boxes.boxes) if (!two && b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const w = s.world;
      if (w.bossCard !== undefined && w.bossCardBase === 0xb89) cardFrames++;
      const c = w.bossCount;
      const k = c ? c.id.toString(16) : '';
      if (k && k !== last) {
        seen.push(k);
        expect(c!.alpha).toBe(1); // each sprite starts solid and fades
      }
      last = k;
    }
    expect(cardFrames).toBe(0xb3);
    expect(seen).toEqual(['b90', 'b8f', 'b8e', 'b8d', 'b90', 'b8f', 'b8e', 'b8d']);
  });

  it('block 13: the woman holds a random item (op 0x15 → 0x14) and walks up facing the camera and hands it over with its caption (FUN_00483380)', () => {
    const s = loadScene(dir!, 1, 13, Infinity, true); // on into block 14: the caption outlasts the block
    const models = [0x10db, 0x10c4, 0x10e1];
    let held = 0, heldFrames = 0, caption: number | undefined, captionFrames = 0;
    for (let f = 0; f < 600; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 20 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const civ = s.objects.map((o) => o.obj).find((o): o is Civilian => o instanceof Civilian);
      const m = civ?.draw().find((d) => models.includes(d.model ?? -1));
      if (m) {
        held = m.model!;
        heldFrames++;
        expect(caption).toBeUndefined(); // still in her hand
      }
      if (s.world.giftCaption) {
        caption = s.world.giftCaption.id;
        if (captionFrames++ === 0 && civ) {
          // op 5 (−1, 18.0 as a float): she has walked up to the player and faces the camera
          const p = civ.place.pos, e = s.world.eye;
          const toward = Math.round((Math.atan2(p[0] - e[0], p[2] - e[2]) * 0x8000) / Math.PI);
          expect(Math.abs((((civ.place.angles[1] - toward) % 0x10000) + 0x18000) % 0x10000 - 0x8000)).toBeLessThan(0x100);
          expect(Math.hypot(p[0] - e[0], p[2] - e[2])).toBeLessThan(19);
        }
      }
    }
    expect(heldFrames).toBeGreaterThan(0);
    expect(caption).toBe({ 0x10db: 0x62f, 0x10c4: 0x631, 0x10e1: 0x635 }[held]);
    expect(captionFrames).toBe(0x96);
  });

  it('a civilian\'s life item (record @00512ac8, FUN_004832e0): +1 life and the "Life +1" window; none at 5 lives', () => {
    const s = loadScene(dir!, 1, 13, Infinity);
    const w = s.world, pe = w.pe!, me = w.players![0]!;
    const pushed: number[][] = [];
    const msgs = w.itemMessages!;
    const push = msgs.push.bind(msgs);
    msgs.push = (item: number, y = 0, extra?: number) => {
      pushed.push([item, y, extra ?? -1]);
      push(item, y, extra);
    };
    for (const lives of [3, 5]) {
      me.lives = lives;
      const h = new HeldItems();
      h.attach(0x00512ac8, 0x800000);
      const held = h.step(w, pe, [undefined, undefined, undefined, undefined, undefined, { matrix: identity() }], 0);
      expect(held.items[0]?.model).toBe(0x1100); // the LIFE box in her hand (joint 5)
      const r = h.step(w, pe, [], 0x940100);
      expect(r.segFlags).toBe(0x140100); // the mask is cleared
    }
    expect(me.lives).toBe(5);
    expect(pushed).toEqual([[1, 0, 0xbe9]]); // only the first: at 5 lives none was added
  });

  it('death effects (FUN_00445ad0 at the death motion\'s frames): dust when dry, a splash while it rains', () => {
    const seen: string[] = [];
    for (const block of [1, 3]) {
      const s = loadScene(dir!, 1, block, Infinity);
      for (let f = 0; f < 60 * 45 && !s.player.done; f++) {
        for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 20 === 0) {
          s.type(b.word);
          break;
        }
        s.step();
        for (const o of s.objects) {
          if (!(o.obj instanceof GroundEffect)) continue;
          const m = o.obj.draw()[0]?.model; // its first frame: the effect was made this frame
          if (m === 0x94) seen.push(`dust rain=${s.world.rain ?? 0}`);
          if (m === 0x1384) seen.push(`wet rain=${s.world.rain ?? 0}`);
        }
      }
    }
    expect(new Set(seen)).toEqual(new Set(['dust rain=0', 'wet rain=1']));
  });

  it('block 3: a shot barrel of the stack puffs (FUN_00458980: 0x936… at the cursor, the barrel\'s depth, facing the camera)', () => {
    const s = loadScene(dir!, 1, 3, Infinity, true);
    let puffs = 0, fired = false;
    for (let f = 0; f < 3000 && !puffs; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      const barrels = s.objects.map((o) => o.obj).filter((o): o is StackedBarrel => o instanceof StackedBarrel);
      if (barrels.length === 4 && !fired) {
        // a real shot (FUN_0040ed70 next frame) at a barrel's centre, once it is on the screen
        for (const b of barrels) {
          const v = b.anchor; // its shot target (view space); a barrel with a word box only takes its word
          if (!v || b.wordFlags !== 0) continue;
          const c = cursorAt(v, s.world.projScale);
          if (!fired && v[2]! < -5 && v[2]! > -60 && Math.abs(c.x) < 300 && Math.abs(c.y) < 220) {
            (s.world.shots ??= []).push({ player: 0, x: c.x, y: c.y });
            fired = true;
          }
        }
      }
      s.step();
      for (const o of s.objects) {
        if (!(o.obj instanceof PropDebris)) continue;
        const d = o.obj.draw()[0];
        if (d?.model !== 0x936) continue;
        puffs++;
        const v = transformPoint(s.world.view, [d.world[12]!, d.world[13]!, d.world[14]!]);
        const c = s.world.cursors![0]!;
        expect(Math.abs(-(s.world.projScale * v[0]!) / v[2]! - c.x)).toBeLessThan(1); // where the cursor was
        expect(Math.abs(-(s.world.projScale * v[1]!) / v[2]! - c.y)).toBeLessThan(1);
      }
    }
    expect(fired).toBe(true);
    expect(puffs).toBe(1);
  });

  it('block 3: a typed water creature flashes (FUN_0041e0a0) and leaves a splash on the water (FUN_0042bf90)', () => {
    const s = loadScene(dir!, 1, 3, Infinity, true);
    let flashes = 0, splashes = 0, eelDeaths = 0;
    const seen = new Set<unknown>();
    for (let f = 0; f < 3000 && !splashes; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 20 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      for (const o of s.objects) {
        if (seen.has(o.obj)) continue;
        if (o.obj instanceof ViewFlash) flashes++;
        else if (o.obj instanceof WaterSplash) {
          splashes++;
          // on the water: the default floor + its index · 0.01
          const y = o.obj.draw()[0]?.world[13] ?? s.world.defaultFloor;
          expect(Math.abs(y! - (s.world.defaultFloor ?? 0))).toBeLessThan(0.05);
        } else if (o.obj instanceof Eel && (o.obj as unknown as { dying: boolean }).dying) eelDeaths++;
        else continue;
        seen.add(o.obj);
      }
    }
    expect(eelDeaths).toBeGreaterThan(0);
    expect(splashes).toBeGreaterThan(0);
    expect(flashes).toBeGreaterThanOrEqual(splashes);
  });

  it('light set 1, the characters\' light (ops 0x19 / 0x24 / 0x27): white 0.7 from the start; block 1 lights from above; after the boss (block 14) it warms, then fades out', () => {
    const one = loadScene(dir!, 1, 1, Infinity);
    expect(one.player.light1).toMatchObject({ color: [1, 1, 1], intensity: 0.7 });
    const pitches = new Set<number>();
    for (let f = 0; f < 600; f++) {
      one.step();
      pitches.add(one.player.light1.pitch);
    }
    expect(pitches.has(0xc000)).toBe(true);
    const boss = loadScene(dir!, 1, 14, Infinity);
    const reds: number[] = [];
    for (let f = 0; f < 60 * 150 && !boss.player.done; f++) {
      for (const b of boss.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        boss.type(b.word);
        break;
      }
      boss.step();
      reds.push(boss.player.light1.color[0]);
    }
    expect(reds.some((r) => Math.abs(r - 0.8) < 1e-6)).toBe(true); // 0x24 sub 6: 0.8
    expect(reds.at(-1)).toBe(0); // 0x27 faded it out
  });

  it('the boss body lands in its intro: a wave (FUN_0048b900, model 0x187c on camera path 0x169) and the screen shake', () => {
    const s = loadScene(dir!, 1, 14, Infinity);
    const alphas: number[] = [];
    let wave: BossLandWave | undefined, at = -1;
    for (let f = 0; f < 1300 && !(wave && wave.dead); f++) {
      s.step();
      wave ??= s.objects.map((o) => o.obj).find((o): o is BossLandWave => o instanceof BossLandWave);
      if (wave && at < 0) at = s.world.frame;
      const d = wave?.draw()[0];
      if (d) {
        expect(d.model).toBe(0x187c);
        alphas.push(d.alpha!);
      }
    }
    expect(at).toBeGreaterThan(0);
    expect(alphas.length).toBe(0x50);
    expect(alphas[0]!).toBeGreaterThan(alphas.at(-1)!); // fades
  });

  it('statistics during play (core/stats.ts): keys and correct keys, word points by rank, the rescue; the result value', () => {
    const s = loadScene(dir!, 1, 1, Infinity);
    let wrong = 0;
    for (let f = 0; f < 60 * 50 && !s.player.done; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 20 === 0) {
        if (wrong < 3 && b.word.length > 2) {
          // a wrong key once the word is the target (FUN_004b32f0 counts it; before a target nothing does)
          s.type(b.word[0]! + '#' + b.word.slice(1));
          wrong++;
        } else s.type(b.word);
        break;
      }
      s.step();
    }
    const st = statsOf(s.world, 0);
    expect(st.keys).toBeGreaterThan(st.correct);
    expect(st.keys - st.correct).toBeLessThanOrEqual(3);
    expect(st.points[0]).toBeGreaterThan(0); // word points
    expect(st.counts[0]).toBeGreaterThan(0); // ranked words
    expect(s.world.rescues).toBe(1); // the woman saved
    const v = resultValue(st, s.world.rescues ?? 0);
    expect(v).toBeGreaterThan(150);
    expect(v).toBeLessThanOrEqual(9999);
  });

  it('the results screen after the boss (type 0x61 → FUN_00492a60): rows, the result and the place, the name entry, then the end', () => {
    const s = loadScene(dir!, 1, 14, Infinity);
    const saved = new Map<number, ResultHistory>();
    s.world.resultHistory = { load: (st) => saved.get(st), save: (st, h) => void saved.set(st, structuredClone(h)) };
    const tables = new Map<number, HighScore[]>();
    s.world.highScores = { load: (st) => tables.get(st), save: (st, l) => void tables.set(st, l) };
    let results: Results | undefined, sawResult = false, sawPlace = false, ended = false, entryFrames = 0, typed = false;
    const script = ['k', 'i', 'm', 'Enter', 'ArrowUp', 'Enter'];
    for (let f = 0; f < 60 * 200 && !ended; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      // the name entry: one key every 10 frames (raw, as the web app sends them during the entry)
      let enter = false;
      if (s.world.results?.entry) {
        entryFrames++;
        if (entryFrames % 10 === 0 && script.length) {
          const k = script.shift()!;
          if (k === 'Enter') enter = true;
          else s.stepper.keys.push(k);
          typed = true;
        }
      }
      s.step(enter);
      if (!results) {
        results = s.objects.map((o) => o.obj).find((o): o is Results => o instanceof Results);
        // the stage's end (block 14): light and fog faded out together (FUN_00450be0 entry 5 — the fog colour to 0
        // over 30 frames); a red fog left on would show the stage as a red silhouette
        if (results) {
          expect(s.player.light.color).toEqual([0, 0, 0]);
          expect(s.player.light.fogColor).toEqual([0, 0, 0]);
        }
      }
      const v = s.world.results;
      if (v) {
        const shown = (e: number) => v.layout.elements[e]!.shown;
        if (shown(0x8e) && v.digits[0x97]) sawResult = true; // the result's last digit
        if (shown(0xbb)) sawPlace = true;
      }
      if (results?.dead) ended = true;
    }
    expect(results).toBeDefined();
    expect(results!.value).toBeGreaterThan(0);
    expect(results!.place).toBeGreaterThanOrEqual(1);
    expect(sawResult).toBe(true);
    expect(sawPlace).toBe(true);
    expect(ended).toBe(true);
    expect(s.world.enemies).toBe(0);
    expect(saved.get(0)!.count).toBe(51); // seeded with 50, plus this one
    // an empty top 10: the entry came up, and the name went in first
    expect(typed).toBe(true);
    expect(script).toEqual([]);
    expect(tables.get(0)?.[0]).toEqual({ score: results!.value, name: 'kim' });
    expect(tables.get(0)).toHaveLength(10);
  });

  it('results: a score below the whole top 10 → no name entry', () => {
    const s = loadScene(dir!, 1, 14, Infinity);
    s.world.resultHistory = { load: () => undefined, save: () => {} };
    const full: HighScore[] = Array.from({ length: 10 }, () => ({ score: 9999, name: 'TOP' }));
    s.world.highScores = { load: () => full, save: () => { throw new Error('no entry expected'); } };
    let results: Results | undefined, entry = false;
    for (let f = 0; f < 60 * 200 && !results?.dead; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      results ??= s.objects.map((o) => o.obj).find((o): o is Results => o instanceof Results);
      if (s.world.results?.entry) entry = true;
    }
    expect(results?.dead).toBe(true);
    expect(entry).toBe(false);
  });

  it("Zeal's death: the camera circles him (FUN_004b5f60) even while fight_over(3) holds the camera; his wings stay still", () => {
    const s = loadScene(dir!, 1, 14, Infinity, true);
    const eyes: number[][] = [];
    let held = false, prev: readonly number[] | undefined;
    const wingFrames = new Set<number>();
    for (let f = 0; f < 60 * 150; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const d = s.objects.map((o) => o.obj).find((o): o is BossDaemon => o instanceof BossDaemon);
      if (d?.dead) break;
      // the camera shows last frame's override (objects run after the camera)
      if (d?.behaviour === 3) wingFrames.add(d.wings.counter); // FUN_004b6d70: hp < 1 → the wings stay still
      if (d?.behaviour === 3 && prev) {
        held ||= !!s.player.cameraHeld;
        eyes.push([...s.world.eye]);
        expect(s.world.eye.map((v) => Math.round(v * 100))).toEqual(prev.map((v) => Math.round(v * 100)));
      }
      prev = s.world.cameraOverride ? [...s.world.cameraOverride.eye] : undefined;
    }
    expect(held).toBe(true);
    expect(wingFrames.size).toBe(1);
    expect(eyes.length).toBeGreaterThan(250);
    const first = eyes[10]!, last = eyes[eyes.length - 1]!;
    expect(Math.hypot(first[0]! - last[0]!, first[2]! - last[2]!)).toBeGreaterThan(3); // it moved round him (8 units a frame: ~13° over the 300 frames)
  });

  it('block 11 → 14: no camera snap — the fight ends at its base, fight_over(3) holds the camera (FUN_0040cb40)', () => {
    const s = loadScene(dir!, 1, 11, Infinity, true);
    let prevYaw: number | undefined, prevEye: number[] | undefined, prevPath = -1, worst = 0, move = 0, reached = false;
    for (let f = 0; f < 60 * 12 && !(reached && s.world.camTime > 200); f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 20 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const yaw = s.world.camYaw & 0xffff, e = [...s.world.eye];
      if (s.player.block === 14) reached = true;
      if (prevYaw !== undefined && prevEye && s.world.camPath === 63 && prevPath === 63) {
        worst = Math.max(worst, Math.abs(((yaw - prevYaw + 0x18000) % 0x10000) - 0x8000));
        move = Math.max(move, Math.hypot(e[0]! - prevEye[0]!, e[1]! - prevEye[1]!, e[2]! - prevEye[2]!));
      }
      prevYaw = yaw;
      prevEye = e;
      prevPath = s.world.camPath;
    }
    expect(reached).toBe(true);
    expect(worst).toBeLessThan(0x200); // the path turns ~0x25 a frame; the snaps were ~0xf66
    expect(move).toBeLessThan(3);
  });

  it('the boss left alone: the body walks up and swings (4 a hit), the daemon swoops meanwhile', () => {
    const s = loadScene(dir!, 1, 14, Infinity);
    let swoop = false;
    for (let f = 0; f < 60 * 50; f++) {
      s.step();
      const d = s.objects.map((o) => o.obj).find((o): o is BossDaemon => o instanceof BossDaemon);
      if (d && d.body.motion === 1100) swoop = true;
    }
    expect(s.hits.some((h) => h.damage === 4)).toBe(true);
    expect(swoop).toBe(true);
  });

  it('block 4 challenge (op 0x60): 10 zombies, one every 90 frames while under 2 attack; all killed → clear; the script waits for it (op 0x63)', () => {
    const s = loadScene(dir!, 1, 4, Infinity);
    const zs = new Set<unknown>();
    let clear = false, onAt = -1, offAt = -1, livesAtClear = 0, rankAtClear = -1;
    for (let f = 0; f < 60 * 50; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 25 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      if (s.player.challengeOn && onAt < 0) onAt = f;
      if (onAt >= 0 && !s.player.challengeOn && offAt < 0) offAt = f;
      if (onAt >= 0 && offAt < 0) for (const o of s.objects) if (o.obj instanceof Zombie) zs.add(o.obj);
      if (s.world.challengeHud?.result === 'clear' && !clear) {
        clear = true;
        livesAtClear = s.world.players![0]!.lives;
        rankAtClear = s.world.words!.rank;
      }
    }
    expect(onAt).toBeGreaterThan(0);
    expect(clear).toBe(true);
    // the clear bonus (FUN_00467570 at frame 0x3c of the clear): a life, rank −6 or score — something changed or score
    const it = s.world.items;
    expect(it?.savedRank).toBe(rankAtClear);
    void livesAtClear;
    expect(zs.size).toBeGreaterThanOrEqual(10);
    expect(s.player.log.some((e) => e.text === 'flag 26 = 1')).toBe(true);
    const waitEnd = s.player.log.find((e) => e.frame > offAt && e.text.startsWith('wait until at most 0 enemies'));
    expect(waitEnd).toBeDefined();
  });

  it('one-key owners (word flag 0x10) at low rank get "F" / "J" about half the time (FUN_004b1f80 @0058eed0)', () => {
    const s = loadScene(dir!, 1, 1, Infinity);
    const d = s.world.words!;
    const got = new Map<string, number>();
    for (let i = 0; i < 400; i++) {
      const p = d.pick(0, 0x10, 0, i);
      if (p) got.set(p.entry.text, (got.get(p.entry.text) ?? 0) + 1);
      d.release(0);
    }
    const fj = (got.get('F') ?? 0) + (got.get('J') ?? 0);
    expect(fj).toBeGreaterThan(120);
    expect(fj).toBeLessThan(280);
    expect([...got.keys()].every((k) => k.length === 1)).toBe(true);
  });

  it('block 4 challenge: a hit on the player fails it at once (FUN_004846d0 clears DAT_0087b95c)', () => {
    const s = loadScene(dir!, 1, 4, Infinity);
    let onAt = -1, hitAt = -1, overAt = -1;
    for (let f = 0; f < 60 * 60 && overAt < 0; f++) {
      if (onAt < 0) for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 25 === 0) {
        s.type(b.word); // typed until the challenge starts, then left alone
        break;
      }
      const hits = s.world.players![0]!.hits;
      s.step();
      if (s.player.challengeOn && onAt < 0) onAt = f;
      if (onAt >= 0 && hitAt < 0 && s.world.players![0]!.hits > hits) hitAt = f;
      if (s.world.challengeHud?.result === 'time over') overAt = f;
    }
    expect(onAt).toBeGreaterThan(0);
    expect(hitAt).toBeGreaterThan(onAt);
    expect(overAt - hitAt).toBeLessThanOrEqual(2);
    expect(overAt - onAt).toBeLessThan(30 * 60);
  });

  it('block 3: the eels\' seam vertices stay next to their segments (row-vector matrices: neighbour · inverse(own))', () => {
    const s = loadScene(dir!, 1, 3, Infinity);
    let worst = 0, n = 0;
    for (let f = 0; f < 1400; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 90 === 0 && !(b.owner instanceof Eel)) {
        s.type(b.word);
        break;
      }
      s.step();
      for (const o of s.objects) if (o.obj instanceof Eel)
        for (const it of (o.obj as unknown as { items?: { patch?: { pos: number[] }[] }[] }).items ?? [])
          for (const p of it.patch ?? []) {
            worst = Math.max(worst, Math.hypot(...p.pos));
            n++;
          }
    }
    expect(n).toBeGreaterThan(0);
    expect(worst).toBeLessThan(8);
  });

  it('block 4: op 0x62 shows the mission card — "MISSION" letter by letter, the instruction image held 120 frames, then gone', () => {
    const s = loadScene(dir!, 1, 4, Infinity);
    let first = -1, full = -1, gone = -1, maxLetters = 0;
    for (let f = 0; f < 900 && gone < 0; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 25 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const mc = s.world.missionCard;
      if (mc && first < 0) first = f;
      if (mc) maxLetters = Math.max(maxLetters, mc.letters.length);
      if (mc && mc.imageAlpha >= 1 && full < 0) full = f;
      if (first >= 0 && !mc && gone < 0) gone = f;
    }
    expect(first).toBeGreaterThan(0);
    expect(maxLetters).toBe(7);
    expect(s.world.pe!.i16(0x0058cdec)).toBe(0xb72);
    expect(full - first).toBeGreaterThan(20 + 60);
    expect(gone - full).toBeGreaterThanOrEqual(120);
  });

  it('block 4 challenge timed out: keys ignored from TIME OVER, then the words left finish by themselves (FUN_004b27e0)', () => {
    const s = loadScene(dir!, 1, 4, Infinity);
    let overAt = -1, aliveAtOver = 0, typedDuringLock = false, endAt = -1;
    for (let f = 0; f < 60 * 60 && endAt < 0; f++) {
      const r = s.world.challengeHud?.result;
      if (r === undefined) {
        // slow typing: the time runs out with zombies still up
        for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 240 === 0) {
          s.type(b.word);
          break;
        }
      } else if (overAt < 0) {
        overAt = f;
        aliveAtOver = s.boxes.boxes.filter((b) => b.shown && b.word).length;
        const b = s.boxes.boxes.find((x) => x.shown && x.word);
        if (b) {
          s.type(b.word!.slice(0, 1));
          s.step();
          typedDuringLock = s.boxes.boxes.some((x) => x.typed > 0 && x.finish === 0); // (a word finished just before is in its finish)
          continue;
        }
      }
      s.step();
      if (overAt >= 0 && !s.world.challengeHud && endAt < 0) endAt = f;
    }
    expect(overAt).toBeGreaterThan(0);
    expect(s.world.challengeHud).toBeUndefined();
    expect(typedDuringLock).toBe(false);
    expect(aliveAtOver).toBeGreaterThan(0);
    // all killed by the auto-finish, the lock gone
    expect(s.objects.filter((o) => o.obj instanceof Zombie && !o.obj.dead && o.obj.hp > 0).length).toBe(0);
    expect(s.world.typingFlags ?? 0).toBe(0);
    expect(endAt - overAt).toBeGreaterThanOrEqual(0xb4 + 0x3c); // the HUD shows a frame after the state change
  });

  it('block 6 → 11: the man by the bins goes past command 0x2B, thanks the player and the story goes on', () => {
    const s = loadScene(dir!, 1, 6, Infinity, true);
    let thanked = false;
    for (let f = 0; f < 1200 && s.player.block !== 14; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 20 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const c = s.objects.map((o) => o.obj).find((o): o is Civilian => o instanceof Civilian);
      if (c?.log.some((l) => l.startsWith('say 23'))) thanked = true;
    }
    expect(thanked).toBe(true);
    expect(s.player.block).toBe(14);
  });

  it('block 10 (the woman died): camera_release 1 lets the second moving fight start at once; the block goes on to block 3', () => {
    const s = loadScene(dir!, 1, 10, Infinity, true);
    for (let f = 0; f < 60 * 25 && s.player.block === 10; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
    }
    expect(s.player.block).toBe(3);
  });

  it('the first civilian never jumps across (motion start with root motion off: the blend starts at the new root)', () => {
    const s = loadScene(dir!, 1, 1, Infinity);
    let prev: number[] | undefined, worst = 0, seen416 = false;
    for (let f = 0; f < 2800; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const c = s.objects.map((o) => o.obj).find((o): o is Civilian => o instanceof Civilian && o.kind === 0);
      if (!c) continue;
      if (c.rig.motion === 416) seen416 = true;
      const r = c.rig.rootPosition();
      if (prev) worst = Math.max(worst, Math.hypot(r[0] - prev[0]!, r[2] - prev[2]!));
      prev = r;
    }
    expect(seen416).toBe(true);
    expect(worst).toBeLessThan(1.5);
  });

  it('block 0: the letterbox slides away for play (mode 1 → 2 over 40 frames) and dead zombies leave green pools that fade', () => {
    const s = loadScene(dir!, 1, 0, Infinity, true);
    const modes: number[] = [];
    let slide = -1, pools = 0, faded = false;
    const seen = new Set<unknown>();
    for (let f = 0; f < 2000; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      const h = s.world.hud!;
      if (modes.at(-1) !== h.mode) modes.push(h.mode);
      if (h.mode === 1 && slide < 0) slide = f;
      if (h.mode === 2 && slide >= 0 && slide < 1e6) {
        expect(f - slide).toBe(0x28);
        expect(h.bars).toBe(0);
        slide = 1e6;
      }
      for (const o of s.objects) if (o.obj instanceof BloodPool && !seen.has(o.obj)) {
        seen.add(o.obj);
        pools++;
      }
      for (const o of s.objects) if (o.obj instanceof BloodPool && o.obj.draw().some((d) => d.alpha !== undefined && d.alpha < 0.5)) faded = true;
    }
    expect(modes[0]).toBe(4);
    expect(modes).toContain(2);
    expect(pools).toBeGreaterThan(2);
    expect(faded).toBe(true);
  });

  it('doors have their own collision meshes (FUN_0040fc70): segments stop at them, and a shot at the block 3 door swings it', () => {
    const s = loadScene(dir!, 1, 3, Infinity, true);
    let door: Door | undefined;
    for (let f = 0; f < 700 && !door; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      door = s.objects.map((o) => o.obj).find((o): o is Door => o instanceof Door && !!o.collision);
    }
    expect(door).toBeDefined();
    // a segment through the leaf (door space: x 0…13, y −14…9, z 0…−0.5), stops on it
    const M = door!.collision!.matrix, at = (v: [number, number, number]) => transformPoint(M, v) as [number, number, number];
    const hit = s.world.segment!(at([7, -2, 5]), at([7, -2, -5]));
    expect(hit?.owner).toBe(door);
    // a shot whose ray (from the eye) meets the door's middle gives it the hit, and it swings
    const mid = transformPoint(s.world.view, at([7, -2, 0]));
    const eyeHit = s.world.segment!(s.world.eye, at([7, -2, 0]));
    expect(mid[2] < 0 && (!eyeHit || eyeHit.owner === door)).toBe(true);
    {
      const shot = { player: 0, ...cursorAt(mid, s.world.projScale) };
      expect(resolveShot(shot, [], s.world, () => false)).toBe(door);
      const yaw0 = door!.angles[1];
      s.step();
      s.step();
      expect(door!.angles[1]).not.toBe(yaw0);
    }
  });

  it('block 3: only the stacked barrel holding an item gets a word box (the empty ones showed words in fights)', () => {
    const s = loadScene(dir!, 1, 3, Infinity);
    let checked = false;
    for (let f = 0; f < 1500; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 40 === 0 && !(b.owner instanceof StackedBarrel)) {
        s.type(b.word);
        break;
      }
      s.step();
      const barrels = s.objects.map((o) => o.obj).filter((o): o is StackedBarrel => o instanceof StackedBarrel);
      if (barrels.length === 4 && !checked) {
        checked = true;
        expect(barrels.filter((b) => b.wordFlags !== 0).length).toBe(1);
        expect(s.boxes.boxes.filter((b) => b.owner instanceof StackedBarrel).length).toBe(1);
      }
      expect(s.boxes.boxes.some((b) => b.owner instanceof StackedBarrel && b.owner.wordFlags === 0)).toBe(false);
    }
    expect(checked).toBe(true);
  });

  it('block 9 branches by her fate: killed → block 2 ("There was nothing we could do"), saved → block 7 (the route resets at each script, FUN_0044ec10)', () => {
    const next = (spare: boolean) => {
      const s = loadScene(dir!, 1, 9, Infinity, true);
      let c: Civilian | undefined;
      for (let f = 0; f < 4000 && s.player.block === 9; f++) {
        const protect = !spare && c && !(c.flags & 0x4000000) ? (c as unknown as { attackers: unknown[] }).attackers : [];
        for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0 && !protect.includes(b.owner)) {
          s.type(b.word);
          break;
        }
        s.step();
        for (const o of s.objects) if (o.obj instanceof Civilian) c = o.obj;
      }
      return s.player.block;
    };
    expect(next(false)).toBe(2);
    expect(next(true)).toBe(7);
  });

  it('a debug start at block 1 carries block 0\'s props over: the library doors, the parked car, the scenery', () => {
    const s = loadScene(dir!, 1, 1, Infinity, true);
    s.step();
    const at = (o: unknown) => ((o as { place?: { pos: number[] }; pos?: number[] }).place?.pos ?? (o as { pos?: number[] }).pos ?? []).map((v) => Math.round(v)).join(',');
    const doors = s.objects.filter((o) => o.type === 0x44).map((o) => at(o.obj)).sort();
    expect(doors).toEqual(['-10,36,61', '10,36,61']);
    const car = s.objects.find((o) => o.type === 0x26);
    expect(car && at(car.obj)).toBe('-64,0,137');
    expect(s.objects.filter((o) => o.type === 0x41).length).toBe(2);
  });

  it('block 1, the woman saved: camera_release 2 runs the stored path and mode 0x60 and starts fight 6 at once; no sudden turn before her line', () => {
    const s = loadScene(dir!, 1, 1, Infinity, true);
    let fight6At = -1, lastYaw = -1, worst = 0, sayAt = -1, gap = -1;
    for (let f = 0; f < 3300; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      if (fight6At < 0) {
        const rel = s.player.log.find((e) => e.text === 'after the fight: path 55 366–433');
        const f6 = rel && s.player.log.find((e) => e.frame >= rel.frame && e.text.startsWith('fight 6'));
        if (rel && f6) {
          fight6At = f;
          gap = f6.frame - rel.frame;
        }
      }
      if (sayAt < 0 && s.player.log.some((e) => /Please, help him/.test(e.text))) sayAt = f;
      const yaw = s.world.camYaw & 0xffff;
      if (fight6At >= 0 && lastYaw >= 0 && (sayAt < 0 || f < sayAt + 60)) worst = Math.max(worst, Math.abs((((yaw - lastYaw + 0x8000) & 0xffff) - 0x8000)));
      lastYaw = yaw;
    }
    expect(fight6At).toBeGreaterThan(2900);
    expect(gap).toBe(0); // the release starts fight 6 in the same frame (camera time 360), not after the fight
    expect(sayAt).toBeGreaterThan(fight6At);
    expect(worst).toBeLessThan(400); // no cut (a few degrees a frame at most)
  });

  it('block 1: the item urn gets a word while op 0x66 allows it, breaks when typed and its random item comes out', () => {
    const s = loadScene(dir!, 1, 1, Infinity, true);
    let shownAt = -1, brokeAt = -1, urn: Breakable | undefined;
    for (let f = 0; f < 3000; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      urn ??= s.objects.map((o) => o.obj).find((o): o is Breakable => o instanceof Breakable && o.group > 0);
      if (urn && shownAt < 0 && s.boxes.boxes.some((b) => b.owner === urn && b.shown)) shownAt = f;
      if (urn && brokeAt < 0 && urn.frame > 0) brokeAt = f;
    }
    expect(urn?.sub).toBe(6); // prop type 20, motion 515
    expect([8, 5]).toContain(urn?.group); // item 16 → @005b80b4[0][0] = [8, 5, 5] (weights 30/40/30 with 3 lives)
    expect(shownAt).toBeGreaterThan(2800); // op 0x66 1 in script 8
    expect(brokeAt).toBeGreaterThan(shownAt);
    if (urn?.group === 8) {
      expect(s.world.items?.savedRank).toBeGreaterThan(s.world.words!.rank); // rank −4
      expect(s.world.items?.timer).toBe(2); // two fight ends to go (FUN_0040b2d0)
    } else expect(s.world.items!.flags & 2).toBe(2); // big heads
    // the urns without an item have no word and stay
    expect(s.boxes.boxes.some((b) => b.owner instanceof Breakable && b.owner.group === 0)).toBe(false);
  });

  it('the oil drum (kind 34, block 4): word in block 6, two pieces fly, land on the floor and go after 0xb4 frames', () => {
    const s = loadScene(dir!, 1, 4, Infinity, true);
    let drum: OilDrum | undefined, broke = -1, pieces = 0, lowest = Infinity;
    for (let f = 0; f < 2800; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      drum ??= s.objects.map((o) => o.obj).find((o): o is OilDrum => o instanceof OilDrum && o.group > 0);
      if (drum?.dead && broke < 0) broke = f;
      const ps = s.objects.map((o) => o.obj).filter((o) => o.constructor.name === 'DrumPiece');
      pieces = Math.max(pieces, ps.length);
      for (const p of ps) for (const d of p.draw(s.world)) lowest = Math.min(lowest, d.world[13]!);
    }
    expect(broke).toBeGreaterThan(0);
    expect(pieces).toBe(2);
    expect(lowest).toBeGreaterThan(drum!.pos[1] - 7.35 - 6); // they come to rest about the drum's floor, not below the street
    expect(s.objects.some((o) => o.obj.constructor.name === 'DrumPiece')).toBe(false);
  });

  it('block 1: typing at a zombie behind the church books knocks a book (the shot hits the nearest prop on the ray)', () => {
    const s = loadScene(dir!, 1, 1, Infinity, true);
    let knocked = false;
    for (let f = 0; f < 1000 && !knocked; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 20 === 0) { // (whether a shot crosses a book depends on who is typed when)
        s.type(b.word);
        break;
      }
      s.step();
      knocked = s.objects.some((o) => o.obj instanceof Scenery && o.obj.children.some((c) => c.parts.some((p) => p.model === 0x127f)));
    }
    expect(knocked).toBe(true);
  });

  it('block 3: the barrel stack (kind 0) — a shot breaks a bottom barrel, the top one falls and lies on its side', () => {
    const s = loadScene(dir!, 1, 3, Infinity, true);
    let fell = false, lay = false, broken = 0, shotAt = -1;
    const seen = new Set<StackedBarrel>();
    for (let f = 0; f < 1100; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      // a stray shot (flag 8, as resolveShot sets it) at a barrel the top one stands on
      const barrels = s.objects.map((o) => o.obj).filter((o): o is StackedBarrel => o instanceof StackedBarrel);
      if (barrels.length === 4 && shotAt < 0) {
        shotAt = f;
        const top = barrels.find((b) => b.index === 3)!;
        const under = barrels.find((b) => b.index === (top as unknown as { supports: number[] }).supports[0])!;
        under.flags = (under.flags | 2 | 8) >>> 0;
      }
      for (const o of s.objects) if (o.obj instanceof StackedBarrel) {
        seen.add(o.obj);
        if (o.obj.index === 3 && o.obj.state === 1) fell = true;
        if (o.obj.index === 3 && o.obj.state === 2) lay = true;
      }
    }
    for (const b of seen) if (b.state === 3) broken++;
    expect(seen.size).toBe(4);
    expect(fell).toBe(true);
    expect(lay).toBe(true);
    expect(broken).toBeGreaterThan(0);
  });

  it('block 3: the creatures in the water (type 0x40 kind 1) surface in turn, the panel falls, one leaps and hits; typed ones sink and go', () => {
    // untyped: they swim their paths, wander, then take turns leaping at the player
    const s = loadScene(dir!, 1, 3, Infinity, true);
    const states = new Map<Eel, Set<number>>();
    let panelFell = false;
    for (let f = 0; f < 1600; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && !(b.owner instanceof Eel) && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      for (const o of s.objects) {
        if (o.obj instanceof Eel) {
          if (!states.has(o.obj)) states.set(o.obj, new Set());
          states.get(o.obj)!.add(o.obj.state);
          // the chain: 9 joint models, and their reflection in block 3
          if (o.obj.state === 5) expect(o.obj.draw().length).toBe(19);
        }
        if (o.obj instanceof Panel && o.obj.state === 4) panelFell = true;
      }
    }
    expect(states.size).toBe(4);
    expect([...states.values()].some((v) => v.has(3) && v.has(4) && v.has(5))).toBe(true);
    expect(s.hits.some((h) => h.damage === 10)).toBe(true);
    expect(panelFell).toBe(true);
    // typed: each dies (state 6), sinks and is gone; the fight ends and the block goes on
    const t = loadScene(dir!, 1, 3, Infinity, true);
    const died = new Set<Eel>();
    for (let f = 0; f < 1600; f++) {
      for (const b of t.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        t.type(b.word);
        break;
      }
      t.step();
      for (const o of t.objects) if (o.obj instanceof Eel && o.obj.state === 6) died.add(o.obj);
    }
    expect(died.size).toBe(4);
    expect([...died].every((e) => e.dead)).toBe(true);
    expect(t.player.log.some((e) => e.text.includes('block 3 done'))).toBe(true);
  });

  it('figures without words: block 2 has a body (type 0x24) until its camera cue; the opening street has four background zombies (type 0x20) that turn on the spot', () => {
    const s = loadScene(dir!, 1, 2, Infinity, true);
    let body: LyingBody | undefined, goneAt = -1;
    for (let f = 0; f < 400 && goneAt < 0; f++) {
      s.step();
      body ??= s.objects.map((o) => o.obj).find((o) => o instanceof LyingBody) as LyingBody | undefined;
      if (body && body.draw().length) expect(body.draw().length).toBeGreaterThan(10);
      if (body?.dead) goneAt = s.world.camTime;
    }
    expect(body).toBeDefined();
    expect(goneAt).toBeGreaterThanOrEqual(180); // extra +6 / +8: path 56, time 180
    const o = loadScene(dir!, 1, 0, Infinity, true);
    const bz = new Set<BackgroundZombie>();
    const yaw0 = new Map<BackgroundZombie, number>();
    for (let f = 0; f < 1500; f++) {
      o.step();
      for (const x of o.objects) if (x.obj instanceof BackgroundZombie) {
        bz.add(x.obj);
        if (!yaw0.has(x.obj)) yaw0.set(x.obj, x.obj.place.angles[1]);
      }
    }
    expect(bz.size).toBe(4);
    for (const z of bz) expect(z.place.angles[1]).not.toBe(yaw0.get(z));
  });

  it('cut-scene actors (type 0x25): block 1\'s wounded agent runs his commands — frozen until the camera cue, talks, ends frozen on the last frame, gone at his cue', () => {
    const s = loadScene(dir!, 1, 1, Infinity, true);
    const seen: { f: number; motion: number; head: number; frozen: boolean; dead?: boolean }[] = [];
    let actor: Actor | undefined;
    for (let f = 0; f < 1800; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 40 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      actor ??= s.objects.map((o) => o.obj).find((o) => o instanceof Actor) as Actor | undefined;
      const a = actor as unknown as { rig: { motion: number }; head: number; frozen: boolean; dead?: boolean } | undefined;
      if (a) seen.push({ f, motion: a.rig.motion, head: a.head, frozen: a.frozen, dead: a.dead });
      if (a?.dead) break;
    }
    expect(seen[0]?.frozen).toBe(true);
    expect(new Set(seen.map((x) => x.motion))).toEqual(new Set([364, 365, 367, 368]));
    expect(seen.some((x) => x.head === 2)).toBe(true); // talking
    expect(seen.at(-1)?.dead).toBe(true);
  });

  it('types 0x28 / 0x29: block 3\'s canal model set (9 models, gone at its cue); block 5\'s two burning cars wait at their paths\' start', () => {
    const s = loadScene(dir!, 1, 3, Infinity, true);
    let set: ModelSet | undefined, gone = false;
    for (let f = 0; f < 1400; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      set ??= s.objects.map((o) => o.obj).find((o) => o instanceof ModelSet) as ModelSet | undefined;
      if (set?.dead) gone = true;
      else if (set) expect(set.draw().length).toBe(9);
    }
    expect(set).toBeDefined();
    expect(gone).toBe(true);
    const t = loadScene(dir!, 1, 5, Infinity, true);
    t.step();
    const cars = t.objects.map((o) => o.obj).filter((o) => o instanceof BurningCar);
    expect(cars.length).toBe(2);
    for (const c of cars) expect(c.draw().map((d) => d.model)[0]).toBe(0x33);
  });

  it('type 0x12: block 6\'s door (door_1 #41) opens as a flipbook (#42–#95) once flag 34 is set, then goes', () => {
    // block 6 alone (its script sets flag 34; with the route followed, quick typing goes on to block 11 first)
    const s = loadScene(dir!, 1, 6, Infinity);
    const models: number[] = [];
    let door: Flipbook | undefined;
    for (let f = 0; f < 1200 && !door?.dead; f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      door ??= s.objects.map((o) => o.obj).find((o) => o instanceof Flipbook) as Flipbook | undefined;
      const m = door?.draw()[0]?.model;
      if (m !== undefined && models.at(-1) !== m) {
        if (m !== 4678) expect(s.world.flags[34]).toBe(1);
        models.push(m);
      }
    }
    expect(models[0]).toBe(4678);
    expect(models[1]).toBe(4679);
    expect(models.at(-1)).toBe(4732);
    expect(door?.dead).toBe(true);
  });

  it('zombie hit flinch (FUN_004435b0): letters on a living zombie play a flinch on channel 1 over the upper body, then it ends', () => {
    const s = loadScene(dir!, 1, 0, Infinity, true);
    let typing: { typed: number; word?: string; shown: boolean } | undefined;
    let flinched = 0, ended = 0;
    const was = new Map<Zombie, number>();
    for (let f = 0; f < 2600; f++) {
      if (!typing || typing.typed >= (typing.word?.length ?? 0)) typing = s.boxes.boxes.find((b) => b.shown && b.typed === 0 && b.word);
      if (typing?.word && f % 12 === 0) s.stepper.keys.push(typing.word[typing.typed]!.toUpperCase());
      s.step();
      for (const o of s.objects) if (o.obj instanceof Zombie) {
        const r = o.obj.rig, a = r.active;
        if (a === 1 && was.get(o.obj) !== 1) {
          flinched++;
          expect(r.jointCh[1]).toBe(1); // joint 1's subtree on channel 1
          expect(r.jointCh[0]).toBe(0);
        }
        if (a === 0 && was.get(o.obj) === 1) ended++;
        was.set(o.obj, a);
      }
    }
    expect(flinched).toBeGreaterThan(0);
    expect(ended).toBeGreaterThan(0);
  });

  it('event op 0x68 clamps the word level (block 3: 10–19, so no two-letter words); a word set-up clears the live boxes\' words', async () => {
    const s = loadScene(dir!, 1, 3, Infinity);
    let clamped = false, cleared = false;
    for (let f = 0; f < 2000 && !(clamped && cleared); f++) {
      for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 30 === 0) {
        s.type(b.word);
        break;
      }
      s.step();
      if (s.player.wordClamp[0] === 19) {
        clamped = true;
        expect(s.world.words!.clamp).toEqual([19, 10]);
      }
      const live = s.boxes.boxes.find((b) => b.word !== undefined && !b.owner.dead && b.finish === 0);
      if (live && !cleared) {
        s.world.words!.setup(0, 25);
        expect(live.word).toBeUndefined();
        cleared = true;
      }
    }
    expect(clamped).toBe(true);
    expect(cleared).toBe(true);
    const { wordLevel, readWordLevelTables } = await import('@ttotd/formats');
    const t = readWordLevelTables(s.world.pe!);
    expect(wordLevel(t, 25, 1)).toBe(0); // two-letter words without the clamp
    expect(wordLevel(t, 25, 1, 0.1, [19, 10])).toBe(1);
  });

  it('a word set-up with group −1 (the drills\' "word_setup −1 n") takes group 0\'s file at the budget\'s own level', () => {
    const s = loadScene(dir!, 1, 3, Infinity);
    const d = s.world.words!;
    d.setup(-1, 300); // FUN_004b1510(−1, 300) → FUN_004b16b0(300, 1): trunc((30 + 5) · 0.1) = 3
    expect(d.level).toBe(3);
    expect(d.category).toBe(2);
    expect(d.lastSetup).toEqual([-1, 300]);
    d.setup(-1, 100);
    expect(d.level).toBe(1);
  });

  it('the opening: the player drives the car after the title card (camera mode 0x12 0), gets out on path 0x32 and is hidden before the first fight', () => {
    const s = loadScene(dir!, 1, 0, Infinity, true);
    const body = s.stepper.body as PlayerBody;
    let seatedAt = -1, gotOut = -1, hiddenAt = -1, maxGap = 0;
    for (let f = 0; f < 2200 && hiddenAt < 0; f++) {
      s.step();
      const car = s.objects.map((o) => o.obj).find((o) => o instanceof OpeningCar) as OpeningCar | undefined;
      if (seatedAt < 0 && body.shown) seatedAt = f;
      if (body.shown && body.routine === 'seated' && body.place.pos[1] === 0 && car) maxGap = Math.max(maxGap, Math.hypot(body.place.pos[0] - car.pos[0], body.place.pos[2] - car.pos[2]));
      if (gotOut < 0 && body.rig.motion === 0x342) gotOut = f;
      if (seatedAt >= 0 && hiddenAt < 0 && !body.shown) hiddenAt = f;
    }
    expect(s.world.camPath === 0x32 || hiddenAt > 0).toBe(true);
    expect(seatedAt).toBeGreaterThan(300); // after the title card
    expect(maxGap).toBeLessThan(6); // in the driver's seat (−4.68, 0, 0.24 in the car's frame)
    expect(gotOut).toBeGreaterThan(seatedAt);
    expect(hiddenAt).toBeGreaterThan(gotOut); // camera mode 0x10 0 / the fight
  });

  it('scenery props (type 0x41): the church books, signs, banners and model sets come from the exe tables', () => {
    const s = loadScene(dir!, 1, 1, 0);
    const rec = (kind: number, skeleton = 0, hp = 4) => ({ type: 0x41, param: 0, pos: [0, 0, 0] as [number, number, number], angles: [0, 0, 0] as [number, number, number], hp, kind, skeleton, source: 'stage' as const });
    const count = (o: Scenery): number => o.parts.length + o.children.reduce((n, c) => n + count(c), 0);
    const parts = (k: number, skel = 0) => count(createScenery(rec(k, skel), s.world, s.world.pe!) as Scenery);
    expect(parts(38)).toBe(9);
    expect(createScenery(rec(38), s.world, s.world.pe!)!.shotTargets(s.world).length).toBe(9); // one shot target per book
    expect(parts(39)).toBe(8 + 7 + 7 + 6 + 6 + 6 + 5 + 5); // trunc(8 − 0.4·i)
    expect(parts(44)).toBe(14); // 7 things and their shadows
    expect(parts(45)).toBe(13);
    expect(parts(50, 3)).toBe(5);
    expect(parts(66)).toBe(20);
    expect(parts(66, 1)).toBe(29);
    expect(createScenery(rec(77), s.world, s.world.pe!)?.parts.length).toBe(0);
    expect(parts(40, 0)).toBe(8); // the church windows
    expect(parts(40, 1)).toBe(12);
  });

  it('a hit shakes the camera: 47 frames of trunc(cos(n · 0x1800) · n) up and down (FUN_00484640), then still', () => {
    const s = loadScene(dir!, 1, 1, Infinity);
    for (let f = 0; f < 10; f++) s.step();
    s.world.hitEffect = true; // FUN_004846d0: DAT_00a14430 = 1
    const seen: number[] = [];
    for (let f = 0; f < 50; f++) {
      s.step();
      seen.push((s.stepper as unknown as { shake: number }).shake);
    }
    expect(seen.slice(0, 4)).toEqual([47, 46, 45, 44].map((n) => Math.trunc(Math.cos(n * 0x1800 * 9.587379924285257e-5) * n)));
    expect(seen.slice(47)).toEqual([0, 0, 0]);
    expect(Math.max(...seen.map(Math.abs))).toBeGreaterThan(30);
  });

  it('rain (op 0x1D, FUN_0047f1c0): 50 drops of model 0x53 around the eye in the street, none while it is off', () => {
    const s = loadScene(dir!, 1, 0, Infinity, true);
    let on = -1;
    for (let f = 0; f < 2000 && on < 0; f++) {
      s.step();
      if (s.world.rain === 1) on = f;
    }
    expect(on).toBeGreaterThan(0);
    s.step();
    const rain = s.objects.map((o) => o.obj).find((o) => o.constructor.name === 'Rain')!;
    const drops = rain.draw(s.world).filter((d) => d.model === 0x53);
    expect(drops.length).toBe(50);
    for (const d of drops) expect(Math.hypot(d.world[12]! - s.world.eye[0], d.world[14]! - s.world.eye[2])).toBeLessThan(45);
  });

  it('frogs (type 0x11, block 3): hop about, one leaps at the camera and hits for 9; a typed one is knocked back and sinks; the fight ends when all are gone', () => {
    const s = loadScene(dir!, 1, 3, Infinity);
    s.world.players![0]!.lives = 9; // only one frog is typed: the others' hits must not end the game first
    const seen = new Set<number>();
    let typed: Frog | undefined, typedGone = false, maxFrogs = 0, ended = false;
    for (let f = 0; f < 60 * 40 && !ended; f++) {
      s.step();
      const frogs = s.objects.map((o) => o.obj).filter((o): o is Frog => o instanceof Frog);
      maxFrogs = Math.max(maxFrogs, frogs.length);
      frogs.forEach((x) => seen.add(x.behaviour));
      if (f === 700 && !typed) {
        const b = s.boxes.boxes.find((x) => x.shown && x.owner instanceof Frog && x.typed === 0)!;
        expect(b.word).toMatch(/^[A-Z0-9]$/);
        typed = b.owner as unknown as Frog;
        s.type(b.word!);
      }
      if (typed && !frogs.includes(typed)) typedGone = true;
      if (f > 300 && !s.world.inFight && frogs.length === 0) ended = true;
    }
    expect(maxFrogs).toBe(3);
    for (const b of [0, 1, 3, 6, 7, 8]) expect(seen.has(b)).toBe(true);
    expect(s.hits.some((h) => h.damage === 9)).toBe(true);
    expect(typedGone).toBe(true);
    expect(ended).toBe(true);
  });

  it('word boxes: the first wave gets three category-1 words with different first letters, shown in the fight', () => {
    const s = loadScene(dir!, 1, 0, 60 * 20);
    for (let f = 0; f < 60 * 30; f++) s.step();
    const shown = s.boxes.boxes.filter((b) => b.shown);
    expect(shown.length).toBe(3);
    const words = shown.map((b) => b.word!);
    expect(new Set(words.map((w) => w[0]!.toUpperCase())).size).toBe(3);
    for (const w of words) expect(w.length).toBe(2); // category 1 (time budget 25 at rank 1)
    for (const b of shown) expect(b.pos[2]).toBeLessThan(0); // in front of the camera (view z < 0)
    expect(s.boxItems().length).toBe(3 * (9 + 4) + 6); // frame pieces + two lines of two letters; PERFECT, 2 digits, gauge ×3
  });

  it('the first wave walks up (behaviour 1, walk 0x437); the nearest stands at the near band facing the player, the others wait facing it', () => {
    const s = loadScene(dir!, 1, 0, Infinity);
    const seen = new Set<number>();
    let stander: Zombie | undefined;
    for (let f = 0; f < 60 * 45 && !stander; f++) {
      s.step();
      const zs = s.objects.map((o) => o.obj).filter((o): o is Zombie => o instanceof Zombie);
      for (const z of zs) if (z.behaviour === 1) seen.add(z.rig.motion);
      stander = zs.find((z) => z.behaviour === 2);
    }
    expect(seen.has(0x437)).toBe(true);
    expect(stander).toBeDefined();
    for (let f = 0; f < 30; f++) s.step();
    const e = s.world.eye;
    const facing = (z: Zombie) => {
      const off = (heading(z.place.pos[0] - e[0], z.place.pos[2] - e[2]) - z.place.angles[1]) & 0xffff;
      return Math.min(off, 0x10000 - off);
    };
    const d = Math.hypot(stander!.place.pos[0] - e[0], stander!.place.pos[2] - e[2]);
    expect(d).toBeGreaterThan(10);
    expect(d).toBeLessThan(27); // inside the near band (25)
    for (const z of s.objects.map((o) => o.obj).filter((o): o is Zombie => o instanceof Zombie && o.behaviour === 5))
      expect(facing(z)).toBeLessThan(0x400); // waiting ones turn to the player (FUN_00437250)
  });
});
