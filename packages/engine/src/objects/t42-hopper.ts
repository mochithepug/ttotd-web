/**
 * Type 0x42 — a pack of hopping blobs (set-up `FUN_0041cd30`, member task `FUN_0041d070`, death `FUN_0041e0f0`;
 * Stage 2 blocks 21, 26). Model 0x88b (0x88d + n landing), shadow 0x88c; drawn T(x, y + 1, z) · rotY(yaw) ·
 * rotX(pitch) · S(scale · 0.6).
 * Set-up: kinds 0 / 2 four members (five with two players), kind 1 as many as there are free word slots — and kind 1 also one big blob (`FUN_0041e470`) that falls from the record (model 0x88d) and is gone below
 * y 30. Member i at the record + (table @004de850 (kind 1: @004de878)[i] bytes · 0.1) in x / z, yaw @004de8b4[i] +
 * the record's, word flags 0x414 (hidden by 0x400 until it lands), hp 1, radius 2.2; an enemy and an attacker each.
 * One member at a time has the attack turn (DAT_005fa29c, first rand % n).
 * States (+0x198):
 *   0 wait @004de8a0[i] frames (block 21: circling (i + 5) about (−924, −1336), −0x80 a frame);
 *   1 fall (−0.01633 a frame) to the floor + 3.57 → the floor + 0.8;
 *   2 land: 25 frames of 0x88d + n → 3;
 *   3 crawl: 59 frames — forward along the yaw by (@004de498[t + 1] − @004de498[t]) · 0.01 · 0.6, scale
 *     (@004de510[t] · 0.0001 − 1) · k + 1 (k 0.3; 0.8 twice over in block 21); the word shows;
 *   4 wobble (scale eased 1/4 to sin / cos · 0.5 + 1.25 / 1), turning to the player by 1/10; with the turn: 10 frames
 *     easing to @004de6e8[0] → 5 (FUN_0041cfd0: the start kept);
 *   5 leap: 60 frames — from t 0x20 the path @004de5f8[t] (y, d) · 0.01: horizontal d · distance · 0.0001066, up
 *     y · |player y + 4 − start y| · 0.0687 · 0.6; pitch eased to the path's slope; scale @004de6e8[t]; at the end a
 *     hit on the player (FUN_004846d0(p, 1, 9)), bounced back (−5 × the last step, 10 × in y) → 6, the turn passes on;
 *   6 tumble back (pitch +0x600, gravity 0.02722) below the floor → gone (counts − 1).
 * Typed (flag 8): the impact flash, counts − 1, the turn passes on; the splat 0x8ab + n (×0.6), falling to the floor
 * and sinking 0.025 a frame, gone after 60 frames, with a splash (FUN_0042bf90) at the floor + 1.
 * (The exe splits one hit while still falling into halves, 0x8a6 / 0x8a7: only a gun can — its word shows once it has
 * landed.) Not ported: score.
 */
import { pickVictim, playerCount, victimPlaying } from '../core/two-players.ts';
import { identity, rotateXLocal, rotateYLocal, scaleLocal, transformPoint, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { WordOwner } from './wordbox.ts';
import type { ShotTarget } from '../core/shot.ts';
import { ViewFlash, WaterSplash } from './effects.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const SEGA = (2 * Math.PI) / 65536;
const angle = (x: number, z: number) => Math.round(Math.atan2(x, z) / SEGA);
const wrap = (a: number) => ((((a + 0x8000) % 0x10000) + 0x10000) % 0x10000) - 0x8000;

interface Pack {
  members: (Hopper | undefined)[];
  turn: number;
  live: number;
}

class Hopper implements GameObject, WordOwner {
  dead?: boolean;
  flags = 1;
  wordFlags = 0x414;
  hp = 1;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  /** +0x121: the player it leaps at, and +0x1dc: how far to their side. */
  private victim = 0;
  private aside = 0;
  private state = 0;
  private c = 0;
  private t: number;
  private yaw: number;
  private pitch = 0;
  private vy = 0;
  private v: Vec3 = [0, 0, 0];
  private scale: Vec3 = [1, 1, 1];
  private saved: Vec3 = [1, 1, 1];
  private start: Vec3 = [0, 0, 0];
  private last: Vec3 = [0, 0, 0];
  private dist = 0;
  private wob = 0;
  private again = false;
  private circle: number;
  private readonly floor: number;
  private counted = true;
  private items: DrawItem[] = [];
  private dying = false;

  private readonly pe: PeImage;
  readonly pos: Vec3;
  private readonly i: number;
  private readonly pack: Pack;

  constructor(w: World, pe: PeImage, pos: Vec3, yaw: number, i: number, pack: Pack) {
    this.pe = pe;
    this.pos = pos;
    this.i = i;
    this.pack = pack;
    this.yaw = yaw;
    this.t = w.rand() % 0x3c;
    this.circle = pe.i32(0x004de904 + i * 4) + 0x7800;
    this.floor = w.defaultFloor ?? pos[1];
    w.enemies++;
    w.attackers++;
  }

  private tbl(a: number, k: number) {
    return this.pe.i16(a + k * 2);
  }

  private passTurn() {
    const p = this.pack;
    if (p.live <= 0) return;
    const n = p.members.length;
    let k = (this.i + 1) % n;
    for (let g = 0; g < n && !p.members[k]; g++) k = (k + 1) % n;
    p.turn = k;
  }

  private uncount(w: World) {
    if (!this.counted) return;
    this.counted = false;
    w.enemies--;
    w.attackers--;
  }

  update(w: World) {
    if (this.dying) return this.splat(w);
    const p = this.pos, e = w.eye;
    if (this.flags & 8 && this.state !== 7) {
      if (this.anchor) w.addObject?.(new ViewFlash(this.anchor));
      this.uncount(w);
      w.sound?.(w.rand() & 1 ? 0x3619a9 : 0x3719a9);
      this.pack.members[this.i] = undefined;
      this.pack.live--;
      this.passTurn();
      this.dying = true;
      this.c = 0;
      this.t = 0;
      this.pitch = 0;
      this.vy = f32(-0.15);
      this.wordFlags |= 0x400;
      this.anchor = undefined;
      // (each member's a little higher: i · @004dd5bc)
      w.sound?.(w.stage === 1 ? 0x118a9 : 0x119a9); // FUN_0042bf90
      w.addObject?.(new WaterSplash([p[0], f32(f32(this.i * this.pe.f32(0x004dd5bc)) + this.floor + 1), p[2]], this.yaw, 1));
      return this.splat(w);
    }
    switch (this.state) {
      case 0:
        if (w.block === 0x15) {
          const r = this.i + 5;
          p[0] = f32(r * Math.sin(this.circle * SEGA) - 924);
          p[2] = f32(r * Math.cos(this.circle * SEGA) - 1336);
          this.circle -= 0x80;
        }
        if (++this.c > this.pe.u8(0x004de8a0 + this.i)) [this.c, this.state] = [0, 1];
        break;
      case 1:
        this.vy = f32(this.vy - f32(0.01633));
        p[1] = f32(p[1] + this.vy);
        if (p[1] < this.floor + 3.57) {
          p[1] = f32(this.floor + f32(0.8));
          [this.pitch, this.c, this.state] = [0, 0, 2];
          w.sound?.(w.rand() & 1 ? 0x2119a9 : 0x2019a9);
        }
        break;
      case 2:
        if (++this.c > 0x18) [this.t, this.state] = [8, 3];
        break;
      case 3: {
        this.wordFlags &= ~0x400;
        const k = w.block === 0x15 ? f32(0.8) : f32(0.3);
        const t = this.t;
        if (t < 0x3b) {
          const step = f32((this.tbl(0x004de49a, t) - this.tbl(0x004de498, t)) * 0.01 * 0.6);
          p[0] = f32(Math.sin(this.yaw * SEGA) * step * k + p[0]);
          p[2] = f32(Math.cos(this.yaw * SEGA) * step * k + p[2]);
          for (let a = 0; a < 3; a++) this.scale[a] = f32((this.tbl(0x004de510 + a * 2, t * 3) * f32(0.0001) - 1) * k + 1);
        }
        if (++this.t > 0x3a) {
          if (w.block === 0x15 && !this.again) [this.again, this.t] = [true, 0];
          else {
            [this.c, this.state] = [0, 4];
            this.saved = [...this.scale];
          }
        }
        break;
      }
      case 4: {
        this.wob = (this.wob + 0x800) & 0xffff;
        const s = f32(Math.sin(this.wob * SEGA) * 0.5 + 1.25), c = f32(Math.cos(this.wob * SEGA) * 0.5 + 1);
        this.scale = [f32((s - this.saved[0]) * 0.25 + this.saved[0]), f32((c - this.saved[1]) * 0.25 + this.saved[1]), f32((s - this.saved[2]) * 0.25 + this.saved[2])];
        const want = angle(p[0] - e[0], p[2] - e[2]) + this.aside;
        this.yaw = (this.yaw & 0xffff) + Math.trunc(wrap(want - this.yaw) / 10);
        if (this.pack.turn === this.i) {
          const f = this.c;
          for (let a = 0; a < 3; a++) this.scale[a] = f32((this.tbl(0x004de6e8 + a * 2, 0) * f32(0.0001) - this.saved[a]!) * f * 0.1 + this.saved[a]!);
          if (++this.c > 9) {
            this.start = [...p];
            [this.c, this.t, this.state] = [0, 0, 5];
            // FUN_0041cfd0: the victim; with two playing it leaps to their side
            this.victim = pickVictim(w);
            this.aside = playerCount(w) === 2 ? this.victim * 0x800 - 0x400 : 0;
            this.yaw = angle(p[0] - e[0], p[2] - e[2]) + this.aside;
            this.dist = Math.hypot(e[0] - p[0], e[2] - p[2]);
          }
        }
        break;
      }
      case 5: {
        const t = this.t;
        if (t > 0x1f) {
          const y = this.tbl(0x004de5f8, t * 2) * 0.01, d = this.tbl(0x004de5fa, t * 2) * 0.01;
          p[0] = f32(d * Math.sin(this.yaw * SEGA) * this.dist * f32(0.00010657459) + this.start[0]);
          p[2] = f32(d * Math.cos(this.yaw * SEGA) * this.dist * f32(0.00010657459) + this.start[2]);
          let h = (e[1] + 4) - this.start[1];
          if (h < 0) h = -h;
          p[1] = f32(y * h * f32(0.0686799) * 0.6 + this.start[1]);
          if (t < 0x3a) {
            const dy = (this.tbl(0x004de5fc, t * 2) - this.tbl(0x004de5f8, t * 2)) * 0.01;
            const dd = -(this.tbl(0x004de5fe, t * 2) - this.tbl(0x004de5fa, t * 2)) * 0.01;
            const want = angle(dy, dd);
            this.pitch += Math.trunc(wrap(want - this.pitch) / 4);
          }
        }
        for (let a = 0; a < 3; a++) this.scale[a] = f32(this.tbl(0x004de6e8 + a * 2, t * 3) * f32(0.0001));
        if (++this.t > 0x3b) {
          if (victimPlaying(w, this.victim)) w.hitPlayer(this.victim, 1, 9);
          this.v = [f32((p[0] - this.last[0]) * -5), f32((p[1] - this.last[1]) * 10), f32((p[2] - this.last[2]) * -5)];
          this.state = 6;
          this.passTurn();
        }
        break;
      }
      case 6:
        this.pitch += 0x600;
        this.v[1] = f32(this.v[1] - f32(0.02722));
        for (let a = 0; a < 3; a++) p[a] = f32(p[a]! + this.v[a]!);
        if (p[1] < this.floor) {
          this.uncount(w);
          this.pack.members[this.i] = undefined;
          this.pack.live--;
          this.dead = true;
          this.items = [];
          return;
        }
        break;
    }
    this.last = [...p];
    this.pose(w);
  }

  private body(): ReturnType<typeof identity> {
    const k = 0.6;
    return scaleLocal(rotateXLocal(rotateYLocal(identity(), this.yaw), this.pitch), this.scale[0] * k, this.scale[1] * k, this.scale[2] * k);
  }

  private pose(w: World) {
    const p = this.pos, m = this.body();
    const at = (x: number, y: number, z: number, s?: Vec3) => {
      let t = translateLocal(identity(), x, y, z);
      if (s) t = scaleLocal(t, ...s);
      const o = new Float32Array(16) as typeof m;
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        let v = 0;
        for (let k = 0; k < 4; k++) v += m[r * 4 + k]! * t[k * 4 + c]!;
        o[r * 4 + c] = v;
      }
      return o;
    };
    const model = this.state === 2 ? 0x88d + Math.min(this.c, 0x18) : 0x88b;
    this.items = [
      { model, world: at(p[0], p[1] + 1, p[2]) },
      { model: 0x88c, world: at(p[0], this.floor + 2, p[2], [1, 0.1, 1]), alpha: 0.5, ...(w.block === 0x1a ? { lightSet: 1 as const } : {}) }, // FUN_0041dff0
    ];
    const a: Vec3 = [p[0], f32(p[1] + 1.25), p[2]];
    this.worldAnchor = a;
    this.anchor = transformPoint(w.view, a) as Vec3;
    w.aims?.push({ pos: [...p], aim: [...a], slot: this.victim }); // FUN_004205d0: the fight camera
  }

  /** FUN_0041e0f0: the splat. */
  private splat(w: World) {
    const p = this.pos;
    if (p[1] <= this.floor) p[1] = f32(p[1] - f32(0.025));
    else {
      p[1] = f32(p[1] + this.vy);
      this.vy = f32(this.vy - f32(0.02722));
    }
    const m = scaleLocal(rotateYLocal(translateLocal(identity(), p[0], p[1] + 1, p[2]), this.yaw), 0.6, 0.6, 0.6);
    this.items = [{ model: 0x8ab + this.t, world: m }];
    if (this.t < 0x15) this.t++;
    if (++this.c > 0x3c) {
      this.dead = true;
      this.items = [];
    }
  }

  shotTargets(): ShotTarget[] {
    return !this.dying && this.anchor && !this.dead ? [{ view: this.anchor, radius: f32(2.2), obj: this }] : [];
  }

  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Kind 1's big blob (FUN_0041e470): it falls from the record and is gone below y 30. */
class BigBlob implements GameObject {
  dead?: boolean;
  flags = 1;
  private vy = 0;
  private items: DrawItem[] = [];
  private view?: Vec3;
  private readonly pos: Vec3;
  private readonly yaw: number;
  constructor(pos: Vec3, yaw: number) {
    this.pos = pos;
    this.yaw = yaw;
  }
  update(w: World) {
    if (this.flags & 8) {
      this.dead = true;
      return;
    }
    this.vy = f32(this.vy - f32(0.02722));
    this.pos[1] = f32(this.pos[1] + this.vy);
    if (this.pos[1] < 30) {
      this.dead = true;
      return;
    }
    this.items = [{ model: 0x88d, world: rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw) }];
    this.view = transformPoint(w.view, this.pos) as Vec3;
  }
  shotTargets(): ShotTarget[] {
    return this.view && !this.dead ? [{ view: this.view, radius: 3, obj: this }] : [];
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

export function createType42(rec: SpawnRecord, w: World): GameObject | undefined {
  const pe = w.pe;
  if (!pe || !rec.pos) return undefined;
  const kind = rec.kind;
  // FUN_0041cd30: kinds 0 / 2 four (five with two playing), kind 1 unbounded — at most the free word slots (FUN_0041ac10)
  const free = w.freeBoxSlots?.() ?? 14;
  const n = Math.min(kind === 1 ? 20 : playerCount(w) > 1 ? 5 : 4, free);
  if (n <= 0) return undefined;
  const pack: Pack = { members: [], turn: 0, live: n };
  pack.turn = w.rand() % n;
  const yaw = rec.angles?.[1] ?? 0;
  const out: GameObject[] = [];
  if (kind === 1) out.push(new BigBlob([...rec.pos] as Vec3, yaw));
  const table = kind === 0 ? 0x004de850 : 0x004de878;
  for (let i = 0; i < n; i++) {
    const x = (pe.u8(table + i * 2) << 24) >> 24, z = (pe.u8(table + i * 2 + 1) << 24) >> 24;
    const pos: Vec3 = [f32(x * f32(0.1) + rec.pos[0]), rec.pos[1], f32(z * f32(0.1) + rec.pos[2])];
    const h = new Hopper(w, pe, pos, (pe.i32(0x004de8b4 + i * 4) + yaw) & 0xffff, i, pack);
    pack.members.push(h);
    out.push(h);
  }
  // the first is returned (the spawn gives it its word box); the others through w.addObject (which attaches theirs)
  const [first, ...rest] = out;
  for (const o of rest) w.addObject?.(o);
  return first;
}
