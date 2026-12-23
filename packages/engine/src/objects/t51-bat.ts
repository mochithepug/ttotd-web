/**
 * Type 0x51 — a flying creature (set-up `FUN_00425e80`, task `FUN_00425fc0`; Stage 2 blocks 16, 24, 28). Models
 * 0x119f … 0x11b2 (wing beats, one a frame), scale 0.3. Record tail: f32 vx, f32 vz, f32 bob amplitude, i16 mode (0:
 * it has a reflection on the water — flag 4; 1: starts transparent), i16 kind (0 / 1 / 2 the swoop's shape; 6: no
 * creature — the tail's first float is the water level DAT_005fa5c8), i16 frames of state 0, i16 bobs before the
 * swoop, i16 swoop frames. Counts as an enemy and an attacker; word flags 0x20000014; radius 2.1.
 * FUN_00426010: its speed turned towards the player (vx · dx / d, vz · dz / d), yaw towards him.
 * States (+0x62, FUN_004267e0):
 *   0 FUN_00426860 — fly on by (vx, vz), alpha +0.02 to 1; after the state-0 frames → 1.
 *   1 FUN_004268f0 — bob: y = home y + sin(phase) · amplitude (not below home y), phase +0x333, every 0x50 frames a
 *     bob; pitch from 0xe000 +0xcc a frame. After the bobs, FUN_00426100: a free slot of four (DAT_00a118c0) at
 *     view (∓1.5, y, −6) (slots 1 / 3: y − 2; y 1 for kind 2; two playing: slots 0 / 1 are player 1's) — the swoop (2) over its frames from here to there;
 *     no slot free: it leaves (FUN_00427500: on at home height for 60 frames, then fades).
 *   2 FUN_00426a60 — the swoop: kind 0 x, z by the speed, y = start + sin(t·0x4000/n) · dy; kind 1 adds sin(t·0x8000/n)
 *     · 6; kind 2 x = start + sin(t·0x4000/n) · dx + sin(t·0x8000/n) · ±2, y, z by the speed. Within 8 of the player
 *     (FUN_004270d0) — a hit on him (FUN_004846d0(p, 1, 9)) — or after 2n frames → 3.
 *   3 FUN_00426c40 — 32 frames still, then 32 frames away (y − 0.4, x / z half speed), gone (both counts − 1).
 *   4 FUN_00426d70 — typed: falling (vy 0.4, −0.03266 a frame, away from the player at 1 / (2d)), spinning; into the
 *     water (or after 0x1900 frames) → 5 (an enemy fewer).
 *   5 FUN_00427020 — on the water: drifting, y = sin(·) · 0.2 + a level sinking 0.005 a frame; gone after 300 frames.
 * Typed or shot in states 0–3 (FUN_004264c0): sound 0x716a9; above the water → 4, under it → 5 at the water; an
 * attacker fewer, the slot freed, the word hidden (word flag 0x400).
 * Drawn: states 0 / 1 T(x, y − 0.4, z) · rotY(yaw) · rotX(pitch); 2 / 3 rotX(kind 2: −0x1000 − pitch; else
 * t·0x4000/n − 0x3d00); 4 rotX(pitch); 5 rotZ(0x4000) · rotX(yaw); · S(0.3); alpha +0x48 unless flag 4. Flag 4 and
 * under the water level: the reflection at the water + 0.07 (S(0.4, 0.01, 0.4)).
 * Water: a splash (FUN_00427810: models 0x1384 … 0x13a1 at the level − 0.4, turned to the camera) as a bob crosses the
 * surface (0.5 going under, 0.3 coming out), at the swoop's second frame (0.6) and when it falls in (0.8, with the
 * green pool FUN_00413050); two rings (FUN_00427910: 0xba8 at the level − 0.2) on state 5's second frame. Kind 1 falls
 * to the floor below it instead: on ground it lies still (sound 0x2616a9, no rings). Dead it is model 0xba6 (0xba7
 * typed under the water). Not ported: the score.
 */
import { playerCount, playersIn } from '../core/two-players.ts';
import { identity, invert, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { WordOwner } from './wordbox.ts';
import type { ShotTarget } from '../core/shot.ts';
import { BloodPool } from './blood-pool.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
/** FUN_00427170 / FUN_00427530: its shade on the water — the characters' light at a tenth. */
const SHADE: DrawItem['lightTint'] = { color: [f32(0.1), f32(0.1), f32(0.1)], set: 1 };
const SEGA = (2 * Math.PI) / 65536;
const sin = (a: number) => Math.sin(a * SEGA);
const angle = (x: number, z: number) => Math.round(Math.atan2(x, z) / SEGA) & 0xffff;

/** DAT_00a118c0: the four swoop slots. */
const slots = new WeakMap<World, number[]>();
const slotsOf = (w: World) => {
  let s = slots.get(w);
  if (!s) slots.set(w, (s = [0, 0, 0, 0]));
  return s;
};

export class FlyingCreature implements GameObject, WordOwner {
  dead?: boolean;
  flags = 0x80000001;
  wordFlags = 0x20000014;
  hp: number;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  /** +0x121: the player its swoop goes for; −1 before. */
  private victim = -1;
  dropWord?: boolean;
  private pos: Vec3;
  private home: Vec3;
  private v: Vec3 = [0, 0, 0];
  private start: Vec3 = [0, 0, 0];
  private delta: Vec3 = [0, 0, 0];
  private amp: number;
  private alpha = 1;
  private yaw = 0;
  private yawV = 0;
  private pitch = 0;
  private pitchV = 0;
  private state = 0;
  private n = 0;
  private phase = 0;
  private underwater = false;
  private reflect: boolean;
  private readonly kind: number;
  private model = 0x119f;
  private t = 0;
  private slot = -1;
  private bobs = 0;
  private readonly bobsAt: number;
  private readonly flyFrames: number;
  private readonly swoop: number;
  private side = 0;
  private level = 0;
  private leaving = false;
  private counted = true;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    const d = new DataView(rec.tail!.buffer, rec.tail!.byteOffset, rec.tail!.byteLength);
    this.hp = rec.hp;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.home = [...this.pos];
    this.amp = d.getFloat32(8, true);
    const mode = d.getInt16(0xc, true);
    this.kind = d.getInt16(0xe, true);
    this.flyFrames = d.getInt16(0x10, true);
    this.bobsAt = d.getInt16(0x12, true);
    this.swoop = Math.max(1, d.getInt16(0x14, true));
    this.reflect = mode === 0;
    if (mode === 1) this.alpha = 0;
    w.attackers++;
    w.enemies++;
    w.prefetchModels?.([0xba6, 0xba7, 0xba8, ...Array.from({ length: 30 }, (_, k) => 0x1384 + k)]);
    // FUN_00426010
    const p = w.eye;
    const dx = f32(p[0] - this.pos[0]), dz = f32(p[2] - this.pos[2]), dist = Math.hypot(dx, dz);
    const vx = d.getFloat32(0, true), vz = d.getFloat32(4, true);
    this.v = dist === 0 ? [f32(0.001), 0, f32(0.001)] : [f32((dx * vx) / dist), 0, f32((dz * vz) / dist)];
    this.yaw = angle(dx, dz);
  }

  private get water() {
    return this.level;
  }

  private cycle() {
    if (++this.model > 0x11b2) this.model = 0x119f;
  }

  private release(w: World) {
    if (this.slot >= 0) slotsOf(w)[this.slot] = 0;
    this.slot = -1;
  }

  private gone(w: World) {
    if (this.counted) {
      this.counted = false;
      w.enemies--;
      w.attackers--;
    }
    this.release(w);
    this.dead = true;
    this.items = [];
  }

  update(w: World) {
    this.level = w.creatureWater ?? 0;
    if (this.leaving) return this.leave(w);
    this.hit(w);
    const p = this.pos;
    switch (this.state) {
      case 0:
        p[0] = f32(p[0] + this.v[0]);
        p[2] = f32(p[2] + this.v[2]);
        this.underwater = p[1] < this.water;
        this.cycle();
        if (this.alpha < 1) this.alpha = f32(this.alpha + f32(0.02));
        if (++this.t >= this.flyFrames) [this.state, this.t, this.alpha] = [1, 0, 1];
        break;
      case 1: {
        const y = f32(sin(this.phase) * this.amp + this.home[1]);
        p[1] = y < this.home[1] ? this.home[1] : y;
        p[0] = f32(p[0] + this.v[0]);
        p[2] = f32(p[2] + this.v[2]);
        this.cycle();
        this.phase = (this.phase + 0x333) << 16 >> 16;
        if (++this.t === 0x50) [this.bobs, this.t, this.phase] = [this.bobs + 1, 0, 0];
        const under = p[1] < this.water;
        if (under !== this.underwater) this.splash(w, under ? 0.5 : 0.3, 0);
        this.underwater = under;
        if (this.t === 1) this.pitch = 0xe000;
        this.pitch = Math.min(this.pitch + 0xcc, 0xffff) & 0xffff;
        if (this.bobs === this.bobsAt && !this.takeSlot(w)) {
          // FUN_00427500: no slot — it flies on and fades
          this.counted = false;
          w.enemies--;
          w.attackers--;
          [this.leaving, this.t, this.alpha] = [true, 0, f32(0.4)];
        }
        break;
      }
      case 2: {
        const n = this.swoop, k = this.n;
        if (this.kind === 2) {
          p[2] = f32(p[2] + this.v[2]);
          p[1] = f32(p[1] + this.v[1]);
          p[0] = f32(sin(Math.trunc((k << 14) / n)) * this.delta[0] + sin(Math.trunc((k << 15) / n)) * this.side + this.start[0]);
        } else {
          p[0] = f32(p[0] + this.v[0]);
          p[2] = f32(p[2] + this.v[2]);
          let y = sin(Math.trunc((k << 14) / n)) * this.delta[1];
          if (this.kind === 1) y += sin(Math.trunc((k << 15) / n)) * 6;
          p[1] = f32(y + this.start[1]);
        }
        this.t++;
        this.cycle();
        if (++this.n > n - 1) this.n = n - 1;
        if (this.t === 2) this.splash(w, 0.6, 0);
        if (this.t > n * 2 - 1) this.retreat(w);
        // FUN_004270d0: near the player — the hit
        else {
          const e = w.eye;
          const d = Math.hypot(p[0] - e[0], p[1] - e[1], p[2] - e[2]);
          if (d < 8) {
            w.hitPlayer(this.victim, 1, 9);
            this.retreat(w);
          } else if (d > 200) this.retreat(w);
        }
        break;
      }
      case 3:
        if (this.t === 0x20) this.release(w);
        if (this.t > 0x1f && this.t < 0x40) {
          p[1] = f32(p[1] - f32(0.4));
          p[0] = f32(this.v[0] * 0.5 + p[0]);
          p[2] = f32(this.v[2] * 0.5 + p[2]);
        }
        if (this.t > 0x3f) return this.gone(w);
        this.t++;
        this.cycle();
        break;
      case 4: {
        const y = f32(p[1] + this.v[1]);
        this.v[1] = f32(this.v[1] - f32(0.03266));
        p[0] = f32(p[0] + this.v[0]);
        p[2] = f32(p[2] + this.v[2]);
        this.yaw = (this.yaw + this.yawV) & 0xffff;
        this.pitch = (this.pitch + this.pitchV) & 0xffff;
        this.t++;
        if (this.kind === 1) {
          // onto whatever is below it (FUN_00437100 from 10 above)
          const floor = w.floorHit?.(p[0], f32(p[1] + 10), p[2]);
          p[1] = y;
          if (!floor || y > floor.y) break;
          this.toWater(w);
          if (floor.material === 0) this.splash(w, 0.8, 1);
          else {
            this.grounded = true;
            this.level5 = floor.y;
            this.v = [0, 0, 0];
            this.yaw = 0;
            w.sound?.(0x2616a9);
          }
          this.pool(w, floor.material === 0 ? f32(this.water + f32(0.02)) : f32(floor.y + f32(0.2)));
        } else {
          p[1] = y;
          if (this.t <= 0x18ff && y > this.water) break;
          this.toWater(w);
          this.pool(w, f32(this.water + f32(0.02)));
          this.splash(w, 0.8, 1);
        }
        w.enemies--;
        this.counted = false;
        break;
      }
      case 5:
        p[0] = f32(p[0] + this.v[0]);
        p[1] = f32(sin(this.phase) * f32(0.2) + this.level5);
        this.level5 = f32(this.level5 - f32(0.005));
        p[2] = f32(p[2] + this.v[2]);
        if (this.t === 1 && !this.grounded) for (const s of [0.6, 0.3]) w.addObject?.(new Ripple([p[0], f32(this.water - f32(0.2)), p[2]], s));
        if (!this.grounded) {
          this.phase = (this.phase + 0x400) & 0xffff;
          this.yaw = (this.yaw + 0x40) & 0xffff;
        }
        if (++this.t > 299) {
          this.dead = true;
          this.items = [];
          return;
        }
        break;
    }
    this.pose(w);
  }

  private level5 = 0;

  /** Lying still on ground, not water (+0x6a & 2). */
  private grounded = false;

  /** FUN_00427810: a splash where it is; kind 0 / 1 the sound. */
  private splash(w: World, scale: number, kind: 0 | 1) {
    w.addObject?.(new BatSplash([this.pos[0], f32(this.water - f32(0.4)), this.pos[2]], f32(scale)));
    w.sound?.(kind ? 0x4116a9 : 0x4216a9);
  }

  /** FUN_00413050(…, 0.8): the green pool. */
  private pool(w: World, y: number) {
    if (w.screen === undefined) w.addObject?.(new BloodPool([this.pos[0], f32(y + f32(0.05)), this.pos[2]], 0, f32(0.8)));
  }

  /** The dead one's model: 0xba6 / 0xba7 in play, the living one's on the other screens. */
  private deadModel(w: World, model: number) {
    return w.screen === undefined ? model : 0x119f;
  }

  private toWater(w: World, model = 0xba6) {
    [this.state, this.t, this.model] = [5, 0, this.deadModel(w, model)];
    this.yaw = w.rand() & 0xffff;
    this.v = [f32(0.01), 0, f32(-0.01)];
    this.level5 = f32(this.water + f32(0.1));
    this.phase = 0;
  }

  private retreat(w: World) {
    [this.state, this.t] = [3, 0];
    void w;
  }

  /** FUN_00426100. */
  private takeSlot(w: World): boolean {
    const two = playerCount(w);
    if (two < 1) return false;
    const s = slotsOf(w);
    let k = w.rand() & 3;
    if (s[k] !== 0) {
      k = s.indexOf(0);
      if (k < 0) return false;
    }
    s[k] = 1;
    this.slot = k;
    this.victim = two === 2 ? (k < 2 ? 0 : 1) : playersIn(w) === 0 ? 0 : 1;
    const y0 = this.kind === 2 ? 1 : 0;
    const local: Vec3 = [k < 2 ? -1.5 : 1.5, k & 1 ? y0 - 2 : y0, -6];
    const at = transformPoint(invert(w.view), local);
    const p = this.pos;
    this.delta = [f32(at[0] - p[0] || 1), f32(at[1] - p[1]), f32(at[2] - p[2])];
    this.yaw = angle(this.delta[0], this.delta[2]);
    this.pitch = angle(this.delta[2], this.delta[1]);
    if (this.kind === 2) this.side = w.rand() % 10 < 5 ? -2 : 2;
    const n = this.swoop;
    this.v = [f32(this.delta[0] / n), f32(this.delta[1] / n), f32(this.delta[2] / n)];
    this.start = [...p];
    [this.state, this.t, this.n] = [2, 0, 0];
    this.alpha = 1;
    return true;
  }

  /** FUN_004264c0: typed (or shot). */
  private hit(w: World) {
    if (this.state > 3 || !(this.flags & 8)) return;
    w.sound?.(0x716a9);
    const p = this.pos;
    if (!this.underwater) {
      this.state = 4;
      this.model = this.deadModel(w, 0xba6);
      const e = w.eye;
      const dx = f32(p[0] - e[0]), dz = f32(p[2] - e[2]), d = Math.hypot(dx, dz) * 2;
      this.v = d === 0 ? [0, f32(0.4), 0] : [f32(dx / d), f32(0.4), f32(dz / d)];
      if (w.rand() % 100 < 0x32) {
        this.yawV = (w.rand() & 0xfff) + 0x4ff;
        this.pitchV = w.rand() & 0xff;
      } else {
        this.yawV = -0x4ff - (w.rand() & 0xfff);
        this.pitchV = -(w.rand() & 0xff);
      }
      this.t = 0;
    } else {
      p[1] = f32(this.water + f32(0.04));
      this.splash(w, 0.8, 1);
      w.enemies--;
      this.counted = false;
      this.toWater(w, 0xba7);
      this.pool(w, f32(this.water + f32(0.02)));
    }
    this.flags = (this.flags & ~8) | 0x10000;
    w.attackers--;
    this.release(w);
    this.wordFlags |= 0x400;
    this.dropWord = true;
  }

  /** FUN_00427530: no slot — on at home height, then fading. */
  private leave(w: World) {
    const p = this.pos;
    p[1] = this.home[1];
    p[0] = f32(p[0] + this.v[0]);
    p[2] = f32(p[2] + this.v[2]);
    this.cycle();
    if (++this.t >= 0x3c) {
      this.alpha = f32(this.alpha - f32(0.01));
      if (this.alpha <= 0) {
        this.dead = true;
        this.items = [];
        return;
      }
    }
    // under the water only its shade is drawn, shrinking
    this.items = this.reflect
      ? [{ model: this.model, world: scaleLocal(rotateYLocal(translateLocal(identity(), p[0], f32(this.water + f32(0.05)), p[2]), this.yaw), this.alpha, 0.01, this.alpha), lightTint: SHADE }]
      : [{ model: this.model, world: scaleLocal(rotateXLocal(rotateYLocal(translateLocal(identity(), ...p), this.yaw), this.pitch), 0.3, 0.3, 0.3), lightSet: 1 }];
    this.anchor = undefined;
  }

  private pose(w: World) {
    const p = this.pos;
    const items: DrawItem[] = [];
    let m;
    const base = (y: number) => rotateYLocal(translateLocal(identity(), p[0], y, p[2]), this.yaw);
    if (this.state === 2 || this.state === 3) {
      const ax = this.kind === 2 ? -0x1000 - this.pitch : Math.trunc((this.n << 14) / this.swoop) - 0x3d00;
      m = rotateXLocal(base(p[1]), ax);
    } else if (this.state === 4) m = rotateXLocal(base(p[1]), this.pitch);
    else if (this.state === 5) m = rotateXLocal(rotateZLocal(base(p[1]), 0x4000), this.yaw);
    else m = rotateXLocal(base(f32(p[1] - f32(0.4))), this.pitch);
    if (this.reflect && this.state < 4 && p[1] < this.water)
      items.push({ model: this.model, world: scaleLocal(base(f32(this.water + f32(0.07))), 0.4, 0.01, 0.4), lightTint: SHADE }); // flat on the water, nearly black
    const item: DrawItem = { model: this.model, world: scaleLocal(m, 0.3, 0.3, 0.3), lightSet: 1 };
    if (!this.reflect && this.alpha < 1) item.alpha = this.alpha;
    items.push(item);
    this.items = items;
    if (this.state <= 3) {
      this.worldAnchor = [...p];
      this.anchor = transformPoint(w.view, p) as Vec3;
      // FUN_004276d0: what the fight camera looks at
      if (this.state < 3 && !this.leaving) w.aims?.push({ pos: [...p], aim: [...p], slot: this.victim });
    } else this.anchor = undefined;
  }

  shotTargets(): ShotTarget[] {
    return this.state <= 3 && this.anchor && !this.dead && !this.leaving ? [{ view: this.anchor, radius: f32(2.1), obj: this }] : [];
  }

  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_00427880: a splash's models 0x1384 … 0x13a1, one a frame, facing the camera. */
class BatSplash implements GameObject {
  dead?: boolean;
  private n = -1;
  private items: DrawItem[] = [];
  private readonly pos: Vec3;
  private readonly s: number;

  constructor(pos: Vec3, s: number) {
    this.pos = pos;
    this.s = s;
  }

  update(w: World) {
    const model = 0x1384 + ++this.n;
    if (model > 0x13a1) {
      this.dead = true;
      this.items = [];
      return;
    }
    // T · S · rotY (a uniform scale)
    this.items = [{ model, world: rotateYLocal(scaleLocal(translateLocal(identity(), ...this.pos), this.s, this.s, this.s), w.camYaw & 0xffff) }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_00427970: a ring on the water (0xba8), widening by 0.02 and fading over 60 frames. */
class Ripple implements GameObject {
  dead?: boolean;
  private t = 0;
  private alpha = 1;
  private items: DrawItem[] = [];
  private readonly pos: Vec3;
  private s: number;

  constructor(pos: Vec3, s: number) {
    this.pos = pos;
    this.s = f32(s);
  }

  update() {
    if (this.t++ >= 0x3c) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.items = [{ model: 0xba8, world: scaleLocal(translateLocal(identity(), ...this.pos), this.s, f32(0.2), this.s), alpha: this.alpha }];
    this.s = f32(this.s + f32(0.02));
    this.alpha = f32(this.alpha - f32(1 / 60));
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Type 0x51: the creature, or (kind 6) the water level for them. */
export function createType51(rec: SpawnRecord, w: World): GameObject | undefined {
  const t = rec.tail;
  if (!t || t.byteLength < 0x16) return undefined;
  const d = new DataView(t.buffer, t.byteOffset, t.byteLength);
  if (d.getInt16(0xe, true) === 6) {
    w.creatureWater = d.getFloat32(0, true);
    slots.set(w, [0, 0, 0, 0]);
    return undefined;
  }
  return new FlyingCreature(rec, w);
}
