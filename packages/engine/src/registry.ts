/**
 * Spawn record type → ported object (the exe's task table @005a741c). Every type in the event files is here
 * except 0x54–0x56 and 0x2a / 0x62 (the exe does nothing with them) and 0x63 (the skip task: the event player's).
 */
import { ResultsTwo } from './objects/results-two.ts';
import { BossClock, BossSelect } from './objects/boss-mode.ts';
import type { SpawnRecord } from '@ttotd/formats';
import type { GameObject, World } from './core/object.ts';
import { Civilian } from './objects/t10-civilian.ts';
import { Frog } from './objects/t11-frog.ts';
import { BossBody, BossDaemon } from './objects/t22-boss.ts';
import { AgileZombie } from './objects/t31-agile.ts';
import { Daemon } from './objects/t22-daemon.ts';
import { CarGlassScroll, OpeningCar, ParkedCar } from './objects/t26-opencar.ts';
import { Zombie } from './objects/t30-zombie.ts';
import { TitleCard } from './objects/t60-titlecard.ts';
import { OpeningCard } from './objects/opening-card.ts';
import { NameCard } from './objects/opening-effects.ts';
import { Breakable, OilDrum, createBarrelStack, createDoorBox } from './objects/t41-breakable.ts';
import { RollingBarrels } from './objects/t41-rolling-barrels.ts';
import { PeekSpawner } from './objects/t1b-peek-spawner.ts';
import { PathModel26, RideBoat, Stage5Car, Stage6Lift, Stage6Piece } from './objects/t26-boat.ts';
import { createType46 } from './objects/t46-creatures.ts';
import { createType45 } from './objects/t45-boss3.ts';
import { Stage4Boss } from './objects/t19-boss4.ts';
import { Stage5Boss } from './objects/t32-boss5.ts';
import { Figure2d } from './objects/t2d-figure.ts';
import { Stage6Boss } from './objects/t2d-boss6.ts';
import { PointLightObject } from './objects/t2b-light.ts';
import { RouteSetter } from './objects/t64-route.ts';
import { createDoor3, createStage3Prop } from './objects/t41-stage3.ts';
import { createStage4Prop } from './objects/t41-stage4.ts';
import { createStage5Prop, Door12, Door13 } from './objects/t41-stage5.ts';
import { createStage6Prop } from './objects/t41-stage6.ts';
import { createScenery } from './objects/t41-scenery.ts';
import { Door } from './objects/t44-doors.ts';
import { createDoor2 } from './objects/t44-stage2.ts';
import { Boat, Effect33, EndingMusic, Furniture, Mouse, PlacedEffect } from './objects/t33-small.ts';
import { createType40 } from './objects/t40-eels.ts';
import { BackgroundZombie, LyingBody } from './objects/t20-t24-figures.ts';
import { Actor } from './objects/t25-actor.ts';
import { BurningCar, ModelSet } from './objects/t28-t29.ts';
import { Flipbook } from './objects/t12-flipbook.ts';
import { Results } from './objects/results.ts';
import { Rider } from './objects/t21-rider.ts';
import { OpeningChaseCar } from './objects/t27-car.ts';
import { createWater, createWave } from './objects/water.ts';
import { Stage2Boss } from './objects/t14-boss2.ts';
import { SelectTask } from './objects/chapter-select.ts';
import { createStage2Prop } from './objects/t41-stage2.ts';
import { createType51 } from './objects/t51-bat.ts';
import { createType53 } from './objects/t53-animal.ts';
import { createType42 } from './objects/t42-hopper.ts';
import { createType43 } from './objects/t43-owl.ts';
import { createType13 } from './objects/t13-model.ts';
import { createType15 } from './objects/t15-boards.ts';
import { Lesson } from './objects/lesson.ts';
import { DrillTask } from './objects/drill.ts';
import { DrillBody } from './objects/t23-drill-body.ts';

export function createObject(rec: SpawnRecord, w: World, parent?: GameObject): GameObject | undefined {
  switch (rec.type) {
    case 0x10:
      return rec.pos && w.skeletons[(rec.tail?.[0] ?? -1) << 24 >> 24] ? new Civilian(rec, w) : undefined;
    case 0x11: {
      const t = rec.tail;
      const skel = t && t.byteLength >= 2 ? new DataView(t.buffer, t.byteOffset).getInt16(0, true) : -1;
      return rec.pos && w.skeletons[skel] ? new Frog(rec, w) : undefined;
    }
    case 0x22:
      return rec.kind === 0 || rec.kind === 3 ? new Daemon(rec, w) : rec.kind === 1 || rec.kind === 2 ? new BossDaemon(rec, w) : undefined;
    case 0x23:
      if (!w.skeletons[0x44]) return undefined;
      // FUN_00489e30: kind 0 the Stage 1 boss's body, 1 Stage 5's (its own intro), 2 Drill mode's Typing Speed 2
      return rec.kind === 0 || rec.kind === 1 ? new BossBody(rec, w) : rec.kind === 2 ? new DrillBody(rec, w) : undefined;
    case 0x26:
      // FUN_00485140 by hp: 0 the opening's parked car (FUN_00485200), 1 the Stage 1 opening's car, 2 Stage 3's boat (FUN_00485970), 3 Stage 4's (FUN_00485ef0)
      return rec.hp === 0 ? new ParkedCar() : rec.hp === 1 ? new OpeningCar(rec) : rec.hp === 2 ? new RideBoat(rec) : rec.hp === 3 ? new PathModel26() : rec.hp === 4 ? new Stage5Car() : rec.hp === 5 ? new Stage6Lift() : rec.hp === 6 || rec.hp === 7 ? new Stage6Piece(rec.hp) : undefined;
    case 0x19:
      // FUN_0048ba50: the Stage 4 boss
      return rec.pos && w.pe && rec.tail && w.skeletons[(rec.tail[0]! << 24) >> 24] ? new Stage4Boss(rec, w) : undefined;
    case 0x64:
    case 0x65:
      // FUN_00423e50 / FUN_00423ee0: the route for the script's next branch
      return new RouteSetter(rec);
    case 0x2d:
      // FUN_004134f0: kind 0 a standing figure (Stage 5's opening); kind 1 the Stage 6 final boss
      if (rec.kind === 1) return rec.tail && rec.tail.byteLength >= 0x10 && w.skeletons[0x4c] && w.pe ? new Stage6Boss(rec, w) : undefined;
      return rec.kind === 0 && rec.tail && rec.tail.byteLength >= 10 && w.skeletons[0x4c] ? new Figure2d(rec, w) : undefined;
    case 0x32:
      // FUN_00470a20: the Stage 5 boss
      return rec.pos && w.pe && rec.tail && w.skeletons[(rec.tail[0]! << 24) >> 24] ? new Stage5Boss(rec, w) : undefined;
    case 0x45:
      // FUN_004035e0: the Stage 3 boss (kinds 0–5)
      return createType45(rec, w);
    case 0x46:
      // FUN_0041ac30: Stage 3's flying creatures (kinds 0 / 1 / 2)
      return w.pe && w.skeletons[0x1e] ? createType46(rec, w) : undefined;
    case 0x1b:
      // FUN_004ab2e0: Drill mode's Peek-a-boo round
      return new PeekSpawner(rec);
    case 0x21:
      // FUN_004407a0: a zombie on a motorbike (Stage 2's opening)
      return rec.pos && w.skeletons[rec.skeleton] ? new Rider(rec, w) : undefined;
    case 0x14:
      // FUN_00467610: the Stage 2 boss
      return rec.pos && w.pe && w.skeletons[(rec.tail?.[0] ?? -1) << 24 >> 24] ? new Stage2Boss(rec, w) : undefined;
    case 0x16:
      // FUN_0042f7f0: the water's registry (base height = the record's y)
      createWater(rec, w);
      return undefined;
    case 0x17:
      // FUN_0042f830: a wave
      return createWave(rec, w);
    case 0x15:
      return createType15(rec, w);
    case 0x13:
      return createType13(rec, w);
    case 0x43:
      return createType43(rec, w);
    case 0x42:
      return createType42(rec, w);
    case 0x53:
      return createType53(rec, w);
    case 0x51:
      return createType51(rec, w);
    case 0x6a:
      return new SelectTask(w);
    case 0x6f:
      // FUN_0049b4d0: Tutorial mode's menu (param 0) or a lesson (1…5)
      return w.lesson ? new Lesson(rec.param & 0xffff, w, w.lesson) : undefined;
    case 0x6d:
      // FUN_004a64c0: Drill mode's select (hp 0) or a drill (hp 1)
      return w.drill && w.pe ? new DrillTask(rec, w, w.drill) : undefined;
    case 0x27:
      // FUN_004210d0: a car on an object path (Stage 2's opening)
      return w.pe ? new OpeningChaseCar(rec) : undefined;
    case 0x31:
      return rec.pos && w.skeletons[(rec.tail?.[0] ?? -1) << 24 >> 24] ? new AgileZombie(rec, w) : undefined;
    case 0x18: // FUN_0044c520: a zombie riding DAT_00a11920's frame (objects/t30-zombie.ts)
    case 0x30:
      return rec.pos && w.skeletons[(rec.tail?.[0] ?? -1) << 24 >> 24] ? new Zombie(rec, w, parent) : undefined;
    case 0x60:
      // FUN_00422c00: on screen 0xb (the opening) FUN_004236d0's card
      // (Boss mode: FUN_00423250, its card and clock)
      if (w.gameMode === 4 && w.bossMode) return new BossClock(w.bossMode, w.stage ?? 1);
      return w.screen === 0xb ? new OpeningCard() : new TitleCard(w.stage ?? 1);
    case 0x6c:
      // FUN_004090a0: Boss mode's select (Stage 1 block 0x10's entry 0)
      return w.gameMode === 4 && w.bossMode && w.pe ? new BossSelect(w, w.bossMode) : undefined;
    case 0x61:
      // FUN_00492a60: the stage results screen
      // (both players have played — DAT_009e63a0 — : the two-player results, objects/results-two.ts)
      if (w.pe && w.bothPlayed) return new ResultsTwo(w, w.pe, (w.stage ?? 1) - 1);
      return w.pe ? new Results(w, w.pe, (w.stage ?? 1) - 1) : undefined;
    case 0x2b:
      // FUN_004259f0: a light of the second light set (hp 0 / 1 / 2)
      return rec.hp >= 0 && rec.hp <= 2 ? new PointLightObject(rec, w) : undefined;
    case 0x33:
      // FUN_004216f0: hp 4 a chair, hp 2 a fixed model, hp 1 a boat, hp 3 / 5 an effect (the others other stages')
      if (!rec.pos || !rec.tail) return undefined;
      if (rec.hp === 1 && rec.tail.byteLength >= 0x3c) return new Boat(rec, w);
      if (rec.hp === 3 || rec.hp === 5) return new PlacedEffect(rec);
      if ([7, 8, 9, 12, 13].includes(rec.hp)) return new Effect33(rec); // Stage 5's sounds / explosion / fire
      if (rec.hp === 11) return new EndingMusic(); // the ending's music
      return rec.hp === 4 || rec.hp === 2 ? new Furniture(rec) : undefined;
    case 0x52:
      return rec.pos ? new Mouse(rec, w) : undefined;
    case 0x20: {
      // FUN_00437cb0: background zombies (extra byte +0 skeleton)
      const sk = rec.tail ? (rec.tail[0]! << 24) >> 24 : -1;
      return rec.pos && w.pe && w.skeletons[sk] ? new BackgroundZombie(rec, w) : undefined;
    }
    case 0x24: {
      // FUN_004782e0: bodies and the opening's figures (extra byte +4 skeleton, +5 mode 0 … 5)
      const sk = rec.tail && rec.tail.byteLength >= 0x12 ? (rec.tail[4]! << 24) >> 24 : -1;
      return rec.pos && w.skeletons[sk] && rec.tail![5]! <= 5 ? new LyingBody(rec, w) : undefined;
    }
    case 0x50:
      // FUN_004ab950: the opening's name cards
      return rec.pos && rec.tail ? new NameCard(rec) : undefined;
    case 0x25: {
      // FUN_004796a0: cut-scene actors (extra byte +0 skeleton)
      const sk = rec.tail ? (rec.tail[0]! << 24) >> 24 : -1;
      return rec.pos && w.pe && w.skeletons[sk] && rec.lists?.[1] ? new Actor(rec, w) : undefined;
    }
    case 0x12:
      // FUN_0042d260: a model flipbook (Stage 1: per-frame function 0 only)
      return rec.tail && rec.tail.byteLength >= 0x1c && new DataView(rec.tail.buffer, rec.tail.byteOffset).getInt16(8, true) === 0 ? new Flipbook(rec) : undefined;
    case 0x28:
      // FUN_00420d10: a burning car on an object path (@00599070[hp])
      return w.pe && (rec.hp === 0 || rec.hp === 1) ? new BurningCar(rec, w.pe) : undefined;
    case 0x29:
      // FUN_00421380: model sets (@00599080 / @00599170 / @00599218 by hp)
      return w.pe && rec.tail && rec.hp >= 0 && rec.hp <= 2 ? new ModelSet(rec, w.pe) : undefined;
    case 0x40:
      // FUN_00429700: kind 1 the creatures in the water (added through w.addObject), kind 2 the crate
      return createType40(rec, w);
    case 0x44:
      // doors and gates (FUN_00464550 → @005b78b8[hp])
      if (!rec.pos || !rec.tail || !w.pe) return undefined;
      if (rec.hp === 2) w.addObject?.(new Door(rec, w.pe, 1));
      if (rec.hp === 15) return createDoorBox(rec, w, w.pe); // FUN_004651b0: a breakable box
      if (rec.hp === 13) return new Door13(rec); // FUN_00465080: a rising door (Stage 5)
      if (rec.hp === 12) return new Door12(rec, w); // FUN_00464ee0: a sliding door (Stage 6)
      if ([9, 10, 11].includes(rec.hp)) return createDoor3(rec, w); // Stage 3's
      return [0, 1, 2, 3, 4, 17].includes(rec.hp) ? new Door(rec, w.pe) : createDoor2(rec, w);
    case 0x41:
      // placed props (FUN_00454d10 → @005b5198[kind]); ported: kind 4 (breakable box), 34 (oil drum), scenery (t41-scenery.ts),
      // Stage 2's kinds (t41-stage2.ts)
      if (!rec.pos || !w.pe) return undefined;
      if (rec.kind === 4) return new Breakable(rec, w, w.pe);
      if (rec.kind === 34) return new OilDrum(rec, w, w.pe);
      if (rec.kind === 67) return new RollingBarrels(rec, w, w.pe); // Drill mode's Reflex 1
      if (rec.kind === 3) return new CarGlassScroll(w); // the opening car's glass (FUN_00456050)
      if (rec.kind === 0) {
        createBarrelStack(rec, w, w.pe);
        return undefined;
      }
      return createScenery(rec, w, w.pe) ?? createStage2Prop(rec, w, w.pe) ?? createStage3Prop(rec, w, w.pe) ?? createStage4Prop(rec, w, w.pe) ?? createStage5Prop(rec, w, w.pe) ?? createStage6Prop(rec, w, w.pe);
  }
  return undefined;
}
