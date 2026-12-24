/**
 * The creature out of a skeleton-10 zombie's chest (set-up `FUN_0042c1f0` / `FUN_0042c2b0`, task `FUN_0042c3a0`; Stage 5),
 * started by the zombie's behaviour 0x19 (`FUN_00447150`). It lives in view space — it comes at the player whatever the
 * camera does — as models 0x207e … 0x20a5, one a frame, T(pos) · rotX(pitch), in the characters' light.
 *   0: at the zombie's joint 1, y + 1.5 (sound 0x3a16a9), in view space; aimed at the player, two playing at one of them
 *      (0.6 left or right).
 *   3: t from 0 by a step 0.08 shrinking ·0.925 a frame (never under 0.005): x and z from the start to the aim (z − 5),
 *      y = start · (1 − t) + sin(t · 36408.89); pitch −sin(distance / first distance · 0x8000) · 0x1000. Past t = 0.9 it
 *      holds for 30 frames and bites (FUN_004846d0(p, 1, 9)) → 4.
 *   4 / 6: missed (after the bite, pitching down from −0x200 a frame) / typed (from 0x100, the hit flash FUN_0041e0a0 5
 *      in front of it, sound 0x3b16a9): it falls, −0.010888 a frame, the turn ·1.01, held at ±0x4000; gone under −3.
 * One more enemy and attacker while it is there. Word flags 0x30000018, one word.
 */
import { identity, invert, mul, rotateXLocal, scaleLocal, transformPoint, translateLocal } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { hurtPlayer } from '../core/player.ts';
import type { ShotTarget } from '../core/shot.ts';
import { statsOf } from '../core/stats.ts';
import { pickVictim, playerCount } from '../core/two-players.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const SEGA = (2 * Math.PI) / 65536;
const sin = (a: number) => Math.sin((Math.trunc(a) & 0xffff) * SEGA);
const MODEL = 0x207e, MODELS = 0x28;

export class ChestCreature implements GameObject, WordOwner {
  static readonly models = Array.from({ length: MODELS }, (_, k) => MODEL + k);
  dead?: boolean;
  flags = 1;
  wordFlags = 0x30000018;
  hp = 1;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  private state: 3 | 4 | 6 = 3;
  private pos: Vec3;
  private readonly start: Vec3;
  private readonly aimX: number = 0;
  private readonly far: number;
  private readonly victim: number;
  private t = 0;
  private step = f32(0.08);
  private hold = 0;
  private frame = 0;
  private vy = 0;
  private pitch = 0;
  private turn = 0;
  private flash?: { pos: Vec3; frame: number };
  private items: DrawItem[] = [];

  /** `at`: the zombie's joint 1, in the world. */
  constructor(w: World, at: Vec3) {
    w.enemies++;
    w.attackers++;
    w.sound?.(0x3a16a9);
    this.pos = transformPoint(w.view, [at[0], f32(at[1] + 1.5), at[2]]) as Vec3;
    this.start = [...this.pos];
    this.far = Math.hypot(this.pos[0], this.pos[2]) || 1;
    this.victim = pickVictim(w);
    if (playerCount(w) === 2) this.aimX = this.victim === 0 ? -0.6 : 0.6;
    this.pose(w);
  }

  update(w: World) {
    const p = this.pos;
    if (this.state === 3) {
      this.frame++;
      if (this.flags & 8) {
        // typed or shot
        w.sound?.(0x3b16a9);
        const by = this.flags & 2 ? (this.flags & 4 ? w.rand() & 1 : 0) : 1;
        statsOf(w, by).shots = Math.min(0x7fff, statsOf(w, by).shots + 1);
        if ((w.settings?.blood ?? 0) < 2) this.flash = { pos: [p[0], p[1], f32(p[2] - 5)], frame: 0 };
        [this.state, this.frame, this.vy, this.turn] = [6, 0, 0, 0x100];
        this.wordFlags |= 0x400;
        this.dropWord = true;
        this.pose(w);
        return;
      }
      const s = this.start, t = this.t;
      p[0] = f32((this.aimX - s[0]) * t + s[0]);
      p[1] = f32(s[1] - s[1] * t + sin(t * 36408.890625));
      p[2] = f32(-s[2] * t + s[2] - 5);
      if (this.hold === 0) {
        this.pitch = -Math.trunc(sin((Math.hypot(p[0], p[2]) / this.far) * 0x8000) * 0x1000);
        this.t = f32(t + this.step);
        this.step = Math.max(f32(0.005), f32(this.step * f32(0.925)));
        if (this.t > 0.9) this.hold = 1;
      }
      if (this.hold > 0 && ++this.hold > 0x1e) {
        hurtPlayer(w, this.victim, 1, 9);
        [this.state, this.vy, this.turn] = [4, 0, -0x200];
      }
    } else {
      this.vy = f32(this.vy - f32(0.010888));
      p[1] = f32(p[1] + this.vy);
      this.pitch = Math.max(-0x4000, Math.min(0x4000, this.pitch + this.turn));
      this.turn = Math.trunc(this.turn * f32(1.01));
      if (p[1] <= -3) {
        w.enemies--;
        w.attackers--;
        this.flags = (this.flags & ~1) | 0x8000;
        this.wordFlags |= 0x400;
        this.dropWord = true;
        this.anchor = undefined;
        this.dead = true;
        this.items = [];
        return;
      }
    }
    this.pose(w);
  }

  /** FUN_004a83c0 ("DRILL IS OVER!", Drill mode's Final Exam): state 6 as it is — it falls, without the typed one's sound, flash and turn. */
  drop() {
    this.state = 6;
  }

  private pose(w: World) {
    const inv = invert(w.view), p = this.pos;
    this.items = [{ model: MODEL + (this.frame % MODELS), world: mul(rotateXLocal(translateLocal(identity(), ...p), this.pitch), inv), lightSet: 1 }];
    if (this.flash) {
      // FUN_0041e020: 25 frames at 0.3
      this.items.push({ model: 0x3a + this.flash.frame, world: mul(scaleLocal(translateLocal(identity(), ...this.flash.pos), 0.3, 0.3, 0.3), inv) });
      if (++this.flash.frame > 0x18) this.flash = undefined;
    }
    this.anchor = [...p];
    this.worldAnchor = transformPoint(inv, p) as Vec3;
    if (this.state === 3) {
      w.active++;
      w.aims?.push({ pos: [...this.worldAnchor], aim: [...this.worldAnchor], slot: this.victim });
    }
  }

  shotTargets(): ShotTarget[] {
    return this.state === 3 && this.anchor ? [{ view: this.anchor, radius: f32(0.8), obj: this }] : [];
  }

  wordDone(_w: World, player: number) {
    this.flags |= (1 << (player + 1)) | 8;
    this.hp = 0;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
