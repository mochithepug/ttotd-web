/**
 * The Stage 5 boss (type 0x32, set-up `FUN_00470a20`, task `FUN_0046db80`; blocks 7 / 9) — a flyer. Decoded in
 * re/notes/stage5-boss.md; here the typing flow:
 *   0  on object path 0x1a2 at the camera time (from 0x1a4), then flags 0x16 and 0x17 → 1
 *   1  to (580.75, −65, −8832) in 145 frames, the life bar → phase 0 (state @005b8758[0] = 8)
 *   8  circles the player (@005b8800: four points 120 out, 20 up; a leg in @005b8830[rank][0] frames, a rest of [1],
 *      [2] legs), words (0, 600) and its fixed box (word flag 0x4000) with danger 1 − legs / (n − 1); a word typed →
 *      −15 hp and the flinch (5), then 8 again; the legs done → the dash (9)
 *   9  dashes to 28 in front of the player in @005b8830[rank][3] frames (motion 0x86, a kind-2 minion with it, sound
 *      0x4817a9 in the last 30) and hits (FUN_004846d0(p, 1, 7)), rank − 3 → 8
 *   5  the flinch (0x8a / 0x8b, then 0x8f); below the phase's threshold (max / 10 · @005b875c: 8.5, 7.5, 6, 4.5, 0) the
 *      next phase — phase 4 is 10
 *   10 the last phase: the card 0xdb1, to (580, −3, −8677), then it rises (vy 0.2, motion 0x96) and from frame 0xa5
 *      throws minions (kind 4 with a word each, the first three; then kind 5 without; at most @005b8990[rank] = 10); three
 *      minions typed → words (0, 700), it rises again and at 0xa5 is hit (−20 hp); back in 40 frames, rank + 1, again
 *   2 / 3 / 4  the death: bursts, then away along object path 0x1a3, flag 0x1e, gone (+1300 points)
 * Minions (FUN_004701b0 → FUN_00470390): model 0xb39 → 0xb6a, growing to 1.6; kind 4 / 5 appear between its hands
 * (joints 8 / 5) at the throw frame, fly to a random screen point (kind 5 from off screen, ×1.25 the time) in
 * @005b8940[rank] frames and hit the player if still on screen; kind 2 rides the dash.
 Also: its trail copies (FUN_0046ec90), hit sparks (FUN_00412010 kinds 0x50 / 0x35), death bursts (model 0xc8a) and
 * its draw hook's flickering models (FUN_00470bb0), its aura and sparks of the last phase (FUN_0046f4c0, FUN_0046f640),
 * the minions' trails (FUN_004708d0), the red flashes of a hit and the warm light from its hands (FUN_00471080).
 * One wrong key while it circles (word flag 0x200000, FUN_004b3e50) and it dashes at once at the player who typed it,
 * the warning 0xb84 blinking (FUN_004b3e70). Its dash waits for a free attack slot (FUN_004712c0).
 * Not ported: states 6 / 7 (not reached by @005b8758).
 */
import { gameCount, hitPlaying, playerCount, victimPlaying, zombieVictim } from '../core/two-players.ts';
import { identity, invert, lookAngles, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { addPoints, statsOf } from '../core/stats.ts';
import { BossFile } from './boss-file.ts';
import { LifeBar } from './life-bar.ts';
import { GroundEffect } from './effects.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

export class Stage5Boss implements GameObject, WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement;
  dead?: boolean;
  flags: number;
  wordFlags = 0x4204004;
  hp = 300;
  readonly maxHp: number;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  danger = 1;
  dropWord?: boolean;
  state: number;
  sub = 0;
  /** +0x131e: 1 circling, 3 the last phase, −1 dying. */
  private mode = 0;
  /** +0x1368 phase, +0x1322 its rank, +0x136c hits allowed. */
  private phase = 0;
  rank = 0;
  private hitsLeft = 1;
  private vel: Vec3 = [0, 0, 0];
  private target: Vec3 = [0, 0, 0];
  private t = 0;
  private leg = 0;
  private legs = 0;
  private dir = 1;
  private firstCircle = true;
  /** +0x1354 minions alive, DAT_0081827c minions typed, +0x132c thrown in this throw. */
  minions = 0;
  typed = 0;
  private thrown = 0;
  readonly ex: { u8(o: number): number; i8(o: number): number; f32(o: number): number; i32(o: number): number };
  private items: DrawItem[] = [];
  readonly pe: PeImage;

  constructor(rec: SpawnRecord, w: World) {
    const pe = (this.pe = w.pe!);
    const t = rec.tail ?? new Uint8Array(0x40);
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.ex = {
      u8: (o) => (o < t.byteLength ? t[o]! : 0),
      i8: (o) => (o < t.byteLength ? (t[o]! << 24) >> 24 : 0),
      f32: (o) => (o + 4 <= t.byteLength ? dv.getFloat32(o, true) : 0),
      i32: (o) => (o + 4 <= t.byteLength ? dv.getInt32(o, true) : 0),
    };
    const skel = this.ex.i8(0);
    this.place = { pos: [...(rec.pos ?? [0, 0, 0])], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[skel]!, skel, 0x90, w.motions, w.skins[skel]);
    this.rig.order = 1;
    this.hp = this.maxHp = rec.hp || 300;
    this.flags = (rec.param | 1) >>> 0;
    this.state = this.ex.i8(2);
    w.prefetchModels?.([...Array.from({ length: 20 }, (_, k) => 0xb4 + k), ...Array.from({ length: 33 }, (_, k) => 0x12c5 + k)]);
    w.enemies++;
    w.attackers++;
    w.addObject?.(new BossFile(pe, 0x005b8aa8)); // FUN_004253d0
    if (w.gameMode === 4) {
      // Boss mode (FUN_00470a20): in place at once (object path 0x1a2 at 598), G's file (flag 0x16)
      const s = w.path(0x1a2, 598);
      if (s) {
        this.place.pos = [...s.pos];
        this.place.angles = [...s.angles];
      }
      this.sub = 3;
      w.flags[0x16] = 1;
    }
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  /** +0x121: the attack slot it holds (DAT_00a11840), −1 none. */
  private slot = -1;

  /** FUN_004712c0: an attack slot, of a player who can be hit. */
  private takeSlot(w: World): boolean {
    const v = w.attackLock ? -1 : zombieVictim(w, () => (this.anchor?.[0] ?? 0) > 0);
    if (v < 0 || !w.inFight || !victimPlaying(w, v)) return false;
    w.attackSlots[v] = 1;
    this.slot = v;
    return true;
  }

  /** FUN_00471410. */
  private freeSlot(w: World) {
    if (this.slot >= 0) w.attackSlots[this.slot] = 0;
    this.slot = -1;
  }

  /** FUN_004b3e70: the warning after a wrong key. */
  private warn(w: World) {
    w.mistypeSign = w.mistyped !== undefined && !((w.animFrame ?? w.frame) & 8);
  }

  private threshold() {
    return f32(Math.trunc(this.maxHp / 10) * this.pe.f32(0x005b875c + this.phase * 8));
  }

  private stop() {
    this.vel = [0, 0, 0];
  }

  private flyTo(target: Vec3, frames: number) {
    this.target = target;
    this.t = frames;
    const p = this.place.pos;
    this.vel = [f32((target[0] - p[0]!) / frames), f32((target[1] - p[1]!) / frames), f32((target[2] - p[2]!) / frames)];
  }

  private player(w: World): Vec3 {
    return w.player ?? w.eye;
  }

  private rankAdd(n: number) {
    this.rank = Math.max(0, Math.min(15, this.rank + n));
  }

  private tab(a: number, k: number) {
    return this.pe.i32(a + this.rank * 16 + k * 4);
  }

  update(w: World) {
    this.items = [];
    w.mistypeSign = false;
    w.bossBar = this.hp < 1 ? 0 : this.hp / this.maxHp;
    this.takeHit(w);
    switch (this.state) {
      case 0:
        this.onPath(w);
        break;
      case 1:
        this.arrive(w);
        break;
      case 2:
        this.dying(w);
        break;
      case 3:
        this.away(w);
        break;
      case 4:
        this.leave(w);
        if (this.dead) return;
        break;
      case 5:
        this.flinch(w);
        break;
      case 8:
        this.circle(w);
        break;
      case 9:
        this.dash(w);
        break;
      case 10:
      case 11:
        this.lastPhase(w);
        break;
    }
    const p = this.place.pos;
    p[0] = f32(p[0]! + this.vel[0]);
    p[1] = f32(p[1]! + this.vel[1]);
    p[2] = f32(p[2]! + this.vel[2]);
    const pl = this.player(w);
    this.place.angles[1] = lookAngles(p[0]! - pl[0], p[1]! - pl[1], p[2]! - pl[2])[1];
    this.rig.pose(this.place);
    if (!(this.flags & 0x4000)) this.rig.counter++;
    this.items = this.hidden ? [] : [...this.lit(boss5Overlays(this.rig.draw(), w.frame), w), ...this.rig.shadow(p, this.flags, w)];
    const a: Vec3 = [p[0]!, f32(p[1]! + 5), p[2]!];
    this.worldAnchor = a;
    this.anchor = transformPoint(w.view, a) as Vec3;
    if (!(this.flags & 0x10000)) {
      w.active++;
      w.aims?.push({ pos: [...p], aim: a, slot: -1 });
    }
  }

  /** +0x1338: frames of red flashes left (a hit or a death burst: 8). */
  flash = 0;
  /** +0x1370 & 0x20: the last phase's aura is on. */
  aura = false;

  /**
   * FUN_00471080: the models under the characters' light; in the dash and the last phase (from step 4) both light sets
   * turn to shine from the last drawn joint to joint 8, warm on the boss; while it flashes red and black in turn.
   */
  private lit(items: DrawItem[], w: World): DrawItem[] {
    let color: Vec3 | undefined;
    if (this.state === 9 || (this.state === 10 && this.sub > 3 && this.sub < 0x14)) {
      const a = this.rig.joints[8]?.matrix, b = items.at(-1)?.world;
      if (a && b) {
        const [pitch, yaw] = lookAngles(a[12]! - b[12]!, a[13]! - b[13]!, a[14]! - b[14]!);
        w.sceneLightSet = { pitch, yaw };
        w.charLightSet = { pitch, yaw };
      }
      color = [1, f32(0.781), f32(0.565)];
    }
    if (this.flash > 0) color = [this.flash-- & 1, 0, 0];
    return items.map((d) => (color ? { ...d, lightTint: { color, set: 1 as const } } : { ...d, lightSet: 1 as const }));
  }

  /** The point between its hands (joints 8 and 5). */
  hands(): Vec3 | undefined {
    const a = this.rig.joints[8]?.matrix, b = this.rig.joints[5]?.matrix;
    return a && b ? [f32((a[12]! + b[12]!) * 0.5), f32((a[13]! + b[13]!) * 0.5), f32((a[14]! + b[14]!) * 0.5)] : undefined;
  }

  /** FUN_0046ee90: a spark between its hands on 44 of 45 frames until frame 0x95 of the throw. */
  private sparks(w: World) {
    if (this.rig.frame < 0x95 && w.frame % 0x2d !== 0) w.addObject?.(new Boss5Spark(this, w));
  }

  /** FUN_0046de10 / FUN_0046e000. */
  private takeHit(w: World) {
    if (!(this.flags & 8)) return;
    const before = this.hp;
    this.flags = (this.flags & ~0xe) >>> 0;
    if (!(this.flags & 0x100) && !(this.flags & 0x4000000)) {
      w.sound?.(0x1e16a9);
      this.spark(w, 0x50, 2); // FUN_00412010(part, 0x50, 2)
      this.hp -= this.state < 10 ? 15 : 20;
      if (this.hp < 1) {
        this.flags = (this.flags | 0x4000000) >>> 0;
        for (const q of [0, 1]) if (w.players?.[q] || q === 0) addPoints(statsOf(w, q), 1300); // both players' blocks // FUN_00484c40(0 / 1, 0x514, 0)
        if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = false; // DAT_00a3e7aa = 0: Boss mode's clock stops
      }
    }
    if (this.flags & 0x100) {
      this.spark(w, 0x35, 1); // FUN_00412010(part, 0x35, 1)
      return;
    }
    if (this.flags & 0x4000000) {
      this.flash = 8;
      this.state = 2;
      this.sub = 0;
      return;
    }
    if (this.hp >= before) return;
    this.flash = 8;
    if (this.mode === 1) {
      if (--this.hitsLeft > 0) return;
    } else if (this.hp >= this.threshold()) return;
    this.flags = (this.flags | 0x100) >>> 0;
    this.state = 5;
    this.sub = 0;
  }

  /** State 0 (FUN_00471480). */
  private onPath(w: World) {
    if (this.sub === 0) {
      this.flags = (this.flags | 0x4000) >>> 0;
      this.sub = 1;
    }
    if (this.sub === 1) {
      if (w.camTime > 0x1a3) {
        const s = w.path(0x1a2, w.camTime);
        if (s) {
          this.place.pos = [...s.pos];
          this.place.angles = [...s.angles];
        }
      }
      if (w.camTime > 0x256) this.sub = 2;
    }
    if (this.sub === 2 && w.flags[0x16]) this.sub = 3;
    if (this.sub === 3 && w.flags[0x17]) {
      this.state = 1;
      this.sub = 0;
    }
  }

  /** State 1 (FUN_0046e1f0). */
  private arrive(w: World) {
    if (this.sub === 0) {
      this.flags = (this.flags | 0x100) >>> 0;
      w.addObject?.(new LifeBar(320, 35));
      if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = true; // DAT_00a3e7aa = 1: Boss mode's clock starts
      this.flyTo([f32(580.75), -65, -8832], 0x91);
      this.sub = 1;
    }
    if (--this.t < 1) {
      this.flags = (this.flags & ~0x100) >>> 0;
      this.stop();
      this.rank = Math.max(0, Math.min(15, w.words?.effectiveRank ?? 0));
      this.phase = 0;
      this.state = this.pe.i16(0x005b8758);
      this.sub = 0;
    }
  }

  /** State 8 (FUN_0046e690): circling, typable. */
  private circle(w: World) {
    this.warn(w);
    if (this.sub === 0) {
      this.mode = 1;
      this.leg = 0;
      this.legs = 0;
      this.sub = 1;
    }
    if (this.sub === 1) {
      this.flags = (this.flags & ~0x4100) >>> 0;
      w.words?.setup(0, 600);
      if (this.rig.motion !== 0x90) this.rig.blendTo(0x90, 0, 4);
      if (playerCount(w) === 0) return; // (it waits for somebody to go on)
      this.freeSlot(w);
      this.legs = this.firstCircle ? -2 : 0;
      this.firstCircle = false;
      this.dir = (w.rand() & 1) === 0 ? 1 : -1;
      this.hitsLeft = 1;
      this.rankAdd(1);
      this.sub = 2;
    }
    if (this.sub === 2) {
      this.leg = (this.leg + this.dir + 4) % 4;
      const pl = this.player(w), e = 0x005b8800 + this.leg * 12;
      this.flyTo([f32(pl[0] + this.pe.f32(e)), f32(pl[1] + this.pe.f32(e + 4)), f32(pl[2] + this.pe.f32(e + 8))], this.tab(0x005b8830, 0));
      w.sound?.(0xf23a9);
      this.sub = 3;
    }
    if (this.sub === 3) {
      // FUN_0046e690: a trail copy every record +0x19 frames of the leg (FUN_0046ec90)
      if (++this.trailCount % Math.max(1, this.ex.i8(0x19)) === 0) w.addObject?.(new Boss5Trail(this, w));
      if (--this.t < 1) {
        this.stop();
        this.t = this.tab(0x005b8830, 1);
        this.sub = 4;
      }
    } else if (this.sub === 4) {
      if (w.mistyped !== undefined) this.sub = 5;
      else if (--this.t <= 0) {
        if (++this.legs < this.tab(0x005b8830, 2)) this.sub = 2;
        else this.sub = 5;
      }
    }
    if (this.sub === 5 && this.takeSlot(w)) {
      this.state = 9;
      this.sub = 0;
    }
    const n = this.tab(0x005b8830, 2);
    this.danger = Math.max(0, f32(1 - this.legs / (n - 1)));
  }

  /** State 9 (FUN_0046e9a0): the dash. */
  private dash(w: World) {
    this.warn(w);
    const rig = this.rig;
    if (this.sub === 0) {
      this.flags = (this.flags | 0x10000100) >>> 0;
      const pl = this.player(w);
      const v = transformPoint(w.view, [pl[0], f32(pl[1] + 1.5), pl[2]]);
      const t = transformPoint(invert(w.view), [v[0]!, v[1]!, f32(v[2]! - 28)]);
      rig.blendTo(0x86, 0, 4);
      this.flyTo([t[0]!, t[1]!, t[2]!], this.tab(0x005b8830, 3));
      w.addObject?.(new Boss5Minion(this, 2, w));
      this.sub = 1;
      return;
    }
    if (this.sub === 1) {
      this.t--;
      if (this.t < 0x1e && (w.frame & 1) !== 0) w.sound?.(0x4817a9);
      if (rig.frame === 0x19) rig.blendTo(0x86, 0x1a, Math.max(1, this.t - 0x16));
      if (this.t > 0) return;
      this.stop();
      w.sound?.(0xd23a9);
      // FUN_0046e9a0: who typed the wrong key, else every player in play
      const by = w.mistyped, playing = [0, 1].some((q) => w.inFight && victimPlaying(w, q) && (by === undefined || by === q));
      if (by === undefined) hitPlaying(w, 1, 7);
      else if (playing) w.hitPlayer(by, 1, 7);
      w.mistyped = undefined;
      if (playing) this.rankAdd(-3);
      this.sub = 2;
    }
    if (rig.frame >= w.motions.frames(rig.motion) - 2) {
      this.state = 8;
      this.sub = 1;
      this.flags = (this.flags & 0xefffffff) >>> 0;
    }
  }

  /** State 5 (FUN_0046dc50): the flinch. */
  private flinch(w: World) {
    const rig = this.rig;
    if (this.sub === 0) {
      this.freeSlot(w);
      if (this.mode >= 0 && (this.mode < 2 || this.mode === 3)) {
        w.sound?.(0x1123a9);
        rig.blendTo(this.hp >= this.threshold() ? 0x8a : 0x8b, 0, 4);
      }
      this.flags = (this.flags | 0x40000000) >>> 0;
      this.stop();
      this.sub = 1;
      return;
    }
    if (rig.frame <= w.motions.frames(rig.motion) - 2) return;
    rig.blendTo(0x8f, 0, 4);
    this.flags = (this.flags & 0xbfffffff) >>> 0;
    if (this.mode === 0 || this.mode === 1) {
      this.state = 8;
      this.sub = 1;
    } else if (this.mode === 3) {
      this.state = 10;
      this.sub = 3;
    }
    if (this.hp < this.threshold()) {
      this.phase++;
      this.state = this.pe.i16(0x005b8758 + this.phase * 8);
      this.sub = 0;
    }
  }

  /** States 10 / 11 (FUN_0046ee90): the last phase. */
  private lastPhase(w: World) {
    const rig = this.rig;
    switch (this.sub) {
      case 0:
        this.wordFlags = (this.wordFlags | 0x400) >>> 0;
        this.flags = (this.flags | 0x100) >>> 0;
        this.mode = 3;
        w.bossCard = w.gameMode === 4 ? 0xb4 : 0; // FUN_00425150 (Boss mode: no card)
        w.bossCardBase = 0xdb1;
        this.sub = 0x15;
        return;
      case 0x15: {
        // FUN_00425330(0xdb1, 0): one step of the card
        const i = (w.bossCard ?? 0) + 1;
        w.bossCard = i;
        if (i <= 0xb3) return;
        w.bossCard = undefined;
        this.flyTo([580, -3, -8677], 0x1e);
        rig.blendTo(0x8f, 0, 4);
        w.sound?.(0xf23a9);
        this.aura = true;
        w.addObject?.(new Boss5Aura(this));
        this.sub = 1;
        return;
      }
      case 1:
        if (++this.trailCount % Math.max(1, this.ex.i8(0x19)) === 0) w.addObject?.(new Boss5Trail(this, w)); // FUN_0046ec90
        if (--this.t > 0) return;
        this.stop();
        rig.blendTo(0x8f, 0, 4);
        this.sub = 2;
        this.t = 0x96;
        return;
      case 2:
        if (playerCount(w) === 0 || --this.t >= 1) return;
        this.flags = (this.flags & ~0x100) >>> 0;
        this.sub = 3;
      // falls through
      case 3:
        if (playerCount(w) === 0) return;
        this.vel[1] = f32(0.2);
        rig.blendTo(0x96, 0, 4);
        w.sound?.(0xb23a9);
        this.thrown = 0;
        this.sub = 4;
        return;
      case 4:
        if (rig.frame === 0xa5) {
          w.sound?.(0xc23a9);
          this.stop();
          w.words?.setup(0, playerCount(w) === 2 ? 300 : 200);
          this.typed = 0;
          this.sub = 5;
        } else {
          this.sparks(w);
          this.throwMinions(w);
        }
        return;
      case 5:
        if (this.typed === 3) {
          this.typed = 0;
          this.sub = 8;
          return;
        }
        if (rig.frame >= w.motions.frames(rig.motion) - 2) {
          if (rig.motion !== 0x8f) rig.blendTo(0x8f, 0, 4);
          if (this.minions < 1) {
            this.flyTo([580, -3, -8677], 0x28);
            this.sub = 6;
          }
        }
        return;
      case 6:
        if (--this.t >= 1) return;
        this.stop();
        this.flags = (this.flags & ~0x4000) >>> 0;
        this.rankAdd(1);
        this.sub = 3;
        return;
      case 8:
        if (playerCount(w) === 0) return;
        w.words?.setup(0, 700);
        this.vel[1] = f32(0.2);
        rig.blendTo(0x96, 0, 4);
        w.sound?.(0xb23a9);
        this.thrown = 0;
        this.sub = 9;
        return;
      case 9:
        if (rig.frame === 0xa5) {
          w.sound?.(0xc23a9);
          this.stop();
          this.sub = 10;
          this.hitOnce = true;
          return;
        }
        this.sparks(w);
        if (rig.frame === 0x14) w.addObject?.(new Boss5Minion(this, 6, w));
        return;
      case 10:
        if (this.hitOnce) {
          this.hitOnce = false;
          this.flags = ((this.flags & ~0x100) | 0xe) >>> 0;
        }
        if (rig.frame < w.motions.frames(rig.motion) - 2) return;
        if (rig.motion !== 0x8f) rig.blendTo(0x8f, 0, 4);
        if (this.minions > 0) return;
        this.flyTo([580, -3, -8677], 0x28);
        this.sub = 11;
        return;
      case 11:
        if (--this.t >= 1) return;
        this.stop();
        this.flags = (this.flags & ~0x4000) >>> 0;
        this.rankAdd(1);
        this.sub = 3;
        return;
    }
  }
  private hitOnce = false;
  /** +0x1340: frames counted for the trail. */
  private trailCount = 0;

  /** The hit part's spark (FUN_00412010 → FUN_00412080 kind, facing): at joint 1. */
  private spark(w: World, kind: number, facing: 1 | 2) {
    const j = this.rig.joints[1]?.matrix;
    const pos: Vec3 = j ? [j[12]!, j[13]!, j[14]!] : ([...this.place.pos] as Vec3);
    w.addObject?.(new GroundEffect(w, { pos, kind, facing }));
  }

  /** +0x131e for the trail's colour (−1 dying). */
  get trailMode(): number {
    return this.mode;
  }

  /** Every 15 frames below the cap (@005b8990[rank]): the first [1] of a throw kind 4, all the others kind 5 (+0x132c starts again only with the next throw). */
  private throwMinions(w: World) {
    if (w.frame % 0xf !== 1) return;
    if (this.minions >= this.tab(0x005b8990, 0)) return;
    w.addObject?.(new Boss5Minion(this, ++this.thrown > this.tab(0x005b8990, 1) ? 5 : 4, w));
  }

  /** State 2 (FUN_00471570): the death bursts. */
  private dying(w: World) {
    if (this.sub === 0) {
      this.stop();
      this.flags = (this.flags | 0x100) >>> 0;
      w.sound?.(0xc23a9);
      this.t = 0x3c;
      w.setHudMode?.(3);
      this.sub = 1;
      return;
    }
    if (this.sub === 1) {
      if (--this.t >= 1) return;
      this.rig.blendTo(0x91, 0, 4);
      this.sub = 2;
    }
    if (this.sub === 2) {
      if (this.rig.frame <= 0x1e) return;
      w.sound?.(0x1023a9);
      this.t = Math.max(1, this.ex.i32(0x2c));
      this.sub = 3;
    }
    const period = Math.max(1, this.ex.i32(0x34));
    if (this.rig.frame >= w.motions.frames(this.rig.motion) - 2) this.rig.blendTo(0x91, 0x1e, 1);
    if (this.t % period === 0) w.addObject?.(new Boss5Burst(this, w)); // FUN_004719f0
    if (--this.t < 1) {
      this.state = 3;
      this.sub = 0;
    }
  }

  /** State 3 (FUN_004716c0). */
  private away(w: World) {
    if (this.sub === 0) {
      this.mode = -1;
      this.flags = ((this.flags & ~0x4000) | 0x10100) >>> 0;
      this.rig.blendTo(0x90, 0, 4);
      this.stop();
      w.attackers--;
      w.enemies--;
      w.fightCamDone = true;
      w.sound?.(0xc23a9);
      this.place.pos = [580, -35, f32(-8832.856)];
      this.target = [f32(580.75), -65, -8832];
      this.sub = 1;
      return;
    }
    const p = this.place.pos, sp = this.ex.f32(0x28) || 1;
    const d: Vec3 = [this.target[0] - p[0]!, this.target[1] - p[1]!, this.target[2] - p[2]!];
    const len = Math.hypot(...d) || 1;
    this.vel = [f32((d[0] / len) * sp), f32((d[1] / len) * sp), f32((d[2] / len) * sp)];
    if (Math.abs(d[0]) <= sp && Math.abs(d[1]) <= sp && Math.abs(d[2]) <= sp) {
      this.stop();
      this.state = 4;
      this.sub = 0;
    }
  }

  /** Gone in its last burst (FUN_004370d0(rig, 0)). */
  hidden = false;

  /** State 4 (FUN_004718a0). */
  private leave(w: World) {
    const rig = this.rig;
    if (rig.motion !== 0x91 || rig.frame >= w.motions.frames(0x91) - 2) rig.blendTo(0x91, 0x1e, 1);
    if (this.sub === 0) {
      this.flags = (this.flags | 0x10000) >>> 0;
      w.flags[0x18] = 1;
      this.aura = false;
      this.place.angles[1] = 0x8000;
      this.sub = 1;
      return;
    }
    if (this.sub === 1) {
      const s = w.path(0x1a3, w.camTime);
      if (s) this.place.pos = [...s.pos];
      if (w.camTime !== 0xaa) return;
      w.addObject?.(new Boss5End(this)); // FUN_00471bf0
      this.sub = 3;
      this.t = 0x78;
      return;
    }
    if (this.sub === 3) {
      if (--this.t >= 1) return;
      this.sub = 4;
      this.t = 0xb4;
      return;
    }
    if (--this.t < 1) {
      w.flags[0x1e] = 1;
      this.dead = true;
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** The boss's minions (FUN_004701b0 → FUN_00470390). */
export class Boss5Minion implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0;
  hp: number;
  flags = 0x80008001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  private state = 0;
  private sub = 0;
  private readonly kind: number;
  private readonly bright: boolean;
  private pos: Vec3 = [0, 0, 0];
  private ang: Vec3 = [0, 0, 0];
  private vel: Vec3 = [0, 0, 0];
  private target: Vec3 = [0, 0, 0];
  private t = 0;
  private scale = 1;
  private grow: number;
  private growTo: number;
  private delay: number;
  private model = 0xb39;
  /** +0x1324: only dims its light (FUN_00470390) — 1 / (255 / fade). */
  fade = 0xff;
  /** +0x1344 a frame until +0x1354 (record +0x1c frames, +0x20 the end; an eighth of them once it has hit or is typed). */
  private fadeStep = 0;
  private fadeEnd = 0;
  private hitPlayer = false;
  /** +0x1338 / +0x1334: a trail copy every so many frames; +0x1340: none before a sixth of the flight. */
  private readonly every: number;
  private trailCount = 0;
  private quiet = 0;
  /** +0x131e: the boss's mode when it was made. */
  readonly mode: number;
  private readonly boss: Stage5Boss;

  constructor(boss: Stage5Boss, kind: number, w: World) {
    this.mode = boss.trailMode;
    this.boss = boss;
    let k = kind, mul = 1;
    this.bright = kind !== 5;
    if (kind === 6) mul = 5;
    if (kind === 4 || kind === 5 || kind === 6) k = 4;
    this.kind = k;
    this.every = k === 2 ? boss.ex.i8(0x1a) : boss.ex.i8(0x12);
    boss.minions++;
    this.growTo = k === 4 ? f32(mul * 1.6) : f32(1.75);
    this.grow = 0.5;
    this.delay = 0;
    this.hp = 1;
    if (kind === 4 || kind === 6) {
      this.hp = 5;
      this.wordFlags = 0x38000004;
    }
    void w;
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  update(w: World) {
    const boss = this.boss;
    if (!(this.flags & 0x4000000) && (boss.flags & 0x40000000 || boss.hp < 1) && this.state !== 3) {
      this.state = 3;
      this.sub = 0;
    }
    switch (this.state) {
      case 0:
        this.appear(w);
        break;
      case 1:
      case 2:
        this.fly(w);
        break;
      case 3:
        if (this.sub === 0) {
          this.flags = (this.flags | 0x4008000) >>> 0;
          this.wordFlags = (this.wordFlags | 0x400) >>> 0;
          this.dropWord = true;
          w.sound?.(0x3c16a9);
          boss.minions--;
          this.sub = 1;
          let n = boss.ex.i32(0x1c);
          if (this.hitPlayer || (this.mode === 3 && this.flags & 8)) n = Math.trunc(n / 8);
          this.scale = f32(this.scale * 1.5);
          this.fadeEnd = boss.ex.i32(0x20);
          this.fadeStep = Math.trunc((0xff - this.fadeEnd) / Math.max(1, n));
          this.fade = 0xff;
        }
        this.fade -= this.fadeStep;
        if (this.fade <= this.fadeEnd || this.fadeStep < 1) this.dead = true;
        break;
    }
    if (this.delay-- <= 0) {
      if (this.model < 0xb6a) this.model++;
      if (this.scale < this.growTo) this.scale = f32(this.scale + this.grow);
    }
    const p = this.pos;
    this.anchor = transformPoint(w.view, p) as Vec3;
    this.worldAnchor = [...p];
    if (this.state !== 3) this.trail(w);
  }

  dropWord?: boolean;

  /** FUN_00470390's end. */
  private trail(w: World) {
    let n = this.every;
    if (this.kind === 4) {
      if (this.state === 0) n *= 8;
      else if (--this.quiet > 0) n = this.trailCount + 2;
    }
    if (++this.trailCount >= n) {
      this.trailCount = 0;
      w.addObject?.(new MinionTrail(this, w));
    }
  }

  /** What a trail copy takes over (FUN_00470830). */
  get look() {
    return { pos: [...this.pos] as Vec3, ang: [...this.ang] as Vec3, scale: this.scale, model: this.model };
  }

  /** State 0 (FUN_0046f7d0): between the boss's hands until the throw frame. */
  private appear(w: World) {
    const boss = this.boss, rig = boss.rig;
    this.flags = (this.flags | 0x8000) >>> 0;
    const j8 = rig.joints[8]?.matrix, j5 = rig.joints[5]?.matrix;
    if (this.kind === 4 && j8 && j5) this.pos = [f32((j8[12]! + j5[12]!) * 0.5), f32((j8[13]! + j5[13]!) * 0.5), f32((j8[14]! + j5[14]!) * 0.5)];
    else if (j8) this.pos = [j8[12]!, j8[13]!, j8[14]!];
    else this.pos = [...boss.place.pos] as Vec3;
    if (this.kind === 2) {
      if (!(boss.flags & 0x10000000) || boss.flags & 0x40000000) {
        this.state = 3;
        this.sub = 0;
      }
      return;
    }
    if (!(rig.motion === 0x96 && rig.frame === 0xa5) && !(rig.motion === 0x8c && rig.frame === 0x5a)) return;
    this.scale = f32(this.scale * 0.3);
    this.flags = (this.flags & ~0x8000) >>> 0;
    this.state = this.kind === 4 ? 2 : 1;
    this.sub = 0;
    void w;
  }

  /** States 1 / 2 (FUN_0046fba0 / FUN_0046fd10). */
  private fly(w: World) {
    const boss = this.boss;
    if (this.sub === 0) {
      this.flags = (this.flags & ~0x8000) >>> 0;
      const sgn = () => ((w.rand() & 1) === 0 ? 1 : -1);
      let sx: number, sy: number;
      if (this.bright) {
        sx = sgn() * (w.rand() % 0xf0);
        sy = sgn() * (w.rand() % 0xb4);
      } else {
        const s = sgn();
        sx = ((w.rand() % 0x280) + 0x280) * s;
        sy = ((w.rand() % 0x1e0) + 0x1e0) * s;
      }
      const k = f32(f32(-4) * f32(0.0015625));
      const v: Vec3 = [f32(sx * k), f32(sy * k), -4];
      const tw = transformPoint(invert(w.view), v);
      this.target = [tw[0]!, tw[1]!, tw[2]!];
      let n = this.boss.pe.i32(0x005b8940 + boss.rank * 4);
      if (!this.bright) {
        n = (n >> 2) + n;
        this.fade = this.fade >> 1; // half bright
      }
      this.t = n;
      this.quiet = Math.trunc(n / 6);
      this.vel = [f32((this.target[0] - this.pos[0]) / n), f32((this.target[1] - this.pos[1]) / n), f32((this.target[2] - this.pos[2]) / n)];
      if (this.bright) w.sound?.(0xd23a9);
      this.sub = 1;
    }
    this.pos = [f32(this.pos[0] + this.vel[0]), f32(this.pos[1] + this.vel[1]), f32(this.pos[2] + this.vel[2])];
    this.ang[0] = (this.ang[0] - (w.rand() & 0xfff)) | 0;
    this.ang[2] = (this.ang[2] - (w.rand() & 0xfff)) | 0;
    if (--this.t < 1) {
      this.vel = [0, 0, 0];
      const v = transformPoint(w.view, this.pos);
      const sx = f32((v[0]! * 640) / v[2]!), sy = f32((v[1]! * 640) / v[2]!);
      const onScreen = this.state === 1 || (sx >= -280 && sx <= 280 && sy >= -210 && sy <= 210);
      if (onScreen) {
        // FUN_00470750: one player in the game — each playing; two — by the side of the screen, player 2 on the left
        // (x · P / z < 0) and player 1 on the right, if playing
        if (gameCount(w) === 1) hitPlaying(w, 1, 7);
        else {
          const q = f32(f32(v[0]! * w.projScale) / v[2]!) < 0 ? 1 : 0;
          if (w.inFight && victimPlaying(w, q)) w.hitPlayer(q, 1, 7);
        }
        boss.rank = Math.max(0, boss.rank - 3);
        this.hitPlayer = true; // +0x1370 | 0x40
      }
      this.state = 3;
      this.sub = 0;
    }
    if (this.flags & 8) {
      // nothing clears the hit: its hp (5) runs out over the next frames — one word brings it down
      if (--this.hp < 1) {
        this.state = 3;
        this.sub = 0;
        boss.typed++;
      }
    }
  }

  draw(): DrawItem[] {
    if (this.flags & 0x8000 && this.state === 0 && this.kind !== 2) return [];
    const [x, y, z] = this.pos, s = this.scale;
    const m = scaleLocal(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), x, y, z), this.ang[2]), this.ang[1]), this.ang[0]), s, s, s);
    const v = dim(this.fade), b = this.boss;
    const color: Vec3 = b.state === 10 && b.sub > 7 && b.sub < 0x14 ? [f32(v * f32(0.1)), f32(v * 0.5), 1] : [1, v, v];
    return [{ model: this.model, world: m, lightTint: { color } }];
  }
}

/**
 * The boss's draw hook FUN_00470bb0: some joints' models get a flickering partner, r = frame % 40 — 0x47b / 0x4cc / 0x4f7
 * / 0x570 / 0x5e9 / 0x667 / 0x690 / 0x6ba / 0x6e3: the model and model + 1 + r; 0x520 / 0x599 / 0x617 / 0x70c: model +
 * r and model + 0x28 + r instead.
 */
export function boss5Overlays(items: DrawItem[], frame: number): DrawItem[] {
  const r = frame % 0x28;
  const out: DrawItem[] = [];
  for (const it of items) {
    const m = it.model;
    if ([0x47b, 0x4cc, 0x4f7, 0x570, 0x5e9, 0x667, 0x690, 0x6ba, 0x6e3].includes(m)) out.push(it, { ...it, model: m + 1 + r });
    else if ([0x520, 0x599, 0x617, 0x70c].includes(m)) out.push({ ...it, model: m + r }, { ...it, model: m + 0x28 + r });
    else out.push(it);
  }
  return out;
}

/**
 * FUN_0046ec90 / FUN_0046ed70: a trail copy — model 0x616 at the boss's view place 5 further away (back in the world),
 * turned (pitch, yaw + 0x8000, roll); fading from 255 by 6 a frame (gone at 90), coloured by 0.8 / (255 / fade): mode 0
 * (0, v / 8, v), 1 (v, v / 8, 0), else white (rank > 14 too).
 */
class Boss5Trail implements GameObject {
  dead?: boolean;
  private fade = 0xff;
  private readonly pos: Vec3;
  private readonly ang: Vec3;
  private readonly boss: Stage5Boss;
  private items: DrawItem[] = [];
  constructor(boss: Stage5Boss, w: World) {
    this.boss = boss;
    const v = transformPoint(w.view, boss.place.pos);
    this.pos = transformPoint(invert(w.view), [v[0]!, v[1]!, f32(v[2]! - 5)]) as Vec3;
    const a = boss.place.angles;
    this.ang = [a[0]!, (a[1]! + 0x8000) & 0xffff, a[2]!];
  }
  update() {
    this.items = [];
    this.fade -= 6;
    if (this.fade < 0x5b) {
      this.dead = true;
      return;
    }
    const v = f32(0.8 / Math.trunc(0xff / this.fade));
    const mode = this.boss.rank > 14 ? 3 : this.boss.trailMode;
    const color: [number, number, number] = mode === 0 ? [0, f32(v * 0.125), v] : mode === 1 ? [v, f32(v * 0.125), 0] : [v, v, v];
    const [x, y, z] = this.pos, [ax, ay, az] = this.ang;
    this.items = [{ model: 0x616, world: rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), x, y, z), az), ay), ax), lightTint: { color } }];
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_004719f0 / FUN_00471b30: a death burst — model 0xc8a → 0xc9f at a random joint (1–15), random angles, ×1–4. */
class Boss5Burst implements GameObject {
  dead?: boolean;
  private model = 0xc8a;
  private readonly m: Mat4;
  constructor(boss: Stage5Boss, w: World) {
    const j = boss.rig.joints[(w.rand() % 0xf) + 1]?.matrix;
    const p: Vec3 = j ? [j[12]!, j[13]!, j[14]!] : ([...boss.place.pos] as Vec3);
    const ax = w.rand() % 0xffff, ay = w.rand() % 0xffff, az = w.rand() % 0xffff;
    const s = (w.rand() & 3) + 1;
    this.m = scaleLocal(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...p), az), ay), ax), s, s, s);
    w.sound?.(0xb16a9);
    if (boss.flash < 1) boss.flash = 8;
  }
  update() {
    if (++this.model > 0xc9f) this.dead = true;
  }
  draw(): DrawItem[] {
    return this.dead ? [] : [{ model: this.model, world: this.m }];
  }
}

/**
 * FUN_00471bf0 / FUN_00471c50: its end — a ball (0x825) at its middle shrinking 0.03 a frame to nothing; 15 frames later
 * the great burst (0x820 → 0x846, three frames each; sound 0xe23a9), in which the boss is gone.
 */
export class Boss5End implements GameObject {
  dead?: boolean;
  private model = 0x825;
  private scale = 1;
  private sub = 0;
  private t = 0;
  private readonly pos: Vec3;
  private readonly boss: Stage5Boss;
  constructor(boss: Stage5Boss) {
    this.boss = boss;
    this.pos = [...(boss.worldAnchor ?? (boss.place.pos as Vec3))];
  }
  update(w: World) {
    if (this.sub === 0) {
      this.scale = f32(this.scale - f32(0.03));
      if (this.scale > 0) return;
      this.scale = 0;
      this.t = 0xf;
      this.sub = 1;
    }
    if (this.sub === 1) {
      if (--this.t > 0) return;
      this.model = 0x820;
      this.scale = 1;
      this.boss.hidden = true;
      w.sound?.(0xe23a9);
      this.sub = 2;
      this.t = 0;
    }
    if (++this.t > 2) {
      this.t = 0;
      if (++this.model > 0x846) this.dead = true;
    }
  }
  draw(): DrawItem[] {
    const s = this.scale;
    return this.dead || s <= 0 ? [] : [{ model: this.model, world: scaleLocal(translateLocal(identity(), ...this.pos), s, s, s) }];
  }
}

/** A fading copy's light: 1 / (255 / fade), whole numbers. */
const dim = (fade: number) => f32(1 / Math.max(1, Math.trunc(0xff / Math.max(1, fade))));

/**
 * FUN_00470830 / FUN_004708d0: a minion's trail copy — where it was, a little larger and shrinking, drifting up
 * ((rand & 3) + 1) · 0.003 faster each frame, for as long as its fade (−5 a frame) is over 90. Orange in the last phase.
 */
class MinionTrail implements GameObject {
  dead?: boolean;
  private fade: number;
  private vy = 0;
  private readonly ay: number;
  private readonly mode: number;
  private readonly at: Minion['look'];
  constructor(m: Boss5Minion, w: World) {
    this.at = m.look;
    this.at.scale = f32(this.at.scale + f32(0.15));
    this.ay = f32(((w.rand() & 3) + 1) * f32(0.003));
    this.fade = m.fade;
    this.mode = m.mode;
  }
  update() {
    const a = this.at;
    this.vy = f32(this.vy + this.ay);
    a.pos[1] = f32(a.pos[1] + this.vy);
    a.scale = f32(a.scale - f32(0.03));
    if (a.scale < 0.1) a.scale = f32(0.1);
    this.fade -= 5;
    if (this.fade < 0x5b) this.dead = true;
  }
  draw(): DrawItem[] {
    if (this.dead) return [];
    const { pos, ang, scale: s, model } = this.at, v = dim(this.fade);
    const color: Vec3 = this.mode === 3 ? [v, f32(v * f32(0.4)), f32(v * f32(0.1))] : [f32(v + 0.5), v, v];
    return [{ model, world: scaleLocal(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...pos), ang[2]), ang[1]), ang[0]), s, s, s), lightTint: { color } }];
  }
}
type Minion = Boss5Minion;

/** FUN_0046f4c0: the last phase's aura — models 0xb4 … 0xc7 round and round, 15 over the boss, half transparent. */
class Boss5Aura implements GameObject {
  dead?: boolean;
  private model = 0xb3;
  private v = 0;
  private items: DrawItem[] = [];
  private readonly boss: Stage5Boss;
  constructor(boss: Stage5Boss) {
    this.boss = boss;
  }
  update() {
    const b = this.boss;
    if (!b.aura || b.dead) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (++this.model > 199) this.model = 0xb4;
    this.v = Math.min(1, f32(this.v + f32(0.05)));
    const [x, y, z] = b.place.pos as Vec3, [ax, ay, az] = b.place.angles as Vec3;
    const m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), x, f32(y + 15), z), az), ay), ax);
    this.items = [{ model: this.model, world: m, alpha: f32(this.v * 0.5), group: 9, lightTint: { color: [this.v, f32(this.v * 0.25), 0] } }];
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_0046f5e0 / FUN_0046f640: a spark between the boss's hands, models 0x12c6 … 0x12e5, one a frame. */
class Boss5Spark implements GameObject {
  dead?: boolean;
  private model = 0x12c5;
  private readonly roll: number;
  private items: DrawItem[] = [];
  private readonly boss: Stage5Boss;
  constructor(boss: Stage5Boss, w: World) {
    this.boss = boss;
    this.roll = w.rand() & 0xffff;
  }
  update() {
    const p = this.boss.hands();
    if (++this.model > 0x12e5 || !p) {
      this.dead = true;
      this.items = [];
      return;
    }
    this.items = [{ model: this.model, world: rotateZLocal(translateLocal(identity(), ...p), this.roll), lightTint: { color: [1, 9.5, f32(0.54)] } }];
  }
  draw(): DrawItem[] {
    return this.items;
  }
}
