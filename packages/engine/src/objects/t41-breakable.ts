/**
 * Placed prop kind 4 — a breakable box / barrel (type 0x41: `FUN_00454d10` → set-up `FUN_00456070`, task
 * `FUN_004590c0`). Stage 1 places 21 of them (blocks 1–4, 6–8, 10).
 *
 * Set-up: position, yaw (record angle y), sub-type = record angle z (+0x298) into @005b5b10 (12 bytes: prop type,
 * break motion, sound, radius, anchor height): 2 / 3 / 8 / 9 draw a fixed model when intact (0x185d / 0x1a9c /
 * 0x185e / 0x185f), the others the prop skeleton at frame 0. The record's skeleton byte is the item (+0x1a0 /
 * +0x19a; objects/items.ts) — only a box with an item gets a word box (word flags @005b5410[4] = 0x400018: a
 * scenery box, shown while event op 0x66 allows it and the box is on screen, FUN_004b3c30). Record hp = lifetime
 * in script changes (+0x11c; +0x19d starts at −1: FUN_00454a20).
 * Task: removed when its lifetime is over, or (Stage 1) at camera path 0x39 time 0x14a / path 0x3f time 0x96.
 * The word typed (flag 8): the break — its item counter counts down (the item may come out), and the break motion
 * plays (frame +0x334 from 1); at its end a box with an item goes, one without stays as debris (last frame).
 * Draw: translate(pos), rotY(yaw); intact fixed model (+0.8 up unless 0x1a9c) or the prop skeleton; the round
 * shadow 0x110d (sub-types 0, 3, 6, 7, 10, 11: scale 10) / 0x110e (4, 5: scale 8) at the default floor + 0.2.
 * The word box anchor: the view position of (x, y + height, z) while intact.
 * The break also bursts (FUN_00459600, effects.ts HitBurst). Not ported: the shake (+0x2c8, never set for
 * these), statistics, game modes other than 0.
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, transformPoint, poseProp, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { boxBroken, itemState, outlived, setUpItem, type LifeTime } from './items.ts';
import { PropDebris, hitBurst } from './effects.ts';
import { anglesFromMatrix } from '../core/angles.ts';
import type { WordOwner } from './wordbox.ts';
import type { ShotTarget } from '../core/shot.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** @005b5b10[sub-type]. */
function subType(pe: PeImage, sub: number) {
  const e = 0x005b5b10 + sub * 12;
  return { type: pe.i16(e), motion: pe.i16(e + 2), radius: pe.i16(e + 8), height: pe.i16(e + 10) };
}

/** Intact models by sub-type (FUN_00456070), −1 = the prop skeleton. */
const INTACT: Record<number, number> = { 2: 0x185d, 3: 0x1a9c, 8: 0x185e, 9: 0x185f };

export class Breakable implements GameObject, WordOwner {
  /** FUN_004590c0 draws by FUN_004883c0 while the second light set is on. */
  readonly secondLight = true;
  dead?: boolean;
  wordFlags = 0;
  /** +0x11c: the lifetime (0 once the word is typed). */
  hp: number;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  readonly pos: Vec3;
  readonly yaw: number;
  readonly sub: number;
  /** +0x19a: the item group. */
  readonly group: number;
  /** +0x334: break frame (0 = intact). */
  frame = 0;
  private prevFrame = 0;
  private readonly model: number;
  private readonly spec: ReturnType<typeof subType>;
  private readonly life: LifeTime;
  private readonly pe: PeImage;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World, pe: PeImage) {
    this.pe = pe;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    const ang = rec.angles ?? [0, 0, 0];
    this.yaw = ang[1];
    this.sub = (ang[2] << 16) >> 16;
    this.spec = subType(pe, this.sub);
    this.model = INTACT[this.sub] ?? -1;
    const item = rec.skeleton;
    const words = pe.u32(0x005b5410 + 4 * 4);
    if (words !== 0 && item !== 0) this.wordFlags = words; // typing modes (DAT_00a3b858 5 / 6 / 9) assumed
    this.hp = rec.hp;
    this.life = { hp: rec.hp, scene: w.scene ?? 0, count: -1 };
    // the item counter (FUN_00456070: item 0x10 → a random item, counter 1)
    this.group = item > 0 ? setUpItem(w, pe, item, ang[0]) : 0;
    // Original mode (FUN_00456070): sub-type 0xb shows its item's model (@00597ad4[item]) instead of a box
    if (w.gameMode === 1 && this.sub === 0xb && item > 0) this.itemModel = pe.u16(0x00597ad4 + item * 4) & 0x7fff;
  }

  /** Original mode's sub-type 0xb: the item model drawn instead (FUN_004590c0). */
  private itemModel?: number;

  update(w: World) {
    this.life.hp = this.hp;
    if (outlived(w, this.life)) return this.remove();
    if ((w.camPath === 0x39 && w.camTime === 0x14a) || (w.camPath === 0x3f && w.camTime === 0x96)) return this.remove();
    if (this.frame === 0 && this.flags & 8) {
      this.frame = 1;
      hitBurst(w, this.flags, this.pos, 1.5); // FUN_00459600(obj, …, 1.5)
      this.flags &= ~8;
      w.sound?.(this.pe.u32(0x005b5b14 + this.sub * 12)); // FUN_004590c0: @005b5b10[sub] +4, the break
      const out = boxBroken(w, this.pe, this.group, this.pos, { hp: this.hp, scene: this.life.scene, count: this.life.count }, this.flags);
      // FUN_004590c0: in Original mode a sub-type 0xb goes once its item is out
      if (out && this.itemModel !== undefined) return this.remove();
    }
    this.flags = (this.flags & 0xfffffff1) >>> 0;
    const frames = w.motions.frames(this.spec.motion);
    if (this.frame > 0 && ++this.frame > frames - 2) {
      if (this.group === 0 || this.group === 4) this.frame = frames - 2;
      else return this.remove();
    }
    this.pose(w);
  }

  private remove() {
    this.dead = true;
    this.items = [];
  }

  private pose(w: World) {
    const [x, y, z] = this.pos;
    this.items = [];
    if (this.itemModel !== undefined) {
      // at (x, y + @005b6dc0[group · 3], z) × @005b6dbc[group · 3]
      const e = 0x005b6dbc + this.group * 12, k = this.pe.f32(e);
      this.items.push({ model: this.itemModel, world: scaleLocal(translateLocal(identity(), x, f32(this.pe.f32(e + 4) + y), z), k, k, k) });
      if (this.frame === 0) {
        const a: Vec3 = [x, f32(this.spec.height + y), z];
        this.worldAnchor = a;
        this.anchor = transformPoint(w.view, a) as Vec3;
      }
      return;
    }
    const base = rotateYLocal(translateLocal(identity(), x, y, z), this.yaw);
    const m = w.motions.prop?.(this.spec.motion, this.spec.type);
    if (m) {
      // (&DAT_00a11d64)[motion] == 2: the prop motion is loaded
      if (this.frame === 0 && this.model !== -1) {
        const at = this.model !== 0x1a9c ? translateLocal(base, 0, f32(0.8), 0) : base;
        this.items.push({ model: this.model, world: at });
      } else {
        // FUN_00454650 → FUN_00454680: the frame wraps (≥ frames − 1 → 0, < 0 → frames − 2)
        const f = m.wrapFrame(this.frame);
        for (const n of poseProp(m, f, base, this.prevFrame, () => w.rand())) if (n.node.model > 0) this.items.push({ model: n.node.model, world: n.matrix });
        this.prevFrame = f;
      }
    }
    const shadow = [0, 3, 6, 7, 10, 11].includes(this.sub) ? { model: 0x110d, s: 10 } : this.sub === 4 || this.sub === 5 ? { model: 0x110e, s: 8 } : undefined;
    if (shadow) {
      const fy = f32((w.defaultFloor ?? 0) + f32(0.2));
      this.items.push({ model: shadow.model, world: scaleLocal(translateLocal(identity(), x, fy, z), shadow.s, 1, shadow.s) });
    }
    if (this.frame === 0) {
      const a: Vec3 = [x, f32(this.spec.height + y), z];
      this.worldAnchor = a;
      this.anchor = transformPoint(w.view, a) as Vec3;
    }
  }

  /** FUN_004b32f0 for word flags 0x400018 (flag 8): the hit and dead flags, hp 0. */
  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  /** FUN_0040f8c0 while intact: the anchor, radius +0x124 (@005b5b10 radius) — a shot breaks a box without a word. */
  shotTargets(): ShotTarget[] {
    return this.frame === 0 && this.anchor && !this.dead ? [{ view: this.anchor, radius: this.spec.radius, obj: this }] : [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Hull points (i16 ×3, ×0.001) of the drum's pieces (@005b6608, 0x37 points). */
function hull(pe: PeImage, at: number, n: number): Vec3[] {
  return Array.from({ length: n }, (_, i) => [0, 2, 4].map((k) => f32(pe.i16(at + i * 6 + k) * f32(0.001))) as Vec3);
}

/** rotZ(z)·rotY(y)·rotX(x) after `m` (FUN_004c2450, FUN_004c2360, FUN_004c2270). */
const rotZYX = (m: ReturnType<typeof identity>, a: Vec3) => rotateXLocal(rotateYLocal(rotateZLocal(m, a[2]), a[1]), a[0]);

/** Integer division by 32 toward zero (`(x + (x >> 31 & 0x1f)) >> 5`). */
const div32 = (x: number) => ((x + ((x >> 31) & 0x1f)) >> 5);

/**
 * Placed prop kind 34 — an oil drum (set-up `FUN_00454d30` case 0x22, task `FUN_0045d3b0`; Stage 1 block 4).
 * Model 0xa81 (dolam #0), hp 2, lifetime = record hp (+0x19f), its floor +0x2e8 = y − 7.35; item as kind 4
 * (word flags @005b5410[34] = 0x400018). Drawn: translate(pos), rotZ, rotY(yaw), rotX (record angles); the word
 * box anchor is its origin. The word typed: two pieces (0xa86, `FUN_0045d990`), the item counter, then it goes.
 */
export class OilDrum implements GameObject, WordOwner {
  /** FUN_0045d3b0 draws by FUN_004883c0 while the second light set is on. */
  readonly secondLight = true;
  dead?: boolean;
  wordFlags = 0;
  hp = 2;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  readonly pos: Vec3;
  readonly angles: Vec3;
  readonly group: number;
  private readonly floor: number;
  private readonly life: LifeTime;
  private readonly pe: PeImage;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World, pe: PeImage) {
    this.pe = pe;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.angles = [...(rec.angles ?? [0, 0, 0])] as Vec3;
    const item = rec.skeleton;
    const words = pe.u32(0x005b5410 + 34 * 4);
    if (words !== 0 && item !== 0) this.wordFlags = words;
    this.floor = f32(this.pos[1] - f32(7.35));
    this.life = { hp: (rec.hp << 24) >> 24, scene: w.scene ?? 0, count: 0 };
    this.group = item > 0 ? setUpItem(w, pe, item, this.angles[0]) : 0;
  }

  update(w: World) {
    if (outlived(w, this.life)) return this.remove();
    if (w.camPath === 0x3f && w.camTime === 0x96) return this.remove();
    if (this.flags & 8) {
      w.sound?.(w.rand() & 1 ? 0x1616a9 : 0x1716a9); // FUN_0045d3b0: the burst by rand & 1 (before the pieces)
      for (let i = 0, side = 1; side > -3; i++, side -= 2) w.addObject?.(new DrumPiece(w, this.pe, this, i, side));
      boxBroken(w, this.pe, this.group, [this.pos[0], this.floor, this.pos[2]], { ...this.life }, this.flags);
      return this.remove();
    }
    this.flags &= ~6;
    this.items = [{ model: 0xa81, world: rotZYX(translateLocal(identity(), ...this.pos), this.angles) }];
    if (this.hp > 0) {
      this.worldAnchor = [...this.pos];
      this.anchor = transformPoint(w.view, this.pos) as Vec3;
    }
  }

  get floorY() {
    return this.floor;
  }

  private remove() {
    this.dead = true;
    this.items = [];
  }

  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  /** FUN_0040f8c0 while hp > 0: its origin, radius 8. */
  shotTargets(): ShotTarget[] {
    return this.hp > 0 && this.anchor && !this.dead ? [{ view: this.anchor, radius: 8, obj: this }] : [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * A piece of the drum (`FUN_0045d990`, model 0xa86): flies (gravity 0.05444, spin x springing back, spin z),
 * lands when a hull point goes below its floor − 0.1 while falling (state 2), then rocks about the lowest hull
 * point until still; it blinks after 0x96 frames and goes after 0xb4.
 */
class DrumPiece implements GameObject {
  dead?: boolean;
  private t = 0;
  private state = 1;
  private pos: Vec3;
  private vel: Vec3;
  private ang: Vec3;
  private spinX: number;
  private spinZ: number;
  private pivot: Vec3 = [0, 0, 0];
  private contact = 0;
  private readonly floor: number;
  private readonly hull: Vec3[];
  private items: DrawItem[] = [];

  constructor(w: World, pe: PeImage, drum: OilDrum, i: number, side: number) {
    this.hull = hull(pe, 0x005b6608, 0x37);
    this.floor = drum.floorY;
    this.pos = [drum.pos[0], f32(i + i + this.floor), drum.pos[2]];
    const vx = f32(f32(f32((w.rand() % 11) * f32(0.01)) + f32(0.1)) * side);
    const vy = f32(f32(i * f32(0.5)) + f32((w.rand() % 21) * f32(0.01)) + f32(1.5));
    const vz = f32(f32(f32((w.rand() % 11) * f32(0.01)) + f32(0.1)) * side);
    this.vel = [vx, vy, vz];
    this.ang = [side > 0 ? 0x4000 : -0x4000, drum.angles[1], 0];
    this.spinX = (w.rand() % 0x101) - 0x80;
    this.spinZ = -0x40 - (w.rand() % 0x41);
  }

  update(w: World) {
    if (this.t++ > 0xb4) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (this.state === 1) {
      this.vel[1] = f32(this.vel[1] - f32(0.05444));
      this.spinX -= div32(this.ang[0] + this.spinX);
      this.pos[0] = f32(this.vel[0] + this.pos[0]);
      this.pos[1] = f32(this.vel[1] + this.pos[1]);
      this.ang[0] += this.spinX;
      this.ang[2] += this.spinZ;
      this.pos[2] = f32(this.vel[2] + this.pos[2]);
      if (this.collide(w) && this.vel[1] < 0) {
        this.state = 2;
        this.spinX = -this.spinX;
        w.sound?.(w.rand() & 1 ? 0x1816a9 : 0x1916a9); // FUN_0045d990: it lands
      }
    } else {
      this.spinX -= div32(this.ang[0] + this.spinX);
      this.ang[0] += this.spinX;
      this.spinZ -= div32(this.ang[2] + this.spinZ);
      this.ang[2] += this.spinZ;
      this.collide(w);
    }
    this.items = [];
    if (this.state === 2) {
      if (this.t - 1 > 0x96 && (this.t - 1) & 1) return; // blinking
      const p = this.hull[this.contact]!;
      const m = translateLocal(rotZYX(translateLocal(identity(), ...this.pivot), this.ang), -p[0], -p[1], -p[2]);
      this.items.push({ model: 0xa86, world: m });
    } else this.items.push({ model: 0xa86, world: rotZYX(translateLocal(identity(), ...this.pos), this.ang) });
  }

  /** FUN_0045dcd0: hull points against the floor; in state 2 the piece rests on its contact point. */
  private collide(w: World): boolean {
    const R = rotZYX(identity(), this.ang);
    let hit = false, best = 10000;
    this.hull.forEach((p, i) => {
      const q = transformPoint(R, p);
      if (f32(q[1] + this.pos[1]) >= f32(this.floor - f32(0.1))) return;
      hit = true;
      if (this.state === 1) {
        this.contact = i;
        this.pivot = [f32(q[0] + this.pos[0]), w.defaultFloor ?? 0, f32(q[2] + this.pos[2])];
      } else if (i !== this.contact && q[1] < best) {
        best = q[1];
        this.contact = i;
        this.pivot = [f32(q[0] + this.pos[0]), this.floor, f32(q[2] + this.pos[2])];
      }
    });
    if (this.state === 2) {
      const p = this.hull[this.contact]!;
      const m = translateLocal(rotZYX(translateLocal(identity(), ...this.pivot), this.ang), -p[0], -p[1], -p[2]);
      this.pos = [m[12]!, m[13]!, m[14]!];
    }
    return hit;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * Placed prop kind 0 — a stack of barrels (set-up `FUN_00455ca0`, task `FUN_00457860`; Stage 1 block 3, stack 0).
 * The record hp picks the stack @005b5a48 (10-byte entries: i16 x, z ·0.1, item, ?, level, supports n, indices),
 * count @005b5a6c; the record's skeleton byte is the lifetime (+0x19f). Each barrel: model 0x1a9c, hp 2, radius 5,
 * y = default floor − 0.1 + level · 7.54, a random yaw; stack 0's barrel 3 falls one fixed way (flag 0x1000000, yaw
 * 0, spin −0x80 − rand % 129). Items as kind 4 (a barrel with one gets a word box).
 * States (+0x198): 0 standing — a barrel above loses a support (gone or falling) → 1: up 3.77, spin about x
 * ±(rand % 129 + 128), sliding along its yaw (or opposite) at rand % 11 · 0.01 + 0.1, target lying angle ±0x4000;
 * 1 falling (gravity 0.01361) until a hull point (@005b554c, 96 · 0.001, y − 3.77) is below the floor − 0.1 → 2;
 * 2 rolling onto its side about the lowest hull point (spin += (target − angle − spin) / 16; angle += spin / 8 while
 * |spin| > 0x20); 3 broken. Typed / shot (flag 8): a bottom barrel plays the prop break (type 0, motion 0x200) for
 * 0x48 frames (`FUN_00458620`), any other bursts into 15 pieces (`FUN_00458290` → `FUN_004584d0`, 0x48 frames,
 * bouncing on the floor + 1 at ×−0.8) and is gone. Shadow 0x110d ×10 under bottom / moving barrels.
 * Stack 7 stands 14.9 below y 0 instead, its barrel 5 falling one way too (yaw 0x8000). Stack 4 is not shot: it goes
 * all at once with flag 0x65 (its falls would be at yaw 0x3000 / 0x5000 / 0x4000, no spin). In Stage 2 block 17 the
 * shot counts only once flag 0x28 is set, and flag 0x77 removes any stack. (The shake +0x2c8 and the hover over another
 * barrel read fields nothing sets for a barrel.)
 */
export class StackedBarrel implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 0;
  hp = 2;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  state = 0;
  pos: Vec3;
  readonly level: number;
  readonly group: number;
  private yaw: number;
  private ax = 0;
  private spin = 0;
  private lie = 0;
  private vel: Vec3 = [0, 0, 0];
  private pivot: Vec3 = [0, 0, 0];
  private contact = 0;
  private breakFrame = -1;
  /** Flag 0x1000000: the yaw (+0x206) it falls at; undefined: its own. */
  private readonly fallYaw?: number;
  private readonly stack: number;
  private readonly supports: number[];
  private readonly life: LifeTime;
  private readonly hull: Vec3[];
  private readonly pe: PeImage;
  private items: DrawItem[] = [];

  readonly slots: (StackedBarrel | undefined)[];
  readonly index: number;

  constructor(w: World, pe: PeImage, slots: (StackedBarrel | undefined)[], index: number, entry: number, stack: number, lifetime: number, group: number) {
    this.pe = pe;
    this.slots = slots;
    this.index = index;
    const i8 = (a: number) => (pe.u8(a) << 24) >> 24;
    this.level = i8(entry + 6);
    this.supports = Array.from({ length: Math.max(0, i8(entry + 7)) }, (_, k) => i8(entry + 8 + k));
    this.pos = [f32(pe.i16(entry) * f32(0.1)), f32(f32((w.defaultFloor ?? 0) - f32(0.1)) + f32(this.level * f32(7.5402960777282715))), f32(pe.i16(entry + 2) * f32(0.1))];
    const item = i8(entry + 4);
    const words = pe.u32(0x005b5410);
    if (words !== 0 && item !== 0) this.wordFlags = words;
    const r = w.rand() & 0xffff;
    this.yaw = (r << 16) >> 16;
    this.stack = stack;
    if (stack === 7) this.pos[1] = f32(f32(this.level * f32(7.5402960777282715)) - 14.9);
    if (stack === 4) this.fallYaw = [this.yaw, this.yaw, 0x3000, 0x5000, 0x4000][index] ?? this.yaw;
    if ((stack === 0 && index === 3) || (stack === 7 && index === 5)) {
      this.fallYaw = stack === 0 ? 0 : -0x8000;
      this.spin = -0x80 - (w.rand() % 0x81);
    }
    this.group = group;
    this.life = { hp: lifetime, scene: w.scene ?? 0, count: 0 };
    this.hull = Array.from({ length: 96 }, (_, i) => [f32(pe.i16(0x005b554c + i * 6) * f32(0.001)), f32(f32(pe.i16(0x005b554e + i * 6) * f32(0.001)) - f32(3.770148)), f32(pe.i16(0x005b5550 + i * 6) * f32(0.001))] as Vec3);
  }

  update(w: World) {
    if (this.breakFrame >= 0) return this.breaking(w);
    this.slots[this.index] = this.state === 3 ? undefined : this;
    if (outlived(w, this.life) || (w.stage === 2 && w.flags[0x77])) return this.remove();
    const held = this.stack === 4 || (w.stage === 2 && w.block === 0x11 && !w.flags[0x28]);
    if (this.stack === 4 && this.state === 0 && w.flags[0x65] === 1) {
      this.state = 3;
      if (this.level === 0) this.breakFrame = 0;
      else {
        w.addObject?.(new BarrelDebris(w, this.pe, this.lastWorld ?? identity()));
        this.remove();
        return;
      }
      return this.breaking(w);
    }
    if (this.flags & 8 && this.state !== 3 && !held) {
      this.slots[this.index] = undefined;
      this.state = 3;
      w.sound?.(0x1a16a9); // FUN_00457860: a barrel shot
      // FUN_00458980(obj, (flags & 2) == 0): the puff at the shooting player's cursor, at this barrel's depth
      const c = w.cursors?.[(this.flags & 2) === 0 ? 1 : 0] ?? w.cursors?.[0];
      if (c) w.addObject?.(new PropDebris(w, c, transformPoint(w.view, this.pos)[2]!));
      if (this.level === 0) this.breakFrame = 0; // the bottom row plays the break; the others burst
      else w.addObject?.(new BarrelDebris(w, this.pe, this.lastWorld ?? identity()));
      this.hp = this.life.hp;
      if (this.group > 0) boxBroken(w, this.pe, this.group, [...this.pos], { ...this.life }, this.flags);
      if (this.breakFrame === 0) return this.breaking(w);
    }
    this.flags = (this.flags & 0xfffffff1) >>> 0;
    this.items = [];
    let lift = 0;
    const floor = w.defaultFloor ?? 0;
    if (this.state === 0) {
      lift = f32(3.770148);
      if (this.level > 0 && this.supports.some((k) => !this.slots[k] || this.slots[k]!.state !== 0)) this.startFall(w);
      if (this.state === 0) this.drawAt(rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw));
    }
    if (this.state === 1) {
      this.vel[1] = f32(this.vel[1] - f32(0.01361));
      this.pos[1] = f32(this.vel[1] + this.pos[1]);
      this.ax += this.spin;
      this.pos[0] = f32(this.vel[0] + this.pos[0]);
      this.pos[2] = f32(this.vel[2] + this.pos[2]);
      if (this.collide(floor)) {
        this.state = 2;
        w.sound?.(0x1c16a9); // FUN_00457860: it lands
      }
      this.drawAt(translateLocal(this.rot(translateLocal(identity(), ...this.pos)), 0, f32(-3.770148), 0));
    } else if (this.state === 2) {
      const d = this.lie - this.ax - this.spin;
      this.spin += (d + ((d >> 31) & 0xf)) >> 4;
      if (Math.abs(this.spin) > 0x20) {
        this.ax += (this.spin + ((this.spin >> 31) & 7)) >> 3;
        this.collide(floor);
      }
      const h = this.hull[this.contact]!;
      this.drawAt(translateLocal(this.rot(translateLocal(identity(), ...this.pivot)), -h[0], -h[1], -h[2]), -3.770148);
    }
    if (this.level === 0 || this.state !== 0) {
      this.items.push({ model: 0x110d, world: scaleLocal(translateLocal(identity(), this.pos[0], f32(floor + f32(0.2)), this.pos[2]), 10, 1, 10) });
    }
    if (this.state !== 3) {
      const a: Vec3 = [this.pos[0], f32(lift + this.pos[1]), this.pos[2]];
      this.worldAnchor = a;
      this.anchor = transformPoint(w.view, a) as Vec3;
    }
  }

  private lastWorld?: ReturnType<typeof identity>;

  private drawAt(m: ReturnType<typeof identity>, dy = 0) {
    const at = dy ? translateLocal(m, 0, f32(dy), 0) : m;
    this.lastWorld = at;
    this.items.push({ model: 0x1a9c, world: at });
  }

  /** rotY(yaw) · rotZ(0) · rotX(angle) after `m` (FUN_004c2360, 2450, 2270). */
  private rot(m: ReturnType<typeof identity>) {
    return rotateXLocal(rotateZLocal(rotateYLocal(m, this.yaw), 0), this.ax);
  }

  /** State 0 → 1 (FUN_00457860): up 3.77, a spin about x and a slide. */
  private startFall(w: World) {
    this.state = 1;
    this.vel[1] = 0;
    this.pos[1] = f32(this.pos[1] + f32(3.770148));
    if (this.fallYaw === undefined) {
      const s = w.rand() & 1;
      this.spin = (1 - 2 * s) * ((w.rand() % 0x81) + 0x80);
    } else this.yaw = this.fallYaw;
    const speed = () => f32(f32((w.rand() % 0xb) * f32(0.01)) + f32(0.1));
    const RAD = (2 * Math.PI) / 65536;
    if (this.spin < 1) {
      this.lie = -0x4000;
      const a = (this.yaw + 0x8000) * RAD;
      this.vel[0] = f32(Math.sin(a) * speed());
      this.vel[2] = f32(Math.cos(a) * speed());
    } else {
      this.lie = 0x4000;
      const a = this.yaw * RAD;
      this.vel[0] = f32(Math.sin(a) * speed());
      this.vel[2] = f32(Math.cos(a) * speed());
    }
  }

  /** FUN_004586b0: hull points against the default floor − 0.1; in state 2 it rests on its contact point. */
  private collide(floor: number): boolean {
    const R = this.rot(identity());
    let hit = false, best = 10000;
    this.hull.forEach((p, i) => {
      const q = transformPoint(R, p);
      if (f32(q[1] + this.pos[1]) >= f32(floor - f32(0.1))) return;
      hit = true;
      if (this.state === 1) {
        this.contact = i;
        this.pivot = [f32(q[0] + this.pos[0]), floor, f32(q[2] + this.pos[2])];
      } else if (this.state === 2 && i !== this.contact && q[1] < best) {
        best = q[1];
        this.contact = i;
        this.pivot = [f32(q[0] + this.pos[0]), floor, f32(q[2] + this.pos[2])];
      }
    });
    if (this.state === 2) {
      const h = this.hull[this.contact]!;
      const m = translateLocal(this.rot(translateLocal(identity(), ...this.pivot)), -h[0], -h[1], -h[2]);
      this.pos = [m[12]!, m[13]!, m[14]!];
    }
    return hit;
  }

  /** FUN_00458620: the bottom barrel's break motion (prop type 0, motion 0x200), 0x48 frames. */
  private breaking(w: World) {
    if (this.breakFrame < 0x48) this.breakFrame++;
    else return this.remove();
    this.items = [];
    const m = w.motions.prop?.(0x200, 0);
    if (m) {
      const f = m.wrapFrame(this.breakFrame);
      for (const n of poseProp(m, f, this.rot(translateLocal(identity(), ...this.pos)), f - 1, () => w.rand())) if (n.node.model > 0) this.items.push({ model: n.node.model, world: n.matrix });
    }
  }

  private remove() {
    this.dead = true;
    this.items = [];
    this.slots[this.index] = undefined;
  }

  wordDone(_w: World, player: number) {
    this.flags = (((this.flags | (1 << (player + 1)) | 8) & ~0x1001) | 0x4000000) >>> 0;
    this.hp = 0;
  }

  /** FUN_0040f8c0 unless broken: the anchor, radius 5. */
  shotTargets(): ShotTarget[] {
    return this.state !== 3 && this.breakFrame < 0 && this.anchor && !this.dead ? [{ view: this.anchor, radius: 5, obj: this }] : [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_00458290 / FUN_004584d0: a burst barrel's 15 pieces (@005b57cc offsets, @005b5828 angles, models @005b578c). */
export class BarrelDebris implements GameObject {
  dead?: boolean;
  private t = 0;
  private readonly pieces: { p: Vec3; a: Vec3; v: Vec3; s: Vec3; model: number }[] = [];
  private items: DrawItem[] = [];

  constructor(w: World, pe: PeImage, base: ReturnType<typeof identity>) {
    const RAD = (2 * Math.PI) / 65536;
    for (let i = 0; i < 15; i++) {
      const o = (k: number) => f32(pe.i16(0x005b57cc + i * 6 + k) * f32(0.001));
      const m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(base, o(0), o(2), o(4)), pe.i16(0x005b582c + i * 6)), pe.i16(0x005b582a + i * 6)), pe.i16(0x005b5828 + i * 6));
      const p: Vec3 = [m[12]!, m[13]!, m[14]!];
      const [ax, ay, az] = anglesOf(m);
      const a = i * 0x1000 * RAD;
      const vx = f32(Math.sin(a) * f32(f32((w.rand() % 0x15) * f32(0.01)) + f32(0.1)));
      const vz = f32(Math.cos(a) * f32(f32((w.rand() % 0x15) * f32(0.01)) + f32(0.1)));
      const s: Vec3 = [(w.rand() % 0x801) - 0x400, (w.rand() % 0x801) - 0x400, (w.rand() % 0x801) - 0x400];
      this.pieces.push({ p, a: [ax, ay, az], v: [vx, 1, vz], s, model: pe.u16(0x005b578c + i * 2) });
    }
  }

  update(w: World) {
    if (this.t++ > 0x48) {
      this.dead = true;
      this.items = [];
      return;
    }
    const floor = w.defaultFloor ?? 0;
    this.items = this.pieces.map((q) => {
      q.v[1] = f32(q.v[1] - f32(0.06805));
      for (let k = 0; k < 3; k++) {
        q.p[k] = f32(q.v[k]! + q.p[k]!);
        q.a[k] = (((q.a[k]! + q.s[k]!) << 16) >> 16);
      }
      if (q.p[1] < f32(floor + 1)) {
        q.p[1] = f32(floor + 1);
        q.v[1] = f32(q.v[1] * f32(-0.8));
      }
      return { model: q.model, world: rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...q.p), q.a[2]), q.a[1]), q.a[0]) };
    });
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_0040c040: x, y, z angles of a rotZ · rotY · rotX matrix. */
function anglesOf(m: ArrayLike<number>): Vec3 {
  const a = anglesFromMatrix(m as never);
  return [a[0], a[1], a[2]];
}

/** FUN_00455ca0: the barrels of stack `rec.hp` (added through `w.addObject` so each gets its word box). */
export function createBarrelStack(rec: SpawnRecord, w: World, pe: PeImage) {
  const stack = rec.hp;
  const n = (pe.u8(0x005b5a6c + stack) << 24) >> 24, t = pe.u32(0x005b5a48 + stack * 4);
  const slots: (StackedBarrel | undefined)[] = [];
  let holders = 0, item = 0;
  const barrels: StackedBarrel[] = [];
  for (let i = 0; i < n; i++) {
    const e = t + i * 10;
    const it = (pe.u8(e + 4) << 24) >> 24;
    if (it > 0) {
      holders++;
      item = it;
    }
    barrels.push(new StackedBarrel(w, pe, slots, i, e, stack, rec.skeleton, it));
  }
  // the item's counter: one of the holders (rand % holders + 1) — or 1
  const s = itemState(w);
  if (holders > 1) s.counts[item] = (w.rand() % holders) + 1;
  if (holders === 1) s.counts[item] = 1;
  for (const b of barrels) w.addObject?.(b);
}

/**
 * Door hp 15 (`FUN_004651b0`): the box above made from a door record — lifetime the extra data's i16 +0, item group its
 * byte +4, sub-type / yaw the record's angles z / y. None in Stage 2 block 0x15, Stage 3 blocks 1 / 4 / 8, Stage 6
 * block 1.
 */
export function createDoorBox(rec: SpawnRecord, w: World, pe: PeImage): Breakable | undefined {
  const st = w.stage ?? 1, b = w.block ?? 0;
  if ((st === 2 && b === 0x15) || (st === 3 && (b === 1 || b === 4 || b === 8)) || (st === 6 && b === 1)) return undefined;
  const t = rec.tail;
  if (!t || t.byteLength < 5) return undefined;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  return new Breakable({ ...rec, hp: dv.getInt16(0, true), skeleton: dv.getInt8(4) }, w, pe);
}
