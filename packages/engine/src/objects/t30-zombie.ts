/**
 * Zombie: object type 0x30 (set-up `FUN_00441d80`, task `FUN_00442460`). The spawn record's tail
 * (obj +0x1394 → record +0x24) gives skeleton, kind, behaviour and each behaviour's parameters.
 * Per frame: behaviour @005a215c[obj +0x1314], position += velocity, pose + draw (FUN_004438b0), then the
 * motion counter advances unless frozen (obj +0x34 & 0x4000).
 * Behaviours ported: 18 `FUN_00446700` (play a motion, wait for a camera time, then the next behaviour),
 * 26 `FUN_00447380` (wait, leap along an arc to a target, land), 1 `FUN_00444520` (walk to the player, turning
 * towards them; within the near band → 2), 2 `FUN_00444770` (stand facing the player; when the player's attack
 * slot is free take it → 3; too close → 4), 3 `FUN_00444ac0` (pick an attack, walk in, swing, hit on the row's
 * frame) and 4 `FUN_00444ce0` (back off past the near band, free the slot → 2). Others hold still.
 * Behaviours 13 `FUN_00446080` (lie frozen with no word box — flags 0x4100 — until a camera time, get up with 0x411,
 * then 15 or 1), 14 `FUN_00446290` (walk for a number of frames, then 1) and 15 `FUN_00446350` (walk a set
 * distance, then 1). Behaviour 33 `FUN_00448310`: throw a held item — a projectile with its own word box (throwItems).
 * Behaviour 35 (0x23) `FUN_0044a310`: a scripted attack on its civilian (parent, +0x1398) — steps from the record
 * (extra data +4, or +8 when re-entered as the next behaviour, FUN_0044c1c0): {motion, start, repeats, kill frame};
 * on the kill frame the civilian gets the dead flag 0x4000000 (FUN_0044c380: its sound); after the last step, or
 * once the civilian is dead, the next behaviour (FUN_0044c080). Behaviour 43 is in no record.
 * Typed letters (FUN_004b32f0 → FUN_00442f30): each correct letter hits a body part (FUN_004b3a60) and shows the
 * impact effect (FUN_004430d0 → FUN_00411bc0 / FUN_00411ae0); the finished word kills: behaviour 6
 * `FUN_00443d70` (death motion by direction, FUN_00445320; attack slot freed) → 7 `FUN_00443f70` (sinks 0.04 a
 * frame for 120 frames, then gone); the live-enemy count (DAT_00a39546) drops when the death motion ends.
 * One-player rules only. No hit blood (FUN_00411df0 never runs on PC: DAT_005fa150 is never set — re/notes/overview.md,
 * effects pass). Voices: zombieVoice (FUN_00437ab0). Checked branch by branch: docs/stage1-branch-check.md.
 */
import { playerCount, playersIn, victimPlaying, zombieVictim } from '../core/two-players.ts';
import { identity, invert, lookAngles, mul, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformDir, transformPoint, translateLocal, readSteps, type CharNode, type Mat4, type SpawnRecord, type StepEntry } from '@ttotd/formats';
import { anglesFromMatrix, rotationMatrix, toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { pushTest, takePush, type Pushable } from '../core/push.ts';
import { HeldItem, onScreen } from './held-item.ts';
import { BloodPool, poolFloor } from './blood-pool.ts';
import { Splash } from './water.ts';
import { FlyingHead, GroundEffect, WaterRing } from './effects.ts';
import { partSphere, partView } from '../core/shot.ts';
import { ThrownItem } from './thrown-item.ts';
import { ChestCreature } from './chest-creature.ts';
import type { WordOwner } from './wordbox.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { statsOf } from '../core/stats.ts';

type Vec3 = [number, number, number];

/** FUN_004371d0: turn angle `cur` towards `target` by at most `step` (Sega units), the short way round. */
export function turnTowards(cur: number, target: number, step: number): number {
  const a = cur & 0xffff, b = target & 0xffff;
  const d = a - b;
  const abs = d < 0 ? b - a : d;
  let up = b - a + 0x10000;
  if (up < 0) up = d - 0x10000;
  let down = d + 0x10000;
  if (down < 0) down = b - a - 0x10000;
  if (abs <= step || up <= step || down <= step) return b;
  if (a < b) return down < abs ? a - step : a + step;
  return abs <= up ? a - step : a + step;
}

/** FUN_00443be0's gravities (0xbda740da a crawling half's, 0xbe2740da). */
const [DROP_HALF, DROP] = [...new Float32Array(new Uint32Array([0xbda740da, 0xbe2740da]).buffer)] as [number, number];
/** @004f1038: the leaps' gravity. */
const G = Math.fround(0.027222221717238426);

/** FUN_0040bd10's heading: Sega angle of direction (dx, dz) on the ground. */
export const heading = (dx: number, dz: number) => toAngle(Math.atan2(dx, dz));

const view = (b: Uint8Array | undefined) => (b ? new DataView(b.buffer, b.byteOffset, b.byteLength) : undefined);
const f32 = Math.fround;
/** @004e5450: the +0x131c bit a lost part sets (0xff: none). */
const LOST_BITS = [255, 255, 0, 1, 1, 1, 2, 2, 2, 255, 255, 255, 255, 255, 255, 255];

/** Thrower hands (FUN_00448310 / FUN_00449980): item model ranges on joints 5 / 8 (exclusive), the empty-hand models,
 * and what to subtract from the hand model to get the thrown item's model. Skeleton 0x14: the difference + 0x275, and
 * a difference of 0 a random axe 0x276 + rand % 3. */
const HANDS: Record<number, { j5: [number, number]; j8: [number, number]; empty5: number; empty8: number; item5: number; item8: number }> = {
  1: { j5: [0x1ef3, 0x1ef7], j8: [0x1eed, 0x1ef1], empty5: 0x1ef9, empty8: 0x1ef3, item5: 0x20, item8: 0x1d },
  0x13: { j5: [0x221e, 0x2224], j8: [0x2216, 0x221c], empty5: 0x221c, empty8: 0x2214, item5: 0x1fae, item8: 0x1fa6 },
  0x14: { j5: [0x2250, 0x2255], j8: [0x2249, 0x224e], empty5: 0x224e, empty8: 0x2248, item5: 0x2251, item8: 0x224a },
};

/** FUN_00441b00: motion → [footstep sound, the frames it plays at]. */
const FOOTSTEPS: Record<number, [number, number[]]> = {
  0xb: [0x2616a9, [10, 20, 30, 1]],
  0xb5: [0x2616a9, [9, 0x1b]],
  0xc5: [0x2916a9, [6, 0x24]],
  0x131: [0x2916a9, [6, 0x24]],
  0x125: [0x2916a9, [7, 0x12]],
  0x1d5: [0x2616a9, [6, 0x15]],
  0x1e8: [0x2916a9, [2, 0x1a]],
  0x1ea: [0x3c16a9, [0x1e]],
  0x1eb: [0x3d16a9, [0x11, 0x32]],
  0x2de: [0x2616a9, [4, 0x14]],
  0x330: [0x3c16a9, [0x28]],
  0x333: [0x3c16a9, [0x28]],
  0x339: [0x2916a9, [8, 0x1b]],
  0x3db: [0x2616a9, [8, 0x20]],
  0x3dc: [0x2616a9, [2, 0x1a]],
  0x401: [0x2616a9, [6, 0x25]],
};

/** Drill mode's block (DAT_00a3e760 = 3 / DAT_00a10c08 = 7: DAT_00a11874), else 0. */
/**
 * FUN_004438b0: a drill before its GO (flag 0xf1, DAT_00a397b1) and once its ending script runs (0xf3, DAT_00a397b3) —
 * its zombies hold their pose.
 */
const poseHeld = (w: World) => !!w.drill && (w.flags[0xf1] !== 1 || !!w.flags[0xf3]);
const drillBlock = (w: World) => (w.drill ? (w.block ?? 0) : 0);

/** FUN_004ab7e0: Drill block 1's throw rhythm by player 1's hits landed (DAT_00a143e6). */
function throwRhythm(w: World): number {
  const s = statsOf(w).shots;
  if (s < 0x21) return 0x3c;
  if (s < 0x41) return 0x37;
  if (s < 0x61) return 0x32;
  if (s < 0x81) return 0x2d;
  return s > 0xdc ? 0x1e : 0x28;
}

export class Zombie implements GameObject, WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement;
  readonly skeleton: number;
  kind: number;
  behaviour: number; // +0x1314
  state = 0; // +0x1316
  hp: number;
  /** obj +0x34 (record param | 1). */
  flags: number;
  vel: Vec3 = [0, 0, 0]; // +0x4c
  private acc: Vec3 = [0, 0, 0]; // +0x58
  private wait = 0; // +0x1338
  private target: Vec3 = [0, 0, 0]; // +0x1378
  private gravity = 0; // +0x1384
  private airFrames = 0; // +0x1334
  private hold = 0; // +0x1354
  /** Word box anchor: joint 1 in view space (+0x10c) and world space (+0x100, y + 4 by FUN_00436f00). */
  anchor?: Vec3;
  worldAnchor?: Vec3;
  /** Word flags (+0x194 = @005a2848[0x30] | 0x30000000). */
  wordFlags = 0x30000001;
  /** FUN_004b1cd0: a word set by its creator (Tutorial mode). */
  fixedWord?: string;
  boxStays?: boolean;
  dead?: boolean;
  /** Player being attacked (+0x121), −1 none. */
  victim = -1;
  /** Behaviour 0x17 (FUN_00446cf0): the camera time it surfaces and attacks at (+0x1334). */
  private surfaceCue = -1;
  /** Attack row in use (+0x131e). */
  private attackRow = 0;
  /** Damage state (+0x131c; low 3 bits: arms lost). */
  private damage = 0;
  /** Second flag word (+0x1370). */
  flags2 = 0;
  secondLight?: boolean;
  /** Queue places (+0x1321 among all queued zombies, −1 until ranked; +0x1322 among those not backing off) and the
   * band's allowance (+0x135c, FUN_00445750 from event op 0x0F's counts). */
  private queuePlace = -1;
  private queueReady = 0;
  private allowance = 0;
  /** Where it stood when the attack began (+0x13dc) and the point it attacks (+0x13e8). */
  private spot: Vec3 = [0, 0, 0];
  private attackPoint: Vec3 = [0, 0, 0];
  /** Back-off frames (+0x1338). */
  private backTimer = 0;
  /** Body part hit per player (+0x190), parts already hit (+0x284 + part·0x90, bit 0x100). */
  private hitPart = [0, 0];
  private partsHit = new Set<number>();
  /** Impact effects (FUN_00411ae0 tasks): body part, frame 0–24. */
  private sparks: { part: number; frame: number; scale?: number }[] = [];
  /** Sink timer of behaviour 7 (+0x1334). */
  private sinkTimer = 0;
  /** Behaviour 15: distance to walk (+0x1374) and where it started (+0x13c4). */
  private walkDistance = 0;
  private walkStart: Vec3 = [0, 0, 0];
  private readonly tail?: Uint8Array;
  private items: DrawItem[] = [];

  /** The object that created it (+0x1398): a civilian it attacks. */
  readonly parent?: GameObject;
  /** Behaviour 35: step lists (+4 / +8), the list in use and the current step (+0x139c), motion (+0x1324),
   * repeats (+0x1354), kill frame (+0x1358). */
  private readonly steps?: [StepEntry[] | undefined, StepEntry[] | undefined];
  /** Raw data lists (+4 / +8) for behaviours 34 / 40. */
  private readonly lists?: [Uint8Array | undefined, Uint8Array | undefined];
  /** Behaviour 34: reach distance (+0x1374) and signal flag (+0x1354); behaviour 40: the point (+0x13c4). */
  private reach = 0;
  /** Behaviour 39: not drawn, and the flags to restore when released (+0x1354). */
  private hidden = false;
  private savedFlags = 0;
  private reachSignal = 0;
  private walkTo: Vec3 = [0, 0, 0];
  /** Behaviour 37: the item in its hands (+0x13a0), the throw mode for it (+0x135c), the step value (+0x1358) and
   *  the next step's offset in the raw list (+0x139c). Behaviour 38 keeps its mode in stepValue too. */
  item?: HeldItem;
  private itemMode = 0;
  private stepValue = 0;
  private stepOff = 0;
  private stepList: StepEntry[] = [];
  private stepIdx = 0;
  private stepMotion = 0;
  private stepRepeats = 0;
  private killFrame = -1;

  constructor(rec: SpawnRecord, w: World, parent?: GameObject) {
    this.parent = parent;
    this.steps = rec.steps;
    this.lists = rec.lists;
    this.tail = rec.tail;
    const t = rec.tail ?? new Uint8Array(4);
    this.skeleton = (t[0]! << 24) >> 24;
    this.kind = (t[1]! << 24) >> 24;
    this.behaviour = (t[2]! << 24) >> 24;
    this.hp = rec.hp;
    // FUN_00441d80: +0x1370 = (short) record word 8 (+0x131a) | 0x60000000
    this.flags2 = ((rec.flagsWord ?? 0) | 0x60000000) >>> 0;
    this.secondLight = (this.flags2 & 0x20) !== 0; // FUN_00441f90: +0x38 | 8
    this.flags = (rec.param | 1) >>> 0;
    // FUN_00441f90: record param 2 — a thrower that stays once its hands are empty; 4 — on the boat it turns to the
    // player; 8 — its place is kept relative to the boat (FUN_0044df30)
    this.staysPut = (this.flags & 2) !== 0;
    this.turnsOnBoat = (this.flags & 4) !== 0;
    this.flags = (this.flags & ~6) >>> 0;
    // record param 0x20 — no word box (+0x194 | 0x400), the bit cleared
    if (this.flags & 0x20) {
      this.flags = (this.flags & ~0x20) >>> 0;
      this.wordFlags = (this.wordFlags | 0x400) >>> 0;
    }
    this.place = { pos: [...(rec.pos ?? [0, 0, 0])], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[this.skeleton]!, this.skeleton, 0x3f5, w.motions, w.skins[this.skeleton]);
    this.rig.order = 1; // obj +0x200 = 1: rotX, rotZ, rotY
    if (this.flags & 8) {
      this.boatSpot = { pos: [...this.place.pos] as Vec3, yaw: this.place.angles[1]! };
      this.flags2 = (this.flags2 | 0x10100000) >>> 0;
      this.flags = (this.flags & ~8) >>> 0;
      this.placeOnBoat(w);
    }
    if (this.skeleton === 2 || this.skeleton === 3) {
      // its weapon hums (one loop for all of them); skeleton 2 idles one cycle before it asks to attack
      if (this.skeleton === 2) this.flags2 = (this.flags2 | 0x400) >>> 0;
      this.flags = (this.flags | 0x400) >>> 0;
      if (!w.weaponHum) w.sound?.(this.skeleton === 2 ? 0x4d17a9 : 0x1f25a9);
      w.weaponHum = (w.weaponHum ?? 0) + 1;
      this.hums = true;
    }
    if (this.skeleton === 0x12) {
      // unseen at first and out of reach (0x100): it shows itself after 100 frames, or at once when it attacks
      this.unseen = { wait: 100, alpha: 0 };
      this.flags2 = (this.flags2 & 0x9fffffff) >>> 0;
      this.flags = (this.flags | 0x48500) >>> 0;
      w.addObject?.(new OuterFigure(this, w));
    }
    if (this.skeleton === 10) w.prefetchModels?.(ChestCreature.models);
    if (this.skeleton === 0xc) {
      // FUN_00441f90: its legs can come off; kind 4 has none from the start (FUN_0044d1d0: a crawling half)
      this.flags2 = (this.flags2 | 0x80) >>> 0;
      if (this.kind === 4) {
        this.flags2 = (this.flags2 | 0x6000000) >>> 0;
        this.dropLegs(0x20f0);
      }
    }
    // type 0x18 (FUN_0044c520): it rides the last type-0x13 sub-8 model (DAT_00a11920) — its task FUN_0044c550
    if (rec.type === 0x18) this.ride = w.rideFrame;
    w.enemies++; // FUN_00441d80: DAT_00a39546 + 1, DAT_00a3ba4a + 1 (not for behaviour 0x1f)
    if (this.behaviour !== 0x1f) w.attackers++;
  }

  /** Parts by pair (@005ea9fc): head, arms, legs. */
  private static readonly PART_PAIRS = [[2, 1], [3, 4], [6, 7], [10, 11], [13, 14]] as const;

  /** FUN_004b32f0 (word flag 1 branch) for a correct letter: hit bits, part (FUN_004b3a60). */
  letterHit(w: World, player: number) {
    this.flags = (this.flags | (1 << (player + 1)) | 0x1008) >>> 0;
    // FUN_004b3a60: head and arms only (3 pairs) within 28 of the player or for kind 4; farther, the legs too (5)
    const e = w.player ?? w.eye;
    const far = Math.hypot(this.place.pos[2] - e[2], this.place.pos[0] - e[0]) > 28 && this.kind !== 4;
    const pair = Zombie.PART_PAIRS[w.rand() % (far ? 5 : 3)]!;
    let i = 1;
    while (i > 0 && this.partsHit.has(pair[i]!)) i--;
    // skeleton 10: a letter never hits the chest (the head instead) — only the finished word opens it (wordDone)
    const part = this.skeleton === 10 && pair[i] === 1 ? 2 : pair[i]!;
    this.partsHit.add(part);
    this.hitPart[player] = part;
  }

  /** FUN_004b31f0's cursor: the part this letter hit. */
  hitPartView(w: World, player: number) {
    const j = this.hitPart[player]!;
    return j > 0 ? partView(this.rig, j, w) : undefined;
  }

  /**
   * The word is complete: head hit, hp 0, dead flag. Skeleton 10 (word flag 0x20000000): the chest is hit instead and
   * it is not dead yet — the hit opens it (hitEntry → behaviour 0x19); the attack timer goes on (false).
   */
  wordDone(_w: World, player: number): boolean {
    if (this.skeleton === 10 && this.wordFlags & 0x20000000) {
      this.hitPart[player] = 1;
      return false;
    }
    this.hitPart[player] = 2;
    this.hp = 0;
    this.flags = ((this.flags & ~0x1001) | 0x4000000) >>> 0;
    return true;
  }

  /** FUN_00442f30 (with FUN_00436750): process this frame's hits; a dead flag starts the death. */
  private takeHits(w: World) {
    if (!(this.flags & 8)) return;
    const shots = [0, 1].map((p) => (this.flags & (1 << (p + 1)) ? this.hitPart[p]! : 0));
    this.flags = (this.flags & ~(8 | 2 | 4)) >>> 0;
    if (this.flags & 0x100) return;
    // FUN_00436750 → FUN_00436890 per player hit: the part's damage (models, lost limbs) and the result type
    shots.forEach((part, p) => {
      if (part > 0) {
        this.hitResult[p] = this.partDamage(w, part);
        statsOf(w, p).shots = Math.min(0x7fff, statsOf(w, p).shots + 1); // FUN_00436890: DAT_00a143e6 + 1
      }
    });
    for (let p = 0; p < shots.length; p++) {
      const part = shots[p]!;
      if (part <= 0) continue;
      this.lastResult = this.hitResult[p]!; // +0x1368
      this.flags2 &= ~0x400;
      const res = this.hitResult[p];
      this.hitEffect(w, part, res);
      if (res === 1 || res === 3 || res === 4) this.kindByArms(w); // FUN_004430d0 → FUN_004432f0
      if (res === 5) w.sound?.(this.skeleton === 2 ? 0xf16a9 : 0x1116a9); // FUN_004430d0: a part already done
      if (this.flags2 & 0x80000000) continue;
      if (!(this.flags & 0x4000000)) {
        this.hitEntry(w, p);
        if (this.hitResult[p] !== 5) zombieVoice(w, this.skeleton, 0); // FUN_00437ab0(obj, 0): the hit voice
        continue;
      }
      this.flags2 = (this.flags2 | 0x80000000) >>> 0;
      zombieVoice(w, this.skeleton, part === 2 ? 2 : 1); // FUN_00442f30 → FUN_00437ab0: the death voice (2 by the head)
      if (!(this.flags2 & 0x4000)) {
        this.state = 0;
        this.behaviour = this.behaviour === 0x34 || this.flags2 & 0x100000 || this.kind === 5 || this.kind === 6 ? 9 : 6;
      }
    }
  }

  /**
   * FUN_004430d0 (weapon 1) at the hit part, by the result: 1 (a new wound) the flash at 0.75, 2 (nothing new) at 0.5,
   * 3 / 4 (the part comes off) at 1; 5 (a part already done) no flash but sparks of kind 3 (skeleton 3: 0x51); 0 nothing.
   * A helmet knocked off (the head's model now 0x210f): it flies (0x210e), sparks of kind 2, the voice, no flash.
   */
  private hitEffect(w: World, part: number, res: number | undefined) {
    const v = partView(this.rig, part, w), at = v && (transformPoint(invert(w.view), v) as Vec3);
    const j = this.rig.joints[2]?.matrix;
    if (res === 1 && part === 2 && this.rig.modelOverride.get(2) === 0x210f && j) {
      zombieVoice(w, this.skeleton, 3);
      const [ax, ay] = anglesFromMatrix(j);
      w.addObject?.(new FlyingHead(w, [j[12]!, j[13]!, j[14]!], [ax, ay], 0x210e, this.skeleton));
      if (at) w.addObject?.(new GroundEffect(w, { pos: at, kind: 2, facing: 1 }));
      w.sound?.(0x1116a9);
      return;
    }
    const scale = res === 1 ? 0.75 : res === 2 ? 0.5 : res === 3 || res === 4 ? 1 : 0;
    if (scale) this.sparks.push({ part, frame: 0, scale });
    if (res === 5 && at) w.addObject?.(new GroundEffect(w, { pos: at, kind: this.skeleton === 3 ? 0x51 : 3, facing: 1 }));
  }

  /**
   * FUN_004432f0: the kind (+0x1310: motion and attack set) from the arm models (joints 5 and 8) after a hit —
   * skeleton 1: kept while either arm shows a damaged model (0x1ef4–0x1ef6 / 0x1eee–0x1ef0), else 0; 2: 1 / 2 by how
   * many arms show 0x1f1f / 0x1f19, else 0 (with a groan); 0xe: kept while joint 5 is 0x21a2, else 0; 0x13 / 0x14
   * (not kinds 5 / 7): kept while an arm shows one of its damage ranges, else 0; others: kept. Then with flags2 0x40,
   * kind 0 and both arms lost (+0x131c bits @004e5455 / @004e5458): kind 5 (armless), flags2 0x40 off.
   */
  private kindByArms(w: World) {
    const m5 = this.rig.model(5), m8 = this.rig.model(8);
    const inR = (v: number, lo: number, hi: number) => lo < v && v < hi;
    let keep = true;
    switch (this.skeleton) {
      case 1:
        keep = inR(m5, 0x1ef3, 0x1ef7) || inR(m8, 0x1eed, 0x1ef1);
        break;
      case 2: {
        const c = (m5 === 0x1f1f ? 1 : 0) + (m8 === 0x1f19 ? 1 : 0);
        if (c) this.kind = c;
        keep = c !== 0; // c = 0: kind 0
        if (!keep) this.stopHum(w);
        break;
      }
      case 0xe:
        keep = m5 === 0x21a2;
        break;
      case 0x13:
      case 0x14:
        keep = this.kind === 7 || this.kind === 5 || inR(m5, 0x221e, 0x2224) || inR(m8, 0x2216, 0x221c) || inR(m5, 0x2250, 0x2255) || inR(m8, 0x2249, 0x224e);
        break;
    }
    if (!keep) this.kind = 0;
    const pe = w.pe;
    const bit = (a: number) => 1 << ((pe ? pe.u8(a) : 0) & 0x1f);
    const dmg = (this.damage << 24) >> 24;
    if (this.flags2 & 0x40 && this.kind === 0 && dmg & bit(0x004e5455) && dmg & bit(0x004e5458)) {
      this.kind = 5;
      this.flags2 &= ~0x40;
    }
  }

  /** +0x1368: the last hit's result (FUN_00442f30). +0x131d: which side was hit (part 1 or 2). */
  private lastResult = 0;
  private side = 0;

  /** FUN_004434a0 for player p's hit on a living zombie: the result decides whether it flinches. */
  private hitEntry(w: World, p: number) {
    let part = this.hitPart[p]!;
    if (part === 2) this.side = 2;
    if (part === 1) this.side = 1;
    if (this.hitResult[p] === 2) {
      this.hitResult[p] = 1;
      const r = w.rand() % 3;
      part = this.skeleton === 10 && r === 1 ? 2 : r;
      this.hitPart[p] = part;
    }
    const res = this.hitResult[p];
    if (res === 1) {
      if (this.skeleton === 10 && part === 1 && !(this.flags & 0x400)) {
        // a hit in the chest finishes it at once: the creature inside comes out (behaviour 0x19)
        this.flags = (this.flags | 0x4000400) >>> 0;
        this.behaviour = 0x19;
        this.state = 0;
        return;
      }
    } else if (res !== 3) {
      if (res === 4) return; // FUN_0044d1b0 on parts 1 / 9 — cut in two: FUN_00436890 never gives a 4, so it cannot happen when typing
      if (this.skeleton !== 0x12 && this.skeleton !== 3) return;
    }
    this.flinch(w, part);
  }

  /**
   * FUN_004435b0: the flinch motion @005a263c[skeleton][kind][@004e79f0[part]]. Parts < 9: on channel 1 over joint 1's
   * subtree (the body above the hips) for 10 frames back (20 after a lost limb, +0x1368 = 3), flags2 0x1000; with
   * flags2 0x100 instead the motion set's [4 + side] held there. Legs (≥ 9) or flags2 0x800: the whole body plays it
   * (flags2 0x2000). Object flag 0x40000000 meanwhile (behaviours leave the motion alone; FUN_00443750 clears it).
   */
  private flinch(w: World, part: number) {
    const pe = w.pe;
    if (!pe || part === 0 || this.flags & 0x10002000) return;
    const t = pe.u32(0x005a263c + this.skeleton * 4);
    if (!t) return;
    const kindTable = pe.u32(t + this.kind * 4);
    if (!kindTable) return;
    const motion = pe.u32(kindTable + pe.u16(0x004e79f0 + part * 2) * 4);
    if (this.behaviour === 3 && this.state === 2) {
      this.behaviour = 4;
      this.state = 0;
    }
    if (part < 9 && !(this.flags2 & 0x800)) {
      if (!(this.flags2 & 0x100)) {
        this.flags2 |= 0x1000;
        this.rig.overlay(1, motion, 0, 1, this.lastResult === 3 ? 0x14 : 10);
        this.flags = (this.flags | 0x40000000) >>> 0;
        return;
      }
      const set = w.motionSet(this.skeleton, this.kind);
      const m = set?.[4 + this.side];
      if (m !== undefined) this.rig.overlayHold(1, m, 0, 10);
      if (this.side !== 0) {
        this.flags |= 0x2000;
        if (this.kind !== 4 && this.hp > 0) {
          this.flags2 |= 0x200;
          this.flags = (this.flags | 0x40002000) >>> 0;
          return;
        }
      }
    } else {
      this.flags2 = ((this.flags2 & ~0x1000) | 0x2000) >>> 0;
      this.rig.play(motion);
    }
    this.flags = (this.flags | 0x40000000) >>> 0;
  }

  /** FUN_00443750 (each frame first): the flinch flags clear by the motions' progress; then 0x40000000 goes. */
  private flinchDone(w: World) {
    if (!(this.flags & 0x40000000)) return;
    const r = this.rig;
    if (this.lastResult === 3) {
      if (this.flags2 & 0x1000 && r.active === 0) this.flags2 &= ~0x1000;
      if (this.flags2 & 0x2000 && r.ended) this.flags2 &= ~0x2000;
    } else {
      if (this.flags2 & 0x1000 && (r.active === 0 || Math.trunc(w.motions.frames(r.motion1) / 4) <= r.frame1)) this.flags2 &= ~0x1000;
      if (this.flags2 & 0x2000 && (r.ended || Math.trunc(w.motions.frames(r.motion) / 4) <= r.frame)) this.flags2 &= ~0x2000;
    }
    if (!(this.flags2 & 0x3000)) this.flags = (this.flags & ~0x40000000) >>> 0;
  }

  /** Per part: hits taken (node +0x29c) and finished (node +0x74 bit 0x80000000); hit result per player (DAT_00a14040). */
  private partHits = new Map<number, number>();
  private partDone = new Set<number>();
  readonly hitResult = [0, 0];

  /**
   * FUN_00436890 (typing mode, full gore assumed — DAT_00a3c1e3 0): the hit part's row in @004e7898[skeleton] (6 i16
   * per part) at the part's hit count n: m = row[n], next = row[n + 1]. next 0 — the last level: m = 2 → result 5,
   * else 2, and (part 1 at hp < 1: 3, model m, its children gone) or a part not yet done with m ≠ 0: 1, model m, n+1,
   * done; next 1 — the limb comes off: 2, then (not done) 3, model m, the children gone, done; next 2 → 5; next
   * another model → 1, model m, n + 1 (part 1 only while levels remain). Flag 0x800 → 0; a dead zombie's 2 → 0. At
   * hp < 1: the head (part 2, hit fewer than twice, result ≠ 5, skeletons other than 3 / 0x12 / 0x18) blows off one time
   * in four (rand & 3 = 0: model 0, the burst FUN_00411ab0 and the flying head FUN_00437500). Each hit costs 0x23 hp
   * unless flag 0x1000 (a letter sets it). 
   */
  private partDamage(w: World, part: number): number {
    const pe = w.pe;
    if (!pe) return 0;
    const table = pe.u32(0x004e7898 + this.skeleton * 4);
    const n = this.partHits.get(part) ?? 0;
    const row = (k: number) => pe.i16(table + (part * 6 + k) * 2);
    const m = row(n), next = row(n + 1);
    const loseHp = () => {
      if (!(this.flags & 0x1000)) this.hp -= 0x23; // FUN_00436c50
    };
    const done = () => this.partDone.add(part);
    let result = 0;
    if (next === 0) {
      if (m === 2) result = 5;
      else {
        result = 2;
        loseHp();
        if (part === 1) {
          if (this.hp < 1 && !(this.flags & 0x400)) {
            result = 3;
            this.setPartModel(w, 1, m, n);
            this.loseChildren(1);
            done();
          }
        } else if (!this.partDone.has(part) && m !== 0) {
          result = 1;
          this.setPartModel(w, part, m, n);
          this.partHits.set(part, n + 1);
          done();
        }
      }
    } else if (next === 1) {
      result = 2;
      loseHp();
      if (!(this.flags & 0x400) && (this.skeleton !== 0xc || this.flags2 & 0x80 || part < 9) && !this.partDone.has(part)) {
        result = 3;
        this.setPartModel(w, part, m, n);
        this.loseChildren(part);
        done();
      }
    } else if (next === 2) result = 5;
    else {
      result = 1;
      loseHp();
      let levels = Infinity;
      if (this.hp > 0 && part === 1) {
        levels = 0;
        while (pe.i16(table + (6 + levels) * 2) > 2) levels++;
      }
      if (!(levels <= n + 1)) {
        this.setPartModel(w, part, m, n);
        this.partHits.set(part, n + 1);
      }
    }
    if (result === 5) loseHp();
    if (this.flags & 0x800) result = 0;
    if (this.flags & 0x4000000) {
      if (result === 2) result = 0;
      return result; // already dead (a finished word sets the flag first): no head burst
    }
    if (this.hp < 1) {
      const sk = this.skeleton;
      if (sk !== 3 && sk !== 0x12 && sk !== 0x18 && part === 2 && (this.partHits.get(2) ?? 0) < 2 && result !== 5 && (w.rand() & 3) === 0) {
        // FUN_00411ab0(obj, 2): the burst at the head (FUN_004119d0 — the impact flash at full size); FUN_00437500:
        // the head flies off (objects/effects.ts FlyingHead, its model +0x330 before it is taken off)
        this.sparks.push({ part: 2, frame: 0, scale: 1 });
        const j = this.rig.joints[2];
        const model = this.rig.modelOverride.get(2) ?? j?.node.model ?? 0;
        if (j && model > 1) {
          const [ax, ay] = anglesFromMatrix(j.matrix);
          w.addObject?.(new FlyingHead(w, [j.matrix[12]!, j.matrix[13]!, j.matrix[14]!], [ax, ay], model, sk));
        }
        this.setPartModel(w, 2, 0, this.partHits.get(2) ?? 0);
      }
      this.flags = (this.flags | 0x4000000) >>> 0;
    }
    return result;
  }

  /** FUN_00436c70: the part's model (0 / 1: none); a row's next 0 or 1 marks the part lost in +0x131c (@004e5450). */
  private setPartModel(w: World, part: number, model: number, n: number) {
    if (this.flags & 0x200) return;
    this.rig.modelOverride.set(part, model <= 1 ? 0 : model);
    const next = w.pe!.i16(w.pe!.u32(0x004e7898 + this.skeleton * 4) + (part * 6 + n + 1) * 2);
    if (next === 0 || next === 1) this.damage |= 1 << (w.pe!.u8(0x004e5450 + part) & 0x1f);
  }

  /** FUN_00436e40 / FUN_00436e80: every node below the part loses its model (and marks its lost bit). */
  private loseChildren(part: number) {
    const find = (n: CharNode): CharNode | undefined => (n.joint === part ? n : n.children.map(find).find(Boolean));
    const node = find(this.rig.type.root);
    const drop = (c: CharNode) => {
      this.damage |= 1 << ((LOST_BITS[c.joint] ?? 0xff) & 0x1f);
      this.rig.modelOverride.set(c.joint, 0);
      c.children.forEach(drop);
    };
    node?.children.forEach(drop);
  }

  /** FUN_0044d4f0(9): the second branch of the skeleton (joint 9, the hips, and below) loses its models; then `hips`. */
  private dropLegs(hips: number) {
    const drop = (c: CharNode) => {
      this.rig.modelOverride.set(c.joint, 0);
      c.children.forEach(drop);
    };
    const legs = this.rig.type.root.children[1];
    if (!legs) return;
    drop(legs);
    this.rig.modelOverride.set(legs.joint, hips);
  }

  /** FUN_00437410: angle `a` within ±range of `centre`. */
  private static within(a: number, centre: number, range: number) {
    const d = (((a - centre) & 0xffff) + 0x8000) % 0x10000 - 0x8000;
    return Math.abs(d) <= range;
  }

  /**
   * FUN_00445170: kind 4 (crawling) 0x43d or 0x453, or 0x413 from frame 0x19 (flags2 0x2000000 and 0x8000000); kinds 5 / 6
   * without a side 0x414; the others: flag 0x1000000 — a zombie on a ledge — falls over it with motion 0x432 (then
   * behaviour 12); while it holds its civilian the scene's own (heldDeath); skeleton 10 once its creature is out
   * (flags2 0x8000) none; skeletons 0xf–0x11 in the water (flags2 0x100000) 0x414; else FUN_00445320 by direction.
   */
  private pickDeathMotion(w: World) {
    const f2 = this.flags2, sk = this.skeleton;
    let m: number | undefined, start = 0;
    if (this.kind === 4) {
      if (f2 & 0x2000000 && f2 & 0x8000000) [m, start] = [0x413, 0x19];
      else m = w.rand() & 1 ? 0x453 : 0x43d;
    } else if (this.kind === 5 || this.kind === 6) {
      if (!(f2 & 7)) m = 0x414;
    } else if (this.flags & 0x1000000) m = 0x432;
    else if (this.heldDeath) m = this.heldDeath;
    else if (sk === 10 && f2 & 0x8000) m = 0;
    else if (sk >= 0xf && sk <= 0x11 && f2 & 0x100000) m = 0x414;
    if (m === undefined) this.pickDeathByDirection(w);
    else if (m) this.rig.blendTo(m, start, 5);
    this.flags = (this.flags & ~0x4000) >>> 0;
    this.deathTable(w);
  }

  /** +0x136c & 8 / 0x10 / 0x40 / 0x80: the death in the grip of a scene with a civilian (set by its motions). */
  private get heldDeath(): number {
    const g = this.grip;
    return g & 8 ? 0x1d3 : g & 0x10 ? 0x1cc : g & 0x40 ? 0x2a2 : g & 0x80 ? 0x252 : 0;
  }
  private grip = 0;
  /** The step's motion marks the grip (FUN_0044a310; 0x25d and 0x2a0 only as the first step). */
  private markGrip(m: number, first: boolean) {
    this.grip |= m === 0x1ca || m === 0x1ce ? 0x10 : m === 0x1d2 ? 8 : first && m === 0x25d ? 0x80 : first && m === 0x2a0 ? 0x40 : 0;
  }

  /** +0x131f: this zombie's weapon hums. FUN_00445700: it stops; the last one stops the loop. */
  private hums = false;
  stopHum(w: World) {
    if (!this.hums) return;
    this.hums = false;
    if (w.weaponHum === 1) w.sound?.(this.skeleton === 2 ? 0x4e17a9 : 0x2025a9);
    w.weaponHum = Math.max(0, (w.weaponHum ?? 0) - 1);
  }

  /** +0x38 & 0x10 / 0x20 (record param 2 / 4). */
  private readonly staysPut: boolean;
  private readonly turnsOnBoat: boolean;
  /** FUN_0044df30: its place relative to the boat (+0x13dc, +0x1360). */
  private readonly boatSpot?: { pos: Vec3; yaw: number };
  private placeOnBoat(w: World) {
    const b = w.boat, s = this.boatSpot;
    if (!b || !s) return;
    const yaw = b.angles[1] + 0x8000;
    this.place.pos = [...transformPoint(rotateYLocal(translateLocal(identity(), ...b.pos), yaw & 0xffff), s.pos)] as Vec3;
    this.place.angles[1] = (((yaw << 16) >> 16) + s.yaw) & 0xffff;
  }

  /** +0x136c & 0x20: still unseen — frames to wait (+0x1350), its alpha (+0x1390). */
  private unseen?: { wait: number; alpha: number };
  /** FUN_00442510, joint model 0x1fb9: after the wait it fades in, 1/30 a frame; solid once it attacks. */
  private showItself(w: World) {
    const u = this.unseen;
    if (!u) return;
    let full = false;
    if (--u.wait < 0) full = (u.alpha = f32(u.alpha + f32(1 / 30))) > 1;
    if (!full && !(this.flags & 0x10000000)) return;
    this.unseen = undefined;
    this.flags2 = (this.flags2 | 0x60000000) >>> 0;
    this.flags = (this.flags & ~0x8100) >>> 0;
    w.sound?.(0x2225a9);
  }

  /** What its outer figure copies (FUN_00442310). */
  get figure() {
    return { place: this.place, rig: this.rig, flags: this.flags, kind: this.kind };
  }

  /** FUN_004454f0: the death motion's effect frames (+0x13a4): @005a2720 + (motion − 0x412) · 12, else none. */
  private deathFrames = 0;
  private deathTable(w: World) {
    const m = this.rig.motion;
    this.deathFrames = m >= 0x412 && m <= 0x419 && w.pe ? 0x005a2720 + (m - 0x412) * 12 : 0;
  }

  /**
   * FUN_00445ad0 (@005a2238, each death frame): at the table's next frame, an effect on the ground (objects/effects.ts):
   * dry → dust 0x46 at the floor, facing the eye's yaw, scale (0.5, 1.5, 1.5) — skeletons 0xf–0x11 a flat 0x61 at its
   * height (1, 0.3, 1); rain (DAT_00a3b804) or water → 0x61 facing the eye, and in water (material 5 / 0x37, once:
   * +0x1370 0x10000) two rings (1, 0.5) at the water's height.
   */
  private deathEffects(w: World) {
    const pe = w.pe, t = this.deathFrames;
    if (!pe || !t || this.rig.frame !== pe.i32(t)) return;
    this.deathFrames = t + 4;
    const p = this.place.pos, hit = w.floorHit?.(p[0], f32(p[1] + 20), p[2]) ?? { y: p[1], material: 0 };
    const water = hit.material === 0x37 || hit.material === 5;
    if (w.rain !== 1 && !water) {
      if (this.skeleton >= 0xf && this.skeleton <= 0x11) w.addObject?.(new GroundEffect(w, { pos: [p[0], p[1], p[2]], kind: 0x61, facing: 1, scale: [1, f32(0.3), 1] }));
      else w.addObject?.(new GroundEffect(w, { pos: [p[0], hit.y, p[2]], kind: 0x46, facing: 2, scale: [0.5, 1.5, 1.5] }));
      return;
    }
    let y = p[1];
    if (water && !(this.flags2 & 0x10000)) {
      w.addObject?.(new WaterRing(w, [p[0], hit.y, p[2]], 1));
      w.addObject?.(new WaterRing(w, [p[0], hit.y, p[2]], 0.5));
      this.flags2 = (this.flags2 | 0x10000) >>> 0;
      y = hit.y;
    }
    w.addObject?.(new GroundEffect(w, { pos: [p[0], y, p[2]], kind: 0x61, facing: 1 }));
  }

  /**
   * FUN_00445ca0 (@005a223c, a fall's landing; once: +0x1370 0x10000): at the floor — water → two rings and 0x61; rain
   * → 0x61; else dust 0x46 facing the eye's yaw (scale by depth).
   */
  private landingEffect(w: World) {
    if (this.flags2 & 0x10000) return;
    const p = this.place.pos, hit = w.floorHit?.(p[0], f32(p[1] + 20), p[2]) ?? { y: p[1], material: 0 };
    const pos: Vec3 = [p[0], hit.y, p[2]];
    if (hit.material === 5 || hit.material === 0x37) {
      w.addObject?.(new WaterRing(w, pos, 1));
      w.addObject?.(new WaterRing(w, pos, 0.5));
      w.addObject?.(new GroundEffect(w, { pos, kind: 0x61, facing: 1 }));
    } else if (w.rain === 1) w.addObject?.(new GroundEffect(w, { pos, kind: 0x61, facing: 1 }));
    else w.addObject?.(new GroundEffect(w, { pos, kind: 0x46, facing: 2 }));
    this.flags2 = (this.flags2 | 0x10000) >>> 0;
  }

  /** FUN_00445320: the death motion by the angle between the player's view and the zombie's facing. */
  private pickDeathByDirection(w: World) {
    const u = (w.camYaw - this.place.angles[1]) & 0xffff;
    let m: number | undefined;
    if (Zombie.within(u, 0x4000, 0x2000)) m = 0x419;
    if (Zombie.within(u, 0xc000, 0x2000)) m = 0x418;
    if (Zombie.within(u, 0, 0x2000)) m = [0x412, 0x413, 0x415, 0x417][w.rand() & 3];
    if (Zombie.within(u, 0x8000, 0x2000)) m = [0x412, 0x416, 0x414, 0x415, 0x416, 0x417][w.rand() % 6];
    // +0x1370 bits swap the motion (the exe changes the playing motion id after starting it): 4 — a side fall becomes
    // one of the back-fall list; 1 — 0x412/0x413/0x417 → 0x414/0x415/0x416 (the thrower sets it: it falls forward out
    // of its window); 2 — the reverse
    if (this.flags2 & 4 && (m === 0x418 || m === 0x419)) m = [0x412, 0x416, 0x414, 0x415, 0x416, 0x417][w.rand() % 6];
    if (this.flags2 & 1) m = m === 0x412 ? 0x414 : m === 0x413 ? 0x415 : m === 0x417 ? 0x416 : m;
    if (this.flags2 & 2) m = m === 0x414 ? 0x412 : m === 0x415 ? 0x413 : m === 0x416 ? 0x417 : m;
    if (m !== undefined) this.rig.blendTo(m, 0, 5);
    this.flags &= ~0x4000;
  }

  /**
   * FUN_004456a0 (death start): attack slot freed; leaves the active table (flag 0x10000) unless it is the last enemy
   * and flagged 0x800000 (then the fight waits for its body); DAT_00a3ba4a − 1 (FUN_00445660).
   */
  private deathStart(w: World) {
    this.flags = (this.flags | 0x22000) >>> 0;
    this.flags2 = ((this.flags2 & ~0x200) | 0x60000000) >>> 0;
    this.stopHum(w); // FUN_00445700
    this.releaseAttack(w);
    // FUN_004456a0: once (+0x38 & 1 clear); its −1 through FUN_00445660 (once, +0x38 & 2)
    if (!(this.dropped & 1)) {
      if (!(this.flags & 0x800000) || w.attackers !== 1) this.flags = (this.flags | 0x10000) >>> 0;
      this.dropAttacker(w);
    }
    this.flags2 &= ~0x10000;
  }

  /** FUN_00445840 (death end): the live-enemy count drops; on to sinking (7). */
  private deathEnd(w: World) {
    this.flags2 &= ~0x60000000;
    this.flags = ((this.flags & ~0x20001) | 0xc000) >>> 0;
    w.enemies--; // FUN_00445680
    this.rig.counter--;
    this.behaviour = 7;
    this.state = 0;
  }

  /** Behaviour 0x34's leap: from, to, frames, the frame it is at, its motions (12 values) and their phase (+0x1364). */
  private hop = { from: [0, 0, 0] as Vec3, to: [0, 0, 0] as Vec3, n: 0, i: 0, phase: 0, T: [] as number[] };

  /**
   * Behaviour 0x34 (FUN_0044daf0; kind 4, a crawling half): it crawls to the attack row's distance, then leaps at the
   * camera — 12.5 in front of it, 3 below (FUN_00449f00; two in the game: 2 to its player's side), twice the ground
   * distance in frames — and hits on arrival (FUN_00445590). Its landing motion over, it drops back, 0.3 a frame away
   * from the camera, bounces (·−0.25, sound 0x2916a9) and under 0.15 backs off (4).
   */
  private crawlerLeap(w: World) {
    const r = this.rig, p = this.place.pos, h = this.hop;
    const table = w.attackTable(this.skeleton, this.kind);
    if (this.state === 0) {
      this.flags = (this.flags | 0x10020000) >>> 0;
      this.attackRow = table?.picks[((w.rand() >> 4) % 10) + (this.damage & 7) * 10] ?? 0;
      if (!(this.flags2 & 0x40000)) {
        this.spot = [...p];
        this.flags2 |= 0x40000;
      }
      this.state = 1;
    }
    const row = table?.rows[this.attackRow];
    if (this.state === 1) {
      this.aim(w);
      if (row && this.attackDistance() > row.distance) {
        if (r.motion !== row.approach) r.blendTo(row.approach, 0, 10);
        return;
      }
      const side = (w.players?.length ?? 1) > 1 ? 2 - 4 * Math.max(0, this.victim) : 0;
      h.from = [...p];
      h.to = transformPoint(invert(w.view), [-side, -3, -12.5]) as Vec3;
      h.n = Math.trunc(Math.hypot(h.from[0] - h.to[0], h.from[2] - h.to[2]) * 2);
      h.n = Math.max(2, h.n - (h.n % 2));
      [h.i, h.phase] = [0, 1];
      h.T = Array.from({ length: 12 }, (_, k) => w.pe?.i32(0x005a27f0 + k * 4) ?? 0);
      this.fitHop();
      r.blendTo(h.T[0]!, h.T[1]!, h.T[2]!);
      zombieVoice(w, this.skeleton, 3); // FUN_00437ab0(obj, 3)
      this.state = 3;
    }
    if (this.state === 3) {
      if (this.hopping(w)) return;
      if (row && (this.victim === 0 || this.victim === 1) && ((this.damage & 7) & row.arms) !== row.arms)
        w.hitPlayer(this.victim, this.flags & 0x2000000 ? 0 : 1, row.damage); // FUN_00445590
      this.state = 4;
    }
    if (this.state === 4) {
      if (!r.ended) return;
      const back = transformDir(rotateYLocal(identity(), w.camYaw), [0, 0, f32(-0.3)]);
      this.vel = [back[0]!, 0, back[2]!];
      this.acc = [0, -G, 0];
      this.state = 5;
    }
    this.vel[1] = f32(this.vel[1] + this.acc[1]);
    const floor = w.floorAt?.(p[0], p[1], p[2]) ?? -Infinity;
    if (p[1] + this.vel[1] > floor) return;
    p[1] = floor;
    this.vel[1] = f32(this.vel[1] * -0.25);
    w.sound?.(0x2916a9);
    if (Math.abs(this.vel[1]) > f32(0.15)) return;
    this.vel = [0, 0, 0];
    this.acc = [0, 0, 0];
    this.flags = (this.flags & ~0x20000) >>> 0;
    this.behaviour = 4;
    this.state = 0;
  }

  /** FUN_0043c420: the leap's motions fitted to its frames — longer blends, or the flight's motion cut at both ends. */
  private fitHop() {
    const { T, n } = this.hop;
    const k = T[5]! - T[7]! + n;
    if (k > 0) {
      while (T[10]! + T[6]! < k) {
        T[6]!++;
        T[10]!++;
      }
      if (k < T[10]! + T[6]!) T[6]!--;
      T[6] = Math.min(0x7f, T[6]!);
      T[10] = Math.min(0x7f, T[10]!);
    } else if (k < 0) {
      T[6] = T[10] = 1;
      while (T[10]! + T[6]! - T[5]! + T[7]! > n || T[7]! - T[5]! >= 2) {
        T[5]!++;
        T[7]!--;
        if (T[7]! <= T[5]!) break;
      }
      if (T[7]! - T[5]! < 1) T[5]!--;
    }
  }

  /** FUN_0043cb00(1): the leap's next place; false when it is there. */
  private hopStep(): boolean {
    const h = this.hop, i = h.i, n = h.n;
    if (i >= n + 1) return false;
    const dy = h.to[1] - h.from[1];
    const p = this.place.pos;
    p[0] = f32(((h.to[0] - h.from[0]) / n) * i + h.from[0]);
    p[1] = f32(((n * n * G + dy + dy) * i) / (n * 2) - i * i * G * 0.5 + h.from[1]);
    p[2] = f32(((h.to[2] - h.from[2]) / n) * i + h.from[2]);
    h.i = i + 1;
    return true;
  }

  /** FUN_0043c690(1): take-off, flight, landing; false once the landing motion has come to its frame. */
  private hopping(w: World): boolean {
    const h = this.hop, T = h.T, r = this.rig;
    if (h.phase === 1) {
      if (r.frame < T[3]!) return true;
      r.blendTo(T[4]!, T[5]!, T[6]!);
      h.phase = 2;
    }
    if (h.phase === 2) {
      this.hopStep();
      if (r.frame < T[7]!) return true;
      r.blendTo(T[8]!, T[9]!, T[10]!);
      h.i--;
      h.phase = 3;
    }
    if (h.phase === 3) {
      if (this.hopStep()) return true;
      this.landingEffect(w); // FUN_0043c090(0x50)
      h.phase = 4;
    }
    return r.frame < T[11]!;
  }

  /**
   * Behaviour 0x19 (FUN_00447150; skeleton 10): no word any more; once `near` or farther from the player (else it steps
   * back, motion 0x20a) motion 0x206, and after 0x5f … 0x68 frames of it its chest (joint 1) opens — the row's second
   * model — and the creature flies out (objects/chest-creature.ts); at the motion's end it dies (6).
   */
  private chestOpens(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.hp = 0;
      this.flags = (this.flags | 0x3500) >>> 0;
      this.flags2 = (this.flags2 | 0x80000000) >>> 0;
      this.dropWord = true;
      this.state = 1;
    }
    if (this.state === 1) {
      if (this.playerDistance(w) < (w.bands[this.bandRow] ?? [25])[0]!) {
        if (r.motion !== 0x20a) r.blendTo(0x20a, w.rand() % 10, 5);
        return;
      }
      this.state = 2;
    }
    if (this.state === 2) {
      r.blendTo(0x206, w.rand() % 10, 10);
      this.chestTimer = 0;
      this.chestAt = (w.rand() % 10) + 0x5f;
      this.state = 3;
    }
    if (this.state === 3) {
      if (!(this.flags2 & 0x8000) && ++this.chestTimer === this.chestAt) {
        const j = r.joints[1]?.matrix;
        this.partHits.set(1, 1);
        r.modelOverride.set(1, w.pe!.u16(w.pe!.u32(0x004e7898 + this.skeleton * 4) + 0xe));
        this.sparks.push({ part: 1, frame: 0, scale: 1 }); // FUN_00411ab0
        if (j) w.addObject?.(new ChestCreature(w, [j[12]!, j[13]!, j[14]!]));
        this.flags2 = (this.flags2 | 0x8000) >>> 0;
        this.releaseAttack(w); // FUN_00445620
      }
      if (r.frame < w.motions.frames(r.motion) - 1) return;
      this.state = 4;
    }
    this.behaviour = 6;
    this.state = 0;
    this.flags2 = (this.flags2 | 0x80000000) >>> 0;
  }
  dropWord?: boolean;
  private chestTimer = 0;
  private chestAt = 0;

  /** Behaviour 6 (FUN_00443d70): death motion, then behaviour 7. */
  private die(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.pickDeathMotion(w);
      this.state = 1;
    }
    if (this.state === 1) {
      this.deathStart(w);
      this.state = 2;
    }
    this.deathEffects(w); // (*@005a2238)(obj)
    if (r.frame >= w.motions.frames(r.motion) - 1 || this.flags & 0x1000000) {
      this.flags2 &= ~0x200;
      if (this.flags & 0x1000000) {
        this.behaviour = 12; // over the ledge
        this.state = 0;
        return;
      }
      this.deathEnd(w);
    }
  }

  /**
   * Behaviour 11 (FUN_00443be0): a crawling half over a drop falls to the floor below — kind 4 with motion 0x456 at
   * −0.08167 a frame each frame, bouncing at −0.25 while faster than 0.15 (sound 0x2a16a9 a bounce); others at −0.16333,
   * landing in motion 0x3e6 when dead. Its motion done, it walks to the player again (1).
   */
  private dropToFloor(w: World) {
    const r = this.rig, p = this.place.pos;
    if (this.state === 0) {
      this.flags = (this.flags | 0x22400) >>> 0;
      this.flags2 = (this.flags2 | 0x100000) >>> 0;
      if (this.kind === 4) r.blendTo(0x456, w.rand() % 5, 5);
      this.fallGravity = this.kind === 4 ? DROP_HALF : DROP;
      this.state = 1;
    }
    if (this.state === 1) {
      this.vel[1] = f32(this.fallGravity + this.vel[1]);
      const floor = w.floorAt?.(p[0], f32(p[1] + 6), p[2]);
      if (floor === undefined || !Number.isFinite(floor) || floor < p[1] + this.vel[1]) return;
      p[1] = f32(floor);
      if (this.kind === 4) {
        this.vel[1] = f32(this.vel[1] * -0.25);
        if (Math.abs(this.vel[1]) > f32(0.15)) {
          w.sound?.(0x2a16a9);
          return;
        }
      } else if (this.hp < 1) r.blendTo(0x3e6, 0xf, 1);
      this.vel = [0, 0, 0]; // FUN_0043cf20
      this.acc = [0, 0, 0];
      this.state = 2;
      this.flags = (this.flags & 0xfffddbff) >>> 0;
      this.flags2 = (this.flags2 & ~0x100000) >>> 0;
    }
    if (r.frame >= w.motions.frames(r.motion) - 1) [this.behaviour, this.state] = [1, 0];
  }

  /**
   * Behaviour 12 (FUN_00445f20): falling off a ledge after death (flag 0x1000000, motion 0x432). The motion tips it
   * over until frame 60; then gravity −0.03675 a frame to the floor (FUN_00437100); on landing (not in water) the
   * lying motion 0x431, bounce ×−0.25; once slower than 0.15 the death ends (sinking). The landing effect (dust /
   * splash) on the first touch.
   */
  private fallOffLedge(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.flags2 = (this.flags2 & ~0x20000000) >>> 0;
      this.flags &= ~0x4000;
      this.fallGravity = f32(-0.0367500);
      this.state = 1;
    }
    if (this.state === 1) {
      if (r.frame < 0x3c) return;
      this.state = 2;
      this.flags2 = ((this.flags2 & ~0x10000) | 0x20000000) >>> 0;
    }
    if (r.frame >= w.motions.frames(r.motion) - 1 && r.motion === 0x432) this.flags = (this.flags | 0x4000) >>> 0;
    this.vel[1] = f32(this.vel[1] + this.fallGravity);
    const p = this.place.pos;
    const floor = w.floorAt?.(p[0], p[1], p[2]) ?? -Infinity;
    if (p[1] + this.vel[1] > floor) return;
    p[1] = floor;
    this.vel[1] = f32(this.vel[1] * -0.25);
    if (!(this.flags2 & 0x10000)) {
      this.landingEffect(w); // (*@005a223c)(obj) — sets 0x10000: the lying motion starts once
      r.blendTo(0x431, w.rand() % 10, 10);
      this.flags &= ~0x4000;
    }
    if (Math.abs(this.vel[1]) <= 0.15) {
      this.vel = [0, 0, 0];
      this.acc = [0, 0, 0];
      this.deathEnd(w);
    }
  }

  /** Behaviour 9: fling frames (+0x1338), counter (+0x1334), from / to (+0x13c4 / +0x13d0), gravity (+0x5c). */
  private flingFrames = 0;
  private flingCount = 0;
  private flingFrom: Vec3 = [0, 0, 0];
  private flingTo: Vec3 = [0, 0, 0];
  private fallGravity = 0;

  /**
   * Behaviour 9 (FUN_00444130): knocked off — kinds 4–6, flag +0x1370 0x100000 (throwers on a ledge), behaviour 0x34.
   * A target near its view-space aim point (kind 4: z +1.5 / −5 by distance, ±tilt; 5: z −7; 6: z −7, y −7; others:
   * all ÷ 4), a parabola to it over max(horizontal distance × m / 30, m) frames (FUN_0043c950 / FUN_0043cbe0; m 10 or
   * 15), the death motion; then gravity (−0.0368, kinds 4–5 −0.0272) until the floor (FUN_00437100), bouncing at
   * −0.25 while faster than 0.15 (for up to 120 frames), then the usual death end and sinking.
   */
  private knockedOff(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.flags = (this.flags | 0x20000) >>> 0;
      this.deathStart(w);
      let div = 1, yOff = 0, zOff: number;
      // +0x70: the view-space aim point (+0x100, y + 4). Taken here as the feet + 4 — from the hips the target would be
      // ~13 units up; the camera aim uses the hips (where the exe sets +0x100 is still not found)
      const pp = this.place.pos;
      const view = transformPoint(w.view, [pp[0], pp[1] + 4, pp[2]]);
      const far = view[2]! <= -25;
      if (this.kind === 4) {
        const sign = 1 - 2 * (w.rand() & 1);
        this.place.angles[0] = (this.place.angles[0] + sign * (w.rand() % 5) * 0x100) & 0xffff;
        zOff = far ? 1.5 : -5;
      } else if (this.kind === 5) zOff = -7;
      else if (this.kind === 6) {
        yOff = 7;
        this.flags2 = (this.flags2 & ~0x20000000) >>> 0;
        zOff = -7;
      } else {
        div = 4;
        zOff = far ? 1.5 : -5;
      }
      const sign = 1 - 2 * (w.rand() & 1);
      const t = transformPoint(invert(w.view), [
        f32((sign * 0.5) / div + view[0]!),
        f32(view[1]! - (((w.rand() % 5) + 1) * 0.5 + yOff + 3) / div),
        f32(zOff / div + view[2]!),
      ]);
      this.flingFrom = [...this.place.pos];
      this.flingTo = [t[0]!, t[1]!, t[2]!];
      this.flingCount = 0;
      const m = this.flags2 & 0x2000000 && !(this.flags & 0x44000000) ? 10 : 15;
      const d = Math.hypot(this.flingFrom[0] - this.flingTo[0], this.flingFrom[2] - this.flingTo[2]);
      this.flingFrames = Math.max(Math.trunc(d / f32(30 / m)), m);
      this.pickDeathMotion(w); // FUN_00445170 → FUN_00445320 for these
      this.vel = [0, 0, 0]; // FUN_0043cf20
      this.acc = [0, 0, 0];
      this.state = 1;
      this.flags2 &= ~0x10000;
    }
    if (r.frame >= w.motions.frames(r.motion) - 1) this.flags = (this.flags | 0x4000) >>> 0;
    if (this.state === 1) {
      // FUN_0043cbe0: the velocity for this frame of the parabola
      const c = this.flingCount++, n = this.flingFrames, G = f32(0.027222222);
      if (c < n) {
        const dy = this.flingTo[1] - this.flingFrom[1];
        this.vel = [
          f32((this.flingTo[0] - this.flingFrom[0]) / n),
          f32((c + 1) * -G + (n * n * G + dy + dy) / (n * 2)),
          f32((this.flingTo[2] - this.flingFrom[2]) / n),
        ];
        return;
      }
      this.fallGravity = this.kind === 4 || this.kind === 5 ? -G : f32(-0.0367500);
      this.state = 2;
      this.flingCount = 0;
    }
    // falling (state 2)
    this.flingCount++;
    this.vel[1] = f32(this.vel[1] + this.fallGravity);
    const p = this.place.pos;
    const floor = w.floorAt?.(p[0], p[1], p[2]) ?? -Infinity;
    if (floor < p[1] + this.vel[1]) return;
    p[1] = floor;
    this.landingEffect(w); // (*@005a223c)(obj)
    if (this.flingCount < 0x78 && Math.abs(this.vel[1]) > 0.15) {
      this.vel[1] = f32(this.vel[1] * -0.25); // bounce
      return;
    }
    this.vel = [0, 0, 0];
    this.deathEnd(w);
  }

  /** Behaviour 7 (FUN_00443f70): sink 0.04 a frame for 120 frames, then end. */
  private sink(w: World) {
    if (this.state === 0) {
      // FUN_00412a70: the green pool at the aim point's x / z, its height + 0.05 (gore setting 0, typing mode)
      const a = this.worldAnchor ?? this.place.pos;
      w.addObject?.(new BloodPool([a[0], f32(poolFloor(w, this.place.pos) + f32(0.05)), a[2]], this.place.angles[1]));
      this.flags2 &= ~0x20000200;
      this.flags = (this.flags | 0xa0000) >>> 0;
      this.sinkTimer = 0x78;
      this.state = 1;
    }
    this.place.pos[1] = f32(this.place.pos[1] - f32(0.04));
    if (--this.sinkTimer < 1) {
      this.flags = (this.flags | 0x10000) >>> 0;
      this.dead = true;
    }
    this.twitch(w);
  }

  /**
   * FUN_00443e50 (each sinking frame): the frozen counter is set from a two-entry table by the death motion —
   * (rand % 17) >> 4 picks the second (a twitch) one time in 17: 0x412–0x419 @005a2690[(m − 0x412)·2], 0x431
   * @005a26d0, 0x206 @005a26d8, 0x430 @005a26f0, 0x43d @005a26e8, 0x453 @005a26e0; other motions: nothing (no rand).
   */
  private twitch(w: World) {
    const m = this.rig.motion, pe = w.pe;
    let t: number;
    if (m >= 0x412 && m <= 0x419) t = 0x005a2690 + (m - 0x412) * 8;
    else if (m === 0x431) t = 0x005a26d0;
    else if (m === 0x206) t = 0x005a26d8;
    else if (m === 0x430) t = 0x005a26f0;
    else if (m === 0x43d) t = 0x005a26e8;
    else if (m === 0x453) t = 0x005a26e0;
    else return;
    const k = (w.rand() % 0x11) >> 4;
    if (pe) this.rig.counter = pe.i32(t + k * 4);
  }

  private i32(o: number) {
    const v = view(this.tail);
    return v && o + 4 <= v.byteLength ? v.getInt32(o, true) : 0;
  }
  private f(o: number) {
    const v = view(this.tail);
    return v && o + 4 <= v.byteLength ? v.getFloat32(o, true) : 0;
  }

  /** +0x1324 / +0x1328: the head's pitch and yaw (FUN_00442c60); +0x132c the head animation counter. */
  private headPitch = 0;
  private headYaw = 0;
  private headCount = 0;
  private begun = false;
  boxSlot?: number;

  /** First frame: FUN_00441d80's rig counter (slot % 10) and head angles towards the player (unless flag 0x40000). */
  private begin(w: World) {
    this.begun = true;
    this.rig.counter = (this.boxSlot ?? 0) % 10;
    if (!(this.flags & 0x40000)) {
      const e = w.player ?? w.eye, p = this.place.pos;
      const [pitch, yaw] = lookAngles(e[0] - p[0], f32(e[1] + 15) - p[1], e[2] - p[2]);
      this.headPitch = pitch & 0xffff;
      this.headYaw = yaw & 0xffff;
    }
  }

  /** +0x1318: the frame a footstep last played on. */
  private stepFrame = -1;

  /**
   * FUN_00441b00 (each frame from the task FUN_00442460): at set frames of the walking / running motions a footstep —
   * once per frame number (+0x1318).
   */
  private footsteps(w: World) {
    const steps = FOOTSTEPS[this.rig.motion];
    if (!steps) return;
    const f = this.rig.frame;
    if (steps[1].includes(f) && this.stepFrame !== f) {
      w.sound?.(steps[0]);
      this.stepFrame = f;
    }
  }

  update(w: World) {
    if (!this.begun) this.begin(w);
    this.flinchDone(w);
    this.takeHits(w);
    if (this.flags2 & 0x10000000) this.placeOnBoat(w);
    this.runBehaviour(w);
    if (this.ride) this.rideChecks(w);
    for (let k = 0; k < 3; k++) this.place.pos[k] = f32(this.place.pos[k]! + this.vel[k]!);
    this.pushing(w);
    this.footsteps(w);
    this.rig.pose(this.place);
    if (this.ride) {
      // FUN_0044c550: the whole task under the ride frame's matrix (T · rotX · rotZ · rotY)
      const M = this.rideMatrix();
      for (const j of this.rig.joints) if (j) j.matrix = mul(j.matrix, M);
    }
    // FUN_00442bc0: with the big-heads item (DAT_00a3bac0 & 2) node 2 is drawn ×2 (skeleton 14: ×1.8, 1.8, 1)
    const big = !w.drill && w.items && w.items.flags & 2 ? { joint: 2, s: (this.skeleton === 14 ? [1.8, 1.8, 1] : [2, 2, 2]) as [number, number, number] } : undefined;
    this.items = this.hidden ? [] : [...this.drawNodes(w, big), ...this.rig.shadow(this.place.pos, this.flags, w)];
    this.afterPose(w);
  }

  /** FUN_004371d0: angle a moved towards b by at most `step` (the short way). */
  static approach(a: number, b: number, step: number): number {
    a &= 0xffff;
    b &= 0xffff;
    const d = a - b, ad = Math.abs(d);
    const up = b - a + 0x10000 < 0 ? d - 0x10000 : b - a + 0x10000;
    const dn = d + 0x10000 < 0 ? b - a - 0x10000 : d + 0x10000;
    if (ad <= step || up <= step || dn <= step) return b;
    if (a < b) return dn < ad ? a - step : a + step;
    return ad <= up ? a - step : a + step;
  }

  /** FUN_00437410: angle a within ±range of b. */
  static within2(a: number, b: number, range: number): boolean {
    let hi = (b & 0xffff) + 0x10000 + range, lo = (b & 0xffff) - range + 0x10000;
    if (hi < lo) [lo, hi] = [hi, lo];
    a &= 0xffff;
    if (a < lo) a += (lo - a + 0xffff) & 0xffff0000;
    return a <= hi;
  }

  /**
   * FUN_00474ff0 with the node hook FUN_00442bc0 → FUN_00442510: each joint's model, joint 2 turned towards the player
   * (FUN_00442c60, unless flag 0x40000: pitch / yaw eased 0xc0 a frame within ±0x4000 of ahead, model only), and the
   * models that animate by model id (DAT_00a143b0 + slot·10 frames; skeleton 7's head 0x229f a 60-frame loop by
   * +0x132c, and other skeletons' cases); then the skins. While unseen (FUN_00442b50) everything at its alpha.
   */
  private drawNodes(w: World, big?: { joint: number; s: [number, number, number] }): DrawItem[] {
    const out: DrawItem[] = [];
    const joints = this.rig.joints;
    const phase = (w.animFrame ?? 0) + (this.boxSlot ?? 0) * 10;
    const waiting = poseHeld(w);
    for (let j = 1; j < joints.length; j++) {
      const pj = joints[j];
      let base = this.rig.model(j);
      if (!pj || base <= 0) continue;
      if (base === 0x1fb9 && !waiting) this.showItself(w);
      // Drill mode (DAT_00a3e760 = 3) before GO and in the ending: the hook is FUN_00442ba0 — the joint's model only (FUN_00442b50): no
      // head turn, no animated or added models
      if (waiting) {
        out.push({ model: base, world: pj.matrix });
        continue;
      }
      let M = big && j === big.joint ? scaleLocal(pj.matrix, ...big.s) : pj.matrix;
      if (j === 2 && !(this.flags & 0x40000)) M = this.headTurn(w, pj.matrix, M);
      const put = (model: number, m = M) => out.push({ model, world: m });
      if (base === 0x20e6) {
        put(0x20e6);
        put(0xb9d, translateLocal(M, f32(0.3434), f32(0.453), f32(1.0333)));
        continue;
      }
      if (base === 0x1fe3) {
        put(0x1fe3);
        put((phase % 0x78) + 0x2006);
        continue;
      }
      if (base === 0x1f38 || base === 0x1f3a) {
        put(base);
        const s = (phase % 0x19) + 0x16cc;
        const m1 = scaleLocal(translateLocal(M, 0, f32(-4.1), 0), 0.5, 0.5, 1);
        put(s, m1);
        put(s, scaleLocal(rotateYLocal(translateLocal(M, 0, f32(-4.1), 0), 0x4000), 0.5, 0.5, 1));
        continue;
      }
      if (base === 0x1e82 || base === 0x1eb5 || base === 0x1eb6) {
        if (base === 0x1e82) base = (phase % 0x14) + 0x1e83;
        put(base);
        put((phase % 0x1e) + 0x1e97);
        continue;
      }
      if (base === 0x1fe4) base = (phase % 0x12) + 0x1fe4;
      else if (base === 0x1ff6) {
        if (this.headCount < 0xe) this.headCount++;
        base = this.headCount + 0x1ff6;
      } else if (base === 0x211a) base = (phase % 0x32) + 0x211b;
      else if (base === 0x214d) base = (phase % 0x32) + 0x214e;
      else if (base === 0x1f19) base = (phase % 5) + 0x1f1a;
      else if (base === 0x1f1f) base = (phase % 5) + 0x1f20;
      else if (base === 0x229f) {
        if (this.headCount === -1) this.headCount = 0;
        if (!(this.flags2 & 0x80000)) {
          if (this.headCount !== -1) {
            this.headCount = (this.headCount + 1) % 0x3c;
            if (this.headCount === 0) this.headCount = -1;
          }
        } else {
          this.headCount = 0;
          this.flags2 &= ~0x80000;
        }
        const c = this.headCount;
        base = c === -1 ? base : c < 0x1e ? c + 0x22a0 : 0x22db - c;
      }
      put(base);
    }
    out.push(...this.rig.skinItems());
    if (this.unseen) for (const d of out) d.alpha = this.unseen.alpha;
    return out;
  }

  /** FUN_00442c60 → FUN_00442df0 (one player): the head's angles towards the player's eye height. */
  private headTurn(w: World, J: Mat4, M: Mat4): Mat4 {
    const h = { pitch: this.headPitch, yaw: this.headYaw };
    const out = turnHead(h, w, this.place.angles[1], J, M);
    [this.headPitch, this.headYaw] = [h.pitch, h.yaw];
    return out;
  }

  /** The behaviour table @005a215c for the ported behaviours (others hold still). */
  private runBehaviour(w: World) {
    if (this.behaviour === 18) this.waitFor(w);
    else if (this.behaviour === 26) this.leap(w);
    else if (this.behaviour === 1) this.approach(w);
    else if (this.behaviour === 2) this.stand(w);
    else if (this.behaviour === 3) this.attack(w);
    else if (this.behaviour === 4) this.backOff(w);
    else if (this.behaviour === 0x23) this.attackCivilian(w);
    else if (this.behaviour === 0x22) this.chaseCivilian(w);
    else if (this.behaviour === 0x28) this.walkToPoint(w);
    else if (this.behaviour === 13) this.riseUp(w);
    else if (this.behaviour === 15) this.walkDistanceThenApproach(w);
    else if (this.behaviour === 14) this.walkFrames(w);
    else if (this.behaviour === 6) this.die(w);
    else if (this.behaviour === 10) this.removeSelf(w);
    else if (this.behaviour === 9) this.knockedOff(w);
    else if (this.behaviour === 11) this.dropToFloor(w);
    else if (this.behaviour === 12) this.fallOffLedge(w);
    else if (this.behaviour === 7) this.sink(w);
    else if (this.behaviour === 39) this.waitRelease(w);
    else if (this.behaviour === 5) this.waitTurn(w);
    else if (this.behaviour === 33) this.throwItems(w);
    else if (this.behaviour === 0x2d) this.pauseOverVictim(w);
    else if (this.behaviour === 36) this.stepsSettingFlags(w);
    else if (this.behaviour === 37) this.holdAndThrow(w);
    else if (this.behaviour === 38) this.walkOff(w);
    else if (this.behaviour === 17) this.waitFrames(w);
    else if (this.behaviour === 23) this.surfaceAttack(w);
    else if (this.behaviour === 19) this.appearAt(w);
    else if (this.behaviour === 20) this.waitFlag(w);
    else if (this.behaviour === 21) this.playThenGo(w);
    else if (this.behaviour === 27) this.surface(w);
    else if (this.behaviour === 0x34) this.crawlerLeap(w);
    else if (this.behaviour === 0x19) this.chestOpens(w);
    else if (this.behaviour === 0x1f) this.dormant(w);
    else if (this.behaviour === 29) this.rideBoat(w);
    else if (this.behaviour === 0x20) this.timedAttack(w);
    else if (this.behaviour === 0x29) this.walkAndSteer(w);
    else if (this.behaviour === 0x2a) this.untilCue(w);
    else if (this.behaviour === 0x2c) this.leapOnCivilian(w);
    else if (this.behaviour === 0x2e) this.onRide(w);
    else if (this.behaviour === 0x30) this.jumpFromRide(w);
    else if (this.behaviour === 30) this.jumpOff(w);
    else if (this.behaviour === 24) this.riseAndAttack(w);
  }

  /** The record's next behaviour (byte +3). */
  private get recordNext() {
    return ((this.tail?.[3] ?? 0) << 24) >> 24;
  }
  /** FUN_00475890 unless hit (flag 0x40000000) or already playing. */
  private holdMotion(m: number) {
    if (!(this.flags & 0x40000000) && this.rig.motion !== m) this.rig.play(m);
  }
  private i16(o: number) {
    const v = view(this.tail);
    return v && o + 2 <= v.byteLength ? v.getInt16(o, true) : 0;
  }

  /** Behaviour 17 (FUN_00446630): its motion (+4) for i32(+8) frames, then the next behaviour (15: walk i32(+0xc)). */
  private waitFrames(_w: World) {
    if (this.state === 0) {
      this.sinkTimer = this.i32(8);
      this.state = 1;
    } else if (this.state !== 1) return;
    this.holdMotion(this.i32(4));
    if (--this.sinkTimer < 1) {
      const next = this.recordNext;
      this.behaviour = next;
      if (next === 0x0f) {
        this.walkDistance = f32(this.i32(0xc) >>> 0);
        this.state = 1;
      } else this.state = 0;
    }
  }

  /**
   * Behaviour 19 (FUN_004467c0): hidden (byte +0xc = 0: not drawn, flags | 0x90100) in its motion (+4) until camera
   * time i16(+8) (or the second view's, DAT_00a14d78 — taken as 0 with one player); then shown, and with byte +0xd and
   * the attack slot granted (FUN_00444e90) it attacks (3) after i16(+0xe) frames; else the next behaviour.
   */
  private appearAt(w: World) {
    if (this.state === 0) {
      if (this.tail?.[0xc] === 0) {
        this.hidden = true;
        this.flags = (this.flags | 0x90100) >>> 0;
      }
      this.state = 1;
    }
    if (this.state === 1) {
      this.holdMotion(this.i32(4));
      const t = this.i16(8);
      if (w.camTime !== t && t !== 0) return;
      this.state = 2;
    }
    if (this.state === 2) {
      this.hidden = false;
      if (this.tail?.[0xc] === 0) this.flags = (this.flags & ~0x90100) >>> 0;
      if (!this.tail?.[0xd] || !this.requestAttack(w)) {
        this.behaviour = this.recordNext;
        this.state = 0;
        return;
      }
      this.sinkTimer = this.i16(0xe);
      this.state = 3;
    }
    if (this.state === 3 && --this.sinkTimer < 1) {
      this.behaviour = 3;
      this.once = true;
      this.coolDown = this.i16(0x10);
      this.state = 0;
    }
  }

  /** +0x136c & 1 / +0x1340: after appearing it strikes from where it stands, then waits this long before the next. */
  private once = false;
  private coolDown = 0;

  /** Behaviour 20 (FUN_00446920): its motion (+4) until event flag i32(+8) is set, then the next behaviour. */
  private waitFlag(w: World) {
    if (this.state === 0) {
      this.holdMotion(this.i32(4));
      if (w.flags[this.i32(8)] !== 1) return;
      this.state = 1;
    } else if (this.state !== 1) return;
    this.behaviour = this.recordNext;
    this.state = 0;
  }

  /**
   * Behaviour 21 (FUN_00446990): motion i32(+4); after i32(+8) frames flags & ~0x4000; in motion 0x3c6 from frame 0x26
   * it can be hit (& ~0x100); at the motion's end & ~0x2000 and the next behaviour (0x15 → 1; 4 sets the band's
   * allowance, FUN_00445750's distances).
   */
  private playThenGo(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      r.play(this.i32(4));
      this.sinkTimer = this.i32(8);
      this.state = 1;
    }
    if (this.state === 1) {
      if (--this.sinkTimer > 0) return;
      this.state = 2;
      this.flags = (this.flags & ~0x4000) >>> 0;
    }
    if (this.state !== 2) return;
    if (r.motion === 0x3c6 && r.frame === 0x26) this.flags = (this.flags & ~0x100) >>> 0;
    if (r.frame >= w.motions.frames(r.motion) - 1) {
      this.state = 0;
      this.flags = (this.flags & ~0x2000) >>> 0;
      const next = this.recordNext;
      this.behaviour = next === 0x15 ? 1 : next;
      if (this.behaviour === 4) this.band(w);
    }
  }

  /**
   * Behaviour 27 (FUN_004476c0): under the water — motion 0xbb (byte +3 = 1: not drawn either, flags | 0x90000) for
   * i32(+4) frames (flags | 0x2100); then shown, motion i32(+8) (0xb4: splashes 0x62 / 0x61 at frames 0x16 / 0x23,
   * FUN_00412010), and at its end approach (1).
   */
  private surface(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      if (!(this.flags & 0x200000)) this.flags2 |= 0x100002;
      else {
        this.flags = (this.flags & ~0x200000) >>> 0;
        this.flags2 |= 0x10;
      }
      this.flags = (this.flags | 0x2100) >>> 0;
      this.flags2 &= ~0x20000000;
      if (this.tail?.[3] === 1) {
        this.hidden = true;
        this.flags = (this.flags | 0x90000) >>> 0;
      }
      r.play(0xbb);
      this.sinkTimer = this.i32(4);
      this.state = 1;
    }
    if (this.state === 1) {
      if (--this.sinkTimer > 0) return;
      this.hidden = false;
      this.flags = (this.flags & ~0x90100) >>> 0;
      r.play(this.i32(8));
      this.state = 2;
    }
    if (this.state === 2) {
      if (this.i32(8) === 0xb4 && (r.frame === 0x16 || r.frame === 0x23)) {
        const p = this.place.pos;
        w.addObject?.(new GroundEffect(w, { pos: [p[0], p[1], p[2]], kind: r.frame === 0x16 ? 0x62 : 0x61, facing: 1 }));
      }
      if (r.frame < w.motions.frames(r.motion) - 1) return;
      this.state = 3;
    }
    this.behaviour = 1;
    this.state = 0;
    this.flags = (this.flags & ~0x2000) >>> 0;
    this.flags2 = ((this.flags2 & ~0x100000) | 0x20000000) >>> 0;
  }

  /**
   * Behaviour 31 (FUN_00447ec0): asleep (flags | 0x100) in motion i32(+8) from a random frame, uncounted, until event
   * flag byte +4; then it joins (& ~0x10000, both counts + 1), after i32(+0xc) frames motion i32(+0x10), and once that
   * is not 0x3c3 or has ended it approaches (1).
   */
  /** Type 0x18: the frame it rides in (+0x13b4 = DAT_00a11920 at its set-up); undefined once off it. */
  private ride?: World['rideFrame'];

  private rideMatrix(): Mat4 {
    const f = this.ride!.frame;
    return rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...f.pos), f.angles[0]), f.angles[2]), f.angles[1]);
  }

  /** A point of the world in the ride frame (FUN_004c15c0: the frame's inverse). */
  private toRide(p: readonly number[]): [number, number, number] {
    return transformPoint(invert(this.rideMatrix()), p) as [number, number, number];
  }

  /** FUN_0044d0e0: its place taken out of the ride frame into the world (FUN_0040c140's angles); it rides no more. */
  private leaveRide() {
    if (!this.ride) return;
    const R = this.rideMatrix();
    const a = this.place.angles;
    const m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(R, ...this.place.pos), a[0]), a[2]), a[1]);
    this.place.pos = [m[12]!, m[13]!, m[14]!];
    this.place.angles = anglesXZY(m);
    this.ride = undefined;
  }

  /**
   * FUN_0044c550's checks after the task: in its record's next behaviour (byte +3), state 0, with the cue camera path
   * (i16 +0xc, not −1) and the camera's time below i16 +0xe → behaviour 0x2e; sinking (7) in state 1 with 2 frames
   * left → out of the frame (a plain zombie). FUN_0044af70 (38): the frame's flag 0x400000 (a boat burst) — it dies
   * with it (FUN_0044b1f0: flags | 0x4008001, out of the counts and the box table, then gone).
   */
  private rideChecks(w: World) {
    const t = view(this.tail);
    const path = t && t.byteLength >= 0x10 ? t.getInt16(0xc, true) : -1, time = t && t.byteLength >= 0x10 ? t.getInt16(0xe, true) : 0;
    if (this.behaviour === this.recordNext && this.state === 0 && this.i32(0xc) !== -1 && w.camTime < time && w.camPath === path) {
      this.behaviour = 0x2e;
      this.state = 0;
    }
    if (this.behaviour === 7 && this.state === 1 && this.sinkTimer === 2) this.leaveRide();
    if (this.ride && this.behaviour === 38 && (this.ride as { flags?: number }).flags! & 0x400000) {
      this.flags = (this.flags | 0x4008001) >>> 0;
      this.dropAttacker(w);
      this.dropEnemy(w);
      this.ride = undefined;
      this.dead = true;
    }
  }

  private heldMotion = -1;

  /**
   * Behaviour 0x2e (FUN_0044c780): on the ride, the motion set's first (blend 20), turning to the player in the ride's
   * frame (0x68 a frame); at the cue (camera path i16 +0xc, time i16 +0xe) the record's next behaviour.
   */
  private onRide(w: World) {
    const set = w.motionSet(this.skeleton, this.kind);
    if (this.state === 0) {
      const m = set?.[0];
      if (m !== undefined && this.rig.motion !== m) this.rig.blendTo(m, 0, 0x14);
      this.state = 1;
      this.heldMotion = this.rig.motion;
    }
    if (this.state === 1) {
      const e = this.ride ? this.toRide(w.player ?? w.eye) : [...(w.player ?? w.eye)];
      const p = this.place.pos;
      this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - e[0]!, p[2] - e[2]!), 0x68);
      const t = view(this.tail);
      if (t && t.byteLength >= 0x10 && w.camPath === t.getInt16(0xc, true) && w.camTime === t.getInt16(0xe, true)) {
        this.behaviour = this.recordNext;
        this.state = 0;
      }
    }
    if (!(this.flags & 0x40000000) && this.heldMotion >= 0 && this.rig.motion !== this.heldMotion) this.rig.blendTo(this.heldMotion, 0, 10);
  }

  /** Its jump data (FUN_0044c1c0: the record's +8 pointer in its next behaviour): {x, z, vy, g, motion, off, flag}. */
  private jumpData(w: World) {
    const p = this.i32(8) >>> 0, wd = (o: number) => w.eventWord?.(p + o) ?? 0;
    const fl = (o: number) => new Float32Array(new Int32Array([wd(o)]).buffer)[0]!;
    const h = (o: number) => ((wd(o & ~3) >> ((o & 2) * 8)) << 16) >> 16;
    return { x: fl(0), z: fl(4), vy: fl(8), g: fl(12), motion: h(0x10), off: h(0x12), flag: h(0x14) };
  }

  /**
   * Behaviour 0x30 (FUN_0044ccc0): the jump off the ride. 0: its motion (blend 10), flags | 0x2000. 1: turning to the
   * target in the ride's frame; at the take-off frame out into the world, flags2 & ~0x20010000 | 0x4000, the speed
   * to land on (x, z) at the top of an arc of vy under g. 2: falling (the flag frame: flags | 0x4000), into water a
   * splash (effect 0x61, once) and on to the floor under it; pitch and roll halved; landed: 0x1c16a9 on material 0x35,
   * the speed gone, flags2 & ~0x14000; no hp → dying (6) — else 3. 3: at its motion's end, the approach (1).
   */
  private jumpFromRide(w: World) {
    const d = this.jumpData(w), r = this.rig, p = this.place.pos;
    switch (this.state) {
      case 0:
        r.blendTo(d.motion, 0, 10);
        this.state = 1;
        this.flags |= 0x2000;
        return;
      case 1: {
        // the target in the ride's frame — the exe takes it so even on the take-off frame, after moving out of it
        const e = this.ride ? this.toRide([d.x, (w.player ?? w.eye)[1]!, d.z]) : [d.x, 0, d.z];
        if (r.frame === d.off) {
          this.leaveRide();
          this.flags2 = ((this.flags2 & 0xdffeffff) | 0x4000) >>> 0;
          let t = f32(d.vy / d.g);
          if (t < 0) t = -t;
          this.vel = [f32((d.x - this.place.pos[0]) / f32(t + t)), d.vy, f32((d.z - this.place.pos[2]) / f32(t + t))];
          this.acc = [0, d.g, 0];
          this.state = 2;
        }
        const q = this.place.pos; // (out of the ride now on the take-off frame)
        this.place.angles[1] = turnTowards(this.place.angles[1], heading(q[0]! - e[0]!, q[2]! - e[2]!), 0x68);
        return;
      }
      case 2: {
        this.fall();
        if (r.frame === d.flag) this.flags |= 0x4000;
        let hit = w.floorHit?.(p[0], f32(p[1] + 100), p[2]) ?? { y: w.defaultFloor ?? 0, material: 0 };
        let floor = hit.y;
        if (p[1] < floor && (hit.material === 0x37 || hit.material === 5)) {
          if (!(this.flags2 & 0x10000)) {
            w.addObject?.(new GroundEffect(w, { pos: [p[0], floor, p[2]], kind: 0x61, facing: 2 }));
            this.flags2 = (this.flags2 | 0x10000) >>> 0;
          }
          let y = floor;
          for (let n = 0; n < 2000 && (hit.material === 0x37 || hit.material === 5); n++) {
            y = f32(y - 1);
            hit = w.floorHit?.(p[0], y, p[2]) ?? { y: w.defaultFloor ?? 0, material: 0 };
          }
          floor = hit.y;
        }
        this.place.angles[0] = (this.place.angles[0] << 16 >> 16) >> 1;
        this.place.angles[2] = (this.place.angles[2] << 16 >> 16) >> 1;
        // Not in the exe, which lands at any speed: on the frame after take-off the boat it left has moved under it, and
        // Stage 3's jumper, some 0.35 past that boat's side here, came down on its rim at once and stayed beside the
        // player's boat, out of view. (Why the exe's clears the rim is not known.) So: no landing on the way up.
        if (p[1] <= floor && this.vel[1]! <= 0) {
          if (hit.material === 0x35) w.sound?.(0x1c16a9);
          this.vel = [0, 0, 0];
          this.acc = [0, 0, 0];
          p[1] = floor;
          this.flags2 = (this.flags2 & 0xfffebfff) >>> 0;
          if (this.hp < 1) {
            this.behaviour = 6;
            this.flags = (this.flags & ~0x20000) >>> 0;
            this.flags2 = (this.flags2 | 0xa0000002) >>> 0;
            this.state = 0;
          } else {
            this.flags = (this.flags & (hit.material === 0 ? 0xfffd9fff : 0xffff9fff)) >>> 0;
            this.state = 3;
            this.flags2 = (this.flags2 | 0x20000000) >>> 0;
          }
        }
        const e = w.player ?? w.eye;
        this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - e[0]!, p[2] - e[2]!), 0x1a0);
        return;
      }
      case 3: {
        if (r.frame === w.motions.frames(r.motion) - 1) {
          this.behaviour = 1;
          this.state = 0;
        }
        const e = w.player ?? w.eye;
        this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - e[0]!, p[2] - e[2]!), 0x1a0);
      }
    }
  }

  /** FUN_00437250: turn to the player, at most `step` a frame. */
  private facePlayer(w: World, step: number) {
    const e = w.player ?? w.eye;
    this.place.angles[1] = turnTowards(this.place.angles[1], heading(this.place.pos[0] - e[0], this.place.pos[2] - e[2]), step);
  }

  /** Boat offset (+0x13e8): the record position, taken as relative to the boat. */
  private boatOffset: [number, number, number] = [0, 0, 0];

  /**
   * Behaviour 29 (FUN_00447b40): riding the boat (DAT_00a14394). First frame: its position is kept as the offset
   * from the boat, flags2 | 0x100000. Each frame: the idle motion (FUN_00443860, from rand % 5, blend 10), position
   * = offset + the boat's; once the boat has flag 0x10000000 the next behaviour (record byte +3).
   */
  private rideBoat(w: World) {
    const b = w.boat;
    if (this.state === 0) {
      this.boatOffset = [...this.place.pos] as [number, number, number];
      this.flags2 = (this.flags2 | 0x100000) >>> 0;
      this.state = 1;
    }
    const m = w.motionSet(this.skeleton, this.kind)?.[0];
    const start = w.rand() % 5;
    if (m !== undefined && this.rig.motion !== m) this.rig.blendTo(m, start, 10);
    if (!b) return;
    for (let k = 0; k < 3; k++) this.place.pos[k] = Math.fround(this.boatOffset[k]! + b.pos[k]!);
    if (this.turnsOnBoat) this.facePlayer(w, 0x1a0);
    if (b.flags & 0x10000000) {
      this.flags2 = (this.flags2 & ~0x100000) >>> 0;
      this.behaviour = this.recordNext;
      this.state = 0;
    }
  }

  /**
   * Behaviour 32 (FUN_0044dff0; Stage 5's boat chase): it stands (motion set entry 0, or 1 with flags2 0x200000) and
   * attacks once, by the clock: i16 +4 frames after it came, then i16 +6 frames of the fight, at player i8 +8 (−1
   * either) — if they are not playing or their slot is taken, at the other, else it tries again. The swing from where
   * it stands, the hit at the row's frame. 21 frames after the boat has burst (its flag 0x40000000) it is gone.
   */
  private timedAttack(w: World) {
    const r = this.rig, table = w.attackTable(this.skeleton, this.kind), t = this.tail;
    const i16 = (o: number) => (((t?.[o] ?? 0) | ((t?.[o + 1] ?? 0) << 8)) << 16) >> 16;
    if (this.state === 0) {
      this.clock = i16(4);
      this.state = 1;
    }
    if (this.state === 1 && --this.clock <= 0) {
      this.clock = i16(6);
      this.state = 3;
    }
    if (this.state === 3 && w.inFight) this.state = 4;
    if (this.state === 4 && --this.clock <= 0 && w.inFight) {
      let v = ((t?.[8] ?? 0) << 24) >> 24;
      if (v === -1) v = w.rand() & 1;
      const free = (p: number) => victimPlaying(w, p) && !w.attackSlots[p];
      this.victim = free(v) ? v : free(1 - v) ? 1 - v : -1;
      if (this.victim !== -1) {
        w.attackSlots[this.victim] = 1;
        this.aim(w);
        this.flags = (this.flags | 0x10000000) >>> 0;
        this.attackRow = table?.picks[((w.rand() >> 4) % 10) + (this.damage & 7) * 10] ?? 0;
        const row = table?.rows[this.attackRow];
        if (row) r.blendTo(row.attack, 0, 5);
        zombieVoice(w, this.skeleton, 3);
        this.state = 5;
      }
    }
    if (this.state === 5) {
      this.aim(w);
      const row = table?.rows[this.attackRow];
      if (row && r.frame === row.hitFrame && ((this.damage & 7) & row.arms) !== row.arms) w.hitPlayer(this.victim, this.flags & 0x2000000 ? 0 : 1, row.damage); // FUN_00445590
      if (r.frame >= w.motions.frames(r.motion) - 1) {
        this.releaseAttack(w);
        this.flags = (this.flags & ~0x10000000) >>> 0;
        this.state = 6;
      }
    }
    const idle = w.motionSet(this.skeleton, this.kind)?.[(this.flags2 >>> 21) & 1];
    if (!(this.flags & 0x10000000) && idle !== undefined && r.motion !== idle) r.blendTo(idle, w.rand() % 5, 5);
    if (this.turnsOnBoat) this.facePlayer(w, 0x1a0);
    if (!w.boat || !(w.boat.flags & 0x40000000)) this.boatGone = 0;
    else if (++this.boatGone > 0x14) {
      this.behaviour = 10;
      this.state = 0;
    }
  }

  /**
   * Behaviour 24 (FUN_00446e80; Stage 3 blocks 0 and 7): out of the water beside the boat. It moves to (f +4, +8, +0xc)
   * in i16 +0x10 frames playing motion i32 +0x14, stays at that point, and i16 +0x12 frames of the fight later attacks
   * player i8 +0x1e (−1 either; the other if that one is not playing or their slot is taken, else it tries again):
   * motion i32 +0x18, the hit (7) at its frame u16 +0x1c. Then the first motion again and twice the wait.
   */
  private riseAndAttack(w: World) {
    const r = this.rig, p = this.place.pos;
    if (this.state === 0) {
      r.play(this.i32(0x14));
      this.flags = (this.flags | 0x2000) >>> 0;
      this.flags2 = (this.flags2 | 0x100000) >>> 0;
      this.clock = this.i16(0x10);
      this.vel = [(this.f(4) - p[0]) / this.clock, (this.f(8) - p[1]) / this.clock, (this.f(0xc) - p[2]) / this.clock];
      this.state = 1;
    }
    if (this.state === 1 && --this.clock <= 0) {
      this.risePoint = [p[0], p[1], p[2]];
      this.vel = [0, 0, 0]; // FUN_0043cf20
      this.clock = this.i16(0x12);
      this.state = 2;
    }
    if (this.state === 2 && w.inFight) this.state = 3;
    if (this.state === 3 && --this.clock <= 0 && w.inFight) {
      let v = ((this.tail?.[0x1e] ?? 0) << 24) >> 24;
      if (v === -1) v = w.rand() & 1;
      const free = (n: number) => victimPlaying(w, n) && !w.attackSlots[n];
      this.victim = free(v) ? v : free(1 - v) ? 1 - v : -1;
      if (this.victim !== -1) {
        w.attackSlots[this.victim] = 1;
        this.aim(w);
        this.flags = (this.flags & ~0x4000) >>> 0;
        r.blendTo(this.i32(0x18), 0, 5);
        this.state = 4;
      }
    }
    if (this.state === 4 && r.frame === (this.i16(0x1c) & 0xffff)) {
      w.hitPlayer(this.victim, 1, 7);
      this.state = 5;
    }
    if (this.state === 5 && r.frame >= w.motions.frames(r.motion) - 1) {
      this.releaseAttack(w);
      this.clock = this.i16(0x12) << 1;
      r.blendTo(this.i32(0x14), w.rand() % 10, 5);
      this.state = 2;
    }
    if (this.state > 1 && this.risePoint) [p[0], p[1], p[2]] = this.risePoint;
  }
  /** Behaviour 24: the point it holds (+0x13c4). */
  private risePoint?: [number, number, number];
  /** Behaviour 24's and 32's clock (+0x1334) and frames since the boat burst (+0x1338). */
  private clock = 0;
  private boatGone = 0;

  /**
   * Behaviour 30 (FUN_00447c50): off the boat. Wait (record +2 = 0x16: until camera time i32 +0x18; else i32 +0x18
   * frames), the crouch (skeleton 0: 0x129 to frame 0x21; others 0x3ca to 0x2c), flags | 0x2000, then the jump to
   * (f +4, +8, +0xc) in i32 +0x10 frames — the exe's phase-table jump (FUN_0043ca10 / FUN_0043c860 / FUN_0043c690)
   * is stood in for by a ballistic one (gravity 0.0272) — the landing effect, then behaviour 1.
   */
  private jumpOff(w: World) {
    const r = this.rig;
    switch (this.state) {
      case 0:
        this.wait = this.i32(0x18);
        this.state = 1;
      // falls through
      case 1:
        if (this.tail?.[2] === 0x16) {
          if (w.camTime !== this.wait) return;
        } else if (--this.wait > 0) return;
        r.blendTo(this.skeleton === 0 ? 0x129 : 0x3ca, 0, 5);
        this.wait = this.skeleton === 0 ? 0x21 : 0x2c;
        this.flags |= 0x2000;
        this.state = 2;
      // falls through
      case 2:
        if (r.frame < this.wait) return;
        {
          // FUN_0043ca10(pos, target, i32 +0x10 frames): there in that many frames (gravity taken as 0.0272)
          const p = this.place.pos, t: [number, number, number] = [this.f(4), this.f(8), this.f(12)];
          const n = Math.max(1, this.i32(0x10)), g = Math.fround(0.0272);
          this.target = t;
          this.acc = [0, -g, 0];
          this.vel = [Math.fround((t[0] - p[0]) / n), Math.fround((n * n * g + 2 * (t[1] - p[1])) / (2 * n)), Math.fround((t[2] - p[2]) / n)];
          this.airFrames = n;
        }
        this.flags2 = (this.flags2 & ~0x10000) >>> 0;
        this.state = 3;
      // falls through
      case 3:
        this.fall();
        if (--this.airFrames >= 0) return;
        this.vel = [0, 0, 0];
        this.acc = [0, 0, 0];
        if (this.kind === 5) w.shakeStart = 0x20;
        else this.landingEffect(w);
        w.sound?.(this.kind === 5 ? 0x1c16a9 : 0x2a16a9);
        this.flags &= ~0x2000;
        this.flags2 = (this.flags2 & ~0x110000) >>> 0;
        this.behaviour = 1;
        this.state = 0;
    }
  }

  private dormant(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.flags = (this.flags | 0x100) >>> 0;
      const m = this.i32(8);
      r.blendTo(m, w.rand() % w.motions.frames(m), 5);
      this.state = 1;
    }
    if (this.state === 1) {
      if (w.flags[this.tail?.[4] ?? 0] !== 1) return;
      this.flags = (this.flags & ~0x10000) >>> 0;
      w.enemies++;
      w.attackers++;
      this.sinkTimer = this.i32(0xc);
      this.state = 2;
    }
    if (this.state === 2) {
      if (--this.sinkTimer >= 1) return;
      r.blendTo(this.i32(0x10), w.rand() % 10, 5);
      this.state = 3;
    }
    if (this.state === 3 && (r.motion !== 0x3c3 || r.frame >= w.motions.frames(0x3c3) - 1)) {
      this.behaviour = 1;
      this.state = 0;
      this.flags = (this.flags & ~0x100) >>> 0;
    }
  }

  /** Behaviour and state to go back to after behaviour 45 (+0x1358 / +0x135c). */
  private resumeBehaviour = 1;
  private resumeState = 0;
  private pauseTimer = 0;

  /** Save the current behaviour / state and pause in behaviour 45 (the exe's switch to 0x2d). */
  private pauseThenResume() {
    this.resumeBehaviour = this.behaviour;
    this.resumeState = this.state;
    this.behaviour = 0x2d;
    this.state = 0;
  }

  /**
   * Behaviour 45 (0x2D, FUN_0044bf80): after its civilian died — stand in the idle motion (motion set entry 0) for
   * 10–20 frames, then go back to the saved behaviour. From behaviour 35 with a step list ending in −1 that is 35
   * again, which replays the last step and pauses again: the zombie stays over the body until it is typed.
   */
  private pauseOverVictim(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.pauseTimer = (w.rand() % 0xb) + 10;
      const idle = w.motionSet(this.skeleton, this.kind)?.[0];
      if (idle !== undefined && r.motion !== idle) r.blendTo(idle, 0, 10);
      this.state = 1;
      this.stepMotion = r.motion;
    } else if (this.state === 1 && --this.pauseTimer === 0) {
      this.behaviour = this.resumeBehaviour;
      this.state = this.resumeState;
    }
    if (!(this.flags & 0x40000000) && r.motion !== this.stepMotion && this.stepMotion > 0) r.blendTo(this.stepMotion, 0, 10);
  }

  /**
   * Behaviour 39 (FUN_0044b280): hidden (flags | 0x18000: no box, not registered; not drawn — +0x1fc bit 1, rig
   * +0x1d8) until its civilian releases attackers (civilian op 0x1A: behaviour +0x2c, count +0x2e). Released: that
   * behaviour from state 0 (run at once), flags back; behaviour 0x31: dead flag, the enemy counts drop (FUN_00445660 /
   * FUN_00445680) and it is removed (FUN_00437090) the next frame.
   */
  private waitRelease(w: World) {
    const civ = this.parent as { release?: { behaviour: number; count: number } } | undefined;
    if (this.state === 2) {
      this.dead = true;
      return;
    }
    if (this.state === 0) {
      this.savedFlags = this.flags;
      this.flags = (this.flags | 0x18000) >>> 0;
      this.hidden = true;
      this.state = 1;
    }
    const rel = civ?.release;
    if (!rel || rel.count === 0) return;
    rel.count--;
    if (rel.behaviour === 0x31) {
      this.flags = (this.flags | 0x4000000) >>> 0;
      w.attackers--;
      w.enemies--;
      this.state = 2;
      return;
    }
    this.behaviour = rel.behaviour;
    this.state = 0;
    this.flags = this.savedFlags;
    this.hidden = false;
    this.runBehaviour(w);
  }

  /** After posing: anchors, sparks, registration, motion counter. */
  /** +0x138: pushed by another object (core/push.ts). */
  pushedBy?: Pushable['pushedBy'];
  /** +0x133c: frames until bit 0x400000 may flip again. */
  private pushTimer = 0;

  /** FUN_00443b10: the sphere centre (x, y + 3.5 + 1 — + 0.5 with +0x1370 bit 0x2000000 —, z), radius +0x128 = 3.5. */
  pushSphere(): { centre: Vec3; radius: number } | undefined {
    if (this.hidden || this.dead) return undefined;
    const p = this.place.pos;
    const radius = this.flags2 & 0x4000000 ? f32(3.5 * f32(0.8)) : 3.5; // (FUN_0044d1d0: a crawling half's)
    return { centre: [p[0], f32(f32(radius + p[1]) + (this.flags2 & 0x2000000 ? f32(0.5) : 1)), p[2]], radius };
  }

  /** FUN_00443950 (the +0x12f4 callback): pushed by others, pushing away from them; bit 0x400000 flips while pushing. */
  private pushing(w: World) {
    this.flags2 = (this.flags2 & ~0x800000) >>> 0;
    if (this.flags2 & 0x40000000) {
      takePush(this, this.place.pos);
      const s = this.pushSphere();
      const hit = s && pushTest(w, this, s.centre, s.radius);
      if (hit) {
        let k = f32(hit.depth * f32(0.1));
        if (this.flags & 0x18000000) k = f32(k * f32(1.8));
        this.place.pos[0] = f32(hit.dir[0] * k + this.place.pos[0]);
        this.place.pos[2] = f32(hit.dir[2] * k + this.place.pos[2]);
        this.flags2 = (this.flags2 | 0x800000) >>> 0;
      }
    }
    if (this.flags2 & 0x20000000) {
      // FUN_0040ff10: out of the area's collision meshes (all three axes)
      const s = this.pushSphere();
      const out = s && w.pushOut?.(s.centre, s.radius);
      if (out) {
        for (let k = 0; k < 3; k++) this.place.pos[k] = f32(out.dir[k]! * out.depth + this.place.pos[k]!);
        this.flags2 = (this.flags2 | 0x800000) >>> 0;
      }
    }
    // FUN_00443b60 (unless +0x34 bit 0x20000): y = the floor below y + 6 — with +0x1370 bit 0x4000000 a drop of more
    // than 10 starts behaviour 0xb (a fall)
    if (!(this.flags & 0x20000) && !this.hidden) {
      const p = this.place.pos;
      const floor = w.floorAt?.(p[0], f32(p[1] + 6), p[2]);
      if (floor !== undefined && Number.isFinite(floor)) {
        if (!(this.flags2 & 0x4000000) || p[1] <= floor || Math.abs(p[1] - floor) <= 10) p[1] = f32(floor);
        else if (this.behaviour !== 11) [this.behaviour, this.state] = [11, 0];
      }
    }
    if (--this.pushTimer < 0 && this.flags2 & 0x800000) {
      this.pushTimer = 0x3c;
      this.flags2 = (this.flags2 ^ 0x400000) >>> 0;
    }
  }

  private afterPose(w: World) {
    // FUN_00420720: join the queue (shown, not dead, +0x1370 bit 0x8000000 clear), key = trunc(distance × 10)
    if (this.flags & 1 && !(this.flags & 0x4000000) && !(this.flags2 & 0x8000000) && !this.dead)
      w.queue?.push({
        key: Math.trunc(this.playerDistance(w) * 10),
        backingOff: (this.flags & 0x20000000) !== 0,
        setPlaces: (all, ready) => {
          this.queuePlace = all;
          this.queueReady = ready;
        },
      });
    // FUN_00475420: the aim joint's view position (+0x10c) and world position (+0x100) — joint 1; with flag byte
    // 0x110 set: 9 unless kind 4 without flags2 0x8000000; else kind 5 → 9, flags2 0x10000000 → 2; 3.5 lower with
    // that flag (and flags2 0x2000000 clear) or kind 5. FUN_00436f00(4): +0x100 y + 4, then the fight registration.
    const flag110 = w.flags[0x110] === 1;
    let aj = 1;
    if (flag110) {
      if (this.kind !== 4 || this.flags2 & 0x8000000) aj = 9;
    } else if (this.kind === 5) aj = 9;
    else if (this.flags2 & 0x10000000) aj = 2;
    const j = this.rig.joints[aj]?.matrix;
    if (j) {
      const world: Vec3 = [j[12]!, j[13]!, j[14]!];
      this.anchor = transformPoint(w.view, world) as Vec3;
      if ((flag110 && !(this.flags2 & 0x2000000)) || this.kind === 5) world[1] = f32(world[1] - f32(3.5)); // @004e53dc
      this.worldAnchor = [world[0], f32(world[1] + 4), world[2]];
    }
    this.drawSparks(w);
    if (!(this.flags & 0x10000) && !this.dead) {
      // FUN_00436f00(4.0) → FUN_004205d0: the aim point is +0x100
      w.active++;
      w.aims?.push({ pos: [...this.place.pos], aim: [...(this.worldAnchor ?? this.place.pos)] as Vec3, slot: this.victim });
    }
    if (!(this.flags & 0x4000) && !poseHeld(w)) {
      this.rig.counter++;
      this.rig.counter1++; // FUN_004438b0: both channels
    }
  }

  /** Approach band row (obj +0x1323, set in FUN_00441d80). */
  private get bandRow() {
    return this.skeleton === 0 ? 2 : 0;
  }

  /** Ground distance to the player. */
  private playerDistance(w: World) {
    const e = (w.player ?? w.eye), dz = this.place.pos[2] - e[2], dx = this.place.pos[0] - e[0];
    return f32(Math.sqrt(dz * dz + dx * dx));
  }

  /**
   * FUN_00445750: 1 within near, 2 near–mid, 3 mid–far, 4 beyond far; sets the allowance +0x135c — how many zombies
   * may be ahead of this one: counts[0] (bands 1–2), counts[0] + counts[1] (3), all three (4).
   */
  private band(w: World): number {
    const d = this.playerDistance(w), [near, mid, far] = w.bands[this.bandRow] ?? [25, 38, 51];
    const [a, b, c] = w.attackCounts ?? [2, 3, 4];
    if (d > far!) {
      this.allowance = a! + b! + c!;
      return 4;
    }
    if (d > mid!) {
      this.allowance = a! + b!;
      return 3;
    }
    this.allowance = a!;
    return d > near! ? 2 : 1;
  }

  /** Behaviour 33: frames left (+0x1334), the hand being thrown from (+0x1360) and the attack row (+0x131e). */
  private throwTimer = 0;
  private throwHand = 0;
  private throwRow = 0;

  /** Items in hand: joints 5 / 8 holding an item model (the hand model ranges per skeleton, FUN_00448310). */
  private handItems(): [boolean, boolean] {
    const H = HANDS[this.skeleton];
    if (!H) return [false, false];
    const m5 = this.rig.model(5), m8 = this.rig.model(8);
    return [m5 > H.j5[0] && m5 < H.j5[1], m8 > H.j8[0] && m8 < H.j8[1]];
  }

  /** FUN_004ab710: a kind-7 thrower's items in hand (skeletons 0x13 / 0x14 only; 0 otherwise). */
  itemsInHand(): number {
    if (this.kind !== 7 || (this.skeleton !== 0x13 && this.skeleton !== 0x14)) return 0;
    const [a, b] = this.handItems();
    return +a + +b;
  }

  /** FUN_00448110: which hand throws — both full: by a random bit; sets the attack row (hand 5 → row 0, else 1). */
  private chooseHand(w: World): number {
    const [h5, h8] = this.handItems();
    const even = (w.rand() & 1) === 0;
    const hand = even ? (h5 ? 5 : h8 ? 8 : 0) : h8 ? 8 : h5 ? 5 : 0;
    this.throwRow = hand === 5 ? 0 : 1;
    return hand;
  }

  /** FUN_00449980: let go of the item in `hand` — the hand shows empty, the item flies as its own object. */
  private throwFromHand(w: World, hand: number) {
    const H = HANDS[this.skeleton];
    if (!H) return;
    const cur = this.rig.model(hand);
    let model = hand === 5 ? cur - H.item5 : cur - H.item8;
    if (this.skeleton === 0x14) model = model === 0 ? (w.rand() % 3) + 0x276 : model + 0x275;
    this.rig.modelOverride.set(hand, hand === 5 ? H.empty5 : H.empty8);
    const j = this.rig.joints[hand]?.matrix;
    const p = j ? transformPoint(j, [0, 0, 0]) : this.place.pos;
    w.addObject?.(new ThrownItem(w, { pos: [p[0]!, p[1]!, p[2]!], model, player: this.victim, strong: this.kind === 7, hand, from: [...this.place.pos] as [number, number, number] }));
  }

  /** +0x38 bits 2 / 4: the counts DAT_00a3ba4a / DAT_00a39546 already dropped for it. */
  private dropped = 0;
  /** FUN_00445660: DAT_00a3ba4a − 1, once. */
  private dropAttacker(w: World) {
    if (this.dropped & 2) return;
    this.dropped |= 2;
    w.attackers--;
  }
  /** FUN_00445680: DAT_00a39546 − 1, once. */
  private dropEnemy(w: World) {
    if (this.dropped & 4) return;
    this.dropped |= 4;
    w.enemies--;
  }

  /** FUN_004444e0: leave the fight at once (counts, attack slot) and end. */
  private removeSelf(w: World) {
    this.dropAttacker(w); // FUN_00445660 (once)
    this.dropEnemy(w); // FUN_00445680 (once)
    this.releaseAttack(w); // FUN_00445620
    this.dead = true;
  }

  /**
   * Behaviour 33 (FUN_00448310): the thrower (kind 7). Idle for record +4 (two items) / +8 (one) frames; then the
   * attack timer is cleared (FUN_004b1410(0)) and it asks for the attack slot; the throw motion (attack row by hand,
   * blend 4); at the row's frame the item is launched (FUN_00449980). Items left → again; none → idle record +0xC
   * frames, then (record next 0) back off — flag 0x20000000, distance = record +0x10 (float) — with behaviour 15,
   * which ends by leaving the fight. Other kinds throw once and approach (1). No items at the start → it leaves.
   * Drill mode's blocks 1 / 0x17 (DAT_00a10c08 = 7): taking the slot starts a timer (block 1 FUN_004ab7e0 — 60 … 30
   * frames by the hits landed —, 0x17 30) that runs through the throw; at 0, with a word box free (FUN_0041ac10), the
   * slot is given back (FUN_00445620) so the next zombie may throw while the item flies. Still holding it at the
   * throw's end → state 7: the timer again (block 1 FUN_004ab7e0, 0x17 120 frames) before it is given back. Items
   * left → the next throw at once (state 2). In block 1 the zombie then goes on to the record's next behaviour.
   */
  private throwItems(w: World) {
    const r = this.rig, kind7 = this.kind === 7;
    const idle = w.motionSet(this.skeleton, this.kind)?.[0];
    const holdIdle = () => {
      if (idle !== undefined && r.motion !== idle) r.blendTo(idle, w.rand() % w.motions.frames(idle), 5);
    };
    const row = () => w.attackTable(this.skeleton, this.kind)?.rows[this.throwRow];
    if (this.state === 0) {
      if (kind7) {
        if (!(this.flags & 0x1000000)) this.flags2 = (this.flags2 | (this.flags & 0x20000 ? 0x100001 : 1)) >>> 0;
        const n = this.handItems().filter(Boolean).length;
        if (n === 0) return this.removeSelf(w);
        this.throwTimer = this.i32(n === 2 ? 4 : 8);
      }
      this.state = 1;
    }
    if (this.state === 1) {
      if (kind7) {
        holdIdle();
        if (--this.throwTimer > 0) return;
      }
      this.state = 2;
    }
    const drill = drillBlock(w);
    const drillThrow = drill === 1 || drill === 0x17;
    if (this.state === 2) {
      if (kind7) {
        w.attackTimer = 0; // FUN_004b1410(0)
        if (!this.requestAttack(w)) return holdIdle();
        if (drillThrow && this.throwTimer < 1) this.throwTimer = drill === 1 ? throwRhythm(w) : 0x1e;
      }
      this.flags = (this.flags | 0x10000000) >>> 0;
      this.throwHand = this.chooseHand(w);
      const a = row();
      if (a) r.blendTo(a.attack, 0, 4);
      zombieVoice(w, this.skeleton, 3); // FUN_00437ab0(obj, 3): the attack / landing voice
      this.state = 3;
    }
    if (this.state === 3) {
      if (drillThrow && --this.throwTimer < 1) this.throwTimer = 0;
      const a = row();
      if (a && r.frame !== a.hitFrame) return;
      if (this.throwHand) this.throwFromHand(w, this.throwHand);
      this.state = 4;
    }
    if (this.state === 4) {
      if (drillThrow && --this.throwTimer < 1) {
        this.throwTimer = 0;
        if ((w.freeBoxSlots?.() ?? 1) > 0) this.releaseAttack(w);
      }
      if (r.frame < w.motions.frames(r.motion) - 1) return;
      this.flags = (this.flags & ~0x10000000) >>> 0;
      if (this.flags2 & 0x20000) {
        this.flags2 = (this.flags2 & ~0x20000) >>> 0;
        w.attackLock = false; // DAT_00a11a78 = 0
      }
      if (drillThrow && this.victim !== -1 && w.attackSlots[this.victim] === 1) {
        this.state = 7;
        return;
      }
      if (!kind7) {
        this.behaviour = 1;
        this.state = 0;
        return;
      }
      if (this.handItems().some(Boolean)) {
        this.state = drillThrow ? 2 : 0;
        return;
      }
      this.throwTimer = this.i32(0xc);
      this.state = 5;
    }
    if (this.state === 6) {
      holdIdle();
      if (w.enemies > 0 || !w.inFight || --this.throwTimer > 0) return;
      this.dead = true;
      return;
    }
    if (this.state === 7) {
      holdIdle();
      if (--this.throwTimer > 0) return;
      this.throwTimer = 0;
      if ((w.freeBoxSlots?.() ?? 1) === 0) return;
      this.releaseAttack(w);
      this.throwTimer = drill === 1 ? throwRhythm(w) : 0x78;
      if (this.handItems().some(Boolean)) this.state = 2;
      else [this.state, this.throwTimer] = [5, this.i32(0xc)];
      return;
    }
    if (this.state === 5) {
      holdIdle();
      if (--this.throwTimer > 0) return;
      if (this.staysPut) {
        // record param 2: its word goes and it counts as gone, but it stands there until the others are beaten
        this.dropWord = true; // FUN_004b3cb0
        this.dropAttacker(w);
        this.dropEnemy(w);
        this.releaseAttack(w);
        this.throwTimer = this.i32(0x1c);
        this.flags = (this.flags | 0x10100) >>> 0;
        this.state = 6;
        return;
      }
      this.flags = (this.flags & ~0x1000000) >>> 0;
      if (drill === 1) {
        this.behaviour = ((this.tail?.[3] ?? 0) << 24) >> 24;
        this.state = 0;
        return;
      }
      if ((((this.tail?.[3] ?? 0) << 24) >> 24) === 0) {
        this.flags = (this.flags | 0x20000000) >>> 0; // back off …
        this.walkDistance = this.f(0x10); // … this far (raw float, +0x1374)
        this.behaviour = 15;
        this.state = 1;
      } else {
        // leap at once to the record's point +0x10…, gravity +0x20 (Stage 3's throwers), a kind 5 from then on
        this.behaviour = 0x1a;
        this.state = 1;
        this.wait = 0;
        this.target = [this.f(0x10), this.f(0x14), this.f(0x18)];
        this.gravity = this.f(0x20);
        if (this.kind === 7) this.kind = 5;
      }
    }
  }

  /** Behaviour 5 (FUN_004446c0): wait (idle motion by flag +0x1370 bit 21), facing the player, until the queue moves. */
  private waitTurn(w: World) {
    if (this.state === 0) this.state = 1;
    else if (this.state !== 1) return;
    const m = w.motionSet(this.skeleton, this.kind)?.[(this.flags2 >>> 21) & 1];
    if (m !== undefined && this.rig.motion !== m) this.rig.blendTo(m, w.rand() % 5, 10);
    const target = heading(this.place.pos[0] - (w.player ?? w.eye)[0], this.place.pos[2] - (w.player ?? w.eye)[2]);
    this.place.angles[1] = turnTowards(this.place.angles[1], target, 0x40); // FUN_00437250
    if (this.queuePlace < this.allowance) {
      this.behaviour = 1;
      this.state = 0;
    }
  }

  /** FUN_00443860: switch to a motion (blended) if not already playing it — not during a whole-body flinch; during an
   *  upper-body one only the legs (FUN_00475a20). */
  private setMotion(id: number, start: number, blend: number) {
    if (this.flags2 & 0x2000 || this.rig.motion === id) return;
    if (this.flags2 & 0x1000) this.rig.blendLower(id, start, blend);
    else this.rig.blendTo(id, start, blend);
  }

  /** Behaviour 1 (FUN_00444520): walk towards the player, turning; within the near band → behaviour 2. */
  private approach(w: World) {
    const set = w.motionSet(this.skeleton, this.kind);
    const fast = (this.flags >>> 27) & 1;
    const start = w.rand();
    if (set) this.setMotion(set[2 + fast]!, start % w.motions.frames(set[2 + fast]!), 10);
    w.rand(); // FUN_00444520: (rand & 0xff) < 4 with +0x1370 & 0x3000000 → FUN_0044d1b0, cut in two: 0x1000000 is never set here
    if (this.band(w) === 1) {
      this.behaviour = 2;
      this.state = 0;
      return;
    }
    // FUN_004372a0: aim at a point 1.5 ahead of the player (turned by the player's y coordinate, as the exe does)
    const e = (w.player ?? w.eye);
    const off = transformDir(rotationMatrix([0, Math.trunc(e[1]), 0]), [0, 0, 1.5]);
    const target = heading(this.place.pos[0] - (e[0] + off[0]!), this.place.pos[2] - (e[2] + off[2]!));
    this.place.angles[1] = turnTowards(this.place.angles[1], target, Math.trunc((fast * 1.5 + 1) * 416));
    // too far back in the queue for this band → wait (5); the idle variant from @004f1334[(rand >> 4) % 10]
    if (this.allowance <= this.queuePlace) {
      const variant = [1, 1, 1, 1, 1, 1, 1, 0, 0, 0][(w.rand() >> 4) % 10]!;
      this.behaviour = 5;
      this.state = 0;
      this.flags2 = (this.flags2 | (variant << 21)) >>> 0;
    }
    // (band 3–4, kind 8: FUN_00447ff0 may switch to 0x21 — not used by these zombies)
  }

  /** Behaviour 2 (FUN_00444770): stand facing the player; take the attack slot → 3; too close → 4. */
  private stand(w: World) {
    this.band(w); // FUN_00445750: the allowance (+0x135c) for this band
    this.armsKind(); // FUN_00444970
    if (this.flags2 & 0x20000 && !this.onScreen(w)) {
      // the off-screen attacker stands off screen again: the lock goes
      this.flags2 &= ~0x20000;
      w.attackLock = false;
    }
    const near = (w.bands[this.bandRow] ?? [25])[0]!;
    if (this.skeleton !== 0 && !(this.flags2 & 0x40400) && this.playerDistance(w) < near - 1) {
      this.behaviour = 4;
      this.state = 0;
      return;
    }
    if (!this.once) this.coolDown = 0;
    else if (this.flags2 & 0x40000 && --this.coolDown < 1) this.once = false;
    // Allowed to ask: no +0x400 flag, within the queue allowance, fewer than 3 ready ahead, no cool-down
    if (this.coolDown < 1 && !(this.flags2 & 0x400) && this.queuePlace < this.allowance && this.queueReady < 3 && this.requestAttack(w)) {
      this.behaviour = this.kind === 4 ? 0x34 : 3;
      this.state = 0;
      return;
    }
    const set = w.motionSet(this.skeleton, this.kind);
    if (set && this.rig.motion !== set[0]) {
      this.rig.blendTo(set[0]!, w.rand() % 5, 10);
      w.sound?.(0x1917a9); // a groan
    }
    if (this.flags2 & 0x400 && w.motions.frames(this.rig.motion) - 2 <= this.rig.frame) this.flags2 &= ~0x400;
    const target = heading(this.place.pos[0] - (w.player ?? w.eye)[0], this.place.pos[2] - (w.player ?? w.eye)[2]);
    this.place.angles[1] = turnTowards(this.place.angles[1], target, 0x40); // FUN_00437250
  }

  /**
   * Behaviour 0x17 (`FUN_00446cf0`): a zombie under the water that attacks as the boat passes (Stage 3's opening).
   * State 0 plays the rise motion (record +8; 0xbc → motion 0xbd) and reads the camera-time cue (+4). When the camera
   * reaches the cue (−1 = at once), it clears the attack timer, takes a victim, aims, splashes out of the water
   * (`FUN_00445d80`) and, for a 0xbc rise, loops motion 0xbc; then it hits the player at the record's frame (+0xc;
   * damage 9 unless the motion is 0xb3), and at the motion's end leaves a splash and removes itself (`FUN_004444e0`).
   */
  private surfaceAttack(w: World) {
    const r = this.rig, motion = this.i32(8), hitFrame = this.i32(0xc);
    if (this.state === 0) {
      this.surfaceCue = this.i32(4);
      if (motion === 0xbc) r.play(0xbd);
      else {
        r.play(motion);
        this.flags = (this.flags | 0x4000) >>> 0;
      }
      this.flags2 |= 0x100000;
      this.state = 1;
    }
    if (this.state === 1) {
      if (!(this.surfaceCue === -1 || w.camTime === this.surfaceCue)) return;
      if (motion === 0xbc) r.play(0xbc);
      w.attackTimer = 0; // FUN_004b1410(0): so the victim can be taken now
      this.requestAttack(w); // FUN_00444e90
      this.aim(w); // FUN_00445000
      this.flags = (this.flags & 0xffffbeff) >>> 0;
      this.waterSplash(w); // FUN_00445d80
      this.state = 2;
    }
    if (this.state === 2) {
      if (r.frame === hitFrame && (this.victim === 0 || this.victim === 1)) w.hitPlayer(this.victim, 1, motion !== 0xb3 ? 9 : 0);
      if (r.frame >= hitFrame) this.state = 3;
    }
    if (this.state === 3 && r.frame >= w.motions.frames(r.motion) - 1) {
      this.waterSplash(w);
      this.dropEnemy(w);
      this.dropAttacker(w);
      this.releaseAttack(w);
      this.dead = true; // FUN_004444e0 → FUN_00437090
    }
  }

  /** FUN_00445d80: in a moving fight, the splash as it breaks the water — sound and a 0x62 ground effect at the floor. */
  private waterSplash(w: World) {
    const p = this.place.pos, fy = w.floorAt?.(p[0], f32(p[1] + 1), p[2]) ?? p[1];
    w.sound?.(0x4116a9);
    w.addObject?.(new GroundEffect(w, { pos: [p[0], fy, p[2]], kind: 0x62, facing: 1 }));
  }

  /**
   * FUN_00444e90: the victim — not while another attack that began off screen holds the lock (DAT_00a11a78). One
   * player in the game (DAT_00a3b844 = 1): that player, if their attack slot is free. Two: with one of them playing
   * (DAT_00a3b840 = 1) a random one whose slot is free; with this the only enemy (DAT_00a39546 = 1) a random one, none
   * if their slot is taken; else by the side of the screen (FUN_00437020: the right → player 2) or, from the left,
   * player 1 if free. The victim must be playing in a fight (FUN_00437180). Starting off screen takes the lock (flags2
   * 0x20000).
   */
  private requestAttack(w: World): boolean {
    this.victim = -1;
    if ((w.attackTimer ?? 0) !== 0) return false; // FUN_004b14c0: the attack timer has not run out
    if (w.lesson) return false; // Tutorial mode: no player has joined (DAT_00a3b844 = 0) — no victim
    if (w.attackLock) return false;
    const slots = w.attackSlots;
    let v = zombieVictim(w, () => this.screenSide(w) !== -1);
    // FUN_00437180: in a fight (camera mode 2), and the victim playing (state 5)
    if (v !== -1 && !(w.inFight && victimPlaying(w, v))) v = -1;
    if (v === -1) return false;
    this.victim = v;
    if (!this.onScreen(w)) {
      this.flags2 |= 0x20000;
      w.attackLock = true;
    }
    slots[v] = 1;
    return true;
  }

  /** FUN_00437020: the aim point (+0x70 / +0x78, last frame) on the screen's right → 1, else −1. */
  private screenSide(w: World): number {
    const a = this.worldAnchor;
    if (!a) return -1;
    const v = transformPoint(w.view, [a[0], f32(a[1] - 4), a[2]]);
    return 0 <= f32(f32(w.projScale * v[0]) / v[2]) ? -1 : 1;
  }

  /** FUN_00436fa0: the aim point's view position (+0x70, last frame) within |x| ≤ P/2, |y| ≤ 240 on screen. */
  private onScreen(w: World): boolean {
    const a = this.worldAnchor;
    if (!a) return false;
    const v = transformPoint(w.view, [a[0], f32(a[1] - 4), a[2]]);
    const P = w.projScale, sx = f32((P * v[0]) / v[2]), sy = f32((P * v[1]) / v[2]);
    return -(P * 0.5) <= sx && sx <= P * 0.5 && -240 <= sy && sy <= 240;
  }

  /**
   * FUN_00444970 (behaviour 2, each frame): skeleton 1 — kind 0 once neither arm shows its damaged models; skeletons
   * 0x13 / 0x14 (not kinds 5 / 7) — an arm whose model is outside its ranges is lost (+0x131c bit), the kind = arms
   * left (0–2), and with flags2 0x40 none left → kind 5.
   */
  private armsKind() {
    const m5 = this.rig.model(5), m8 = this.rig.model(8);
    const inR = (v: number, lo: number, hi: number) => lo <= v && v <= hi;
    if (this.skeleton === 1) {
      if (!(inR(m5, 0x1ef4, 0x1ef6) || inR(m8, 0x1eee, 0x1ef0))) this.kind = 0;
      return;
    }
    if ((this.skeleton !== 0x13 && this.skeleton !== 0x14) || this.kind === 7 || this.kind === 5) return;
    let n = 0;
    if (inR(m5, 0x221f, 0x2223) || inR(m5, 0x2251, 0x2254)) n++;
    else this.damage |= 1 << 1; // @004e5455
    if (inR(m8, 0x2217, 0x221b) || inR(m8, 0x224a, 0x224d)) n++;
    else this.damage |= 1 << 2; // @004e5458
    this.kind = n;
    if (this.flags2 & 0x40 && this.kind === 0) {
      this.kind = 5;
      this.flags2 &= ~0x40;
    }
  }

  /** FUN_00445620: give the attack slot back (and the off-screen lock, flags2 0x20000). */
  private releaseAttack(w: World) {
    if (this.victim !== -1) {
      w.attackSlots[this.victim] = 0;
      this.victim = -1;
    }
    if (this.flags2 & 0x20000) {
      this.flags2 &= ~0x20000;
      w.attackLock = false;
    }
  }

  /** FUN_00445000, one player: face the player at once; the attack point is the player. */
  private aim(w: World) {
    let e = (w.player ?? w.eye) as readonly number[];
    // with two players: 1.2 to the victim's side of the camera and 1.5 before it
    if (this.victim !== -1 && playerCount(w) !== 1) e = transformPoint(rotateYLocal(translateLocal(identity(), e[0]!, e[1]!, e[2]!), w.camYaw), [f32((1 - 2 * this.victim) * f32(-1.2)), 0, -1.5]);
    this.place.angles[1] = heading(this.place.pos[0] - e[0]!, this.place.pos[2] - e[2]!);
    this.attackPoint = [e[0]!, e[1]!, e[2]!];
  }

  /** Ground distance to the attack point. */
  private attackDistance() {
    const dz = this.place.pos[2] - this.attackPoint[2], dx = this.place.pos[0] - this.attackPoint[0];
    return f32(Math.sqrt(dz * dz + dx * dx));
  }

  /** Behaviour 3 (FUN_00444ac0): walk in, swing, hit on the row's frame, then back off (4). */
  private attack(w: World) {
    const table = w.attackTable(this.skeleton, this.kind);
    const r = this.rig;
    if (this.state === 0) {
      this.flags = ((this.flags & ~0x100) | 0x10000000) >>> 0;
      const n = w.rand();
      this.attackRow = table?.picks[((n >> 4) % 10) + (this.damage & 7) * 10] ?? 0;
      // Drill mode: block 0xd always row 0; block 0x19 (Typing Speed 1) row 3 for skeleton 0
      if (w.drill && w.block === 0xd) this.attackRow = 0;
      else if (w.drill && w.block === 0x19 && this.skeleton === 0) this.attackRow = 3;
      this.state = 1;
    }
    const row = table?.rows[this.attackRow];
    if (this.state === 1) {
      this.aim(w);
      if (row && this.attackDistance() > row.distance && !this.once) {
        if (r.motion !== row.approach) r.blendTo(row.approach, 0, 10);
        return;
      }
      if (row) r.blendTo(row.attack, 0, 5);
      this.flags2 = ((this.flags2 & ~0x10000) | 0x80000) >>> 0;
      zombieVoice(w, this.skeleton, 3); // FUN_00437ab0(obj, 3): the attack / landing voice
      if (!(this.flags2 & 0x40000)) {
        this.spot = [...this.place.pos];
        this.flags2 |= 0x40000;
      }
      this.state = 2;
    }
    if (this.state !== 2) return;
    this.aim(w);
    if (row && r.frame === row.hitFrame && (this.victim === 0 || this.victim === 1) && ((this.damage & 7) & row.arms) !== row.arms)
      w.hitPlayer(this.victim, this.flags & 0x2000000 ? 0 : 1, row.damage); // FUN_00445590
    if (r.frame >= w.motions.frames(r.motion) - 1) {
      this.behaviour = 4;
      this.state = 0;
    }
  }

  /** Behaviour 4 (FUN_00444ce0): back off from the attack point, then free the slot and stand (2). */
  private backOff(w: World) {
    const d = this.attackDistance();
    const near = (w.bands[this.bandRow] ?? [25])[0]!;
    const set = w.motionSet(this.skeleton, this.kind);
    if (this.state === 0) {
      this.backTimer = 0;
      this.flags = ((this.flags & ~0x10000000) | 0x20000000) >>> 0;
      this.flags2 &= ~0x400000;
      this.state = 1;
    } else if (this.state !== 1) return;
    const start = w.rand();
    if (set) this.setMotion(set[4]!, start % 5, 10);
    // FUN_00437360 towards the spot it came from with a negative step: it keeps its back to it
    const target = heading(this.place.pos[0] - this.spot[0], this.place.pos[2] - this.spot[2]);
    this.place.angles[1] = turnTowards(this.place.angles[1], target, this.flags2 & 0x400000 ? 0x40 : -0x40);
    this.backTimer++;
    const far = this.backTimer > 0xf0 || near < d || (this.kind === 4 && near * Math.fround(0.7) < d);
    const r = this.rig;
    if (far && (r.motion !== 0x11d || r.frame >= w.motions.frames(0x11d) - 1)) {
      if (!this.once) this.coolDown = 0;
      this.flags = (this.flags & ~0x20000000) >>> 0;
      this.releaseAttack(w);
      this.behaviour = 2;
      this.state = 0;
    }
  }

  private get parentDead(): boolean {
    const p = this.parent as { flags?: number } | undefined;
    return !!p && ((p.flags ?? 0) & 0x4000000) !== 0;
  }

  /** FUN_0044c1c0: the step list — +8 when the current behaviour is the record's next one, else +4. */
  private listFor(): StepEntry[] {
    const next = ((this.tail?.[3] ?? 0) << 24) >> 24;
    return (this.behaviour === next ? this.steps?.[1] : this.steps?.[0]) ?? [];
  }

  /** FUN_0044c1e0: flags by the step's kill value. */
  private killFlags(kill: number) {
    if (kill === -3) this.flags = (this.flags | 0x100) >>> 0;
    else if (kill === -2) this.flags = ((this.flags & ~0x2000) | 0x400) >>> 0;
    else this.flags = (this.flags | 0x2400) >>> 0;
  }

  /**
   * FUN_0044c080: the next behaviour (the record's next; back to 1 if that was it), with its start state:
   * 34 → 1 unless the civilian is already dead (then on again); 35 / 36 → 1 with the step list; 40 → 1, or 1 (the
   * behaviour) at once when the point is already behind; 41 → 1. Flags 0x2000 / 0x400 / 0x100 cleared unless 34.
   * Behaviour 1 with record +0xC ≠ −1 becomes 42 around it (untilCue), out of the fight till then (as 41 is).
   */
  private nextBehaviour() {
    const next = ((this.tail?.[3] ?? 0) << 24) >> 24;
    this.behaviour = this.behaviour === next ? 1 : next;
    this.state = 0;
    if (this.behaviour === 0x22) {
      if (!this.civilianGone()) this.state = 1;
    } else if (this.behaviour === 0x23) {
      this.stepList = this.listFor();
      this.stepIdx = 0;
      this.state = 1;
    } else if (this.behaviour === 0x24) {
      this.stepOff = 0; // +0x139c = the raw list (FUN_0044c1c0)
      this.state = 1;
    } else if (this.behaviour === 0x28) {
      const L = this.rawList();
      if (L && this.pointBehind([L.getFloat32(0, true), L.getFloat32(4, true), L.getFloat32(8, true)])) this.behaviour = 1;
      else this.state = 1;
    } else if (this.behaviour === 0x29) {
      this.state = 1;
      if (this.i32(0xc) !== -1) this.flags = (this.flags | 0x10000) >>> 0;
    }
    if (this.behaviour === 1 && this.i32(0xc) !== -1) {
      this.inner = 1;
      this.behaviour = 0x2a;
      this.flags = (this.flags | 0x10000) >>> 0;
    }
    if (this.behaviour !== 0x22) this.flags = (this.flags & 0xffffdaff) >>> 0;
  }

  /** FUN_0044b3c0: `p` is behind the object (local z > 0). */
  private pointBehind(p: Vec3): boolean {
    const d: Vec3 = [p[0] - this.place.pos[0], p[1] - this.place.pos[1], p[2] - this.place.pos[2]];
    return transformDir(invert(rotationMatrix(this.place.angles)), d)[2]! > 0;
  }

  /** Load step `stepIdx` (states 0 / 1 of FUN_0044a310). */
  private loadStep(w: World, first: boolean) {
    const s = this.stepList[this.stepIdx]!;
    this.killFlags(s.kill);
    if (first) this.rig.blendTo(s.motion, s.start, 0);
    else if (this.rig.motion !== s.motion) this.rig.blendTo(s.motion, s.start, 10);
    this.stepMotion = s.motion;
    this.stepRepeats = s.repeats;
    this.killFrame = s.kill;
    this.stepIdx++;
    if (this.rig.motion === 0xb4 || this.rig.motion === 0xb9) this.flags2 = (this.flags2 | 0x100002) >>> 0; // out of the water
    this.markGrip(this.rig.motion, first);
    if (s.kill < 0) this.flags = (this.flags & ~0x10000000) >>> 0;
    else {
      zombieVoice(w, this.skeleton, 3); // FUN_00437ab0(obj, 3): the attack / landing voice
      this.flags = (this.flags | 0x10000000) >>> 0;
    }
    this.state = 2;
  }

  /** FUN_0044c1c0 on the raw lists: +8 when the current behaviour is the record's next one, else +4. */
  private rawList(): DataView | undefined {
    const next = ((this.tail?.[3] ?? 0) << 24) >> 24;
    const b = this.behaviour === next ? this.lists?.[1] : this.lists?.[0];
    return b ? new DataView(b.buffer, b.byteOffset, b.byteLength) : undefined;
  }

  /** Steps from the raw list at `off` (behaviour 35 continues with them: +0x139c). */
  private rawSteps(off: number): StepEntry[] {
    const next = ((this.tail?.[3] ?? 0) << 24) >> 24;
    const b = this.behaviour === next ? this.lists?.[1] : this.lists?.[0];
    return b ? readSteps(b, off) : [];
  }

  /** FUN_0044c050: once the civilian is dead, the next behaviour (the exe then goes to 0x2d unless that is 0x28). */
  private civilianGone(): boolean {
    if (!this.parentDead) return false;
    this.nextBehaviour();
    return true;
  }

  /**
   * Behaviour 34 (0x22, FUN_0044a100): chase the civilian. List: f32 reach distance, u16 signal, u16 motion,
   * u16 start frame, then behaviour 35's steps. Steer at her (FUN_00437360, at most 0x1a0 a frame) with the
   * motion's root motion until within reach → 35 from its first step (and her segment bit 0x800 if signalled).
   */
  private chaseCivilian(w: World) {
    const r = this.rig;
    const civ = this.parent as (GameObject & { place?: { pos: Vec3 }; signal?(b: number): void }) | undefined;
    if (this.state === 0 || this.state === 1) {
      this.flags = (this.flags | 0x400) >>> 0;
      const L = this.rawList();
      if (!L) return this.nextBehaviour();
      this.reach = L.getFloat32(0, true);
      this.reachSignal = L.getUint16(4, true);
      const m = L.getUint16(6, true), start = L.getUint16(8, true);
      if (this.state === 0) r.blendTo(m, start, 0);
      else if (r.motion !== m) r.blendTo(m, start, 10);
      this.stepMotion = r.motion;
      this.stepList = this.rawSteps(10);
      this.state = 2;
    } else if (this.state === 2 && civ?.place) {
      const p = this.place.pos, c = civ.place.pos;
      if (Math.hypot(p[2] - c[2], p[0] - c[0]) <= this.reach) {
        if ((this.stepList[0]?.motion ?? 0) < 1) this.nextBehaviour();
        else {
          this.behaviour = 0x23;
          this.state = 1;
          this.stepIdx = 0;
          if (this.reachSignal) civ.signal?.(0x800);
        }
      } else this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - c[0], p[2] - c[2]), 0x1a0);
    }
    if (!(this.flags & 0x40000000) && r.motion !== this.stepMotion && this.stepMotion > 0) r.blendTo(this.stepMotion, 0, 10);
    // FUN_0044c050: civilian dead → next behaviour, then a pause first (45) unless that is 40
    if (this.civilianGone() && this.behaviour !== 0x28) this.pauseThenResume();
  }

  /**
   * Behaviour 40 (0x28, FUN_0044b460): walk to a point. List: f32 x, y, z, i16 motion, i16 start frame, then
   * behaviour 35's steps. Once the point is behind it (FUN_0044b3c0: local z > 0): no steps → the next behaviour;
   * else (civilian alive) → 35 from its first step. (The exe does not steer here: the record faces it there.)
   */
  private walkToPoint(w: World) {
    const r = this.rig;
    if (this.state === 0 || this.state === 1) {
      this.flags = (this.flags | 0x2400) >>> 0;
      const L = this.rawList();
      if (!L) return this.nextBehaviour();
      this.walkTo = [L.getFloat32(0, true), L.getFloat32(4, true), L.getFloat32(8, true)];
      const m = L.getInt16(12, true), start = L.getInt16(14, true);
      if (r.motion !== m) r.blendTo(m, start, this.state === 0 ? 0 : 10);
      this.stepMotion = m;
      this.stepList = this.rawSteps(16);
      this.state = 2;
    }
    if (this.pointBehind(this.walkTo)) {
      if ((this.stepList[0]?.motion ?? 0) < 1) this.nextBehaviour();
      else if (!this.civilianGone()) {
        this.behaviour = 0x23;
        this.state = 1;
        this.stepIdx = 0;
      }
    }
    if (!(this.flags & 0x40000000) && r.motion !== this.stepMotion && this.stepMotion > 0) r.blendTo(this.stepMotion, 0, 10);
  }

  /**
   * Behaviour 41 (0x29, FUN_0044b5e0): as 40, but steering at the point (at most 0x1a0 a frame) until within 5 of it.
   */
  private walkAndSteer(w: World) {
    const r = this.rig, p = this.place.pos;
    if (this.state === 0 || this.state === 1) {
      const L = this.rawList();
      if (!L) return this.nextBehaviour();
      this.walkTo = [L.getFloat32(0, true), L.getFloat32(4, true), L.getFloat32(8, true)];
      const m = L.getInt16(12, true);
      if (r.motion !== m) r.blendTo(m, L.getInt16(14, true), this.state === 0 ? 0 : 10);
      this.stepMotion = m;
      this.stepList = this.rawSteps(16);
      this.state = 2;
    } else if (this.state === 2) {
      const t = this.walkTo;
      if (Math.hypot(p[2] - t[2], p[0] - t[0]) > 5) this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - t[0], p[2] - t[2]), 0x1a0);
      else if ((this.stepList[0]?.motion ?? 0) < 1) this.nextBehaviour();
      else {
        this.behaviour = 0x23;
        this.state = 1;
        this.stepIdx = 0;
      }
    }
    if (!(this.flags & 0x40000000) && r.motion !== this.stepMotion && this.stepMotion > 0) r.blendTo(this.stepMotion, 0, 10);
  }

  /** Behaviour 42: the behaviour it runs (+0x1330). */
  private inner = 1;

  /**
   * Behaviour 42 (0x2a, FUN_0044b780): another behaviour (from 1 on) while out of the fight, without attacking — until
   * the camera is at path i16 +0xc, time i16 +0xe: then it goes on as that one, in the fight.
   */
  private untilCue(w: World) {
    const was = this.inner;
    this.behaviour = was;
    this.runBehaviour(w);
    if (this.dead) return;
    const cue = this.i32(0xc);
    if (w.camPath === (cue << 16) >> 16 && w.camTime === cue >> 16) {
      this.flags = (this.flags & ~0x10000) >>> 0;
      this.behaviour = was;
      return;
    }
    if (this.behaviour === 3) {
      this.inner = 2;
      if (this.victim >= 0) w.attackSlots[this.victim] = 0;
    } else this.inner = this.behaviour;
    this.behaviour = 0x2a;
  }

  /**
   * Behaviour 44 (0x2c, FUN_0044ba90; Stage 2's crawlers): leap on the civilian. One at a time (her block's +0x64 = it;
   * the others stand, 0x458): the crouch 0x455, at frame 10 off to a point 1 above and 2.5 before her head in 30
   * frames (gravity −0.0408), the last frame held; past it 0x456 — she is dead — then 0x453, at frame 10 off again
   * ahead (0.5 up and along); on the floor it bounces (× −0.6, × 0.6 along) until slower than 0.4 → the next behaviour.
   */
  private leapOnCivilian(w: World) {
    const r = this.rig, p = this.place.pos;
    const civ = this.parent as (GameObject & { rig?: CharacterRig; flags?: number; leaper?: unknown }) | undefined;
    const hers = civ?.rig?.joints[2]?.matrix, mine = r.joints[2]?.matrix;
    if (!civ || !hers || !mine) return;
    const at = transformPoint(hers, [0, 1, 2.5]), from: Vec3 = [mine[12]!, mine[13]!, mine[14]!];
    const g = f32(-0.040833332);
    const floor = () => w.floorAt?.(p[0], f32(p[1] + 100), p[2]) ?? -Infinity;
    const stop = () => {
      this.vel = [0, 0, 0];
      this.leapGravity = 0;
    };
    if (this.state === 0) {
      if (civ.leaper && !(civ.leaper as { dead?: boolean }).dead) {
        if (r.motion !== 0x458) r.blendTo(0x458, 0, 10);
        this.stepMotion = 0x458;
        if (this.civilianGone() && this.behaviour !== 0x28) this.pauseThenResume();
        return;
      }
      if (this.parentDead) return this.nextBehaviour();
      civ.leaper = this;
      this.state = 1;
    }
    if (this.state === 1) {
      this.flags = (this.flags | 0x10000000) >>> 0;
      r.blendTo(0x455, 0, 10);
      this.leapGravity = 0;
      this.state = 2;
    } else if (this.state === 2) {
      this.vel[1] = f32(this.vel[1] + this.leapGravity);
      this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - at[0]!, p[2] - at[2]!), 0x1a0);
      if (r.frame === 10) {
        const k = f32(1 / 30);
        this.flags = (this.flags | 0x20000) >>> 0;
        this.flags2 = (this.flags2 | 0x100000) >>> 0;
        this.leapGravity = g;
        this.vel = [f32((at[0]! - from[0]) * k), f32(f32((at[1]! - from[1]) * k) + f32(0.6125)), f32((at[2]! - from[2]) * k)];
      } else if (r.frame === w.motions.frames(r.motion) - 1) {
        this.state = 3;
        this.flags = (this.flags | 0x4000) >>> 0;
      }
    } else if (this.state === 3) {
      this.vel[1] = f32(this.vel[1] + this.leapGravity);
      const d: Vec3 = [at[0]! - from[0], at[1]! - from[1], at[2]! - from[2]];
      if (transformDir(invert(rotationMatrix(this.place.angles)), d)[2]! > 0) {
        r.blendTo(0x456, 0, 1);
        this.flags = (this.flags & ~0x4000) >>> 0;
        stop();
        civ.flags = ((civ.flags ?? 0) | 0x4000000) >>> 0;
        w.sound?.(0xd16a9);
        this.state = 4;
      } else if (this.vel[1] < 0) {
        if (from[1] <= at[1]!) {
          this.vel[1] = 0;
          this.leapGravity = 0;
          p[1] = f32(at[1]! - from[1] + p[1]);
        } else {
          const y = floor();
          if (p[1] <= y) {
            p[1] = f32(y);
            this.vel[1] = 0;
            this.leapGravity = 0;
          }
        }
      }
    } else if (this.state === 4) {
      if (r.frame === 2) {
        r.blendTo(0x453, 0, 1);
        this.state = 5;
      }
    } else if (this.state === 5) {
      if (r.frame === 10) {
        const a = (this.place.angles[1] * Math.PI) / 0x8000;
        this.leapGravity = g;
        this.vel = [f32(Math.sin(a) * 0.5), 0.5, f32(Math.cos(a) * 0.5)];
        this.state = 6;
        this.flags = (this.flags | 0x4000) >>> 0;
      }
    } else if (this.state === 6) {
      this.vel[1] = f32(this.vel[1] + this.leapGravity);
      if (this.vel[1] < 0 && p[1] < floor()) {
        if (this.vel[1] >= f32(-0.4)) {
          this.flags = (this.flags & 0xeffdbfff) >>> 0;
          this.flags2 = (this.flags2 & ~0x100000) >>> 0;
          stop();
          civ.leaper = undefined;
          return this.nextBehaviour();
        }
        this.vel = [f32(this.vel[0] * f32(0.6)), f32(this.vel[1] * f32(-0.6)), f32(this.vel[2] * f32(0.6))];
      }
    }
  }
  /** Behaviour 44: +0x5c. */
  private leapGravity = 0;

  /** The step motion keeps running (the tail of FUN_0044a310 / FUN_0044aaf0 / FUN_0044af70). */
  private keepStepMotion(w: World) {
    const r = this.rig;
    if (this.flags & 0x40000000 || r.motion === this.stepMotion || this.stepMotion <= 0) return;
    if (this.stepRepeats < 2) r.blendTo(this.stepMotion, w.motions.frames(r.motion) - 1, 1);
    else {
      r.blendTo(this.stepMotion, 0, 10);
      this.stepRepeats--;
    }
  }

  /**
   * Behaviour 36 (FUN_0044a900): play steps {i16 motion, start, repeats, frame, flag} from the raw list; at the step's
   * frame the global flag byte DAT_00a396c0[flag] = 1 (event scripts wait on these: op 0x45). At its last repeat:
   * frame < 0 → the next step; else no step follows → the next behaviour, or 35 with the steps that follow.
   * (Block 6: the zombie released when the woman is saved climbs up — motion 1024 — and sets flag 34.)
   */
  private stepsSettingFlags(w: World) {
    const r = this.rig, L = this.rawList();
    if (!L) return this.nextBehaviour();
    const sh = (o: number) => (o + 2 <= L.byteLength ? L.getInt16(o, true) : -1);
    if (this.state === 0 || this.state === 1) {
      const o = this.state === 0 ? 0 : this.stepOff;
      this.killFlags(sh(o + 6));
      if (this.state === 0) r.blendTo(sh(o), sh(o + 2), 0);
      else if (r.motion !== sh(o)) r.blendTo(sh(o), sh(o + 2), 10);
      this.stepMotion = sh(o);
      this.stepRepeats = sh(o + 4);
      this.stepValue = sh(o + 6);
      this.itemMode = sh(o + 8); // the flag (+0x135c)
      this.stepOff = o + 10;
      this.state = 2;
    } else if (this.state === 2) {
      if (r.frame === this.stepValue && !(r.flags & 1) && this.itemMode >= 0 && this.itemMode < w.flags.length) w.flags[this.itemMode] = 1; // not while blending in
      if (r.frame === w.motions.frames(r.motion) - 1 && --this.stepRepeats === 0) {
        if (this.stepValue >= 0) {
          if (sh(this.stepOff) < 1) {
            this.nextBehaviour();
            return this.keepStepMotion(w);
          }
          this.stepList = this.rawSteps(this.stepOff);
          this.stepIdx = 0;
          this.behaviour = 0x23;
        }
        this.state = 1;
      }
    }
    this.keepStepMotion(w);
  }

  /**
   * Behaviour 37 (FUN_0044aaf0): hold an item and throw it (block 6: the zombie on the ledge over the woman).
   * List (+4 / +8 as FUN_0044c1c0): the item's data (objects/held-item.ts), i32 +8 the throw mode, then from +0x30
   * steps {i16 motion, start, repeats, value}. State 0 makes the item and plays the first step; a step's value ≥ 0 is
   * the frame that throws (the item's mode set); the step's repeats end at the motion's last frame: value < 0 → the
   * next step; ≥ 0 → 35 if steps follow, else the next behaviour. Once the item has broken (hp < 1): the civilian's
   * signal 0x800, then the next behaviour. It turns to the player all the while (0x34 a frame, 0xd0 on a throw step).
   */
  private holdAndThrow(w: World) {
    const r = this.rig, L = this.rawList();
    if (!L || !w.pe) return this.nextBehaviour();
    const sh = (o: number) => (o + 2 <= L.byteLength ? L.getInt16(o, true) : -1);
    if (this.state === 0) {
      const civ = this.parent as unknown as { flags: number; rig?: CharacterRig } | undefined;
      this.item = new HeldItem(w.pe, this, civ, L, (w.stage ?? 1) !== 1);
      w.addObject?.(this.item);
      this.killFlags(sh(0x36));
      this.itemMode = L.getInt32(8, true);
      if (r.motion !== sh(0x30)) r.blendTo(sh(0x30), sh(0x32), 0);
      this.stepMotion = sh(0x30);
      this.stepRepeats = sh(0x34);
      this.stepValue = sh(0x36);
      this.stepOff = 0x38;
      this.state = 2;
    } else if (this.state === 1 || this.state === 3) {
      const o = this.stepOff;
      this.killFlags(sh(o + 6));
      if (r.motion !== sh(o)) r.blendTo(sh(o), sh(o + 2), 10);
      this.stepMotion = sh(o);
      this.stepRepeats = sh(o + 4);
      this.stepValue = sh(o + 6);
      this.stepOff = o + 8;
      this.state++;
    } else {
      const clearLedge = () => {
        if (this.flags & 0x1000000) {
          this.flags = (this.flags & ~0x1000000) >>> 0;
          this.flags2 = (this.flags2 | 1) >>> 0;
        }
        this.kind = 0; // +0x1310 = 0: the item gone, its motion set is kind 0's
      };
      if (this.state === 2 && this.item) {
        if (this.item.hp < 1) {
          (this.parent as { signal?(b: number): void } | undefined)?.signal?.(0x800);
          clearLedge();
          this.state = 4;
        } else if (r.frame === this.stepValue && !(r.flags & 1)) {
          // the throw frame (not while blending in)
          this.item.mode = this.itemMode;
          clearLedge();
        }
      }
      const p = this.place.pos, e = (w.player ?? w.eye);
      this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - e[0], p[2] - e[2]), this.stepValue < 0 ? 0x34 : 0xd0);
      if (this.state === 4 && this.stepValue < 0) this.nextBehaviour();
      else if (r.frame === w.motions.frames(r.motion) - 1 && --this.stepRepeats === 0) {
        if (this.stepValue < 0) {
          if (this.itemMode !== 4 || !this.item) this.state--;
          else {
            // thrown at a player: when the next step is the throw, only with their attack slot free — else it waits
            // through motion 300
            const slots = w.attackSlots, it = this.item;
            if (sh(this.stepOff + 6) > 0) {
              if (playerCount(w) !== 2) it.player = Math.max(0, playersIn(w));
              else if (slots[0]) it.player = 1;
              else if (slots[1]) it.player = 0;
              else it.player = transformPoint(w.view, this.place.pos)[0]! >= 0 ? 1 : 0;
            }
            if (it.player < 0 || slots[it.player]) {
              if (r.motion !== 300) r.blendTo(300, 0, 10);
              this.stepRepeats = 1;
              this.stepMotion = r.motion;
              it.player = -1;
            } else {
              slots[it.player] = 1;
              this.state--;
            }
          }
        } else if (sh(this.stepOff) > 0) {
          this.stepList = this.rawSteps(this.stepOff);
          this.stepIdx = 0;
          this.behaviour = 0x23;
          this.state = 1;
        } else this.nextBehaviour();
      }
    }
    this.keepStepMotion(w);
  }

  /**
   * Behaviour 38 (FUN_0044af70): walk off. Not in the fight's aim list (0x10000). List: f32 point x y z, then steps
   * {i16 motion, start, repeats, mode}; at a step's last repeat the next step, or (none) stay. Modes: 0 leave once
   * off the screen (FUN_0044c210 at its anchor, radius @004e5460[skeleton]); 1 turn to the point (0x1a0) and the
   * same; 2 turn only; 3 leave when the repeats run out. Leaving (FUN_0044b1f0): flags 0x4008001, counts, gone.
   */
  private walkOff(w: World) {
    const r = this.rig, L = this.rawList();
    if (!L) return this.nextBehaviour();
    const sh = (o: number) => (o + 2 <= L.byteLength ? L.getInt16(o, true) : -1);
    if (this.state === 0) {
      this.flags = (this.flags | 0x10000) >>> 0;
      this.walkTo = [L.getFloat32(0, true), L.getFloat32(4, true), L.getFloat32(8, true)];
      r.blendTo(sh(12), sh(14), r.motion === sh(12) ? 0 : 10);
      this.stepMotion = sh(12);
      this.stepRepeats = sh(16);
      this.stepValue = sh(18);
      this.stepOff = 20;
      this.state = 2;
    } else if (this.state === 1) {
      const o = this.stepOff;
      if (r.motion !== sh(o)) r.blendTo(sh(o), sh(o + 2), 10);
      this.stepMotion = sh(o);
      this.stepRepeats = sh(o + 4);
      this.stepValue = sh(o + 6);
      this.stepOff = o + 8;
      this.state = 2;
    } else if (this.state === 2) {
      if (r.frame === w.motions.frames(r.motion) - 1 && --this.stepRepeats === 0) this.state = sh(this.stepOff) < 1 ? 3 : 1;
    }
    const leave = () => {
      this.flags = (this.flags | 0x4008001) >>> 0;
      this.removeSelf(w);
    };
    const p = this.place.pos;
    const turn = () => (this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - this.walkTo[0], p[2] - this.walkTo[2]), 0x1a0));
    const visible = () => !this.anchor || onScreen(this.anchor, w.pe ? w.pe.f32(0x004e5460 + this.skeleton * 4) : 10, w.projScale);
    if (this.stepValue === 1) turn();
    if (this.stepValue === 0 || this.stepValue === 1) {
      if (!visible() && !(this.flags & 0x4000000)) leave();
    } else if (this.stepValue === 2) turn();
    else if (this.stepValue === 3 && this.stepRepeats === 0) leave();
    if (!this.dead) this.keepStepMotion(w);
  }

  /**
   * Motion 0xba (skeletons 0xf–0x11 up out of the water): at frames 0x15 / 0x1b a splash 0x62 1.5 before it on the
   * surface, at 0x1b two rings as well.
   */
  private climbSplash(w: World) {
    const r = this.rig, p = this.place.pos;
    if (r.motion !== 0xba || (r.frame !== 0x15 && r.frame !== 0x1b)) return;
    const y = f32(w.floorAt?.(p[0], f32(p[1] + 20), p[2]) ?? p[1]);
    if (r.frame === 0x1b) for (const s of [1, 0.5]) w.addObject?.(new WaterRing(w, [p[0], y, p[2]], s));
    const q = transformPoint(rotateYLocal(translateLocal(identity(), p[0], y, p[2]), this.place.angles[1]), [0, 0, -1.5]);
    w.addObject?.(new GroundEffect(w, { pos: [q[0]!, q[1]!, q[2]!], kind: 0x62, facing: 1 }));
  }

  /** Behaviour 35 (0x23, FUN_0044a310): the scripted attack on the civilian. */
  private attackCivilian(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.stepList = this.listFor();
      this.stepIdx = 0;
      if (!this.stepList.length || this.stepList[0]!.motion < 1) return this.nextBehaviour();
      this.loadStep(w, true);
    } else if (this.state === 1) {
      if (!this.stepList[this.stepIdx] || this.stepList[this.stepIdx]!.motion < 1) return this.nextBehaviour();
      this.loadStep(w, false);
    } else if (this.state === 2) {
      const p = this.parent as { flags?: number } | undefined;
      // the kill frame counts only when the motion is not blending in (rig +0x37 bit 1); + its sound (FUN_0044c380)
      if (p && r.frame === this.killFrame && !(r.flags & 1) && !this.parentDead) {
        p.flags = ((p.flags ?? 0) | 0x4000000) >>> 0;
        killSound(w, r.motion, this.skeleton);
      }
      const m = r.motion;
      if ((m === 0x1d2 || m === 0x1ca || m === 0x1ce) && this.parentDead) return this.nextBehaviour();
      if (r.frame === w.motions.frames(m) - 1) {
        if (m === 0xb4 || m === 0xb9) this.flags2 = (this.flags2 & ~0x100000) >>> 0;
        if (!this.parentDead) {
          if (--this.stepRepeats === 0) {
            if ((this.stepList[this.stepIdx]?.motion ?? 0) >= 1) this.state = 1;
            else this.nextBehaviour();
          }
        } else {
          // FUN_0044c050 was called above: the victim is dead → already the next behaviour; with a list ending in −1
          // a short pause (45) first, unless that next behaviour is 40
          this.nextBehaviour();
          if (this.behaviour !== 0x28 && (this.stepList[this.stepIdx]?.motion ?? -1) === -1) this.pauseThenResume();
        }
      } else if (m === 0xb4 && r.frame === 0x16) w.addObject?.(new Splash(w, [...this.place.pos], [0, w.camYaw, 0], 0, 1));
      else this.climbSplash(w);
    }
    // keep the step's motion running (FUN_0044a310's tail)
    if (this.behaviour === 0x23 && !(this.flags & 0x40000000) && r.motion !== this.stepMotion && this.stepMotion > 0) {
      if (this.stepRepeats < 2) r.blendTo(this.stepMotion, w.motions.frames(r.motion) - 1, 1);
      else {
        r.blendTo(this.stepMotion, 0, 10);
        this.stepRepeats--;
      }
    }
  }

  /** Behaviour 13 (FUN_00446080): frozen and box-less until camera time i32(+4), then the get-up motion. */
  private riseUp(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.flags = (this.flags | 0x4100) >>> 0;
      r.play(this.skeleton >= 0xf && this.skeleton <= 0x11 ? 0xba : 0x411);
      this.state = 1;
    }
    if (this.state === 1) {
      if (w.camTime < (this.i32(4) >>> 0)) return;
      this.state = 2;
      this.flags = (this.flags & ~0x4100) >>> 0;
    }
    this.climbSplash(w);
    if (r.frame >= w.motions.frames(r.motion) - 1) {
      if (((this.tail?.[3] ?? 0) << 24) >> 24 === 0x0f) {
        this.walkDistance = f32(this.i32(8) >>> 0);
        this.behaviour = 0x0f;
        this.state = 1;
      } else {
        this.behaviour = 1;
        this.state = 0;
      }
    }
  }

  /** +0x1334 as Drill mode's FUN_004aad30 reads it: behaviour 14's frames left (0 before its first frame). */
  get walkLeft() {
    return this.sinkTimer;
  }

  /** Behaviour 14 (FUN_00446290): walk for i32(+4) frames, remember the spot, then approach (1). */
  private walkFrames(w: World) {
    const set = w.motionSet(this.skeleton, this.kind);
    if (this.state === 0) {
      this.sinkTimer = this.i32(4); // obj +0x1334 (shared with behaviour 7's timer)
      this.state = 1;
    }
    const m = set ? set[2 + ((this.flags >>> 27) & 1)]! : this.rig.motion;
    const start = w.rand();
    this.setMotion(m, start % w.motions.frames(m), 5);
    if (--this.sinkTimer < 1) {
      this.spot = [...this.place.pos];
      this.behaviour = 1;
      this.state = 0;
    }
  }

  /**
   * Behaviour 15 (FUN_00446350): walk until `walkDistance` from where it started, then approach (1) — in Accuracy 1
   * (Drill block 0xb) the record's next behaviour instead: 10, across the hall and gone.
   */
  private walkDistanceThenApproach(w: World) {
    if (this.state === 0) {
      this.walkDistance = this.f(4); // record +4 copied raw into the float +0x1374 (Stage 1: 16.0)
      this.state = 1;
    }
    if (this.state === 1) {
      this.state = 2;
      this.walkStart = [...this.place.pos];
    }
    const set = w.motionSet(this.skeleton, this.kind);
    const m = set ? (this.flags & 0x20000000 ? set[4]! : set[2 + ((this.flags >>> 27) & 1)]!) : this.rig.motion;
    const start = w.rand();
    this.setMotion(m, start % w.motions.frames(m), 5);
    const d = f32(Math.hypot(this.walkStart[2] - this.place.pos[2], this.walkStart[0] - this.place.pos[0]));
    if (this.walkDistance <= d) {
      this.spot = [...this.place.pos];
      if (this.flags & 0x20000000) return this.removeSelf(w); // backed off: leaves the fight (FUN_004444e0)
      this.behaviour = w.drill && w.block === 0xb ? this.recordNext : 1;
      this.state = 0;
    }
  }

  /**
   * Behaviour 18 (FUN_00446700). In Drill mode's block 1 the motion and camera time are read 0xc further on (record
   * +0x10 / +0x14, after the throws) and the zombie then leaves (behaviour 10).
   */
  private waitFor(w: World) {
    const drill1 = drillBlock(w) === 1, o = drill1 ? 0xc : 0;
    if (this.state === 0) {
      const motion = this.i32(o + 4);
      if (!(this.flags & 0x40000000) && this.rig.motion !== motion) this.rig.play(motion);
      if (w.camTime !== this.i32(o + 8)) return;
      this.state = 1;
    } else if (this.state !== 1) return;
    this.behaviour = drill1 ? 10 : ((this.tail?.[3] ?? 0) << 24) >> 24;
    this.state = 0;
  }

  /** FUN_00437460: launch towards `target` under gravity g; returns the frames in the air. */
  private launch(target: Vec3, g: number): number {
    const p = this.place.pos;
    let n = 0, fall = 0, y = p[1];
    if (target[1] < y) {
      do {
        fall = f32(fall - g);
        n++;
        y = f32(fall + y);
      } while (target[1] < y && n < 3600); // (never for a real record: no endless loop without gravity)
    }
    this.acc = [0, -g, 0];
    this.vel = [f32((target[0] - p[0]) / n), f32((n * n * g + (target[1] - p[1]) + (target[1] - p[1])) / (n + n)), f32((target[2] - p[2]) / n)];
    return n;
  }

  private fall() {
    for (let k = 0; k < 3; k++) this.vel[k] = f32(this.vel[k]! + this.acc[k]!);
  }

  /** Behaviour 26 (FUN_00447380): wait, leap down to a target, land, then the main behaviour (1). */
  private leap(w: World) {
    const r = this.rig;
    switch (this.state) {
      case 0:
        this.flags |= 0x2000;
        this.wait = this.i32(4);
        this.target = [this.f(8), this.f(12), this.f(16)];
        this.gravity = this.f(20);
        this.state = 1;
      // falls through
      case 1: {
        if (--this.wait >= 0) return;
        this.airFrames = this.launch(this.target, this.gravity);
        const jump = (this.flags & 0x1000000) !== 0;
        r.blendTo(jump ? 0x3c4 : 999, 0, jump ? 5 : 1);
        this.state = 2;
        // flags2 0x4000: a kill in the air does not start the death until it lands
        this.flags2 = ((this.flags2 & ~0x20010000) | 0x4000) >>> 0;
        this.flags &= ~0x1000000;
      }
      // falls through
      case 2:
        if (r.motion === 0x3c4) {
          if (r.frame === 0x23) {
            r.blendTo(999, 0, 0xc);
            this.state = 3;
            return;
          }
          if (r.frame > 0x1a) this.fall();
          return;
        }
        this.state = 3;
      // falls through
      case 3:
        this.fall();
        if (r.frame < 1 || this.airFrames < 0x15) this.flags &= ~0x4000;
        else {
          this.flags |= 0x4000;
          if (this.hp < 1 && r.motion !== 0x430) r.blendTo(0x430, 0, 5); // killed in the air
        }
        if (--this.airFrames >= 0) return;
        // landed: FUN_0043cf20 stops the movement
        this.flags2 = (this.flags2 | 0x20000000) >>> 0;
        this.vel = [0, 0, 0];
        this.acc = [0, 0, 0];
        this.hold = w.motions.frames(r.motion) - (w.rand() % 0x1e) - 1;
        if (!(this.flags2 & 0x10000000)) this.flags &= ~0x20000;
        // kind 5: the screen shakes for 0x20 frames; others the landing effect (*@005a223c)
        if (this.kind === 5) w.shakeStart = 0x20;
        else this.landingEffect(w);
        w.sound?.(this.kind === 5 ? 0x1c16a9 : 0x2a16a9);
        zombieVoice(w, this.skeleton, 3); // FUN_00437ab0(obj, 3): the attack / landing voice
        this.state = 4;
      // falls through
      case 4:
        if (this.hp < 1) {
          this.behaviour = 6;
          this.state = 0;
          this.flags2 = ((this.flags2 & ~0x4000) | 0x80000000) >>> 0;
        } else if (r.frame >= this.hold) {
          this.flags2 &= ~0x4000;
          this.flags &= ~0x2000;
          this.behaviour = 1;
          this.state = 0;
        }
    }
  }

  /** FUN_00411ae0: model 0x3a + frame at the hit part, in view space, sized by depth; 25 frames. */
  private drawSparks(w: World) {
    this.sparks = impactFlashes(this.sparks, this.rig, w, this.items);
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * FUN_00442c60 → FUN_00442df0 (one player), shared by the zombie and the agile zombie (FUN_00438d40): the head
 * joint's pitch / yaw (+0x1324 / +0x1328) eased 0xc0 a frame towards the player's eye height, held within ±0x4000 of
 * ahead (`bodyYaw` − 0x8000); returns the head's model matrix `M` turned by them (`J` = the joint's matrix).
 */
export function turnHead(h: { pitch: number; yaw: number }, w: World, bodyYaw: number, J: Mat4, M: Mat4): Mat4 {
  const u = (bodyYaw - 0x8000) & 0xffff;
  const p = transformPoint(J, [0, 0, 0]);
  const e = w.player ?? w.eye;
  const [pitch, yaw] = lookAngles(e[0] - p[0], f32(e[1] + 15) - p[1], e[2] - p[2]);
  let v = Zombie.approach(h.pitch, pitch & 0xffff, 0xc0);
  h.pitch = Zombie.within2(v, 0, 0x4000) ? v : Zombie.approach(h.pitch, 0, 0xc0);
  v = Zombie.approach(h.yaw, yaw & 0xffff, 0xc0);
  h.yaw = Zombie.within2(v, u, 0x4000) ? v : Zombie.approach(h.yaw, u, 0xc0);
  return rotateXLocal(rotateYLocal(rotateYLocal(M, -u), h.yaw), h.pitch);
}

/**
 * FUN_00411bc0 → task FUN_00411ae0, the impact flash of a hit (zombies FUN_004430d0, the agile zombie FUN_00438910):
 * model 0x3A + frame at the hit part's centre, moved its radius towards the eye (partSphere: +0x278 / +0x27c, +0x280 +
 * +0x288), in view space, sized by that depth (1 beyond 20, else 0.25 + depth · 0.0375)
 * · 0.15 (DAT_005fa150 is never set: 0.3 would be with it) · the caller's scale (0.75 for typing); 25 frames.
 */
export function impactFlashes(
  flashes: { part: number; frame: number; scale?: number }[],
  rig: Pick<CharacterRig, 'joints' | 'skel' | 'modelOverride'>,
  w: World,
  out: DrawItem[],
): { part: number; frame: number; scale?: number }[] {
  if (!flashes.length) return flashes;
  // FUN_00411ab0 / FUN_00411bc0: no flash with the blood effects off (DAT_00a3c1e3 ≥ 2)
  if ((w.settings?.blood ?? 0) >= 2) return [];
  const inv = invert(w.view);
  for (const s of flashes) {
    const j = rig.joints[s.part]?.matrix;
    if (!j) continue;
    const b = partSphere(rig, s.part, w); // (none: the joint itself)
    const v = transformPoint(mul(j, w.view), b?.center ?? [0, 0, 0]);
    const x = v[0], y = v[1], z = f32(v[2] + (b?.radius ?? 0));
    const k = f32((z < -20 ? 1 : f32(-z * f32(0.0375)) + 0.25) * 0.15 * (s.scale ?? 0.75));
    if (k > 0) out.push({ model: 0x3a + s.frame, world: mul(scaleLocal(translateLocal(identity(), x, y, z), k, k, k), inv) });
    s.frame++;
  }
  return flashes.filter((s) => s.frame <= 0x18);
}

/**
 * FUN_0044c380: the sound as a zombie's scripted attack kills its civilian (behaviour 35's kill frame) — by the
 * zombie's motion (+0x1b8): none for 0x1ca / 0x1ce / 0x1d0 / 0x1d2, 0x1d16a9 for 0x11b / 0x11c / 0x404; else by its
 * skeleton (+0x1f8): 2 → 0x516a9, 0xd → 0x1b16a9, 0xe / 0x13 / 0x14 → 0x316a9, the others 0x1a16a9.
 */
function killSound(w: World, motion: number, skeleton: number) {
  if (motion === 0x1ca || motion === 0x1ce || motion === 0x1d0 || motion === 0x1d2) return;
  if (motion === 0x11b || motion === 0x11c || motion === 0x404) return void w.sound?.(0x1d16a9);
  w.sound?.(skeleton === 2 ? 0x516a9 : skeleton === 0xd ? 0x1b16a9 : skeleton === 0xe || skeleton === 0x13 || skeleton === 0x14 ? 0x316a9 : 0x1a16a9);
}

/**
 * FUN_00437ab0(obj, kind): a zombie's voice. Skeletons 0, 2, 5, 6, 9, 0xe–0x11 use the first voices of each pair, the
 * others the second. Kind 0 (a hit): an impact @005a1f98[rand % 5] (BLOOD02…) and 0x617a9 / 0x817a9; 1 (a death): the
 * impact and 0xe17a9 / 0xd17a9; 2 (a death by the head): 0x516a9 / 0x116a9 by rand & 1, then 0xe17a9 / 0xd17a9; 3 (an
 * attack / a landing): @005a1fc4[rand & 1] (0x1317a9 / 0x2217a9) / @005a1fcc[rand & 1] (0x1617a9 / 0x117a9); 4: the
 * ids @005fa694 / 98 (0 — nothing). One rand call each (kept even without a sound).
 */
export function zombieVoice(w: World, skeleton: number, kind: number) {
  const other = ![0, 2, 5, 6, 9, 0xe, 0xf, 0x10, 0x11].includes(skeleton);
  const pe = w.pe, say = (id: number) => id && w.sound?.(id);
  const impact = () => (pe ? pe.u32(0x005a1f98 + (w.rand() % 5) * 4) : (w.rand(), 0));
  switch (kind) {
    case 0:
      say(impact());
      say(other ? 0x817a9 : 0x617a9);
      return;
    case 1:
      say(impact());
      say(other ? 0xd17a9 : 0xe17a9);
      return;
    case 2:
      say(w.rand() & 1 ? 0x116a9 : 0x516a9);
      say(other ? 0xd17a9 : 0xe17a9);
      return;
    case 3: {
      const r = w.rand() & 1;
      say(pe ? pe.u32((other ? 0x005a1fcc : 0x005a1fc4) + r * 4) : 0);
      return;
    }
  }
}

/**
 * FUN_0040c140: the angles (x, y, z) that rebuild `m`'s rotation in the order rotX · rotZ · rotY (read from the
 * disassembly): up = m·(0, 1, 0) → FUN_0040be60: x = trunc(atan2(up.z, up.y) · 65536 / 2π) (16-bit), d = up.y / cos x
 * (up.z / sin x when (x + 0x2000) & 0x4000), z = −trunc(atan2(up.x, d) · …); then the forward m·(0, 0, 1) turned by
 * rotZ(−z) · rotX(−x): y = trunc(atan2(g.x, g.z) · …).
 */
export function anglesXZY(m: Mat4): [number, number, number] {
  const C = 10430.378350470453, s16 = (v: number) => (Math.trunc(v) << 16) >> 16;
  const up = transformDir(m, [0, 1, 0]).map(Math.fround), fw = transformDir(m, [0, 0, 1]).map(Math.fround);
  const ax = s16(Math.atan2(up[2]!, up[1]!) * C);
  const t = ax / C;
  const d = (ax + 0x2000) & 0x4000 ? up[2]! / Math.sin(t) : up[1]! / Math.cos(t);
  const az = -s16(Math.atan2(up[0]!, d) * C);
  const g = transformDir(rotateXLocal(rotateZLocal(identity(), -az & 0xffff), -ax & 0xffff), fw);
  const ay = s16(Math.atan2(g[0]!, g[2]!) * C);
  return [ax & 0xffff, ay & 0xffff, az & 0xffff];
}

/**
 * The outer figure of the see-through zombie (skeleton 9, hp 999; FUN_00441f90 case 0x12, task FUN_00442310): it stands
 * where the zombie stands, in the same motion and frame, as chrome at alpha 0.25; after 100 frames it fades, 1/60 a
 * frame. Once the zombie attacks it is left behind where it is; gone when faded or when the zombie dies.
 */
class OuterFigure implements GameObject {
  dead?: boolean;
  private readonly rig: CharacterRig;
  private place: Placement;
  private wait = 100;
  private alpha = 0.25;
  private items: DrawItem[] = [];
  private readonly of: Zombie;

  constructor(of: Zombie, w: World) {
    this.of = of;
    const f = of.figure;
    this.place = { pos: [...f.place.pos], angles: [...f.place.angles] };
    this.rig = new CharacterRig(w.skeletons[9]!, 9, f.rig.motion, w.motions, w.skins[9]);
    this.rig.order = 1;
    w.prefetchModels?.(this.rig.modelIds());
  }

  update(w: World) {
    const f = this.of.figure;
    if (this.alpha <= 0 || f.flags & 0x4000000 || this.of.dead) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (!(f.flags & 0x10000000)) {
      this.place = { pos: [...f.place.pos], angles: [...f.place.angles] };
      if (this.rig.motion !== f.rig.motion) this.rig.play(f.rig.motion);
      this.rig.counter = f.rig.counter;
      this.rig.counter1 = f.rig.counter1;
    }
    this.rig.pose(this.place);
    const out = this.rig.draw();
    if (--this.wait < 0) this.alpha = Math.max(0, f32(this.alpha - f32(1 / 60)));
    for (const d of out) d.alpha = this.alpha;
    this.items = out;
    this.rig.counter++;
    this.rig.counter1++;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
