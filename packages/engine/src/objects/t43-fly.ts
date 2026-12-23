/**
 * Type 0x43 — a big fly (set-up `FUN_00433530`, task `FUN_00433890` → @005a1f7c[state], death `FUN_00435a80`;
 * Stage 2 blocks 5, 14). Record kind → its flight pattern (+0x228), record hp − 1 → its place in the group (+0x22c;
 * with one player kind 0 keeps only hp 1, the others hp ≤ 2). Word flags 0x414 (the word shows after 30 frames), hp 1,
 * radius 1.5; an enemy and an attacker. One fly at a time attacks (DAT_00a3effc).
 * Drawn (`FUN_00435440`, exact): T(pos) · rotY · rotZ · rotX, then
 *   · rotZ(0x4007) · rotY(0xdec8) · rotX(0x3ff9): the body 0xbf6 (0xbf7 dead), 0xbf8 + n (n = frame % 30), its head
 *     T(−0.5781, −0.4205, 0.0036) · rotZ(0x8863 − a) · rotY(0xffc0) · rotX(0xfff2) 0xc2f + |n − 15| (0 dead), and
 *     alive the legs T(1.8173, 0, 0) · rotZ · rotY 0xc28 with 0xc2b / 0xc29 at (0.0897, 0.4358, −0.012) /
 *     (0.0927, 0.4366, −0.012) · rotY(0xc041) · rotX(b + 0xd494 / c + 0x4ee0);
 *   the wings at (±0.3321, −0.0836, −0.0065) · rotZ(0xc000) · rotY(w + 0x3c0) · rotX(0xc000): 0xc2d / 0xc2c,
 *     T(0.6652, 0, 0) · rotZ(0xdb13) 0xbf5 / 0xbf4, T(0.681, 0, 0) 0xc3f / 0xc4f + frame % 15.
 * Flight (an approximation — the exe's steering FUN_00436110, its path splines @004e51f8 and most speeds are x87
 * temporaries the decompile does not show): it circles its place (kind 0 radius 5, 1: 12, 2: 6, 3: 8; +0x1f0 a frame),
 * steering 1/100 of the way a frame (speed at most 1.5, ×0.95); with the attack turn (after 90 + 20 · place frames)
 * it dives at the player (t + 0.02 … a frame, eased), hits within 5 (FUN_004846d0(p, 1, 9)), and pulls back to its
 * circle, the turn passing on.
 * Typed (flag 8): the impact flash, counts − 1, flag 0x1000000 (the dead body); it falls (−0.020415 a frame) away
 * from the camera, spinning, for 120 frames. Not ported: the room walls it bounces off (@005a1f00 …), the splash.
 */
import { pickVictim, playerCount } from '../core/two-players.ts';
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, transformPoint, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { WordOwner } from './wordbox.ts';
import type { ShotTarget } from '../core/shot.ts';
import { hurtPlayer } from '../core/player.ts';
import { ViewFlash } from './effects.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const SEGA = (2 * Math.PI) / 65536;
const sin = (a: number) => Math.sin(a * SEGA);
const cos = (a: number) => Math.cos(a * SEGA);
const RADIUS = [5, 12, 6, 8];

/** DAT_00a3effc per world: the place of the fly attacking, −1 none. */
const attacker = new WeakMap<World, number>();

const T = (m: Mat4, x: number, y: number, z: number) => translateLocal(m, f32(x), f32(y), f32(z));

export class Fly implements GameObject, WordOwner {
  dead?: boolean;
  flags = 1;
  wordFlags = 0x414;
  hp = 1;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  private readonly pos: Vec3;
  private readonly home: Vec3;
  private readonly kind: number;
  private readonly place: number;
  private v: Vec3 = [0, 0, 0];
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private orbit: number;
  private frame = 0;
  private wait: number;
  private diving = false;
  private t = 0;
  private start: Vec3 = [0, 0, 0];
  private dying = false;
  private counted = true;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    this.pos = [...rec.pos!] as Vec3;
    this.home = [...this.pos];
    this.kind = rec.kind & 3;
    this.place = Math.max(0, rec.hp - 1);
    this.orbit = (rec.angles?.[1] ?? 0) + this.place * 0x4000;
    this.wait = 90 + this.place * 20;
    w.enemies++;
    w.attackers++;
    if (!attacker.has(w)) attacker.set(w, -1);
  }

  private uncount(w: World) {
    if (!this.counted) return;
    this.counted = false;
    w.enemies--;
    w.attackers--;
  }

  update(w: World) {
    this.frame++;
    if (this.frame === 0x1e) this.wordFlags &= ~0x400;
    const p = this.pos, e = w.player ?? w.eye;
    if (this.dying) {
      this.v[1] = f32(this.v[1] - f32(0.020415));
      for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + this.v[k]!);
      this.pitch += 0x400;
      if (this.frame - this.t > 0x78) {
        this.dead = true;
        this.items = [];
        return;
      }
      return this.pose(w);
    }
    if (this.flags & 8) {
      if (this.anchor) w.addObject?.(new ViewFlash(this.anchor));
      w.sound?.(w.rand() & 1 ? 0x4117a9 : 0x4217a9);
      if (attacker.get(w) === this.place) attacker.set(w, -1);
      this.uncount(w);
      this.dying = true;
      this.t = this.frame;
      this.flags = (this.flags | 0x1000000 | 0x10000) >>> 0;
      this.wordFlags |= 0x400;
      this.anchor = undefined;
      const yaw = Math.atan2(p[0] - e[0], p[2] - e[2]);
      this.v = [f32(Math.sin(yaw) * 0.4 + this.v[0] * 0.4), f32(this.v[1] * 0.4), f32(Math.cos(yaw) * 0.4 + this.v[2] * 0.4)];
      return this.pose(w);
    }
    let target: Vec3;
    if (this.diving) {
      this.t = Math.min(1, this.t + 0.02);
      const k = this.t * this.t * (3 - 2 * this.t);
      target = [0, 1, 2].map((c) => f32(this.start[c]! + (e[c]! - this.start[c]!) * k)) as Vec3;
      for (let c = 0; c < 3; c++) {
        this.v[c] = f32(target[c]! - p[c]!);
        p[c] = target[c]!;
      }
      if (Math.hypot(p[0] - e[0], p[1] - e[1], p[2] - e[2]) < 5 || this.t >= 1) {
        hurtPlayer(w, pickVictim(w), 1, 9); // (p: FUN_00433530's victim)
        this.diving = false;
        attacker.set(w, -1);
        this.wait = 120 + (w.rand() % 60);
        this.v = [f32(-this.v[0] * 3), f32(0.3), f32(-this.v[2] * 3)];
      }
    } else {
      this.orbit = (this.orbit + 0x1f0) & 0xffff;
      const r = RADIUS[this.kind]!;
      target = [f32(this.home[0] + sin(this.orbit) * r), f32(this.home[1] + sin(this.frame * 0x300) * 1.5), f32(this.home[2] + cos(this.orbit) * r)];
      for (let c = 0; c < 3; c++) this.v[c] = f32((this.v[c]! + (target[c]! - p[c]!) * 0.01) * 0.95);
      const s = Math.hypot(...this.v);
      if (s > 1.5) for (let c = 0; c < 3; c++) this.v[c] = f32((this.v[c]! * 1.5) / s);
      for (let c = 0; c < 3; c++) p[c] = f32(p[c]! + this.v[c]!);
      if (--this.wait <= 0 && attacker.get(w) === -1 && this.frame > 0x1e) {
        attacker.set(w, this.place);
        this.diving = true;
        this.t = 0;
        this.start = [...p];
      }
    }
    // face the way it flies (the dive: the player), banking with the turn
    const want = Math.atan2(this.diving ? e[0] - p[0] : this.v[0], this.diving ? e[2] - p[2] : this.v[2]) / SEGA;
    let d = (((Math.round(want) - this.yaw) % 0x10000) + 0x18000) % 0x10000 - 0x8000;
    this.yaw = (this.yaw + Math.trunc(d / 10)) & 0xffff;
    this.roll = Math.trunc(-d / 4);
    this.pose(w);
  }

  private pose(w: World) {
    const p = this.pos, n = this.frame % 30, dead = this.dying;
    const flap = Math.trunc(sin(this.frame * 0x3800) * 0x1800);
    const leg = Math.trunc(sin(this.frame * 0x800) * 0x400);
    const m0 = rotateXLocal(rotateZLocal(rotateYLocal(translateLocal(identity(), ...p), this.yaw), this.roll), this.pitch);
    const items: DrawItem[] = [];
    const m1 = rotateXLocal(rotateYLocal(rotateZLocal(m0, 0x4007), 0xdec8), 0x3ff9);
    items.push({ model: dead ? 0xbf7 : 0xbf6, world: m1 }, { model: 0xbf8 + n, world: m1 });
    const head = rotateXLocal(rotateYLocal(rotateZLocal(T(m1, -0.5781, -0.4205, 0.0036), 0x8863 - leg), 0xffc0), 0xfff2);
    items.push({ model: 0xc2f + (dead ? 0 : n > 0xe ? 0x1e - n : n), world: head });
    if (!dead) {
      const legs = rotateYLocal(rotateZLocal(T(m1, 1.8173, 0, 0), leg), -leg);
      items.push({ model: 0xc28, world: legs });
      items.push({ model: 0xc2b, world: rotateXLocal(rotateYLocal(T(legs, 0.0897, 0.4358, -0.012), 0xc041), leg + 0xd494) });
      items.push({ model: 0xc29, world: rotateXLocal(rotateYLocal(T(legs, 0.0927, 0.4366, -0.012), 0xc041), -leg + 0x4ee0) });
    }
    for (const [x, a, b, c] of [[0.3321, 0xc2d, 0xbf5, 0xc3f], [-0.3321, 0xc2c, 0xbf4, 0xc4f]] as const) {
      const wing = rotateXLocal(rotateYLocal(rotateZLocal(T(m0, x, -0.0836, -0.0065), 0xc000), flap + 0x3c0), 0xc000);
      items.push({ model: a, world: wing });
      const tip = rotateZLocal(T(wing, 0.6652, 0, 0), 0xdb13);
      items.push({ model: b, world: tip });
      items.push({ model: c + (this.frame % 15), world: T(tip, 0.681, 0, 0) });
    }
    this.items = items;
    if (!dead) {
      this.worldAnchor = [...p];
      this.anchor = transformPoint(w.view, p) as Vec3;
    }
  }

  shotTargets(): ShotTarget[] {
    return !this.dying && this.anchor && !this.dead ? [{ view: this.anchor, radius: 1.5, obj: this }] : [];
  }

  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_00433530: with one player, kind 0 keeps only hp 1 and the other kinds hp ≤ 2. */
export function createType43(rec: SpawnRecord, w: World): GameObject | undefined {
  if (!rec.pos) return undefined;
  if (playerCount(w) < 2 && (rec.kind === 0 ? rec.hp >= 2 : rec.hp >= 3)) return undefined;
  if ((w.freeBoxSlots?.() ?? 1) < 1) return undefined;
  return new Fly(rec, w);
}
