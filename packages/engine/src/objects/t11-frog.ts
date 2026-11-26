/**
 * Type 0x11 — frog (set-up `FUN_004279f0`, task `FUN_00427b50`; Stage 1 block 3). A single-letter enemy (word flags
 * 0x14) with its own command list and behaviours (@005a1c98[state]):
 *   0 `FUN_00428330` wait (motion from the command) until camera path / time;
 *   1–3 `FUN_004283a0` hop — 1 wander, 2 approach, 3 the command's turn — turning hops 0x166 / 0x167 when the turn is
 *     over ±0x1556, else 0x164; at motion frame 18 a velocity along the new heading (1 wander: 0.6–1.0, 2: 1 or slower
 *     within 40 of the player, 3: 1), the turn eased in, stopped at frame 44;
 *   4 / 5 `FUN_00428a70` turn in place (motion 0x168; 5 towards the player, ≤ 0x40 a frame);
 *   6 `FUN_00428c00` attack: a leap (0x162) from frame 30 to a point 12.5 in front of the camera, at frame 60 it hits
 *     (FUN_004846d0(p, 1, 9)) and sticks there, mouth working (joint 2 models 0xBCB + n), then drops off and leaves;
 *   7 `FUN_00429250` croak (0x165, 64–89 frames);
 *   8 `FUN_00429360` typed: motion 0x163, knocked 0.5 a frame away from the camera, bounces to rest, sinks, gone.
 * The command list (record extra +10, `FUN_00428080`): 0 path time motion (wait), 3 angle (hop to face it), other n
 * (that behaviour); when it ends: within 50 of the player → attack (6) if the attack timer allows and the slot is
 * free, else croak (7); otherwise after 0 / 4 / 7 a hop (1), after a hop a croak (1 in 6), a turn (2 in 6) or another
 * hop — a wander hop within 53 becomes a turn to the player (5), within 76 an approach hop (2).
 * The floor is the default floor (`FUN_00428320` = DAT_00a3b80c); gravity −0.0272 while above it.
 * Not ported: the hop direction's view clamp (FUN_004283a0 case 0 keeps it in the camera's view — here: towards the
 * player ± 0x1800, within ±0x2000), the push between objects (FUN_00410230 via FUN_00427e70), the turning hop's rig angle carry (FUN_0040c040),
 * sounds, the score (+80), effects.
 */
import { invert, transformPoint, type SpawnRecord } from '@ttotd/formats';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const SEGA = 65536 / (2 * Math.PI);
const GRAVITY = f32(-0.027222222);
/** Signed 16-bit angle. */
const s16 = (a: number) => (a << 16) >> 16;
/** FUN_0040bd10's heading of (dx, dz). */
const heading = (dx: number, dz: number) => toAngle(Math.atan2(dx, dz));

export class Frog implements GameObject, WordOwner {
  readonly place: Placement;
  readonly rig: CharacterRig;
  flags: number;
  wordFlags = 0x20000014; // @005a2848[0x11] | 0x20000000 (spawned by op 0x0C)
  hp: number;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dead?: boolean;
  /** +0x121: the player it attacks (−1 none). */
  private player = -1;
  private vel: Vec3 = [0, 0, 0];
  /** State block (FUN_004279f0's 0x38 bytes): flags [0], behaviour +4, step +5, mouth frame [2], counter +0xA,
   *  command pointer [3], distance [5], params [6] [7] [8], target [10..12]. */
  private sflags = 0;
  behaviour = 0;
  private step = 0;
  private mouth = 0;
  private mouthCount = 0;
  private cmds: number[];
  private pc = 0;
  private dist = 0;
  private p6 = 0;
  private p7 = 0;
  private p8 = 0x165;
  private target: Vec3 = [0, 0, 0];
  private items: DrawItem[] = [];
  private readonly lib: World['motions'];

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail ?? new Uint8Array(0);
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const sh = (i: number) => (i * 2 + 2 <= t.byteLength ? v.getInt16(i * 2, true) : -1);
    const skel = sh(0), motion = sh(1);
    this.p6 = sh(2); // camera path
    this.p7 = sh(3); // camera time
    this.cmds = [];
    for (let i = 5; i < 64 && i * 2 + 2 <= t.byteLength; i++) this.cmds.push(sh(i));
    this.place = { pos: [...(rec.pos ?? [0, 0, 0])], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.place.pos[1] = w.floorAt?.(...this.place.pos) ?? this.place.pos[1]; // FUN_00428320
    this.flags = (rec.param | 1) >>> 0;
    this.hp = rec.hp;
    this.lib = w.motions;
    this.rig = new CharacterRig(w.skeletons[skel]!, skel, motion, w.motions, w.skins[skel]);
    this.rig.order = 1;
    this.rig.rootMotion = false; // the hops' jumps are the motions' own root offsets
    w.enemies++;
    w.attackers++;
  }

  /** The word is complete (FUN_00427c50: flag 8 → hp 0, dead flag, behaviour 8, box off). */
  wordDone() {
    if (this.flags & 0x4000000) return;
    this.hp = 0;
    this.flags = (this.flags | 0x4000000 | 0x8000) >>> 0;
    this.behaviour = 8;
    this.step = 0;
    this.sflags &= ~1;
  }

  private playerPos(w: World): Vec3 {
    return (w.player ?? w.eye); // DAT_00a396a0
  }

  /** The angle of point (x, z) relative to the frog's heading (signed). */
  private relAngle(x: number, z: number): number {
    return s16(heading(this.place.pos[0] - x, this.place.pos[2] - z) - this.place.angles[1]);
  }

  update(w: World) {
    const e = this.playerPos(w), p = this.place.pos;
    this.dist = Math.hypot(p[2] - e[2], p[0] - e[0]);
    this.nextCommand(w);
    if (this.behaviour === 0) this.wait(w);
    else if (this.behaviour >= 1 && this.behaviour <= 3) this.hop(w);
    else if (this.behaviour === 4 || this.behaviour === 5) this.turn(w);
    else if (this.behaviour === 6) this.attack(w);
    else if (this.behaviour === 7) this.croak(w);
    else if (this.behaviour === 8) this.die(w);
    if (this.dead) return;
    // FUN_00427d40: move; gravity while above the floor (not while stuck on the screen)
    const floor = w.floorAt?.(p[0], p[1], p[2]) ?? -Infinity;
    for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + this.vel[k]!);
    if (floor < p[1] && !(this.sflags & 8)) this.vel[1] = f32(this.vel[1] + GRAVITY);
    // FUN_00427db0: the mouth while flag 2, pose, motion counter
    if (this.sflags & 2) {
      const s = ++this.mouthCount % 0x3b;
      if (s === 0x3a) this.sflags |= 4;
      else this.sflags &= ~4;
      this.mouth = s < 0x1e && s !== 0x3a ? s : 0x3a - s;
    }
    this.rig.pose(this.place);
    if (!(this.flags & 0x4000000)) this.rig.modelOverride.set(2, 0xbcb + this.mouth);
    this.items = this.rig.draw();
    if (!(this.flags & 0x4000)) this.rig.counter++;
    const h = this.rig.rootPosition();
    this.worldAnchor = [h[0], h[1] + 1, h[2]];
    const a = transformPoint(w.view, this.worldAnchor);
    this.anchor = [a[0]!, a[1]!, a[2]!];
    if (!(this.flags & 0x10000)) {
      // FUN_00436f00(1.0) → FUN_004205d0
      w.active++;
      w.aims?.push({ pos: [...p], aim: [...this.worldAnchor], slot: this.player });
    }
  }

  private play(id: number, start = 0) {
    if (this.rig.motion !== id || start) this.rig.blendTo(id, start, 2);
  }

  private get motionEnded() {
    return this.rig.frame >= this.lib.frames(this.rig.motion);
  }

  /** FUN_00428080: when the behaviour is done (flag 1) take the next command, or decide. */
  private nextCommand(w: World) {
    if (!(this.sflags & 1)) return;
    this.sflags &= ~1;
    this.step = 0;
    const c = this.cmds[this.pc];
    if (c !== undefined && c !== -1) {
      this.pc++;
      this.behaviour = c;
      if (c === 0) {
        this.p6 = this.cmds[this.pc++] ?? 0;
        this.p7 = this.cmds[this.pc++] ?? 0;
        this.p8 = this.cmds[this.pc++] ?? 0x165;
      } else if (c === 3) this.p6 = s16((this.cmds[this.pc++] ?? 0) - this.place.angles[1]);
      return;
    }
    if (this.dist < 50) {
      // FUN_004b14c0 (attack timer) and the player's attack slot (one player: player 0)
      this.behaviour = 7;
      if ((w.attackTimer ?? 0) === 0 && !w.attackSlots[0]) {
        this.player = 0;
        w.attackSlots[0] = 1;
        this.behaviour = 6;
      }
      return;
    }
    const b = this.behaviour;
    if (b === 0 || b === 4 || b === 7) this.behaviour = 1;
    else if (b === 1 || b === 3) {
      const r = w.rand() % 6;
      this.behaviour = r === 0 ? 7 : r <= 2 ? 4 : 1;
    }
    if (this.behaviour === 1) {
      if (this.dist < 53) this.behaviour = 5;
      else if (this.dist < 76) this.behaviour = 2;
    }
  }

  /** Behaviour 0 (FUN_00428330). */
  private wait(w: World) {
    if (this.step === 0) {
      this.play(this.p8);
      this.step = 1;
    }
    if (w.camPath === this.p6 && this.p7 <= w.camTime) this.sflags |= 1;
  }

  /** Behaviours 1–3 (FUN_004283a0). */
  private hop(w: World) {
    const r = this.rig;
    if (this.step === 0) {
      if (this.behaviour !== 3) {
        const e = this.playerPos(w), rel = this.relAngle(e[0], e[2]);
        let lo = this.behaviour === 1 ? rel - 0x1800 : rel, span = this.behaviour === 1 ? 0x3000 : 0x1800;
        lo = Math.max(-0x2000, lo);
        span = Math.max(0, Math.min(0x2000, lo + span) - lo);
        this.p6 = lo > 0x2000 ? 0x2000 : lo + (w.rand() % (span + 1));
      }
      if (Math.abs(this.p6) < 0x1556) {
        this.play(0x164);
        this.step = 2;
        return;
      }
      this.play(this.p6 >= 0x1556 ? 0x166 : 0x167);
      this.step = 1;
      return;
    }
    if (this.step === 1) {
      if (!this.motionEnded) return;
      const d = r.motion === 0x166 ? 0x2000 : -0x2000;
      this.place.angles[1] = (this.place.angles[1] + d) & 0xffff;
      this.p6 = s16(this.p6 - d);
      if (Math.abs(this.p6) > 0x2000) return;
      this.play(0x164);
      this.step = 2;
      return;
    }
    if (this.step === 2) {
      if (r.frame !== 0x12) return;
      const a = (this.place.angles[1] + this.p6) / SEGA;
      const sn = Math.sin(a), cs = Math.cos(a);
      let speed: number;
      if (this.behaviour === 2) {
        const e = this.playerPos(w), p = this.place.pos;
        const after = Math.hypot(p[2] - cs * 26 - e[2], p[0] - sn * 26 - e[0]);
        speed = after >= 40 ? -1 : (this.dist - 40) * f32(-0.03846154);
      } else if (this.behaviour === 3) speed = -1;
      else speed = (10 - (w.rand() % 5)) * f32(-0.1);
      this.vel[0] = f32(speed * sn);
      this.vel[2] = f32(speed * cs);
      this.step = 3;
    }
    if (this.step === 3) {
      if (this.p6 !== 0) {
        const half = Math.trunc(this.p6 / 2);
        this.place.angles[1] = (this.place.angles[1] + half) & 0xffff;
        this.p6 = half;
      }
      if (r.frame === 0x2c) {
        this.vel[0] = this.vel[2] = 0;
        this.step = 4;
      }
      return;
    }
    if (this.motionEnded) this.sflags |= 1;
  }

  /** Behaviours 4 / 5 (FUN_00428a70). */
  private turn(w: World) {
    if (this.step === 0) {
      const e = this.playerPos(w);
      this.p6 = this.behaviour === 5 ? this.relAngle(e[0], e[2]) : 0;
      this.play(0x168);
      this.step = 1;
      return;
    }
    if (this.p6 !== 0) {
      const d = Math.max(-0x40, Math.min(0x40, this.p6));
      this.place.angles[1] = (this.place.angles[1] + d) & 0xffff;
      this.p6 -= d;
    }
    if (this.motionEnded) this.sflags |= 1;
  }

  /** Behaviour 6 (FUN_00428c00): the leap at the camera. */
  private attack(w: World) {
    const r = this.rig;
    if (this.step === 0) {
      const t = transformPoint(invert(w.view), [0, ((w.rand() % 3) - 1) * 3 - 3, -12.5]);
      this.target = [t[0]!, t[1]!, t[2]!];
      this.p6 = this.relAngle(this.target[0], this.target[2]);
      const a = (this.place.angles[1] + this.p6) / SEGA;
      this.target[0] = f32(Math.sin(a) * 3 + this.target[0]);
      this.target[2] = f32(Math.cos(a) * 3 + this.target[2]);
      if (this.p6 > 0x1000 || this.p6 < -0x1000) {
        this.play(this.p6 > 0 ? 0x166 : 0x167);
        this.step = 1;
        return;
      }
      this.play(0x162);
      this.step = 2;
      return;
    }
    if (this.step === 1) {
      if (!this.motionEnded) return;
      const d = r.motion === 0x166 ? 0x2000 : -0x2000;
      this.place.angles[1] = (this.place.angles[1] + d) & 0xffff;
      this.p6 = s16(this.p6 - d);
      if (Math.abs(this.p6) <= 0x1000) {
        this.play(0x162);
        this.step = 2;
      }
      return;
    }
    const p = this.place.pos;
    if (this.step === 2) {
      if (r.frame !== 0x1e) return;
      const k = f32(1 / 30);
      this.vel = [f32((this.target[0] - p[0]) * k), f32((this.target[1] - p[1]) * k - GRAVITY * 14.5), f32((this.target[2] - p[2]) * k)];
      this.sflags |= 2;
      this.step = 3;
    }
    if (this.step === 3) {
      if (this.p6 !== 0) {
        const half = Math.trunc(this.p6 / 2);
        this.place.angles[1] = (this.place.angles[1] + half) & 0xffff;
        this.p6 = half;
      }
      if (r.frame !== 0x3c) return;
      this.vel = [0, 0, 0];
      this.sflags |= 8;
      this.play(0x165);
      w.hitPlayer(Math.max(0, this.player), 1, 9);
      this.step = 4;
      return;
    }
    if (this.step === 4) {
      if (!(this.sflags & 4)) return;
      this.sflags &= ~0xe;
      this.rig.blendTo(0x162, 0x3d, 2);
      this.step = 5;
      return;
    }
    const floor = w.floorAt?.(p[0], p[1], p[2]) ?? -Infinity;
    if (p[1] <= floor) this.leave(w);
  }

  /** Off the screen and gone (behaviour 6's end). */
  private leave(w: World) {
    if (this.player >= 0) w.attackSlots[this.player] = 0;
    this.player = -1;
    w.attackers--;
    w.enemies--;
    this.dead = true;
  }

  /** Behaviour 7 (FUN_00429250). */
  private croak(w: World) {
    if (this.step === 0) {
      this.play(0x165);
      this.p6 = (w.rand() % 0x1a) + 0x40;
      this.p7 = this.p6 - (w.rand() % 0x1a);
      this.step = 1;
    }
    if (!(this.sflags & 2)) {
      if (this.p6 === this.p7) {
        this.sflags |= 2;
        this.play(0x165);
      }
    } else if (this.sflags & 4) {
      this.sflags &= ~6;
      this.play(0x165);
    }
    if (this.p6-- === 0) this.sflags |= 1;
  }

  /** Behaviour 8 (FUN_00429360): typed. */
  private die(w: World) {
    const p = this.place.pos;
    const floor = w.floorAt?.(p[0], p[1], p[2]) ?? -Infinity;
    if (this.step === 0) {
      this.rig.blendTo(0x163, 0, 2);
      this.flags &= ~0x4000;
      if (!(this.flags & 0x800000) || w.attackers !== 1) this.flags = (this.flags | 0x10000) >>> 0;
      w.attackers--;
      // knocked 0.5 a frame away from the camera
      const inv = invert(w.view), o = transformPoint(inv, [0, 0, 0]), f = transformPoint(inv, [0, 0, -0.5]);
      this.vel = [f32(f[0]! - o[0]!), f32(f[1]! - o[1]!), f32(f[2]! - o[2]!)];
      this.sflags = 0;
      if (this.player >= 0) w.attackSlots[this.player] = 0;
      this.step = 1;
      return;
    }
    if (this.step === 2) {
      if (this.p6-- !== 0) return;
      w.enemies--;
      this.dead = true;
      return;
    }
    if (p[1] <= floor) {
      p[1] = floor;
      if (this.vel[1] === 0) {
        this.vel[0] = f32(this.vel[0] * 0.8);
        this.vel[2] = f32(this.vel[2] * 0.8);
      } else {
        this.vel[1] = f32(this.vel[1] * -0.3);
        this.vel[0] = f32(this.vel[0] * 0.6);
        this.vel[2] = f32(this.vel[2] * 0.6);
        if (this.vel[1] < 0.05) this.vel[1] = 0;
      }
      if (Math.abs(this.vel[0]) < 0.05) this.vel[0] = 0;
      if (Math.abs(this.vel[2]) < 0.05) this.vel[2] = 0;
      if (this.vel.every((x) => x === 0) && this.rig.frame === this.lib.frames(this.rig.motion)) {
        this.vel[1] = f32(-0.035); // sinks
        this.p6 = 0xb4;
        this.step = 2;
      }
    }
    if (this.rig.frame === this.lib.frames(this.rig.motion) - 1) this.flags = (this.flags | 0x4000) >>> 0;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
