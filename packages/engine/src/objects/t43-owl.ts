/**
 * Type 0x43 — a big owl (set-up `FUN_00433530`, task `FUN_00433890` → @005a1f7c[state], death `FUN_00435a80`;
 * Stage 2 blocks 5, 14). Record kind → its flight pattern (+0x228), record hp − 1 → its place in the group (+0x22c;
 * with one player kind 0 keeps only hp 1, the others hp ≤ 2). Word flags 0x414 (the word shows after 30 frames), hp 1,
 * radius 1.5; an enemy and an attacker. One owl at a time attacks (DAT_00a3effc).
 * Drawn (`FUN_00435440`, exact): T(pos) · rotY · rotZ · rotX, then
 *   · rotZ(0x4007) · rotY(0xdec8) · rotX(0x3ff9): the body 0xbf6 (0xbf7 dead), 0xbf8 + n (n = frame % 30), its head
 *     T(−0.5781, −0.4205, 0.0036) · rotZ(0x8863 − a) · rotY(0xffc0) · rotX(0xfff2) 0xc2f + |n − 15| (0 dead), and
 *     alive the legs T(1.8173, 0, 0) · rotZ · rotY 0xc28 with 0xc2b / 0xc29 at (0.0897, 0.4358, −0.012) /
 *     (0.0927, 0.4366, −0.012) · rotY(0xc041) · rotX(b + 0xd494 / c + 0x4ee0);
 *   the wings at (±0.3321, −0.0836, −0.0065) · rotZ(0xc000) · rotY(w + 0x3c0) · rotX(0xc000): 0xc2d / 0xc2c,
 *     T(0.6652, 0, 0) · rotZ(0xdb13) 0xbf5 / 0xbf4, T(0.681, 0, 0) 0xc3f / 0xc4f + frame % 15.
 * Flight (states @005a1f7c; every state steers by FUN_00436110: v += ((target − pos) − v) · k · the rank's factor
 * @005ea6e8; the word rank read by FUN_00437c60):
 *   0 (kinds 1, 3) crawling out: the body models count down from 0x2c once its turn (place · 20 frames) is near; then
 *     place 0 waits for the attack to be free and flies the path (3), the others fly to their waiting place (2 → 1);
 *   1 circling there (radius 6.28, ±0x3e0 a frame) for 55 (kind 3: 88) frames, then 3 once nobody attacks;
 *   3 along a quadratic B-spline of four points (@004e51f8, by kind and place), speed at most 1.5; at its end kind 1
 *     attacks straight, kind 2 hovers (place + 1) · 20 frames first;
 *   4 the attack: straight (sub 1) or swinging to the side (sub 2, one turn), until it is within 5 of the eye: the hit;
 *   5 backing off round a half circle, hovering 30 frames, then 4 (sub 2) again.
 * Kind 0 starts attacking, and cannot be shot before camera time 682. With two playing the victim is random and it
 * comes at that player's side (FUN_004357d0).
 * Typed (flag 8): the impact flash, 20 feathers (FUN_00436180), counts − 1, flag 0x1000000 (the dead body); it
 * falls (FUN_00435a80) away from the camera, spinning, off the room's walls and steps, into the water; 120 frames.
 * Kind 3 (its end, a burst at the floor FUN_00436040) is in no record: its fall is not ported.
 */
import { pickVictim, playerCount, victimPlaying } from '../core/two-players.ts';
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { WordOwner } from './wordbox.ts';
import type { ShotTarget } from '../core/shot.ts';
import { ViewFlash, WaterSplash } from './effects.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const sin = (a: number) => Math.sin(a * RAD);
const cos = (a: number) => Math.cos(a * RAD);
const RAD = Math.PI / 32768;
/** __ftol. */
const ftol = Math.trunc;
/** A 16-bit difference, signed. */
const turn = (d: number) => ((d & 0xffff) > 0x8000 ? (d & 0xffff) - 0x10000 : d & 0xffff);
/** @005ea6e8 by word rank. */
const STEP = [0.15, 0.15, 0.15, 0.2, 0.2, 0.25, 0.25, 0.3, 0.3, 0.35, 0.35, 0.4, 0.4, 0.45, 0.45, 0.5];
/** @004e51f8: the paths' control points by kind (1, 2) and place. */
const PATHS: Record<number, Vec3[][]> = {
  1: [
    [[-644, 128, -943], [-646, 103, -930], [-676, 76, -909], [-702, 60, -899]],
    [[-644, 128, -943], [-656, 99, -932], [-666, 79, -919], [-703, 63, -900]],
  ],
  2: [
    [[-1125, -10, -1150], [-1126, -7, -1121], [-1119, 0, -1106], [-1109, 15, -1092]],
    [[-1124, -12, -1150], [-1120, -8, -1124], [-1110, -4, -1109], [-1100, 0, -1090]],
  ],
};
/** DAT_00a3effc per world: the place of the owl attacking, −1 none. */
const attacker = new WeakMap<World, number>();

/** @005a1f00: the two walls of kind 0's stairs (x, z), from the top down. */
const WALLS: [number, number][][] = [
  [[-666.02686, -1090.4563], [-682.09937, -1097.3513], [-695.50812, -1100.8845], [-707.83405, -1099.6738], [-720.60425, -1093.8978]],
  [[-666.06506, -1107.1716], [-677.01935, -1112.084], [-694.1037, -1115.2294], [-710.32269, -1112.7423], [-720.60425, -1106.6577]],
];

const T = (m: Mat4, x: number, y: number, z: number) => translateLocal(m, f32(x), f32(y), f32(z));

export class Owl implements GameObject, WordOwner {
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
  private prev: Vec3;
  private v: Vec3 = [0, 0, 0];
  private pitch: number;
  private yaw: number;
  private roll: number;
  private frame = 0;
  /** +0x224: the state (6 dying); +0x248: the attack's sort. */
  private state = 0;
  private sub = 0;
  /** +0x250: the state's counter; +0x244: the body's frame; +0x220: the wing tips'. */
  private n = 0;
  private body = 0x2c;
  private tips = 0;
  /** +0x1b0 steered to; +0x1c8 / +0x1bc the ends of a straight run; +0x1e0 the middle of a circle. */
  private target: Vec3 = [0, 0, 0];
  private from: Vec3;
  private to: Vec3 = [0, 0, 0];
  private mid: Vec3 = [0, 0, 0];
  /** +0x1f8 on the circle, +0x24c its frames, +0x238 which way round. */
  private orbit = 0;
  private laps = 0;
  private side = 1;
  /** +0x274 / +0x278: along the run, and its speed; +0x29c / +0x2a0: the spline's piece and place in it. */
  private t = 0;
  private dt = 0;
  private piece = 0;
  private u = 0;
  /** +0x1f4 the yaw it came in with; +0x200 / +0x208 / +0x298 the swing's angle, speed and width. */
  private base: number;
  private swing = 0;
  private swingBy = 0;
  private width = 0;
  /** +0x1ec / +0x1f0: beside the eye (two players); +0x121: the victim. */
  private beside: [number, number] = [0, 0];
  private victim = 0;
  /** +0x20c, +0x210, +0x214, +0x218: the legs and head; +0x21c the wings. */
  private legRoll = 0;
  private legYaw = 0;
  private legA = 0;
  private legB = 0;
  private wing = 0;
  /** +0x1fc: the dying one's spin; +0x270 in the water; +0x254 bounced. */
  private spin = -0x300;
  private sunk = false;
  private bounced = false;
  private counted = true;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    this.pos = [...rec.pos!] as Vec3;
    this.home = [...this.pos];
    this.prev = [...this.pos];
    this.from = [...this.pos];
    [this.pitch, this.yaw, this.roll] = rec.angles ?? [0, 0, 0];
    this.kind = rec.kind;
    this.place = rec.hp - 1;
    this.base = this.heading(w.eye[0] - this.pos[0], w.eye[2] - this.pos[2]);
    w.enemies++;
    w.attackers++;
    attacker.set(w, -1);
    if (this.kind === 0) {
      this.state = 4;
      this.base = 0x4000;
      this.sub = 2;
      this.dt = f32((w.rand() % 0x29) * 0.0001 + 0.012);
      attacker.set(w, 0); // (the spawner's byte +0x131f, which nothing sets here)
      this.width = 3;
      this.swingBy = ftol(this.dt * 72817.78125);
      this.victim = pickVictim(w);
    } else if (this.kind === 2) {
      this.state = 3;
      this.base = 0x12fb;
      this.body = (this.place * 10) % 0x1e;
    }
  }

  private uncount(w: World) {
    if (!this.counted) return;
    this.counted = false;
    w.enemies--;
    w.attackers--;
  }

  private heading(x: number, z: number) {
    return (ftol(Math.atan2(x, z) * 10430.378) << 16) >> 16;
  }

  /** FUN_00436110. */
  private steer(w: World, k: number) {
    const step = f32(STEP[w.words?.effectiveRank ?? 0]! * k);
    for (let c = 0; c < 3; c++) this.v[c] = f32((this.target[c]! - this.pos[c]! - this.v[c]!) * step + this.v[c]!);
  }

  private move() {
    for (let c = 0; c < 3; c++) this.pos[c] = f32(this.pos[c]! + this.v[c]!);
  }

  private slow(k: number) {
    for (let c = 0; c < 3; c++) this.v[c] = f32(this.v[c]! * k);
  }

  /** The bobbing with the wings' beat. */
  private bob() {
    return sin(ftol(((this.body + 8) % 0x1e) * 2184.5334));
  }

  private circle(a: number, r: number): Vec3 {
    return [f32(sin(a) * r + this.mid[0]), this.mid[1], f32(cos(a) * r + this.mid[2])];
  }

  private free(w: World) {
    return attacker.get(w) === -1 && w.inFight && playerCount(w) > 0;
  }

  /** The swinging attack begins (the ends of states 3 and 5). */
  private attack(w: World) {
    w.sound?.(0x4a17a9);
    this.state = 4;
    this.sub = 2;
    this.from = [...this.pos];
    this.n = 0;
    this.t = 0;
    this.dt = f32((w.rand() % 0x29) * 0.0001 + 0.012);
    this.swing = this.side > 0 ? 0x8000 : 0;
    attacker.set(w, this.place);
    const far = Math.hypot(this.pos[0] - w.eye[0], this.pos[2] - w.eye[2]);
    this.width = f32(far * 0.125);
    this.swingBy = ftol(this.dt * 72817.78125);
    // FUN_004357d0
    this.beside = [0, 0];
    this.victim = pickVictim(w);
    if (playerCount(w) === 2) {
      const a = w.camYaw + (this.victim ? 0x4000 : 0xc000), r = ftol(far) * f32(1 / 60);
      this.beside = [f32(sin(a) * r), f32(cos(a) * r)];
    }
  }

  /** FUN_00433ce0. */
  private crawlOut(w: World) {
    const n = this.n++, due = this.place * 0x14;
    this.legYaw = n * 0x444;
    if (due - 0xe < n && this.body > 0) this.body--; // (the exe counts on below the first model if nobody plays)
    if (due >= n + 1) return;
    if (this.place > 0) {
      w.sound?.(0x4a17a9);
      this.from = [...this.pos];
      this.state = 2;
      if (this.kind === 1) {
        this.mid = [-640, f32(this.home[1] + 10), -950];
        this.orbit = 0;
        this.laps = 0x37;
      } else {
        this.mid = [-415, 140, -2750];
        this.orbit = 0x8000;
        this.laps = 0x58;
      }
      this.n = this.body = this.legYaw = 0;
      this.to = this.circle(this.orbit - 0x2000, f32(6.28));
    } else if (this.free(w)) {
      this.n = 0;
      this.t = f32(0.1);
      this.state = 3;
      this.from = [...this.pos];
    }
  }

  /** FUN_00433ee0. */
  private circling(w: World) {
    this.pitch -= ftol((0x1000 - this.pitch) * -0.05);
    this.orbit += this.kind === 1 ? 0x3e0 : -0x3e0;
    this.target = this.circle(this.orbit, f32(6.28));
    this.steer(w, f32(0.014));
    this.move();
    this.wing -= ftol(this.wing * f32(0.2));
    if (++this.n > this.laps && this.free(w)) {
      this.from = [...this.pos];
      this.n = this.t = this.piece = this.u = 0;
      this.state = 3;
    }
  }

  /** FUN_00434540. */
  private toPlace(w: World) {
    this.pitch -= ftol((0x1000 - this.pitch) * f32(-0.025));
    this.wing -= ftol((0x3000 - this.wing) * f32(-0.2));
    for (let c = 0; c < 3; c++) this.target[c] = f32((this.to[c]! - this.from[c]!) * this.t + this.from[c]!);
    this.steer(w, f32(0.003));
    this.move();
    this.pos[1] = f32(this.pos[1] + this.bob() * 0.15);
    this.t = Math.min(1, f32(this.t + f32(0.0175)));
    if (Math.hypot(this.to[0] - this.pos[0], this.to[1] - this.pos[1], this.to[2] - this.pos[2]) < 5) {
      this.state = 1;
      this.n = 0;
    }
  }

  /** FUN_00434080. */
  private alongPath(w: World) {
    this.pitch -= ftol((0x3000 - this.pitch) * f32(-0.025));
    if (this.kind !== 2) this.roll = ftol(sin(ftol((this.piece + this.u) * 8192)) * 8192);
    if (this.n === 0) {
      // FUN_00435930 / FUN_00435a30
      const pts = PATHS[this.kind]?.[this.place] ?? PATHS[this.kind]?.[1] ?? PATHS[1]![0]!;
      const u = this.u, a = 1 - u, k = [a * a * 0.5, a * u + 0.5, u * u * 0.5];
      for (let c = 0; c < 3; c++) this.target[c] = f32(k.reduce((s, x, i) => s + x * pts[this.piece + i]![c]!, 0));
      this.steer(w, this.t);
      this.t = Math.min(this.kind === 2 ? 0.15 : 0.2, f32(this.t + f32(0.003)));
      const speed = Math.hypot(...this.v);
      if (speed > 1.5) this.slow(1.5 / speed);
      if (Math.hypot(this.target[0] - this.pos[0], this.target[1] - this.pos[1], this.target[2] - this.pos[2]) < 4) this.u = f32(this.u + f32(0.06));
      if (this.u >= f32(0.99)) {
        this.u = 0;
        if (++this.piece > 1) {
          if (this.kind === 2) this.n = 1;
          else {
            this.from = [...this.pos];
            attacker.set(w, this.place);
            this.state = 4;
            this.sub = 1;
            this.n = this.t = this.dt = this.legYaw = 0;
            this.beside = [0, 0];
            this.victim = pickVictim(w);
          }
        }
      }
    }
    this.move();
    if (this.n <= 0) return;
    this.slow(f32(0.9));
    this.pos[1] = f32(this.pos[1] + this.bob() * 0.5);
    this.n += this.piece === 0 ? -1 : 1;
    if ((this.place + 1) * 0x14 < this.n) this.attack(w);
  }

  /** FUN_00434750. */
  private attacking(w: World) {
    const p = this.pos, e = w.eye;
    const aim: Vec3 = [e[0] + this.beside[0], e[1], e[2] + this.beside[1]];
    if (this.sub === 1) {
      for (let c = 0; c < 3; c++) this.target[c] = f32((aim[c]! - this.from[c]!) * this.t + this.from[c]!);
      this.steer(w, f32(this.t * f32(0.03)));
      this.t = f32(this.dt + this.t);
      this.dt = f32(this.dt + f32(0.005));
      if (this.t > 1) this.t = 1;
      this.move();
      this.roll -= ftol(this.roll * f32(0.03));
    } else {
      const off = transformPoint(rotateYLocal(identity(), this.base), [sin(this.swing), 0, 0]);
      this.swing += this.swingBy;
      p[0] = f32((aim[0] - this.from[0]) * this.t + this.from[0] + off[0]! * this.width);
      p[2] = f32((aim[2] - this.from[2]) * this.t + this.from[2] + off[2]! * this.width);
      p[1] = f32((e[1] - p[1]) * (this.kind === 2 || this.kind === 0 ? 0.04 : 0.025) + p[1] + this.bob() * 0.2);
      this.t = f32(this.dt + this.t);
      this.roll -= ftol((this.roll - ftol(sin(this.swing + 0x4000) * 4096)) / 4);
    }
    this.pitch -= ftol((0x1e00 - this.pitch) * f32(-0.05));
    this.legRoll -= ftol((this.legRoll + 0x1000) * f32(0.05));
    this.legA -= ftol((this.legA + 0x2800) * f32(0.1));
    this.legB -= ftol((0x2800 - this.legB) * f32(-0.1));
    this.wing -= ftol((0x3000 - this.wing) * f32(-0.2));
    this.tips++;
    if (Math.hypot(p[0] - e[0], p[1] - e[1], p[2] - e[2]) >= 5) return;
    if (victimPlaying(w, this.victim)) w.hitPlayer(this.victim, 1, 9);
    this.state = 5;
    this.slow(this.kind === 1 && this.sub === 1 ? f32(0.1) : 0.5);
    this.side = w.rand() & 1 ? -1 : 1;
    const right = this.side > 0;
    let r = 15, up = 0, a = 0;
    if (this.kind === 0) [a, up] = [right ? 0 : -0xf00, this.place * 7];
    else if (this.kind === 1) {
      a = (right ? 0 : -0xc00) + (right ? 1 : -1) * (w.rand() % 0x401);
      up = this.place * 1.5 + (w.rand() % 3) + 2;
    } else if (this.kind === 2) [r, a, up] = [12, right ? 0 : 0x800, this.place * 1.2];
    else [a, up] = [right ? 0 : -0x800, this.place * 1.2];
    a += this.base + 0x8000;
    this.mid = [f32(sin(a) * r + p[0]), f32(up + p[1]), f32(cos(a) * r + p[2])];
    this.orbit = right ? 0 : 0xffff;
    feathers(w, 8, p);
    this.from = [...p];
    this.n = this.t = this.sub = this.roll = 0;
    this.dt = f32((w.rand() % 0x15) * 0.0001 + 0.004);
    attacker.set(w, -1);
  }

  /** FUN_00434eb0. */
  private backOff(w: World) {
    const p = this.pos;
    const round = this.n === 0;
    if (round) this.orbit += this.side * 0x1f0;
    const [r, phase] = ([[5, 0x4000], [7, 0xe000], [6, 0x2000], [8, 0x1800]] as const)[this.kind] ?? [5, 0x4000];
    this.target = this.circle(this.orbit + phase, r);
    this.steer(w, this.dt);
    this.move();
    const bob = this.bob();
    p[1] = f32(p[1] + bob * 0.25);
    this.wing += ftol(bob * -2048);
    if (round) {
      const a = ftol(Math.atan2(-(p[1] - this.prev[1]), Math.hypot(p[0] - this.prev[0], p[2] - this.prev[2])) * -10430.378);
      this.pitch = Math.max(0, this.pitch + ftol(turn(-this.pitch - a) / 8));
    }
    this.legRoll -= ftol(this.legRoll * f32(0.01));
    if (round) this.roll = ftol(sin(ftol(this.orbit * f32(0.94117647))) * 8192 * -this.side);
    else this.roll -= ftol(this.roll * f32(0.025));
    this.wing -= ftol(this.wing * f32(0.2));
    if (round && (this.side > 0 ? this.orbit > 0x8800 : this.orbit < 0x7800)) this.n = 1;
    if (this.n === 0) return;
    this.slow(f32(0.9));
    if (++this.n > 0x1e && this.body === 0x12) {
      this.attack(w);
      if (this.kind !== 0) this.slow(0.75);
    }
  }

  private splash(w: World, y: number, pitch: number, yaw: number) {
    w.sound?.(w.stage === 1 ? 0x118a9 : 0x119a9); // FUN_004364d0
    w.addObject?.(new WaterSplash([this.pos[0], f32(y), this.pos[2]], yaw, 0.75, pitch, 0x27));
    this.sunk = true;
  }

  /** FUN_00435a80. */
  private fall(w: World) {
    const p = this.pos, v = this.v;
    if (this.sunk) p[1] = f32(p[1] - f32(0.03));
    else {
      v[1] = f32(v[1] - f32(0.020415));
      this.move();
      this.pitch += this.spin;
      this.spin = ftol(this.spin * f32(0.95));
      const [x, y, z] = p;
      if (this.kind === 0) {
        if (x > f32(-720.60425))
          WALLS.forEach((wall, i) => {
            let k = 0;
            while (k < 3 && x < wall[k + 1]![0]) k++;
            const [ax, az] = wall[k]!, [bx, bz] = wall[k + 1]!;
            const out = (ax - x) * (bz - az) - (az - z) * (bx - ax);
            if (i === 0 ? out > 0 : out < 0) v[2] = -v[2];
          });
        if (x < -739) {
          p[0] = -739;
          v[0] = v[2] = 0;
          this.spin += 0x600;
        }
        if (y >= f32(35.91906)) {
          let step = 0; // (the stairs: 6 long, 1 high)
          if (p[0] < -671) do step--; while (step > -12 && p[0] < step * 6 - 671);
          if (y <= step + 45) {
            p[1] = step + 45;
            w.sound?.(0x1e16a9);
            this.spin -= 0x400;
            this.v = [f32(v[0] * 0.8), f32(v[1] * -0.4), f32(v[2] * 0.8)];
          }
        } else {
          p[1] = f32(35.91906);
          this.splash(w, 35.93906, 0, this.yaw);
          w.sound?.(0x1e16a9);
        }
      } else if (this.kind === 1) {
        if ((-630.6 - x) * -15.5 - (-923.8 - z) * -34.9 <= 0) {
          if (y * f32(0.979029) + z * f32(0.203721) + f32(140.16870) <= 0) {
            this.splash(w, y - 1, 0x1000, 0xdc00);
            w.sound?.(0x1e16a9);
          }
        } else if (y < f32(49.16)) this.splash(w, 49.3, 0, 0xdc00);
      } else if (this.kind === 2) {
        if (x > -1136 && x < -1113 && z > -1121 && z < f32(-1098.7)) {
          let k = 0;
          while (k < 8 && z < -1098.7 - (k + 1) * 3.7666) k++;
          const floor = k * 3.5 - 33;
          if (y < floor) {
            p[1] = floor;
            v[1] = f32(v[1] * -0.5);
            if (!this.bounced) {
              this.bounced = true;
              v[0] = f32(v[0] * -0.5);
              v[2] = f32(v[2] * -0.5);
              w.sound?.(0x1e16a9);
              this.spin += 0x600;
            }
          }
        }
        if (p[1] <= -36) {
          p[1] = -36;
          this.splash(w, -35.98, 0, this.yaw);
          w.sound?.(0x1e16a9);
        }
      }
    }
    if (++this.n > 0x78) {
      this.dead = true;
      this.items = [];
    } else this.pose(w);
  }

  update(w: World) {
    if (++this.frame === 0x1e) this.wordFlags &= ~0x400;
    if (this.state === 6) return this.fall(w);
    if (this.flags & 8 && (this.kind !== 0 || w.camTime >= 682)) {
      if (this.anchor) w.addObject?.(new ViewFlash(this.anchor));
      w.sound?.(w.rand() & 1 ? 0x4117a9 : 0x4217a9);
      if (this.state === 4) attacker.set(w, -1);
      this.uncount(w);
      this.flags = (this.flags | 0x1000000 | 0x10000) >>> 0;
      this.wordFlags |= 0x400;
      this.anchor = undefined;
      this.state = 6;
      this.n = 0;
      const a = w.camYaw + 0x8000;
      this.v[0] = f32(sin(a) + this.v[0] * f32(0.4));
      this.v[2] = f32(cos(a) + this.v[2] * f32(0.4));
      feathers(w, 0x28, this.pos);
    } else if (this.state === 0) this.crawlOut(w);
    else {
      this.body = (this.body + 1) % 0x1e;
      if (this.state === 1) this.circling(w);
      else if (this.state === 2) this.toPlace(w);
      else if (this.state === 3) this.alongPath(w);
      else if (this.state === 4) this.attacking(w);
      else this.backOff(w);
    }
    if (this.state !== 0) {
      const p = this.pos, st = this.state;
      const atEye = st === 4 || (st === 3 && (this.kind !== 2 || this.n > 0)) || (st === 5 && this.n > 0);
      const want = atEye ? this.heading(w.eye[0] - p[0], w.eye[2] - p[2]) : this.heading(p[0] - this.prev[0], p[2] - this.prev[2]);
      this.yaw &= 0xffff;
      this.yaw += ftol(turn(want - this.yaw) / (st === 1 ? 4 : 10));
    }
    this.pose(w);
    this.prev = [...this.pos];
  }

  private pose(w: World) {
    const p = this.pos, dead = this.state === 6, n = (w.animFrame ?? w.frame) % 30;
    const m0 = rotateXLocal(rotateZLocal(rotateYLocal(translateLocal(identity(), ...p), this.yaw), this.roll), this.pitch);
    const items: DrawItem[] = [];
    const m1 = rotateXLocal(rotateYLocal(rotateZLocal(m0, 0x4007), 0xdec8), 0x3ff9);
    items.push({ model: dead ? 0xbf7 : 0xbf6, world: m1 }, { model: 0xbf8 + this.body, world: m1 });
    const head = rotateXLocal(rotateYLocal(rotateZLocal(T(m1, -0.5781, -0.4205, 0.0036), 0x8863 - ftol(sin(this.legB) * -2500)), 0xffc0), 0xfff2);
    items.push({ model: 0xc2f + (dead ? 0 : n > 0xe ? 0x1e - n : n), world: head });
    if (!dead) {
      const legs = rotateYLocal(rotateZLocal(T(m1, 1.8173, 0, 0), this.legRoll), this.legYaw);
      items.push({ model: 0xc28, world: legs });
      items.push({ model: 0xc2b, world: rotateXLocal(rotateYLocal(T(legs, 0.0897, 0.4358, -0.012), 0xc041), this.legA + 0xd494) });
      items.push({ model: 0xc29, world: rotateXLocal(rotateYLocal(T(legs, 0.0927, 0.4366, -0.012), 0xc041), this.legB + 0x4ee0) });
    }
    for (const [x, a, b, c] of [[0.3321, 0xc2d, 0xbf5, 0xc3f], [-0.3321, 0xc2c, 0xbf4, 0xc4f]] as const) {
      const wing = rotateXLocal(rotateYLocal(rotateZLocal(T(m0, x, -0.0836, -0.0065), 0xc000), this.wing + 0x3c0), 0xc000);
      items.push({ model: a, world: wing });
      const tip = rotateZLocal(T(wing, 0.6652, 0, 0), 0xdb13);
      items.push({ model: b, world: tip });
      items.push({ model: c + (this.tips % 15), world: T(tip, 0.681, 0, 0) });
    }
    this.items = items;
    if (!dead) {
      this.worldAnchor = [...p];
      this.anchor = transformPoint(w.view, p) as Vec3;
      // FUN_004205d0: what the fight camera looks at (+0x100: circling, over the middle of the circle)
      w.aims?.push({ pos: [...p], aim: this.state === 1 ? [this.mid[0], f32(this.mid[1] + 4), this.mid[2]] : [...p], slot: this.victim });
    }
  }

  shotTargets(): ShotTarget[] {
    return this.state !== 6 && this.anchor && !this.dead ? [{ view: this.anchor, radius: 1.5, obj: this }] : [];
  }

  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_00436180: n / 2 feathers burst from `at`. */
function feathers(w: World, n: number, at: Vec3) {
  for (let k = n >> 1; k > 0; k--) w.addObject?.(new Feather(at, w));
}

/** FUN_00436300: a feather (0xc27, scale 0.15) rocking down, nine swings. */
export class Feather implements GameObject {
  dead?: boolean;
  private readonly pos: Vec3;
  private to: [number, number];
  private y: number;
  private rise: number;
  private by: number;
  private sway: number;
  private readonly yaw: number;
  private a = 0;
  private swings = 0;
  private items: DrawItem[] = [];

  constructor(at: Vec3, w: World) {
    this.pos = at.map((x) => f32((w.rand() % 0xb) * 0.1 + x - 0.5)) as Vec3;
    this.y = this.pos[1];
    this.to = this.next(w);
    this.rise = f32((w.rand() & 3) * 0.001 - 0.02 - 0.0015);
    this.by = (w.rand() % 0x201) + 0x200;
    this.sway = (w.rand() % 0x801) + 0x2800;
    this.yaw = w.rand() & 0xffff;
  }

  private next(w: World): [number, number] {
    const x = f32((w.rand() % 0x3d) * 0.1 + this.pos[0] - 3);
    return [x, f32((w.rand() % 0x3d) * 0.1 + this.pos[2] - 3)];
  }

  update(w: World) {
    const p = this.pos, s = sin(this.a);
    p[0] = f32((this.to[0] - p[0]) / ftol(0x8000 / this.by) + p[0]);
    p[2] = f32((this.to[1] - p[2]) * 0.03125 + p[2]);
    p[1] = f32(this.y - s * 0.5);
    this.y = f32(this.y + this.rise);
    const roll = (this.sway >> 1) - ftol(s * this.sway);
    this.a += this.by;
    if (this.a > 0x7fff) {
      if (++this.swings > 8) {
        this.dead = true;
        this.items = [];
        return;
      }
      this.a = 0;
      const x = f32((w.rand() % 0x3d) * 0.1 + p[0] - 3);
      this.y = p[1];
      this.to = [x, f32((w.rand() % 0x3d) * 0.1 + p[2] - 3)];
      this.rise = f32((w.rand() % 7) * 0.001 - 0.02 - 0.0015);
      this.by = (w.rand() % 0x401) + 0x100;
      this.sway = (w.rand() % 0xc01) + 0x2400;
    }
    const m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...p), roll), this.yaw), 0x4000);
    this.items = [{ model: 0xc27, world: scaleLocal(m, f32(0.15), f32(0.15), f32(0.15)) }];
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
  return new Owl(rec, w);
}
