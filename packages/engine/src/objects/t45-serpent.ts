/**
 * The Stage 3 boss's last form (type 0x45 kind 5: set-up `FUN_00403d20`, task `FUN_00406b90`) — skeleton 0x48
 * (27 joints; the head 0x18), 120 hp (24 a word), swimming along a path while it drives the player's camera.
 *   State 8 (FUN_00407b30, one segment a frame): its path — the object paths of @0059779c / @005977cc ({path, from,
 *     to}, 8 / 9 segments by mode) sampled at every whole time into one list (block +0x5a8); then state 9 → 10, words
 *     (FUN_004b1510(0, 150)) and the camera is its own (DAT_00a3e768 = 1: the fight camera's state 6 does nothing).
 *   Each frame from 10 (FUN_00407bf0): x / z the list's point +0x762c (mode 0: y −15, z pushed back by
 *     (0x41 − i)·0.3077 for i < 0x42; mode 1: y −12.5, or eased to −16.5 in two stretches, x / z eased to fixed
 *     points for i in 0x2f3…0x398); the index + 1 a frame, from the end back to 0x11e / 0xdd. The camera: the eye of
 *     camera path @00597804 / @00597834 ({path, from, to}) at its own time (+0x1334 segment, +0x1338 time; mode 0
 *     y + 2), the yaw turning an eighth of the way to the boss's head a frame and the pitch a quarter (only in the
 *     lunges; never below 0). After a lunge's hit the camera holds 30 frames.
 *   Lunges (@0059786c / @00597898 by the count +0x59e, {path, rise index, lunge index}): at the rise index state 11
 *     (motion 0x44, voice 3; the word shows, the pose holds at frame 0x1e); at the lunge index state 12 (mode 0
 *     motion 0x3e / 0x3d by parity, hit frame 0x26 / 0x2f; mode 1 @005978c4[n], 0x2d / 0x2f; sound 0x4216a9,
 *     voice 4): it moves from where it was towards the eye (t / hit frame · 1, mode 1 ×1.5 / ×0.5 on lunges 0 / 4;
 *     t + 0.3 a frame). A word typed in 11 / 12 sends it back under (voice 1 / sound 0x241aa9, motion 0x3f); the hit
 *     frame hurts the player (FUN_004846d0(p, 1, 9)) and words are set up again. The count wraps 6 → 1 (mode 0) / 0.
 *   The body (FUN_004058c0, states 10–12): joints 1…0x18 follow the list ahead of the index, three points a joint
 *     (four in mode 0's dive, count 2) — each joint's yaw (rotX, rotY, rotZ order) is the direction from the last
 *     point to the next, less the parents'; mode 0 between indices 0x440 and 0x579 the pitch too. In a lunge the
 *     yaws ease to 0 (a tenth a frame) and joint 1 turns to the eye (a sixth a frame).
 *   hp < 1 → state 14: motion 0x43 at a fixed place (mode 0 (−849.7, −5, −4252), mode 1 (−1604.1, −12, −3927.6)), yaw
 *     −0x311c, voice 7, the camera back (DAT_00a3946d); mode 0 sinks from frame 0x46 (a splash at 0x6e), then bobs
 *     (sin, amplitude 1.25 × 0.35 a cycle); gone at flag 4.
 * Splashes (FUN_00408140): a flipbook 0x1384…0x13a0 ×3 (kind 0) or 0x94…0xa1 at y + 4.5, ×(1, 2, 1) (kind 1).
 * Mode 1 starts SerpentWater at index 10 (the water model and its pieces) and the foam (FUN_004086e0). Not ported: that
 * state 13 (never entered), the say 0x83 timing's subtitle. (State 14's per-joint sine in FUN_004058c0 reads a scratch
 * value that stays 0: no wave.)
 */
import { hitPlayersIn } from '../core/two-players.ts';
import { identity, lookAngles, rotateXLocal, rotateYLocal, scaleLocal, transformPoint, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { LifeBar } from './life-bar.ts';
import { impactFlashes } from './t30-zombie.ts';
import { boss3Mode, boss3Voice } from './t45-boss3.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const K = 10430.378350470453; // 65536 / 2π (@004dd520)
const HEAD = 0x18;

/** Wrapped Sega-angle difference, −0x7fff…0x8000 (the exe's `if (0x8000 < d) d -= 0x10000`). */
function wrap(d: number) {
  d &= 0xffff;
  return d > 0x8000 ? d - 0x10000 : d;
}

export class Boss3Serpent implements GameObject, WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement;
  hp = 0x78;
  flags: number;
  wordFlags = 0x4080004 | 0x400;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  boxSlot?: number;
  dead?: boolean;
  /** +0x1314. */
  state = 8;
  private readonly mode: number;
  private readonly pe: PeImage;
  /** Tables (block +0x77b8 path, +0x77bc camera, +0x77c0 lunges) and their last segment (+0x5a1). */
  private readonly pathTab: number;
  private readonly camTab: number;
  private readonly lungeTab: number;
  private readonly segs: number;
  /** The path's points (+0x5a8) and the index (+0x762c). */
  private list: Vec3[] = [];
  private idx = 0;
  /** +0x764c: the times the index wrapped. */
  laps = 0;
  /** The index (+0x762c) for the foam (FUN_004086e0). */
  get pathIndex() {
    return this.idx;
  }
  /** +0x1334 / +0x1338 / +0x133c: the camera's segment and time (state 8: the segment being sampled). */
  private seg = 0;
  private camT = 0;
  /** +0x59e lunges so far, +0x59f hits since the rise, +0x763c the hit frame, +0x7642 the camera's hold. */
  private n = 0;
  private hits = 0;
  private hitFrame = 0;
  private hold = 0;
  private savedCam: [number, number] = [0, 0];
  /** +0x7794 / +0x779c, +0x1344. */
  private from: [number, number] = [0, 0];
  private t = 0;
  /** The body's angles (+0x76bc yaw, +0x7650 pitch by joint) and the points (+0x2f4… / +0x438…). */
  private readonly bodyY = new Int32Array(27);
  private readonly bodyZ = new Int32Array(27);
  private readonly setY = new Uint8Array(27);
  private readonly setZ = new Uint8Array(27);
  private turn = 0;
  /** Death: +0x77ac / +0x77b0 / +0x1348. */
  private bob = 0;
  private amp = f32(1.25);
  private camYaw = 0;
  private camPitch = 0;
  private flashes: { part: number; frame: number; scale?: number }[] = [];
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    const pe = (this.pe = w.pe!);
    this.mode = boss3Mode(w);
    this.place = { pos: [...rec.pos!], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.place.pos[1] = f32(this.place.pos[1] + 3);
    this.rig = new CharacterRig(w.skeletons[0x48]!, 0x48, 0x44, w.motions, w.skins[0x48]);
    this.rig.rootAtOffset = true;
    if (this.mode === 1) w.addObject?.(new SerpentFoam(this)); // FUN_00403d20 → FUN_004088b0
    this.rig.rootMotion = false;
    this.rig.jointHook = (j, ang) => this.bodyAngles(j, ang);
    this.flags = ((rec.param | 1) | 0x80080000) >>> 0;
    if (this.mode === 0) [this.pathTab, this.camTab, this.lungeTab, this.segs] = [0x0059779c, 0x00597804, 0x0059786c, 7];
    else [this.pathTab, this.camTab, this.lungeTab, this.segs] = [0x005977cc, 0x00597834, 0x00597898, 8];
    w.enemies++;
    w.attackers++;
    if (w.boss3) w.boss3.phase = 0;
    void pe;
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  private entry(tab: number, i: number) {
    const pe = this.pe, a = tab + i * 6;
    return { path: pe.i16(a), from: pe.i16(a + 2), to: pe.i16(a + 4) };
  }

  /** The joint angles FUN_004058c0 builds: the body (1…0x17) rotX · rotY · rotZ with its own yaw / pitch. */
  private bodyAngles(j: number, ang: readonly number[]) {
    if (j >= HEAD) return undefined;
    return { ang: [ang[0]!, this.setY[j] ? this.bodyY[j]! : ang[1]!, this.setZ[j] ? this.bodyZ[j]! : ang[2]!], xyz: true };
  }

  update(w: World) {
    const pe = this.pe, rig = this.rig, p = this.place.pos;
    this.items = [];
    if (this.flags & 8) this.takeHit(w);
    switch (this.state) {
      case 8: {
        // FUN_00407b30: one segment of the path a frame
        const e = this.entry(this.pathTab, this.seg);
        for (let t = e.from; t <= e.to; t++) {
          const s = w.path(e.path, t);
          if (s) this.list.push([...s.pos]);
        }
        if (++this.seg > this.segs) {
          this.seg = 0;
          this.camT = 0;
          if (!this.list.length) this.list.push([p[0]!, p[1]!, p[2]!]);
          p[0] = this.list[this.idx]![0];
          p[2] = this.list[this.idx]![2];
          this.state = 9;
          w.words?.setup(0, 0x96);
        }
        break;
      }
      case 9:
        this.state = 10;
        this.camYaw = w.camYaw & 0xffff;
        this.camPitch = 0;
        break;
      case 10:
        this.swim(w);
        break;
      case 11:
        this.follow(w);
        if (this.hits > 0) {
          boss3Voice(w, 1);
          this.nextLunge();
          this.state = 10;
          this.from = [p[0]!, p[2]!];
          this.t = 0;
          rig.play(0x3f);
          break;
        }
        this.checkLunge(w);
        if (rig.frame !== 0x1e) rig.counter++;
        break;
      case 12:
        this.follow(w);
        if (this.hits > 0) {
          w.sound?.(0x241aa9);
          this.nextLunge();
          this.state = 10;
          rig.blendTo(0x3f, 8, 0xc);
          this.from = [p[0]!, p[2]!];
          this.t = 0;
          this.savedCam = [this.seg, this.camT];
          break;
        }
        if (rig.frame === this.hitFrame) {
          const last = w.words?.lastSetup;
          if (last) w.words!.setup(last[0], last[1]); // FUN_004b1970
          this.hold = 0x1e;
          if (playerInPlay(w)) hitPlayersIn(w, 1, 9); // FUN_00406b90: both with two playing, else the one
          this.nextLunge();
          this.from = [p[0]!, p[2]!];
          this.state = 10;
          this.t = 0;
          this.savedCam = [this.seg, this.camT];
        }
        rig.counter++;
        break;
      case 14:
        this.dying(w);
        if (this.dead) return;
        break;
    }
    // FUN_00474ff0, then FUN_004058c0 with yaw 0x8000
    if (this.state !== 14) this.place.angles[1] = 0x8000;
    if (this.state >= 10 && this.state <= 12) this.layBody();
    else {
      this.setY.fill(0);
      this.setZ.fill(this.state === 14 ? 0 : 0);
    }
    rig.pose(this.place);
    if (this.state !== 8 && this.state !== 9) {
      this.items = rig.draw();
      for (const d of this.items) d.lightSet = 1;
      this.flashes = impactFlashes(this.flashes, rig.joints, w, this.items);
    }
    const head = this.jointWorld(HEAD);
    this.worldAnchor = head;
    this.anchor = transformPoint(w.view, head) as Vec3;
    if (this.state >= 10 && this.state <= 13) this.aimCamera(w, head);
    // word flag 0x400: hidden but while risen or lunging
    if (this.state === 11 || this.state === 12) this.wordFlags = (this.wordFlags & ~0x400) >>> 0;
    else this.wordFlags = (this.wordFlags | 0x400) >>> 0;
    void pe;
  }

  private jointWorld(j: number): Vec3 {
    const m = this.rig.joints[j]?.matrix;
    return m ? [m[12]!, m[13]!, m[14]!] : [...this.place.pos];
  }

  private nextLunge() {
    this.n++;
    if (this.n > 6) this.n = this.mode === 0 ? 1 : 0;
  }

  /** The hit: −24 hp a word; at 0 the death. */
  private takeHit(w: World) {
    this.flags = (this.flags & ~0xe) >>> 0;
    this.hits++;
    this.hp -= 0x18;
    this.flashes.push({ part: HEAD, frame: 0 });
    w.bossBar = Math.max(0, f32(this.hp * f32(1 / 120)));
    if (this.hp >= 1) return;
    w.bossBar = 0;
    this.state = 14;
    this.t = 0;
    this.rig.play(0x43);
    const p = this.place.pos;
    if (this.mode === 0) [p[0], p[1], p[2]] = [f32(-849.7000122070312), -5, f32(-4252)];
    else [p[0], p[1], p[2]] = [f32(-1604.0999755859375), -12, f32(-3927.60009765625)];
    this.place.angles[1] = -0x311c;
    this.bob = 0;
    this.amp = f32(1.25);
    if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = false; // Boss mode: DAT_00a3e7aa = 0, the clock stops
    w.enemies--;
    w.attackers--;
    w.cameraOverride = undefined; // DAT_00a3e768 = 0, DAT_00a3946d = 1
    w.fightCamDone = true;
    boss3Voice(w, 7);
  }

  /** State 10. */
  private swim(w: World) {
    const rig = this.rig, i = this.idx;
    if (this.mode === 0 && i === 0x5f) w.sound?.(0x4116a9);
    if (i === 0x3c) {
      w.say?.(0x83);
      w.setHudMode?.(5); // DAT_00a3e7b4 = 5: the letterbox in
    }
    if (i === 0xb4) w.setHudMode?.(1); // and out
    w.bossScroll = i > 0x3c && i < 0xb4 ? 0xe54 : undefined;
    const m = rig.motion, fr = rig.frame;
    if (this.mode === 0) {
      if ((m === 0x3f && fr === 0x36 && this.n !== 3) || ((m === 0x3d || m === 0x3e) && fr === this.hitFrame + 4 && this.n !== 3)) {
        const h = this.jointWorld(0x1a);
        w.sound?.(0x4116a9);
        w.addObject?.(new SerpentSplash([h[0], -15, h[2]], 0));
      }
      if (this.seg === 4 && this.camT === 0x2b2 && this.idx !== 0x523) this.idx = 0x523;
    } else {
      if (m === 0x3f && fr === 0x36) {
        const h = this.jointWorld(HEAD);
        w.sound?.(0xb16a9);
        w.shakeStart = 0x30;
        w.addObject?.(new SerpentSplash([h[0], f32(-13.5), h[2]], 1));
      }
      if (this.seg === 6 && this.camT === 0x325 && this.idx !== 0x6f4) this.idx = 0x6b8;
    }
    if (this.mode === 1 && this.idx === 10) w.addObject?.(new SerpentWater(this)); // FUN_00408660
    this.follow(w);
    if (this.idx === 0xb4) {
      w.addObject?.(new LifeBar(320, 35)); // FUN_00423ca0(320, 35)
      w.bossBar = 1;
    }
    if (this.entry(this.lungeTab, this.n).from === this.idx) {
      this.state = 11;
      this.hits = 0;
      rig.play(0x44);
      boss3Voice(w, 3);
    }
    if (this.mode !== 0 || this.n > 0) {
      if (rig.frame === w.motions.frames(rig.motion) - 1 && rig.motion !== 0x44) {
        rig.play(0x44);
        rig.counter = 0;
      }
      if (rig.motion !== 0x44 || rig.frame !== 0) rig.counter++;
    }
  }

  /** State 11's lunge check. */
  private checkLunge(w: World) {
    const rig = this.rig, p = this.place.pos;
    const e = this.entry(this.lungeTab, this.n);
    let go: boolean;
    if (this.mode === 0 && this.n === 6) go = this.idx < e.from && this.idx === e.to;
    else go = e.to === this.idx;
    if (!go) return;
    this.state = 12;
    if (this.mode === 0) {
      if (this.n % 2 === 0) {
        rig.blendTo(0x3e, 0, 4);
        this.hitFrame = 0x26;
      } else {
        rig.blendTo(0x3d, 0, 4);
        this.hitFrame = 0x2f;
      }
      w.sound?.(0x4216a9);
    } else {
      const m = this.pe.i16(0x005978c4 + this.n * 2);
      rig.play(m);
      this.hitFrame = m === 0x3d ? 0x2f : 0x2d;
      p[1] = f32(-13.5);
    }
    this.from = [p[0]!, p[2]!];
    this.t = 0;
    boss3Voice(w, 4);
  }

  /** FUN_00407bf0: the place on the path (or the lunge's), the index, and the camera's eye. */
  private follow(w: World) {
    const p = this.place.pos, L = this.list, i = this.idx;
    if (this.state === 12) {
      if (this.hitFrame !== 0) {
        let k = 1;
        if (this.mode === 1 && this.n === 0) k = 1.5;
        if (this.mode === 1 && this.n === 4) k = 0.5;
        const e = w.eye;
        p[0] = f32(((e[0] - this.from[0]) * this.t / this.hitFrame) * k + this.from[0]);
        p[2] = f32(((e[2] - this.from[1]) * this.t / this.hitFrame) * k + this.from[1]);
      }
      this.t = f32(this.t + f32(0.3));
    } else {
      const q = L[i] ?? L[L.length - 1]!;
      p[0] = q[0];
      p[2] = q[2];
      if (this.mode === 1) {
        if (i > 0x2f2 && i < 0x335) {
          p[0] = f32((f32(-1818.8800048828125) - q[0]) * (i - 0x2f3) * f32(0.015384615) + q[0]);
          p[2] = f32((f32(-3982.8701171875) - q[2]) * (i - 0x2f3) * f32(0.015384615) + q[2]);
        }
        if (i > 0x334 && i < 0x399) {
          p[0] = f32((f32(-1949.43994140625) - q[0]) * (i - 0x335) * f32(0.009615385) + q[0]);
          p[2] = f32((f32(-3927.830078125) - q[2]) * (i - 0x335) * f32(0.009615385) + q[2]);
        }
      }
      if (this.mode === 0) {
        p[1] = -15;
        if (i < 0x42) p[2] = f32((0x41 - i) * f32(0.30769232) + p[2]!);
      } else if (this.n === 0 && ((i > 0x840 && this.rig.motion !== 0x3f) || (i > 200 && i < 0x140))) {
        p[1] = f32((f32(-16.5) - p[1]!) * f32(0.08) + p[1]!);
      } else p[1] = f32(-12.5);
    }
    if (++this.idx >= L.length) {
      this.idx = this.mode === 0 ? 0x11e : 0xdd;
      this.laps++;
    }
    // the camera's eye on its own path (held 30 frames after a hit)
    let [seg, t] = [this.seg, this.camT];
    if (this.hold > 0) {
      this.hold--;
      [seg, t] = this.savedCam;
    }
    const ce = this.entry(this.camTab, seg);
    const s = w.sampleCamera?.(ce.path, t);
    if (s) {
      this.eye = [s.eye[0]!, f32(s.eye[1]! + (this.mode === 0 ? 2 : 0)), s.eye[2]!];
    }
    this.camT++;
    if (this.entry(this.camTab, this.seg).to < this.camT) {
      this.seg++;
      if (this.seg > this.segs) {
        this.seg = 1;
        this.camT = this.mode === 0 ? 0x29 : 0xdd;
      } else this.camT = this.entry(this.camTab, this.seg).from;
    }
  }

  private eye?: Vec3;

  /** The camera: its eye on the path, turned to the head (FUN_0040bd10; yaw 1/8, pitch 1/4 in the lunges). */
  private aimCamera(w: World, head: Vec3) {
    const e = this.eye;
    if (!e) return;
    const [pitch, yaw] = lookAngles(e[0] - head[0], e[1] - head[1], e[2] - head[2]);
    if (this.hold < 1) {
      const d = wrap(yaw - this.camYaw);
      this.camYaw = (this.camYaw + Math.trunc(d / 8)) & 0xffff;
      const m = this.rig.motion;
      if ([0x3d, 0x3e, 0x40, 0x41, 0x3f].includes(m)) {
        this.camPitch += Math.trunc((wrap(pitch) - this.camPitch) / 4);
        if (this.camPitch < 0) this.camPitch = 0;
      } else this.camPitch = 0;
    } else this.camPitch = 0;
    const mtx = rotateXLocal(rotateYLocal(translateLocal(identity(), ...e), this.camYaw), this.camPitch & 0xffff);
    const tg = transformPoint(mtx, [0, 0, -1000]);
    w.cameraOverride = { eye: [...e] as Vec3, target: [tg[0]!, tg[1]!, tg[2]!] };
  }

  /** FUN_004058c0, states 10–12: the body along the path. */
  private layBody() {
    const L = this.list, N = L.length;
    if (!N) return;
    const wrapIdx = (k: number) => (k >= N ? (this.mode === 0 ? 0x11e : 0xdd) : k);
    const ahead = (from: number, n: number) => {
      let k = from;
      for (let s = 0; s < n; s++) k = wrapIdx(k + 1);
      return k;
    };
    const state = this.state;
    this.setY.fill(0);
    this.setZ.fill(0);
    if (state === 12) {
      // joint 1 turns to the eye; the rest ease straight
      const e = this.eye ?? [0, 0, 0];
      const p = this.place.pos;
      const a = Math.trunc(Math.atan2(p[0]! - e[0], p[2]! - e[2]) * K);
      if (this.mode === 0 && this.n === 4) this.turn = a - 0x4000;
      else this.turn += Math.trunc(wrap(-0x4000 - a - this.turn) / 6);
      this.bodyY[1] = this.turn;
      this.setY[1] = 1;
      for (let j = 2; j <= HEAD; j++) {
        if (this.mode === 0 && this.n === 4) this.bodyY[j] = 0;
        else this.bodyY[j] = this.bodyY[j]! + Math.trunc(wrap(-this.bodyY[j]!) / 10);
        this.setY[j] = 1;
      }
      return;
    }
    let k = this.idx, kz = this.idx, accY = 0, accZ = 0;
    let prev = L[Math.min(k, N - 1)]!, prevZ = prev;
    const step = this.mode === 0 && this.n === 2 ? 4 : 3;
    for (let j = 1; j <= HEAD; j++) {
      if (!(this.mode !== 0 || this.rig.motion !== 0x3f || j < 0x10 || this.seg === 2 || this.seg === 6)) continue;
      k = ahead(k, step);
      const T = L[Math.min(k, N - 1)]!;
      const yaw = Math.trunc(Math.atan2(T[0] - prev[0], T[2] - prev[2]) * K);
      prev = T;
      kz = ahead(kz, 3);
      const Q = L[Math.min(kz, N - 1)]!;
      const dz = Q[2] - prevZ[2], dx = Q[0] - prevZ[0];
      const pitch = Math.trunc(Math.atan2(-(Q[1] - prevZ[1]), Math.hypot(dz, dx)) * K);
      prevZ = Q;
      const y = ((yaw + 0x4000) & 0xffff) - accY;
      this.bodyY[j] = y;
      this.setY[j] = 1;
      if (this.mode === 0 && this.idx > 0x43f && this.idx < 0x57a) {
        this.bodyZ[j] = pitch - accZ;
        this.setZ[j] = 1;
      }
      accZ += this.setZ[j] ? this.bodyZ[j]! : 0;
      accY += y;
    }
  }

  /** State 14. */
  private dying(w: World) {
    const rig = this.rig, p = this.place.pos;
    if (!rig.ended) rig.counter++;
    if (w.flags[4]) {
      this.dead = true;
      w.bossScroll = undefined;
      return;
    }
    const fr = rig.frame;
    if (this.mode === 0) {
      if (fr > 0x45 && fr < 0x6f) p[1] = f32((0x6e - fr) * f32(0.25) - 15);
      if (fr === 0x6e && this.t !== fr) {
        w.sound?.(0x4116a9);
        const h = this.jointWorld(0x1a);
        w.addObject?.(new SerpentSplash([h[0], -15, h[2]], 0));
      }
      if (fr > 0x6d) {
        p[1] = f32(Math.sin(this.bob * (Math.PI * 2 / 65536)) * this.amp - 15);
        this.bob += 0x400;
        if ((this.bob & 0xffff) === 0) this.amp = f32(this.amp * f32(0.35));
      }
    } else if (fr === 0x6e && this.t !== fr) {
      w.sound?.(0xb16a9);
      w.shakeStart = 0x30;
      const h = this.jointWorld(0x1a);
      w.addObject?.(new SerpentSplash([h[0], -12, h[2]], 1));
    }
    this.t = fr;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

function playerInPlay(w: World) {
  const p = w.players?.[0];
  return !p || p.state === undefined || p.state === 'playing';
}

/**
 * FUN_00408660 / FUN_004084e0 (mode 1, from path index 10): the water 0x1904, and models 0x18f2…0x18fb each at
 * (x, 0, z) from its block +0x54 (7, −24.5), (15, 2), 0, (55, −0.5), 0, 0, 0, (−2.5, −20), (−10, 10), 0; gone at
 * flag 4. Its wake (the water mesh's vertices near the boss raised to a sine) is applied by the web layer (World.waterWake).
 */
export class SerpentWater implements GameObject {
  dead?: boolean;
  private wakeOver = false;
  private readonly serpent?: Boss3Serpent;
  constructor(serpent?: Boss3Serpent) {
    this.serpent = serpent;
  }
  private items: DrawItem[] = [];
  update(w: World) {
    if (w.flags[4]) {
      this.dead = true;
      this.items = [];
      return;
    }
    // FUN_004084e0's wake: while the serpent is under (aim y < −13.5) and not dying, the water near its aim point rises
    const s = this.serpent, h = s?.worldAnchor;
    if (s && s.state === 0xe) this.wakeOver = true;
    w.waterWake = { model: 0x1904, at: h ? [h[0], h[2]] : [0, 0], on: !this.wakeOver && !!h && h[1] < -13.5 };
    const at = [[7, -24.5], [15, 2], [0, 0], [55, -0.5], [0, 0], [0, 0], [0, 0], [-2.5, -20], [-10, 10], [0, 0]];
    this.items = [{ model: 0x1904, world: identity() }, ...at.map(([x, z], i) => ({ model: 0x18f2 + i, world: translateLocal(identity(), x!, 0, z!) }))];
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_00408140 / FUN_00408090: a splash flipbook — kind 0 0x1384…0x13a0 ×3, kind 1 0x94…0xa1 at y + 4.5 ×(1, 2, 1). */
export class SerpentSplash implements GameObject {
  dead?: boolean;
  private model: number;
  private items: DrawItem[] = [];
  private readonly at: Vec3;
  private readonly kind: number;
  constructor(at: Vec3, kind: number) {
    this.at = at;
    this.kind = kind;
    this.model = kind === 0 ? 0x1384 : 0x94;
  }
  update() {
    const [x, y, z] = this.at;
    let m = translateLocal(identity(), x, y, z);
    m = this.kind === 0 ? scaleLocal(m, 3, 3, 3) : scaleLocal(translateLocal(m, 0, 4.5, 0), 1, 2, 1);
    this.items = [{ model: this.model++, world: m }];
    if (this.model === 0x13a1 || this.model === 0xa2) this.dead = true;
  }
  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * FUN_004088b0 / FUN_004086e0 (mode 1): foam where the serpent breaks the water — four places @005978d8 (20 bytes: i16
 * from, i16 to, byte skipped on the first lap, x, y, z), in turn: while its index is from … to + 20, the flipbook
 * 0x1a3b + n (15) at the place turned to the camera's yaw, ×2, fading by 0.05 a step past `to`; sound 0x2916a9 every 8
 * indices. Gone in state 14.
 */
class SerpentFoam implements GameObject {
  dead?: boolean;
  private entry = 0;
  private n = 0;
  private items: DrawItem[] = [];
  private readonly s: Boss3Serpent;
  constructor(s: Boss3Serpent) {
    this.s = s;
  }
  update(w: World) {
    const pe = w.pe!, s = this.s;
    this.items = [];
    if (s.state === 0xe || s.dead) {
      this.dead = true;
      return;
    }
    for (let k = 0; k < 2; k++) if (s.laps === 0 && pe.u8(0x005978dc + this.entry * 0x14) === 1) this.entry++;
    const e = 0x005978d8 + this.entry * 0x14;
    const from = pe.i16(e), to = pe.i16(e + 2), idx = s.pathIndex;
    if (idx < from || idx > to + 0x14) return;
    const m = scaleLocal(rotateYLocal(translateLocal(identity(), pe.f32(e + 8), pe.f32(e + 12), pe.f32(e + 16)), w.camYaw & 0xffff), 2, 2, 2);
    this.items.push({ model: 0x1a3b + this.n, world: m, alpha: idx > to ? f32((to - idx + 0x14) * f32(0.05)) : undefined });
    if (++this.n > 0xe) this.n = 0;
    if ((idx & 7) === 0) w.sound?.(0x2916a9);
    if (to + 0x14 <= idx && ++this.entry > 3) this.entry = 0;
  }
  draw(): DrawItem[] {
    return this.items;
  }
}
