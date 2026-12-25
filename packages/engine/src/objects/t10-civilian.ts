/**
 * Civilian in danger: object type 0x10, spawned by event op 0x0C (set-up `FUN_0047fa70`, task `FUN_0047ffc0`).
 * Record extra data: skeleton (byte +0), kind (byte +1 → start script @00517ccc), count +0xC and record pointers
 * +0x10 of the **attackers** it creates with spawn_record (linked back, obj +0x1398; hp × @00512a24[rank] / 100).
 * The civilian is driven by a script (FUN_00481060, see formats/civilian.ts): each run starts at a segment (0x2C,
 * flags = this segment's wait conditions) and stops before the next; `FUN_00480860` moves on when any flagged
 * condition holds (0x100 loops done, 0x200 frame reached, 0x400 timer, 0x4 attackers down to a count, 0x1 / 0x2 /
 * 0x8 enemy / attacker / civilian counts, 0x2000 an event flag) or the segment timer runs out. Each frame:
 * attackers whose dead flag (0x4000000) is set leave the list (FUN_004820c0); the motion counter advances by the
 * loop rules; the segment check runs.
 * Movement: a target (op 5 point / player, op 6 point list, op 7 direction, op 0x26 glide over N frames); each frame
 * she turns towards it by at most 0x100 (FUN_00481eb0 → FUN_00481ff0) and her motion's root motion walks her;
 * flags 0x10 (within a distance), 0x20 (facing it), 0x40 (walked past it). She leaves (FUN_00437090) a countdown
 * (record i16 +6) after the camera reaches record path +2 / time +4, once no attacker is left.
 * Off the screen with segment flag 0x2000000 (no fight, no attacker left) she is gone. Not yet: being hit / killed
 * (0x13 / 0x14 scripts — steps 2–3); her held items (ops 0x13–0x15) are in civilian-gift.ts.
 * the rescue reward (segment flag 0x10000000: +400, rescue count), sounds, voice lines (0x1D), callbacks (0x10),
 * (the motion start FUN_00481970 is ported: root motion by segment flag 0x100000, turn / position alignment, blend).
 */
import { invert, lookAngles, mul, civilianAttackerHpPercent, civilianStartScript, identity, readCivilianCommand, rotateXLocal, rotateYLocal, rotateZLocal, transformDir, transformPoint, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import { anglesFromMatrix, toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { anglesXZY } from './t30-zombie.ts';
import { onScreen } from './held-item.ts';
import { HeldItems, pickHeldItem } from './civilian-gift.ts';

export class Civilian implements GameObject {
  secondLight?: boolean;
  /**
   * Drill mode only (Peek-a-boo, FUN_00420240): word flags @005a2848[0x10] | 0x20000000 = 0x20000414 — held off (0x400)
   * until the drill's per-frame flags (0x8800) show it on screen; typing it kills her (DAT_00a11130 = 2).
   */
  wordFlags = 0;
  hp = 0;
  anchor?: [number, number, number];
  worldAnchor?: [number, number, number];
  dropWord?: boolean;
  /** The frame she rides in (record hp ≠ 0: DAT_00a11920), until it goes. */
  private ride?: World['rideFrame'];
  readonly rig: CharacterRig;
  readonly place: Placement;
  readonly skeleton: number;
  readonly kind: number;
  /** Object flags (+0x34). */
  flags = 0;
  /** Script state (DAT_00818d98 block). */
  segFlags = 0; // [0]
  private loops = 0; // [3] low
  /** Blend frames of a motion start ([3] high, +0xe: 10 at set-up, op 3). */
  private blend = 10;
  /** The segment flags when this command run started (FUN_00481060's uVar3). */
  private runFlags = 0;
  private frameLimit = 0; // [2]
  private frameTarget = 0; // +0x16
  private timer = -1; // [5] (op 9)
  private countLimit = 0; // +0x22 (op 0xA)
  /** Attackers-left threshold for condition 0x4 ([8], op 0xB) and attackers left (+0x1e). */
  private attackersAt = 0;
  attackersLeft = 0;
  private civiliansAt = 0; // [9] (op 0xC)
  private flagIndex = 0; // +0x1a (op 0x20)
  /** Camera cue for segment flag 0x80 (op 0xD: path [4], time +0x12). */
  private cuePath = 0;
  private cueTime = 0;
  /** Scripts for being hit ([0x13], op 0xE) and the alternative ([0x14], op 0xF). */
  onHit = 0;
  onHitAlt = 0;
  /** Where the next run starts ([0x12]). */
  private next = 0;
  /** [0x15] (op 0x1e / 0x1f): the segment to go on with in place of the next, once. */
  private jump = 0;
  /** [7] (op 0x11): segments to pass over once this one's wait is over; 0 at each run's start. */
  private skipCount = 0;
  /** While looking ahead (FUN_00480de0): the frame the motions read so far would be at. */
  private aheadFrame?: number;
  /** Movement ([0x10]: 0 none, −1 the player, −2 mirrored, >0 a point), target ([0xc..0xe]), distance ([0xf]). */
  private moving = 0;
  private target: [number, number, number] = [0, 0, 0];
  private moveDist = 0;
  /** op 0x26 glide: frames left and the step. */
  private glide = 0;
  private glideStep: [number, number, number] = [0, 0, 0];
  private glideEnd: [number, number, number] = [0, 0, 0];
  /** Exit cue (record +2 path, +4 time, +6 countdown) and the countdown (+0x2a). */
  private exitPath: number;
  private exitTime: number;
  private exitCount: number;
  private leaving = 0;
  readonly attackers: GameObject[] = [];
  /** Op 0x1A: behaviour for her hidden attackers (+0x2c) and how many are still to go (+0x2e). */
  release = { behaviour: 0, count: 0 };
  dead?: boolean;
  /** Script log (for tests and the dev tools). */
  readonly log: string[] = [];
  private items: DrawItem[] = [];
  /** Op 0x21's voice and its countdown (+0x84 / +0x88). */
  private voiceId = 0;
  private voiceIn = 0;
  /** [0x16] (op 0x22): the next {voice, frames} pair of the list in the exe, 0 none. */
  private voiceList = 0;
  /** Her held items (ops 0x13 / 0x14) and op 0x15's pick (+0x74) — objects/civilian-gift.ts. */
  private readonly held = new HeldItems();
  private heldPick = 0;

  constructor(rec: SpawnRecord, w: World) {
    this.secondLight = !!w.light2On; // FUN_0047fa70: +0x38 | 8 (and the draw hook FUN_00476490) while the set is on
    const t = rec.tail ?? new Uint8Array(16);
    this.skeleton = (t[0]! << 24) >> 24;
    this.kind = (t[1]! << 24) >> 24;
    this.place = { pos: [...(rec.pos ?? [0, 0, 0])], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[this.skeleton]!, this.skeleton, 0x2bd, w.motions, w.skins[this.skeleton]);
    this.rig.order = 1; // DAT_00818d94 + 0x68 (obj +0x200) = 1
    this.flags = (rec.param | 0) >>> 0;
    // FUN_0047fa70: record hp ≠ 0 — she rides the last type-0x13 sub-8 model (DAT_00a11920; task LAB_004807c0)
    if (rec.hp !== 0 && !w.drill) this.ride = w.rideFrame;
    if (w.drill) {
      this.wordFlags = 0x20000414;
      this.hp = rec.hp;
      this.flags = (this.flags | 1) >>> 0; // FUN_0041ff60: param | 1
    }
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.exitPath = dv.getInt16(2, true);
    this.exitTime = dv.getInt16(4, true);
    this.exitCount = dv.getInt16(6, true);
    const pe = w.pe;
    // FUN_0047fa70: the parts list (extra data +8 → rig +0x1170; FUN_00476360 / FUN_004763d0) — faces, hair
    const parts = rec.lists?.[0];
    if (pe && parts) {
      const pv = new DataView(parts.buffer, parts.byteOffset, parts.byteLength);
      this.rig.setParts(pe, Array.from({ length: parts.byteLength >> 1 }, (_, k) => pv.getInt16(k * 2, true)));
    }
    w.civilians = (w.civilians ?? 0) + 1; // FUN_0047fa70: DAT_00a3e7a8 + 1
    w.prefetchModels?.(Array.from({ length: 9 }, (_, k) => this.rig.model(2) + 1 + k)); // her faces
    if (pe) this.run(w, civilianStartScript(pe, this.kind));
    if (!(this.segFlags & 0x8000000)) w.civiliansSeen = (w.civiliansSeen ?? 0) + 1; // FUN_0047fa70: DAT_00a110b8 + 1
    // attackers (FUN_00420050 each), hp scaled by rank
    for (const c of rec.children ?? []) {
      const pct = pe ? civilianAttackerHpPercent(pe, w.words?.effectiveRank ?? 0) : 100;
      const hp = Math.max(1, Math.trunc((pct * c.hp) / 100));
      const obj = w.spawn?.({ ...c, hp }, this);
      if (obj) this.attackers.push(obj);
    }
    this.attackersLeft = this.attackers.length;
  }

  /** FUN_00481060: run commands from `addr` until the next segment / end. */
  run(w: World, addr: number) {
    const pe = w.pe;
    if (!pe || !addr) return;
    const old = this.segFlags;
    this.runFlags = old;
    this.skipCount = 0;
    let a = addr;
    for (let guard = 0; guard < 64; guard++) {
      if (pe.i32(a) === 0x10) {
        const fn = pe.u32(a + 4);
        if (fn) a = this.callback(w, fn, a);
        else {
          this.hook = undefined; // FUN_00403090
          a += 8;
        }
        if (pe.i32(a) > 0x2b) {
          this.next = a;
          this.segFlags = (this.segFlags | (old & 0x8000000)) >>> 0;
          return;
        }
        continue;
      }
      const c = readCivilianCommand(pe, a);
      if (!c) break; // end marker (≥ 0x2D): stay here
      this.exec(w, c.op, c.args);
      a += (c.args.length + 1) * 4;
      const nextOp = pe.i32(a);
      if (nextOp > 0x2b) {
        this.next = a;
        this.segFlags = (this.segFlags | (old & 0x8000000)) >>> 0;
        return;
      }
    }
    this.next = a;
  }

  /**
   * FUN_00481970: start motion `id` at `start`. Segment flags (now): 0x8000 / 0x10000 — the object turns by the
   * difference between the current facing (root · joint 1 angles, +0x7c / +0x10c) and the new frame's, and with
   * 0x8000 joints 1 and 9 are turned back by it (seen from the root) so the blend starts from the same pose;
   * 0x20000 — the object moves so joint 1 stays where it is (the root reference = the frame's root); 0x200000 — no
   * blend (else the blend frames, op 3). The run's starting flags with 0x100000: the current root x / z = the frame's (the blend starts there).
   */
  private startMotion(id: number, start: number) {
    const r = this.rig, f = this.segFlags, place = this.place;
    const f0 = r.frameData(id, start, 0), f1 = r.frameData(id, start, 1);
    let turn = 0;
    if (f & 0x18000 && f0 && f1) {
      const facing = (a: readonly number[], b: readonly number[]) => {
        let m = identity();
        m = rotateXLocal(rotateYLocal(rotateZLocal(m, a[2]!), a[1]!), a[0]!);
        m = rotateXLocal(rotateYLocal(rotateZLocal(m, b[2]!), b[1]!), b[0]!);
        const d = transformDir(m, [0, 0, 1]);
        return toAngle(Math.atan2(d[0]!, d[2]!));
      };
      const cur0 = Array.from(r.cur.subarray(0, 3)), cur1 = Array.from(r.cur.subarray(3, 6));
      turn = ((facing(cur0, cur1) - facing(f0.rot, f1.rot)) << 16) >> 16;
      place.angles[1] = (place.angles[1] + turn) & 0xffff;
    }
    if (f & 0x20000 && f0) {
      // joint 1 now (world) and where the new frame would put it
      const j1 = r.joints[1]?.matrix;
      const off = r.type.root.children[0]?.offset ?? [0, 0, 0];
      if (j1) {
        const s = r.scale;
        let m = translateLocal(identity(), ...place.pos);
        m = rotateYLocal(rotateZLocal(rotateXLocal(m, place.angles[0]), place.angles[2]), place.angles[1]);
        m = translateLocal(m, f0.pos[0] * s, f0.pos[1] * s, f0.pos[2] * s);
        m = rotateXLocal(rotateYLocal(rotateZLocal(m, f0.rot[2]), f0.rot[1]), f0.rot[0]);
        const n = transformPoint(m, [off[0] * s, off[1] * s, off[2] * s]);
        for (let k = 0; k < 3; k++) place.pos[k] = Math.fround(j1[12 + k]! - n[k]! + place.pos[k]!);
        r.setRoot(f0.pos[0], f0.pos[2], f0.pos[1]);
      }
    }
    if (!(f & 0x200000)) {
      if (f & 0x8000 && turn !== 0) {
        // the blend's starting pose: joints 1 and 9 turned by −turn about the root's vertical
        const root = Array.from(r.cur.subarray(0, 3));
        for (const j of [1, 9]) {
          if (j * 3 + 3 > r.cur.length) continue;
          let m = identity();
          m = rotateZLocal(rotateYLocal(rotateXLocal(m, -root[0]!), -root[1]!), -root[2]!);
          m = rotateYLocal(m, -turn);
          m = rotateXLocal(rotateYLocal(rotateZLocal(m, root[2]!), root[1]!), root[0]!);
          const cj = r.cur.subarray(j * 3, j * 3 + 3);
          m = rotateXLocal(rotateYLocal(rotateZLocal(m, cj[2]!), cj[1]!), cj[0]!);
          r.cur.set(anglesFromMatrix(m), j * 3);
        }
      } else if (f & 0x10000 && f0) r.cur.set(f0.rot, 0);
      if (this.runFlags & 0x100000 && f0) r.setRoot(f0.pos[0], f0.pos[2]);
      r.blendTo(id, start, this.blend);
    } else r.blendTo(id, start, 0);
  }

  private exec(w: World, op: number, a: number[]) {
    const r = this.rig;
    switch (op) {
      case 0x00:
      case 0x01: {
        // play a motion (loops a[1]; op 1: from frame a[2]); a new motion: root motion on with segment flag 0x100000,
        // then FUN_00481970
        this.loops = (a[1]! << 16) >> 16;
        this.frameLimit = 0;
        if (r.motion !== a[0]) {
          r.rootMotion = (this.segFlags & 0x100000) !== 0;
          this.startMotion(a[0]!, op === 1 ? a[2]! : 0);
        }
        this.log.push(`motion ${a[0]} ×${this.loops}`);
        break;
      }
      case 0x02: this.frameLimit = a[0]!; break;
      case 0x03: this.blend = (a[0]! << 16) >> 16; break;
      case 0x18: {
        // jump to a point: {f32 x y z, i32 angles x y z} (block 6's man, where he lands)
        const pe = w.pe;
        if (pe) {
          const q = a[0]! >>> 0;
          this.place.pos = [pe.f32(q), pe.f32(q + 4), pe.f32(q + 8)];
          this.place.angles = [pe.i32(q + 12), pe.i32(q + 16), pe.i32(q + 20)];
        }
        break;
      }
      case 0x05:
        this.moving = a[0]!;
        // +0x3c: a float (FUN_00480860 compares it as one — e.g. 0x41900000 = 18)
        this.moveDist = new Float32Array(new Int32Array([a[1]!]).buffer)[0]!;
        if (a[0]! > 0) this.target = this.point(w, a[0]!);
        break;
      case 0x08: this.place.angles[1] = a[0]!; break;
      case 0x11: this.skipCount = (a[0]! << 16) >> 16; break;
      case 0x12: this.leaving = (a[0]! << 16) >> 16; break;
      case 0x06:
        this.target = this.point(w, a[0]!);
        break;
      case 0x07: {
        // a direction: a point 100 ahead (DAT_004dd8a0) at angle a[0]
        const r = (a[0]! * Math.PI) / 0x8000, k = 100;
        this.moving = 1;
        this.target = [this.place.pos[0] - Math.sin(r) * k, this.place.pos[1], this.place.pos[2] - Math.cos(r) * k];
        break;
      }
      case 0x26: {
        const to = a[0]! < 1 ? [...(w.player ?? w.eye)] as [number, number, number] : this.point(w, a[0]!);
        this.glide = (a[1]! << 16) >> 16;
        this.glideEnd = to;
        this.glideStep = [0, 1, 2].map((k) => (to[k]! - this.place.pos[k]!) / Math.max(1, this.glide)) as [number, number, number];
        break;
      }
      case 0x04: this.frameTarget = (a[0]! << 16) >> 16; break;
      case 0x09: this.timer = (a[0]! << 16) >> 16; break;
      case 0x0a: this.countLimit = (a[0]! << 16) >> 16; break;
      case 0x0b: this.attackersAt = (a[0]! << 16) >> 16; break;
      case 0x0c: this.civiliansAt = (a[0]! << 16) >> 16; break;
      case 0x0d:
        this.cuePath = (a[0]! << 16) >> 16;
        this.cueTime = (a[1]! << 16) >> 16;
        break;
      // 0x1e / 0x1f: [0x15] — where the script goes on once this segment's wait is over (FUN_00480860 takes it in
      // place of the next segment, once)
      case 0x1e:
      case 0x1f: this.jump = a[0]! >>> 0; break;
      case 0x0e: this.onHit = a[0]! >>> 0; break;
      case 0x0f: this.onHitAlt = a[0]! >>> 0; break;
      case 0x1c: w.flags[a[0]!] = 1; break;
      case 0x20: this.flagIndex = (a[0]! << 16) >> 16; break;
      case 0x19: // DAT_00a3b264: the route after a branching block (the second civilian: 1 when killed)
        w.route?.((a[0]! << 16) >> 16);
        this.log.push(`route ${(a[0]! << 16) >> 16}`);
        break;
      case 0x1a: // her hidden attackers (behaviour 39) take behaviour a[0] — a[1] of them — while any are left
        if (this.attackersLeft !== 0) this.release = { behaviour: (a[0]! << 16) >> 16, count: (a[1]! << 16) >> 16 };
        this.log.push(`release ${a[1]} attacker(s) as behaviour ${a[0]}`);
        break;
      case 0x1d: // FUN_004239a0: her line (shown unless +0x2a is set — not modelled; voice not ported)
        w.say?.((a[0]! << 16) >> 16);
        this.log.push(`say ${(a[0]! << 16) >> 16}`);
        break;
      case 0x29: this.flags = (this.flags | a[0]!) >>> 0; break;
      case 0x2c: {
        this.segFlags = (a[0]! & ~0x4000000) >>> 0;
        // 0x80000: no longer counted as in play (DAT_00a3e7a8 − 1, state [1] | 1)
        if (this.segFlags & 0x80000) this.leaveCount(w);
        if (this.segFlags & 0x4000) this.frameLimit = 0;
        this.flags = this.segFlags & 0x40000 ? (this.flags & ~0x10000) >>> 0 : (this.flags | 0x10000) >>> 0;
        if (this.segFlags & 0x10000000) {
          w.rescues = (w.rescues ?? 0) + 1; // DAT_00a3b380[stage] + 1 (×150 in the result; the +400 counts nothing)
          w.civiliansSaved = (w.civiliansSaved ?? 0) + 1; // FUN_00481060: DAT_00a3e7ac + 1
          this.log.push('rescued');
          this.segFlags = (this.segFlags & ~0x10000000) >>> 0;
        }
        this.log.push(`segment 0x${this.segFlags.toString(16)}`);
        break;
      }
      case 0x22: {
        // a list of {voice, frames} pairs (−1 ends): the first now as op 0x21, the rest each after the one before
        const pe = w.pe, at = a[0]! >>> 0;
        if (!at || !pe) this.voiceList = 0;
        else {
          this.voiceId = pe.u32(at);
          this.voiceIn = pe.i32(at + 4);
          this.voiceList = pe.i32(at + 8) === -1 ? 0 : at + 8;
        }
        break;
      }
      case 0x21: // +0x84 / +0x88: a voice played after a[1] frames (FUN_0047ffc0)
        this.voiceId = a[0]! >>> 0;
        this.voiceIn = a[1]!;
        break;
      case 0x1b:
        // DAT_00a3e7b4: the letterbox mode (not in mode 10)
        w.setHudMode?.(a[0]! & 0xff);
        break;
      case 0x2b:
        // mode 6: +0xBC = a[0], +0xC0 = the address of a[1..] — nothing in Stage 1 reads them
        break;
      case 0x13: // FUN_00482140: hold a given item record, handed over on the mask
        this.held.attach(a[0]! >>> 0, a[1]!);
        this.log.push(`hold 0x${(a[0]! >>> 0).toString(16)}`);
        break;
      case 0x14: // FUN_004821c0: hold op 0x15's pick
        this.held.attach(this.heldPick, a[0]!);
        this.log.push(`hold the pick 0x${this.heldPick.toString(16)}`);
        break;
      case 0x15: // FUN_00482250: a weighted random pick of an item record
        if (w.pe) this.heldPick = pickHeldItem(w.pe, a[0]! >>> 0, w.rand);
        this.log.push(`pick 0x${this.heldPick.toString(16)}`);
        break;
      case 0x23: // look at 1 the player, 2 her first attacker, 3 the camera's target, 6 ahead again
        this.look = a[0]!;
        this.lookAt = undefined;
        if (a[0] === 2) {
          this.lookAt = this.attackers[0];
          if (this.attackersLeft === 0) this.look = 0;
        }
        break;
      case 0x24: // look at a point: 4 in the world, 5 from her own place
        this.look = a[0]!;
        this.lookPoint = this.point(w, a[1]!);
        break;
      case 0x25: // her face: a[0] frames of kind a[1]
        [this.faceLeft, this.faceKind, this.faceAt] = [a[0]!, a[1]!, 0];
        break;
      case 0x27: // rig +0x116c: the scale of its offsets
        this.rig.scale = new Float32Array(new Int32Array([a[0]!]).buffer)[0]!;
        break;
      case 0x2a: this.cry = (a[0]! << 24) >> 24; break;
      case 0x16: // the hit sphere's radius (+0x128) moved to a[0] over a[1] frames, 0x17: what it is centred on —
      case 0x17: // for the gun game's shots only
      case 0x28: // the joint a shot's blood comes from
        break;
      default:
        this.log.push(`op 0x${op.toString(16)} ${a.join(' ')} (not ported)`);
    }
  }

  /** [0x23] what she looks at (0 nothing), its object / point, and the turn so far (+0x94 pitch, +0x98 yaw). */
  private look = 0;
  private lookAt?: GameObject;
  private lookPoint: [number, number, number] = [0, 0, 0];
  private turn: [number, number] = [0, 0];
  /** [0x28] / [0x29] / [0x2a]: her face's place in its table, frames left, kind (6 none). */
  private faceAt = 0;
  private faceLeft = 0;
  private faceKind = 6;

  /**
   * LAB_00482850, her head (joint 2) as it is drawn: turned towards what she looks at — within 0x1800 / 0x2000 down / up
   * and 0x3800 to either side of the body (joint 1), 0x100 a frame —, and 6 back to the motion's own.
   */
  private turnHead(w: World) {
    const head = this.rig.joints[2], body = this.rig.joints[1]?.matrix;
    if (!this.look || !head || !body) return;
    const at = [head.matrix[12]!, head.matrix[13]!, head.matrix[14]!] as [number, number, number];
    let to: readonly number[] | undefined;
    if (this.look === 1) {
      const e = w.player ?? w.eye;
      to = [e[0], e[1] + 15, e[2]];
    } else if (this.look === 2) {
      type Foe = GameObject & { flags?: number; rig?: { joints: ({ matrix: ArrayLike<number> } | undefined)[] } };
      let foe = this.lookAt as Foe | undefined;
      if (this.attackersLeft !== 0 && (foe?.flags ?? 0) & 0x4000000) this.lookAt = foe = this.attackers[0] as Foe;
      const m = foe?.rig?.joints[2]?.matrix;
      if (m && (foe?.flags ?? 0) & 1) to = [m[12]!, m[13]!, m[14]!];
      else this.look = 6;
    } else if (this.look === 3) to = w.sampleCamera?.(w.camPath, w.camTime)?.target;
    else if (this.look === 4) to = this.lookPoint;
    else if (this.look === 5) {
      const a = this.place.angles;
      to = transformPoint(rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...this.place.pos), a[0]), a[2]), a[1]), this.lookPoint);
    }
    // the head's own angles from the body (FUN_0040bf40: rotY · rotX · rotZ)
    const inv = invert(body), rel = mul(head.matrix, inv);
    const z = transformDir(rel, [0, 0, 1]), x = transformDir(rel, [1, 0, 0]);
    const [pitch, yaw] = lookAngles(z[0], z[1], z[2]);
    const flat = transformDir(rotateYLocal(rotateXLocal(identity(), -pitch), -yaw), x);
    const roll = toAngle(Math.atan2(flat[1], flat[0]));
    let want: [number, number] = [pitch, yaw];
    if (to && this.look !== 6) {
      const v = transformDir(inv, [to[0]! - at[0], to[1]! - at[1], to[2]! - at[2]]);
      want = lookAngles(v[0], v[1] - 1.5, v[2]) as [number, number];
    }
    const s16 = (v: number) => (v << 16) >> 16;
    want = [Math.max(-0x2000, Math.min(0x1800, s16(want[0]))), Math.max(-0x3800, Math.min(0x3800, s16(want[1])))];
    if (this.look === 6) want = [pitch, yaw];
    for (const k of [0, 1] as const) this.turn[k] += Math.max(-0x100, Math.min(0x100, s16(want[k] - [pitch, yaw][k]! - this.turn[k])));
    if (this.look === 6 && !this.turn[0] && !this.turn[1]) {
      this.look = 0;
      return;
    }
    const m = body.slice() as Mat4;
    [m[12], m[13], m[14]] = at;
    head.matrix = rotateZLocal(rotateXLocal(rotateYLocal(m, yaw + this.turn[1]), pitch + this.turn[0]), roll);
  }

  /** The face model's step from the head's own (@00513288[kind]: table, length); kind 2 (a line) goes on into 3. */
  private face(w: World): number {
    const pe = w.pe;
    if (!pe || this.faceKind < 0 || this.faceKind > 5) return 0;
    const e = 0x00513288 + this.faceKind * 8, n = pe.i32(e + 4), step = pe.u8(pe.u32(e) + (this.faceAt % n));
    if (this.faceLeft !== 0) {
      if (--this.faceLeft !== 0) this.faceAt++;
      else if (this.faceKind === 2) [this.faceKind, this.faceLeft, this.faceAt] = [3, pe.i32(0x00513288 + 3 * 8 + 4), 0];
      else this.faceAt = n - 1;
    }
    return step;
  }

  /** Three floats at an exe address (a point in a script). */
  private point(w: World, addr: number): [number, number, number] {
    const pe = w.pe!;
    return [pe.f32(addr), pe.f32(addr + 4), pe.f32(addr + 8)];
  }

  /** Vector `v` in her own frame (rotY(−y)·rotZ(−z)·rotX(−x)). */
  private local(v: [number, number, number]): [number, number, number] {
    const a = this.place.angles;
    const m = rotateXLocal(rotateZLocal(rotateYLocal(identity(), -a[1]), -a[2]), -a[0]);
    return transformDir(m, v) as [number, number, number];
  }

  private currentTarget(w: World): [number, number, number] {
    const e = (w.player ?? w.eye); // DAT_00a396a0
    if (this.moving === -1) return [e[0], e[1], e[2]];
    if (this.moving < 0) return [this.place.pos[0] * 2 - e[0], e[1], this.place.pos[2] * 2 - e[2]];
    return this.target;
  }

  /** FUN_00480860's movement part: true = this condition is met (advance). */
  private movementDone(w: World): boolean {
    const f = this.segFlags, p = this.place.pos;
    if (f & 0x30) {
      const t = this.moving < 0 ? this.currentTarget(w) : this.target;
      if (!(f & 0x10)) {
        const l = this.local([p[0] - t[0], p[1] - t[1], p[2] - t[2]]);
        if (toAngle(Math.atan2(l[0], l[2])) === 0) {
          this.moving = 0;
          return true;
        }
      } else if (Math.hypot(p[2] - t[2], p[0] - t[0]) <= this.moveDist) {
        if (this.moving > 0 && this.moveDist <= 1) [p[0], p[2]] = [t[0], t[2]];
        this.moving = 0;
        return true;
      }
    }
    if (f & 0x40) {
      const l = this.local([this.target[0] - p[0], this.target[1] - p[1], this.target[2] - p[2]]);
      if (l[2] > 0) {
        this.moving = 0;
        return true;
      }
    }
    // 0x80: the camera at path / time (op 0xD); 0x40000000: at once with any player
    if (f & 0x80 && w.camPath === this.cuePath && w.camTime === this.cueTime) return true;
    if (f & 0x40000000) return true;
    return false;
  }

  /** FUN_00480860: has any of this segment's wait conditions been met? */
  private segmentDone(w: World): boolean {
    const f = this.segFlags;
    if (!((f & 0x40003fff) !== 0 || this.timer >= 0) || f & 0x14000000) return false;
    const waiting =
      (!(f & 1) || this.countLimit < w.enemies) &&
      (!(f & 2) || this.countLimit < w.attackers) &&
      (!(f & 8) || this.civiliansAt < (w.civilians ?? 0)) &&
      (!(f & 4) || this.attackersAt < this.attackersLeft) &&
      (!(f & 0x100) || this.loops !== 0) &&
      (!(f & 0x200) || (this.aheadFrame ?? this.rig.frame) !== this.frameTarget) &&
      (!(f & 0x400) || this.cbDone === 0) &&
      !(f & 0x800) &&
      (!(f & 0x2000) || !w.flags[this.flagIndex]) &&
      // 0x1000: in a fight, until the fight camera rests on its default view (no enemy registered) or is back
      (!(f & 0x1000) || !w.inFight || !(w.fightCamAimed || w.fightCamDone)) &&
      !this.movementDone(w);
    if (waiting) {
      if (this.timer < 0) return false;
      if (this.timer-- !== 0) return false;
    }
    this.timer = -1;
    return true;
  }

  /**
   * FUN_00480860's loop after the current segment's wait is over: look at the next segment — apply only the state
   * parts of its commands (FUN_00480de0: loop counts, targets, timer, counters, camera cue, flag index; not motions,
   * "if hit" scripts, voices …) and test its own wait conditions; if those are met already, it is passed over without
   * running and the one after is tried. Returns the segment to run. The counters are put back afterwards (the run
   * sets its own). The second civilian keeps her "if hit" script this way: the segment that clears it is skipped.
   */
  private advance(w: World): number {
    const pe = w.pe;
    if (!pe) return this.next;
    const saved = [this.loops, this.attackersAt, this.countLimit, this.civiliansAt, this.cuePath, this.cueTime, this.frameTarget, this.flagIndex] as const;
    // FUN_00480860 tests a segment's flags in a local: the state keeps the old ones until the run's 0x2C (so the
    // motion start FUN_00481970 sees the flags the run began with)
    const oldFlags = this.segFlags;
    let seg = this.jump || this.next;
    // op 0x11: segments passed over unread
    if (!this.jump) for (; this.skipCount > 0; this.skipCount--) seg = this.skipSegment(w, seg) ?? seg;
    this.jump = 0;
    for (let guard = 0; guard < 32; guard++) {
      if (pe.i32(seg) !== 0x2c) break;
      const flags = pe.i32(seg + 4) >>> 0;
      this.timer = -1;
      const after = this.skipSegment(w, seg);
      if (after === undefined || pe.i32(after) === 0x2d) break;
      this.segFlags = flags; // as in the script: 0x4000000 / 0x10000000 there mean it is never passed over
      if (!this.segmentDone(w)) break;
      this.log.push(`segment 0x${this.segFlags.toString(16)} passed over`);
      seg = after;
    }
    [this.loops, this.attackersAt, this.countLimit, this.civiliansAt, this.cuePath, this.cueTime, this.frameTarget, this.flagIndex] = saved;
    this.segFlags = oldFlags;
    this.timer = -1;
    this.aheadFrame = undefined;
    return seg;
  }

  /** FUN_00480de0: the state parts of a segment's commands; returns the next segment / end (undefined: a callback). */
  private skipSegment(w: World, seg: number): number | undefined {
    const pe = w.pe!;
    let a = seg + 8;
    for (let guard = 0; guard < 64 && pe.i32(a) <= 0x2b; guard++) {
      const c = readCivilianCommand(pe, a);
      if (!c) return undefined;
      if (c.op === 0 || c.op === 1) {
        // (and the rig's frame: where that motion would start — so a 0x200 wait isn't judged by the old motion's)
        this.loops = (c.args[1]! << 16) >> 16;
        this.aheadFrame = c.op === 1 ? c.args[2]! : 0;
      }
      else if ([0x04, 0x05, 0x06, 0x07, 0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20].includes(c.op)) this.exec(w, c.op, c.args);
      a += (c.args.length + 1) * 4;
    }
    return a;
  }

  /**
   * Op 0x10 with a function (FUN_00481060 calls it; it returns where the script goes on, and +0x18 is cleared): the
   * functions of Stage 2's scripts set the per-frame hook ([0x17], +0x5c — FUN_00403090, none, by default; op 0x10
   * without a function puts that back):
   *   FUN_00483010 (kind 12) → FUN_00483040: she falls — velocity +0x50 = 0, gravity +0x5c = −0.0272 (0xbcdf0123), each
   *     frame v += g, y += v; on reaching the floor under her (FUN_00437100 from y + 100) y = the floor, +0x18 = 1 and
   *     the hook ends;
   *   FUN_004830b0 (kinds 14, 24) → FUN_004830d0: she turns (FUN_00481ff0, at most 0x80) towards the middle of her
   *     attackers left; ends when she is dead.
   * Segment flag 0x400 waits until +0x18 ≠ 0.
   */
  private hook?: 'fall' | 'face' | 'move' | 'drift';
  /** FUN_004831f0's step a frame, in her own frame. */
  private drift: [number, number, number] = [0, 0, 0];
  private cbDone = 0;
  private fallV = 0;

  /** Op 0x10 at `a`: the callback's set-up; returns where the script goes on. */
  private callback(w: World, fn: number, a: number): number {
    this.cbDone = 0;
    if (fn === 0x00483010) {
      this.hook = 'fall';
      this.fallV = 0;
    } else if (fn === 0x004830b0) this.hook = 'face';
    else if (fn === 0x004831b0) {
      // → FUN_004831e0: y + a constant speed (the script's next word) a frame; flag 0x80000
      this.hook = 'move';
      this.fallV = w.pe!.f32(a + 8);
      this.flags = (this.flags | 0x80000) >>> 0;
      return a + 12;
    }
    else if (fn === 0x004831f0) {
      // → FUN_00483230: a constant step (three words) in her own frame each frame
      this.hook = 'drift';
      this.drift = [w.pe!.f32(a + 8), w.pe!.f32(a + 12), w.pe!.f32(a + 16)];
      return a + 20;
    } else this.log.push(`callback 0x${fn.toString(16)} not ported`);
    return a + 8;
  }

  /** The per-frame hook ([0x17]). */
  private runHook(w: World) {
    const p = this.place.pos;
    if (this.hook === 'fall') {
      const floor = w.floorAt ? w.floorAt(p[0], Math.fround(p[1] + 100), p[2]) : (w.defaultFloor ?? 0);
      this.fallV = Math.fround(this.fallV + Math.fround(-0.027222222));
      p[1] = Math.fround(this.fallV + p[1]);
      if (p[1] <= floor) {
        p[1] = Math.fround(floor);
        this.cbDone = 1;
        this.hook = undefined;
      }
    } else if (this.hook === 'move') p[1] = Math.fround(p[1] + this.fallV);
    else if (this.hook === 'drift') {
      const r = this.place.angles;
      const d = transformDir(rotateYLocal(rotateZLocal(rotateXLocal(identity(), r[0]!), r[2]!), r[1]!), this.drift);
      for (let k = 0; k < 3; k++) p[k] = Math.fround(p[k]! + d[k]!);
    }
    else if (this.hook === 'face') {
      if (this.flags & 0x4000000) {
        this.hook = undefined;
        return;
      }
      const live = this.attackers.slice(0, this.attackersLeft) as { place?: { pos: number[] } }[];
      if (!live.length) return;
      const c = [0, 1, 2].map((k) => live.reduce((s, z) => s + (z.place?.pos[k] ?? 0), 0) / live.length);
      const l = this.local([p[0] - c[0]!, p[1] - c[1]!, p[2] - c[2]!]);
      this.place.angles[1] += Math.max(-0x80, Math.min(0x80, toAngle(Math.atan2(l[0], l[2]))));
    }
  }

  /** Killed (dead flag 0x4000000, set by her attacker on its kill frame): her "if hit" script has started. */
  private dying = false;

  /** +0x81 (op 0x2a): the cry to use, −1 by who she is. */
  private cry = -1;
  /** FUN_004827a0: the cry as she is killed — op 0x2a's (0–4), else by her skeleton. */
  private deathCry(): number {
    const ids = [0x2000001a, 0x20000012, 0x2000000b, 0x20000011, 0x2000000d];
    if (this.cry >= 0 && this.cry < 5) return ids[this.cry]!;
    const k = this.skeleton;
    if (k === 0x20 || k === 0x23 || k === 0x2d) return ids[4]!;
    if (k === 0x21 || k === 0x22) return ids[3]!;
    if ([0x24, 0x25, 0x2e, 0x31, 0x32, 0x33].includes(k)) return ids[0]!;
    return k >= 0x26 && k <= 0x2c ? ids[2]! : ids[1]!;
  }

  /** DAT_00a3e7a8 − 1, once (state [1] bit 1). */
  private counted = true;
  private leaveCount(w: World) {
    if (!this.counted) return;
    this.counted = false;
    w.civilians = (w.civilians ?? 1) - 1;
  }

  /** Out of the game at once (a debug start that took the other branch: core/quick-run.ts). */
  remove(w: World) {
    this.leaveCount(w);
    this.dead = true;
  }

  /** An attacker sets segment bits (behaviour 34 sets 0x800 on reaching her: "met" for a 0x800 segment). */
  signal(bits: number) {
    this.segFlags = (this.segFlags | bits) >>> 0;
  }

  /** Drill mode: her word typed — the dead flag (FUN_004b32f0, word flags 4: a finished word is a hit). */
  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8 | 0x4000000) & ~0x1000) >>> 0;
  }

  update(w: World) {
    // FUN_0047ffc0 in Drill mode: hurt → DAT_00a11130 = 2 (Peek-a-boo's end)
    if (w.drill && this.flags & 0x4000000) w.drillFail = 2;
    // FUN_0047ffc0: dead flag in a fight → the "if hit" script ([0x13]) once; both players FUN_00484b00(−100), which counts nothing
    if (this.flags & 0x4000000 && !this.dying && this.onHit && (w.inFight || w.drill)) {
      this.dying = true;
      this.log.push('killed');
      const s = this.onHit;
      this.onHit = 0;
      this.loops = 0;
      this.timer = -1;
      this.moving = 0;
      this.voiceList = 0;
      this.voiceIn = 0;
      this.run(w, s);
      this.jump = 0;
      if (this.look) this.look = 6;
      w.sound?.(this.deathCry());
    }
    // FUN_004820c0: attackers marked dead leave the list
    for (let i = this.attackers.length - 1; i >= 0; i--) {
      const z = this.attackers[i] as { flags?: number };
      if ((z.flags ?? 0) & 0x4000000) {
        this.attackers.splice(i, 1);
        this.attackersLeft--;
      }
    }
    this.runHook(w); // FUN_0047ffc0: the hook ([0x17]) after the attacker list
    // movement (FUN_00481eb0): turn towards the target, at most 0x100 a frame
    if (this.moving !== 0) {
      const t = this.currentTarget(w), p = this.place.pos;
      const l = this.local([p[0] - t[0], p[1] - t[1], p[2] - t[2]]);
      const h = toAngle(Math.atan2(l[0], l[2]));
      this.place.angles[1] += Math.max(-0x100, Math.min(0x100, h));
    }
    if (this.glide > 0) {
      if (--this.glide === 0) this.place.pos = [...this.glideEnd];
      else for (let k = 0; k < 3; k++) this.place.pos[k]! += this.glideStep[k]!;
    }
    this.rig.pose(this.place);
    if (this.ride) {
      // LAB_004807c0: her task under the ride frame's matrix; once it has its dead flag, out into the world
      const f = this.ride.frame;
      const M = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(identity(), ...f.pos), f.angles[0]), f.angles[2]), f.angles[1]);
      if (this.ride.dead || (this.ride.flags ?? 0) & 0x4000000) {
        const a = this.place.angles;
        const m = rotateYLocal(rotateZLocal(rotateXLocal(translateLocal(M, ...this.place.pos), a[0]), a[2]), a[1]);
        this.place.pos = [m[12]!, m[13]!, m[14]!];
        this.place.angles = anglesXZY(m);
        this.ride = undefined;
        this.rig.pose(this.place);
      } else for (const j of this.rig.joints) if (j) j.matrix = mul(j.matrix, M);
    }
    this.turnHead(w);
    this.items = [...this.rig.draw(), ...this.rig.shadow(this.place.pos, this.flags)];
    const step = this.face(w), base = this.rig.model(2);
    if (step) this.items = this.items.map((d) => (d.model === base ? { ...d, model: base + step } : d));
    // FUN_0047ffc0: op 0x21's voice when its countdown runs out
    if (this.voiceIn !== 0 && --this.voiceIn === 0) {
      w.sound?.(this.voiceId);
      // op 0x22's list: the next pair
      const pe = w.pe, at = this.voiceList;
      if (at && pe) {
        this.voiceId = pe.u32(at);
        this.voiceIn = pe.i32(at + 4);
        this.voiceList = pe.i32(at + 8) === -1 ? 0 : at + 8;
      }
    }
    // FUN_00482370: her held items, handed over when the segment flags hold their mask
    if (w.pe) {
      const h = this.held.step(w, w.pe, this.rig.joints, this.segFlags);
      this.items.push(...h.items);
      this.segFlags = h.segFlags;
    }
    // motion counter by the loop rules (FUN_0047ffc0)
    const r = this.rig, len = w.motions.frames(r.motion);
    if (w.drill && !w.flags[0xf1]) {
      // a drill before its GO: the pose held
    } else if (this.loops < 0) r.counter++;
    else if (this.loops > 0) {
      if (this.frameLimit === 0) {
        if (r.frame < len) r.counter++;
        else if (--this.loops !== 0) r.counter++;
      } else if (r.frame < this.frameLimit) r.counter++;
      else if (this.segFlags & 0x100 && --this.loops !== 0) r.counter = 0;
    }
    if (this.segmentDone(w)) this.run(w, this.advance(w));
    if (!(this.flags & 0x10000)) {
      // FUN_00436f00(4.0) → FUN_004205d0: the aim point +0x100 = joint 1's world position (FUN_00475420; skeletons
      // ≥ 0x15 always joint 1) + 4
      w.active++;
      const j = this.rig.joints[1]?.matrix;
      const h: [number, number, number] = j ? [j[12]!, j[13]!, j[14]!] : this.rig.rootPosition();
      w.aims?.push({ pos: [...this.place.pos], aim: [h[0], h[1] + 4, h[2]], slot: -1 });
    }
    if (this.wordFlags) {
      // FUN_00475420: the box on joint 1 (+0x10c), the aim point its world position (+0x100) 4 higher
      const j = this.rig.joints[1]?.matrix;
      const h: [number, number, number] = j ? [j[12]!, j[13]!, j[14]!] : this.rig.rootPosition();
      this.anchor = transformPoint(w.view, h) as [number, number, number];
      this.worldAnchor = [h[0], h[1] + 4, h[2]];
    }
    // a scene skipped (DAT_00a1112c) and segment flag 0x20000000 clear: it leaves next frame
    if (w.sceneSkipped && !(this.segFlags & 0x20000000) && this.leaving === 0) {
      this.leaving = 1;
      return this.releaseAttackers();
    }
    // leaving (FUN_0047ffc0's end): a countdown from the record's camera cue, once no attacker is left
    if (this.leaving === 0) {
      if (w.camPath === this.exitPath && w.camTime === this.exitTime) this.leaving = Math.max(1, this.exitCount);
      else if (this.segFlags & 0x2000000 && !w.inFight && this.attackersLeft === 0 && !this.visible(w)) {
        // segment flag 0x2000000: gone once off the screen (FUN_0044c210), outside a fight, no attacker left
        this.leaveCount(w);
        this.dead = true;
      }
    } else if (--this.leaving === 0) {
      if (this.attackersLeft !== 0) this.leaving = 1;
      else {
        this.leaveCount(w);
        this.dead = true;
      }
    }
    this.releaseAttackers();
  }

  /** FUN_0047ffc0's end: once she is dead, each attacker loses flag 0x1000000 (no ledge fall) and gets flags2 bit 1. */
  private releaseAttackers() {
    if (!(this.flags & 0x4000000)) return;
    for (const a of this.attackers as { flags?: number; flags2?: number }[]) {
      a.flags = ((a.flags ?? 0) & ~0x1000000) >>> 0;
      if (a.flags2 !== undefined) a.flags2 = (a.flags2 | 1) >>> 0;
    }
  }

  /** FUN_0044c210 at joint 1 (view space), radius @004e5460[skeleton]. */
  private visible(w: World): boolean {
    const j = this.rig.joints[1]?.matrix;
    if (!j) return true;
    const v = transformPoint(w.view, [j[12]!, j[13]!, j[14]!]);
    return onScreen(v, w.pe ? w.pe.f32(0x004e5460 + this.skeleton * 4) : 10, w.projScale);
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
