/**
 * The Stage 6 final boss (type 0x2d kind 1, set-up `FUN_004134f0`, task `FUN_00413700` → states @00598ca8; blocks 12
 * / 19). Decoded in re/notes/stage6-boss.md; record extra: +2 the start motion (0xa3), +4 its frame, +10 hp (400), +0xc
 * the phase-two threshold (260), +0xe the last phase's (140). Its book (BossFile @00598cc8) and eight parts.
 *   0  on object path 0x1a6 (camera path 0xf2: at 1310 before 0x51e, then the camera time up to 1630), turned (0x8000,
 *      0xa20, 0); at 0x667 a flash at the camera (FUN_00416900); flag 0x31 → yaw 0x8a20, y − 38 → 1
 *   1  on object path 0x1a7 at the camera time (to 1810), motion 0xa3 → 0xa5; at 1810 flag 0x32 and the parts appear
 *   2  frames 0xa0 / 0xf0 sounds; at 300 its hp, the life bar, words on it → 3 (pattern 1)
 *   3  between five spots (@004de168), 40 frames a glide; patterns 1 (parts fly at the player one by one), 2 (paired
 *      parts fly together), 3 (it charges: one word stops it) — each word typed on it −24 hp (two players −14), rank
 *      + 2; at or below +0xc → 4
 *   4  phase two: a projectile by pattern (0–4) to type while its parts hide; at or below +0xe → 5
 *   5  the last phase: along paths 0x1aa–0x1b1 by the camera, a question with three answers (group 8): an answer
 *      −22 hp (and −24 more as its hit), enough answers by the run's decision point → the next run, else it hits
 *   6  the death (+1500 points): on object path 0x1a8 at camera path 0xf5's time; 30 frames after 200, gone
 * Its joints' fade (+0x1374: out over 60 frames into the last phase's runs, in again at the death), the parts' hits
 * (FUN_00419130) and trails (FUN_004191e0), the death burst (FUN_00416990), its light (FUN_00416040: (r, g, g) × 0.7,
 * a hit turns it (1, 0.25, 0.5)), hit flash (FUN_00416800), charge look (boss6Overlays) and the projectiles' effects
 * (Boss6Shot) are ported.
 */
import { hitPlayersIn, playerCount, playersIn } from '../core/two-players.ts';
import { identity, invert, lookAngles, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { anglesFromMatrix } from '../core/angles.ts';
import { addPoints, statsOf } from '../core/stats.ts';
import { BossFile } from './boss-file.ts';
import { LifeBar } from './life-bar.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** FUN_0040c4c0(a, b, 1, n): ease a towards b. */
const ease = (a: number, b: number, n: number) => f32((b + a * n) / (1 + n));
const easeV = (p: Vec3, t: Vec3, n: number): Vec3 => [ease(p[0], t[0], n), ease(p[1], t[1], n), ease(p[2], t[2], n)];
/** FUN_004af820(1, the camera's pitch / yaw, 1, 1, 1): a white light from the camera. */
const camLight = (w: World): NonNullable<DrawItem['lightTint']> => ({ intensity: 1, color: [1, 1, 1], dir: [w.camPitch ?? 0, w.camYaw] });
const at = (m: Mat4): Vec3 => [m[12]!, m[13]!, m[14]!];

const OVERLAID = new Set([0x7e3, 0x7e4, 0x7ea, 0x7eb, 0x7ec, 0x7ed, 0x7ee, 0x7f1, 0x7f2, 0x7f3, 0x7f4, 0x7f8, 0x7f9, 0x7fa, 0x7fb]);

/** The boss's (DAT_00a115a0) fields the draw hook reads: +0x1364 the charge (0 / 1 growing / 2 shrinking), +0x133c its
 * frame, +0x1368 the orb's second flipbook; and DAT_00a143b0. */
export interface Boss6Look {
  charge: number;
  chargeN: number;
  orb2: boolean;
  animFrame: number;
}

/**
 * The draw hook FUN_00416110 (skeleton 0x4c: this boss and Stage 5's figure): after a joint's model 0x7e3 … 0x7fb its
 * overlay (+0x1b, e.g. 0x7e3 → 0x7fe) — 0x7f4 also 0x817 and the orb 0x7c2 at (2.3121, 0.1097, 0) turned x 0x4000 and
 * z n·65536/60 (with +0x1368 inside it a second flipbook 0x7c3 + n % 30 turned x, y, z by the same angle). 0x7f9 with the
 * charge on: 0x786 + k instead of it and its overlay — k + 1 a draw up to 0x3b (with the flipbook 0x1a67 − DAT_00a143b0
 * % 24 × (0.5, k · 0.042373, 0.5) on it), or − 1 a draw down to 0 (then the charge is off). The alpha (+0x1374) is the
 * caller's.
 */
export function boss6Overlays(items: DrawItem[], frame: number, look?: Boss6Look): DrawItem[] {
  const out: DrawItem[] = [];
  const spin = Math.trunc((frame << 16) / 0x3c) & 0xffff;
  for (const it of items) {
    if (it.model === 0x7f9 && look && look.charge !== 0) {
      if (look.charge === 1) {
        if (look.chargeN < 0x3b) look.chargeN++;
        out.push({ ...it, model: 0x786 + look.chargeN });
        const k = f32(look.chargeN * f32(0.04237288236618042));
        out.push({ ...it, model: 0x1a67 - (look.animFrame % 0x18), world: scaleLocal(it.world, 0.5, k, 0.5) });
      } else {
        if (look.chargeN < 1) [look.charge, look.chargeN] = [0, 0];
        else look.chargeN--;
        out.push({ ...it, model: 0x786 + look.chargeN });
      }
      continue;
    }
    out.push(it);
    if (!OVERLAID.has(it.model)) continue;
    out.push({ ...it, model: it.model + 0x1b });
    if (it.model !== 0x7f4) continue;
    out.push({ ...it, model: 0x817 });
    const orb = rotateZLocal(rotateXLocal(translateLocal(it.world, f32(2.3121), f32(0.1097), 0), 0x4000), spin);
    out.push({ ...it, model: 0x7c2, world: orb });
    if (look?.orb2) out.push({ ...it, model: 0x7c3 + (frame % 0x1e), world: rotateZLocal(rotateYLocal(rotateXLocal(orb, spin), spin), spin) });
  }
  return out;
}

/** One part's entry in DAT_00a14860 (20 bytes): +1 active, +2 order, +3 pending, +4 a saved place, +0x10 view z. */
interface PartEntry {
  idx: number;
  active: number;
  order: number;
  pending: number;
  save: Vec3;
  z: number;
}

export class Stage6Boss implements GameObject, WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement;
  dead?: boolean;
  flags: number;
  /** The type's word flags (@005a2848[0x2d]): 0x400 — its box shows only with 0x200 (patterns 2 and 3). */
  wordFlags = 0x4000c04;
  hp = 0;
  readonly maxHp: number;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  danger = 1;
  /** +0x1314 / +0x1316 / +0x136c. */
  state = 0;
  sub = 0;
  step = 0;
  /** +0x1324 the pattern, +0x1328 the rank, +0x132c words counted, +0x1330 the pose held (state 3) / no hit (5). */
  pattern = 1;
  rank = 0;
  private count = 0;
  private hold = 0;
  private t = 0;
  private dur = 0;
  /** +0x1354 the spot (state 5: the run), +0x1358 the previous spot. */
  private spot = 0;
  private prevSpot = 0;
  /** +0x1370: what the parts follow (1 hover, 2 set out, 3 go, 4 gone). */
  signal = 0;
  /** +0x135c / +0x1360: the last phase's warning and hit flipbooks on the parts. */
  runShow = 0;
  runHit = 0;
  /** +0x1344: the run's time on its path. */
  runT = 0;
  private target: Vec3 = [0, 0, 0];
  /** +0x1364 / +0x133c / +0x1368: the charge look and the orb's second flipbook (boss6Overlays). */
  private readonly look: Boss6Look = { charge: 0, chargeN: 0, orb2: false, animFrame: 0 };
  /** +0x1374: the joints' fade (FUN_00416110 → FUN_00488360 / FUN_004c2de0). */
  private fade = 1;
  /** +0x1348 / +0x134c / +0x1350: its light's colour (FUN_00416040: (r, g, g) × 0.7), back to 1 by 0.01 a frame. */
  private glow: [number, number, number] = [1, 1, 1];
  private readonly th1: number;
  private readonly th2: number;
  readonly table: PartEntry[] = [];
  readonly parts: Boss6Part[] = [];
  answers: Boss6Answer[] = [];
  /** DAT_00a11348: a phase-two projectile is out. */
  shotOut = false;
  /** DAT_005fa164: the question is in. */
  questionIn = false;
  private question?: { text: string; slide: number };
  private items: DrawItem[] = [];
  readonly pe: PeImage;

  constructor(rec: SpawnRecord, w: World) {
    const pe = (this.pe = w.pe!);
    const t = rec.tail!;
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    const i16 = (o: number) => (o + 2 <= t.byteLength ? dv.getInt16(o, true) : 0);
    this.place = { pos: [0, 0, 0], angles: [0x8000, 0xa20, 0] };
    this.rig = new CharacterRig(w.skeletons[0x4c]!, 0x4c, i16(2), w.motions, w.skins[0x4c]);
    this.rig.counter = i16(4);
    this.maxHp = i16(10) || 400;
    this.th1 = i16(0xc);
    this.th2 = i16(0xe);
    this.flags = (rec.param | 1) >>> 0;
    w.addObject?.(new BossFile(pe, 0x00598cc8)); // FUN_004253d0
    for (let i = 0; i < 8; i++) {
      this.table.push({ idx: i, active: 0, order: 0, pending: 0, save: [0, 0, 0], z: 0 });
      const p = new Boss6Part(this, i);
      this.parts.push(p);
      w.addObject?.(p);
    }
    if (w.gameMode === 4) {
      // Boss mode (FUN_004134f0): no arrival — at its end (object path 0x1a7 at 1810), G's file (flag 0x32), state 2
      const s = w.path(0x1a7, 1810);
      if (s) {
        this.place.pos = [...s.pos];
        this.place.angles = [...s.angles];
      }
      this.rig.play(0xa5);
      w.flags[0x32] = 1;
      this.signal = 1;
      this.state = 2;
    }
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  /** FUN_00415f10. */
  rankAdd(n: number) {
    this.rank = Math.max(0, Math.min(15, this.rank + n));
  }

  /** The player's place (DAT_00a396a0). */
  player(w: World): Vec3 {
    return [...(w.player ?? w.eye)] as Vec3;
  }

  /** Hits on the player (FUN_004846d0(p, 1, n) for each player in play). */
  hitPlayer(w: World, n: number) {
    hitPlayersIn(w, 1, n); // (FUN_00413ab0 …: player 1 / 2 / both by DAT_00a39540)
  }

  private spotAt(i: number): Vec3 {
    const e = 0x004de168 + i * 12;
    return [this.pe.f32(e), this.pe.f32(e + 4), this.pe.f32(e + 8)];
  }

  private motionEnd(w: World, id: number) {
    return this.rig.motion === id && this.rig.frame === w.motions.frames(id) - 1;
  }

  private anyActive() {
    return this.table.some((e) => e.active !== 0);
  }

  /** FUN_00415f50: a word typed on it (subs 1–5): −@004de15e[players] twice, rank + 2, its light flashes. */
  private typed(w: World): boolean {
    if (this.sub < 1 || this.sub > 5 || !(this.flags & 8)) return false;
    for (let k = 0; k < 2; k++) {
      this.hp -= this.pe.i16(0x004de15e + playerCount(w) * 2);
      this.rankAdd(1);
      this.glow = [1, 0.25, 0.5];
      w.addObject?.(new BossHitFlash(this)); // FUN_00416800
      w.sound?.(0x1625a9);
    }
    this.flags = (this.flags & ~6) >>> 0;
    return true;
  }

  update(w: World) {
    this.items = [];
    this.wordFlags = (this.wordFlags & ~0x200) >>> 0; // FUN_00413700
    let advance = true;
    switch (this.state) {
      case 0:
        this.intro(w);
        advance = false;
        break;
      case 1:
        this.arrive(w);
        break;
      case 2:
        this.wake(w);
        break;
      case 3:
        this.fight(w);
        if (this.hold) advance = false;
        break;
      case 4:
        this.phaseTwo(w);
        break;
      case 5:
        this.lastPhase(w);
        break;
      case 6:
        this.dying(w);
        if (this.dead) return;
        if (this.hold) advance = false;
        break;
    }
    if (this.state >= 3 && this.state <= 5) {
      // FUN_004166f0: it faces the player
      const p = this.place.pos, pl = this.player(w);
      const la = lookAngles(p[0]! - pl[0], this.state === 5 ? 0 : p[1]! - pl[1], p[2]! - pl[2]); // (the last phase: level)
      this.place.angles = [la[0] & 0xffff, la[1] & 0xffff, 0];
    }
    if (this.hp > 0 && this.state >= 3 && this.state <= 5) w.bossBar = this.hp / this.maxHp;
    this.rig.pose(this.place);
    if (advance) this.rig.counter++;
    // FUN_00416040: its light's colour creeps back to white (0.01 a frame); drawn under (r, g, g) × 0.7
    this.glow = this.glow.map((c) => (c < 1 ? f32(c + 0.01) : c)) as [number, number, number];
    const tint = { intensity: f32(0.7), color: [this.glow[0], this.glow[1], this.glow[1]] as [number, number, number] };
    this.look.animFrame = w.animFrame ?? w.frame;
    this.items = boss6Overlays(this.rig.draw(), w.frame, this.look).map((d) => ({ ...d, lightTint: tint }));
    if (this.fade < 1) this.items = this.fade <= 0 ? [] : this.items.map((d) => ({ ...d, alpha: f32((d.alpha ?? 1) * this.fade) }));
    this.items.push(...this.rig.shadow(this.place.pos, this.flags, w));
    this.flags = (this.flags & ~0xe) >>> 0;
    const p = this.place.pos;
    // FUN_00475420: the box on joint 1 (+0x10c), the camera's aim its world position (+0x100) 5 higher
    const j1 = this.rig.joints[1]?.matrix;
    const at1: Vec3 = j1 ? at(j1) : [p[0]!, p[1]!, p[2]!];
    const a: Vec3 = [at1[0], f32(at1[1] + 5), at1[2]];
    this.worldAnchor = a;
    this.anchor = transformPoint(w.view, at1) as Vec3;
    if (this.state >= 3 && this.state <= 5 && !(this.flags & 0x10000)) {
      w.active++;
      w.aims?.push({ pos: [...p], aim: a, slot: -1 }); // FUN_00436f00(5)
    }
    if (this.state === 5) w.bossQuestion = this.question && playerCount(w) > 0 ? { text: this.question.text, slide: this.question.slide } : undefined;
  }

  /** State 0 (FUN_00413730). */
  private intro(w: World) {
    if (w.camPath !== 0xf2) return;
    const t = w.camTime;
    if (t < 0x51e) {
      const s = w.path(0x1a6, 1310);
      if (s) this.place.pos = [f32(752.8753), f32(s.pos[1] + 41.263), f32(-9872.09)];
    } else if (t > 0x628) {
      if (t === 0x667) w.addObject?.(new Boss6Flash());
      if (w.flags[0x31]) {
        this.place.angles = [0, 0x8a20, 0];
        this.place.pos[1] = f32(this.place.pos[1]! - 38);
        this.state = 1;
      }
      return;
    } else {
      const s = w.path(0x1a6, Math.min(t, this.pe.i32(0x00598ba0)));
      if (s) this.place.pos = [f32(752.8753), f32(s.pos[1] + 40.763), f32(-9872.09)];
    }
    this.place.angles = [0x8000, 0xa20, 0];
  }

  /** State 1 (FUN_00413850). */
  private arrive(w: World) {
    if (w.camPath !== 0xf2) return;
    if (this.motionEnd(w, 0xa3)) this.rig.blendTo(0xa5, 0, 0x14);
    if (w.camTime === this.pe.i32(0x005988d0)) {
      w.flags[0x32] = 1;
      this.state = 2;
      this.t = 0;
      this.signal = 1;
    }
    const s = w.path(0x1a7, Math.min(w.camTime, this.pe.i32(0x00598ba4)));
    if (s) {
      this.place.pos = [...s.pos];
      this.place.angles = [...s.angles];
    }
  }

  /** State 2 (FUN_00413940). */
  private wake(w: World) {
    const i = ++this.t;
    if (i === 0xa0) w.sound?.(0x1225a9);
    else if (i === 0xf0) w.sound?.(0x25a9);
    else if (i >= this.pe.i32(0x005988d8)) {
      this.hp = this.maxHp;
      w.addObject?.(new LifeBar(320, 35));
      if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = true; // Boss mode: DAT_00a3e7aa = 1, the clock starts
      w.enemies++;
      w.attackers++;
      this.flags = (this.flags | 0x100) >>> 0;
      w.sound?.(0x1425a9);
      this.state = 3;
      this.sub = 0;
      this.step = 0;
      this.pattern = 1;
      this.rank = Math.max(0, Math.min(15, w.words?.effectiveRank ?? 0));
      this.place.pos = this.spotAt(0);
      this.spot = 1;
      this.target = this.spotAt(1);
      this.t = 0;
    }
  }

  /** The glide of sub 0 (40 frames), then the pattern. */
  private glide(w: World): boolean {
    this.place.pos = easeV(this.place.pos as Vec3, this.target, 0x28 - this.t);
    if (this.t++ <= 0x28) return false;
    this.place.pos = [...this.target];
    this.prevSpot = this.spot;
    this.spot = this.spot + 1 > 4 ? 0 : this.spot + 1;
    this.t = 0;
    this.step = 0;
    this.rig.blendTo(0xa6, 0, 2);
    void w;
    return true;
  }

  /** After a pattern: 20 frames into 0xa5, phase two at or below the threshold, else the next pattern. */
  private nextPattern(w: World, hpLimit: number, nextState: number) {
    this.target = this.spotAt(this.spot);
    this.sub = 0;
    this.step = 0;
    w.sound?.(0x1425a9);
    if (this.hp <= hpLimit) {
      this.flags = (this.flags | 0x100) >>> 0;
      this.state = nextState;
      this.pattern = this.pe.u8(0x004de1d4 + (w.rand() & 3) * 10 + (w.rand() % 10));
      return;
    }
    this.pattern = this.pe.u8(0x004de1a4 + ((w.rand() >> 4) % 10)) + 1;
  }

  /** State 3 (FUN_00413ab0). */
  private fight(w: World) {
    const rig = this.rig;
    const hit = this.typed(w);
    if (this.sub === 0) {
      if (this.glide(w)) this.sub = this.pattern;
      return;
    }
    const flinch = (back: number) => {
      if (rig.motion === 0xb2 && rig.frame === w.motions.frames(0xb2) - 1) {
        this.flags = (this.flags & ~0x40000000) >>> 0;
        rig.blendTo(back, 0, 10);
      }
    };
    const onHit = () => {
      if (hit && !(this.flags & 0x40000000)) {
        this.flags = (this.flags | 0x40000000) >>> 0;
        rig.blendTo(0xb2, 0, 5);
        w.sound?.(0x2225a9);
      }
    };
    const settle = (from: number, frame: number) => {
      if (rig.motion === from && rig.frame === frame) {
        this.dur = 0;
        rig.blendTo(0xa5, 0, 0x14);
      }
      if (rig.motion === 0xa5 && this.dur++ === 0x14) this.nextPattern(w, this.th1, 4);
    };
    if (this.sub === 1) {
      if (this.step === 0) {
        if (this.motionEnd(w, 0xa6)) {
          this.flags = (this.flags & ~0x100) >>> 0;
          rig.blendTo(0xa7, 0, 2);
        } else if (rig.motion === 0xa7) {
          if (rig.frame === 0x37) {
            this.signal = 2;
            w.sound?.(0x125a9);
            w.words?.setup(0, 0x15e);
          }
          if (rig.frame === w.motions.frames(0xa7) - 1) {
            // FUN_00416750: the parts by view depth; the first three (four with two players playing) set out in that order
            const order = [...this.table].sort((a, b) => b.z - a.z);
            for (let k = 0; k < (playersIn(w) === 2 ? 4 : 3); k++) {
              const e = order[k]!;
              e.active = 1;
              e.order = k;
              e.pending = 1;
            }
            this.signal = 3;
            w.sound?.(0x25a9);
            this.dur = 0;
            rig.blendTo(0x99, 0, 2);
            this.step = 1;
          }
        }
      } else if (this.step === 1) {
        if (rig.motion !== 0x99) flinch(0x99);
        else {
          onHit();
          if (!this.anyActive() && !(this.flags & 0x40000000)) {
            this.signal = 1;
            this.flags = (this.flags | 0x100) >>> 0;
            rig.blendTo(0xa8, 0, 2);
            this.step = 2;
          }
        }
      } else settle(0xa8, 0x26);
      return;
    }
    if (this.sub === 2) {
      if (this.step === 0) {
        if (this.motionEnd(w, 0xa6)) rig.blendTo(0xa9, 0, 2);
        else if (rig.motion === 0xa9) {
          if (rig.frame === 0x1e) {
            this.signal = 2;
            w.sound?.(0x125a9);
            w.sound?.(0x1225a9);
            w.words?.setup(0, 0x96);
            this.flags = (this.flags | 0x100) >>> 0;
          }
          if (rig.frame === w.motions.frames(0xa9) - 1) {
            this.signal = 3;
            this.dur = 0;
            rig.blendTo(0x9b, 0, 2);
            this.step = 1;
          }
        }
      } else if (this.step === 1) {
        if (rig.motion === 0x9b) {
          onHit();
          if (!this.anyActive() && !(this.flags & 0x40000000)) {
            this.signal = 1;
            w.sound?.(0x25a9);
            this.flags = (this.flags | 0x100) >>> 0;
            rig.blendTo(0xaa, 0, 2);
            this.step = 2;
          }
        } else flinch(0x9b);
        if (!(this.flags & 0x100)) this.wordFlags = (this.wordFlags | 0x200) >>> 0;
      } else {
        settle(0xaa, w.motions.frames(0xaa) - 1);
        this.flags = (this.flags & ~0x100) >>> 0;
      }
      return;
    }
    // pattern 3: the charge
    switch (this.step) {
      case 0:
        if (this.motionEnd(w, 0xa6)) {
          this.flags = (this.flags & ~0x100) >>> 0;
          rig.blendTo(0xac, 0, 2);
        } else if (rig.motion === 0xac) {
          if (rig.frame === 0xb) {
            this.signal = 2;
            w.sound?.(0x125a9);
            w.sound?.(0x1225a9);
          }
          // FUN_00413ab0: the charge look once a part is active (+0x1364 = 1, +0x133c = 0)
          if (this.signal === 2 && this.look.charge === 0 && this.anyActive()) [this.look.charge, this.look.chargeN] = [1, 0];
          if (rig.frame === 0x37) w.sound?.(0x1625a9);
          else if (rig.frame === w.motions.frames(0xac) - 1) {
            this.target = this.player(w);
            this.t = 0;
            this.dur = this.pe.i16(0x004de1b4 + this.rank * 2);
            this.count = 0;
            rig.blendTo(0x9d, 0, 10);
            w.sound?.(0x1b25a9);
            this.step = 1;
            w.words?.setup(0, 0x352);
          }
          if (rig.frame === 0x37) w.words?.setup(0, 0x352); // (the exe calls FUN_004b1510(0, 0x352) every frame of this step)
        }
        break;
      case 1:
      case 2: {
        if (hit) this.count++;
        const need = this.pe.i16(0x004de1ae + playerCount(w) * 2);
        if (this.step === 1 && rig.motion === 0x9d && rig.frame === 0x1e) this.hold = 1;
        if (this.count >= need && (this.step === 1 || rig.frame < 0x2a)) {
          this.t = 0;
          this.flags = (this.flags | 0x100) >>> 0;
          rig.blendTo(0xb2, 0, 0xf);
          w.sound?.(0x2225a9);
          w.sound?.(0x1c25a9);
          this.hold = 0;
          if (this.step === 1) this.wordFlags = (this.wordFlags | 0x200) >>> 0;
          this.step = 5;
          break;
        }
        if (this.step === 1) {
          this.place.pos = easeV(this.place.pos as Vec3, this.target, this.dur - this.t);
          this.t++;
          const p = this.place.pos;
          if (Math.hypot(p[0]! - this.target[0], p[1]! - this.target[1], p[2]! - this.target[2]) <= 30) {
            this.hold = 0;
            this.step = 2;
          }
          this.wordFlags = (this.wordFlags | 0x200) >>> 0;
          break;
        }
        if (rig.frame === 0x2a) {
          this.hitPlayer(w, 5);
          this.rankAdd(-3);
          this.flags = (this.flags | 0x100) >>> 0;
          w.sound?.(0x1c25a9);
          w.sound?.(0x1d23a9);
        } else if (rig.frame === w.motions.frames(rig.motion) - 1) {
          this.target = this.spotAt(this.prevSpot);
          this.t = 0;
          this.flags = (this.flags | 0x100) >>> 0;
          rig.blendTo(0x9c, 0, 2);
          this.step = 3;
        }
        break;
      }
      case 3:
        this.place.pos = easeV(this.place.pos as Vec3, this.target, 0x28 - this.t);
        if (this.t++ > 0x28) {
          this.place.pos = [...this.target];
          this.t = 0;
          this.signal = 1;
          w.sound?.(0x25a9);
          this.look.charge = 2; // the charge look shrinks away
          rig.blendTo(0xab, 0, 2);
          this.step = 4;
        }
        this.dropWord = true; // FUN_004b3cb0
        break;
      case 4:
        if (rig.motion === 0xab && rig.frame === 0xf) {
          this.dur = 0;
          rig.blendTo(0xa5, 0, 0x14);
        }
        if (rig.motion === 0xa5 && this.dur++ === 0x14) this.nextPattern(w, this.th1, 4);
        break;
      case 5:
        if (this.motionEnd(w, 0xb2)) {
          this.target = this.spotAt(this.prevSpot);
          this.t = 0;
          rig.blendTo(0x9c, 0, 0x14);
          this.step = 3;
        }
        break;
    }
  }

  /** State 4 (FUN_004149f0): phase two. */
  private phaseTwo(w: World) {
    const rig = this.rig;
    const hit = this.typed(w);
    if (this.sub === 0) {
      if (!this.glide(w)) return;
      this.shotOut = true;
      this.sub = 4;
      this.step = 0;
      // the projectile at the player's place + @004de2c0[pattern], turned from the spot to the player
      const pl = this.player(w), sp = this.spotAt(this.prevSpot);
      const [pitch, yaw] = lookAngles(pl[0] - sp[0], pl[1] - sp[1], pl[2] - sp[2]);
      const m = rotateXLocal(rotateYLocal(translateLocal(identity(), ...pl), yaw), pitch);
      const e = 0x004de2c0 + this.pattern * 12;
      const pos = transformPoint(m, [this.pe.f32(e), this.pe.f32(e + 4), this.pe.f32(e + 8)]) as Vec3;
      w.words?.setup(0, [100, 300, 500, 600, 700][this.pattern] ?? 700);
      this.dropWord = true;
      w.addObject?.(new Boss6Shot(this, Math.min(this.pattern, 3), pos, [(-pitch) & 0xffff, (yaw + 0x8000) & 0xffff, 0], w));
      return;
    }
    if (this.step === 0) {
      if (this.motionEnd(w, 0xa6)) {
        this.flags = (this.flags & ~0x100) >>> 0;
        rig.blendTo(0xad, 0, 2);
        w.sound?.(0x1225a9);
      } else if (this.motionEnd(w, 0xad)) {
        this.t = 0;
        this.signal = 2;
        for (const e of this.table) e.active = e.pending = 1;
        w.sound?.(0x125a9);
        rig.blendTo(0xaf, 0, 2);
      } else if (rig.motion === 0xaf && !this.anyActive()) {
        for (const e of this.table) e.active = e.pending = 1;
        this.signal = 3;
        rig.blendTo(0xb0, 0, 2);
        this.flags = (this.flags | 0x10000) >>> 0;
        this.step = 1;
      }
    } else if (this.step === 1) {
      if (this.motionEnd(w, 0xb0)) rig.blendTo(0xb1, 0, 2);
      else if (rig.motion === 0xb1) {
        if (hit && !(this.flags & 0x40000000)) {
          this.flags = (this.flags | 0x40000000) >>> 0;
          rig.blendTo(0xb2, 0, 5);
          w.sound?.(0x2225a9);
        }
        if (!this.anyActive() && !(this.flags & 0x40000000)) {
          this.flags = ((this.flags & ~0x10000) | 0x100) >>> 0;
          this.signal = 1;
          w.sound?.(0x25a9);
          rig.blendTo(0xae, 0, 2);
          this.step = 2;
        }
      } else if (this.motionEnd(w, 0xb2)) {
        this.flags = (this.flags & ~0x40000000) >>> 0;
        rig.blendTo(0xb1, 0, 10);
      }
    } else {
      if (this.motionEnd(w, 0xae)) {
        this.dur = 0;
        rig.blendTo(0xa5, 0, 0x14);
      }
      if (rig.motion === 0xa5 && this.dur++ === 0x14) {
        w.sound?.(0x1425a9);
        if (this.hp > this.th2) {
          this.target = this.spotAt(this.spot);
          this.sub = 0;
          this.step = 0;
          this.runShow = this.runHit = 0;
          this.pattern = this.pe.u8(0x004de1d4 + this.pattern * 10 + (w.rand() % 10));
          this.flags = (this.flags & ~0x100) >>> 0;
        } else {
          this.flags = (this.flags | 0x100) >>> 0;
          this.spot = 0;
          this.state = 5;
          this.step = 0;
          this.sub = 5;
        }
      }
    }
  }

  /** FUN_00416600: the run's path point, relative to camera path 0xf2's eye at 1810. */
  private runPoint(w: World, path: number, t: number): Vec3 {
    const s = w.path(path, t);
    const c = w.sampleCamera?.(0xf2, 1810);
    const p: Vec3 = s ? [s.pos[0], f32(s.pos[1] - f32(22.2)), s.pos[2]] : [0, 0, 0];
    const e = c ? c.eye : [0, 0, 0];
    return [f32(p[0] + e[0]!), f32(p[1] + f32(e[1]! - 15)), f32(p[2] + e[2]!)];
  }

  private run(i: number, o: number) {
    return this.pe.f32(0x004de200 + this.spot * 0x18 + i * 4 + o);
  }

  /** Answers needed by the run's decision point (@004de210[spot][players]). */
  private answersNeeded(w: World) {
    return this.pe.i16(0x004de210 + this.spot * 0x18 + playerCount(w) * 2);
  }

  /**
   * The answers' danger (FUN_00415a50): 1 with the run's answers given; else the time left to its decision point, from 1
   * at half of it down to 0 at 60 frames (FUN_004b3da0(end / 2, trunc(step · 60), end − t)).
   */
  answerDanger(w: World): number {
    if (this.count >= this.answersNeeded(w)) return 1;
    const end = Math.trunc(this.run(3, 0)), lo = Math.trunc(f32(this.run(0, 0) * 60)), hi = end >> 1, left = f32(end - this.runT);
    return left < lo ? 0 : left > hi ? 1 : f32((left - lo) / (hi - lo));
  }

  /** State 5 (FUN_00415140): the last phase. */
  private lastPhase(w: World) {
    const rig = this.rig;
    const hit = this.typed(w);
    if (this.hp < 1) {
      if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = false; // Boss mode: DAT_00a3e7aa = 0, the clock stops
      for (const q of [0, 1]) if (w.players?.[q] || q === 0) addPoints(statsOf(w, q), 1500); // both players' blocks // FUN_00484c40(0 / 1, 0x5dc, 0)
      this.flags = (this.flags | 0x100) >>> 0;
      this.state = 6;
      this.sub = 0;
      this.step = 0;
      this.hold = 0;
      rig.play(0xa1);
      this.signal = 3;
      w.sound?.(0x325a9);
      this.runShow = this.runHit = 0;
      this.clearAnswers();
      return;
    }
    const newQuestion = () => {
      this.clearAnswers();
      this.question = undefined;
      this.questionIn = false;
      w.words?.setup(8, -2);
      if (w.words) w.words.ordered = 1; // DAT_00a3bac0 | 0x104, DAT_00a3bacc = 1: the answers are entries 1, 2, 3
      for (let i = 0; i < 3; i++) {
        const a = new Boss6Answer(this, i, w);
        this.answers.push(a);
        w.addObject?.(a);
      }
    };
    switch (this.step) {
      case 0:
        this.target = this.runPoint(w, 0x1aa + this.spot, 60);
        this.t = 0;
        this.runT = 60;
        this.step = 1;
      // falls through
      case 1:
        this.place.pos = easeV(this.place.pos as Vec3, this.target, 0x28 - this.t);
        if (this.t++ < 0x29) break;
        this.place.pos = [...this.target];
        this.t = 0;
        rig.blendTo(0xa6, 0, 2);
        this.step = 2;
        break;
      case 2:
        if (rig.motion === 0x9f) {
          if (this.motionEnd(w, 0x9f)) {
            this.t = 0;
            rig.blendTo(0xa0, 0, 2);
            w.sound?.(0x1925a9);
            this.look.orb2 = true; // +0x1368 = 1
          }
        } else if (rig.motion === 0xa0) {
          this.fade = f32(this.fade - f32(0.016));
          if (this.t++ < 0x3c) break;
          this.fade = 0;
          this.count = 0;
          this.flags = (this.flags & ~0x100) >>> 0;
          this.hold = 0;
          rig.blendTo(0xa4, 0, 2);
          newQuestion();
          this.runT = 0;
          this.step = 3;
        } else if (this.motionEnd(w, 0xa6)) {
          this.signal = 2;
          w.sound?.(0x125a9);
          w.sound?.(0x225a9);
          rig.blendTo(0x9f, 0, 2);
        }
        break;
      case 3: {
        if (hit) {
          this.count++;
          newQuestion();
        }
        this.place.pos = this.runPoint(w, 0x1aa + this.spot, this.runT);
        this.runT = f32(this.runT + this.run(0, 0));
        if (this.run(3, 0) - 18 <= this.runT) this.runShow = 1;
        if (this.hold === 0 && this.run(3, 0) <= this.runT) {
          if (this.count < this.answersNeeded(w)) this.step = 4;
          else {
            this.dur = this.pe.i16(0x004de210 + this.spot * 0x18);
            this.spot = this.spot + 1 > 7 ? 0 : this.spot + 1;
            this.runT = 0;
            this.target = this.runPoint(w, 0x1aa + this.spot, 0);
            w.sound?.(0x2625a9);
            this.runShow = 0;
            this.t = 0;
            this.step = 5;
          }
        }
        this.wordFlags = ((this.wordFlags & ~0x200) | 0x400) >>> 0;
        break;
      }
      case 4: {
        if (hit) {
          this.count++;
          newQuestion();
          this.runShow = 0;
          this.runHit = 1;
          this.hold = 1;
        }
        this.place.pos = this.runPoint(w, 0x1aa + this.spot, this.runT);
        this.runT = f32(this.runT + this.run(0, 0));
        if (this.hold === 0 && this.run(2, 0) <= this.runT) {
          this.hold = 1;
          this.hitPlayer(w, 7);
          newQuestion();
          this.rankAdd(-3);
          this.runShow = 0;
          this.runHit = 1;
          w.sound?.(0x2725a9);
          break;
        }
        if (this.runT <= this.run(1, 0)) break;
        this.spot = this.spot + 1 > 7 ? 0 : this.spot + 1;
        this.runT = 0;
        this.count = 0;
        this.hold = 0;
        this.runShow = this.runHit = 0;
        this.step = 3;
        break;
      }
      case 5:
        if (hit) {
          this.count++;
          newQuestion();
        }
        this.place.pos = easeV(this.place.pos as Vec3, this.target, this.dur - this.t);
        if (this.t++ <= this.dur) break;
        this.place.pos = [...this.target];
        this.runT = 0;
        this.count = 0;
        this.hold = 0;
        this.step = 3;
        break;
    }
    if (this.step >= 3) this.stepQuestion(w);
  }

  /** FUN_004b1aa0 / FUN_004b1b60(q, 1): the question (entry 0 of group 8's file) sliding in. */
  private stepQuestion(w: World) {
    if (!this.question) {
      const e = w.words?.fileEntry(0);
      if (e) this.question = { text: e.text, slide: -0x3c0 };
    }
    const q = this.question;
    if (!q || playerCount(w) === 0) return; // (it waits while nobody plays: the continue countdown)
    if (q.slide < 0) q.slide += 8;
    if (q.slide >= 0) this.questionIn = true;
  }

  /** FUN_004158b0: the answers go. */
  clearAnswers() {
    for (const a of this.answers) a.leave();
    this.answers = [];
  }

  /** State 6 (FUN_00415c90): the death. */
  private dying(w: World) {
    if (this.fade < 1) this.fade = Math.min(1, f32(this.fade + f32(0.02)));
    switch (this.sub) {
      case 0:
        this.fade = 0;
        w.attackers--;
        w.enemies--;
        w.bossBar = 0;
        w.fightCamDone = true;
        w.bossQuestion = undefined;
        this.dropWord = true;
        this.hold = 0;
        this.sub = 1;
      // falls through
      case 1:
        if (w.camPath !== 0xf5) break;
        this.sub = 2;
      // falls through
      case 2: {
        if (w.camPath !== 0xf5) break;
        const t = w.camTime;
        if (t === 100) this.rig.blendTo(0xa3, 0xc, 10);
        if (this.rig.motion === 0xa3 && this.rig.frame === 0x20) this.hold = 1;
        if (t < 0xc9) {
          const s = w.path(0x1a8, t);
          if (s) {
            this.place.pos = [...s.pos];
            this.place.angles = [...s.angles];
          }
          if (t === 200) {
            w.addObject?.(new Boss6Death([...this.place.pos] as Vec3)); // FUN_00416990
            this.sub = 3;
            this.t = 0;
          }
        }
        break;
      }
      case 3:
        if (++this.t > 0x1d) {
          this.signal = 4;
          this.dead = true;
        }
        break;
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** The boss's parts (FUN_00416dd0 → FUN_00416e00, states @00598d08). */
export class Boss6Part implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0x38000008;
  hp = 0;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  danger = 1;
  state = 0;
  sub = 0;
  private t = 0;
  private dur = 0;
  private period = 1;
  /** +0x1354: the spin. */
  private spin = 0;
  /** +0x1344: its scale (fading in). */
  private scale = 0;
  /** +0x136c: 1 ends the trail (FUN_004191e0). */
  trailEnd = true;
  /** FUN_00419180: a trail behind it (+0x136c = 0). */
  private startTrail(w: World) {
    this.trailEnd = false;
    w.addObject?.(new PartTrail(this, this.scale || 1));
  }
  /** Its place (the trail's head). */
  get at(): Vec3 {
    return this.pos;
  }
  /** +0x1340: 0 drawn, 1 hidden, 2 drawn big (0x785). */
  private mode = 0;
  private pos: Vec3 = [0, 0, 0];
  private aim: Vec3 = [0, 0, 0];
  private items: DrawItem[] = [];
  private readonly boss: Stage6Boss;
  readonly idx: number;

  constructor(boss: Stage6Boss, idx: number) {
    this.boss = boss;
    this.idx = idx;
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  private get entry() {
    return this.boss.table[this.idx]!;
  }

  /**
   * FUN_00418ee0: its place 15 out from a point by the boss's joint 1 (+0x2c8: joint · (2.3121, 0.1097, 0)), turned with the
   * boss, then rotZ(a), rotY((a − 0x4000) · 1.75 + 4096) for a = (index · 16 + spin) · 0x200.
   */
  private ringPlace(): Vec3 {
    const b = this.boss, j = b.rig.joints[1]?.matrix;
    const c = j ? transformPoint(j, [f32(2.3121), f32(0.1097), 0]) : ([...b.place.pos] as Vec3);
    let m = translateLocal(identity(), ...c);
    m = rotateYLocal(m, b.place.angles[1]!);
    m = rotateXLocal(m, b.place.angles[0]!);
    const a = (this.idx * 0x10 + this.spin) * 0x200;
    m = rotateZLocal(m, a & 0xffff);
    // then rotY trunc((a − 0x4000) · 1.75 + 4096) (the exe's other branch, a in [0xc000, 0x4000), never runs)
    m = rotateYLocal(m, Math.trunc((a - 0x4000) * 1.75 + 4096) & 0xffff);
    return transformPoint(m, [0, 0, -15]) as Vec3;
  }

  /** The boss's joint 5 (+0x508). */
  private joint5(): Vec3 {
    const j = this.boss.rig.joints[5]?.matrix;
    return j ? at(j) : ([...this.boss.place.pos] as Vec3);
  }

  /** FUN_00419060: typed — a hit on the boss when it was the last one pending (patterns 1 / 2). */
  private typedHit(w: World): boolean {
    if (!(this.flags & 8)) return false;
    const b = this.boss;
    const pending = b.table.filter((e) => e.pending).length;
    if ((b.sub === 1 && pending === 1) || (b.sub === 2 && (pending === 1 || (w.items?.used ?? 0) & 0x800) && !(b.flags & 0x40000000))) b.wordDone(w, this.flags & 2 ? 0 : 1);
    this.entry.pending = 0;
    const v = transformPoint(w.view, this.pos);
    w.addObject?.(new PartHit([v[0]!, v[1]!, f32(v[2]! + 1)])); // FUN_00419060 → FUN_00419130, 1 in front of it
    w.sound?.(0x1116a9);
    return true;
  }

  /** The fly target for a view point (x, y) at depth −2.5, `k` frames out (pattern 1 × 1/2, 1/3; pattern 2 × 1/3, 1/4). */
  private flyPoint(w: World, k: number, kx: number, ky: number): Vec3 {
    const inv = invert(w.view);
    return transformPoint(inv, [f32(k * this.aim[0] * kx), f32(k * this.aim[1] * ky), this.aim[2]]) as Vec3;
  }

  /** Its count from 0 on the next frame (the frame that sets it does not count: `update` adds 1 after each). */
  private start() {
    this.t = -1;
  }

  /** FUN_00484970: the hit by where it is on the screen (640 × 480, within ±304 / ±224) — with two players the one on its side. */
  private hitSeen(w: World, n: number) {
    const v = transformPoint(w.view, this.pos), k = -w.projScale / v[2]!;
    const x = k * v[0]!, y = k * v[1]!;
    if (Math.abs(x) >= 304 || Math.abs(y) >= 224) return;
    if (playerCount(w) === 2) w.hitPlayer(x >= 0 ? 1 : 0, 1, n);
    else hitPlayersIn(w, 1, n);
  }

  private moveTo(p: Vec3, n: number) {
    const d: Vec3 = [p[0] - this.pos[0], p[1] - this.pos[1], p[2] - this.pos[2]];
    this.pos = [f32(this.pos[0] + d[0] / n), f32(this.pos[1] + d[1] / n), f32(this.pos[2] + d[2] / n)];
  }

  /** Sets out at the player (the view point 2.5 in front at its screen place). */
  private setOut(w: World, table: number) {
    const v = transformPoint(w.view, this.pos);
    this.aim = [f32((v[0]! * -2.5) / v[2]!), f32((v[1]! * -2.5) / v[2]!), -2.5];
    this.t = 0;
    this.dur = this.boss.pe.i16(table + this.boss.rank * 2);
  }

  /** The glide back to its ring place (30 frames, from the screen's edge). */
  private comeBack(w: World): boolean {
    if (this.t >= 0x1e) return true;
    const ring = transformPoint(w.view, this.ringPlace());
    const k = 0x1e - this.t;
    const inv = invert(w.view);
    const p = transformPoint(inv, [f32((k * 0.5 + 1) * ring[0]!), f32((k * f32(1 / 3) + 1) * ring[1]!), ring[2]!]) as Vec3;
    this.moveTo(p, k);
    return false;
  }

  update(w: World) {
    const b = this.boss;
    this.items = [];
    this.wordFlags = (this.wordFlags & ~0x200) >>> 0; // FUN_00416e00
    this.mode = 0;
    let drawn = true;
    switch (this.state) {
      case 0: // FUN_00416e30
        drawn = false;
        if (b.signal !== 0) {
          this.spin = 0;
          this.t = 0;
          this.scale = 0;
          this.pos = this.ringPlace();
          this.state = 1;
        }
        break;
      case 1: // FUN_00416e90: the appearance
        this.t++;
        if (this.t > 9 && this.t < 0xf0) this.items.push(this.viewFlip(w, 0x1a70 - (this.t % 0x21), [0.5, 0.5, 0.5]));
        if (this.t > 199 && this.t < 0xe6) this.items.push(this.viewFlip(w, (this.t % 0x18) + 0x16e4, [0.4, 4, 0.4]));
        drawn = this.t > 199;
        if (drawn && this.scale < 1) this.scale = f32(this.scale + 0.05);
        if (this.t > 0xef) {
          this.state = 2;
          this.sub = 0;
        }
        break;
      case 2: // FUN_00417050: hovering
        if (this.typedHit(w)) this.entry.pending = 0;
        this.spin++;
        this.pos = this.ringPlace();
        if (b.signal === 2) {
          const e = this.entry;
          if (b.sub >= 1 && b.sub <= 3) {
            e.active = e.pending = e.order = 0;
            e.z = transformPoint(w.view, this.pos)[2]!;
          }
          this.t = 0;
          this.state = b.sub + 2;
          this.sub = 0;
        } else if (b.signal === 4) this.state = 8;
        break;
      case 3:
        drawn = this.pattern1(w);
        break;
      case 4:
        drawn = this.pattern2(w);
        break;
      case 5:
        drawn = this.charge(w);
        break;
      case 6:
        drawn = this.phaseTwo(w);
        break;
      case 7: // FUN_00418bb0: the last phase
        this.typedHit(w);
        if (this.sub === 0) {
          this.startTrail(w);
          this.sub = 1;
        }
        this.spin += b.signal === 2 ? 2 : b.signal === 3 ? 1 : 0;
        if (b.signal === 4) this.state = 8;
        this.pos = this.ringPlace();
        if (b.runShow) this.items.push(this.viewFlip(w, ((w.animFrame ?? w.frame) % 0x18) + 0x1a50, [0.8, 0.8, 0.8]));
        if (b.runHit) this.items.push(this.viewFlip(w, ((w.animFrame ?? w.frame) % 0x18) + 0x16e4, [0.4, 4, 0.4]));
        break;
      case 8: // FUN_00418d40
        this.trailEnd = true;
        this.dead = true;
        this.dropWord = true;
        return;
    }
    if (this.state >= 3) this.t++;
    this.flags = (this.flags & ~0xe) >>> 0;
    this.worldAnchor = [...this.pos];
    this.anchor = transformPoint(w.view, this.pos) as Vec3;
    if (drawn && this.mode !== 1) {
      const s = this.state === 1 ? this.scale : 1;
      const m = scaleLocal(rotateYLocal(translateLocal(identity(), ...this.pos), (w.frame << 8) & 0xffff), s, s, s);
      this.items.push({ model: this.mode === 2 ? 0x785 : 0x75d, world: m, lightTint: camLight(w) }); // FUN_00418df0
    }
  }

  /** A flipbook drawn at its view place (the camera's frame). */
  private viewFlip(w: World, model: number, s: [number, number, number]): DrawItem {
    const v = transformPoint(w.view, this.pos);
    const m = scaleLocal(translateLocal(invert(w.view), ...v), ...s);
    return { model, world: m };
  }

  /** State 3 (FUN_004171e0): pattern 1, one by one. */
  private pattern1(w: World): boolean {
    const b = this.boss, e = this.entry;
    const typed = this.typedHit(w);
    this.spin++;
    switch (this.sub) {
      case 0:
        if (b.signal !== 3) break;
        if (e.active === 1) {
          this.t = 0;
          this.period = Math.max(1, b.pe.i16(0x004de368 + b.rank * 2));
          this.sub = 1;
        } else this.sub = 5;
        break;
      case 1:
        if (Math.trunc(this.t / this.period) === e.order) {
          this.setOut(w, 0x004de388);
          this.startTrail(w);
          w.sound?.(0x1125a9);
          this.sub = 2;
        }
        break;
      case 2:
        if (typed) {
          this.t = 0;
          this.sub = 4;
          break;
        }
        if (this.t < this.dur - 2) {
          this.moveTo(this.flyPoint(w, this.dur - this.t, 0.5, f32(1 / 3)), this.dur - this.t);
          if (this.t !== 0 && this.t < this.dur - 10) this.wordFlags = (this.wordFlags | 0x200) >>> 0;
          break;
        }
        b.hitPlayer(w, 7);
        b.rankAdd(-3);
        this.t = 0;
        this.trailEnd = true;
        // DAT_00a3b7c8 / cc = 180: nobody is hit again before the next part is past
        for (const p of w.players ?? []) p.grace = 0xb4;
        this.sub = 3;
        break;
      case 3:
        this.dropWord = true; // FUN_004b3cb0
        this.t = 0;
        this.startTrail(w);
        this.sub = 4;
        break;
      case 4:
        if (!this.comeBack(w)) break;
        e.active = e.pending = 0;
        this.trailEnd = true;
        this.sub = 5;
        break;
      case 5:
        this.pos = this.ringPlace();
        if (b.signal === 1) this.state = 2;
        break;
    }
    return true;
  }

  /** State 4 (FUN_00417840): pattern 2 — odd parts join their even neighbours, the pairs fly at once. */
  private pattern2(w: World): boolean {
    const b = this.boss, e = this.entry, odd = (this.idx & 1) === 1;
    const mate = b.table[odd ? this.idx - 1 : this.idx + 1]!;
    const typed = this.typedHit(w);
    this.spin++;
    switch (this.sub) {
      case 0:
        this.pos = this.ringPlace();
        e.save = [...this.pos];
        this.start();
        this.sub = 1;
        break;
      case 1:
        if (!odd) {
          if (mate.order) {
            e.order = 1;
            this.start();
            this.sub = 2;
          }
        } else {
          this.pos = easeV(this.pos, mate.save, 10 - this.t);
          if (this.t > 7) {
            e.order = 1;
            this.sub = 2;
          }
        }
        break;
      case 2:
        if (!odd) {
          this.mode = 1;
          const [pitch, yaw] = lookAngles(mate.save[0] - this.pos[0], mate.save[1] - this.pos[1], mate.save[2] - this.pos[2]);
          const m = translateLocal(rotateXLocal(rotateXLocal(rotateYLocal(translateLocal(identity(), ...this.pos), yaw), pitch), 0x4000), 0, f32((0x28 - this.t) * 0.05), 0);
          // FUN_004af820(1, the camera's pitch / yaw, white) around it
          this.items.push({ model: 0x75e + this.t, world: m, lightTint: camLight(w) });
          if (this.t > 0x28) {
            e.active = e.pending = 1;
            this.t = 0;
            this.sub = 3;
          }
        } else if (mate.order) this.sub = 3;
        break;
      case 3:
        if (!odd) {
          this.mode = 2;
          if (b.signal === 3) {
            this.setOut(w, 0x004de3a8);
            this.start();
            w.sound?.(0xe25a9);
            this.sub = 4;
          }
        } else {
          this.mode = 1;
          if (b.signal === 3) this.sub = 4;
        }
        break;
      case 4:
        if (!odd) {
          this.mode = 2;
          if (typed) {
            e.order = 0;
            this.t = 0;
            this.sub = 6;
            break;
          }
          if (this.t < this.dur - 2) {
            this.moveTo(this.flyPoint(w, this.dur - this.t, f32(1 / 3), 0.25), this.dur - this.t);
            if (this.t !== 0 && this.t < this.dur - 0x1e) this.wordFlags = (this.wordFlags | 0x200) >>> 0;
            break;
          }
          this.hitSeen(w, 7);
          b.rankAdd(-3);
          this.t = 0;
          this.sub = 5;
        } else {
          this.mode = 1;
          if (mate.order === 0) {
            this.pos = [...mate.save];
            this.t = 0;
            this.sub = 6;
          }
        }
        break;
      case 5:
        this.mode = 2;
        this.dropWord = true;
        e.order = 0;
        this.t = 0;
        this.sub = 6;
        break;
      case 6:
        if (!this.comeBack(w)) break;
        e.active = e.pending = 0;
        this.sub = 7;
        break;
      case 7:
        this.pos = this.ringPlace();
        if (b.signal === 1) this.state = 2;
        break;
    }
    return true;
  }

  /** State 5 (FUN_004183f0): pattern 3 — onto the boss's joint, back one every 3 frames. */
  private charge(w: World): boolean {
    const b = this.boss, e = this.entry;
    this.typedHit(w);
    this.spin++;
    switch (this.sub) {
      case 0:
        this.pos = this.ringPlace();
        this.start();
        this.sub = 1;
        return true;
      case 1:
        this.pos = easeV(this.pos, this.joint5(), 0x28 - this.t);
        if (this.t > 0x28) {
          this.pos = this.joint5();
          e.active = e.pending = 1;
          this.sub = 2;
        }
        return true;
      case 2:
        if (b.signal === 1) {
          this.start();
          this.sub = 3;
        }
        return false;
      case 3:
        if (Math.trunc(this.t / 3) === this.idx) {
          this.pos = this.joint5();
          this.start();
          this.sub = 4;
        }
        return false;
      default:
        this.pos = easeV(this.pos, this.ringPlace(), 0x28 - this.t);
        if (this.t > 0x28) {
          this.pos = this.ringPlace();
          this.state = 2;
        }
        void w;
        return true;
    }
  }

  /** State 6 (FUN_00418830): phase two — back to their places, hidden while the projectile is out. */
  private phaseTwo(w: World): boolean {
    const b = this.boss, e = this.entry;
    this.typedHit(w);
    this.spin++;
    switch (this.sub) {
      case 0:
        this.pos = this.ringPlace();
        this.aim = e.save.some((v) => v !== 0) ? [...e.save] : [...this.pos];
        this.start();
        this.sub = 1;
        return true;
      case 1:
        this.pos = easeV(this.pos, this.aim, 10 - this.t);
        if (this.t > 10) {
          this.pos = [...this.aim];
          e.active = e.pending = 0;
          this.sub = 2;
        }
        return true;
      case 2:
        if (b.signal === 3) this.sub = 3;
        return true;
      case 3:
        if (!b.shotOut) {
          this.pos = [...e.save]; // where the monster's joints were
          this.start();
          this.sub = 4;
        }
        return false;
      case 4:
        this.pos = easeV(this.pos, this.ringPlace(), 0x14 - this.t);
        if (this.t > 0x14) {
          this.pos = this.ringPlace();
          e.active = e.pending = 0;
          this.sub = 5;
        }
        return true;
      default:
        this.pos = this.ringPlace();
        if (b.signal === 1) this.state = 2;
        void w;
        return true;
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** The flash at the camera (FUN_00416900): flipbook 0x16cc + n / 2 at (0, 0, −8.6) turned 0xf000, 16 frames. */
class Boss6Flash implements GameObject {
  dead?: boolean;
  private n = 0;
  private items: DrawItem[] = [];
  update(w: World) {
    const m = rotateXLocal(translateLocal(invert(w.view), 0, 0, f32(-8.6)), 0xf000);
    this.items = [{ model: (this.n >> 1) + 0x16cc, world: m }];
    this.n += 2;
    if (this.n === 0x10) w.shakeStart = 0x30; // DAT_00a3b84c
    if (this.n >= 0x21) this.dead = true;
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * A phase-two projectile (FUN_00419350 / FUN_00419b10 / FUN_00419fb0 / FUN_0041a6f0), word flags 0x30000008; each waits
 * for the boss's +0x1370 = 3, is lit by a white light of 1 (FUN_004af820) and, typed (FUN_00419ec0 in its subs 2–4),
 * takes 2 · @004de15e[players] from the boss (rank + 1; sounds 0x3425a9 / 0x1117a9 / 0x3e25a9 / 0x316a9 by kind); its end clears the boss's 0x10000 and
 * DAT_00a11348.
 *   0 (skeleton 0x4d motion 0x445, with skeleton 0x4e motion 0xf riding its joint 1): object path 0x1b4 + rand & 1 from
 *     @004de424[i] (70 / 56), 30 frames gliding to its start (FUN_00419770: the path in the frame T(player) · rotY ·
 *     rotX(player − boss) · T(0, 0, −10)), then along it at @00598d2c[rank] a frame (box | 0x4200); past @00598a90[i]
 *     (130 / 120) a hit (1, 7).
 *   1 (0x4f / 0x35): 30 frames still, then animating; at motion frame 0x23 it leaps — vy 4, gravity −0.068, along its yaw
 *     (from the player) by (ground distance − 10) · −0.0077, x / z / gravity × @00598d6c[rank] (sound 0x2a16a9, the box); it pauses
 *     at frame 0x41 until falling, stops at 0x55; below the player's y + 22: a hit (1, 6).
 *   2 (0x50 / 0x3d): 30 frames, then (sound 0x3f25a9, the box) eases to the player's place by 1 / (1 + @004de3e4[rank]) a
 *     frame; within 130 it animates (sound 0x4125a9) and hits (1, 9) at motion frame 0x32.
 *   3 / 4 (0x51 / 0x7b, sound 0x4d17a9): animates, held at frame 0xd; after 30 frames eases by 1 / (1 + @004de404[rank]);
 *     within 50 it animates again and hits (1, 8) at frame 0x2c.
 * Drawn (FUN_004199b0 / FUN_0041a590) as their joints — or, while waiting for the boss (their +0x1328 still 0), only a
 * glow flipbook at joint 1 (0x16); variant 2's strike adds flipbooks 0x9ab / 0x1a50 at its joint 24. Their light
 * (FUN_004af820(1, …)) points along the camera.
 */
/** FUN_00436f00's argument by kind: how far over joint 1 the camera aims. */
const SHOT_AIM = [2, 15, 0, 15];
/** @004de428 / @004de438 turned round: the joint each part 0–7 makes (kinds 0, 1 and 3; kind 2). */
const SHOT_PARTS = [1, 2, 4, 5, 7, 9, 11, 14], SHOT_PARTS_2 = [26, 25, 24, 23, 22, 21, 20, 19];

class Boss6Shot implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0x30000008;
  hp = 0;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  danger = 1;
  private sub = 0;
  private t = 0;
  private dur = 0;
  private count = 0;
  private path = 0;
  private pathT = 0;
  private pathStart = 0;
  private vel: Vec3 = [0, 0, 0];
  private grav = 0;
  private target: Vec3 = [0, 0, 0];
  /** +0x1324: the motion runs. */
  private animate = false;
  private readonly rig?: CharacterRig;
  private readonly rider?: CharacterRig;
  private readonly place: Placement;
  private items: DrawItem[] = [];
  private readonly boss: Stage6Boss;
  private readonly kind: number;

  constructor(boss: Stage6Boss, kind: number, pos: Vec3, angles: Vec3, w: World) {
    this.boss = boss;
    this.kind = kind;
    const [skel, motion] = ([[0x4d, 0x445], [0x4f, 0x35], [0x50, 0x3d], [0x51, 0x7b]] as const)[kind as 0 | 1 | 2 | 3];
    if (w.skeletons[skel]) this.rig = new CharacterRig(w.skeletons[skel]!, skel, motion, w.motions, w.skins[skel]);
    if (kind === 0 && w.skeletons[0x4e]) this.rider = new CharacterRig(w.skeletons[0x4e]!, 0x4e, 0xf, w.motions, w.skins[0x4e]);
    this.place = { pos: [...pos], angles: [...angles] };
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  /** FUN_00419ec0: typed (subs 2–4). */
  private typed(w: World): boolean {
    if (this.sub < 2 || this.sub > 4 || !(this.flags & 8)) return false;
    // FUN_00419ec0 / FUN_0041a4a0 / FUN_0041aa90: for each player who typed it; the other one's turn only sounds
    for (const bit of [2, 4]) {
      if (this.flags & bit) {
        this.boss.hp -= this.boss.pe.i16(0x004de15e + playerCount(w) * 2) * 2;
        this.boss.rankAdd(1);
        w.sound?.(this.kind === 1 ? 0x1117a9 : this.kind === 2 ? 0x3e25a9 : 0x316a9);
      } else w.sound?.(0x1116a9);
    }
    this.flags = (this.flags & ~6) >>> 0;
    return true;
  }

  private hit(w: World, n: number) {
    this.boss.hitPlayer(w, n);
    this.boss.rankAdd(-3);
  }

  /** FUN_00419770: the path's point in the frame at the player turned from the boss, 10 back. */
  private pathPoint(w: World, t: number): Vec3 {
    const b = this.boss, pl = b.player(w), bp = b.place.pos;
    const [pitch, yaw] = lookAngles(pl[0] - bp[0]!, pl[1] - bp[1]!, pl[2] - bp[2]!);
    const s = w.path(this.path, t);
    const m = translateLocal(rotateXLocal(rotateYLocal(translateLocal(identity(), ...pl), yaw), pitch), 0, 0, -10);
    return transformPoint(m, s ? s.pos : [0, 0, 0]) as Vec3;
  }

  private finish(w: World) {
    const b = this.boss;
    b.flags = (b.flags & ~0x10000) >>> 0;
    b.shotOut = false;
    this.dropWord = true;
    this.dead = true;
    this.register(w);
    if (this.kind === 3) w.sound?.(0x4e17a9);
  }

  /** The ease of FUN_0040c4c0(a, b, 1, n). */
  private easeTo(n: number) {
    this.place.pos = easeV(this.place.pos as Vec3, this.target, Math.max(0, n));
  }

  private near(r: number) {
    const p = this.place.pos;
    return Math.hypot(p[0]! - this.target[0], p[1]! - this.target[1], p[2]! - this.target[2]) <= r;
  }

  update(w: World) {
    const b = this.boss, pe = b.pe, rig = this.rig;
    const frame = rig?.frame ?? 0, end = rig ? w.motions.frames(rig.motion) - 1 : 0;
    switch (this.kind) {
      case 0:
        switch (this.sub) {
          case 0:
            if (b.signal !== 3) break;
            this.animate = true;
            this.path = (w.rand() & 1) + 0x1b4;
            this.pathStart = pe.i16(0x004de424 + (this.path - 0x1b4) * 2);
            this.t = 0;
            this.target = this.pathPoint(w, this.pathStart);
            this.sub = 1;
            break;
          case 1:
            this.easeTo(0x1e - this.t);
            if (this.t++ > 0x1e) {
              this.place.pos = [...this.target];
              this.pathT = this.pathStart;
              w.sound?.(0x4417a9);
              this.wordFlags = (this.wordFlags | 0x4200) >>> 0;
              this.sub = 2;
            }
            break;
          case 2:
            this.place.pos = this.pathPoint(w, this.pathT);
            this.pathT = f32(this.pathT + pe.f32(0x00598d2c + b.rank * 4));
            if (this.pathT <= pe.i32(0x00598a90 + (this.path - 0x1b4) * 4)) {
              if (this.flags & 8) {
                w.sound?.(0x3425a9);
                b.hp -= pe.i16(0x004de15e + playerCount(w) * 2) * 2;
                b.rankAdd(1);
                this.sub = 3;
              }
            } else {
              this.hit(w, 7);
              this.sub = 3;
            }
            break;
          default:
            this.finish(w);
            return;
        }
        break;
      case 1: {
        const pl = b.player(w), p = this.place.pos;
        // FUN_004166f0 on the ground plane: its yaw from the player
        const la = lookAngles(p[0]! - pl[0], 0, p[2]! - pl[2]);
        this.place.angles = [la[0] & 0xffff, la[1] & 0xffff, 0];
        switch (this.sub) {
          case 0:
            if (b.signal === 3) {
              this.animate = false;
              this.t = 0;
              this.sub = 1;
            }
            break;
          case 1:
            if (this.t++ > 0x1e) {
              this.t = this.count = 0;
              this.animate = true;
              this.sub = 2;
            }
            break;
          case 2:
            if (++this.count >= 0x33 && this.typed(w)) {
              this.sub = 5;
              break;
            }
            if (frame === 0x23) {
              const k = pe.f32(0x00598d6c + b.rank * 4);
              const d = f32((Math.hypot(p[2]! - pl[2], p[0]! - pl[0]) - 10) * f32(-0.0077));
              const a = this.place.angles[1]! * ((2 * Math.PI) / 65536);
              this.vel = [f32(Math.sin(a) * d * k), 4, f32(Math.cos(a) * d * k)];
              this.grav = f32(f32(-0.068) * k);
              w.sound?.(0x2a16a9);
              this.wordFlags = (this.wordFlags | 0x200) >>> 0;
              this.sub = 3;
            }
            break;
          case 3:
          case 4:
            if (this.typed(w)) {
              this.sub = 5;
              break;
            }
            if (this.sub === 3) {
              if (frame === 0x41) this.animate = false;
              if (this.vel[1] < 0) this.animate = true;
              if (frame === 0x55) {
                this.animate = false;
                this.sub = 4;
              }
            } else if (p[1]! < pl[1] + 22) {
              this.hit(w, 6);
              this.sub = 5;
              break;
            }
            this.place.pos = [f32(p[0]! + this.vel[0]), f32(p[1]! + this.vel[1]), f32(p[2]! + this.vel[2])];
            this.vel[1] = f32(this.vel[1] + this.grav);
            break;
          default:
            this.finish(w);
            return;
        }
        break;
      }
      default: {
        // 2 and 3: the glide and the strike
        const reach = this.kind === 2 ? 130 : 50;
        switch (this.sub) {
          case 0:
            if (b.signal !== 3) break;
            this.t = 0;
            if (this.kind === 3) {
              this.animate = true;
              w.sound?.(0x4d17a9);
            }
            this.sub = 1;
            break;
          case 1:
            if (this.kind === 3 && rig?.motion === 0x7b && frame === 0xd) this.animate = false;
            if (this.t++ > 0x1e) {
              this.target = b.player(w);
              this.dur = pe.i16((this.kind === 2 ? 0x004de3e4 : 0x004de404) + b.rank * 2);
              if (this.kind === 2) w.sound?.(0x3f25a9);
              this.wordFlags = (this.wordFlags | 0x200) >>> 0;
              this.sub = 2;
            }
            break;
          case 2:
            if (this.typed(w)) {
              this.sub = 4;
              break;
            }
            this.easeTo(this.dur); // (+0x1334 stays 0 here)
            if (this.near(reach)) {
              this.animate = true;
              if (this.kind === 2) w.sound?.(0x4125a9);
              this.sub = 3;
            }
            break;
          case 3: {
            const strike = this.kind === 2 ? 0x32 : 0x2c;
            if (frame < strike) {
              if (this.typed(w)) this.sub = 4;
            } else if (frame === strike) {
              this.hit(w, this.kind === 2 ? 9 : 8);
              this.sub = 4;
            } else if (frame === end) this.sub = 4;
            break;
          }
          default:
            this.finish(w);
            return;
        }
      }
    }
    this.items = [];
    const tint = camLight(w);
    if (rig) {
      rig.pose(this.place);
      if (this.animate) rig.counter++;
      if (this.sub === 0) {
        // the draw hook (FUN_004199b0; variant 2 FUN_0041a590) before its +0x1328 is set (it waits for the boss's
        // signal 3): no joints — only at joint 1 (0x16) the flipbook 0x1a50 + DAT_00a143b0 % 24 facing the camera,
        // turned z 0x8000, × 10
        const j = rig.joints[this.kind === 2 ? 0x16 : 1]?.matrix;
        if (j) {
          const m = invert(w.view);
          [m[12], m[13], m[14]] = [j[12]!, j[13]!, j[14]!];
          this.items.push({ model: 0x1a50 + ((w.animFrame ?? w.frame) % 0x18), world: scaleLocal(rotateZLocal(m, 0x8000), 10, 10, 10), lightTint: tint });
        }
      } else this.items = rig.draw().map((d) => ({ ...d, lightTint: tint }));
      this.items.push(...rig.shadow(this.place.pos, this.flags, w));
      // variant 2's strike (FUN_0041a050 sub 3, motion frame < 0x32): at joint 24 · T(7, −4.5, 0) · rotY 0x4000 · rotX
      // 0x2000 × 1.5 the flipbooks 0x9ab + n % 39 and 0x1a50 + (n & 31)
      const j24 = rig.joints[0x18]?.matrix; // +0xfb8
      if (this.kind === 2 && this.sub === 3 && rig.frame < 0x32 && j24) {
        const m = scaleLocal(rotateXLocal(rotateYLocal(translateLocal(j24, 7, f32(-4.5), 0), 0x4000), 0x2000), 1.5, 1.5, 1.5);
        this.items.push({ model: 0x9ab + (w.frame % 0x27), world: m, lightTint: tint }, { model: 0x1a50 + (w.frame & 0x1f), world: m, lightTint: tint });
      }
      // variant 0's rider at its joint 1 (+0x2c8; FUN_00419880: drawn once its +0x1328 is set)
      const j1 = rig.joints[1]?.matrix;
      if (this.rider && j1) {
        this.rider.pose({ pos: at(j1), angles: anglesFromMatrix(j1) });
        if (this.animate) this.rider.counter++;
        if (this.sub > 0) this.items.push(...this.rider.draw().map((d) => ({ ...d, lightTint: tint }))); // once +0x1328 is set
      }
    }
    this.flags = (this.flags & ~0xe) >>> 0;
    // FUN_00475420: the box on joint 1 (+0x10c), the aim point its world position (+0x100) higher by its kind
    const j1 = rig?.joints[1]?.matrix;
    const at1: Vec3 = j1 ? at(j1) : ([...this.place.pos] as Vec3);
    this.anchor = transformPoint(w.view, at1) as Vec3;
    this.worldAnchor = [at1[0], f32(at1[1] + SHOT_AIM[this.kind]!), at1[2]];
    this.register(w);
    // the draw hooks (FUN_004199b0 / FUN_0041a590) store its joints as the parts' places: they fly there to make it
    // (FUN_00418830) and come out of there when it is gone
    for (const [k, j] of (this.kind === 2 ? SHOT_PARTS_2 : SHOT_PARTS).entries()) {
      const m = rig?.joints[j]?.matrix;
      if (m) b.table[k]!.save = at(m);
    }
  }

  /** FUN_00436f00 (every frame, the last one too): the fight camera looks at it — the boss itself is out of the fight. */
  private register(w: World) {
    w.active++;
    w.aims?.push({ pos: [...this.place.pos] as Vec3, aim: [...(this.worldAnchor ?? this.place.pos)] as Vec3, slot: -1 });
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** The last phase's answers (FUN_00415950 → FUN_00415a50), word flags 0x34100008: they slide in at the right. */
class Boss6Answer implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0x34100008;
  hp = 0;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  danger = 1;
  private gone = false;
  private x: number;
  private readonly y: number;
  private v = 0;
  private readonly boss: Stage6Boss;

  constructor(boss: Stage6Boss, i: number, w: World) {
    this.boss = boss;
    const k = f32(-40 / w.projScale);
    this.x = f32(k * -200);
    this.y = f32(k * (-0x78 + 0x50 * i));
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  leave() {
    this.gone = true;
  }

  update(w: World) {
    const b = this.boss;
    if (this.gone || b.state !== 5) {
      this.dropWord = true;
      this.dead = true;
      return;
    }
    this.v = f32(this.v - f32(0.2));
    if (this.v < -2) this.v = -2;
    if (this.v > 2) this.v = 2;
    this.x = f32(this.x + this.v);
    if (this.x < 0) {
      this.x = 0;
      this.v = f32(this.v * f32(-0.6));
    }
    if (b.questionIn) this.wordFlags = ((this.wordFlags & ~0x400) | 0x200) >>> 0;
    this.danger = b.answerDanger(w);
    this.anchor = [this.x, this.y, -40];
    if (this.flags & 8) {
      b.hp -= playersIn(w) === 2 ? 0x1f : 0x16;
      b.wordDone(w, this.flags & 2 ? 0 : 1);
      b.clearAnswers();
      this.dropWord = true;
      this.dead = true;
    }
    this.flags = (this.flags & ~0xe) >>> 0;
  }

  draw(): DrawItem[] {
    return [];
  }
}

/** FUN_00419130: a part's hit — flipbook 0x1864 + n at its view place, 5 frames. */
class PartHit implements GameObject {
  dead?: boolean;
  private n = 0;
  private items: DrawItem[] = [];
  private readonly view: Vec3;
  constructor(view: Vec3) {
    this.view = view;
  }
  update(w: World) {
    this.items = [{ model: 0x1864 + this.n, world: translateLocal(invert(w.view), ...this.view) }];
    if (this.n++ >= 4) this.dead = true;
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * FUN_00419180 / FUN_004191e0: a part's trail — its last 20 places; model 0x75c at entries 1, 4, 10 and 18 turned
 * rotY(n · 0x100), × the part's scale, alpha 0.8 − 0.1 · i (the last two at 0); gone when the part sets +0x136c.
 */
class PartTrail implements GameObject {
  dead?: boolean;
  private readonly part: Boss6Part;
  private readonly scale: number;
  private readonly hist: Vec3[];
  private items: DrawItem[] = [];
  constructor(part: Boss6Part, scale: number) {
    this.part = part;
    this.scale = scale;
    this.hist = Array.from({ length: 20 }, () => [...part.at] as Vec3);
  }
  update(w: World) {
    this.items = [];
    if (this.part.trailEnd) {
      this.dead = true;
      return;
    }
    for (let i = 19; i >= 0; i--) {
      if (i === 0) {
        this.hist[0] = [...this.part.at] as Vec3;
        continue;
      }
      if (i === 1 || i === 4 || i === 10 || i === 18) {
        const a = Math.max(0, f32(0.8 - i * f32(0.1)));
        if (a > 0) {
          const s = this.scale;
          this.items.push({ model: 0x75c, world: scaleLocal(rotateYLocal(translateLocal(identity(), ...this.hist[i]!), (w.frame << 8) & 0xffff), s, s, s), alpha: a, lightTint: camLight(w) });
        }
      }
      this.hist[i] = [...this.hist[i - 1]!] as Vec3;
    }
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * FUN_00416990: the boss's death burst at its place, t from 0 by 0.4 a frame to 96 (alpha 1, from t 80 down by 0.0625
 * a step); under T(place) · ×3, sized by camera paths 0x1b3 / 0x1b2 at t (their eye / target as scales): t < 25 model
 * 0xb37 × 0x1b3's target; t > 26 0x176a × 0x1b2's target (its texture moving 0.005 a frame, FUN_00416d60), 0xb37 ×
 * 0x1b3's eye and the flipbook 0x1a67 − n % 24 turned z 0x8000 × 30 (unscaled); t 26 model 0x1978, later 0x1979 × (1
 * + (t − 27) · 0.0652) and 0x19c1 + t. Sounds 0x1725a9 at t 5, 0xd25a9 / 0x1825a9 at t 26. (FUN_004c27f0 keeps only
 * the place: no rotation.)
 */
class Boss6Death implements GameObject {
  dead?: boolean;
  private time = 0;
  private soundA = false;
  private soundB = false;
  private items: DrawItem[] = [];
  private readonly pos: Vec3;
  constructor(pos: Vec3) {
    this.pos = pos;
  }
  update(w: World) {
    this.items = [];
    const n = Math.trunc(this.time);
    const alpha = n < 0x50 ? 1 : Math.max(0, 1 - (this.time - 80) * 0.0625);
    const c3 = w.sampleCamera?.(0x1b3, this.time), c2 = w.sampleCamera?.(0x1b2, this.time);
    if (!this.soundB && n === 0x1a) {
      this.soundB = true;
      w.sound?.(0xd25a9);
      w.sound?.(0x1825a9);
    } else if (!this.soundA && n === 5) {
      this.soundA = true;
      w.sound?.(0x1725a9);
    }
    const base = scaleLocal(translateLocal(identity(), ...this.pos), 3, 3, 3);
    const sc = (v: number[] | undefined) => (v ? scaleLocal(base, v[0]!, v[1]!, v[2]!) : base);
    if (n > 0x1a) {
      const uv = (w.modelUV ??= new Map());
      const t = uv.get(0x176a) ?? [1, 1, 0, 0];
      uv.set(0x176a, [t[0], t[1], t[2], f32(t[3] - 0.005)]);
      this.items.push({ model: 0x176a, world: sc(c2?.target), alpha });
    }
    if (n < 0x19) this.items.push({ model: 0xb37, world: sc(c3?.target) });
    if (n > 0x1a) {
      this.items.push({ model: 0xb37, world: sc(c3?.eye), alpha });
      const m = scaleLocal(rotateZLocal(translateLocal(identity(), ...this.pos), 0x8000), 30, 30, 30);
      this.items.push({ model: 0x1a67 - ((w.animFrame ?? w.frame) % 0x18), world: m, alpha });
    }
    if (n > 0x19) {
      if (n === 0x1a) this.items.push({ model: 0x1978, world: base });
      else {
        const k = f32((n - 0x1b) * f32(0.0652174) + 1);
        this.items.push({ model: 0x1979, world: scaleLocal(base, k, k, k), alpha });
      }
      this.items.push({ model: n + 0x19c1, world: base, alpha });
    }
    this.time = f32(this.time + f32(0.4));
    if (Math.trunc(this.time) > 0x60) this.dead = true;
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * FUN_00416800 / FUN_00416830: the boss's hit flash — flipbook 0x2a7 + n (25 frames) at the front of joint 1's sphere
 * (@004ef874[0x4c]: its centre in the view, its radius nearer), × (1 beyond 20, else 0.25 + depth · 0.0375) · 0.3.
 */
class BossHitFlash implements GameObject {
  dead?: boolean;
  private n = 0;
  private items: DrawItem[] = [];
  private readonly boss: Stage6Boss;
  constructor(boss: Stage6Boss) {
    this.boss = boss;
  }
  update(w: World) {
    const j = this.boss.rig.joints[1]?.matrix;
    this.items = [];
    if (j) {
      const pe = this.boss.pe, e = pe.u32(0x004ef874 + 0x4c * 4); // joint 1's entry: model, centre x / y / z, radius
      const v = transformPoint(w.view, transformPoint(j, [pe.f32(e + 4), pe.f32(e + 8), pe.f32(e + 12)]));
      const z = f32(v[2]! + pe.f32(e + 16));
      const k = f32((z < -20 ? 1 : f32(-z * f32(0.0375) + 0.25)) * 0.3);
      this.items.push({ model: 0x2a7 + this.n, world: scaleLocal(translateLocal(invert(w.view), v[0]!, v[1]!, z), k, k, k) });
    }
    if (++this.n > 0x18) this.dead = true;
  }
  draw(): DrawItem[] {
    return this.items;
  }
}
