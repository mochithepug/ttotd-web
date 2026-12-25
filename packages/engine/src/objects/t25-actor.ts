/**
 * Type 0x25 — cut-scene actors (`FUN_004796a0` → `FUN_004798b0`; re/notes/overview.md "Type 0x25"). Stage 1: block 1's
 * man (skeleton 62 "hou", two scripts) and block 14's four player characters (skeletons 57–60).
 *
 * Extra: byte +0 skeleton, i16 +2 / +4 the camera cue that removes it (object flag 0x2000000: flag +2), +6 an extra
 * model set (0 in Stage 1), +8 → model overrides (FUN_00476360), +0xc → the command block: i16 +2 rig flag mode,
 * +4 motion, +6 counter (−1: rand % 10), then 8-byte commands (i16 op, sub, a, b; some 16 bytes with two floats):
 *   0 / 1 sub: 0 after a frames, 1 camera (a, time b), 2 motion frame a (−1 the last; op 0 never passes), 3 flag a,
 *       −1 at once → then motion frozen (op 1) or running (op 0) — the counter only advances when not frozen;
 *   2 play motion a (counter b, −1 rand % 10); 3 blend to a from frame b over sub frames;
 *   4 wait (as 0 / 1 without the freeze; sub 4: until moving away from point (f, f));
 *   5 turn by b over a frames (sub 0 left, 1 right); 6 sub 0 stop turning, 1 keep facing the player;
 *   7 face point (f, f); 8 sub 1 y = f, else x, z = (f, f); 9 joint 5's model @00518338[(a·3 + sub)] (not with
 *   items 0x40 / 0x80); 10 sub = which player's part (DAT_00a39540) — other players skip to the entry with sub −2;
 *   11 follow an object path at the camera's time (sub 1 place and angles, 2 place; b a seat @005b8e50 — Stage 5's
 *   car riders on its path 0x19c); 12 head look (not in Stage 1); 13 sound; 14 head mode (0, 1 blink, 2 talk); 15
 *   jump to a command (a DC pointer); 16 hit effect; 17 special tasks (other stages); 18 end; −1 → idle until the cue
 *   (`FUN_0047a360`).
 * Every frame (when waiting): the turn, then the draw `FUN_0047aaf0` (rig + node hook `LAB_0047ad60`): joint 2 by
 * the head mode — 2 talking: skeleton's talk heads + @005b8fbc[n % 13] (n + 1 a frame), 1 blinking: the blink heads
 * while (frame + 20·idx) % 150 < 13; big heads ×2. Skeleton 62 with motion 0x16f: model 0x81e at joint 8 for its
 * frames 0–0x6b. Removed at once when a scene is skipped (DAT_00a1112c).
 */
import { playersIn } from '../core/two-players.ts';
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import { anglesXZY } from './t30-zombie.ts';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { heroSwap } from './items.ts';
import { muzzleAlpha } from './opening-effects.ts';
import { effectModels, GroundEffect } from './effects.ts';
import { impactFlashes } from './t30-zombie.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
/** FUN_0040bd10's heading of (dx, dz). */
const heading = (dx: number, dz: number) => toAngle(Math.atan2(dx, dz));
const i8 = (pe: PeImage, a: number) => (pe.u8(a) << 24) >> 24;

/** Talk / blink head bases by skeleton (the hook's tables). */
const TALK: Record<number, number> = { 0x39: 0x152f, 0x3a: 0x153f, 0x3b: 0x1556, 0x3c: 0x155d, 0x3d: 0xd64, 0x3e: 0xc71 };
const BLINK: Record<number, number> = { 0x39: 0x1537, 0x3a: 0x1547, 0x3b: 0x154f };

export class Actor implements GameObject {
  dead?: boolean;
  flags: number;
  readonly rig: CharacterRig;
  readonly place: Placement;
  readonly skel: number;
  private readonly cue: [number, number];
  private readonly cmds?: DataView;
  /** The command block's address (extra +0xc), for op 15's jumps. */
  private readonly cmdPtr: number;
  /** Op 11 (+0x135c / +0x1360 / +0x1364): follow mode (1 place and angles, 2 place only), object path, seat. */
  private follow = 0;
  /** +0x1fc & 4: its shadow lies on the floor (op 2's sub 2; 1 turns it off). */
  private onFloor = false;
  private followPath = 0;
  private seat = 0;
  private pc = 8;
  /** +0x1324 frames since the last command, +0x1328 motion frozen. */
  private waited = 0;
  private frozen = false;
  /** +0x1330 turn mode, +0x132c frames, +0x1358 step, +0x1354 target. */
  private turnMode = 0;
  private turnFrames = 0;
  private turnStep = 0;
  private turnTo = 0;
  /** +0x1334 head mode, +0x1338 talk counter. */
  private head = 0;
  private talk = 0;
  private idle = false;
  private last: Vec3;
  private readonly pe: PeImage;
  private readonly idx: number;
  /** The record's own override of joint 2 (the hook draws it when no talk / blink head applies). */
  private baseHead?: number;
  private prefetched = false;
  /** Op 0x11's task (its sub), and the falls' speeds. */
  private special?: number;
  private vy = 0;
  private ay = 0;
  private thrown?: number;
  /** Op 0x10's flashes. */
  private flashes: { part: number; frame: number }[] = [];
  private ran = false;
  private items: DrawItem[] = [];
  /** Extra +6: the model set drawn with it (FUN_0047aaf0 — Stage 3's boat). */
  private extraSet = 0;

  constructor(rec: SpawnRecord, w: World) {
    const t = rec.tail!;
    const v = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.pe = w.pe!;
    const hero = heroSwap(w, v.getInt8(0)); // items 14 / 15
    this.skel = hero.skeleton;
    this.cue = [v.getInt16(2, true), v.getInt16(4, true)];
    this.extraSet = t.byteLength >= 8 ? v.getInt16(6, true) : 0;
    this.flags = (rec.param | 1) >>> 0;
    this.idx = 0;
    const c = rec.lists?.[1];
    this.cmds = c ? new DataView(c.buffer, c.byteOffset, c.byteLength) : undefined;
    this.cmdPtr = t.byteLength >= 0x10 ? v.getUint32(0xc, true) : 0;
    const motion = this.cmds?.getInt16(4, true) ?? 0;
    this.place = { pos: [...rec.pos!] as Vec3, angles: [...(rec.angles ?? [0, 0, 0])] as Vec3 };
    this.last = [...this.place.pos] as Vec3;
    this.rig = new CharacterRig(w.skeletons[this.skel]!, this.skel, motion, w.motions, w.skins[this.skel]);
    this.rig.order = 1;
    this.rig.rootMotion = true; // FUN_004742a0: rig flags 3 (root motion on)
    if (hero.body !== undefined) this.rig.modelOverride.set(1, hero.body);
    const o = rec.lists?.[0];
    if (hero.parts !== undefined) this.rig.setParts(this.pe, [this.pe.i16(hero.parts)]);
    else if (o) {
      const ov = new DataView(o.buffer, o.byteOffset, o.byteLength);
      const codes: number[] = [];
      for (let k = 0; k * 2 + 2 <= o.byteLength; k++) codes.push(ov.getInt16(k * 2, true));
      this.rig.setParts(this.pe, codes); // FUN_00476360 + the draw hook FUN_004763d0
    }
    this.baseHead = this.rig.modelOverride.get(2);
    const ctr = this.cmds?.getInt16(6, true) ?? 0;
    this.onFloor = this.cmds?.getInt16(2, true) === 2;
    this.rig.counter = ctr === -1 ? w.rand() % 10 : ctr;
    this.head = this.skel >= 0x39 && this.skel <= 0x3b ? 1 : 0;
    this.frozen = (this.cmds?.getInt16(8, true) ?? 0) === 1;
  }

  private sh(o: number) {
    return this.cmds && o + 2 <= this.cmds.byteLength ? this.cmds.getInt16(o, true) : -1;
  }
  private fl(o: number) {
    return this.cmds && o + 4 <= this.cmds.byteLength ? this.cmds.getFloat32(o, true) : 0;
  }

  /** A wait condition (subs 0–3); `op0` makes sub 2 never pass. */
  private passes(w: World, sub: number, a: number, b: number, op0 = false): boolean {
    if (sub === 0) return this.waited === a;
    if (sub === 1) return w.camPath === a && b <= w.camTime;
    if (sub === 2) {
      if (op0) return false;
      return a === -1 ? this.rig.frame === w.motions.frames(this.rig.motion) - 1 : this.rig.frame === a;
    }
    if (sub === 3) return w.flags[a] === 1;
    return false;
  }

  update(w: World) {
    // The exe's actor task first runs the frame after it is created, so the one-frame skip pulse (DAT_00a1112c) that
    // kills the skipped scene's actors has already cleared for one spawned during the skip (the next scene's). Here
    // spawn and update share a frame, so skip the removal on the first frame — else skipping a scene empties the next.
    const firstFrame = !this.ran;
    this.ran = true;
    if (!this.prefetched) {
      this.prefetched = true;
      // FUN_004796a0 loads the rig's models; its head is swapped to talk / blink variants (joint 2) only when it talks
      // or blinks — prefetch them so the head never goes missing for the frames one would take to load on first use.
      const ids = [...this.rig.modelIds()];
      if (this.baseHead !== undefined) ids.push(this.baseHead);
      for (let k = 0; k < 13; k++) {
        const off = i8(this.pe, 0x005b8fbc + k);
        if (TALK[this.skel] !== undefined) ids.push(TALK[this.skel]! + off);
        if (BLINK[this.skel] !== undefined) ids.push(BLINK[this.skel]! + off);
      }
      // … and what its ops bring: the flash of a hit, the splashes, Stage 6’s cloth piece with its key shapes
      const has = (op: number, sub?: number) => Array.from({ length: (this.cmds?.byteLength ?? 0) >> 3 }, (_, k) => k * 8).some((o) => this.sh(o) === op && (sub === undefined || this.sh(o + 2) === sub));
      if (has(0x10)) for (let k = 0; k <= 0x18; k++) ids.push(0x3a + k);
      if (has(0x11, 0)) ids.push(...effectModels([0x61]));
      if (has(0x11, 3)) ids.push(...effectModels([0x41]));
      if (has(0x11, 5)) ids.push(0x1ce);
      if (has(0x11, 7)) for (let m = 0x1ce; m <= 0x1f4; m++) ids.push(m);
      w.prefetchModels?.(ids);
    }
    if (this.special !== undefined && !w.sceneSkipped) return this.runSpecial(w);
    if ((w.sceneSkipped && !firstFrame) || (this.flags & 0x2000000 ? w.flags[this.cue[0]] === 1 : w.camPath === this.cue[0] && this.cue[1] <= w.camTime)) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (!this.idle) this.run(w);
    this.draw0(w);
  }

  /** FUN_004798b0: commands until one waits; then the frame's turn / path. */
  private run(w: World) {
    const p = this.place.pos, a = this.place.angles;
    for (let guard = 0; guard < 64; guard++) {
      const o = this.pc, op = this.sh(o), sub = this.sh(o + 2) & 0xffff, x = this.sh(o + 4), y = this.sh(o + 6);
      const s16 = (sub << 16) >> 16;
      const next = (n = 8) => {
        this.waited = 0;
        this.pc = o + n;
      };
      if (op === 0 || op === 1) {
        if (s16 === -1 || this.passes(w, sub, x, y, op === 0)) {
          this.frozen = op === 1;
          next();
          continue;
        }
        break;
      }
      if (op === 2) {
        if (s16 === 1 || s16 === 2) this.onFloor = s16 === 2;
        this.rig.play(x);
        this.rig.counter = y === -1 ? w.rand() % 10 : y;
        next();
        continue;
      }
      if (op === 3) {
        this.rig.blendTo(x, y, s16);
        next();
        continue;
      }
      if (op === 4) {
        if (sub === 4) {
          const px = this.fl(o + 8), pz = this.fl(o + 12);
          if (Math.hypot(p[2] - pz, p[0] - px) <= Math.hypot(this.last[2] - pz, this.last[0] - px)) break;
          next(16);
          continue;
        }
        if (sub <= 3 && this.passes(w, sub, x, y)) {
          next();
          continue;
        }
        break;
      }
      if (op === 5) {
        this.turnFrames = x;
        this.turnMode = 1;
        this.turnStep = s16 === 0 ? -Math.trunc(y / x) : Math.trunc(y / x);
        this.turnTo = s16 === 0 ? a[1] - y : a[1] + y;
        next();
        continue;
      }
      if (op === 6) {
        if (s16 === 1) this.turnMode = 2;
        else if (s16 === 0) this.turnMode = 0;
        next();
        continue;
      }
      if (op === 7) {
        a[1] = heading(p[0] - this.fl(o + 8), p[2] - this.fl(o + 12)) & 0xffff;
        this.turnMode = 0;
        next(16);
        continue;
      }
      if (op === 8) {
        if (s16 === 1) p[1] = this.fl(o + 8);
        else {
          p[0] = this.fl(o + 8);
          p[2] = this.fl(o + 12);
        }
        next(16);
        continue;
      }
      if (op === 9) {
        if (!(w.items && w.items.flags & 0xc0)) this.rig.modelOverride.set(5, this.pe.i16(0x00518338 + (x * 3 + s16) * 2));
        next();
        continue;
      }
      if (op === 10) {
        next();
        if (s16 >= 0 && s16 <= 2 && (w.playerSide ?? playersIn(w)) !== s16) { // DAT_00a39540
          // another player's part: on to the entry whose sub is −2
          let q = o + 8;
          while (this.sh(q + 2) !== -2 && q < (this.cmds?.byteLength ?? 0)) q += 8;
          this.pc = q;
        }
        continue;
      }
      if (op === 14) {
        this.head = s16;
        if (s16 === 2) this.talk = 0;
        next();
        continue;
      }
      if (op === 0xb) {
        // follow an object path at the camera's time: sub 1 its place and angles, 2 its place, 0 stop; y the seat
        this.follow = s16 === 1 || s16 === 2 ? s16 : 0;
        if (this.follow) {
          this.followPath = x;
          this.seat = y;
        }
        next();
        continue;
      }
      if (op === 0xf) {
        // a jump to another command (a DC pointer); outside this block's copy the actor stops here
        const off = (((y & 0xffff) << 16) | (x & 0xffff)) - this.cmdPtr;
        if (off >= 0 && off + 8 <= (this.cmds?.byteLength ?? 0)) {
          this.waited = 0;
          this.pc = off;
          continue;
        }
        this.idle = true;
        return;
      }
      if (op === 0xd) {
        w.sound?.(((y & 0xffff) << 16 | (x & 0xffff)) >>> 0);
        next();
        continue;
      }
      if (op === 0x10) {
        // hit: the flash at joint x (FUN_00411bc0, 0.75) and its model for damage y (@004e7898[skeleton])
        this.flashes.push({ part: x, frame: 0 });
        const hurt = this.pe.u16(this.pe.u32(0x004e7898 + this.skel * 4) + (x * 6 + y) * 2);
        if (hurt > 2) this.rig.modelOverride.set(x, hurt);
        next();
        continue;
      }
      if (op === 0x11) {
        next();
        if (sub === 3) {
          // the water where it falls in
          const pos: Vec3 = w.block === 9 ? [f32(-189.3), f32(-24.9), -1505] : [-1264, f32(-24.9), -1353];
          w.addObject?.(new GroundEffect(w, { pos, kind: 0x41, facing: 2 }));
          continue;
        }
        // its task from the next frame on; this frame goes on as usual
        if (sub === 0 || sub === 1 || (sub >= 5 && sub <= 7)) {
          this.special = sub;
          break;
        }
        continue; // (2: an effect, 4: a fall — in no record)
      }
      if (op === 0xc) {
        next(); // head look: in no record
        continue;
      }
      if (op === 0x12) {
        this.dead = true;
        return;
      }
      if (op === -1) {
        this.idle = true; // FUN_0047a360
        return;
      }
      break;
    }
    // the frame (switchD_00479971_default)
    this.waited++;
    if (this.turnMode === 1) {
      a[1] += this.turnStep;
      if (--this.turnFrames === 0) {
        a[1] = this.turnTo;
        this.turnMode = 0;
      }
    } else if (this.turnMode === 2) a[1] = heading(p[0] - w.eye[0], p[2] - w.eye[2]) & 0xffff;
    if (this.follow) {
      // op 11: on the path at the camera's time; a seat's offset @005b8e50 + seat · 0x18 turned by the path's angles
      // (rotZ · rotY · rotX), its yaw + @005b8e60 (the angles read back X, Z, Y first). (The y lift on paths
      // 0x178–0x17e is not ported: no such path follows here.)
      const sp = w.path(this.followPath, w.camTime);
      if (sp) {
        [p[0], p[1], p[2]] = sp.pos;
        if (this.follow === 1) [a[0], a[1], a[2]] = [sp.angles[0], sp.angles[1], sp.angles[2]];
        if (this.seat) {
          const e = 0x005b8e50 + this.seat * 0x18;
          const r = rotateXLocal(rotateYLocal(rotateZLocal(identity(), sp.angles[2]), sp.angles[1]), sp.angles[0]);
          const d = transformPoint(r, [this.pe.f32(e), this.pe.f32(e + 4), this.pe.f32(e + 8)]);
          p[0] = f32(p[0] + d[0]!);
          p[1] = f32(p[1] + d[1]!);
          p[2] = f32(p[2] + d[2]!);
          const dy = this.pe.i32(e + 0x10);
          if (dy) {
            const m = rotateXLocal(rotateYLocal(rotateZLocal(identity(), a[2]), a[1]), a[0]);
            const [ax, ay, az] = anglesXZY(m);
            [a[0], a[1], a[2]] = [ax, (ay + dy) & 0xffff, az];
          }
        }
      }
    }
    this.last = [p[0], p[1], p[2]];
  }

  /**
   * Op 0x11's tasks, which take the place of the commands (the camera cue no longer ends them; a skipped scene does
   * here): 0 `FUN_0047a410` falls into the water (effect 0x61 at y −25), 1 `FUN_0047a4c0` is thrown off, 5 – 7
   * `FUN_0047a610` / `a940` / `a980` stay to a camera time — 5 and 7 (Stage 6) with model 0x1ce (a small cloth piece, 2 × 3), which in 7
   * goes through 0x1cf … 0x1f4, 25 frames from one to the next (`FUN_0047a6f0`).
   */
  private runSpecial(w: World) {
    const p = this.place.pos, t = w.camTime;
    if (this.special === 0) {
      this.vy = f32(this.vy - 0.02);
      p[1] = f32(this.vy + p[1]);
      if (this.rig.frame === w.motions.frames(this.rig.motion) - 1) this.frozen = true;
      if (p[1] <= f32(-27.9998)) {
        w.addObject?.(new GroundEffect(w, { pos: [p[0], f32(-24.9998), p[2]], kind: 0x61, facing: 1 }));
        this.dead = true;
      }
    } else if (this.special === 1) {
      if (this.thrown === undefined) [this.thrown, this.vy] = [f32(p[0] - 231.5), 20];
      this.ay = f32(this.ay - f32(0.027222222));
      this.vy = f32(this.ay + this.vy);
      p[1] = f32(this.vy + p[1]);
      p[0] = f32(this.thrown + p[0]);
      if (p[1] < 0) this.dead = true;
    } else if (t > (this.special === 5 ? 0x24e : this.special === 6 ? 800 : 900)) this.dead = true;
    if (this.dead) {
      this.items = [];
      return;
    }
    let cloth: DrawItem | undefined;
    if (this.special === 5) {
      // (the exe morphs model 0x1aed here, but draws 0x1ce as it is)
      cloth = { model: 0x1ce, world: rotateYLocal(translateLocal(identity(), 1615, f32(2790.3), f32(-9774.9)), 0x4000) };
    } else if (this.special === 7) {
      const k = t > 0x231 ? t + 9 : t, n = Math.trunc(k / 0x19) + 0x1ce;
      const [from, to] = n >= 0x1f5 ? [0x1f4, 0x1f4] : n === 0x1ce ? [0x1cf, 0x1cf] : [n, n + 1];
      cloth = { model: 0x1ce, world: rotateYLocal(translateLocal(identity(), f32(1606.1), f32(2790.3), f32(-9772.9)), 0x4000), morph: { from, to, t: f32((k % 0x19) * f32(0.04)) } };
      if (t === 0x2a2) p[0] = f32(1620.1);
      if (t === 0x352) [this.head, this.talk] = [2, 0];
      if (t === 0x35f) [this.head, this.talk] = [0, 0];
    }
    this.draw0(w);
    if (cloth && !w.titleUp) this.items.push(cloth);
  }

  /** FUN_0047aaf0 with the node hook LAB_0047ad60. */
  private draw0(w: World) {
    if (w.titleUp) {
      this.items = [];
      return;
    }
    const joints = this.rig.pose(this.place);
    // joint 2: talking / blinking heads
    const n = (w.frame + this.idx * 20) % 150;
    let headModel: number | undefined;
    if (this.head === 2 && TALK[this.skel] !== undefined) headModel = TALK[this.skel]! + i8(this.pe, 0x005b8fbc + (this.talk++ % 13));
    else if (this.head === 1 && n < 13 && BLINK[this.skel] !== undefined) headModel = BLINK[this.skel]! + i8(this.pe, 0x005b8fbc + n);
    const h = headModel ?? this.baseHead;
    if (h !== undefined) this.rig.modelOverride.set(2, h);
    else this.rig.modelOverride.delete(2);
    const big = w.items && w.items.flags & 2 ? { joint: 2, s: [2, 2, 2] as [number, number, number] } : undefined;
    this.items = [...this.rig.draw(big), ...this.rig.shadow(this.place.pos, this.flags, this.onFloor ? w : undefined)];
    // skeleton 62's motion 0x16f: the prop at joint 8 (frames 0–0x6b)
    if (this.skel === 0x3e && this.rig.motion === 0x16f && this.rig.frame >= 0 && this.rig.frame < 0x6c && joints[8]) {
      let m = translateLocal(joints[8].matrix, f32(-0.3), f32(-1.4), f32(0.6));
      m = rotateXLocal(rotateYLocal(m, 0x4800), 0x1000);
      this.items.push({ model: 0x81e, world: scaleLocal(m, f32(0.15), f32(0.15), f32(0.15)) });
    }
    // skeletons 0x21, 0x34, 0x39–0x40 with motion 0x353: model 0x81e at joint 5 from frame 0x30 (T(0.9, −1.4, 0.6) ·
    // rotZ 0x8000 · rotY 0x1000 · S 0.15)
    const sk = this.skel;
    if ((sk === 0x21 || sk === 0x34 || (sk >= 0x39 && sk <= 0x40)) && this.rig.motion === 0x353 && this.rig.frame >= 0x30 && joints[5]) {
      let m = translateLocal(joints[5].matrix, f32(0.9), f32(-1.4), f32(0.6));
      m = rotateYLocal(rotateZLocal(m, 0x8000), 0x1000);
      this.items.push({ model: 0x81e, world: scaleLocal(m, f32(0.15), f32(0.15), f32(0.15)) });
    }
    this.shots(joints);
    this.flashes = impactFlashes(this.flashes, this.rig, w, this.items);
    this.extras(w);
    if (!this.frozen) this.rig.counter++;
  }

  /**
   * LAB_0047ad60's other additions: the muzzle flash 0xe61 at joint 5, three frames a shot (skeletons 0x3b / 0x3c in
   * motions 0x356 / 0x37e from frame 1; 0x21, 0x34, 0x39 – 0x40 in 0x386 from frames 0x26, 0x40 and 0x58); in motion
   * 0x375 model 0x112c on its way to the hand, from frame 0x32 in it (joint 8); skeleton 0x3f's model 0x12a8 at joint 1.
   */
  private shots(joints: readonly ({ matrix: DrawItem['world'] } | undefined)[]) {
    const sk = this.skel, m = this.rig.motion, f = this.rig.frame, s = f32(0.1);
    const flash = (from: number) => {
      if (f >= from && f < from + 3 && joints[5]) this.items.push({ model: 0xe61, world: joints[5].matrix, alpha: muzzleAlpha(f - from), lightSet: 1 });
    };
    if ((sk === 0x3b || sk === 0x3c) && (m === 0x356 || m === 0x37e)) flash(1);
    if (sk === 0x3f && joints[1]) this.items.push({ model: 0x12a8, world: joints[1].matrix, lightSet: 1 });
    if (!(sk === 0x21 || sk === 0x34 || (sk >= 0x39 && sk <= 0x40))) return;
    if (m === 0x386) for (const from of [0x26, 0x40, 0x58]) flash(from);
    else if (m === 0x375 && joints[8]) {
      let t: DrawItem['world'];
      if (f >= 0x32) t = rotateXLocal(translateLocal(joints[8].matrix, 0, f32(-0.8), s), 0x7000);
      else {
        const left = 0x32 - f;
        t = translateLocal(rotateYLocal(translateLocal(identity(), ...this.place.pos), this.place.angles[1]), f32(-2.01), f32(14.033), f32(-4.169));
        t = translateLocal(t, 0, f32(left * f32(0.0272222217)), f32(left * f32(-0.2)));
        t = rotateXLocal(rotateYLocal(rotateZLocal(t, 0x61b0), 0xf760), 0x8b93);
      }
      this.items.push({ model: 0x112c, world: scaleLocal(t, s, s, s), lightSet: 1 });
    }
  }

  /**
   * FUN_0047aaf0, extra +6: 1 / 2 the boat 0x1aeb moored (T(−1367, −17, −1845.3) · rotY 0x8000, T(214, −17, −2172) ·
   * rotY 0xaaaa); 3 the boat on the actor's object path (op 11's +0x1360) at the camera's time — T · rotZ · rotY · rotX
   * by the path's angles — and its wake at the water (y −25, the yaw read back from those angles, FUN_0040c140): model
   * 0x279 + frame % 22 at T(1.7, 0, 20), then T(−3.4, 0, 0) · S(−1, 1, 1) the mirrored one; 4 on camera path 0xa3 model
   * 0x111c at T(−636, 43.35, −952) · rotX 0xc000.
   */
  private extras(w: World) {
    const out = this.items;
    switch (this.extraSet) {
      case 1:
        out.push({ model: 0x1aeb, world: rotateYLocal(translateLocal(identity(), -1367, -17, f32(-1845.3)), 0x8000) });
        break;
      case 2:
        out.push({ model: 0x1aeb, world: rotateYLocal(translateLocal(identity(), 214, -17, -2172), 0xaaaa) });
        break;
      case 3: {
        const sp = w.path(this.followPath, w.camTime);
        if (!sp) break;
        const [ax, ay, az] = sp.angles;
        out.push({ model: 0x1aeb, world: rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...sp.pos), az), ay), ax) });
        const yaw = anglesXZY(rotateXLocal(rotateYLocal(rotateZLocal(identity(), az), ay), ax))[1];
        const wake = 0x279 + (w.frame % 0x16);
        const m = translateLocal(rotateYLocal(translateLocal(identity(), sp.pos[0], -25, sp.pos[2]), yaw), f32(1.7), 0, 20);
        out.push({ model: wake, world: m });
        out.push({ model: wake, world: scaleLocal(translateLocal(m, f32(-3.4), 0, 0), -1, 1, 1) });
        break;
      }
      case 4:
        if (w.camPath === 0xa3) out.push({ model: 0x111c, world: rotateXLocal(translateLocal(identity(), -636, f32(43.35), -952), 0xc000) });
        break;
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
