/**
 * Type 0x31 — the agile zombie (set-up `FUN_004383c0`, task @004386f0, behaviours @005a1fd4[obj +0x1314]); Stage 1
 * block 4's last fight (skeleton 25 "zstin", kind 0). It leaps at the player, jumps back, and can jump onto a wall
 * or the ceiling beside it. Ported for skeleton 0x19 (the 0x16–0x18 variants of other stages are left out).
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
 * collision segment test), 11 fall when no floor under it, 1 flinch, 2 knocked down, 17 recover, 4 sink.
 * Not ported: the per-part damage models and +0x131c (parts broken), hit effects and sounds,
 * the props in the collision tests (FUN_0040fad0 here only tests the area meshes).
 */
import { zombieVictim } from '../core/two-players.ts';
import { BloodPool } from './blood-pool.ts';
import { identity, invert, rotateXLocal, rotateYLocal, scaleLocal, transformDir, transformPoint, translateLocal, type SpawnRecord } from '@ttotd/formats';
import { restartAttackTimer } from '../core/player.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { pushTest, type Pushable } from '../core/push.ts';
import { partView } from '../core/shot.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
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
  private items: DrawItem[] = [];
  private readonly pe: World['pe'];
  private readonly lib: World['motions'];

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail ?? new Uint8Array(8);
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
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
    w.enemies++;
    w.attackers++;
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
    const part = 2; // +0x190: left over in the object's memory (see the header)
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
    this.hitPart = part;
    if (this.flags2 & 0x200000) return;
    this.flags2 &= ~0x22200;
    this.flags = (this.flags & ~0x30000000) >>> 0;
    this.releaseAttack(w);
    if (!(this.flags & 0x4000000)) {
      if (this.flags & 0x2000) return;
      if (this.flags & 0x40000000) this.flags2 |= 0x400000;
      this.flags = (this.flags | 0x40000000) >>> 0;
      this.state = 0;
      this.behaviour = this.behaviour === 7 && !(this.flags2 & 0x20) ? 1 : 2;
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
  /** FUN_0043c690: take-off, flight, landing; 0 when the landing motion has played to its frame. */
  private jumpAnim(step: number): number {
    const T = this.anim, r = this.rig;
    if (this.phase === 0) {
      this.fitAnim();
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
      this.phase = 4; // + the landing dust (FUN_0043c090(0x50))
    }
    if (r.frame < T[11]!) return 1;
    this.flags2 |= 0x180000;
    return 0;
  }

  /** FUN_0043b9d0 (one player, skeleton 0x19): 15.5 in front of the camera, 7.75 at 640 wide below its centre. */
  private frontOfCamera(w: World): Vec3 {
    const z = -15.5;
    const p = transformPoint(invert(w.view), [0, (320 * z) / w.projScale, z]);
    return [p[0]!, p[1]!, p[2]!];
  }

  // --- decisions ---------------------------------------------------------------------------------------------------
  private set(b: number) {
    this.behaviour = b;
    this.state = 0;
  }

  /** FUN_00439d70: switch to `b` if its condition holds (the 0x16 / 0x17 / 0x18 cases are not here). */
  private tryBehaviour(w: World, b: number): boolean {
    if (b === this.behaviour) return false;
    let ok = false;
    if (b === 7) ok = true;
    else if (b === 8) ok = !this.requestAttack(w);
    else if (b === 9 || b === 12 || b === 13) ok = this.requestAttack(w);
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
    if (d <= 30) {
      if (this.behaviour !== 8) this.set(8);
      return;
    }
    if (!(this.flags2 & 0x2000)) {
      const n = w.rand();
      const table = this.pe ? this.pe.u32(this.pe.u32(0x005a20d4 + this.kind * 4) + cls * 4) : 0;
      const pick = table && this.pe ? this.pe.i32(table + ((n >> 4) % 10) * 4) : 7;
      if (this.tryBehaviour(w, pick)) {
        this.picked = cls;
        this.flags2 |= 0x2000;
      } else if (this.behaviour !== 7) this.set(7);
    } else if (cls !== this.picked) this.flags2 &= ~0x2000;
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
    this.items = this.drawNodes(w, w.items && w.items.flags & 2 ? { joint: 2, s: [2, 2, 2] } : undefined); // FUN_004390b0: big heads
    this.flashes = impactFlashes(this.flashes, this.rig.joints, w, this.items);
    // FUN_00438b20 → FUN_0043b420 in 7 / 8: stay on the surface
    if (this.behaviour === 7 || this.behaviour === 8) this.followSurface(w);
    if (!(this.flags & 0x4000)) {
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
      if (s === 0) start = w.rand() % this.frames(m);
      else m = s === 1 ? 0x155 : s === 2 ? 0x154 : 0x14e;
      r.blendTo(m, start, 5);
      this.state = 1;
    }
    if (this.state === 1 && !(this.flags2 & 0x20) && this.turn(e[0], e[2], 0x200, 0x200)) this.state = 2;
    if (!(this.flags2 & 0x20) && !this.turn(e[0], e[2], 0x200, 0x200)) this.state = 0;
    this.decide(w);
  }

  /** Behaviour 8 (FUN_0043a210): walk (root motion) until the attack is granted → 9. */
  private approach(w: World) {
    const r = this.rig;
    if (!this.requestAttack(w)) {
      if (this.flags & 0x40000000) return;
      const s = this.side;
      const m = s === 0 ? this.motionSet(w.rand() & 1) : s === 1 ? 0x146 : s === 2 ? 0x141 : 0x151;
      if (r.motion !== m) r.blendTo(m, 0, 10);
      return;
    }
    this.flags2 = ((this.flags2 | 0x180000) & ~0x400) >>> 0;
    w.sound?.(0x2416a9); // FUN_0043a210 (skeletons 0x16 / 0x18 / 0x19): the jump
    this.set(9);
  }

  /** FUN_0043bc90: the hit at the attack row's frame. */
  private hitCheck(w: World) {
    if (this.flags2 & 0x400) return; // (the 0x400 rows are skeleton 0x17's)
    const row = this.attackRow(this.row + this.variant * 4);
    if (!row) return;
    if ((this.rig.frame === row.frame || (row.frame === -1 && this.phase === 4)) && (0 & row.mask & 7) !== row.mask) {
      w.hitPlayer(Math.max(0, this.victim), this.flags & 0x2000000 ? 0 : 1, row.damage);
      this.flags2 |= 0x800;
    }
  }

  /** Behaviours 9 / 12 / 13 (FUN_0043a4a0): leap at the camera, strike, then 10. */
  private leap(w: World) {
    const r = this.rig;
    if (this.state === 0) {
      const t = this.frontOfCamera(w);
      this.place.angles[1] = this.faceCam(w);
      this.jump(this.place.pos, t); // FUN_0043c5b0 (skeleton 0x19)
      const n = w.rand();
      if (this.pe) this.row = this.pe.u8(this.pe.u32(0x005a2094 + this.kind * 4) + ((n >> 4) % 10) * 4);
      const tbl = this.attackRow(this.row + this.variant * 4);
      if (tbl) this.loadAnim(tbl.table);
      const u = this.flags2;
      this.variant = ((u >> 8) & 1) * 3 + (((u >> 7) & 1) + ((u >> 17) & 1) * 2) * 2 + ((u >> 6) & 1);
      this.flags = (this.flags | 0x10000000) >>> 0;
      this.flags2 &= ~0x9e0;
      this.state = 1;
    }
    if (this.state === 1) {
      if (!(this.flags2 & 0x800)) this.hitCheck(w);
      if (this.jumpAnim(1) === 1) return;
      this.state = 2;
      this.flags2 &= ~0x180000;
    }
    if (this.state === 2) {
      if (!(this.flags2 & 0x800)) this.hitCheck(w);
      this.place.pos = this.frontOfCamera(w);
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
      const side = this.flags2 & 0x10 ? 5 : (w.rand() & 1 ? -5 : 5);
      const R = rotateYLocal(identity(), this.faceCam(w)), off = transformDir(R, [side, 0, 50]), e = (w.player ?? w.eye);
      const x = e[0] + off[0]!, z = e[2] + off[2]!;
      const ay = this.worldAnchor?.[1] ?? this.place.pos[1];
      this.jumpTarget = [x, w.floorAt?.(x, ay + 1000, z) ?? ay, z];
      this.jump(this.place.pos, this.jumpTarget);
      this.loadAnim(this.row === 3 ? 0x004efd20 : 0x004efcf0);
      this.state = 1;
    }
    if (this.state === 1) {
      if (!(this.flags2 & 0x20)) {
        const p = this.place.pos;
        this.place.angles[1] = turnTowards(this.place.angles[1], heading(p[0] - this.jumpTarget[0], p[2] - this.jumpTarget[2]), -0x100);
      }
      if (this.jumpAnim(1) === 1) return;
      this.count = 0;
      this.flags = (this.flags & ~0x20000000) >>> 0;
      this.releaseAttack(w);
      r.blendTo(this.motionSet(4), 0, 1);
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
      r.blendTo(0x3d0, 0, 5);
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
      if (h > 15) {
        r.blendTo(0x3d0, 0, 5);
        this.timer = 1;
      } else if (h > 10) {
        r.blendTo(0x3d4, 0, 5);
        this.timer = 1;
      } else this.timer = 0;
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
    this.deathEnd(w);
  }

  /** Behaviour 1 (FUN_00439120): flinch (@005a20e4[kind][@004e79f0[part]]), then decide. */
  private flinch(w: World) {
    const r = this.rig;
    restartAttackTimer(w); // FUN_004b1410(3)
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
    restartAttackTimer(w); // FUN_004b1410(3)
    if (this.state === 0) {
      const u = this.flags2;
      this.flags2 = ((u & ~0x1e0) | 0x180000) >>> 0;
      this.flags = ((this.flags & ~0x4000) | 0x200100) >>> 0;
      if (!(u & 0x400000)) {
        this.stop();
        r.blendTo(m5, 0, 5);
        this.knocks = 0;
      } else {
        r.play(m5);
        this.knocks++;
      }
      if (!(this.flags & 0x2000) && this.knocks < 2) this.knockBack(w);
      else this.flags = (this.flags | 0x2000) >>> 0;
      this.leaveFight(w);
      this.state = 1;
    }
    if (this.state === 1) {
      if (r.frame > 0x2b) this.flags = (this.flags | 0x4000) >>> 0;
      if (this.jumpByVelocity()) return;
      r.blendTo(m5, 0, 5);
      this.accel[1] = f32(-0.0545);
      this.state = 2;
      this.flags = (this.flags & ~0x4000) >>> 0;
      this.count = 0;
    }
    if (this.state === 2) {
      if (r.frame > 0x2b) this.flags = (this.flags | 0x4000) >>> 0;
      this.count++;
      const p = this.place.pos, fl = this.floor(w, p[0], p[1] + 4.5, p[2]);
      if (!(this.vel[1] + p[1] <= fl.y || this.count > 0x77)) return;
      p[1] = fl.y;
      this.material = fl.material;
      this.vel = [f32(this.vel[0] * 0.5), f32(this.vel[1] * -0.5), f32(this.vel[2] * 0.5)];
      w.sound?.(0x2716a9); // FUN_00439210: the thud
      if (Math.abs(this.vel[1]) > 0.15 && this.count < 0x78) {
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
        return this.deathEnd(w);
      }
      if (--this.timer > 0) return;
      r.blendTo(0x138, 0, 5);
      this.state = 4;
    }
    if (r.frame < this.frames(r.motion) - 2) return;
    const u = this.flags2;
    this.flags = (this.flags & 0xbfdffeff) >>> 0;
    this.flags2 &= 0xffbfdfff;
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
    this.set(4);
  }

  /** Behaviour 4 (FUN_00439790): sink 0.04 a frame for 120 frames, then gone. */
  private sink(w: World) {
    if (this.state === 0) {
      // FUN_00412a70: the green pool (5.5 higher after motion 0x3D1)
      const a = this.worldAnchor ?? this.place.pos, y = this.rig.motion === 0x3d1 ? f32(this.place.pos[1] + 5.5) : this.place.pos[1];
      w.addObject?.(new BloodPool([a[0], f32(y + f32(0.05)), a[2]], this.place.angles[1]));
      this.timer = 0x78;
      this.flags = (this.flags | 0x20000) >>> 0;
      this.state = 1;
    }
    this.place.pos[1] = f32(this.place.pos[1] - f32(0.04));
    if (--this.timer === 0) {
      this.releaseAttack(w);
      this.dead = true;
    }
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
   * frames since the segment start (DAT_00a143b0 % 50) unless flag 0x4000000. n/a: skeleton 0x18's cases, 0x2386's
   * fade (flags2 4).
   */
  private drawNodes(w: World, big?: { joint: number; s: [number, number, number] }): DrawItem[] {
    const out: DrawItem[] = [];
    const joints = this.rig.joints;
    const turn = (this.flags2 & 0x100 || !(this.flags2 & 0x20)) && !(this.flags & 0x40000);
    for (let j = 1; j < joints.length; j++) {
      const pj = joints[j];
      let model = this.rig.model(j);
      if (!pj || model <= 0) continue;
      let M = big && j === big.joint ? scaleLocal(pj.matrix, ...big.s) : pj.matrix;
      if (j === 2 && turn) M = turnHead(this.head, w, this.place.angles[1], pj.matrix, M);
      if (!(this.flags & 0x4000000) && (model === 0x23dd || model === 0x2410)) model += 1 + ((w.animFrame ?? 0) % 0x32);
      out.push({ model, world: M });
    }
    out.push(...this.rig.skinItems(), ...this.rig.shadow(this.place.pos, this.flags)); // FUN_00474ff0's shadow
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
