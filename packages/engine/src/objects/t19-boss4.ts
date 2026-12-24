/**
 * The Stage 4 boss (type 0x19, set-up `FUN_0048ba50`, task `FUN_0048c1d0`; blocks 23 / 25 and the retries 27 / 29).
 * Record extra: +0 skeleton (0x4a), +1 the first state (kinds 0 / 1 ride in on the type-0x13 model DAT_00a11920; 2 / 3,
 * the retries, start standing), +4… collision meshes, +0x40 / +0x42 the camera cue that removes it. 300 hp.
 *
 * The word chain (FUN_0048bc90 → four tasks FUN_0048bd90, words FUN_004b1510(6, −2)): boxes at a fixed place in view
 * space (x −200 · −40 / P, z −40; word flags 0x34120008). Box 0 shows 180 frames in (not while the boss flinches);
 * with flag 0x1f each shown box slides in from the right (velocity − 0.1 a frame, clamped ±2, bouncing at 0 · −0.6)
 * for 60 frames, then waits for the box before it to be typed, rises from y 130 · k to 35 · k (0.5 a frame), waits
 * 60 frames (boxes 1–3), and is typable: the timer (@005b9e80[rank] · its word's value) runs down, the box's danger
 * timer / 300. Typed: the next box shows; the last takes 34% of the boss's hp (the bar hp / 300) and is a hit on it —
 * a new chain follows. The timer out: the boss chases (+0x34 | 0x10000000) and swipes when it faces the player 40–70
 * away (state 0x10: motion 0x7c, a hit at frame 0x30 for 8).
 * The arena (FUN_0048d090, state 4 on camera paths 0xdb / 0xdc): the camera's time +0x14 runs 0.95 / 1.1 a frame
 * (back to 389 / 140 past 1350) and the camera is the path's eye and target there; the boss stays on the path 50
 * (chasing 25) behind, turning to it (0x800) or, close, to the player (0x300). The player is at the eye.
 * Phases (FUN_0048cd30): each ninth of hp lost (@00518b78) a new phase; each starts its camera place (@00518c20:
 * t0, path) — route 0 phases 0–8 on 0xdb, route 1 9–17 on 0xdc. A hit while not uninterruptible: a flinch (state
 * 0x14, motion 0x71 / 0x75) or, feet off the floor, a knock-back (0x15, motion 0x73, flying away, then the phase's
 * scene 0x12–0x15 at phases 5 / 7 / 11 / 16). hp 0 → state 0x16: placed at the arena's end, motion 0x6b, flag 0x20 at
 * frame 0x46, a shake at 0x82, the fight over 240 frames later; +900 points each.
 * Footsteps (FUN_0048ca00, flag 0x10): joints 15 / 12 dipping below 45 shake the screen (5, +10 within 50, scaled to 150)
 * and sound 0x151ba9; turned on / off at fixed camera times (FUN_0048d710, sounds 0x4d17a9 / 0x4e17a9). Its lamps: two
 * 0x3c7 on joints 13 / 1 (@00518be0). The intro: G's-file-like book @005b9ec0 / @005b9f00 (objects/boss-file.ts).
 * Not ported: the gun game's part hits (FUN_0048c290: shots, the head part 0x3d), states 5 / 6 / 8–0xc / 0xe / 0xf /
 * 0x11–0x13 / 0x17 (not reached: the next move +0x74 is always 0x10, FUN_0048d5e0). (The arena's walls, FUN_0048c970, act only with
 * state flag 0x20, which nothing sets.) The face model by damage (@00519088) is ported.
 */
import { turnLookTowards } from '../core/fightcam.ts';
import { gameCount, livesWeightedVictim, playerCount, playersIn } from '../core/two-players.ts';
import { identity, lookAngles, mul, rotateXLocal, rotateYLocal, rotateZLocal, transformPoint, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { addPoints, statsOf } from '../core/stats.ts';
import { BossFile } from './boss-file.ts';
import { LifeBar } from './life-bar.ts';
import { anglesXZY, impactFlashes } from './t30-zombie.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** FUN_0040a220: turn `p`'s yaw towards (dx, dz) — the exe's FUN_0040a190 relative angle, clamped to `step`. */
function turnTo(p: Placement, dx: number, dz: number, step: number) {
  const ay = p.angles[1];
  const inv = rotateYLocal(identity(), -ay);
  const v = transformPoint(inv, [dx, 0, dz]);
  const a = toAngle(Math.atan2(v[0]!, v[2]!));
  p.angles[1] = (ay + (a > step ? step : a < -step ? -step : a)) | 0;
}

function dist2(a: readonly number[], b: readonly number[]) {
  return Math.hypot(a[2]! - b[2]!, a[0]! - b[0]!);
}

export class Stage4Boss implements GameObject {
  readonly rig: CharacterRig;
  readonly place: Placement;
  dead?: boolean;
  flags: number;
  hp = 300;
  readonly maxHp: number;
  /** Block +0 (1 riding, 2 ?, 4 face cycle, 8 a scene waits, 0x10 footsteps, 0x80 scene pending), +4 / +5 state. */
  private bf = 0;
  state: number;
  sub = 0;
  private saved = 0;
  /** +8 phase, +0x24 its hp threshold, +0x22 the pending scene. */
  phase = 0;
  private threshold = 0;
  private pending = -1;
  /** +0x14 / +0x18 / +0x1c / +0x20: the camera's time, end, step and path. */
  private camT = 0;
  private camEnd = 0;
  private camStep = 0;
  private camPath = 0;
  /** +0x70 aim height, +0x74 the next state / counter, +0x84 the swipe range, +0xa4 the chain's timer. */
  private aimH = 6;
  private nextState = 0x10;
  private range = 70;
  timer = -1;
  private vel: Vec3 = [0, 0, 0];
  private grav = 0;
  private rank: number;
  private hits = 0;
  private livesSeen: number;
  private livesSeen2 = 0;
  private victim = 0;
  /** The four boxes (DAT_0087b970…). */
  slots: ChainSlot[] = [];
  private readonly cue: [number, number];
  private readonly ride?: World['rideFrame'];
  private feetLow = [false, false];
  private flashes: { part: number; frame: number; scale?: number }[] = [];
  private items: DrawItem[] = [];
  private readonly pe: PeImage;
  private readonly route: number;

  constructor(rec: SpawnRecord, w: World) {
    const pe = (this.pe = w.pe!);
    const t = rec.tail ?? new Uint8Array(0x44);
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const skel = (t[0]! << 24) >> 24;
    this.place = { pos: [...(rec.pos ?? [0, 0, 0])], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[skel]!, skel, 0x7e, w.motions, w.skins[skel]);
    this.rig.modelOverride.set(5, 0x475);
    this.hp = this.maxHp = rec.hp || 300;
    this.flags = ((rec.param | 1) | 0x8000) >>> 0;
    this.state = t[1]!;
    this.route = this.state & 1;
    if (this.state < 2) {
      this.bf = 1;
      this.ride = w.rideFrame;
    }
    this.rank = Math.max(0, Math.min(15, w.words?.effectiveRank ?? 0));
    this.livesSeen = w.players?.[0]?.lives ?? 0;
    this.cue = [t.byteLength >= 0x44 ? dv.getInt16(0x40, true) : -1, t.byteLength >= 0x44 ? dv.getInt16(0x42, true) : -1];
    w.enemies++;
    w.attackers++;
    this.newChain(w);
  }

  /** FUN_0048bc90: words (group 6, budget −2) and four new boxes. */
  private newChain(w: World) {
    // FUN_0048c1a0: DAT_00a3bac0 | 0x104, DAT_00a3bacc = 0 — a file's four lines belong together, box after box
    if (w.words) w.words.ordered = 0;
    w.words?.setup(6, -2);
    for (const s of this.slots) s.dead = true;
    this.slots = [0, 1, 2, 3].map((i) => new ChainSlot(this, i, w));
    for (const s of this.slots) w.addObject?.(s);
    this.timer = -1;
  }

  /** FUN_0048c140: the first box not yet typable sets the timer: its word value · @005b9e80[rank]. */
  chainTimer(): number {
    for (const s of this.slots) {
      if (!(s.wordFlags & 0x10000)) return Math.trunc(f32((s.wordValue ?? 0) * this.pe.f32(0x005b9e80 + this.rank * 4)));
    }
    return 0;
  }

  /** The chain's last box was typed: −34% hp (the slot's state 4). */
  chainDone(w: World, bits: number) {
    this.flags = (this.flags | (bits & 0xe)) >>> 0;
    this.hp = Math.max(0, Math.trunc(f32(this.hp - f32(this.maxHp * f32(0.34)))));
    w.bossBar = this.hp / this.maxHp;
  }

  /** FUN_0048d420. */
  private scene(n: number) {
    this.pending = n;
    this.bf |= 0x80;
  }

  update(w: World) {
    const pe = this.pe;
    this.items = [];
    this.takeHit(w);
    switch (this.state) {
      case 0:
      case 1:
      case 2:
      case 3:
        this.intro(w);
        break;
      case 4:
        if (this.sub === 0) {
          this.nextState = 0x10; // FUN_0048d5e0
          this.range = 70;
          if (this.rig.motion !== 0x6d) this.rig.blendTo(0x6d, 0, 10);
          this.sub = 1;
        }
        break;
      case 7:
        this.state = 4;
        this.sub = 0;
        break;
      case 0xd:
      case 0xe:
        if (this.sub === 0) {
          if (this.rig.motion !== 0x7e) this.rig.blendTo(0x7e, 0, 10);
          w.sound?.(0x231ba9);
          this.sub = 1;
        } else if (this.state === 0xd && playerCount(w) > 0) this.afterKnock(w); // FUN_0048f790: someone plays again
        break;
      case 0x10:
        this.swipe(w);
        break;
      case 0x14:
        this.flinch(w);
        break;
      case 0x15:
        this.knockBack(w);
        break;
      case 0x16:
        this.death(w);
        break;
    }
    this.footsteps(w);
    // FUN_0048cbc0: pose (riding: in the model's frame), the counter, the face, the lamps
    if (this.bf & 1 && this.ride && !this.ride.dead) {
      const f = this.ride.frame;
      this.place.matrix = mul(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.place.pos), this.place.angles[2]), this.place.angles[1]), this.place.angles[0]), rideMatrix(f));
    } else this.place.matrix = undefined;
    this.rig.pose(this.place);
    if (!(this.flags & 0x4000)) this.rig.counter++;
    if (this.bf & 4) {
      const m = (this.rig.modelOverride.get(5) ?? 0x475) + 1;
      this.rig.modelOverride.set(5, m > 0x478 ? 0x475 : m);
    }
    const ride = this.ride ? rideMatrix(this.ride.frame) : undefined;
    this.items = [...this.rig.draw(), ...this.rig.shadow(this.place.pos, this.flags).map((d) => (ride ? { ...d, world: mul(d.world, ride) } : d))];
    for (const [i, base] of [0x00518be0, 0x00518c00].entries()) {
      const jm = this.rig.joints[pe.i16(base + 24)]?.matrix;
      if (!jm) continue;
      void i;
      let m = translateLocal(jm, pe.f32(base), pe.f32(base + 4), pe.f32(base + 8));
      m = rotateXLocal(rotateYLocal(rotateZLocal(m, pe.i32(base + 20)), pe.i32(base + 16)), pe.i32(base + 12));
      this.items.push({ model: 0x3c7, world: m, lightSet: 1 });
    }
    this.flashes = impactFlashes(this.flashes, this.rig.joints, w, this.items);
    this.phases();
    // FUN_00436f00(+0x70): the aim point
    if (!(this.flags & 0x10000)) {
      const p = this.place.pos;
      w.active++;
      w.aims?.push({ pos: [...p], aim: [p[0]!, f32(p[1]! + this.aimH), p[2]!], slot: -1 });
    }
    this.camera(w);
    this.trackRank(w);
    this.footstepTimes(w);
    if (w.camPath === this.cue[0] && w.camTime === this.cue[1]) {
      for (const s of this.slots) s.dead = true;
      this.dead = true;
    }
  }

  /** The chain's hit (FUN_0048c290's typing part). */
  private takeHit(w: World) {
    if (!(this.flags & 8)) return;
    this.flags = (this.flags & 0xfffffff1) >>> 0;
    this.flashes.push({ part: 2, frame: 0, scale: 2 }); // FUN_00411bc0(obj, 2, 2.0)
    w.sound?.(0x316a9);
    if (this.slots[3] && this.slots[3].state > 3) this.newChain(w);
    this.flags = (this.flags & 0xefffffff) >>> 0;
    this.timer = -1;
    if (!(this.flags & 0x4000000)) {
      this.hits++;
      if (this.hp < 1) {
        w.bossBar = 0;
        this.flags = ((this.flags & ~0x2000) | 0x4000100) >>> 0;
        w.attackers--;
        for (const q of [0, 1]) if (w.players?.[q] || q === 0) addPoints(statsOf(w, q), 900); // both players' blocks // FUN_00484c40(0 / 1, 900, 0)
      } else {
        w.bossBar = this.hp / this.maxHp;
        if (this.hp <= this.threshold) this.flags = (this.flags & ~0x2000) >>> 0;
        // the face by damage: joint 2's model @00519088[trunc(bar · 9)] (0x3ff healthy … 0x407)
        const bar = this.hp / this.maxHp;
        if (bar < 1) this.rig.modelOverride.set(2, this.pe.i16(0x00519088 + Math.trunc(Math.fround(bar * 9)) * 2));
      }
    }
    if (!(this.flags & 0x4000000)) {
      if (!(this.flags & 0x40002000)) {
        this.flags = ((this.flags & 0xefffbfff) | 0x40000000) >>> 0;
        this.saved = this.state;
        const f15 = this.jointY(15), f12 = this.jointY(12), floor = w.defaultFloor ?? 0;
        this.state = f15 < floor + 10 || f12 < floor + 10 ? 0x14 : 0x15;
        this.sub = 0;
      }
    } else {
      this.state = 0x16;
      this.sub = 0;
    }
  }

  private jointY(j: number) {
    return this.rig.joints[j]?.matrix[13] ?? this.place.pos[1]!;
  }

  /** States 0–3 (FUN_0048d9e0 / FUN_0048dce0). */
  private intro(w: World) {
    const rig = this.rig;
    if (this.sub === 0) {
      w.addObject?.(new BossFile(this.pe, this.route === 0 ? 0x005b9ec0 : 0x005b9f00)); // FUN_004253d0
      this.phase = this.route === 0 ? 0 : 9;
      this.threshold = this.maxHp * this.pe.f32(0x00518b78 + this.phase * 4);
      if (this.state >= 2) {
        rig.play(0x77);
        this.stepsOn(w);
        this.bf &= ~0x10;
        this.sub = 2;
        return;
      }
      rig.play(0x7e);
      this.sub = 1;
    } else if (this.sub === 1) {
      if (!w.flags[0x1e]) return;
      this.stepsOn(w);
      // off the model: its world place and angles (FUN_0040c140)
      if (this.ride) {
        const m = mul(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.place.pos), this.place.angles[2]), this.place.angles[1]), this.place.angles[0]), rideMatrix(this.ride.frame));
        this.place.pos = [m[12]!, m[13]!, m[14]!];
        this.place.angles = anglesXZY(m);
      }
      this.bf &= ~1;
      rig.blendTo(0x77, 0, 10);
      w.sound?.(0x231ba9);
      this.sub = 2;
    } else if (this.sub === 2) {
      if (rig.motion === 0x77 && rig.frame === 0x5a) rig.blendTo(0x76, 0, 10);
      if (w.hud?.mode === 1) {
        w.flags[0x1f] = 1;
        this.scene(this.phase);
        this.flags = (this.flags & ~0x8000) >>> 0;
        w.addObject?.(new LifeBar(320, 35)); // FUN_00423ca0(320, 35)
        if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = true; // DAT_00a3e7aa = 1: Boss mode's clock starts
        w.bossBar = this.hp / this.maxHp;
        this.bf |= 0x12;
        this.state = 7;
        this.sub = 0;
        rig.blendTo(0x6d, 0, 0x16);
      }
    }
  }

  /** FUN_0048d9a0 / FUN_0048d9c0: footsteps on / off. */
  private stepsOn(w: World) {
    if (!(this.bf & 0x400)) {
      this.bf |= 0x410;
      w.sound?.(0x4d17a9);
    }
  }
  private stepsOff(w: World) {
    if (this.bf & 0x400) {
      this.bf &= ~0x410;
      w.sound?.(0x4e17a9);
    }
  }

  /** FUN_0048d710: footsteps by the camera time on the arena paths. */
  private footstepTimes(w: World) {
    const t = Math.trunc(this.camT);
    if (this.camPath === 0xdb && this.camStep) {
      if ([0x3c0, 0x456, 0x500, 0x1cc, 0x32a].includes(t)) this.stepsOn(w);
      else if ([0x433, 0x4d3, 0x311, 0x18b, 0x3a2].includes(t)) this.stepsOff(w);
    } else if (this.camPath === 0xdc && this.camStep) {
      if ([0x3c0, 0x460, 0x2f8, 0x136, 0x208].includes(t)) this.stepsOn(w);
      else if ([900, 0x42e, 500, 0xf0, 700].includes(t)) this.stepsOff(w);
    }
  }

  /** FUN_0048ca00. */
  private footsteps(w: World) {
    if (!(this.bf & 0x10)) return;
    let shake = 0;
    [15, 12].forEach((j, k) => {
      const y = this.jointY(j);
      if (!this.feetLow[k]) {
        if (y > 47) this.feetLow[k] = true;
      } else if (y < 45) {
        shake = 5;
        this.feetLow[k] = false;
      }
    });
    if (!shake) return;
    const e = w.player ?? w.eye, d = dist2(this.place.pos, e);
    if (d <= 50) shake += 10;
    else if (d < 150) shake = Math.trunc(((150 - d) / 100) * 10 + 5);
    if ((w.shake ?? 0) < shake) w.shakeStart = shake;
    w.sound?.(0x151ba9);
  }

  /** FUN_0048cd30: the next phase at its threshold (no shake, no scene running, none pending). */
  private phases() {
    if (this.camStep === 0 && this.pending >= 0) return;
    if (this.bf & 0x80) return;
    const p = this.phase;
    if ([3, 8, 0xd, 0x11].includes(p)) return;
    if (this.hp > this.maxHp * this.pe.f32(0x00518b78 + p * 4)) return;
    if (p === 0x10 && Math.trunc(this.camT) !== this.pe.i16(0x00518d1e)) return;
    this.flags = (this.flags | 0x10000) >>> 0;
    this.phase = p + 1;
    this.threshold = this.maxHp * this.pe.f32(0x00518b78 + this.phase * 4);
    this.scene(this.phase);
    this.bf |= 8;
  }

  /** FUN_0048ce70 / FUN_0048d090: the camera — a scene's start on its path, then the arena loop. */
  private camera(w: World) {
    const pe = this.pe;
    if (this.pending >= 0 && (this.camStep === 0 || this.bf & 0x80)) {
      const n = this.pending, e = 0x00518c20 + n * 12;
      if (![5, 7, 0xb, 0x10].includes(n)) this.bf &= ~0x80;
      else this.bf &= ~0x80;
      this.pending = -1;
      this.camT = pe.i16(e);
      this.camEnd = pe.i16(e + 2);
      this.camStep = pe.f32(e + 4);
      this.camPath = pe.i16(e + 8);
      w.setFightTimes?.(this.camT, this.camEnd); // DAT_00a3960c / DAT_00a39610: where the fight's camera stands at his death
      this.bf &= ~8;
    }
    if (this.camStep === 0) return;
    if (this.flags & 0x4000000 || (this.camPath !== 0xdb && this.camPath !== 0xdc)) {
      // a plain scene: the path's camera from t0 to t1
      const s = w.sampleCamera?.(this.camPath, this.camT);
      if (s) {
        // FUN_0040d7a0 / FUN_0040e2f0: the look turns to him by 1/17 of the angle, from where it was
        const eye: Vec3 = [s.eye[0]!, s.eye[1]!, s.eye[2]!], p = this.place.pos;
        const was = w.cameraOverride?.target ?? [s.target[0]!, s.target[1]!, s.target[2]!];
        const aim: Vec3 = this.flags & 0x10000 ? [s.target[0]!, s.target[1]!, s.target[2]!] : [p[0]!, f32(p[1]! + this.aimH), p[2]!];
        w.cameraOverride = { eye, target: turnLookTowards(eye, aim, was, 16) };
      }
      if (this.camT < this.camEnd) this.camT = f32(this.camT + this.camStep);
      else {
        this.camStep = 0;
        w.cameraOverride = undefined;
      }
      return;
    }
    // the arena loop
    if (this.state !== 0x10 && !(this.flags & 0x10000000) && this.timer === 0) {
      this.flags = (this.flags | 0x10000000) >>> 0;
      this.timer = -1;
    }
    const p = this.place.pos, pl = w.player ?? w.eye;
    let back = 50;
    if (this.flags & 0x10000000) {
      if (this.timer !== -1) this.flags = (this.flags & ~0x10000000) >>> 0;
      this.nextState = 0x10;
      this.range = 70;
      const d = dist2(p, pl);
      const rel = (w.camYaw - this.place.angles[1]) & 0xffff;
      if (rel > 0x7800 && rel < 0x8800 && d < this.range && d > 40) {
        this.flags = (this.flags & ~0x10000000) >>> 0;
        this.victim = livesWeightedVictim(w); // FUN_0040a270
        this.state = this.nextState;
        this.sub = 0;
        this.timer = this.chainTimer() + 0x28;
      }
      back = 25;
    }
    if (this.state !== 4) return;
    const bs = w.sampleCamera?.(this.camPath, Math.max(0, this.camT - back));
    if (bs) {
      const ex = bs.eye[0]!, ez = bs.eye[2]!;
      if (Math.hypot(p[2]! - ez, p[0]! - ex) >= 5) turnTo(this.place, p[0]! - ex, p[2]! - ez, 0x800);
      else {
        turnTo(this.place, p[0]! - pl[0]!, p[2]! - pl[2]!, 0x300);
        p[0] = ex;
        p[2] = ez;
      }
    }
    if (!(this.flags & 0x40000000) || this.timer !== -1) {
      this.camT = f32(this.camT + (this.camPath === 0xdb ? f32(0.95) : f32(1.1)));
      this.phase = this.camPath === 0xdb ? 8 : 0x11;
    }
    if (this.camT > 1350) this.camT = this.camPath === 0xdb ? 389 : 140;
    const s = w.sampleCamera?.(this.camPath, this.camT);
    if (s) {
      const eye: Vec3 = [s.eye[0]!, s.eye[1]!, s.eye[2]!];
      w.cameraOverride = { eye, target: [s.target[0]!, Math.min(59, s.target[1]!), s.target[2]!], player: eye }; // the look no higher than 59 (@00519140)
      if (w.player) {
        w.player[0] = eye[0];
        w.player[2] = eye[2];
      }
    }
  }

  /** FUN_0048d600: its own rank (+1 every 2 hits — 3 with two players — and −3 a life lost, by each player). */
  private trackRank(w: World) {
    const one = playerCount(w) === 1;
    if (this.hits > (one ? 1 : 2)) {
      this.rank++;
      this.hits = 0;
    }
    // (one player: only the one playing is watched; two: both)
    for (const q of one ? [Math.max(0, playersIn(w))] : [0, 1]) {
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

  /** State 0x10 (FUN_0048e9e0): the swipe — motion 0x7c, a hit at frame 0x30. */
  private swipe(w: World) {
    const rig = this.rig;
    if (this.sub === 0) {
      rig.blendTo(0x7c, 0, 10);
      this.sub = 1;
      return;
    }
    // two in the game: it turns towards its victim's side as it swings
    if (gameCount(w) === 2 && rig.frame > 0x1d && rig.frame < 0x29) this.place.angles[1] = (this.place.angles[1]! + (this.victim === 0 ? -0x60 : 0x60)) & 0xffff;
    if (rig.frame === 0x30) {
      if (!(this.bf & 8)) {
        w.hitPlayer(this.victim, 1, 8); // FUN_004846d0(p, 1, 8)
        this.flags = (this.flags & ~0x2000) >>> 0;
      }
    } else if (rig.frame === w.motions.frames(rig.motion) - 1) {
      this.state = 4;
      this.sub = 0;
      this.flags = (this.flags & 0xefffdfff) >>> 0;
    }
  }

  /** State 0x14 (FUN_0048eea0): the flinch. */
  private flinch(w: World) {
    const rig = this.rig, p = this.place.pos;
    if (this.sub === 0) {
      let m: number;
      if (this.saved === 7) m = this.phase === 3 ? 0x75 : 0x71;
      else {
        this.aimH = 6;
        m = 0x75;
      }
      rig.blendTo(m, 0, 10);
      w.sound?.(0x281ba9);
      this.sub = 1;
    }
    if (rig.motion === 0x71) {
      const pl = w.player ?? w.eye;
      turnTo(this.place, p[0]! - pl[0]!, p[2]! - pl[2]!, 0x200);
    }
    if (rig.frame === w.motions.frames(rig.motion) - 1) {
      if (rig.motion !== 0x6d) rig.blendTo(0x6d, 0, 10);
      this.state = 4;
      this.sub = 0;
      this.flags = (this.flags & 0xbfffffff) >>> 0;
    }
  }

  /** State 0x15 (FUN_0048efe0): knocked away from the player, then the phase's scene (FUN_0048ee00). */
  private knockBack(w: World) {
    const rig = this.rig, p = this.place.pos, pl = w.player ?? w.eye;
    if (this.sub === 0) {
      this.aimH = 6;
      rig.keepPlace(this.place, 0x73);
      rig.blendTo(0x73, 0, 10);
      const [pitch, yaw] = lookAngles(p[0]! - pl[0]!, p[1]! - pl[1]!, p[2]! - pl[2]!);
      const k = (Math.PI * 2) / 65536, c = Math.cos(-pitch * k);
      this.vel = [f32(Math.sin(yaw * k) * c * 0.3), f32(Math.sin(-pitch * k) * 0.3 - 2), f32(Math.cos(yaw * k) * c * 0.3)];
      this.grav = f32(-0.054444443);
      w.sound?.(0x281ba9);
      this.sub = 1;
    }
    if (this.sub === 1) {
      p[0] = f32(p[0]! + this.vel[0]);
      p[1] = f32(p[1]! + this.vel[1]);
      p[2] = f32(p[2]! + this.vel[2]);
      this.vel[1] = f32(this.vel[1] + this.grav);
      if (rig.frame === 0x19) this.flags = (this.flags | 0x4000) >>> 0;
      const floor = w.defaultFloor ?? 0;
      if (p[1]! < floor) {
        this.flags = (this.flags & ~0x4000) >>> 0;
        p[1] = floor;
        this.sub = 2;
      }
      return;
    }
    if (rig.frame === w.motions.frames(rig.motion) - 1) {
      this.afterKnock(w);
      this.flags = (this.flags & 0xbfffffff) >>> 0;
    }
  }

  /** FUN_0048ee00. */
  private afterKnock(w: World) {
    if (playerCount(w) < 1) {
      this.state = 0xd;
      this.sub = 0;
      return;
    }
    const sc = { 5: 0x12, 7: 0x13, 0xb: 0x14, 0x10: 0x15 }[this.phase];
    if (sc !== undefined) this.scene(sc);
    this.rig.blendTo(0x6d, 0, 10);
    this.state = 7;
    this.sub = 0;
  }

  /** State 0x16 (FUN_0048f1e0): the death. */
  private death(w: World) {
    const rig = this.rig, p = this.place.pos;
    if (this.sub === 0) {
      if (this.phase < 9) {
        [p[0], p[1], p[2]] = [270, f32(42.6), f32(-1789.4)];
        this.place.angles[1] = 0;
      } else {
        [p[0], p[1], p[2]] = [f32(-515.1), f32(42.6), f32(-1718.4)];
        this.place.angles[1] = 0x8000;
      }
      rig.blendTo(0x6b, 0, 10);
      if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = false; // DAT_00a3e7aa = 0: Boss mode's clock stops
      this.bf &= ~2;
      this.nextState = 0xf0;
      w.sound?.(0x241ba9);
      for (const s of this.slots) s.dead = true;
      this.sub = 1;
    } else if (this.sub === 1) {
      const fr = rig.frame;
      if (fr === w.motions.frames(rig.motion) - 1) {
        this.flags = (this.flags | 0x4000) >>> 0;
        this.sub = 2;
      } else if (fr === 0x46) {
        this.flags = (this.flags | 0x10000) >>> 0;
        this.bf &= ~0x10;
        w.flags[0x20] = 1;
      } else if (fr === 0x82) {
        w.sound?.(0xb16a9);
        this.stepsOff(w);
        w.shakeStart = 0x32;
      }
    } else if (this.sub === 2) {
      this.nextState--;
      if (this.nextState === 0) w.enemies--;
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** The ride model's matrix (type 0x13's frame: T · rotZ · rotY · rotX). */
function rideMatrix(f: { pos: [number, number, number]; angles: [number, number, number] }) {
  return rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...f.pos), f.angles[2]), f.angles[1]), f.angles[0]);
}

/** One box of the chain (FUN_0048bcc0 / FUN_0048bd90). */
export class ChainSlot implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0x34120008;
  /** +0x11c stays 0: the box shows only through word flag 0x200 (and hp 1 / 2 would mean short words). */
  hp = 0;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  wordValue?: number;
  danger = 1;
  boxSlot?: number;
  /** +0x1314. */
  state = 0;
  private t = 0;
  private wait = 0;
  private vx = 0;
  private x: number;
  private y: number;
  private readonly z = -40;
  private readonly k: number;
  private readonly boss: Stage4Boss;
  readonly idx: number;

  constructor(boss: Stage4Boss, idx: number, w: World) {
    this.boss = boss;
    this.idx = idx;
    this.k = f32(-40 / w.projScale);
    this.x = f32(this.k * -200);
    this.y = f32(this.k * 130);
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  /** The next box shows (+0x194 | 0x200). */
  showNext() {
    const n = this.boss.slots[this.idx + 1];
    if (n) n.wordFlags = (n.wordFlags | 0x200) >>> 0;
  }

  update(w: World) {
    const boss = this.boss;
    if (boss.hp < 1 || boss.dead) {
      this.dropWord = true;
      this.dead = true;
      return;
    }
    this.t++;
    if (this.idx === 0 && this.state === 0 && boss.state !== 0x14 && this.t > 0xb4) this.wordFlags = (this.wordFlags | 0x200) >>> 0;
    this.anchor = [this.x, this.y, this.z];
    if (!(this.wordFlags & 0x200) || !w.flags[0x1f]) return;
    switch (this.state) {
      case 0:
        this.wordFlags = (this.wordFlags | 0x10000) >>> 0;
        this.state = 1;
      // falls through
      case 1:
        this.vx = f32(this.vx - f32(0.1));
        if (this.vx < -2) this.vx = -2;
        if (this.vx > 2) this.vx = 2;
        this.x = f32(this.vx + this.x);
        if (this.x < 0) {
          this.x = 0;
          this.vx = f32(this.vx * f32(-0.6));
        }
        if (++this.wait > 0x3c) {
          this.state = 2;
          this.x = 0;
          this.wait = 0;
        }
        break;
      case 2: {
        const prev = this.boss.slots[this.idx - 1];
        if (this.idx !== 0 && prev && prev.state <= 3) break;
        if (this.y < f32(this.k * 35)) {
          this.y = f32(this.y + 0.5);
          break;
        }
        if (this.idx !== 0 && ++this.wait <= 0x3b) break;
        this.showNext();
        this.wordFlags = (this.wordFlags & ~0x10000) >>> 0;
        boss.timer = boss.chainTimer();
        this.state = 3;
        break;
      }
      case 3: {
        const st = boss.state;
        this.danger = st === 4 || st === 0x14 || boss.timer < 1 ? (boss.timer < 300 ? Math.max(0, f32(boss.timer * f32(1 / 300))) : 1) : 0;
        if (boss.timer > 0) boss.timer--;
        if (!(this.flags & 8)) break;
        boss.timer = -1;
        this.state = 4;
        this.wordFlags = (this.wordFlags & ~0x200) >>> 0;
      }
      // falls through
      case 4:
        if (this.idx === 3) {
          boss.chainDone(w, this.flags);
          this.state = 5;
          break;
        }
        this.showNext();
        this.state = 5;
        break;
    }
    this.flags = (this.flags & ~0xe) >>> 0;
    this.anchor = [this.x, this.y, this.z];
    this.worldAnchor = undefined;
  }

  draw(): DrawItem[] {
    return [];
  }
}
