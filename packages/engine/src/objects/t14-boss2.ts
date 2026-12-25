/**
 * The Stage 2 boss (type 0x14, set-up `FUN_00467610`, task `FUN_004678f0`; block 35) — a creature wading in the canal.
 * Its own block (+0x1314, 0xbc bytes): +0 flags (1 stay in the arena off, 2 no wading ripples, 4 no velocity), +4
 * state / +5 sub (handlers @005b80f0), +6 / +7 saved, +8 phase, +0xc aim height (6), +0x10 home point, +0x1c home
 * direction (record +4…+0xc), +0x28 / +0x34 / +0x40 / +0x4c the arena's corners (record +0x10…+0x2c, x / z), +0x60
 * roars left, +0x62 motion entry (@005b82e0: motion, then (frame, ripple mode) pairs), +0x7c… two animated models on
 * joint 1, +0x96 its rank (+1 a hit word, −3 a life lost; 0–15), +0x9c / +0xa0 / +0xa4 timers.
 * Each frame: hits (`FUN_00467a20` → `FUN_00467ad0`: −30 hp a word, sound 0x316a9; hp 0 → dead; at the phase's
 * threshold @005b8628 it stops taking hits; a hit makes it flinch — 0x10, or 0x11 off the ground), the state, the pose
 * and its head models (`FUN_00467d30`), the arena (`FUN_00468ea0`), the phase change (`FUN_00469030`), the aim
 * (FUN_00436f00(6)), its rank (`FUN_00469210`); gone at the record's camera cue (+0x30 / +0x32).
 * The second head model (799 … 0x346) gates the word: closed → word flag 0x10000 (no typing); its waits and speeds by
 * rank @005b8498 (20 bytes: 3 open waits, 3 closed, the speeds).
 * States: 0 / 1 / 2 intros (G's file @005b8650 / @005b8690, flags 9, 10, 0xb; the life bar), 5 approach (gait by
 * rank / hp, then leap 9 / 12 or 8 when near), 6 back off (to its home point; 7 roar or 15 its scene), 7 roar, 8
 * strike (a hit at frame 0x3c), 9 / 12 leap at the player (gravity −0.068, a hit on landing), 10 the boss scroll
 * (0xbe0), 11 the phase change scene (to (270 / 190, −2150); flags 0xc), 13 / 14 back from the side, 15 the camera
 * scene (paths 0x7c / 0x7d), 16 flinch, 17 knocked down, 18 / 19 / 20 the deaths by phase (flags 0x11 / 0x1f).
 * Its legs (FUN_00467d30): the body follows the ground under the foot that carries it, 0.3 a frame at most; a foot that
 * carries weight (the motion entry's modes) or would sink stands on the ground — the hip and the knee bend to it (two
 * bones, FUN_00468dc0) half of the way a frame. The feet's weight goes to the boards (World.footWeights).
 */
import { livesWeightedVictim, playerCount, playersIn } from '../core/two-players.ts';
import { identity, invert, lookAngles, mul, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformDir, transformPoint, translateLocal, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { BossFile } from './boss-file.ts';
import { LifeBar } from './life-bar.ts';
import { impactFlashes } from './t30-zombie.ts';
import { Splash, waterHeight } from './water.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = 9.587379924285257e-5;
const G_JUMP = f32(-0.068055555);

/** Its thigh and shin (joints 13 / 10 → 14 / 11 → 15 / 12). */
const THIGH = f32(8.432), SHIN = f32(9.514);
/** FUN_00467d30's weights on the right and the left foot, by the motion entry's mode. */
const WEIGHTS = [[75, 75], [150, 150], [150, 0], [0, 150], [300, 0], [0, 300], [0, 0]] as const;
/** FUN_00468dc0: the angle between two sides p, q (their squares b, c) facing the side whose square is a. */
const corner = (a: number, b: number, c: number, p: number, q: number) => toAngle(Math.acos(Math.max(-1, Math.min(1, (b + c - a) / (2 * p * q)))));

export class Stage2Boss implements GameObject, WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement;
  readonly skeleton: number;
  flags: number;
  wordFlags = 0x4040004;
  hp = 300;
  readonly maxHp: number;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  dead?: boolean;
  private bflags = 1;
  state: number;
  sub = 0;
  private saved = [0, 0];
  phase = 0;
  private aimH = 6;
  private home: Vec3 = [0, 0, 0];
  private readonly dir: Vec3;
  private readonly corners: [number, number][];
  private readonly cue: [number, number];
  private roars = 0;
  private entry = 0xb;
  private vel: Vec3 = [0, 0, 0];
  private grav = 0;
  /** +0x58 / +0x5c: the bounce phase and its step (deaths). */
  private bounce = 0;
  private bounceStep = 0;
  /** Head models: +0x7c cur / +0x7e min / +0x80 max / +0x82 wait / +0x84 speed; +0x88 … +0x94 the word gate. */
  private eye = { cur: 0x2fc, min: 0x2fc, max: 0x31e, wait: 0, speed: 1 };
  private gate = { cur: 799, min: 799, max: 0x346, wait: 0, speed: 1, n: 0 };
  /** +0x96 / +0x97 / +0x98: its rank, hits since, the lives seen. */
  private rank: number;
  private hits = 0;
  private livesSeen: number;
  private livesSeen2 = 0;
  private t9c = 0;
  private ta0 = 0;
  private ta4 = 0;
  private tac = 0;
  private chance = 0;
  /** +0x121: the player it attacks. */
  private victim = 0;
  private flashes: { part: number; frame: number; scale?: number }[] = [];
  private items: DrawItem[] = [];
  private bossFile?: BossFile;
  private readonly pe: PeImage;

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail ?? new Uint8Array(0x40);
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const fl = (o: number) => (o + 4 <= t.byteLength ? dv.getFloat32(o, true) : 0);
    this.pe = w.pe!;
    this.skeleton = (t[0]! << 24) >> 24;
    this.state = t[1]!;
    this.place = { pos: [...(rec.pos ?? [0, 0, 0])], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[this.skeleton]!, this.skeleton, this.motionOf(0xb), w.motions, w.skins[this.skeleton]);
    this.hp = this.maxHp = rec.hp || 300;
    this.flags = ((rec.param | 1) | 0x8000) >>> 0;
    this.dir = [fl(4), fl(8), fl(0xc)];
    this.corners = [[fl(0x10), fl(0x14)], [fl(0x18), fl(0x1c)], [fl(0x20), fl(0x24)], [fl(0x28), fl(0x2c)]];
    this.cue = [t.byteLength >= 0x34 ? dv.getInt16(0x30, true) : -1, t.byteLength >= 0x34 ? dv.getInt16(0x32, true) : -1];
    this.rank = w.words?.effectiveRank ?? 0;
    this.livesSeen = w.players?.[0]?.lives ?? 0;
    this.gate.speed = this.pe.f32(0x005b84a4);
    w.enemies++;
    w.attackers++;
    w.words?.setup(0, w.stage === 2 ? 0x226 : 700); // FUN_004b1510(0, 0x226 / 700)
  }

  // --- helpers --------------------------------------------------------------------------------------------------
  /** @005b82e0[i]: the entry's motion. */
  private motionOf(i: number) {
    return this.pe ? this.pe.i16(this.pe.u32(0x005b82e0 + i * 4)) : 0;
  }
  /** FUN_00475900 on entry `i` (+0x62). */
  private playEntry(i: number, start = 0, blend = 10) {
    this.entry = i;
    this.rig.blendTo(this.motionOf(i), start, blend);
  }
  private frames(w: World) {
    return w.motions.frames(this.rig.motion);
  }
  private lastFrame(w: World) {
    return this.rig.frame === this.frames(w) - 1;
  }
  private floor(w: World, p: readonly number[] = this.place.pos) {
    return w.floorAt ? w.floorAt(p[0]!, f32(p[1]! + 100), p[2]!) : (w.defaultFloor ?? 0);
  }
  private water(w: World, p: readonly number[] = this.place.pos) {
    return waterHeight(w, p) ?? this.floor(w, p);
  }
  private player(w: World): Vec3 {
    return w.player ?? w.eye;
  }
  private distPlayer(w: World) {
    const e = this.player(w), p = this.place.pos;
    return Math.hypot(p[2] - e[2], p[0] - e[0]);
  }
  /** FUN_0040a190: the angle of (dx, 0, dz) in its own frame. */
  private relAngle(dx: number, dz: number) {
    const [ax, ay, az] = this.place.angles;
    const inv = rotateXLocal(rotateZLocal(rotateYLocal(identity(), -ay), -az), -ax);
    const v = transformDir(inv, [dx, 0, dz]);
    return toAngle(Math.atan2(v[0]!, v[2]!));
  }
  /** FUN_0040a220: turn its yaw towards (dx, dz) by at most `step`. */
  private turnTo(dx: number, dz: number, step = 0x200) {
    const a = this.relAngle(dx, dz);
    this.place.angles[1] = (this.place.angles[1] + (a > step ? step : a < -step ? -step : a)) | 0;
  }
  private facePlayer(w: World) {
    const e = this.player(w), p = this.place.pos;
    this.turnTo(p[0] - e[0], p[2] - e[2]);
  }
  /** The home point minus the home direction · k. */
  private faceHome(k: number) {
    const p = this.place.pos;
    this.turnTo(f32(this.home[0] - this.dir[0] * k) - p[0], f32(this.home[2] - this.dir[2] * k) - p[2]);
  }
  /** FUN_00468ea0: keep `p` at least m inside the edge a → b (x / z); false when it moved it. */
  private keepIn(a: [number, number], b: [number, number], m: number): boolean {
    const p = this.place.pos;
    const dx = p[0] - a[0], dz = p[2] - a[1], ex = b[0] - a[0], ez = b[1] - a[1];
    const t = (ex * dx + ez * dz) / (ex * ex + ez * ez);
    const fx = t * ex - dx, fz = t * ez - dz;
    const d = Math.hypot(fx, fz);
    if (d === 0) {
      if (m === 0) return true;
      if (ez !== 0) p[0] = f32((ez / Math.abs(ez)) * m + p[0]);
      if (ex !== 0) p[2] = f32(p[2] - (ex / Math.abs(ex)) * m);
      return false;
    }
    let k: number;
    if (ez * dx - ex * dz >= 0) {
      if (m <= d) return true;
      k = d - m;
    } else k = d + m;
    p[0] = f32((k * fx) / d + p[0]);
    p[2] = f32((k * fz) / d + p[2]);
    return false;
  }
  /** The leap's start (states 9 / 12 / 14, sub 1 at frame 0x23): towards the player, scaled by rank. */
  private leapAt(w: World, k: number, scaleTable: boolean) {
    const e = this.player(w), p = this.place.pos;
    const d = f32(this.distPlayer(w) * k);
    const yaw = this.place.angles[1] * RAD;
    let vx = f32(Math.sin(yaw) * d), vz = f32(Math.cos(yaw) * d), g = G_JUMP;
    if (scaleTable) {
      const s = this.pe.f32(0x005b86e0 + this.rank * 4);
      [vx, vz, g] = [f32(s * vx), f32(s * vz), f32(s * g)];
    }
    void e;
    void p;
    this.vel = [vx, 4, vz];
    this.grav = g;
    w.sound?.(0x2a16a9);
  }
  private integrate() {
    if (this.bflags & 4) return;
    const p = this.place.pos;
    p[0] = f32(this.vel[0] + p[0]);
    p[1] = f32(this.vel[1] + p[1]);
    p[2] = f32(this.vel[2] + p[2]);
    this.vel[1] = f32(this.grav + this.vel[1]);
  }
  private repeatWords(w: World) {
    const last = w.words?.lastSetup;
    if (last) w.words!.setup(last[0], last[1]); // FUN_004b1990
  }
  private splash(w: World, at: Vec3, kind: number, scale: number, yaw = true) {
    const e = w.eye, p = at;
    const [, y] = lookAngles(e[0] - p[0], 0, e[2] - p[2]);
    w.addObject?.(new Splash(w, [...at], [0, yaw ? y : 0, 0], kind, scale));
  }
  private jointWorld(j: number): Vec3 {
    const m = this.rig.joints[j]?.matrix;
    return m ? [m[12]!, m[13]!, m[14]!] : [...this.place.pos];
  }

  /** Word flags 4: a finished word is a hit from player `p`. */
  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  // --- the frame -----------------------------------------------------------------------------------------------
  update(w: World) {
    this.takeHits(w);
    this.runState(w);
    if (this.dead) return;
    this.poseAndHead(w);
    if (!(this.bflags & 1)) {
      const [A, B, C, D] = this.corners as [[number, number], [number, number], [number, number], [number, number]];
      if (this.keepIn(A, B, 5)) this.keepIn(C, D, 5);
      this.keepIn(B, C, 10);
    }
    this.phaseChange(w);
    // FUN_00436f00(+0xc): the aim point (joint 1, + the aim height) — not while flag 0x10000
    const j = this.jointWorld(1);
    this.worldAnchor = j;
    this.anchor = transformPoint(w.view, j) as Vec3;
    if (!(this.flags & 0x10000)) {
      w.active++;
      w.aims?.push({ pos: [...this.place.pos], aim: [j[0], j[1] + this.aimH, j[2]], slot: -1 });
    }
    this.trackRank(w);
    if (w.camPath === this.cue[0] && w.camTime === this.cue[1]) this.dead = true;
    this.items = [...this.rig.draw(), ...this.rig.shadow(this.place.pos, this.flags)];
    // the two head models on joint 1 (FUN_00467d30's draw)
    const j1 = this.rig.joints[1]?.matrix;
    if (j1) this.items.push({ model: this.eye.cur, world: j1 }, { model: this.gate.cur, world: j1 });
    this.items.push(...this.rig.skinItems());
    this.flashes = impactFlashes(this.flashes, this.rig, w, this.items);
  }

  /** FUN_00467a20 / FUN_00467ad0. */
  private takeHits(w: World) {
    if (!(this.flags & 8)) return;
    this.flags = (this.flags & ~0xe) >>> 0;
    if (this.flags & 0x100) return;
    if (!(this.flags & 0x4000000)) {
      this.hp -= 30;
      this.hits++;
      w.sound?.(0x316a9);
      if (this.hp < 1) {
        w.bossBar = 0;
        this.flags = ((this.flags & ~0x2000) | 0x4000000) >>> 0;
        w.attackers--;
      } else {
        w.bossBar = this.hp / this.maxHp;
        if (this.hp <= this.maxHp * this.pe.f32(0x005b8628 + this.phase * 4)) this.flags = (this.flags | 0x100) >>> 0;
      }
    }
    this.flashes.push({ part: 1, frame: 0, scale: 2 }); // FUN_00411bc0(obj, 1, 2.0)
    if (this.flags & 0x4000000) this.flags = (this.flags | 0x100) >>> 0;
    if (this.flags & 0x40002000) return;
    const s = this.state, y = this.place.pos[1];
    const grounded = (s !== 0xc && s !== 0xe) || y <= this.floor(w);
    const lowEnough = s !== 9 || y <= this.floor(w) + 5;
    this.flags = ((this.flags & ~0x4000) | 0x40000000) >>> 0;
    this.saved = [this.state, this.sub];
    this.state = grounded && lowEnough ? 0x10 : 0x11;
    this.sub = 0;
    if (this.state === 0x10) this.aimH = 6;
    w.sound?.(0x1117a9);
  }

  /** FUN_00469030: the next phase at its hp threshold (only from states 5–7). */
  private phaseChange(w: World) {
    if (this.hp > this.maxHp * this.pe.f32(0x005b8628 + this.phase * 4)) return;
    if (!(this.state > 4 && this.state < 8)) return;
    const go = (state: number, phase: number) => {
      this.state = state;
      this.sub = 0;
      this.phase = phase;
    };
    if (this.phase === 0) {
      go(10, 1);
      w.words?.setup(0, 0x15e);
    } else if (this.phase === 3) {
      go(6, 4);
      this.bflags |= 1;
      w.words?.setup(0, 0x15e);
      this.t9c = 1;
    } else if (this.phase === 5) {
      go(6, 6);
      this.bflags |= 1;
      this.t9c = 1;
    } else if (this.phase === 6) {
      go(6, 7);
      this.bflags |= 1;
      this.t9c = 1;
      this.wordFlags &= ~0x40;
    } else if (this.phase === 8) {
      go(6, 9);
      this.t9c = 0;
      w.words?.setup(0, 500);
    }
  }

  /** FUN_00469210: +1 per hit word, −3 per life lost (one player: the one playing's; two: each player's); 0–15. */
  private trackRank(w: World) {
    if (this.hits > 0) {
      this.rank++;
      this.hits = 0;
    }
    for (const q of playerCount(w) === 1 ? [Math.max(0, playersIn(w))] : [0, 1]) {
      const lives = w.players?.[q]?.lives ?? 0;
      const seen = q === 0 ? this.livesSeen : this.livesSeen2;
      if (lives === seen) continue;
      if (lives < seen) {
        this.rank -= 3;
        this.hits = 0;
      }
      if (q === 0) this.livesSeen = lives;
      else this.livesSeen2 = lives;
    }
    this.rank = Math.max(0, Math.min(15, this.rank));
  }

  /** The legs' turns (own block +0x64 … +0x78): right, left. */
  private readonly bend = [{ hip: 0, yaw: 0, knee: 0 }, { hip: 0, yaw: 0, knee: 0 }];

  /** FUN_00467d30: the feet's weights by the motion's frame, and the legs bent to the ground. */
  private legs(w: World) {
    const J = this.rig.joints, SIDES = [[13, 14, 15], [10, 11, 12]] as const;
    if (SIDES.some((s) => s.some((j) => !J[j]))) return;
    const soles = SIDES.map(([, , foot]) => transformPoint(J[foot]!.matrix, [0, f32(-1.25), 0]) as Vec3);
    if (!(this.bflags & 2)) {
      let mode = 0;
      if (this.pe) {
        // @005b82e0[entry]: the motion, then (frame, mode) pairs, the last frame −1
        let a = this.pe.u32(0x005b82e0 + this.entry * 4) + 2;
        while (this.pe.i16(a) !== -1 && this.rig.frame > this.pe.i16(a)) a += 4;
        mode = this.pe.i16(a + 2);
      }
      const [r, l] = WEIGHTS[mode] ?? [0, 0];
      const at = (s: number, z: number) => transformPoint(J[SIDES[s]![2]]!.matrix, [0, f32(-1.25), z]) as Vec3;
      w.footWeights = [{ weight: r, at: at(0, 2.5) }, { weight: l, at: at(1, 2.5) }, { weight: r, at: at(0, -2.5) }, { weight: l, at: at(1, -2.5) }];
    }
    const weight = [w.footWeights?.[0]?.weight ?? 0, w.footWeights?.[1]?.weight ?? 0];
    const knee0 = SIDES.map(([thigh, shin]) => {
      const v = transformDir(invert(J[thigh]!.matrix), transformDir(J[shin]!.matrix, [0, 1, 0]));
      return toAngle(Math.atan2(v[2]!, v[1]!));
    });
    const want = [{ hip: 0, yaw: 0, knee: 0 }, { hip: 0, yaw: 0, knee: 0 }];
    let dy = 0;
    if (!(this.flags & 0x20000) && !(this.rig.flags & 1)) {
      const ground = soles.map((s) => this.floor(w, s));
      const p = this.place.pos;
      if (weight[0] !== 0) dy = ground[0]! - soles[0]![1];
      else if (weight[1] !== 0) dy = ground[1]! - soles[1]![1];
      else dy = this.floor(w) - p[1];
      dy = Number.isFinite(dy) ? f32(Math.max(f32(-0.3), Math.min(f32(0.3), dy))) : 0;
      p[1] = f32(p[1] + dy);
      SIDES.forEach(([thigh, , foot], s) => {
        if (!Number.isFinite(ground[s]!) || (weight[s] === 0 && dy + soles[s]![1] >= ground[s]!)) return;
        // where the ankle has to be, seen from the thigh
        const f = J[foot]!.matrix.slice() as Mat4;
        [f[12], f[13], f[14]] = [soles[s]![0], ground[s]!, soles[s]![2]];
        const ankle = transformPoint(f, [0, f32(1.25), 0]);
        const hip = J[thigh]!.matrix.slice() as Mat4;
        hip[13] = hip[13]! + dy;
        let v = transformPoint(invert(hip), ankle);
        const yaw = Math.abs(v[0]!) < 1 || Math.abs(v[2]!) < 1 ? 0 : toAngle(Math.atan2(-v[0]!, -v[2]!));
        v = transformPoint(invert(rotateYLocal(hip, yaw)), ankle);
        const d2 = v[1]! * v[1]! + v[2]! * v[2]!;
        want[s] = {
          yaw,
          hip: toAngle(Math.atan2(-v[2]!, -v[1]!)) - corner(SHIN * SHIN, d2, THIGH * THIGH, Math.sqrt(d2), THIGH),
          knee: 0x8000 - knee0[s]! - corner(d2, SHIN * SHIN, THIGH * THIGH, SHIN, THIGH),
        };
      });
    }
    if (dy !== 0) for (const j of J) if (j) j.matrix = mul(j.matrix, translateLocal(identity(), 0, dy, 0));
    SIDES.forEach(([thigh, shin, foot], s) => {
      const b = this.bend[s]!;
      for (const k of ['hip', 'yaw', 'knee'] as const) b[k] += Math.trunc((((want[s]![k] - b[k]) << 16) >> 16) / 2); // FUN_00468e60
      const a = rotateXLocal(rotateYLocal(J[thigh]!.matrix, b.yaw), b.hip);
      const c = rotateXLocal(translateLocal(a, 0, -THIGH, 0), b.knee + knee0[s]!);
      const e = transformPoint(c, [0, -SHIN, 0]);
      const f = J[foot]!.matrix.slice() as Mat4;
      [f[12], f[13], f[14]] = [e[0], e[1], e[2]];
      [J[thigh]!.matrix, J[shin]!.matrix, J[foot]!.matrix] = [a, c, f];
    });
  }

  /** FUN_00467d30: the pose, the motion counter, the head models and the word gate. */
  private poseAndHead(w: World) {
    this.rig.pose(this.place);
    this.legs(w);
    if (!(this.flags & 0x4000)) this.rig.counter++;
    const e = this.eye;
    if (e.wait !== 0) e.wait--;
    else {
      e.cur = Math.trunc(e.cur + e.speed);
      if (e.speed > 0 && e.cur >= e.max) {
        e.cur = e.max;
        e.wait = Math.trunc(30 / e.speed);
        e.speed = -e.speed;
      } else if (e.speed < 0 && e.cur <= e.min) {
        e.cur = e.min;
        e.speed = -e.speed;
        e.wait = Math.trunc(30 / e.speed);
      }
    }
    const g = this.gate, pe = this.pe, r = w.words?.effectiveRank ?? 0;
    if (g.wait !== 0) g.wait = (g.wait - 1) & 0xffff;
    else {
      g.cur = Math.trunc(g.cur + g.speed);
      if (g.cur >= g.max) {
        this.wordFlags &= ~0x10000; // open: the word can be typed
        g.cur = g.max;
        g.wait = pe.i16(0x005b8498 + (g.n + r * 10) * 2) & 0xffff;
        g.speed = pe.f32(0x005b84a8 + r * 20);
      } else if (g.cur <= g.min) {
        this.wordFlags |= 0x10000; // closed
        g.cur = g.min;
        g.wait = pe.i16(0x005b849e + (g.n + r * 10) * 2) & 0xffff;
        g.speed = pe.f32(0x005b84a4 + r * 20);
        if (++g.n >= 3) g.n = 2;
      }
    }
  }

  private runState(w: World) {
    switch (this.state) {
      case 0:
      case 3:
        return this.intro0(w);
      case 1:
      case 4:
        return this.intro1(w);
      case 2:
        return this.intro2(w);
      case 5:
        return this.approach(w);
      case 6:
        return this.backOff(w);
      case 7:
        return this.roar(w);
      case 8:
        return this.strike(w);
      case 9:
      case 12:
        return this.leap(w, this.state === 9 ? 0x17 : -1);
      case 10:
        return this.scroll(w);
      case 11:
        return this.retreat(w);
      case 13:
        return this.fromSide(w);
      case 14:
        return this.leapFromSide(w);
      case 15:
        return this.cameraScene(w);
      case 16:
        return this.flinch(w);
      case 17:
        return this.knocked(w);
      case 18:
      case 19:
      case 20:
        return this.death(w, this.state);
    }
  }

  /** The intros' end (FUN_00469380 / FUN_004695d0 / FUN_00469860, sub 4 / 5): the letterbox slides away → approach. */
  private introEnd(w: World, flag10 = true) {
    if (this.rig.counter === 0x4b) w.sound?.(0x17a9);
    if (w.hud?.mode === 1) {
      this.state = 5;
      this.sub = 0;
      this.home = [...this.place.pos];
      this.flags = (this.flags & ~0x8000) >>> 0;
      this.bflags &= ~1;
      if (flag10) w.flags[10] = 1; // DAT_00a396ca
      w.addObject?.(new LifeBar(320, 35)); // FUN_00423ca0(320, 35)
      if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = true; // Boss mode: DAT_00a3e7aa = 1, the clock starts
      w.bossBar = this.hp / this.maxHp;
    }
  }

  /** State 0 / 3 (FUN_00469380): G's file @005b8650; out of the water. */
  private intro0(w: World) {
    switch (this.sub) {
      case 0:
        this.bossFile = new BossFile(this.pe, 0x005b8650);
        w.addObject?.(this.bossFile);
        this.phase = 0;
        if (this.state === 3) {
          this.playEntry(0xe, 0, 0);
          this.rig.play(this.motionOf(0xe));
          w.flags[9] = 1;
          this.flags = (this.flags & ~0x20000) >>> 0;
          w.sound?.(0xc16a9);
          this.sub = 3;
        } else {
          this.entry = 0x13;
          this.rig.play(this.motionOf(0x13));
          this.sub = 1;
        }
        break;
      case 1:
        if (this.rig.frame === 0x1e) {
          this.flags = (this.flags & ~0x20000) >>> 0;
          w.sound?.(0xc16a9);
          this.sub = 2;
        }
        break;
      case 2:
        if (this.rig.frame === this.frames(w)) {
          this.playEntry(0xe);
          w.flags[9] = 1;
          this.sub = 3;
        }
        break;
      case 3:
        if (this.rig.frame === 0x37) w.sound?.(0x417a9);
        else if (this.rig.frame === 0x5a) {
          this.playEntry(0xf);
          this.sub = 4;
        }
        this.introEnd(w);
        break;
      case 4:
        this.introEnd(w);
        break;
    }
    if (this.eye.cur === this.eye.min && this.eye.wait === 0) w.sound?.(0x3516a9);
  }

  /** State 1 / 4 (FUN_004695d0): G's file @005b8690; it waits for flag 0x5f, then rises. */
  private intro1(w: World) {
    switch (this.sub) {
      case 0:
        this.bossFile = new BossFile(this.pe, 0x005b8690);
        w.addObject?.(this.bossFile);
        this.phase = 3;
        if (this.state === 4) {
          this.rig.play(0x28);
          w.flags[9] = 1;
          w.sound?.(0x417a9);
          this.sub = 4;
        } else {
          this.rig.play(0x22);
          this.flags = (this.flags | 0x8c000) >>> 0;
          this.sub = 1;
        }
        break;
      case 1:
        if (w.flags[0x5f]) {
          // DAT_00a3971f
          this.t9c = 0x1e;
          this.sub = 2;
        }
        break;
      case 2:
        if (this.t9c-- === 0) {
          this.flags = (this.flags & ~0xc000) >>> 0;
          this.sub = 3;
        }
        break;
      case 3:
        if (this.rig.frame === this.frames(w)) {
          this.rig.blendTo(0x28, 0, 10);
          this.flags = (this.flags & ~0x80000) >>> 0;
          w.flags[9] = 1;
          w.sound?.(0x417a9);
          this.sub = 4;
        }
        break;
      case 4:
        if (this.rig.frame === 0x37) w.sound?.(0x417a9);
        else if (this.rig.frame === 0x5a) {
          this.rig.blendTo(0x29, 0, 10);
          this.sub = 5;
        }
        this.introEnd(w);
        break;
      case 5:
        this.introEnd(w);
        break;
    }
    this.headCry(w);
  }

  /** The heads' cry in the later intros: each time their cycle starts again. */
  private headCry(w: World) {
    if (this.sub > 2 && this.eye.cur === this.eye.min && this.eye.wait === 1) w.sound?.(0x3516a9);
  }

  /** State 2 (FUN_00469860): waits for flag 0xb, then rises (phase 8). */
  private intro2(w: World) {
    switch (this.sub) {
      case 0:
        this.rig.play(0x22);
        this.flags = (this.flags | 0x8c000) >>> 0;
        this.phase = 8;
        this.sub = 1;
      // falls through
      case 1:
        if (w.flags[0xb]) {
          this.t9c = 0x1e;
          this.sub = 2;
        }
        break;
      case 2:
        if (this.t9c-- === 0) {
          this.flags = (this.flags & ~0xc000) >>> 0;
          this.sub = 3;
        }
        break;
      case 3:
        if (this.rig.frame === this.frames(w)) {
          this.rig.blendTo(0x28, 0, 10);
          this.flags = (this.flags & ~0x80000) >>> 0;
          w.sound?.(0x417a9);
          this.sub = 4;
        }
        break;
      case 4:
        if (this.rig.frame === 0x37) w.sound?.(0x417a9);
        else if (this.rig.frame === 0x5a) {
          this.rig.blendTo(0x29, 0, 10);
          this.sub = 5;
        }
        this.introEnd(w, false);
        break;
      case 5:
        this.introEnd(w, false);
        break;
    }
    this.headCry(w);
  }

  /** The attack choice by phase and distance (states 5 sub 2 / 4). */
  private attackChoice(w: World): number | undefined {
    const ph = this.phase, d = this.distPlayer(w);
    if (ph === 0 || ph === 3 || ph === 8) return d < 55 ? 8 : undefined;
    if (d >= 135) return undefined;
    const e = this.player(w), p = this.place.pos;
    const a = Math.abs(this.relAngle(p[0] - e[0], p[2] - e[2]));
    if (a >= 0x2000) return undefined;
    return ph === 2 || ph === 9 ? 9 : ph >= 5 && ph <= 7 ? 12 : undefined;
  }

  /** State 5 (FUN_00469a90): approach. */
  private approach(w: World) {
    const pe = this.pe;
    const gait = () => {
      if (this.chance < ((pe.u8(0x005b86d0 + this.rank) << 24) >> 24)) {
        if ((pe.f32(0x005b8628 + this.phase * 4) + 1) * this.maxHp * 0.5 < this.hp) return 2;
        const r = this.rank;
        return r === 15 ? 4 : r === 0 ? 0 : r < 3 ? 3 : 5;
      }
      return 5;
    };
    switch (this.sub) {
      case 0:
        this.chance = w.rand() % 100;
        this.gate.n = 0;
        if (this.gate.cur === this.gate.max) this.gate.wait = pe.i16(0x005b8498 + (this.rank * 10) * 2) & 0xffff;
        if (this.phase === 0 || this.phase === 3 || this.phase === 8) this.wordFlags &= ~0x400;
        this.sub = 1;
      // falls through
      case 1:
        this.playEntry(gait());
        this.sub = 2;
      // falls through
      case 2: {
        this.facePlayer(w);
        const p = this.place.pos;
        void p;
        const choice = this.attackChoice(w);
        if (choice !== undefined) {
          this.playEntry(choice === 8 ? 0x1a : 0x19);
          this.sub = 3;
        }
        break;
      }
      case 3: {
        const d: Vec3 = [this.home[0] - this.place.pos[0], this.home[1] - this.place.pos[1], this.home[2] - this.place.pos[2]];
        const [ax, ay, az] = this.place.angles;
        const local = transformDir(rotateXLocal(rotateZLocal(rotateYLocal(identity(), -ay), -az), ax), d);
        if (local[2]! >= 3) {
          // FUN_0040a220 towards (home.x, home.z − dir.z · 50)
          const p = this.place.pos;
          this.turnTo(this.home[0] - p[0], f32(this.home[2] - this.dir[2] * 50) - p[2]);
          return;
        }
        if ((this.phase === 0 || this.phase === 3 || this.phase === 8) && this.gate.wait >= 0 && this.gate.wait < 0x8000) {
          this.rig.counter = 0;
          this.sub = 1;
          return;
        }
        this.playEntry(this.chance < ((pe.u8(0x005b86d0 + this.rank) << 24) >> 24) ? 2 : 5);
        this.sub = 4;
        return;
      }
      case 4: {
        this.facePlayer(w);
        const choice = this.attackChoice(w);
        if (choice !== undefined) {
          this.state = choice === 8 ? 8 : choice;
          this.sub = 0;
          this.victim = livesWeightedVictim(w); // FUN_0040a270
        }
        break;
      }
    }
  }

  /** State 6 (FUN_0046a2f0): back off to its home point (0) or towards an edge (1). */
  private backOff(w: World) {
    if (this.sub === 0) {
      const ph = this.phase;
      this.playEntry([2, 4, 5, 6, 7, 9].includes(ph) ? 0x19 : 0x1a);
      this.sub = 1;
    } else if (this.sub !== 1) return;
    if (this.t9c === 0) {
      const p = this.place.pos;
      const d: Vec3 = [this.home[0] - p[0], this.home[1] - p[1], this.home[2] - p[2]];
      const [ax, ay, az] = this.place.angles;
      const local = transformDir(rotateXLocal(rotateZLocal(rotateYLocal(identity(), -ay), -az), ax), d);
      if (local[2]! < 5) {
        this.state = 7;
        this.sub = 0;
        this.roars = 2;
        return;
      }
      this.faceHome(50);
    } else if (this.t9c === 1) {
      const [, B, C] = this.corners as [[number, number], [number, number], [number, number], [number, number]];
      if (!this.keepIn(B, C, 10)) {
        this.state = 0xf;
        this.sub = 0;
        return;
      }
      this.faceHome(50);
    }
  }

  /** State 7 (FUN_0046a520): roar (sound 0xd17a9) a number of times, then approach. */
  private roar(w: World) {
    if (this.sub === 0) {
      this.playEntry(8);
      this.roars--;
      w.sound?.(0xd17a9);
      this.sub = 1;
    } else if (this.sub !== 1) return;
    if (this.lastFrame(w)) {
      if (this.roars === 0) {
        this.state = 5;
        this.sub = 0;
        return;
      }
      w.sound?.(0xd17a9);
      this.roars--;
    }
  }

  /** State 8 (FUN_0046a5d0): strike (a hit at frame 0x3c), then back off. */
  private strike(w: World) {
    if (this.sub === 0) {
      this.playEntry(0x15);
      this.flags = (this.flags & ~0x100) >>> 0;
      this.sub = 1;
    } else if (this.sub !== 1) return;
    const f = this.rig.frame;
    if (f > 0x1d && f < 0x38) this.place.angles[1] = (this.place.angles[1] - 0xc) | 0;
    if (f === 0x3c) {
      w.hitPlayer(this.victim, 1, 6); // FUN_004846d0(p, 1, 6)
      this.flags = (this.flags & ~0x2000) >>> 0;
      this.repeatWords(w);
      return;
    }
    if (this.lastFrame(w)) {
      this.state = 6;
      this.sub = 0;
      this.t9c = 0;
      this.flags = (this.flags & 0xefffdfff) >>> 0;
    }
    if (f > 0x37) {
      if (this.gate.cur === this.gate.min) {
        this.gate.wait = 1;
        this.wordFlags |= 0x400;
        return;
      }
      this.gate.wait = 0;
    }
    this.wordFlags |= 0x400;
  }

  /** State 9 / 12 (FUN_0046a750 / FUN_0046b030): leap at the player; a hit on landing. */
  private leap(w: World, entry: number) {
    switch (this.sub) {
      case 0:
        if (entry >= 0) this.playEntry(entry);
        else this.rig.blendTo(0x35, 0, 10);
        this.flags = ((this.flags & ~0x2100) | 0x10000000) >>> 0;
        this.vel = [0, 0, 0];
        this.grav = 0;
        this.repeatWords(w);
        this.sub = 1;
      // falls through
      case 1:
        this.facePlayer(w);
        if (this.rig.frame === 0x23) {
          const k = this.phase === 9 && this.state === 9 ? this.pe.f32(0x004f81a0) : this.pe.f32(0x004de454);
          this.leapAt(w, k, true);
          this.sub = 2;
          this.wordFlags &= ~0x400;
        }
        break;
      case 2:
        if (this.rig.frame === 0x41) this.flags = (this.flags | 0x4000) >>> 0;
        if (this.vel[1] < 0) {
          this.flags = (this.flags & ~0x4000) >>> 0;
          this.sub = 3;
        }
        if (this.gate.cur === this.gate.max) this.gate.wait = 1;
        break;
      case 3:
        if (this.rig.frame === 0x55) this.flags = (this.flags | 0x4000) >>> 0;
        if (this.place.pos[1] < this.floor(w) + 22) {
          w.hitPlayer(this.victim, 1, 6);
          this.vel = [f32(this.vel[0] * 0.1), f32(this.vel[1] * 0.1), f32(this.vel[2] * 0.1)];
          this.grav = 0;
          this.t9c = 10;
          this.wordFlags |= 0x400;
          this.repeatWords(w);
          this.sub = 4;
        }
        if (this.gate.cur === this.gate.max) this.gate.wait = 1;
        break;
      case 4:
        if (this.t9c-- === 0) {
          this.flags = (this.flags & ~0x4000) >>> 0;
          this.vel = [f32(this.vel[0] * -2.5), 0.1, f32(this.vel[2] * -2.5)];
          this.grav = G_JUMP;
          this.sub = 5;
        }
        break;
      case 5:
        if (this.place.pos[1] < this.floor(w)) {
          this.vel = [0, 0, 0];
          this.grav = 0;
          this.place.pos[1] = this.floor(w);
        }
        if (this.lastFrame(w)) {
          this.state = 6;
          this.sub = 0;
          this.t9c = 0;
          this.flags = (this.flags & 0xefffdfff) >>> 0;
        }
        break;
    }
    this.integrate();
  }

  /** State 10 (FUN_0046ac50): the boss scroll (0xbe0), then approach in phase 2. */
  private scroll(w: World) {
    if (this.sub === 0) {
      this.playEntry(8);
      w.bossCard = w.gameMode === 4 ? 0xb4 : 0; // FUN_00425150 (Boss mode: no card)
      w.bossCardBase = 0xbe0;
      this.sub = 1;
      return;
    }
    if (this.sub === 1) {
      // FUN_00425330(0xbe0, 0): one step of the scroll; done after 0xb4 frames
      const i = (w.bossCard ?? 0) + 1;
      w.bossCard = i;
      if (i > 0xb3) {
        w.bossCard = undefined;
        this.playEntry(0xc);
        this.state = 5;
        this.sub = 0;
        this.phase = 2;
        this.flags = (this.flags | 0x10000000) >>> 0;
      }
    }
  }

  /** State 11 (FUN_0046ad00): the phase change scene — it walks off to (270 / 190, −2150) behind the camera paths. */
  private retreat(w: World) {
    w.bossScroll = this.sub > 2 && this.sub < 0xb ? 0xbe0 : undefined; // the same scroll again, without the dimming (FUN_00493d60)
    switch (this.sub) {
      case 0:
        this.wordFlags |= 0x400;
        this.repeatWords(w);
        this.rig.blendTo(0x25, 0, 10);
        this.flags = (this.flags & ~0x4000) >>> 0;
        this.t9c = 3;
        this.tac = 0;
        this.sub = 1;
        return;
      case 1:
        if (w.fightCamAimed || w.fightCamDone) {
          w.flags[0xb] = 1;
          this.sub = 2;
        }
        return;
      case 2:
        if (w.camPath === 0x7a && w.camTime === 0x5f) {
          this.flags = (this.flags & ~0x10100) >>> 0;
          this.sub = 7;
        }
        return;
      case 3:
      case 4:
      case 5:
      case 6:
      case 7:
        this.rig.blendTo(0x25, 0, 10);
        this.sub = 8;
      // falls through
      case 8:
        if (this.tac !== 0) {
          this.rank = Math.min(15, this.rank + 1);
          this.tac = 0;
        }
        this.rig.blendTo(0x2c, 0, 10);
        this.sub = 9;
        this.t9c = w.rand() & 1;
        this.flags = (this.flags | 0x100) >>> 0;
        return;
      case 9: {
        const target: Vec3 = [this.t9c === 0 ? 190 : 270, this.place.pos[1], -2150];
        const p = this.place.pos;
        const d: Vec3 = [target[0] - p[0], 0, target[2] - p[2]];
        const [ax, ay, az] = this.place.angles;
        const local = transformDir(rotateXLocal(rotateZLocal(rotateYLocal(identity(), -ay), -az), -ax), d);
        if (local[2]! <= 0) {
          this.turnTo(p[0] - target[0], p[2] - target[2]);
          return;
        }
        this.flags = (this.flags | 0x10000) >>> 0;
        this.sub = 10;
        return;
      }
      case 10:
        if (w.fightCamAimed || w.fightCamDone) {
          w.flags[0xc] = 1;
          this.sub = 11;
        }
        return;
      case 11:
        if (w.camPath === 0x7b && w.camTime === 100) {
          this.state = 0xd;
          this.sub = 0;
          this.phase = 5;
          this.wordFlags &= ~0x400;
        }
        return;
    }
  }

  /** State 13 (FUN_0046b500): back in from the side (motion 0x3a / 0x3b by +0x9c), then approach. */
  private fromSide(w: World) {
    if (this.sub === 0) {
      this.wordFlags |= 0x400;
      const mid = f32((this.corners[1]![0] + this.corners[2]![0]) * 0.5);
      if (this.t9c === 0) {
        this.rig.play(0x3a);
        this.place.pos[0] = f32(mid - 95);
      } else {
        this.rig.play(0x3b);
        this.place.pos[0] = f32(mid + 95);
      }
      this.place.angles[1] = toAngle(Math.atan2(-this.dir[0], -this.dir[2]));
      this.place.pos[2] = this.home[2];
      this.place.pos[1] = this.floor(w);
      this.flags = (this.flags & 0xfff7bfff) >>> 0;
      this.sub = 1;
    } else if (this.sub === 1) {
      if (this.lastFrame(w)) {
        this.state = 5;
        this.sub = 0;
        this.flags = (this.flags & 0xffffdeff) >>> 0;
        this.bflags &= ~1;
        return;
      }
      if (this.rig.frame === 10) {
        this.flags = (this.flags & ~0x10000) >>> 0;
        this.splash(w, [...this.place.pos], 0, 4.5);
      }
    }
  }

  /** State 14 (FUN_0046b6d0): leap in from the side. */
  private leapFromSide(w: World) {
    switch (this.sub) {
      case 0: {
        const mid = f32((this.corners[1]![0] + this.corners[2]![0]) * 0.5);
        this.place.pos[0] = this.t9c === 0 ? f32(mid - 60) : f32(mid + 60);
        this.rig.blendTo(0x35, 0x23, 0);
        this.place.pos[2] = this.home[2];
        this.place.pos[1] = this.floor(w);
        const e = this.player(w), p = this.place.pos;
        this.place.angles[1] = toAngle(Math.atan2(p[0] - e[0], p[2] - e[2]));
        const d = f32(this.distPlayer(w) * this.pe.f32(0x004de454));
        const yaw = this.place.angles[1] * RAD;
        const k = f32(0.7);
        this.vel = [f32(Math.sin(yaw) * d * k), 4, f32(Math.cos(yaw) * d * k)];
        this.grav = f32(G_JUMP * k);
        this.flags = ((this.flags & 0xfff7bfff) | 0x10000000) >>> 0;
        this.sub = 1;
        break;
      }
      case 1: {
        const f = this.rig.frame;
        if (f === 0x41) this.flags = (this.flags | 0x4000) >>> 0;
        else if (f === 0x28) this.splash(w, [...this.place.pos], 0, 4.5);
        else if (f === 0x2d) {
          w.say?.(this.t9c === 0 ? 0x56 : 0x55);
          this.flags = (this.flags & ~0x10000) >>> 0;
        }
        if (this.vel[1] < 0) {
          this.flags = (this.flags & 0xffff9eff) >>> 0;
          this.wordFlags &= ~0x400;
          this.sub = 2;
        }
        break;
      }
      case 2:
        if (this.gate.wait === 0 && this.gate.cur === this.gate.min) {
          this.bflags &= ~1;
          this.sub = 3;
        }
      // falls through
      case 3:
        if (this.rig.frame === 0x55) this.flags = (this.flags | 0x4000) >>> 0;
        if (this.place.pos[1] < this.floor(w) + 22) {
          w.hitPlayer(this.victim, 1, 6);
          this.vel = [f32(this.vel[0] * 0.1), f32(this.vel[1] * 0.1), f32(this.vel[2] * 0.1)];
          this.grav = 0;
          this.t9c = 10;
          this.wordFlags = ((this.wordFlags & ~0x40) | 0x400) >>> 0;
          this.repeatWords(w);
          this.sub = 4;
        }
        break;
      case 4:
        if (this.t9c-- === 0) {
          this.flags = (this.flags & ~0x4000) >>> 0;
          this.vel = [f32(this.vel[0] * -2.5), 0.1, f32(this.vel[2] * -2.5)];
          this.grav = G_JUMP;
          this.sub = 5;
        }
        break;
      case 5:
        if (this.place.pos[1] < this.floor(w)) {
          this.vel = [0, 0, 0];
          this.grav = 0;
          this.place.pos[1] = this.floor(w);
        }
        if (this.lastFrame(w)) {
          this.state = 6;
          this.sub = 0;
          this.t9c = 0;
          this.flags = (this.flags & ~0x10000000) >>> 0;
        }
        break;
    }
    this.integrate();
  }

  /** State 15 (FUN_0046bd10): it dives; the camera follows path 0x7c / 0x7d for 0xa1 frames; then 14. */
  private cameraScene(w: World) {
    switch (this.sub) {
      case 0:
        this.rig.blendTo(0x26, 0, 10);
        w.sound?.(0x2a16a9);
        this.sub = 1;
        return;
      case 1:
        if (this.lastFrame(w)) {
          this.ta4 = 10;
          this.flags = (this.flags | 0x14000) >>> 0;
          this.sub = 2;
          return;
        }
        if (this.rig.frame === 10) this.flags = (this.flags | 0x80000) >>> 0;
        return;
      case 2:
        if (this.ta4-- === 0) {
          const p = this.place.pos;
          p[1] = this.water(w);
          p[0] = f32(p[0] - this.dir[0] * 40);
          p[2] = f32(p[2] - this.dir[2] * 40);
          this.splash(w, [...p], 0, 8);
          this.ta4 = 0x14;
          this.sub = 3;
        }
        return;
      case 3:
        if (this.ta4-- === 0) {
          if (this.phase === 4) {
            this.state = 0xb;
            this.sub = 0;
            return;
          }
          this.sub = 4;
        }
        return;
      case 4:
        if (w.fightCamAimed || w.fightCamDone) {
          if (this.phase === 6) w.flags[0xd] = 1;
          else if (this.phase === 7) w.flags[0xf] = 1;
          this.t9c = (w.rand() & 1) === 0 ? 0x7d : 0x7c;
          this.ta0 = 0;
          this.sub = 5;
        }
        return;
      case 5:
        if (this.ta0 === 0xa1) {
          w.cameraOverride = undefined;
          if (this.phase === 6) w.flags[0xe] = 1;
          else if (this.phase === 7) w.flags[0x10] = 1;
          this.dropWord = true; // FUN_004b3cb0
          this.wordFlags |= 0x40;
          this.t9c = w.rand() & 1;
          this.state = 0xe;
          this.sub = 0;
          this.victim = livesWeightedVictim(w); // FUN_0040a270
          return;
        }
        // FUN_0040e8b0: the camera on path 0x7c / 0x7d at time +0xa0
        {
          const s = w.sampleCamera?.(this.t9c, this.ta0);
          if (s) w.cameraOverride = { eye: [s.eye[0]!, s.eye[1]!, s.eye[2]!], target: [s.target[0]!, s.target[1]!, s.target[2]!] };
        }
        this.ta0++;
        return;
    }
  }

  /** State 16 (FUN_0046c040): flinch, then back to the saved state. */
  private flinch(w: World) {
    if (this.sub === 0) {
      this.wordFlags |= 0x400;
      if (this.saved[0] === 0xb) this.rig.blendTo(0x2b, 0, 10);
      else {
        this.playEntry(10);
        if (this.flags & 0x20000) this.place.pos[1] = this.floor(w);
      }
      this.gate.speed = -1;
      this.gate.wait = 0;
      this.sub = 1;
    } else if (this.sub !== 1) return;
    this.faceHome(100);
    if (this.lastFrame(w)) {
      const s = this.saved[0]!;
      if (s === 7) {
        this.state = 5;
        this.roars = 0;
        this.sub = 0;
      } else if (s === 8 || s === 9 || s === 0xc || s === 0xe) {
        this.state = 6;
        this.sub = 0;
        this.t9c = 0;
      } else if (s === 10 || s === 0xb) {
        this.state = s;
        this.sub = this.saved[1]! - 1;
      } else {
        this.state = s;
        this.sub = 0;
      }
      this.flags = (this.flags & ~0x40000000) >>> 0;
      this.gate.wait = ((w.rand() % 7) + 4) * 5;
      this.repeatWords(w);
      return;
    }
    if (this.rig.frame === 0x14 && this.flags & 0x4000000) this.toDeath(w);
    else if (this.gate.cur === this.gate.min) this.gate.wait = 0xffff;
  }

  /** The death by phase (flags 0x11 / 0x1f). */
  private toDeath(w: World) {
    if (this.phase === 2) {
      this.state = 0x12;
      w.flags[0x11] = 1;
    } else if (this.phase === 7) {
      this.state = 0x13;
      w.flags[0x11] = 1;
    } else if (this.phase === 9) {
      this.state = 0x14;
      w.flags[0x1f] = 1;
    }
    this.sub = 0;
  }

  /** State 17 (FUN_0046c2a0): knocked down out of the air. */
  private knocked(w: World) {
    const restart = (entry: number) => {
      this.ta0 = 10;
      this.t9c = 10;
      this.entry = entry;
      this.t9c--;
      this.rig.blendTo(this.motionOf(entry), this.ta0 - this.t9c, this.t9c + 1);
    };
    switch (this.sub) {
      case 0: {
        this.bflags &= ~1;
        this.wordFlags |= 0x400;
        restart(0x14);
        const e = this.player(w), p = this.place.pos;
        const pitch = toAngle(Math.atan2(p[1] - e[1], Math.hypot(p[0] - e[0], p[2] - e[2])));
        const yaw = toAngle(Math.atan2(p[0] - e[0], p[2] - e[2]));
        const c = Math.cos(pitch * RAD);
        if (this.phase === 2) {
          this.vel[0] = f32(c * this.dir[0] * -2.5);
          this.vel[2] = f32(c * this.dir[2] * -2.5);
        } else {
          this.vel[0] = f32(Math.sin(yaw * RAD) * c * 2.5);
          this.vel[2] = f32(Math.cos(yaw * RAD) * c * 2.5);
        }
        this.vel[1] = f32(Math.sin(pitch * RAD) * 2.5);
        this.grav = f32(-0.08166666);
        this.gate.speed = -1;
        this.gate.wait = 0;
        this.sub = 1;
        break;
      }
      case 1:
      case 2: {
        if (this.sub === 1) {
          if (this.t9c !== 0) {
            this.t9c--;
            this.rig.blendTo(this.motionOf(0x14), this.ta0 - this.t9c, this.t9c + 1);
          }
          if (this.gate.cur === this.gate.min) this.gate.wait = 0xffff;
          if (this.place.pos[1] < this.floor(w)) {
            this.vel = [f32(this.vel[0] * 0.1), 0, f32(this.vel[2] * 0.1)];
            this.grav = 0;
            this.place.pos[1] = this.floor(w);
            if (this.flags & 0x4000) {
              restart(0x10);
              this.flags = (this.flags & ~0x4000) >>> 0;
              w.sound?.(this.phase === 2 ? 0xc16a9 : 0x1d16a9);
              this.sub = 3;
              break;
            }
            this.sub = 2;
          }
        }
        if (this.lastFrame(w)) {
          if (this.sub === 1) this.flags = (this.flags | 0x4000) >>> 0;
          else {
            restart(0x10);
            w.sound?.(this.phase === 2 ? 0xc16a9 : 0x1d16a9);
            this.sub = 3;
          }
        }
        if (this.gate.cur === this.gate.min) this.gate.wait = 0xffff;
        break;
      }
      case 3:
        if (this.t9c !== 0) {
          this.t9c--;
          this.rig.blendTo(this.motionOf(0x1d), this.ta0 - this.t9c, this.t9c + 1);
        }
        if (this.rig.frame === this.frames(w)) {
          this.vel = [0, this.vel[1], 0];
          this.playEntry(0xd);
          this.sub = 4;
        }
        if (this.gate.cur === this.gate.min) this.gate.wait = 0xffff;
        break;
      case 4:
        if (this.lastFrame(w)) {
          this.state = 6;
          this.t9c = 0;
          this.sub = 0;
          this.flags = (this.flags & ~0x40000000) >>> 0;
          this.gate.wait = ((w.rand() % 7) + 4) * 5;
          this.repeatWords(w);
          break;
        }
        if (this.rig.frame === 0x3c && this.flags & 0x4000000) this.toDeath(w);
        break;
    }
    const p = this.place.pos;
    p[0] = f32(this.vel[0] + p[0]);
    p[1] = f32(this.vel[1] + p[1]);
    p[2] = f32(this.vel[2] + p[2]);
    this.vel[1] = f32(this.grav + this.vel[1]);
  }

  /**
   * States 18 / 19 / 20 (FUN_0046c8e0 / FUN_0046cdf0 / FUN_0046d410): the deaths — placed at the death spot, it walks
   * to the arena's edge, falls into the water (splashes), floats and bobs; the live-enemy count drops at the end.
   */
  private death(w: World, s: number) {
    const p = this.place.pos;
    switch (this.sub) {
      case 0:
        this.bflags |= 1;
        if (s === 0x12) {
          this.playEntry(0x1c);
          [p[0], p[1], p[2]] = [f32(-1338.2), -23, f32(-1931.1)];
          if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = false; // Boss mode: DAT_00a3e7aa = 0, the clock stops
          this.t9c = 0x78;
        } else if (s === 0x13) {
          if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = false; // DAT_00a3e7aa = 0: Boss mode's clock stops
          this.rig.blendTo(0x3c, 0, 0);
          [p[0], p[1], p[2]] = [f32(227.3), 23, f32(-2121.9)];
          this.vel = [0, 0, 0];
          this.grav = 0;
          this.t9c = 0x78;
          w.sound?.(0x1717a9);
        } else {
          this.rig.blendTo(0x3c, 0, 0);
          this.flags = (this.flags | 0x10000) >>> 0;
          [p[0], p[1], p[2]] = [f32(583.2), f32(-71.3), f32(-4979.7)];
          this.vel = [0, 0, 0];
          this.grav = 0;
          w.sound?.(0x1717a9);
        }
        this.place.angles = [0, 0x8000, 0];
        w.bossBar = undefined;
        this.sub = 1;
      // falls through
      case 1: {
        const [, B, C] = this.corners as [[number, number], [number, number], [number, number], [number, number]];
        if (!this.keepIn(B, C, 10)) {
          if (s === 0x12) this.playEntry(6);
          else this.rig.blendTo(0x1d, 0, 5);
          w.sound?.(0x1417a9);
          this.sub = 2;
        } else {
          const h = this.home;
          this.turnTo(f32(h[0] - this.dir[0] * 50) - p[0], f32(h[2] - this.dir[2] * 50) - p[2]);
        }
        break;
      }
      case 2:
        if (this.rig.frame === 0xf) this.flags = (this.flags | 0x80000) >>> 0;
        if (s !== 0x12 && this.rig.frame === 0x2d) {
          this.flags = (this.flags | 0x4000) >>> 0;
          const yaw = this.place.angles[1] * RAD;
          this.vel = [f32(Math.sin(yaw) * 0.7), -1, f32(Math.cos(yaw) * 0.7)];
          this.grav = f32(-0.08166666);
          if (s === 0x14) this.t9c = 0x1e;
          this.sub = 3;
        } else if (s === 0x12) {
          const j = this.jointWorld(1);
          if (j[1] <= this.water(w, j)) {
            this.flags = (this.flags | 0x20000) >>> 0;
            this.bflags |= 2;
            w.footWeights = undefined;
            this.splash(w, j, 0, 3);
            this.splash(w, j, 2, 3, false);
            this.sub = 3;
          }
        }
        break;
      case 3:
        if (s === 0x12) {
          if (this.rig.frame === this.frames(w)) this.floatOn(w);
        } else {
          this.integrate();
          if (s === 0x14) {
            if (--this.t9c === 0) {
              this.splash(w, this.jointWorld(2), 0, 8);
              this.t9c = 0x5a;
              this.sub = 4;
            }
          } else {
            const j = this.jointWorld(2);
            if (j[1] <= this.water(w)) {
              this.splash(w, j, 0, 8);
              this.splash(w, j, 2, 3, false);
              this.vel = [f32(this.vel[0] * 0.5), f32(this.vel[1] * 0.5), f32(this.vel[2] * 0.5)];
              this.grav = f32(0.013611111);
              this.flags = (this.flags & ~0x4000) >>> 0;
              this.sub = 4;
            }
          }
        }
        break;
      case 4:
        if (s === 0x14) {
          if (this.t9c > 0 && --this.t9c === 0) w.enemies--;
          return;
        }
        if (s === 0x12) this.bob(w, true);
        else {
          this.integrate();
          if (this.rig.frame === this.frames(w)) this.floatOn(w);
        }
        break;
      case 5:
        this.bob(w, s === 0x13);
        break;
      case 6:
      case 7:
        p[0] = f32(this.vel[0] + p[0]);
        p[2] = f32(this.vel[2] + p[2]);
        p[1] = this.water(w);
        this.t9c--;
        break;
    }
    if (s === 0x12 && this.t9c === 0) {
      this.flags = (this.flags | 0x10000) >>> 0;
      w.enemies--;
      this.t9c = -1;
    } else if (s === 0x13 && this.t9c < 0 && !(this.flags & 0x10000)) {
      this.flags = (this.flags | 0x10000) >>> 0;
      w.enemies = 0; // DAT_00a39546 = 0
    }
  }

  /** The motion 0x2e drift on the water (deaths, sub 3 → 4/5). */
  private floatOn(w: World) {
    this.entry = 0x12;
    this.rig.keepPlace(this.place, 0x2e);
    this.rig.blendTo(0x2e, 0, 10);
    this.vel = [f32(-0.03), 0, f32(-0.005)];
    this.grav = f32(0.0006805556);
    this.place.angles[1] = 0x4000;
    this.sub = this.state === 0x12 ? 4 : 5;
    void w;
  }

  /** The bobbing on the water (deaths sub 4 / 5): it lands, then bounces smaller until it rests. */
  private bob(w: World, first: boolean) {
    const p = this.place.pos;
    if (first && this.bounceStep === 0) {
      p[0] = f32(this.vel[0] + p[0]);
      p[2] = f32(this.vel[2] + p[2]);
      this.vel[1] = f32(this.grav + this.vel[1]);
      p[1] = f32(this.vel[1] + p[1]);
      if (this.water(w) <= p[1]) {
        this.bounce = 0;
        this.bounceStep = 0x200;
        this.vel[1] = f32(this.vel[1] / Math.sin(this.bounceStep * RAD));
        this.flags = (this.flags | 0x4000) >>> 0;
      }
      return;
    }
    p[0] = f32(this.vel[0] + p[0]);
    p[2] = f32(this.vel[2] + p[2]);
    const prev = this.bounce;
    this.bounce = (this.bounce + this.bounceStep) | 0;
    if ((this.bounce ^ prev) & 0x8000) {
      this.vel[1] = f32(this.vel[1] * 0.8);
      if (this.bounceStep > 0x80) this.bounceStep -= 0x40;
      if (this.vel[1] < 0.3) {
        this.bounce = 0;
        this.sub = 6;
      }
    }
    p[1] = f32(Math.sin(this.bounce * RAD) * this.vel[1] + this.water(w));
    this.t9c--;
  }

  draw(): DrawItem[] {
    return this.dead ? [] : this.items;
  }
}

/** The motion entry's frame list (for the ripples, not ported) — kept to document @005b82e0. */
export function bossMotionEntry(pe: PeImage, i: number): { motion: number; marks: [number, number][] } {
  const p = pe.u32(0x005b82e0 + i * 4);
  const motion = pe.i16(p);
  const marks: [number, number][] = [];
  for (let k = 1; k < 24 && pe.i16(p + k * 2) !== -1; k += 2) marks.push([pe.i16(p + k * 2), pe.i16(p + k * 2 + 2)]);
  return { motion, marks };
}
void mul;
void invert;
void scaleLocal;
