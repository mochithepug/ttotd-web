/**
 * Type 0x31 — the agile zombies (set-up `FUN_004383c0`, task @004386f0, behaviours @005a1fd4[obj +0x1314]):
 * skeleton 0x19 "zstin" (kind 0; Stages 1 and 2) leaps at the player, jumps back, and can jump onto a wall or the
 * ceiling beside it; 0x16 (kind 1; Stage 2) throws its maracas (objects/t31-weapon.ts) and takes new ones; 0x17 (kind 2;
 * Stage 4) comes out of the water, runs up and strikes; 0x18 (kinds 0 and 3; Stages 5 and 6) appears out of the air,
 * leaps, and throws blades that leave a trail.
 *
 * Word flags 4: a completed word is one hit (FUN_004b32f0 sets only the hit bits); the hit part is whatever the
 * object's memory held (+0x190 is never written for this type — task memory is reused, not cleared; taken as 2,
 * a typed zombie's last part); `FUN_00436890` → `FUN_00436c50(0x23)`: hp −35, so hp 100 takes three words; hp < 1
 * → the dead flag. `FUN_00438780`: a hit → (not dead) flinch (1) when standing on the ground in 7, else knocked
 * down (2); dead → 2 as well. 2 knocks it back (a jump away from the camera, at most twice), drops it, bounces, then
 * it gets up (0x138) — or, dead, it ends (4: sink, gone).
 *
 * Behaviours: 19 entrance (record motion), 7 stand and decide (`FUN_00439b70`: within 30 → 8; else a pick from
 * @005a20d4[kind][40–50 → 1, else 2] by `FUN_00439d70`), 8 approach until the attack is granted (`FUN_0043b860`:
 * the attack timer and the slot) → 9, 9 / 12 / 13 leap to 15.5 in front of the camera (the jump `FUN_0043c950`, its
 * animation phases `FUN_0043c690` from @005a2084 rows, the hit at the row's frame `FUN_0043bc90`), 10 jump back 50
 * from the player, 14 / 15 jump onto a wall to the side, 16 onto the ceiling (`FUN_0043ad20` / `FUN_0043aee0`: a
 * collision segment test), 11 fall when no floor under it, 1 flinch, 2 knocked down, 17 recover, 4 sink, 5 (0x18)
 * blink and go. Entrances: 18 run a distance, 20 one jump, 23 a motion then a leap past the camera, 26 a list of jumps,
 * 27 (Stage 5) beside the player at a camera time — a weapon at them, and gone — 34 out of the air in three steps.
 * 24 / 32 (0x17) the strike on the ground / from the water, 25 away again, 29 / 30 new weapons, 31 the throw, 33 (0x18)
 * knocked off the surface it is on. The weapons gone are bits 2 (left) and 4 (right) of +0x131c: they choose the row of
 * the decision and attack tables, and a strike with a hand that has none misses.
 * Not reached by any record, not ported: 21, 22, 28; the damage argument's end of the zombie (flag 0x2000000).
 * The props are not in the collision tests (FUN_0040fad0 here only tests the area meshes).
 */
import { gameCount, victimPlaying, zombieVictim } from '../core/two-players.ts';
import { BloodPool, poolFloor } from './blood-pool.ts';
import { identity, invert, lookAngles, rotateXLocal, rotateYLocal, scaleLocal, transformDir, transformPoint, translateLocal, type SpawnRecord } from '@ttotd/formats';
import { holdAttackTimer } from '../core/player.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { pushTest, type Pushable } from '../core/push.ts';
import { partView } from '../core/shot.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { GroundEffect } from './effects.ts';
import { ThrownWeapon } from './t31-weapon.ts';
import { heading, impactFlashes, turnHead, turnTowards, zombieVoice } from './t30-zombie.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const G = f32(0.027222222);

/** FUN_00437410: angle `a` within ±range of `b`. */
const within = (a: number, b: number, range: number) => Math.abs(((((a - b) & 0xffff) + 0x8000) % 0x10000) - 0x8000) <= range;

export class AgileZombie implements GameObject, WordOwner {
  readonly place: Placement;
  readonly rig: CharacterRig;
  readonly skeleton: number;
  readonly kind: number;
  flags: number;
  /** +0x1370. */
  flags2: number;
  wordFlags = 0x30000004;
  hp: number;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dead?: boolean;
  behaviour: number;
  state = 0;
  private readonly entryMotion: number;
  private vel: Vec3 = [0, 0, 0];
  private accel: Vec3 = [0, 0, 0];
  /** The player it attacks (+0x121). */
  private victim = -1;
  /** Jump (+0x13c4 from, +0x13d0 to, +0x1338 frames, +0x1334 step) and where 14–16 / 10 jump to (+0x13dc). */
  private jFrom: Vec3 = [0, 0, 0];
  private jTo: Vec3 = [0, 0, 0];
  private jFrames = 15;
  private jStep = 0;
  private jumpTarget: Vec3 = [0, 0, 0];
  /** The jump's animation phases (DAT_00a3b460 slot: 3 × {motion, start, blend} with the frames between). */
  private anim = new Array<number>(12).fill(0);
  private phase = 0;
  /** Attack row (+0x131e), side variant (+0x1368), distance class picked (+0x1360). */
  private row = 0;
  private variant = 0;
  private picked = 0;
  private hitPart = 0;
  private knocks = 0;
  private count = 0;
  private timer = 0;
  private material = 0;
  /** +0x131c: the weapons gone (2 the left, 4 the right). */
  private broken = 0;
  /** +0x1340: frames until flag 0x100 (not to be hit) ends. */
  private guard = 0;
  /** +0x1390 under flags2 bit 4: drawn with this alpha (0 / 1: it blinks). */
  private alpha = 1;
  /** +0x1388: a new blade's length (behaviour 30, flags2 0x8000000). */
  private grow = 0;
  /** +0x135c: the hand it throws with (joint 5 or 8). */
  private hand = 0;
  /** +0x1358: the way it falls (behaviour 33): 0 down, 1 up, 2 +x, 3 −x, 4 −z, 5 +z. */
  private fallTo = 0;
  /** +0x13e8 / +0x1380: a place kept (the slide's last step, the strike's target / the player's). */
  private mark: Vec3 = [0, 0, 0];
  private lastEye: Vec3 = [0, 0, 0];
  /** Behaviour 26's place in its list. */
  private listAt = 8;
  private readonly tail: DataView;
  private items: DrawItem[] = [];
  private readonly pe: World['pe'];
  private readonly lib: World['motions'];

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail ?? new Uint8Array(8);
    const v = (this.tail = new DataView(t.buffer, t.byteOffset, t.byteLength));
    this.skeleton = (t[0]! << 24) >> 24;
    this.kind = (t[1]! << 24) >> 24;
    this.behaviour = (t[2]! << 24) >> 24;
    this.entryMotion = t.byteLength >= 8 ? v.getInt32(4, true) : 0;
    this.hp = rec.hp;
    this.pe = w.pe;
    this.lib = w.motions;
    this.place = { pos: [...(rec.pos ?? [0, 0, 0])], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[this.skeleton]!, this.skeleton, this.skeleton === 0x17 ? 0x1e1 : 0x3d3, w.motions, w.skins[this.skeleton]);
    this.rig.order = 1;
    this.flags = (rec.param | 1) >>> 0;
    if (this.flags & 0x40000000) {
      this.flags = (this.flags & ~0x40000000) >>> 0;
      this.wordFlags |= 0x40;
    }
    const fw = rec.flagsWord ?? 0;
    this.flags2 = (fw | 0x180000) >>> 0;
    if (fw & 0x1c0) this.flags2 |= 0x20; // starts on a wall / the ceiling
    if (this.skeleton === 0x18) {
      this.flags = (this.flags | 0x400) >>> 0;
      if (this.behaviour === 34) {
        this.alpha = 0;
        this.flags = (this.flags | 0x80000) >>> 0;
        this.flags2 |= 4;
      }
      w.prefetchModels?.([0x23ae, 0x23af, 0x23b1, 0x23b2, 0x23ba, 0x23be, 0x23c1]);
    }
    if (this.skeleton === 0x16) {
      this.newWeapon(w, 5);
      this.newWeapon(w, 8);
      w.prefetchModels?.([0x2351, 0x2352, 0x2353, 0x2354, 0x2355, 0x2356, 0x2357, 0x2358, 0x2362, 0x2363, 0x2364, 0x2365, 0x2368, 0x2369, 0x236a, 0x236b, 0x236c, 0x236f]);
    }
    w.enemies++;
    w.attackers++;
  }

  // --- the weapons --------------------------------------------------------------------------------------------------
  /** Skeleton 0x16's hand: one of four (three of the four rolls take one of the three others). */
  private newWeapon(w: World, joint: number) {
    const [plain, others] = joint === 5 ? [0x236f, 0x236a] : [0x2368, 0x2363];
    this.rig.modelOverride.set(joint, w.rand() & 3 ? (w.rand() % 3) + others : plain);
    this.broken &= ~(joint === 5 ? 2 : 4);
  }
  /** A weapon on that hand (FUN_0043e460 / FUN_0043e4e0's tests). */
  private hasWeapon(joint: number): boolean {
    const m = this.rig.model(joint);
    if (this.skeleton === 0x16) return joint === 5 ? m === 0x236f || (m >= 0x236a && m <= 0x236c) : m === 0x2368 || (m >= 0x2363 && m <= 0x2365);
    return this.skeleton === 0x18 && m === (joint === 5 ? 0x23c0 : 0x23bc);
  }
  /** FUN_0043e610: both gone — time for new ones. */
  private unarmed(): boolean {
    return (this.skeleton === 0x16 || this.skeleton === 0x18) && !this.hasWeapon(5) && !this.hasWeapon(8);
  }

  // --- tables ---------------------------------------------------------------------------------------------------
  private motionSet(i: number): number {
    return this.pe ? this.pe.i32(this.pe.u32(0x005a2064 + this.kind * 4) + i * 4) : 324;
  }
  /** @005a2084[kind] row: {table, hit frame, damage, part mask}. */
  private attackRow(i: number): { table: number; frame: number; damage: number; mask: number } | undefined {
    if (!this.pe) return undefined;
    const p = this.pe.u32(0x005a2084 + this.kind * 4) + i * 16;
    const table = this.pe.u32(p);
    return table ? { table, frame: this.pe.i32(p + 4), damage: this.pe.i32(p + 8), mask: this.pe.i32(p + 12) } : undefined;
  }
  private get side() {
    const u = this.flags2;
    return ((u >> 6) & 1) + ((u >> 8) & 1) * 3 + ((u >> 7) & 1) * 2;
  }

  // --- word / hits ------------------------------------------------------------------------------------------------
  /** FUN_004b31f0's cursor: +0x190, taken as 2 (see the header) — the head. */
  hitPartView(w: World) {
    return partView(this.rig, 2, w);
  }

  /** Word flags 4 (FUN_004b32f0): a completed word is a hit from player `p` (+0x34 |= bit | 8, −0x1000). */
  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  /** FUN_00438780 with FUN_00436750 / FUN_00436890: this frame's hits. */
  private takeHits(w: World) {
    if (!(this.flags & 8)) return;
    const hit = (this.flags & 6) !== 0; // either player's (FUN_00436750 takes each)
    this.flags = (this.flags & ~(8 | 2 | 4)) >>> 0;
    if (!hit) return;
    const part = this.skeleton === 0x17 ? 1 : 2; // FUN_00438780: 1 for skeleton 0x17; else +0x190: left over in the object's memory (see the header)
    // FUN_00438910 (weapon 1, after the damage): the impact flash at the hit part — none while flag 0x100 (weapon 5:
    // a sound only); scale 0 when it is the head and joint 2's model is 0x23CB (a voice and dust instead)
    if (!(this.flags & 0x100)) this.flashes.push({ part, frame: 0, scale: part === 2 && this.rig.joints[2]?.node.model === 0x23cb ? 0 : 0.75 });
    if (!(this.flags & 0x100)) {
      if (!(this.flags & 0x1000)) this.hp -= 0x23; // FUN_00436c50(0x23)
      if (this.hp < 1) this.flags = (this.flags | 0x4000000) >>> 0;
      // FUN_00438910's sounds: the head with model 0x23cb — the voice (3) and 0x1116a9; else the hit voice (0)
      if (part === 2 && this.rig.joints[2]?.node.model === 0x23cb) {
        zombieVoice(w, this.skeleton, 3);
        w.sound?.(0x1116a9);
      } else zombieVoice(w, this.skeleton, 0);
    }
    else {
      // weapon 5: it glances off
      const m = this.rig.joints[part]?.matrix;
      if (m) w.addObject?.(new GroundEffect(w, { pos: [m[12]!, m[13]!, m[14]!], kind: this.skeleton === 0x18 ? 0x51 : 3, facing: 1 }));
      w.sound?.(this.skeleton === 0x17 ? 0x1516a9 : this.skeleton === 0x19 ? 0xf16a9 : 0x1116a9);
    }
    this.hitPart = part;
    if (this.flags2 & 0x200000) return;
    this.flags2 &= ~0x22200;
    this.flags = (this.flags & ~0x30000000) >>> 0;
    this.releaseAttack(w);
    if (!(this.flags & 0x4000000)) {
      if (this.skeleton === 0x17) this.flags = (this.flags & ~0x2000) >>> 0;
      if (this.flags & 0x2000) return;
      if (this.flags & 0x40000000) this.flags2 |= 0x400000;
      this.flags = (this.flags | 0x40000000) >>> 0;
      this.state = 0;
      this.behaviour = this.skeleton === 0x18 ? 33 : this.behaviour === 7 && !(this.flags2 & 0x20) ? 1 : 2;
    } else {
      this.flags2 |= 0x200000;
      this.state = 0;
      this.behaviour = 2;
      zombieVoice(w, this.skeleton, part === 2 ? 2 : 1); // FUN_00438780: the death voice (2 by the head)
    }
  }

  /** FUN_0043b860 (as FUN_00444e90): the attack timer has run out and a victim's slot is free. */
  private requestAttack(w: World): boolean {
    this.victim = -1;
    if ((w.attackTimer ?? 0) !== 0) return false;
    const v = zombieVictim(w, () => {
      // FUN_00437020: the aim point on the screen's right
      const a = this.worldAnchor;
      if (!a) return false;
      const q = transformPoint(w.view, [a[0], a[1] - 4, a[2]]);
      return Math.fround(Math.fround(w.projScale * q[0]) / q[2]) < 0;
    });
    if (v === -1) return false;
    this.victim = v;
    w.attackSlots[v] = 1;
    return true;
  }

  /** FUN_0043bde0. */
  private releaseAttack(w: World) {
    if (this.victim !== -1) {
      w.attackSlots[this.victim] = 0;
      this.victim = -1;
    }
  }

  /** FUN_0043be80: dead (or hp gone) → off the aim list (unless the last of a 0x800000 fight), attackers −1 once. */
  private leaveFight(w: World) {
    if (!(this.flags & 0x4000000) && this.hp >= 1) return;
    if (!(this.flags & 0x800000) || w.enemies !== 1) this.flags = (this.flags | 0x10000) >>> 0;
    if (!(this.flags2 & 0x800000)) {
      this.flags2 |= 0x800000;
      w.attackers--;
    }
  }

  // --- movement helpers -----------------------------------------------------------------------------------------
  private stop() {
    this.vel = [0, 0, 0];
    this.accel = [0, 0, 0];
  }
  private faceCam(w: World) {
    return (w.camYaw - 0x8000) & 0xffff; // DAT_00a396b0
  }
  /** FUN_004373b0: turn towards (x, z) by `step`; facing within `range`? */
  private turn(x: number, z: number, step: number, range: number): boolean {
    const p = this.place.pos, target = heading(p[0] - x, p[2] - z);
    this.place.angles[1] = turnTowards(this.place.angles[1], target, step);
    return within(this.place.angles[1], target, range);
  }
  private floor(w: World, x: number, y: number, z: number): { y: number; material: number } {
    const hit = w.segment?.([x, y - 1000, z], [x, y, z]);
    return { y: w.floorAt?.(x, y, z) ?? y, material: hit?.material ?? 0 };
  }

  /** FUN_0043c5b0: the jump's frames by skeleton — 0x19 as `jump`, the others `rate` a unit (FUN_0043ca70). */
  private jumpTo(to: Vec3, rate = 1) {
    this.jump(this.place.pos, to);
    if (this.skeleton === 0x19) return;
    const n = Math.trunc(Math.hypot(this.jFrom[0] - to[0], this.jFrom[2] - to[2]) * rate);
    this.jFrames = Math.max(1, n - (n % rate));
  }
  /** FUN_0043ca10: a jump over `n` frames. */
  private jumpIn(to: Vec3, n: number) {
    this.jump(this.place.pos, to);
    this.jFrames = Math.max(1, n);
  }
  /** FUN_0043c950: a jump from → to over n frames (n = horizontal distance · min / 30, at least min = 15 or 10). */
  private jump(from: Vec3, to: Vec3) {
    this.jFrom = [...from];
    this.jTo = [...to];
    this.jStep = 0;
    const min = this.flags2 & 0x2000000 && !(this.flags & 0x44000000) ? 10 : 15;
    const h = Math.hypot(from[0] - to[0], from[2] - to[2]);
    this.jFrames = Math.max(min, Math.trunc(h / (30 / min)));
  }
  /** FUN_0043cbe0: the jump as velocity (the task integrates it). */
  private jumpByVelocity(): boolean {
    const i = this.jStep++, n = this.jFrames;
    if (i >= n) return false;
    const dy = this.jTo[1] - this.jFrom[1];
    this.vel = [f32((this.jTo[0] - this.jFrom[0]) / n), f32((i + 1) * -G + (n * n * G + dy + dy) / (n * 2)), f32((this.jTo[2] - this.jFrom[2]) / n)];
    return true;
  }
  /** FUN_0043cb00: the jump as position, `step` frames on. */
  private jumpByPosition(step: number): boolean {
    const i = this.jStep, n = this.jFrames;
    if (i >= n + step) return false;
    const dy = this.jTo[1] - this.jFrom[1];
    this.place.pos = [
      f32(((this.jTo[0] - this.jFrom[0]) / n) * i + this.jFrom[0]),
      f32(((n * n * G + dy + dy) * i) / (n * 2) - i * i * G * 0.5 + this.jFrom[1]),
      f32(((this.jTo[2] - this.jFrom[2]) / n) * i + this.jFrom[2]),
    ];
    this.jStep = i + step;
    return true;
  }
  /** FUN_0043c860: load the 12 phase values. */
  private loadAnim(addr: number) {
    if (this.pe) for (let k = 0; k < 12; k++) this.anim[k] = this.pe.i32(addr + k * 4);
    this.phase = 0;
  }
  /** FUN_0043cf40 (skeleton 0x19): stretch the blends / starts so the motions fit the jump's frames. */
  private fitAnim() {
    const T = this.anim;
    const slack = this.jFrames - T[10]! - T[6]! - T[7]! + T[5]!;
    const k = Math.trunc(Math.abs(slack) * 0.5);
    if (slack > 0) {
      T[6] = T[6]! + k;
      T[10] = T[10]! + k;
      const rest = slack - T[10]! - T[6]!;
      if (rest > 0) T[6] = T[6]! + rest;
    } else {
      T[5] = Math.min(T[5]! + k, T[7]!);
      T[9] = Math.min(T[9]! + k, T[11]!);
      const rest = Math.abs(slack) - T[9]! - T[5]!;
      if (rest > 0) T[5] = Math.min(T[5]! + rest, T[7]!);
    }
  }
  /** FUN_0043c420 (the other skeletons): the blends longer, or the flight's motion shorter, to fit the jump. */
  private fitBlends() {
    const T = this.anim, n = this.jFrames;
    const d = T[5]! - T[7]! + n;
    if (d > 0) {
      while (T[10]! + T[6]! < d) {
        T[6]!++;
        T[10]!++;
      }
      if (d < T[10]! + T[6]!) T[6]!--;
      T[6] = Math.min(T[6]!, 0x7f);
      T[10] = Math.min(T[10]!, 0x7f);
    } else if (d < 0) {
      T[6] = T[10] = 1;
      while (!(T[10]! + T[6]! - T[5]! + T[7]! <= n && T[7]! - T[5]! < 2)) {
        T[5]!++;
        T[7]!--;
      }
      if (T[7]! - T[5]! < 1) T[5]!--;
    }
  }
  /** FUN_0043c690: take-off, flight, landing; 0 when the landing motion has played to its frame. */
  private jumpAnim(step: number, w?: World): number {
    const T = this.anim, r = this.rig;
    if (this.phase === 0) {
      if (this.skeleton === 0x19) this.fitAnim();
      else this.fitBlends();
      r.blendTo(T[0]!, T[1]!, T[2]!);
      this.phase = 1;
      return 1;
    }
    if (this.phase === 1) {
      if (r.frame < T[3]!) return 1;
      r.blendTo(T[4]!, T[5]!, T[6]!);
      if (!(this.flags2 & 0x200)) this.flags = (this.flags & ~0x100) >>> 0;
      this.flags2 &= ~0x200;
      this.phase = 2;
    }
    if (this.phase === 2) {
      this.jumpByPosition(step);
      if (r.frame < T[7]!) return 1;
      r.blendTo(T[8]!, T[9]!, T[10]!);
      this.jStep -= step;
      this.phase = 3;
    }
    if (this.phase === 3) {
      if (this.jumpByPosition(step)) return 1;
      this.phase = 4;
      if (w) this.landingDust(w);
    }
    if (r.frame < T[11]!) return 1;
    this.flags2 |= 0x180000;
    return 0;
  }

  /** FUN_0043c090(0x46): the dust where its body lands (once; a splash in the rain and in water). */
  private bodyDust(w: World) {
    if (this.flags2 & 0x4000) return;
    this.flags2 |= 0x4000;
    const wet = w.rain === 1 || this.material === 0x37 || this.material === 5;
    w.addObject?.(new GroundEffect(w, { pos: [...this.place.pos], kind: wet ? 0x61 : 0x46, facing: wet ? 1 : 2 }));
  }
  /** FUN_0043c090(0x50): landing from the jump back. */
  private landingDust(w: World) {
    if ((this.flags & 0x30000000) >>> 0 !== 0x20000000) return;
    const pos: Vec3 = [...this.place.pos];
    w.addObject?.(new GroundEffect(w, w.rain === 1 ? { pos, kind: 0x61, facing: 1 } : { pos, kind: 0x4b, facing: 1, scale: [f32(0.4), 2, f32(0.2)] }));
  }
  /** FUN_0043c090(0x5a): skeleton 0x16 drags itself along — dust to both sides at frames 0x19 and 0x32 of its motion. */
  private dragDust(w: World) {
    const r = this.rig;
    if (this.skeleton !== 0x16 || r.motion !== this.motionSet(2 + ((this.flags >>> 27) & 1)) || (r.frame !== 0x19 && r.frame !== 0x32)) return;
    const p = this.place.pos, m = this.mark;
    const d: Vec3 = [f32(p[0] - m[0]), f32(p[1] - m[1]), f32(p[2] - m[2])];
    const pos: Vec3 = [f32((p[0] + m[0]) * 0.5), f32((p[1] + m[1]) * 0.5), f32((p[2] + m[2]) * 0.5)];
    this.mark = [...p];
    const [pitch, yaw] = lookAngles(...d);
    const mat = this.floor(w, pos[0], pos[1] + 5, pos[2]).material, kind = mat === 0x37 || mat === 5 ? 0x61 : 0x4b;
    const scale: Vec3 = [f32(Math.hypot(...d) * f32(0.05981133)), f32(0.8), f32(0.2)];
    for (const turn of [0x4000, 0xc000]) w.addObject?.(new GroundEffect(w, { pos, kind, facing: 0, angles: [pitch, (yaw + turn) & 0xffff], scale }));
  }

  /**
   * FUN_0043b9d0: where it leaps to. 15.5 in front of the camera and (320, or 390 for skeleton 0x16) of the screen's
   * 640 × 480 below its centre — above it by 350 in behaviours 22 and 23 (6 ahead in 23) — 160 to the player's side
   * with two. Skeleton 0x18: 10 in front of the player, the height and side by the surface it is on.
   */
  private frontOfCamera(w: World): Vec3 {
    const two = gameCount(w) === 2, v = this.victim, sign = 1 - 2 * v;
    let p: readonly number[];
    if (this.skeleton === 0x18) {
      const side = this.side, one = !two || v === -1, e = w.player ?? w.eye;
      const x = side === 0 || side === 3 ? (one ? 0 : sign * f32(-1.2)) : one ? (side === 1 ? -3 : 3) : sign * -5;
      const y = side === 0 ? 4.5 : side === 3 ? 27 : 15.5;
      p = transformPoint(rotateYLocal(translateLocal(identity(), e[0], e[1], e[2]), w.camYaw & 0xffff), [x, y, -10]);
    } else {
      const z = this.behaviour === 23 ? -6 : -15.5;
      const sy = this.behaviour === 22 || this.behaviour === 23 ? -350 : this.skeleton === 0x16 ? 390 : 320;
      const sx = two && v !== -1 ? sign * 160 : 0;
      p = transformPoint(invert(w.view), [(sx * z) / w.projScale, (sy * z) / w.projScale, z]);
    }
    return [f32(p[0]!), f32(p[1]!), f32(p[2]!)];
  }

  /** The attack (+0x131e) from @005a2094[kind], by the weapons left. */
  private pickRow(w: World, kind = this.kind): number {
    const n = w.rand();
    return this.pe ? this.pe.u8(this.pe.u32(0x005a2094 + kind * 4) + (((n >> 4) % 10) + (this.broken & 7) * 10) * 4) : 0;
  }
  /** The attack table's column: the surface, + 4 in behaviours 22 / 23 (flags2 0x20000). */
  private column(): number {
    const u = this.flags2;
    return ((u >> 8) & 1) * 3 + (((u >> 7) & 1) + ((u >> 17) & 1) * 2) * 2 + ((u >> 6) & 1);
  }
  /** FUN_0043a440: the attack's jump phases. */
  private loadAttack() {
    const t = this.attackRow(this.row + this.column() * 4);
    if (t) this.loadAnim(t.table);
    this.phase = 0;
  }
  /** @005a2074[kind]'s row, 8 shorts: motion, walking motion, f32 reach, frame, damage, hands. */
  private strikeRow(row = this.row) {
    const a = this.pe ? this.pe.u32(0x005a2074 + this.kind * 4) + row * 16 : 0, pe = this.pe;
    return pe && a > 0x400000 ? { motion: pe.i16(a), walk: pe.i16(a + 2), reach: pe.f32(a + 4), frame: pe.i16(a + 8), damage: pe.i16(a + 10), mask: pe.i16(a + 12) } : undefined;
  }

  // --- decisions ---------------------------------------------------------------------------------------------------
  private set(b: number) {
    this.behaviour = b;
    this.state = 0;
  }

  /** FUN_00439d70: switch to `b` if its condition holds. */
  private tryBehaviour(w: World, b: number): boolean {
    if (b === this.behaviour) return false;
    let ok = false;
    if (b === 7) ok = true;
    else if (b === 8) ok = !this.requestAttack(w);
    else if (b === 9) ok = this.requestAttack(w);
    else if (b === 12 || b === 13) ok = this.skeleton !== 0x18 && this.requestAttack(w);
    else if (b === 29 || b === 30) ok = this.behaviour === 7 && this.unarmed();
    else if (b === 31) ok = (this.hasWeapon(5) || this.hasWeapon(8)) && this.requestAttack(w);
    else if (b >= 14 && b <= 16 && ((w.drill && w.block === 3) || (b === 15 && w.stage === 2 && w.block === 0x17))) ok = false;
    else if (b === 14 || b === 15) ok = !(this.flags2 & 0x20) && this.sideWall(w, b === 14 ? -1 : 1);
    else if (b === 16) ok = !(this.flags2 & 0x20) && this.ceiling(w);
    if (ok) this.set(b);
    return ok;
  }

  /** FUN_00439b70: what next, by the distance to the player. */
  private decide(w: World) {
    const p = this.place.pos, e = (w.player ?? w.eye);
    const d = f32(Math.hypot(p[2] - e[2], p[0] - e[0]));
    const cls = d <= 50 && d > 40 ? 1 : 2;
    // skeleton 0x17 in the water comes closer
    if (d <= (this.skeleton === 0x17 && this.inWater(w) ? 15 : 30)) {
      if (this.behaviour !== 8) this.set(8);
      return;
    }
    if (!(this.flags2 & 0x2000)) {
      const n = w.rand();
      const table = this.pe ? this.pe.u32(this.pe.u32(0x005a20d4 + this.kind * 4) + cls * 4) : 0;
      const pick = table && this.pe ? this.pe.i32(table + (((n >> 4) % 10) + (this.broken & 7) * 10) * 4) : 7;
      if (this.tryBehaviour(w, pick)) {
        this.picked = cls;
        this.flags2 |= 0x2000;
      } else if (this.behaviour !== 7) this.set(7);
    } else if (cls !== this.picked) this.flags2 &= ~0x2000;
  }

  /** FUN_00437140 = 0x35: the surface under it is water. */
  private inWater(w: World): boolean {
    const p = this.place.pos;
    return this.floor(w, p[0], p[1] + 4.5, p[2]).material === 0x35;
  }

  /** FUN_0043ad20: a wall `dir` (−1 left, +1 right) within 60, while it faces the camera: jump there. */
  private sideWall(w: World, dir: number): boolean {
    if (!within(this.faceCam(w), this.place.angles[1], 0x2000) || this.flags2 & 2) return false;
    const R = rotateYLocal(identity(), this.place.angles[1]), p = this.place.pos;
    const off = transformDir(R, [dir * 60, 0, 0]);
    const fl = w.floorAt?.(p[0], p[1] + 4.5, p[2]) ?? p[1];
    const y = (w.rand() % 20) + 9 + fl;
    const hit = w.segment?.([p[0] + off[0]!, y, p[2] + off[2]!], [p[0], y, p[2]]);
    if (!hit) return false;
    const back = transformDir(R, [dir * -4.5, 0, 0]);
    this.jumpTarget = [hit.point[0] + back[0]!, hit.point[1] + back[1]!, hit.point[2] + back[2]!];
    return true;
  }

  /**
   * FUN_0043b460 / FUN_0043b420: keep to the surface it stands on. A segment through its position (T · Rx(pitch) ·
   * Ry(yaw) applied to (0, 0, L) → (0, 0, 10) at yaw + 0x8000): on the ground (pitch 0x4000, L 10) the hit's height
   * or the default floor; on the ceiling (flags2 0x100: pitch 0xc000, L 15) the hit's height or −1000; on a wall
   * (flags2 0x20 with 0x80 / 0x40: pitch 0, yaw to that side by the quadrant it faces) the hit (else (1000, 1000))
   * moved 6.5 back out, height kept. Within L → put there; else on the ground fall (11), on a wall / ceiling 8.
   */
  private followSurface(w: World) {
    const p = this.place.pos, f2 = this.flags2, a = this.place.angles[1];
    let side = 0, other = 0;
    if (within(a, 0x8000, 0x2000)) [side, other] = [0x4000, 0xc000];
    if (within(a, 0, 0x2000)) [side, other] = [0xc000, 0x4000];
    if (within(a, 0x4000, 0x2000)) [side, other] = [0, 0x8000];
    if (within(a, 0xc000, 0x2000)) [side, other] = [0x8000, 0];
    let pitch = 0x4000, yaw = 0;
    if (f2 & 0x80) [pitch, yaw] = [0, side];
    if (f2 & 0x40) [pitch, yaw] = [0, other];
    if (f2 & 0x100) [pitch, yaw] = [0xc000, 0];
    const at = (o: readonly number[], ry: number, len: number) =>
      transformPoint(rotateYLocal(rotateXLocal(translateLocal(identity(), o[0]!, o[1]!, o[2]!), pitch), ry & 0xffff), [0, 0, len]);
    const L = f2 & 0x100 ? 15 : 10;
    const b = at(p, yaw + 0x8000, 10), s = at(p, yaw, L);
    const hit = w.segment?.([s[0]!, s[1]!, s[2]!], [b[0]!, b[1]!, b[2]!]);
    const onWall = !(f2 & 0x100) && f2 & 0x20;
    let x = p[0], y = p[1], z = p[2];
    if (onWall) {
      const o = at(hit ? [hit.point[0], p[1], hit.point[2]] : [1000, p[1], 1000], yaw + 0x8000, 6.5);
      [x, z] = [o[0]!, o[2]!];
    } else y = hit ? hit.point[1] : f2 & 0x100 ? -1000 : (w.defaultFloor ?? p[1]);
    if (Math.sqrt(f32(f32(f32((z - p[2]) * (z - p[2])) + f32((y - p[1]) * (y - p[1]))) + f32((x - p[0]) * (x - p[0])))) <= L) {
      [p[0], p[1], p[2]] = [f32(x), f32(y), f32(z)];
      return;
    }
    if (!(f2 & 0x20)) this.set(11);
    else if (this.behaviour !== 8) this.set(8);
  }

  /** FUN_0043aee0: a ceiling above it (within 1000): jump there. */
  private ceiling(w: World): boolean {
    const p = this.place.pos;
    const hit = w.segment?.([p[0], p[1] + 1000, p[2]], [p[0], p[1], p[2]]);
    if (!hit) return false;
    this.jumpTarget = [...hit.point];
    return true;
  }

  // --- the task -------------------------------------------------------------------------------------------------
  update(w: World) {
    if (this.guard > 0 && --this.guard === 0) this.flags = (this.flags & ~0x100) >>> 0;
    this.takeHits(w);
    this.run(w);
    if (this.dead) return;
    for (let k = 0; k < 3; k++) {
      this.vel[k] = f32(this.vel[k]! + this.accel[k]!);
      this.place.pos[k] = f32(this.place.pos[k]! + this.vel[k]!);
    }
    this.pushing(w);
    this.pushOutOfWalls(w);
    this.rig.pose(this.place);
    this.items = this.drawNodes(w, !w.drill && w.items && w.items.flags & 2 ? { joint: 2, s: [2, 2, 2] } : undefined); // FUN_004390b0: big heads
    this.flashes = impactFlashes(this.flashes, this.rig.joints, w, this.items);
    // FUN_00438b20 → FUN_0043b420 in 7 / 8: stay on the surface
    if (this.behaviour === 7 || this.behaviour === 8) this.followSurface(w);
    if ((!(this.flags & 0x4000) && !this.waiting(w)) || (w.drill && w.block === 0xd)) {
      this.rig.counter++;
      this.rig.counter1++; // FUN_00438ca0: both channels
    }
    const j = this.rig.joints[1]?.matrix;
    if (j) {
      this.worldAnchor = [j[12]!, j[13]!, j[14]!];
      this.anchor = transformPoint(w.view, this.worldAnchor) as Vec3;
    }
    if (!(this.flags & 0x10000)) {
      w.active++; // FUN_00436f00(0)
      w.aims?.push({ pos: [...this.place.pos], aim: [...(this.worldAnchor ?? this.place.pos)], slot: this.victim });
    }
  }

  private run(w: World) {
    switch (this.behaviour) {
      case 19: return this.entrance(w);
      case 7: return this.stand(w);
      case 8: return this.approach(w);
      case 9: case 12: case 13: return this.leap(w);
      case 10: return this.jumpBack(w);
      case 11: return this.fall(w);
      case 14: case 15: case 16: return this.jumpOnto(w);
      case 1: return this.flinch(w);
      case 2: return this.knockedDown(w);
      case 4: return this.sink(w);
      case 17: return this.recover(w);
      case 3: return this.die(w);
      case 5: return this.blinkAway(w);
      case 6: return this.vanish(w);
      case 18: return this.runIn(w);
      case 20: return this.jumpIn20(w);
      case 23: return this.leapPast(w);
      case 24: return this.strike(w);
      case 25: return this.turnAway(w);
      case 26: return this.jumpList(w);
      case 27: return this.besidePlayer(w);
      case 29: case 30: return this.regrow(w);
      case 31: return this.throwWeapon(w);
      case 32: return this.strikeFromWater(w);
      case 33: return this.knockedOff(w);
      case 34: return this.outOfTheAir(w);
    }
  }

  /** Behaviour 19 (FUN_0043d240): the entrance motion (record +4), hits ignored; then 7. */
  private entrance(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.flags2 &= ~0x80000;
      this.flags = (this.flags | 0x100) >>> 0;
      r.play(this.entryMotion);
      this.state = 1;
    }
    if (r.frame >= this.frames(r.motion) - 2) {
      w.sound?.(0x2916a9); // FUN_0043d240: the landing at the motion's end
      this.flags = (this.flags & ~0x100) >>> 0;
      this.flags2 |= 0x80000;
      this.set(7);
    }
  }

  private frames(m: number) {
    return this.lib.frames(m);
  }

  /** Behaviour 7 (FUN_00439fb0): stand, turn to the player (0x200 twice a frame), decide. */
  private stand(w: World) {
    const r = this.rig, e = (w.player ?? w.eye);
    const set = 2 + ((this.flags >>> 27) & 1);
    let m = this.motionSet(set);
    let start = w.rand() % 10;
    if (this.state === 0) {
      const s = this.side;
      const m18 = this.skeleton === 0x18;
      if (s !== 0) m = s === 1 ? (m18 ? 0x238 : 0x155) : s === 2 ? (m18 ? 0x235 : 0x154) : m18 ? 0x23b : 0x14e;
      else if (this.skeleton === 0x16) this.mark = [...this.place.pos];
      else start = w.rand() % this.frames(m);
      r.blendTo(m, start, 5);
      this.state = 1;
    }
    const wall = this.flags2 & 0x20;
    if (this.state === 1 && !wall && !(this.skeleton === 0x17 && this.inWater(w)) && this.turn(e[0], e[2], 0x200, 0x200)) this.state = 2;
    if (this.skeleton !== 0x17 && !wall && !this.turn(e[0], e[2], 0x200, 0x200)) this.state = 0;
    if (!this.tryBehaviour(w, this.skeleton === 0x18 ? 30 : 29)) this.decide(w);
    this.dragDust(w);
  }

  /** Behaviour 8 (FUN_0043a210): walk (root motion) until the attack is granted → 9. */
  private approach(w: World) {
    const r = this.rig;
    if (!this.requestAttack(w)) {
      if (this.flags & 0x40000000) return;
      const s = this.side;
      const m = this.skeleton === 0x18 ? this.ownMotion(s) : s === 0 ? this.motionSet(this.skeleton === 0x17 ? 0 : w.rand() & 1) : s === 1 ? 0x146 : s === 2 ? 0x141 : 0x151;
      if (r.motion !== m) r.blendTo(m, 0, 10);
      return;
    }
    if (this.skeleton === 0x17) {
      this.flags2 |= 0x180400;
      const e = w.player ?? w.eye;
      if (this.inWater(w) && e[1] + 15 < this.place.pos[1]) return this.set(32);
      w.sound?.(0x2416a9);
      return this.set(24);
    }
    this.flags2 = ((this.flags2 | 0x180000) & ~0x400) >>> 0;
    w.sound?.(0x2416a9); // FUN_0043a210 (skeletons 0x16 / 0x18 / 0x19): the jump
    this.set(9);
  }

  /** FUN_0043bc90: the hit at the attack row's frame. */
  private hitCheck(w: World) {
    if (this.flags2 & 0x400) {
      const s = this.strikeRow(); // skeleton 0x17's
      if (s && this.rig.frame === s.frame && (this.broken & s.mask & 7) !== s.mask && this.victim !== -1) w.hitPlayer(this.victim, this.flags & 0x2000000 ? 0 : 1, s.damage);
      return;
    }
    const row = this.attackRow(this.row + this.variant * 4);
    if (!row) return;
    if ((this.rig.frame === row.frame || (row.frame === -1 && this.phase === 4)) && (this.broken & row.mask & 7) !== row.mask) {
      if (this.victim !== -1) w.hitPlayer(this.victim, this.flags & 0x2000000 ? 0 : 1, row.damage);
      this.flags2 |= 0x800;
    }
  }

  /** Behaviours 9 / 12 / 13 (FUN_0043a4a0): leap at the camera, strike, then 10. */
  private leap(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      const t = this.frontOfCamera(w);
      this.place.angles[1] = this.faceCam(w);
      this.jumpTo(t); // FUN_0043c5b0
      this.row = this.pickRow(w);
      if (this.skeleton === 0x18) this.row = 3;
      this.loadAttack();
      this.variant = this.column();
      this.flags = (this.flags | 0x10000000) >>> 0;
      if (this.rig.model(2) === 0x23cb) zombieVoice(w, this.skeleton, 3);
      // skeleton 0x18 goes back to where it was, on the same surface
      if (this.skeleton === 0x18) this.jumpTarget = [...this.place.pos];
      this.flags2 &= this.skeleton === 0x18 ? ~0x800 : ~0x9e0;
      this.state = 1;
    }
    if (this.state === 1) {
      if (!(this.flags2 & 0x800) && this.skeleton !== 0x18) this.hitCheck(w);
      if (this.jumpAnim(1, w) === 1) return;
      this.state = 2;
      this.flags2 &= ~0x180000;
    }
    if (this.state === 2) {
      if (!(this.flags2 & 0x800)) this.hitCheck(w);
      if (!w.drill || !w.flags[0xf2]) this.place.pos = this.frontOfCamera(w); // a drill that is over: it stays where it is
      if (r.frame < this.frames(r.motion) - 2) return;
      this.state = 3;
    }
    this.flags2 &= ~0x800;
    this.flags = (this.flags & ~0x10000000) >>> 0;
    this.set(10);
  }

  /** Behaviour 10 (FUN_0043a6b0): jump back to 50 in front of the player (5 to one side), then stand (7). */
  private jumpBack(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.flags = (this.flags | 0x20000000) >>> 0;
      this.flags2 |= 0x180000;
      if (this.skeleton === 0x17) this.flags = (this.flags | 0x2000) >>> 0;
      const k18 = this.skeleton === 0x18;
      if (!k18) {
      const side = this.flags2 & 0x10 ? 5 : (w.rand() & 1 ? -5 : 5);
      const R = rotateYLocal(identity(), this.faceCam(w)), off = transformDir(R, [side, 0, 50]), e = (w.player ?? w.eye);
      const x = e[0] + off[0]!, z = e[2] + off[2]!;
      const ay = this.worldAnchor?.[1] ?? this.place.pos[1];
      this.jumpTarget = [x, w.floorAt?.(x, ay + 1000, z) ?? ay, z];
      }
      this.jumpTo(this.jumpTarget);
      this.loadAnim(k18 ? [0x004eff30, 0x004eff90, 0x004efff0, 0x004f0050][this.side]! : this.row === 3 ? 0x004efd20 : this.skeleton === 0x16 ? 0x004efbd0 : 0x004efcf0);
      this.state = 1;
    }
    if (this.state === 1) {
      if (!(this.flags2 & 0x20)) {
        const p = this.place.pos;
        this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - this.jumpTarget[0], p[2] - this.jumpTarget[2]), -0x100);
      }
      if (this.jumpAnim(1, w) === 1) return;
      this.count = 0;
      this.flags = (this.flags & ~0x20000000) >>> 0;
      this.releaseAttack(w);
      if (this.skeleton === 0x18) r.blendTo([0x234, 0x23a, 0x237, 0x23d][this.side]!, 0, 5);
      else r.blendTo(this.motionSet(4), 0, 1);
      this.state = 2;
    }
    this.count++;
    const p = this.place.pos, e = (w.player ?? w.eye);
    if ((this.count > 0x59 || Math.hypot(p[0] - e[0], p[2] - e[2]) >= 50) && r.frame >= this.frames(r.motion) - 2) this.set(7);
  }

  /** Behaviours 14 / 15 / 16 (FUN_0043afa0): jump onto the wall / ceiling found; then 7 there. */
  private jumpOnto(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.flags2 &= ~0xe0;
      this.jump(this.place.pos, this.jumpTarget);
      // FUN_0043afa0: the 0x23cb head's voice (3), the jump 0x2416a9
      if (this.rig.joints[2]?.node.model === 0x23cb) zombieVoice(w, this.skeleton, 3);
      w.sound?.(0x2416a9);
      this.loadAnim(this.behaviour === 14 ? 0x004efc90 : this.behaviour === 15 ? 0x004efc60 : 0x004efcc0);
      this.state = 1;
    }
    if (this.state === 1) {
      if (this.jumpAnim(1) === 1) return;
      this.state = 2;
    }
    if (r.frame < this.frames(r.motion) - 2) return;
    this.flags2 |= this.behaviour === 14 ? 0x80 : this.behaviour === 15 ? 0x40 : 0x100;
    this.set(7);
    this.flags2 |= 0x20;
  }

  /** Behaviour 11 (FUN_0043aaa0): no floor under it — fall, land (a hard landing from over 10), then 7 / 10. */
  private fall(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      this.flags = (this.flags | 0x2000) >>> 0;
      this.timer = this.place.pos[1]; // +0x138c: the height it fell from
      this.flags2 &= ~0x1e0;
      r.blendTo(this.skeleton === 0x17 ? 0x1e3 : 0x3d0, 0, 5);
      this.state = 1;
    }
    if (this.state === 1) {
      this.accel[1] = f32(-0.0545);
      if (r.frame > 0x1b || r.frame >= this.frames(r.motion) - 2) this.flags = (this.flags | 0x4000) >>> 0;
      const p = this.place.pos, fl = this.floor(w, p[0], p[1] + 1, p[2]);
      if (fl.y < this.vel[1] + p[1]) return;
      this.stop();
      p[1] = fl.y;
      this.material = fl.material;
      this.flags = (this.flags & ~0x4000) >>> 0;
      const h = Math.abs(this.timer - fl.y);
      const k17 = this.skeleton === 0x17;
      if (h > 10) r.blendTo(h > 15 ? (k17 ? 0x1e3 : 0x3d0) : k17 ? 0x1e1 : 0x3d4, 0, 5);
      this.timer = h > 10 ? 0 : 1; // a short fall plays its motion out; a long one goes straight on
      this.state = 2;
    }
    if (this.timer !== 0 && r.frame < this.frames(r.motion) - 1) return;
    this.flags = (this.flags & ~0x2000) >>> 0;
    this.timer = 0;
    this.state = 0;
    if (this.material === 0x5a) this.flags = (this.flags | 0x4000000) >>> 0; // water
    if (!(this.flags & 0x4000000)) {
      this.behaviour = this.flags & 0x20000000 ? 10 : 7;
      return;
    }
    this.leaveFight(w);
    if (this.skeleton === 0x16) return this.set(3);
    this.deathEnd(w);
  }

  /** Behaviour 1 (FUN_00439120): flinch (@005a20e4[kind][@004e79f0[part]]), then decide. */
  private flinch(w: World) {
    const r = this.rig;
    holdAttackTimer(w); // FUN_004b1410(3)
    if (this.state === 0) {
      const m = this.pe ? this.pe.i32(this.pe.u32(0x005a20e4 + this.kind * 4) + this.pe.u16(0x004e79f0 + this.hitPart * 2) * 4) : 974;
      this.stop();
      if (this.hitPart < 9) r.overlay(1, m, 0, 1, 0x14); // FUN_00475ad0: channel 1 on joint 1's subtree
      else r.play(m);
      this.state = 1;
    }
    if (r.frame < this.frames(r.motion) - 1) return;
    const u = this.flags2;
    this.flags = (this.flags & ~0x40000000) >>> 0;
    this.flags2 &= ~0x400000;
    if (u & 0x4000000) this.set(17);
    else this.decide(w);
  }

  /** Behaviour 2 (FUN_00439210): knocked down (and back, twice at most), bounce, get up — or, dead, end. */
  private knockedDown(w: World) {
    const r = this.rig, m5 = this.motionSet(5);
    holdAttackTimer(w); // FUN_004b1410(3)
    if (this.state === 0) {
      const u = this.flags2;
      this.flags2 = ((u & ~0x1e0) | 0x180000) >>> 0;
      this.flags = ((this.flags & ~0x4000) | 0x200100) >>> 0;
      if (!(u & 0x400000)) {
        this.stop();
        r.blendTo(m5, 0, 5);
        this.knocks = 0;
      } else {
        if (this.skeleton !== 0x16) r.play(m5);
        this.knocks++;
      }
      if (!(this.flags & 0x2000) && this.knocks < 2) this.knockBack(w);
      else this.flags = (this.flags | 0x2000) >>> 0;
      this.leaveFight(w);
      this.state = 1;
    }
    const s16 = this.skeleton === 0x16, s17 = this.skeleton === 0x17;
    if (this.state === 1) {
      if (r.frame > (s16 ? 0x22 : s17 ? 0x13 : 0x2b)) this.flags = (this.flags | 0x4000) >>> 0;
      if (this.jumpByVelocity()) return;
      if (s16) this.stop();
      else r.blendTo(m5, 0, 5);
      this.accel[1] = f32(-0.0545);
      this.state = 2;
      this.flags = (this.flags & ~0x4000) >>> 0;
      this.count = 0;
    }
    if (this.state === 2) {
      if (r.frame > (s16 ? 0x2f : s17 ? 0x13 : 0x2b)) this.flags = (this.flags | 0x4000) >>> 0;
      this.count++;
      const p = this.place.pos, fl = this.floor(w, p[0], p[1] + 4.5, p[2]);
      if (!(this.vel[1] + p[1] <= fl.y || this.count > 0x77)) return;
      p[1] = fl.y;
      this.material = fl.material;
      this.vel = [f32(this.vel[0] * 0.5), f32(this.vel[1] * -0.5), f32(this.vel[2] * 0.5)];
      this.bodyDust(w);
      w.sound?.(0x2716a9); // FUN_00439210: the thud
      if (Math.abs(this.vel[1]) > 0.15 && this.count < 0x78 && !s16) {
        this.flags = (this.flags & ~0x4000) >>> 0;
        return;
      }
      this.stop();
      this.flags2 &= ~0x4000;
      this.flags = (this.flags & ~0x6000) >>> 0;
      this.timer = ((w.rand() % 10) + 1) * 3;
      this.state = 3;
    }
    if (this.state === 3) {
      if (this.flags & 0x4000000 || this.material === 0x5a) {
        if (!r.ended) return;
        if (this.material === 0x5a) {
          this.flags = (this.flags | 0x4000000) >>> 0;
          this.leaveFight(w);
        }
        if (s16) return this.set(3);
        return this.deathEnd(w);
      }
      if (s16 ? r.frame < this.frames(r.motion) - 1 : --this.timer > 0) return;
      if (!s17) r.blendTo(0x138, 0, 5);
      this.state = 4;
    }
    if (r.frame < this.frames(r.motion) - 2) return;
    const u = this.flags2;
    this.flags = (this.flags & 0xbfdffeff) >>> 0;
    this.flags2 &= 0xffbfdfff;
    if (s16) {
      this.guard = 0x1e; // not to be hit for 30 frames
      this.flags = (this.flags | 0x100) >>> 0;
      this.set(7);
    }
    if (u & 0x4000000) this.set(17);
    else this.decide(w);
  }

  /** FUN_0043bf50: knocked back away from the camera (10 · 15 / its distance; ×1.5 when dead). */
  private knockBack(w: World) {
    const v = transformPoint(w.view, this.place.pos);
    let k = (15 / Math.hypot(v[0], v[1], v[2])) * 10;
    if (k < 0) k = 0;
    if (this.flags & 0x4000000) k *= 1.5;
    const t = transformPoint(invert(w.view), [v[0], v[1], v[2] - k]);
    this.jump(this.place.pos, [t[0]!, t[1]!, t[2]!]);
  }

  /** FUN_0043bed0: the death is over — enemies −1, the motion held, then 4. */
  private deathEnd(w: World) {
    this.flags2 &= ~0x180000;
    this.flags = (this.flags | 0xc001) >>> 0;
    if (!(this.flags2 & 0x1000000)) {
      this.flags2 |= 0x1000000;
      w.enemies--;
    }
    this.rig.counter--;
    this.set(this.skeleton === 0x18 ? 5 : 4);
  }

  /** Behaviour 4 (FUN_00439790): sink 0.04 a frame for 120 frames, then gone. */
  private sink(w: World) {
    if (this.state === 0) {
      // FUN_00412a70: the green pool (5.5 higher after motion 0x3D1)
      const a = this.worldAnchor ?? this.place.pos, y = this.rig.motion === 0x3d1 ? f32(this.place.pos[1] + 5.5) : this.place.pos[1];
      w.addObject?.(new BloodPool([a[0], f32(poolFloor(w, [this.place.pos[0], y, this.place.pos[2]]) + f32(0.05)), a[2]], this.place.angles[1]));
      this.timer = 0x78;
      this.flags = (this.flags | 0x20000) >>> 0;
      this.state = 1;
    }
    this.place.pos[1] = f32(this.place.pos[1] - f32(0.04));
    if (--this.timer === 0) {
      this.releaseAttack(w);
      this.dead = true;
    }
    this.twitch(w);
  }

  /** FUN_00439790's end: the dead body jerks — its motion held at one of two frames, the second one time in 17. */
  private twitch(w: World) {
    const m = this.rig.motion;
    const a = m === 0x1e3 ? 0x005a213c : m === 0x13a ? 0x005a2144 : m === 0x13b ? 0x005a214c : m === 0x3d1 ? 0x005a2134 : 0;
    if (a && this.pe) this.rig.counter = this.pe.i32(a + ((w.rand() % 17) >> 4) * 4);
  }

  /** Behaviour 5 (FUN_00439930, skeleton 0x18): blinks for 120 frames, then gone. */
  private blinkAway(w: World) {
    if (this.state === 0) {
      const a = this.worldAnchor ?? this.place.pos, y = this.place.pos[1] + (this.rig.motion === 0x3d1 ? 5.5 : 0);
      w.addObject?.(new BloodPool([a[0], f32(poolFloor(w, [this.place.pos[0], y, this.place.pos[2]]) + f32(0.05)), a[2]], this.place.angles[1]));
      this.timer = 0x78;
      this.flags = (this.flags | 0x20000) >>> 0;
      this.state = 1;
    }
    this.blink(this.timer % 2 !== 0);
    if (--this.timer < 1) {
      this.blink(false);
      this.releaseAttack(w);
      this.dead = true;
    }
    this.twitch(w);
  }
  /** +0x1390 / flags2 bit 4: not drawn this frame. */
  private blink(off: boolean) {
    this.alpha = off ? 0 : 1;
    if (off) this.flags2 |= 4;
    else this.flags2 &= ~4;
  }

  /** Behaviour 3 (FUN_004396f0): the death motion, then it is over. */
  private die(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      r.play(this.skeleton === 0x16 ? 0x13b : this.skeleton === 0x17 ? 0x1e3 : 0x13a);
      this.releaseAttack(w);
      this.leaveFight(w);
      this.state = 1;
    }
    if (r.frame >= this.frames(r.motion) - 1) this.deathEnd(w);
  }

  /** FUN_00439b20: gone at once, off every count. */
  private vanish(w: World) {
    if (!(this.flags2 & 0x800000)) {
      this.flags2 |= 0x800000;
      w.attackers--;
    }
    if (!(this.flags2 & 0x1000000)) {
      this.flags2 |= 0x1000000;
      w.enemies--;
    }
    this.releaseAttack(w);
    this.flags = (this.flags & ~1) >>> 0;
    this.dead = true;
  }

  // --- the entrances ----------------------------------------------------------------------------------------------
  /**
   * Behaviour 18 (FUN_0043d0a0): along its motion until it has gone f32(+4), then 7 — in Accuracy 1 (Drill block 0xb)
   * the record's next behaviour (+3) instead: 6, across the hall and gone.
   */
  private runIn(w: World) {
    const p = this.place.pos;
    if (this.state === 0) {
      this.flags2 |= 0x1000;
      this.flags = (this.flags | 0x2000) >>> 0;
      const m = this.motionSet(2 + ((this.flags >>> 27) & 1));
      this.rig.blendTo(m, w.rand() % this.frames(m), 5);
      this.jFrom = [...p];
      this.state = 1;
    }
    if (Math.hypot(this.jFrom[2] - p[2], this.jFrom[0] - p[0]) < this.tail.getFloat32(4, true)) return;
    this.jumpTarget = [...p];
    this.flags2 &= ~0x1000;
    this.flags = (this.flags & 0xffffdeff) >>> 0;
    this.set(w.drill && w.block === 0xb ? this.tail.getInt8(3) : 7);
  }

  private at(off: number): Vec3 {
    return [0, 4, 8].map((k) => this.tail.getFloat32(off + k, true)) as Vec3;
  }

  /** Behaviour 20 (FUN_0043d2f0): one jump to (+4) in i32(+0x10) frames. */
  private jumpIn20(w: World) {
    if (this.state === 0) {
      this.flags = (this.flags | 0x100) >>> 0;
      this.jumpIn(this.at(4), this.tail.getInt32(16, true));
      this.loadAnim(this.skeleton === 0x17 ? 0x004f1040 : w.rand() & 1 ? 0x004efb40 : 0x004efb70);
      this.flags2 &= ~0x10000000;
      this.state = 1;
    }
    if (this.phase === 4 && !(this.flags2 & 0x10000000)) {
      this.flags2 |= 0x10000000;
      w.sound?.(0x2916a9);
    }
    if (this.jumpAnim(1, w) === 1) return;
    this.set(7);
    this.flags = (this.flags & ~0x100) >>> 0;
  }

  /** Behaviour 23 (FUN_0043d660): the motion i32(+4) for i32(+8) frames, then a leap over the camera; 25. */
  private leapPast(w: World) {
    const r = this.rig, n = this.tail.getInt32(8, true);
    if (this.state === 0) {
      r.blendTo(this.tail.getInt32(4, true), 0, 5);
      this.flags = (this.flags | 0x100) >>> 0;
      this.timer = n;
      this.state = 1;
    }
    if (this.state === 1) {
      if (--this.timer > 0) return;
      this.flags = (this.flags & ~0x100) >>> 0;
      this.requestAttack(w);
      this.flags = (this.flags | 0x10000000) >>> 0;
      this.flags2 |= 0x20000;
      this.row = this.pickRow(w);
      this.loadAttack();
      const t = this.frontOfCamera(w);
      this.jumpIn([t[0], (w.player ?? w.eye)[1], t[2]], n);
      this.state = 2;
    }
    this.place.angles[2] = turnTowards(this.place.angles[2], 0, 0xccc);
    if (this.victim !== -1) this.hitCheck(w);
    const row = this.attackRow(this.row + this.column() * 4);
    if (row && row.frame < r.frame) this.flags = (this.flags | 0x2000) >>> 0;
    if (this.jumpAnim(1, w) === 1) return;
    this.flags = (this.flags & ~0x10000000) >>> 0;
    this.flags2 &= ~0x20000;
    this.set(25);
  }

  /** Behaviour 26 (FUN_0043dc30): after i32(+4) frames the jumps from +8 ({i16 frames a unit, i16 phases, target} until −1), then 9. */
  private jumpList(w: World) {
    const T = this.tail;
    if (this.state === 0) {
      this.listAt = 8;
      this.timer = T.getInt32(4, true);
      this.flags = (this.flags | 0x100) >>> 0;
      this.state = 1;
    }
    if (this.state === 1) {
      if (--this.timer >= 1) return;
      this.state = 2;
    }
    const rate = Math.max(1, T.getInt16(this.listAt, true));
    if (this.state === 2) {
      const a = T.getInt16(this.listAt + 2, true);
      this.jumpTo(this.at(this.listAt + 4), rate);
      this.loadAnim(this.skeleton === 0x17 ? 0x004f1040 : a === 1 ? 0x004f1070 : a === 2 ? 0x004f10a0 : 0x004f10d0);
      this.state = 3;
    }
    if (this.jumpAnim(rate, w) === 1) return;
    w.sound?.(0x2916a9);
    this.listAt += 16;
    if (this.listAt + 16 <= T.byteLength && T.getInt16(this.listAt, true) !== -1) {
      this.state = 2;
      return;
    }
    this.flags = (this.flags & ~0x100) >>> 0;
    if (this.skeleton === 0x17) return this.set(7);
    this.requestAttack(w);
    this.set(9);
  }

  /**
   * Behaviour 27 (FUN_0043ddc0, Stage 5): waits at its place + the player's until the camera's time is i16(+0x10); then
   * into view over i16(+0x12) frames to height f32(+8) from the player, blinking, goes with them for i16(+0x14) frames,
   * strikes at them (i8(+0x16): the player, −1 either) — if one is free — and is off.
   */
  private besidePlayer(w: World) {
    const T = this.tail, r = this.rig, e = w.player ?? w.eye, p = this.place.pos;
    const hidden = () => this.blink(((w.animFrame ?? 0) & 1) === 1);
    if (this.state === 0) {
      this.flags = (this.flags | 0x4100) >>> 0;
      r.blendTo(0x212, 0, 5);
      this.jFrom = [...p];
      this.jTo = this.at(4);
      this.state = 1;
    }
    if (this.state === 1) {
      for (let k = 0; k < 3; k++) p[k] = f32(e[k]! + this.jFrom[k]!);
      if (Math.trunc(w.camTime) !== T.getInt16(16, true)) return;
      this.flags = (this.flags & ~0x4000) >>> 0;
      this.timer = Math.max(1, T.getInt16(18, true));
      this.vel[1] = f32((this.jTo[1] - this.jFrom[1]) / this.timer);
      w.sound?.(0x2516a9);
      this.state = 2;
    }
    if (this.state === 2) {
      hidden();
      if (--this.timer <= 0) {
        this.stop();
        p[1] = f32(e[1] + this.jTo[1]);
        this.flags = ((this.flags | 0x2000) & ~0x100) >>> 0;
        w.sound?.(0x2916a9);
        r.blendTo(0x212, 0, 5);
        this.timer = T.getInt16(20, true);
        zombieVoice(w, this.skeleton, 3);
        w.sound?.(0x1f23a9);
        this.blink(false);
        this.state = 3;
      }
    }
    if (this.state === 3) {
      this.flags = (this.flags & ~0x100) >>> 0;
      if (T.getInt16(20, true) - 0xf < this.timer) hidden();
      else {
        this.blink(false);
        w.sound?.(0x2023a9);
      }
      if (--this.timer <= 0) {
        this.blink(false);
        let v = T.getInt8(22);
        if (v === -1) v = w.rand() & 1;
        const free = (q: number) => victimPlaying(w, q) && w.attackSlots[q] !== 1;
        if (!free(v)) v = free(1 - v) ? 1 - v : -1;
        this.victim = v;
        if (v !== -1) {
          w.attackSlots[v] = 1;
          r.blendTo(w.rand() & 1 ? 0x20e : 0x210, 0, 5);
        }
        this.state = 4;
      }
    }
    if (this.state === 4) {
      this.flags = (this.flags & ~0x100) >>> 0;
      if (this.victim !== -1 && r.frame === 0x1e) w.hitPlayer(this.victim, 1, r.motion !== 0x20e ? 1 : 0);
      if (r.frame >= this.frames(r.motion) - 1) {
        this.lastEye = [e[0], e[1], e[2]];
        r.blendTo(0x211, 0, 5);
        this.state = 5;
      }
    }
    if (this.state === 5) {
      const n = r.motion === 0x211 ? this.frames(0x211) : Infinity;
      if (r.frame === n >> 1 && Number.isFinite(n)) w.sound?.(0x2516a9);
      for (let k = 0; k < 3; k++) p[k] = f32(e[k]! - this.lastEye[k]! + p[k]!);
      this.lastEye = [e[0], e[1], e[2]];
      if (r.frame >= n - 1) this.vanish(w);
      return;
    }
    // states 2–4: at its place turned with the player
    const q = transformPoint(rotateYLocal(translateLocal(identity(), e[0], e[1], e[2]), w.camYaw & 0xffff), this.jFrom);
    p[0] = f32(q[0]!);
    p[2] = f32(q[2]!);
  }

  /** Skeleton 0x18's motion on the surface it is on (0 the ground, 1 / 2 a wall, 3 the ceiling). */
  private ownMotion(side: number): number {
    return [0x231, 0x226, 0x21c, 0x22e][side]!;
  }

  /** Behaviour 34 (FUN_00440500): after i32(+4) frames it flickers 90, 60, then 30 ahead of its place, 30 frames each; then i8(+3). */
  private outOfTheAir(w: World) {
    if (this.state > 1) this.blink(((w.animFrame ?? 0) & 1) === 1);
    if (this.state === 0) {
      this.count = 3;
      this.flags = (this.flags | 0x100) >>> 0;
      this.rig.blendTo(this.ownMotion(this.side), 0, 4);
      this.jFrom = [...this.place.pos];
      this.timer = this.tail.getInt32(4, true);
      this.blink(true);
      this.state = 1;
    }
    if (this.state === 1) {
      if (--this.timer >= 1) return;
      this.state = 2;
    }
    if (this.state === 2) {
      const q = transformPoint(rotateYLocal(translateLocal(identity(), ...this.jFrom), this.place.angles[1] & 0xffff), [0, 0, this.count * 30]);
      this.place.pos = [f32(q[0]!), f32(q[1]!), f32(q[2]!)];
      this.timer = 0x1e;
      this.flags = (this.flags & ~0x80000) >>> 0;
      this.state = 3;
    }
    if (--this.timer > 0) return;
    if (--this.count > 0) {
      this.state = 2;
      return;
    }
    w.sound?.(0x2225a9);
    this.blink(false);
    this.flags = (this.flags & ~0x100) >>> 0;
    this.set(this.tail.getInt8(3));
  }

  // --- the other attacks ------------------------------------------------------------------------------------------
  /** Behaviour 24 (FUN_0043d880): walk up to the attack's reach, strike, then 25. */
  private strike(w: World) {
    const r = this.rig, p = this.place.pos;
    if (this.state === 0) {
      const e = w.player ?? w.eye;
      this.mark = this.frontOfCamera(w);
      this.place.angles[1] = heading(p[0] - e[0], p[2] - e[2]);
      this.row = this.pickRow(w, this.skeleton === 0x17 ? 0 : this.kind);
      this.flags = (this.flags | 0x10000000) >>> 0;
      this.flags2 &= ~0x1e0;
      this.jumpTarget = [...p];
      this.state = 1;
    }
    const s = this.strikeRow();
    if (!s) return this.set(25);
    if (this.state === 1) {
      if (Math.hypot(p[2] - this.mark[2], p[0] - this.mark[0]) > s.reach) {
        if (r.motion !== s.walk) r.blendTo(s.walk, 0, 5);
        return;
      }
      r.blendTo(s.motion, 0, 5);
      zombieVoice(w, this.skeleton, 3);
      this.state = 2;
      return; // (the new motion's frames count from the next pose)
    }
    this.hitCheck(w);
    if (r.frame < this.frames(r.motion) - 1) return;
    this.set(25);
    this.flags = (this.flags & ~0x10000000) >>> 0;
  }

  /** Behaviour 25 (FUN_0043dab0): away again — 30 from the player (0x17, turning back) or 50, 90 frames at most; then 7. */
  private turnAway(w: World) {
    const r = this.rig, p = this.place.pos, e = w.player ?? w.eye, s17 = this.skeleton === 0x17;
    if (this.state === 0) {
      this.flags = (this.flags | 0x20000000 | (s17 ? 0x2000 : 0)) >>> 0;
      this.flags2 |= 0x180000;
      r.blendTo(this.motionSet(4), 0, 1);
      this.count = 0;
      this.state = 1;
    }
    if (s17) this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - this.jumpTarget[0], p[2] - this.jumpTarget[2]), -0x100);
    if (++this.count < 0x5a && Math.hypot(p[2] - e[2], p[0] - e[0]) < (s17 ? 30 : 50)) return;
    if (!s17 && r.frame < this.frames(r.motion) - 2) return;
    this.count = 0;
    this.releaseAttack(w);
    this.set(7);
    this.flags = (this.flags & 0xdfffdfff) >>> 0;
  }

  /** Behaviour 32 (FUN_0043fba0): up out of the water (0x1df), then strikes from there, every time after 120 frames. */
  private strikeFromWater(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      r.blendTo(0x1df, 0, 5);
      this.state = 1;
      return;
    }
    if (this.state === 1) {
      if (r.frame < this.frames(r.motion) - 1) return;
      this.jumpTarget = [...this.place.pos];
      this.state = 2;
    }
    if (this.state === 2) {
      this.place.pos = [...this.jumpTarget];
      if (this.victim === -1) this.requestAttack(w);
      this.flags = (this.flags | 0x10000000) >>> 0;
      this.row = this.pickRow(w);
      const s = this.strikeRow();
      if (s) r.blendTo(s.motion, 0, 5);
      zombieVoice(w, this.skeleton, 3);
      this.state = 3;
      return;
    }
    if (this.state === 3) {
      this.hitCheck(w);
      if (r.frame < this.frames(r.motion) - 1) return;
      this.flags = (this.flags & ~0x10000000) >>> 0;
      this.releaseAttack(w);
      r.blendTo(this.motionSet(1), 0, 5);
      this.timer = 0x78;
      this.state = 5;
    }
    if (--this.timer < 1) this.state = 2;
  }

  /** Behaviour 31 (FUN_0043ea80): throw a weapon (FUN_0043e4e0 picks the hand, FUN_0043f4c0 lets go), then 7. */
  private throwWeapon(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      if (this.victim === -1 && !this.requestAttack(w)) this.victim = 0;
      const hands = [5, 8].filter((j) => this.hasWeapon(j));
      const right = w.rand() & 1;
      // with both: 0x16 always the right one, 0x18 either
      this.hand = hands.length === 2 ? (this.skeleton === 0x16 || right ? 8 : 5) : (hands[0] ?? 0);
      this.row = this.hand === 5 ? 0 : 1;
      if (this.skeleton === 0x18) {
        r.blendTo([0x220, 0x225, 0x21b, 0x22d][this.side]! - this.row, 0, 4);
        this.timer = 0x19;
      } else {
        const s = this.strikeRow();
        if (s) r.blendTo(s.motion, 0x1a, 4);
        this.timer = s?.frame ?? 0x23;
      }
      this.state = 1;
      return;
    }
    if (this.state === 1) {
      if (r.frame < this.timer) return;
      this.letGo(w);
      this.state = 2;
    }
    if (r.frame < this.frames(r.motion) - 1) return;
    w.sound?.(0x2916a9);
    this.set(7);
  }
  private letGo(w: World) {
    const j = this.hand, m = this.rig.joints[j]?.matrix;
    if (!m || !this.hasWeapon(j)) return;
    const was = this.rig.model(j);
    let model: number;
    if (this.skeleton === 0x18) {
      model = j === 5 ? 0x23af : 0x23ae;
      this.rig.modelOverride.set(j, j === 5 ? 0x23be : 0x23ba);
    } else {
      const [plain, stump, first] = j === 5 ? [0x236f, 0x2369, 0x2355] : [0x2368, 0x2362, 0x2351];
      model = first + (was === plain ? 0 : was - stump);
      this.rig.modelOverride.set(j, stump);
    }
    this.broken |= j === 5 ? 2 : 4;
    w.addObject?.(new ThrownWeapon({ pos: [m[12]!, m[13]!, m[14]!], model, player: this.victim, joint: j, skeleton: this.skeleton }));
    // the weapon has the attack now (the exe leaves player 1 in +0x121)
    this.victim = 0;
  }

  /** Behaviours 29 (FUN_0043e6b0, skeleton 0x16) and 30 (FUN_0043e890, 0x18): new weapons, then 7. */
  private regrow(w: World) {
    const r = this.rig, own = this.skeleton === 0x18;
    if (this.state === 0) {
      this.flags = (this.flags | 0x2000) >>> 0;
      const m = own ? this.ownMotion(this.side) : 5;
      if (r.motion !== m || !own) r.blendTo(m, 0, 5);
      this.grow = 0;
      if (own) this.flags2 |= 0x8000000;
      this.state = 1;
      if (!own) return;
    }
    if (!own && r.frame === this.frames(r.motion) >> 1) for (const j of [5, 8]) if (!this.hasWeapon(j)) this.newWeapon(w, j);
    if (own && this.state === 1) {
      if (this.flags2 & 0x8000000) return;
      this.rig.modelOverride.delete(5);
      this.rig.modelOverride.delete(8);
      this.broken &= ~6;
      this.state = 2;
    }
    if (r.frame < this.frames(r.motion) - 1) return;
    this.set(7);
    this.flags = (this.flags & ~0x2000) >>> 0;
  }

  /** The yaw of the wall it is on, by the quadrant it faces (0x80 left, 0x40 right). */
  private wallYaw(): number {
    const a = this.place.angles[1];
    const left = within(a, 0x8000, 0x2000) ? 0x4000 : within(a, 0, 0x2000) ? 0xc000 : within(a, 0x4000, 0x2000) ? 0 : 0x8000;
    return this.flags2 & 0x40 ? (left + 0x8000) & 0xffff : left;
  }
  /** FUN_0043b190: the surface it is on, however far (1000; the ceiling 1500). */
  private surfaceBelow(w: World): { point: Vec3; material: number } {
    const p = this.place.pos, up = this.flags2 & 0x100, wall = !up && this.flags2 & 0xc0;
    const pitch = up ? 0xc000 : wall ? 0 : 0x4000, yaw = wall ? this.wallYaw() : 0;
    const at = (ry: number, len: number) =>
      transformPoint(rotateYLocal(rotateXLocal(translateLocal(identity(), ...p), pitch), ry & 0xffff), [0, 0, len]) as Vec3;
    const hit = w.segment?.([...at(yaw, up ? 1500 : 1000)], [...at(yaw + 0x8000, 4.5)]);
    if (!hit) return { point: [p[0], wall || up ? p[1] : (w.defaultFloor ?? p[1]), p[2]], material: 0 };
    return { point: wall ? [hit.point[0], p[1], hit.point[2]] : [...hit.point], material: hit.material };
  }

  /** Behaviour 33 (FUN_0043fec0, skeleton 0x18): knocked off, back onto the same surface — it falls towards that — and up again; 7. */
  private knockedOff(w: World) {
    const r = this.rig, p = this.place.pos, side = this.side;
    if (this.state === 0) {
      const again = this.flags2 & 0x400000;
      this.flags2 |= 0x180000;
      this.flags = ((this.flags & ~0x4000) | 0x200000) >>> 0;
      const m = [0x23e, 0x227, 0x21d, 0x22f][side]!;
      if (!again) {
        this.stop();
        r.blendTo(m, 0, 5);
        this.knocks = 0;
      } else {
        r.play(m);
        this.knocks++;
      }
      if (!(this.flags & 0x2000) && this.knocks < 2) this.knockBack(w);
      else {
        this.flags = (this.flags | 0x2000) >>> 0;
        this.jStep = this.jFrames;
      }
      this.leaveFight(w);
      // FUN_0043fd70: which way is down
      if (this.flags2 & 0xc0) {
        const y = this.wallYaw();
        this.fallTo = within(y, 0x4000, 0x2000) ? 2 : within(y, 0xc000, 0x2000) ? 3 : within(y, 0x8000, 0x2000) ? 4 : 5;
      } else this.fallTo = this.flags2 & 0x100 ? 1 : 0;
      this.state = 1;
    }
    const axis = this.fallTo < 2 ? 1 : this.fallTo < 4 ? 0 : 2;
    const down = this.fallTo === 0 || this.fallTo === 3 || this.fallTo === 4 ? -1 : 1;
    if (this.state < 3 && r.frame > 0x2a) this.flags = (this.flags | 0x4000) >>> 0;
    if (this.state === 1) {
      if (this.knockVelocity(axis)) return;
      this.count = 0;
      this.state = 2;
      this.flags = (this.flags & ~0x4000) >>> 0;
    }
    if (this.state === 2) {
      this.count++;
      const s = this.surfaceBelow(w);
      this.material = s.material;
      this.accel[axis] = f32(down * 0.0545);
      const to = s.point[axis] - (axis === 1 ? 0 : down * 4.5);
      const next = p[axis] + this.vel[axis];
      if ((down < 0 ? to < next : next < to) && this.count < 0x78) return;
      p[axis] = f32(to);
      for (let k = 0; k < 3; k++) this.vel[k] = f32(this.vel[k]! * (k === axis ? -0.5 : 0.5));
      w.sound?.(0x2716a9);
      if (Math.abs(this.vel[axis]) > f32(0.15) && this.count < 0x78) return;
      this.stop();
      this.flags2 &= ~0x4000;
      this.flags = ((this.flags & ~0x2000) | 0x100) >>> 0;
      this.timer = ((w.rand() % 10) + 1) * 3;
      this.state = 3;
    }
    if (this.state === 3) {
      if (this.flags & 0x4000000 || this.material === 0x5a) {
        if (!r.ended) return;
        if (this.material === 0x5a) {
          this.flags = ((this.flags & ~0x4000) | 0x4000000) >>> 0;
          this.leaveFight(w);
        }
        return this.deathEnd(w);
      }
      if (--this.timer >= 1) return;
      r.blendTo([0x23f, 0x228, 0x21e, 0x230][side]!, 0, 5);
      this.flags = (this.flags & ~0x4000) >>> 0;
      this.state = 4;
      return;
    }
    if (r.frame < this.frames(r.motion) - 2) return;
    this.flags2 &= 0xffbfdfff;
    this.flags = ((this.flags & 0xbfdfffff) | 0x100) >>> 0;
    this.guard = 0x14;
    this.set(7);
  }
  /** FUN_0043cc80: the knock back's jump with "down" along an axis. */
  private knockVelocity(axis: number): boolean {
    const i = this.jStep++, n = this.jFrames;
    if (i >= n) return false;
    for (let k = 0; k < 3; k++) {
      const d = f32(this.jTo[k]! - this.jFrom[k]!);
      // (the exe has the arc's sign, not the distance's, turned for up, +x and −z)
      const flip = this.fallTo === 1 || this.fallTo === 2 || this.fallTo === 4 ? -1 : 1;
      this.vel[k] = k === axis ? f32(flip * ((i + 1) * -G + (n * n * G + d + d) / (n * 2))) : f32(d / n);
    }
    return true;
  }

  /** Behaviour 17 (FUN_0043b110): get up (0x144), then decide. */
  private recover(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      r.blendTo(0x144, 0, 5);
      w.sound?.(0x1c17a9); // FUN_0043b110: getting up
      this.state = 1;
    }
    if (r.frame < this.frames(r.motion) - 1) return;
    this.flags = (this.flags & ~0x100) >>> 0;
    this.flags2 &= ~0x4000000;
    this.decide(w);
  }

  /** +0x138 (the agile zombie is pushed by nothing it tests itself; others can still mark it). */
  pushedBy?: Pushable['pushedBy'];

  /** Impact flashes (FUN_00411ae0 tasks). */
  private flashes: { part: number; frame: number; scale?: number }[] = [];
  /** +0x1324 / +0x1328 (never set by the set-up: 0). */
  private readonly head = { pitch: 0, yaw: 0 };

  /**
   * FUN_00474ff0 with the node hook FUN_00438d40: joint 2 turned towards the player (FUN_00442c60) on the ground or
   * the ceiling (flags2 0x100 or not 0x20) unless flag 0x40000; the animated-texture parts 0x23dd / 0x2410 by the
   * frames since the segment start (DAT_00a143b0 % 50) unless flag 0x4000000. Under flags2 bit 4 the parts have the
   * alpha +0x1390 (0x2386 a slow pulse of its own; skeleton 0x18's when dead too); skeleton 0x18's empty hands with new
   * blades growing: + 0x23c1, longer by 0.025 for each.
   */
  /** FUN_00438ca0: Drill mode before GO (flag 0xf1) and once it is over (0xf2), but not block 0xd: the pose held. */
  private waiting(w: World): boolean {
    return !!w.drill && w.block !== 0xd && (w.flags[0xf1] !== 1 || !!w.flags[0xf2]);
  }

  private drawNodes(w: World, big?: { joint: number; s: [number, number, number] }): DrawItem[] {
    const out: DrawItem[] = [];
    const joints = this.rig.joints;
    const turn = (this.flags2 & 0x100 || !(this.flags2 & 0x20)) && !(this.flags & 0x40000);
    for (let j = 1; j < joints.length; j++) {
      const pj = joints[j];
      let model = this.rig.model(j);
      if (!pj || model <= 0) continue;
      if (this.waiting(w)) {
        // FUN_00439060: the joint's model only
        out.push(this.skeleton === 0x18 && this.alpha !== 1 ? { model, world: pj.matrix, alpha: this.alpha } : { model, world: pj.matrix });
        continue;
      }
      let M = big && j === big.joint ? scaleLocal(pj.matrix, ...big.s) : pj.matrix;
      if (j === 2 && turn) M = turnHead(this.head, w, this.place.angles[1], pj.matrix, M);
      if (!(this.flags & 0x4000000) && (model === 0x23dd || model === 0x2410)) model += 1 + ((w.animFrame ?? 0) % 0x32);
      let alpha = this.flags2 & 4 && (this.skeleton === 0x18 || !(this.flags & 0x4000000)) ? this.alpha : 1;
      if (alpha !== 1 || this.flags2 & 4) {
        if (model === 0x2386 && this.skeleton !== 0x18) {
          const t = (w.animFrame ?? 0) % 0x78, a = f32(t * f32(1 / 60));
          alpha = t > 0x3b ? 2 - a : a;
        }
      }
      if (alpha > 0) out.push(alpha < 1 ? { model, world: M, alpha } : { model, world: M });
      if (this.skeleton === 0x18 && this.flags2 & 0x8000000 && (model === 0x23ba || model === 0x23be)) {
        this.grow = f32(this.grow + f32(0.025));
        if (this.grow >= 1) {
          this.grow = 1;
          this.flags2 &= ~0x8000000;
        }
        out.push({ model: 0x23c1, world: scaleLocal(M, 1, this.grow, 1) });
      }
    }
    if (this.flags2 & 4 && this.alpha === 0) return out;
    out.push(...this.rig.skinItems(), ...this.rig.shadow(this.place.pos, this.flags, w)); // FUN_00474ff0's shadow
    return out;
  }

  /** FUN_00438c30: (x, y + 1.4r, z) on the ground, (x, y − 1.4r, z) on the ceiling (0x100), (x, y, z) on a wall (0xc0); r = 4. */
  pushSphere(): { centre: Vec3; radius: number } | undefined {
    if (this.dead) return undefined;
    const p = this.place.pos, r = 4;
    const y = this.flags2 & 0x100 ? f32(p[1] - f32(r * f32(1.4))) : this.flags2 & 0xc0 ? p[1] : f32(f32(r * f32(1.4)) + p[1]);
    return { centre: [p[0], y, p[2]], radius: r };
  }

  /** FUN_00438b20: with +0x1370 bit 0x100000, away from what it overlaps (radius ×2/3) unless that has flag 0x200000. */
  private pushing(w: World) {
    if (!(this.flags2 & 0x100000)) return;
    const s = this.pushSphere();
    if (!s) return;
    const hit = pushTest(w, this, s.centre, f32(s.radius * f32(0.6666667)));
    if (hit && (this.skeleton === 0x18 || !(hit.other.flags & 0x200000))) {
      const k = f32(hit.depth * f32(0.1));
      this.place.pos[0] = f32(hit.dir[0] * k + this.place.pos[0]);
      this.place.pos[2] = f32(hit.dir[2] * k + this.place.pos[2]);
    }
  }

  /** FUN_00438b20 with +0x1370 bit 0x80000: out of the area's collision meshes (FUN_0040ff10, radius 4). */
  private pushOutOfWalls(w: World) {
    if (!(this.flags2 & 0x80000)) return;
    const s = this.pushSphere();
    const out = s && w.pushOut?.(s.centre, s.radius);
    if (out) for (let k = 0; k < 3; k++) this.place.pos[k] = f32(out.dir[k]! * out.depth + this.place.pos[k]!);
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
