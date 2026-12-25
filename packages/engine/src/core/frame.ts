/**
 * One 60 Hz game frame, shared by PLAY (packages/web/src/game.ts) and the simulation tests
 * (packages/engine/test/scene.ts), so both run the same code: the event script (Enter skips), the camera (the
 * fight camera aims and turns back, core/fightcam.ts), new spawns, every object in spawn order, word boxes, lives
 * and rank (core/player.ts), then FUN_0040cda0's fight-end rule. Drawing, the sky and the letterbox stay with the
 * caller.
 */
import { playerCount } from './two-players.ts';
import { identity, invert, rotateXLocal, rotateYLocal, translateLocal, transformDir, transformPoint, cameraFromSample, cameraView, segmentHit, type CameraSample, type CollisionFiles, type CollisionHit, type EventPlayer, type SphereHit, sphereHit, type GameCamera, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import { FightCamera, type AimEntry } from './fightcam.ts';
import type { GameObject, World } from './object.ts';
import { anyonePlaying, demoTypist, tickPlayers } from './player.ts';
import { Challenge } from '../objects/challenge.ts';
import { Scenery } from '../objects/t41-scenery.ts';
import { MissionCard } from '../objects/mission-card.ts';
import { ShotMarks } from '../objects/shot-marks.ts';
import { Rain } from '../objects/rain.ts';
import { HitOverlay } from '../objects/hit-overlay.ts';
import { ItemMessages } from '../objects/items.ts';
import { itemTimerTick } from '../objects/items.ts';
import { PlayerBody } from '../objects/player-body.ts';
import { collectTargets, resolveShot } from './shot.ts';
import { collectPushList } from './push.ts';
import { createObject } from '../registry.ts';
import { TrainingTask } from '../objects/training.ts';
import { staffRollCamera } from '../objects/staff-roll.ts';
import { HingedPanel, Panel } from '../objects/lesson.ts';
import type { WordBoxes } from '../objects/wordbox.ts';

export interface FrameObject {
  obj: GameObject;
  /** Spawn record type. */
  type: number;
}

/**
 * FUN_004207c0 (+ the radix sort FUN_004208a0): last frame's queue sorted nearest first (stable); each zombie's
 * place +0x1321 = its index, +0x1322 = its index among those not backing off (flag 0x20000000), else 0xE.
 */
export function rankQueue(w: World) {
  const q = (w.queue ?? []).map((e, i) => ({ e, i })).sort((a, b) => a.e.key - b.e.key || a.i - b.i);
  let ready = 0;
  q.forEach(({ e }, i) => e.setPlaces(i, e.backingOff ? 0xe : ready++));
  w.queue = [];
}

/** A prop's own collision mesh and its model-to-world transform (+0x14c / +0x150, flags 0x51: doors and gates). */
export interface PropMesh {
  mesh: number;
  matrix: Mat4;
  /** The prop (its +0x34 flags take a shot's hit bits). */
  owner?: { flags: number };
}

/**
 * FUN_0040fc70 / FUN_0040f6c0 for every registered prop with a mesh: segment a → b in the prop's own space, the hit
 * turned back to world space; the nearest to b (world distance), as FUN_0040fe80 sorts them with the area's hits.
 */
function propSegment(props: readonly PropMesh[], coli: CollisionFiles | undefined, a: [number, number, number], b: [number, number, number]): (CollisionHit & { owner?: { flags: number } }) | undefined {
  let best: (CollisionHit & { owner?: { flags: number } }) | undefined;
  for (const pm of props) {
    const m = coli?.mesh(pm.mesh);
    if (!m) continue;
    const inv = invert(pm.matrix);
    const h = segmentHit(m, transformPoint(inv, a) as [number, number, number], transformPoint(inv, b) as [number, number, number]);
    if (!h || h.material === 0) continue;
    const q = transformPoint(pm.matrix, h.point);
    const dist2 = (b[0] - q[0]!) ** 2 + (b[1] - q[1]!) ** 2 + (b[2] - q[2]!) ** 2;
    if (!best || dist2 < best.dist2) best = { point: [q[0]!, q[1]!, q[2]!], material: h.material, dist2, owner: pm.owner, normal: h.normal && transformDir(pm.matrix, h.normal) };
  }
  return best;
}

/**
 * FUN_00437100: the floor under (x, y, z) — the segment (x, y − 1000, z) → (x, y, z) against the area's collision
 * meshes and the props' own meshes (FUN_0040fad0), nearest hit below; none, or material 5 / 0x37 → the
 * default floor (event op 0x1A).
 */
export function floorAt(p: EventPlayer, coli: CollisionFiles | undefined, x: number, y: number, z: number, props: readonly PropMesh[] = []): number {
  let hit = propSegment(props, coli, [x, y - 1000, z], [x, y, z]);
  for (const ptr of p.collision) {
    const m = coli?.mesh(ptr);
    if (m) hit = segmentHit(m, [x, y - 1000, z], [x, y, z], hit);
  }
  if (!hit || hit.material === 0 || hit.material === 5 || hit.material === 0x37) return p.defaultFloor;
  return hit.point[1];
}

/**
 * FUN_00437100 as the effects read it: the hit's height and material (DAT_00a3f338 / DAT_00a3f320) — water (5 / 0x37)
 * included; no hit → the default floor, material 0.
 */
export function floorHitAt(p: EventPlayer, coli: CollisionFiles | undefined, x: number, y: number, z: number, props: readonly PropMesh[] = []): { y: number; material: number; normal?: [number, number, number] } {
  let hit = propSegment(props, coli, [x, y - 1000, z], [x, y, z]);
  for (const ptr of p.collision) {
    const m = coli?.mesh(ptr);
    if (m) hit = segmentHit(m, [x, y - 1000, z], [x, y, z], hit);
  }
  return !hit || hit.material === 0 ? { y: p.defaultFloor, material: 0 } : { y: hit.point[1], material: hit.material, normal: hit.normal };
}

/**
 * FUN_0040ff10 on the area meshes: the sphere's nearest contact → the push-out: direction (normalised) and depth
 * r − distance (the exe picks r − d or d + r by an entry field FUN_0040fda0 never writes — a leftover from the push
 * test, in practice ≥ 0). Props' own meshes too (FUN_0040fd40).
 */
export function pushOutAt(p: EventPlayer, coli: CollisionFiles | undefined, c: [number, number, number], r: number, props: readonly PropMesh[] = []): { dir: [number, number, number]; depth: number } | undefined {
  let hit: SphereHit | undefined;
  // props' meshes (FUN_0040ff10 → FUN_0040fd40): the sphere in the prop's space, the contact turned back to world
  for (const pm of props) {
    const m = coli?.mesh(pm.mesh);
    if (!m) continue;
    const inv = invert(pm.matrix);
    const h = sphereHit(m, transformPoint(inv, c) as [number, number, number], r);
    if (!h || (hit && h.dist2 >= hit.dist2)) continue;
    const o = transformPoint(pm.matrix, [0, 0, 0]), d = transformPoint(pm.matrix, h.dir);
    hit = { ...h, dir: [d[0]! - o[0]!, d[1]! - o[1]!, d[2]! - o[2]!] };
  }
  for (const ptr of p.collision) {
    const m = coli?.mesh(ptr);
    if (m) hit = sphereHit(m, c, r, hit);
  }
  if (!hit) return undefined;
  const dist = Math.sqrt(hit.dist2);
  const depth = Math.fround(r - dist);
  const len = Math.hypot(...hit.dir);
  const dir = (len === 0 ? [0, 0, 0] : hit.dir.map((v) => Math.fround(v / len))) as [number, number, number];
  return { dir, depth };
}

/** FUN_0040fad0 on the props' own meshes and the area meshes (event op 0x10): the hit of segment a → b nearest b. */
export function segmentAt(p: EventPlayer, coli: CollisionFiles | undefined, a: [number, number, number], b: [number, number, number], props: readonly PropMesh[] = []): (CollisionHit & { owner?: { flags: number } }) | undefined {
  let hit: (CollisionHit & { owner?: { flags: number } }) | undefined = propSegment(props, coli, a, b);
  for (const ptr of p.collision) {
    const m = coli?.mesh(ptr);
    if (m) hit = segmentHit(m, a, b, hit);
  }
  return hit && hit.material !== 0 ? hit : undefined;
}

export class FrameStepper {
  /** Live objects in spawn order (finished ones are dropped at the end of each frame). */
  objects: FrameObject[] = [];
  /** Keys typed and not yet read (one per frame, as `world.key`). */
  readonly keys: string[] = [];
  /** Player 2's keys (the other PC's, over the network), one a frame as `world.key2`. */
  readonly keys2: string[] = [];
  /** The camera of the last frame (undefined until the first shot). */
  camera?: GameCamera;
  /** The fight eye while it glides (camera mode 0x15). */
  private glideEye?: [number, number, number];
  private spawned = 0;
  private rankSaveSeq = 0;
  private fightEnds = 0;
  /** Player 1's body and the event player's body commands seen so far. */
  readonly body?: PlayerBody;
  /** Player 2's body (two players). */
  readonly body2?: PlayerBody;
  private bodySeq = { routine: 0, shown: 0, hidden: 0 };
  /** What the last shot hit (tests). */
  lastShot?: unknown;
  private challenged = 0;
  /** The shot flashes: at depth 1, in front of the word boxes — the renderer draws them after those. */
  readonly shotMarks = new ShotMarks();
  /** FUN_00484640: DAT_00a3b84c (frames of shake left) and DAT_00a3e7a4 (this frame's value). */
  private shakeTimer = 0;
  private shake = 0;
  /** FUN_00487b90: the hit on the screen. */
  private readonly hitOverlays = [new HitOverlay(0), new HitOverlay(1)];

  /** FUN_00484640 (task FUN_004842d0): a hit (DAT_00a14430) starts 0x30 frames; the value trunc(cos(n · 0x1800) · n). */
  private stepShake(w: World) {
    if (w.hitEffect) {
      w.hitEffect = false;
      this.shakeTimer = 0x30;
      this.hitOverlays.forEach((o, p) => w.hitDamage?.[p] !== undefined && o.start(w, w.hitDamage[p]!)); // FUN_00484530 → FUN_00487ce0
      w.hitDamage = undefined;
    }
    if (w.shakeStart) {
      this.shakeTimer = w.shakeStart; // another object sets DAT_00a3b84c directly
      w.shakeStart = undefined;
    }
    if (w.shakeIfIdle) {
      if (this.shakeTimer === 0) this.shakeTimer = w.shakeIfIdle;
      w.shakeIfIdle = undefined;
    }
    --this.shakeTimer;
    w.shake = Math.max(0, this.shakeTimer);
    if (this.shakeTimer < 1) {
      this.shakeTimer = 0;
      this.shake = 0;
      return;
    }
    const n = this.shakeTimer;
    this.shake = Math.trunc(Math.cos(n * 0x1800 * 9.587379924285257e-5) * n);
  }
  /** FUN_0047f4a0's previous mode DAT_00a3b85c and its slide counter (+0x50). */
  private hudPrev = 5;
  private hudCount = 0;
  /** DAT_00a3b7c0: words allowed (0 at the stage start, FUN_0044e9c0). */
  private wordsOn = false;
  private hudStarted = false;
  private carded = 0;
  private segments = 0;
  private fightCommands = 0;
  private readonly fightCam: FightCamera;
  /** Last frame's registrations and whether its fight had no enemies left (FUN_0040cda0). */
  private aims: AimEntry[] = [];
  private over = false;

  readonly player: EventPlayer;
  readonly world: World;
  readonly boxes: WordBoxes;
  /** The path camera at (path id, time), or undefined when the path is not in this stage's file. */
  private readonly sample: (pathId: number, t: number) => CameraSample | undefined;

  /** The stage's collision files (coli0 + the stage's), for floors. */
  private readonly coli?: CollisionFiles;

  constructor(player: EventPlayer, world: World, boxes: WordBoxes, sample: (pathId: number, t: number) => CameraSample | undefined, pe?: PeImage, coli?: CollisionFiles) {
    this.coli = coli;
    this.player = player;
    this.world = world;
    this.boxes = boxes;
    // FUN_0040e8b0: a path's roll (channel 6) only while event op 0x35's DAT_00a110b0 is set
    this.sample = (id, t) => {
      const c = sample(id, t);
      return c && !player.cameraRoll && c.roll ? { ...c, roll: 0 } : c;
    };
    this.fightCam = new FightCamera(pe);
    world.spawn = (rec, parent) => this.add(rec, parent);
    world.recordAt = (ptr) => this.player.recordAt(ptr);
    world.eventWord = (ptr) => this.player.wordAt(ptr);
    world.sampleCamera = (id, t) => this.sample(id, t);
    world.setFightTimes = (from, to) => this.player.setFightTimes(from, to);
    world.floorAt ??= (x, y, z) => floorAt(this.player, this.coli, x, y, z, this.propMeshes());
    world.floorHit ??= (x, y, z) => floorHitAt(this.player, this.coli, x, y, z, this.propMeshes());
    world.segment ??= (a, b) => segmentAt(this.player, this.coli, a, b, this.propMeshes());
    world.pushOut ??= (c, r) => pushOutAt(this.player, this.coli, c, r, this.propMeshes());
    // FUN_004872b0: the player's body (skeleton 57), run by the player task
    if (world.skeletons[57]) {
      this.body = new PlayerBody(world);
      this.objects.push({ obj: this.body, type: -1 });
      world.prefetchModels?.(this.body.rig.modelIds());
    }
    // player 2's body (skeleton 58, @005b99c0[1]) with a second seat
    if ((world.players?.length ?? 0) > 1 && world.skeletons[58]) {
      this.body2 = new PlayerBody(world, 58, 853, 1);
      this.objects.push({ obj: this.body2, type: -1 });
      world.prefetchModels?.(this.body2.rig.modelIds());
    }
    // FUN_00487aa0 / FUN_004876e0: the shot markers (drawn by the player task)
    this.objects.push({ obj: this.shotMarks, type: -1 });
    // FUN_00451f60 → FUN_0047f3c0: the rain's drops (150 rand calls at the stage's start), task FUN_0047f1c0
    this.objects.push({ obj: new Rain(world.rand), type: -1 });
    for (const obj of this.hitOverlays) this.objects.push({ obj, type: -1 });
    // the item messages' queue (FUN_0040b0b0 … tasks FUN_0040b110 / FUN_0040b220)
    const messages = new ItemMessages();
    world.itemMessages = messages;
    this.objects.push({ obj: messages, type: -1 });
    world.freeBoxSlots ??= () => this.boxes.freeSlots();
    world.boxOwners ??= () => this.boxes.tableOwners();
    world.targetOwner ??= () => this.boxes.boxes.find((b) => b.slot === world.targets[0] && b.word !== undefined)?.owner;
    if (world.words) world.words.onSetup = () => this.boxes.clearWords(world);
    world.script = { current: () => this.player.currentCommand(), skip: (n) => this.player.skipBytes(n), resetCamera: () => this.player.resetCamera(),
      waitLeft: () => this.player.waitLeft(),
      setWaitLeft: (n) => this.player.setWaitLeft(n),
    };
    world.eachObject = (fn) => {
      for (const o of this.objects) if (!o.obj.dead) fn(o.obj);
    };
    world.addObject = (obj) => {
      this.objects.push({ obj, type: -1 });
      this.boxes.attach(obj);
      this.prefetchRig(obj);
    };
  }

  /** The props registered with a collision mesh this frame (FUN_0040f8c0 with flags 0x51: doors and gates). */
  private propMeshes(): PropMesh[] {
    const out: PropMesh[] = [];
    for (const o of this.objects) {
      const c = (o.obj as { collision?: PropMesh; dead?: boolean }).collision;
      if (c && !(o.obj as { dead?: boolean }).dead) out.push(c);
    }
    return out;
  }

  /** Create an object for a spawn record (also civilians' attackers, via `world.spawn`). */
  add(rec: SpawnRecord, parent?: GameObject): GameObject | undefined {
    const obj = createObject(rec, this.world, parent);
    if (obj) {
      this.objects.push({ obj, type: rec.type });
      this.boxes.add(obj, rec.type);
      this.prefetchRig(obj);
    }
    return obj;
  }

  /** A newly-added object with a character rig: load its models at once (its head would otherwise pop in a frame late). */
  private prefetchRig(obj: GameObject) {
    const rig = (obj as { rig?: { modelIds?: () => number[] } }).rig;
    if (rig?.modelIds) this.world.prefetchModels?.(rig.modelIds());
  }

  /**
   * FUN_0047f4a0, the letterbox task: mode (DAT_00a3e7b4) 1 — the bars slide away over 40 frames (0.0025 a frame),
   * then 2 (gameplay); 3 — they slide back in, then 4; 0 / 5 — in at once (4); 6 — gone at once (2); 7 — back to the
   * previous mode. A new 1 starts the slide from 0, a new 3 from 40.
   */
  private stepHud(w: World) {
    const p = this.player;
    w.setHudMode ??= (n: number) => (this.player.hudMode = n);
    let m = p.hudMode;
    // a debug start already in play (EventPlayer.prime settled the mode to 2): words allowed, as the route left them
    if (!this.hudStarted) [this.hudStarted, this.wordsOn, this.hudPrev] = [true, m === 2, m === 2 ? 2 : this.hudPrev];
    if (this.hudPrev !== m) {
      if (m === 3) this.hudCount = 0x28;
      else if (m === 1) this.hudCount = 0;
    }
    let done = false;
    if (m === 0) [m, done, this.wordsOn] = [4, true, true];
    else if (m === 5) [m, done, this.wordsOn] = [4, true, false];
    else if (m === 6) [m, done, this.wordsOn] = [2, true, true];
    else if (m === 1) {
      this.wordsOn = true;
      if (this.hudCount++ === 0x28) [m, done] = [2, true];
    } else if (m === 3) {
      if (this.hudCount-- === 0) [m, done, this.wordsOn] = [4, true, false];
    } else if (m === 7) m = this.hudPrev;
    if (done || m !== 8) this.hudPrev = m;
    p.hudMode = m;
    const bars = m === 2 ? 0 : m === 1 || m === 3 ? 1 - Math.max(0, Math.min(0x28, this.hudCount)) / 0x28 : 1;
    w.hud = { mode: m, bars, wordsOn: this.wordsOn };
  }

  /** One frame. `enter`: Enter was pressed (skips a skippable scene, ends the title card early). */
  step(enter = false, enter2 = false) {
    const p = this.player, w = this.world;
    // Tutorial mode: the lesson task points the script at an entry of its block, or back to op 0x70's place
    const ls = w.lesson;
    if (ls?.jump !== undefined) {
      p.jumpEntry(ls.jump);
      ls.jump = undefined;
    }
    if (ls?.restore) {
      p.restoreCheckpoint();
      ls.restore = false;
    }
    // Drill mode: the drill task points the script at its ending entry (the record's +0x24 pair)
    const dr = w.drill;
    if (dr?.jump !== undefined) {
      p.jumpEntry(dr.jump);
      dr.jump = undefined;
    }
    w.sceneSkipped = (enter || enter2) && p.skip(); // skip_task: DAT_00a1112c for one frame (either player's Start)
    // the second light set (event ops 0x14–0x16) for the objects and the draw
    w.light2On = p.light2On === 1;
    w.spotLightsOn = p.spotLightsOn === 1;
    w.light2Ambient = p.light2Ambient;
    w.pointLights ??= Array<undefined>(16).fill(undefined);
    p.holdWaits = !anyonePlaying(w);
    // FUN_00452a30 / FUN_00452b60: moving fights pause while the shake is on (DAT_00a3b84c), except on screens 5 / 9 / 10
    // / 11 (FUN_0047ed90)
    // — and while nobody is playing (DAT_00a3b840 = 0: everyone at the continue countdown)
    p.shaking = ![5, 9, 10, 11].includes(w.screen ?? 6) && (this.shakeTimer > 0 || playerCount(w) === 0);
    p.step();
    this.updateCamera();
    for (const b of [this.body, this.body2]) {
      if (!b) continue;
      if (p.bodyHidden !== this.bodySeq.hidden) b.hide();
      if (p.bodyRoutine.seq !== this.bodySeq.routine) b.setRoutine(p.bodyRoutine.n);
      if (p.bodyShown.seq !== this.bodySeq.shown) b.shown = p.bodyShown.on;
    }
    this.bodySeq = { routine: p.bodyRoutine.seq, shown: p.bodyShown.seq, hidden: p.bodyHidden };
    w.clearChallenge = () => (p.challengeOn = 0); // FUN_004846d0: a hit clears DAT_0087b95c
    w.inFight = p.shot?.fight !== undefined;
    if (w.words) {
      w.words.bossMode = w.gameMode === 4;
      w.words.scale = w.gameMode === 4 ? 0.1 : w.words.difficultyScale(w.settings?.difficulty ?? 2);
    }
    this.boxes.applySetup(p.words, w);
    if (w.words) {
      w.words.putClamp(p.wordClamp); // event op 0x68
      w.words.op2f = p.op2f !== 0;
    }
    w.op2f = p.op2f; // DAT_00a143a8
    if (p.rankSave.seq !== this.rankSaveSeq) {
      this.rankSaveSeq = p.rankSave.seq;
      w.words?.saveRank(p.rankSave.n);
    }
    if (p.done) w.words?.saveRank(0); // FUN_0044e980: a rank saved for the boss is back for the next chapter
    w.sceneryWords = p.sceneryWords;
    w.rain = p.rain;
    if (p.fightCommands !== this.fightCommands) {
      this.fightCommands = p.fightCommands;
      w.attackLock = false; // FUN_0044f310 (op 0x30 0x21)
    }
    if (p.segmentStarts !== this.segments) {
      this.segments = p.segmentStarts;
      w.animFrame = 0; // FUN_0044eab0: DAT_00a143b0 = 0
      w.weaponHum = 0; // DAT_00a3b434
    }
    w.scene = p.sceneCount;
    w.block = p.block;
    for (; this.fightEnds < p.fightEnds; this.fightEnds++) {
      // FUN_004b29d0: the targets are dropped, the item timer ticks
      w.targets[0] = w.targets[1] = -1;
      itemTimerTick(w);
    }
    w.key = this.keys.shift();
    w.key2 = this.keys2.shift();
    if (w.screen === 5) demoTypist(w);
    w.camPath = this.base ? this.base.path : (p.shot?.pathId ?? -1);
    w.camTime = this.base ? this.base.time : p.timer;
    w.enter = enter;
    w.enter2 = enter2;
    w.defaultFloor = p.defaultFloor;
    w.fightCamDone = p.fightDone;
    // a debug start's props from the block before (EventPlayer.prime) — only those that take no word
    this.stepHud(w);
    for (const rec of p.carried.splice(0)) {
      // not the barrel stack (it spawns its barrels, with words, itself), the breakable box or the oil drum
      if (rec.type === 0x41 && ([0, 4, 14, 19, 25, 34, 37].includes(rec.kind))) continue;
      const obj = createObject(rec, this.world);
      if (obj && (rec.type !== 0x41 || obj instanceof Scenery) && !('wordFlags' in obj)) this.objects.push({ obj, type: rec.type });
    }
    for (; this.spawned < p.spawns.length; this.spawned++) this.add(p.spawns[this.spawned]!);
    // op 0x72: the tutorial's panels
    for (; this.paneled < p.panels.length; this.paneled++) {
      const q = p.panels[this.paneled]!;
      if (ls) this.objects.push({ obj: q.id === 0 && !q.kept ? new HingedPanel(q, w) : new Panel(q, ls, w), type: -1 });
    }
    w.skippable = p.skippable;
    // op 0x69 [0, 1]: Training mode's task (FUN_004a4330)
    if (p.training.seq !== this.trainingSeq) {
      this.trainingSeq = p.training.seq;
      this.objects.push({ obj: new TrainingTask(p.training, w), type: -1 });
    }
    for (; this.carded < p.missionCards.length; this.carded++) {
      const c = p.missionCards[this.carded]!;
      this.objects.push({ obj: new MissionCard(c.kind, c.frames, w.pe), type: -1 });
    }
    for (; this.challenged < p.challenges.length; this.challenged++)
      this.objects.push({ obj: new Challenge(p.challenges[this.challenged]!, w, () => (p.challengeOn = 0), () => p.challengeOn !== 0), type: -1 });
    rankQueue(w);
    w.attackCounts = p.attackCounts;
    w.active = 0;
    w.aims = [];
    w.sprites2d = undefined;
    for (const o of this.objects)
      if (!o.obj.dead) {
        w.updating = o.obj;
        o.obj.update(w);
      }
    w.updating = undefined;
    // an object that ends its fight's camera itself (DAT_00a3946d = 1): the script goes on next frame, before the camera
    if (w.fightCamDone && !p.fightDone) p.endFight();
    if (w.sceneLightSet) {
      Object.assign(p.light, w.sceneLightSet);
      w.sceneLightSet = undefined;
    }
    if (w.charLightSet) {
      Object.assign(p.light1, w.charLightSet);
      w.charLightSet = undefined;
    }
    if (w.lightFadeTo !== undefined) {
      p.fadeLights(w.lightFadeTo, 30);
      w.lightFadeTo = undefined;
    }
    // FUN_0040ed70: last frame's shots against what registered this frame
    // (none in the staff roll: a player in state 7 has no gun — its task FUN_00483c90 is empty)
    const shots = w.staffRoll ? [] : (w.shots ?? []);
    w.shots = [];
    if (shots.length) {
      // FUN_004840a0: a player who fired this frame — the gunshot @005181dc[p] (GUN5 for player 1, GUN4 for 2)
      // (item 13: 0x80000001 instead — a stop of channels the game does not use, so no shot is heard)
      if (!((w.items?.flags ?? 0) & 0x20)) for (const p of new Set(shots.map((s) => s.player))) w.sound?.(p === 0 ? 0x3416a9 : 0x3316a9);
      const targets = collectTargets(this.objects.map((o) => o.obj), w);
      for (const s of shots) {
        (w.cursors ??= [])[s.player] = { x: s.x, y: s.y };
        this.shotMarks.add(s.x, s.y, w.projScale, s.player);
        this.lastShot = resolveShot(s, targets, w, (o) => this.boxes.hasWordBox(o));
      }
    }
    if (w.bossCard === 0x1e) w.sound?.(0x436a9); // FUN_004251d0: the boss card comes in
    this.boxes.update(w);
    tickPlayers(w); // FUN_00451f20: rank update, grace timers
    // FUN_0040cda0: the fight is over once no enemy is left (not dying, nothing registered) — the camera then turns
    // back to the path and ends the fight (updateCamera)
    this.aims = w.aims;
    this.over = w.inFight && w.attackers === 0 && w.active === 0;
    this.objects = this.objects.filter((o) => !o.obj.dead);
    w.pushList = collectPushList(this.objects.map((o) => o.obj), w); // for the next frame's FUN_00410230
    w.frame++;
    w.animFrame = (w.animFrame ?? 0) + 1;
  }

  private trainingSeq = 0;
  private paneled = 0;

  /** Camera mode 0x60's (path, time) in use this frame (FUN_0040e4a0). */
  private base?: { time: number; path: number };

  private updateCamera() {
    const p = this.player, shot = p.shot, w = this.world;
    // Tutorial mode's lessons: camera mode (1, 3) on the eye / target FUN_0049b790 set (DAT_00a149e0 …)
    const lc = w.lesson?.cam;
    if (lc) {
      const c = cameraFromSample({ eye: [...lc.eye], target: [...lc.target], roll: 0 });
      this.camera = c;
      w.eye = c.eye;
      w.view = cameraView(c);
      w.player = [...lc.eye];
      return;
    }
    // the staff roll's camera (FUN_0041ec60; no script, so no camera commands)
    if (w.staffRoll) {
      const c = (this.camera = staffRollCamera(w.staffRoll));
      w.eye = c.eye;
      w.view = cameraView(c);
      w.player = [...c.eye];
      return;
    }
    // FUN_0040cb40 (ops 0x31 / 0x32 with 3): the camera shows its current eye / target (DAT_00a149e0 …) until the next
    // camera command — held as it was, unless an object writes them each frame (the boss daemon's death circle,
    // FUN_004b5f60), which then shows; the hit shake still moves the look
    if (p.cameraHeld && this.camera) {
      const o = w.cameraOverride;
      if (o) {
        const c = cameraFromSample({ eye: [...o.eye], target: [...o.target], roll: 0 });
        this.camera = c;
        w.eye = c.eye;
        w.view = cameraView(c);
      }
      this.stepShake(w);
      return;
    }
    // camera mode 0x20 (FUN_0040da30): a fixed eye and angles from @005984c0[n]
    if (p.fixedCamera !== undefined && w.pe) {
      const e = 0x005984c0 + p.fixedCamera * 0x18, pe = w.pe;
      const eye: [number, number, number] = [pe.f32(e), pe.f32(e + 4), pe.f32(e + 8)];
      const m = rotateXLocal(rotateYLocal(translateLocal(identity(), ...eye), pe.i32(e + 16) & 0xffff), pe.i32(e + 12) & 0xffff);
      const t = transformPoint(m, [0, 0, -1000]);
      const c = cameraFromSample({ eye, target: [t[0]!, t[1]!, t[2]!], roll: pe.i32(e + 20) & 0xffff });
      this.camera = c;
      w.eye = c.eye;
      w.view = cameraView(c);
      w.player = [eye[0], Math.fround(eye[1] - 15), eye[2]];
      w.camYaw = c.yaw;
      w.camPitch = c.pitch;
      return;
    }
    let s = shot ? this.sample(shot.pathId, shot.t) : undefined;
    this.base = undefined;
    w.fightCamAimed = false; // FUN_0040ca00 clears it each frame
    if (!shot || !s) return;
    // fight 7 (camera mode 0x21 [7] → FUN_0040d500, per frame FUN_0040d550): no fight state (DAT_00a39460 = 0), so
    // no aim and no end by FUN_0040cda0's rule — the camera is the stored path's eye and target at the fight's time;
    // DAT_00a3946d = 1 while nothing is registered (slots 0–3 of DAT_00a147e0 empty)
    const unaimed = shot.fight !== undefined && shot.fightKind === 7;
    if (unaimed) p.fightDone = !this.aims.length;
    // FUN_0040cda0: an aimed fight recomputes fightDone every frame, it is not sticky — while any enemy is registered
    // (this.aims, which includes a thrown object in flight) or still attacking, the fight camera re-engages (state 3).
    // Without this, after one enemy was cleared the camera stayed on the path and ignored a later one (Stage 3's gate:
    // the camera sat on the gate instead of turning to the zombie throwing from above).
    else if (shot.fight !== undefined && (this.aims.length > 0 || w.attackers > 0)) p.fightDone = false;
    const mode = unaimed ? 'path' : shot.fight !== undefined && !p.fightDone ? (this.over ? 'return' : 'fight') : 'path';
    // FUN_0040cfe0 (held fights: DAT_00a39468 < 0) / FUN_0040ce90 (the glide back): mode 0x60's route pair
    const b = p.fightBaseNow;
    // (and once that fight is over while its shot is still on: the camera stays at the base it glided back to — the
    // next camera command or FUN_0040cb40's hold takes over from there)
    if (b && (mode === 'return' || (mode === 'path' && shot.fight !== undefined && !unaimed) || (mode === 'fight' && shot.fightKind !== 6 && shot.fightKind !== 7))) {
      const bs = this.sample(b.path, b.time);
      if (bs) {
        s = bs;
        this.base = b;
      }
    }
    // FUN_0040d640 (each fight frame, FUN_0040cfe0): the eye is the base's — or, with camera mode 0x15's flag
    // (DAT_00a39473), eased there by 1/16 a frame from where it was ((base + 15 · eye) / 16)
    if (mode === 'fight' && p.fightEyeGlide && this.camera) {
      const e = this.glideEye ?? this.camera.eye, g = (a: number, b: number) => Math.fround((b + a * 15) / 16);
      this.glideEye = [g(e[0], s.eye[0]), g(e[1], s.eye[1]), g(e[2], s.eye[2])];
      s = { ...s, eye: this.glideEye };
    } else this.glideEye = undefined;
    // the player's position DAT_00a396a0 (set before the fight camera moves the eye)
    const fightEye = s.eye;
    const o = w.cameraOverride, speed = this.fightCam.turnSpeed;
    const r = this.fightCam.step(s, mode, this.aims);
    if (o) this.fightCam.override(o.eye, o.target, speed);
    w.fightCamAimed = !o && (r.aimed ?? false);
    if (!o && mode === 'return' && r.back) p.endFight();
    let c = cameraFromSample(o ? { eye: [...o.eye], target: [...o.target], roll: 0 } : r.cam);
    // FUN_0040c690: the look-at again through T(eye)·rotY(yaw)·rotX(pitch)·(0, shake, −1000) — the hit's shake
    // (DAT_00a3e7a4) tips it up and down; with 0 it gives the same angles, so only a shake rebuilds it
    if (this.shake !== 0) {
      const m = rotateXLocal(rotateYLocal(translateLocal(identity(), ...c.eye), c.yaw & 0xffff), c.pitch & 0xffff);
      const t = transformPoint(m, [0, this.shake, -1000]);
      c = cameraFromSample({ eye: c.eye, target: [t[0]!, t[1]!, t[2]!], roll: c.roll });
    }
    this.stepShake(w);
    this.camera = c;
    w.eye = c.eye;
    w.view = cameraView(c);
    // an object's own camera (DAT_00a3e768 = 1: a boss's book …) does not move the player: FUN_0040cda0's state 6 is
    // empty and DAT_00a396a0 stays the path's
    w.player =
      mode === 'path' && !unaimed // fight 7's player: FUN_00452b60, the path's eye − 15 in y
        ? (transformPoint(invert(o ? cameraView(cameraFromSample(r.cam)) : w.view), [0, -15, 0]).slice(0, 3) as [number, number, number])
        : [fightEye[0], Math.fround(fightEye[1] - 15), fightEye[2]];
    // an object that moves the player with its camera (the Stage 4 boss's arena: DAT_00a396a0 / a8 = the eye's x / z)
    const op = o?.player;
    if (op) w.player = [op[0], w.player[1]!, op[2]];
    w.camYaw = c.yaw;
    w.camPitch = c.pitch;
  }
}
