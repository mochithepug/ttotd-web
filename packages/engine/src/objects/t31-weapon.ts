/**
 * The weapon an agile zombie throws — skeleton 0x16's maracas, 0x18's blue blades (task `FUN_0043f7e0`, made by
 * `FUN_0043f4c0` in behaviour 31; the hand is left empty): its own word box (flags 0x38000A12, as the thrown items), states @005a2154.
 * - 0 `FUN_0043ecf0`: from the hand to 4 in front of the camera (`FUN_0043f3b0`) at @005ea6e8[rank] × 1.2 a frame,
 *   turning 0x2400 a frame (the left hand one way, the right the other); there it hits (FUN_004846d0(p, 1, 6)), sticks
 *   to the view for 30 frames, blinks for 60 and ends, freeing the attack slot.
 * - 1 `FUN_0043f010`: typed — an effect (3, or 0x51 for skeleton 0x18's), the slot freed, and after 5 frames it flies
 *   off to a random point near where it was, spinning about x, for up to 180 frames.
 * Skeleton 0x18's leaves a trail while it flies (`FUN_0043f9c0`: every 5 frames, at most 10; `FUN_0043fac0`: 15 frames,
 * the light −1/15 a frame).
 */
import { identity, invert, rotateXLocal, rotateYLocal, rotateZLocal, transformPoint, translateLocal, type Mat4 } from '@ttotd/formats';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { statsOf } from '../core/stats.ts';
import { gameCount } from '../core/two-players.ts';
import { GroundEffect } from './effects.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

function placed(pos: Vec3, ang: Vec3): Mat4 {
  return rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...pos), ang[2] & 0xffff), ang[1] & 0xffff), ang[0] & 0xffff);
}

export class ThrownWeapon implements GameObject, WordOwner {
  readonly model: number;
  /** The player it flies at (+0x121), whose attack slot it holds. */
  readonly player: number;
  pos: Vec3;
  /** +0x64 / +0x68 / +0x6c. */
  angles: Vec3 = [0, 0, 0];
  flags = 0x80000001;
  wordFlags = 0x38000a12;
  hp = 1;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dead?: boolean;
  /** 0 flying, 1 typed. */
  behaviour = 0;
  state = 0;
  /** +0x136c: the trail's pieces alive. */
  trails = 0;
  private readonly left: boolean;
  private readonly fire: boolean;
  /** +0x1368: a turn about x it is always drawn with. */
  private readonly tilt: number;
  private spin = 0x2400;
  private vel: Vec3 = [0, 0, 0];
  private target: Vec3 = [0, 0, 0];
  private frames = 0;
  private timer = 0;
  private wait = 4;
  private visible = true;
  private holding = true;

  /** `joint`: the hand (5 left, 8 right); `skeleton`: the thrower's (0x16 or 0x18). */
  constructor(o: { pos: Vec3; model: number; player: number; joint: number; skeleton: number }) {
    this.pos = [...o.pos];
    this.model = o.model;
    this.player = Math.max(0, o.player);
    this.left = o.joint === 5;
    this.fire = o.skeleton === 0x18;
    this.tilt = this.fire ? 0 : 0x600;
  }

  /** FUN_0043f3b0: 4 in front of the camera (0.6 to the player's side with two). */
  private frontOfCamera(w: World): Vec3 {
    const x = gameCount(w) === 2 ? (1 - 2 * this.player) * f32(-0.6) : 0;
    const p = transformPoint(invert(w.view), [x, 0, -4]);
    return [f32(p[0]!), f32(p[1]!), f32(p[2]!)];
  }

  private freeSlot(w: World) {
    if (this.holding) w.attackSlots[this.player] = 0;
    this.holding = false;
  }

  wordDone(w: World, player: number) {
    if (this.behaviour === 1 || this.flags & 0x4000000) return;
    statsOf(w, player).shots++;
    this.behaviour = 1;
    this.state = 0;
    this.wordFlags = ((this.wordFlags & ~0x200) | 0x400) >>> 0;
  }

  update(w: World) {
    if (this.behaviour === 0) this.fly(w);
    else this.breakOff(w);
    if (this.dead) return;
    const v = transformPoint(w.view, this.pos);
    this.anchor = [v[0]!, v[1]!, v[2]!];
    this.worldAnchor = [...this.pos];
    if (this.fire && (this.behaviour === 1 || this.state < 2) && --this.wait < 0) {
      if (this.trails < 10) {
        this.trails++;
        w.addObject?.(new WeaponTrail(this, placed(this.pos, this.drawn())));
      }
      this.wait = 4;
    }
    if (this.behaviour === 0 && !(this.flags & 0x4000000)) {
      w.active++;
      w.aims?.push({ pos: [...this.pos], aim: [...this.pos], slot: this.player });
    }
  }

  private fly(w: World) {
    const p = this.pos;
    if (this.state === 0) {
      const t = (this.target = this.frontOfCamera(w));
      const speed = f32((w.pe?.f32(0x005ea6e8 + (w.words?.effectiveRank ?? 0) * 4) ?? f32(0.15)) * f32(1.2));
      this.frames = f32(Math.hypot(t[0] - p[0], t[1] - p[1], t[2] - p[2]) / speed);
      if (this.frames > 0) this.vel = [f32((t[0] - p[0]) / this.frames), f32((t[1] - p[1]) / this.frames), f32((t[2] - p[2]) / this.frames)];
      w.sound?.(0x5117a9);
      this.state = 1;
    }
    if (this.state === 1) {
      this.angles[1] = (this.angles[1] + (this.left ? this.spin : -this.spin)) & 0xffff;
      for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + this.vel[k]!);
      this.frames = f32(this.frames - 1);
      if (this.frames > 0) return;
      w.hitPlayer(this.player, 1, 6);
      // stuck to the view: no box, facing the player, a small random turn
      this.flags = (this.flags | 0x400c000) >>> 0;
      this.wordFlags = ((this.wordFlags & ~0x200) | 0x400) >>> 0;
      const e = w.player ?? w.eye;
      this.angles[0] = 0;
      this.angles[1] = toAngle(Math.atan2(e[0] - p[0], e[2] - p[2]));
      if (this.fire) {
        if (gameCount(w) === 2 && this.player === (this.left ? 1 : 0)) this.angles[1] += 0x8000;
      } else {
        const sign = 1 - 2 * (w.rand() & 1);
        this.angles[0] = (sign * (w.rand() & 2) * 0x100) & 0xffff;
      }
      this.angles[1] = (this.angles[1] + (this.left ? -1 : 1) * (w.rand() & 5) * 0x100) & 0xffff;
      this.timer = 0x1e;
      w.sound?.(0x5217a9);
      this.state = 3;
    }
    this.pos = this.frontOfCamera(w);
    if (this.state === 4) this.visible = this.timer % 2 === 0;
    if (--this.timer >= 1) return;
    if (this.state === 3) {
      this.state = 4;
      this.timer = 0x3c;
      return;
    }
    this.freeSlot(w);
    this.dead = true;
  }

  private breakOff(w: World) {
    const p = this.pos;
    if (this.state === 0) {
      w.addObject?.(new GroundEffect(w, { pos: [...p], kind: this.fire ? 0x51 : 3, facing: 1 }));
      this.flags = (this.flags | 0x4008000) >>> 0;
      this.freeSlot(w);
      const v = transformPoint(w.view, p);
      const off = () => {
        const sign = 1 - 2 * (w.rand() & 1);
        return ((w.rand() % 10) + 1) * 10 * sign;
      };
      const t = transformPoint(invert(w.view), [v[0]! + off(), v[1]! + off(), v[2]!]);
      this.target = [f32(t[0]!), f32(t[1]!), f32(t[2]!)];
      this.spin = Math.trunc((1 - 2 * (w.rand() & 1)) * this.spin * f32(1.3));
      w.sound?.(0x5217a9);
      w.sound?.(0x1116a9);
      this.timer = 5;
      this.state = 2;
    }
    if (this.state === 2) {
      if (--this.timer > 0) return;
      this.state = 3;
      this.timer = 0;
    }
    const d = [0, 1, 2].map((k) => f32(this.target[k]! - p[k]!));
    const len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
    const speed = f32((w.pe?.f32(0x005ea6e8 + (w.words?.effectiveRank ?? 0) * 4) ?? f32(0.15)) * f32(1.2));
    for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + f32((d[k]! / len) * speed));
    this.angles[0] = (this.angles[0] + (this.left ? -this.spin : this.spin)) & 0xffff;
    if (++this.timer >= 0xb4 || d.every((x) => Math.abs(x) <= speed)) this.dead = true;
  }

  private drawn(): Vec3 {
    return [this.angles[0] + this.tilt, this.angles[1], this.angles[2]];
  }

  draw(): DrawItem[] {
    if (!this.visible || this.dead) return [];
    return [{ model: this.model, world: placed(this.pos, this.drawn()) }];
  }
}

/** FUN_0043fac0: a piece of the weapon's trail — models 0x23b1 / 0x23b2, 15 frames, darker each frame. */
class WeaponTrail implements GameObject {
  dead?: boolean;
  private left = 0xf;
  private v = 0.75;
  private items: DrawItem[] = [];
  private readonly weapon: ThrownWeapon;
  private readonly world: Mat4;
  constructor(weapon: ThrownWeapon, world: Mat4) {
    this.weapon = weapon;
    this.world = world;
  }
  update() {
    if (--this.left < 0 || this.weapon.flags & 0x4000) {
      this.weapon.trails--;
      this.dead = true;
      this.items = [];
      return;
    }
    this.v = f32(this.v - f32(1 / 15));
    const v = Math.max(0, this.v);
    this.items = [{ model: this.weapon.model === 0x23ae ? 0x23b1 : 0x23b2, world: this.world, lightTint: { color: [v, v, v] } }];
  }
  draw(): DrawItem[] {
    return this.items;
  }
}
