/**
 * What the opening's figures bring with them (type 0x24, `FUN_004782e0`: its set-up and its draw `FUN_00478b60`), and its
 * name cards (type 0x50, `FUN_004ab950`).
 */
import { identity, invert, lookAngles, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { put } from './drill.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** `FUN_00479210`: three pictures (model 0xb6a × 5, facing the camera) coming together — 30, 60, 90 to the side, 2 a frame. */
export class MeetingPictures implements GameObject {
  dead?: boolean;
  private n = 0;
  private items: DrawItem[] = [];

  update(w: World) {
    this.items = [];
    if (++this.n > 0x2d) this.dead = true;
    const inv = invert(w.view);
    for (const k of [15, 30, 45]) {
      const m = new Float32Array(inv) as DrawItem['world'];
      [m[12], m[13], m[14]] = [f32(-1112.6) + Math.max(0, k - this.n) * 2, 12.5, f32(-2027.6)];
      this.items.push({ model: 0xb6a, world: scaleLocal(m, 5, 5, 5), lightSet: 1 });
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** `FUN_00479420` / `FUN_004794b0`: one of the thirty bats (@00505f98) circling behind the flying figure. */
class CirclingBat implements GameObject {
  dead?: boolean;
  private model: number;
  private phase: number;
  private readonly speed: number;
  private readonly home: Vec3;
  private pos: Vec3;
  private last?: Vec3;
  private vy = f32(0.3);
  private yaw = 0x4000;
  private items: DrawItem[] = [];

  constructor(w: World, home: Vec3) {
    this.home = home;
    this.pos = [...home];
    this.model = (w.rand() & 7) * 2 + 0x247;
    this.phase = (w.rand() & 7) << 12;
    this.speed = ((w.rand() & 3) + 0x1c) * 0x20;
  }

  update(w: World) {
    this.items = [];
    if (w.camPath === 0x2a) {
      this.dead = true;
      return;
    }
    this.model = this.model > 0x259 ? 0x247 : this.model + 1;
    const p = this.pos, last = (this.last ??= [...p]);
    this.phase += this.speed;
    const a = (this.phase * Math.PI) / 0x8000;
    p[0] = f32(Math.sin(a) * 7 + this.home[0]);
    p[2] = f32(Math.cos(a) * 6 + this.home[2]);
    this.yaw = lookAngles(f32(last[0] - p[0]), f32(last[1] - p[1]), f32(last[2] - p[2]))[1];
    this.last = [...p];
    if (this.model === 0x247 || this.model === 0x251) this.vy = -this.vy;
    p[1] = f32(p[1] + this.vy);
    const s = f32(0.7);
    this.items = [{ model: this.model, world: scaleLocal(rotateYLocal(translateLocal(identity(), ...p), this.yaw), s, s, s) }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** `FUN_004792f0`. */
export function circlingBats(w: World, pe: PeImage): GameObject[] {
  return Array.from({ length: 30 }, (_, i) => {
    const a = 0x00505f98 + i * 12;
    return new CirclingBat(w, [f32(pe.f32(a) + 1357), f32(f32(pe.f32(a + 4) + 16.1497) + 363), f32(0.5 - pe.f32(a + 8))]);
  });
}

/** `FUN_00478f80`: a spark (models 0xc8b … 0xc9f, a frame each) at one of the figure's joints, any way round, × 1 … 4. */
export class JointSpark implements GameObject {
  dead?: boolean;
  private model = 0xc8a;
  private readonly world: DrawItem['world'];

  constructor(w: World, at: Vec3) {
    const [ax, ay, az] = [w.rand() % 0xffff, w.rand() % 0xffff, w.rand() % 0xffff], s = (w.rand() & 3) + 1;
    this.world = scaleLocal(rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...at), az), ay), ax), s, s, s);
  }

  update() {
    if (++this.model > 0xc9f) this.dead = true;
  }

  draw(): DrawItem[] {
    return this.dead ? [] : [{ model: this.model, world: this.world, lightSet: 1 }];
  }
}

/** `FUN_00479080`: the ball the figure ends in — 0x825 shrinking to nothing, 15 frames, then the burst 0x820 … 0x846. */
export class FigureEnd implements GameObject {
  dead?: boolean;
  private model = 0x825;
  private scale = 1;
  private state = 0;
  private n = 0;
  private readonly at: Vec3;
  private readonly hide: () => void;

  /** `hide`: the figure goes as the burst starts (its rig's flag 1). */
  constructor(at: Vec3, hide: () => void) {
    this.at = at;
    this.hide = hide;
  }

  update() {
    if (this.state === 0) {
      this.scale = f32(this.scale - f32(0.03));
      if (this.scale > 0) return;
      [this.scale, this.n, this.state] = [0, 0xf, 1];
    }
    if (this.state === 1) {
      if (--this.n > 0) return;
      [this.model, this.scale, this.state, this.n] = [0x820, 1, 2, 0];
      this.hide();
    }
    if (++this.n > 2) {
      this.n = 0;
      if (++this.model > 0x846) this.dead = true;
    }
  }

  draw(): DrawItem[] {
    const s = this.scale;
    return this.dead || s <= 0 ? [] : [{ model: this.model, world: scaleLocal(translateLocal(identity(), ...this.at), s, s, s), lightSet: 1 }];
  }
}

/** The models those effects use, to have before they start (each shows for a frame or two). */
export function figureEffectModels(skel: number, motion: number): number[] {
  const run = (from: number, n: number) => Array.from({ length: n }, (_, k) => from + k);
  if (skel === 0x41 && motion === 0xee) return [0xb6a];
  if (skel === 0x42 || skel === 0x43) return [0xe61];
  if (skel === 0x53) return [0x13d0, ...run(0xa06, 100), ...(motion === 0xdd ? run(0x247, 0x14) : [])];
  if (skel === 0x54) return run(0x37d, 0x32);
  if (skel === 0x55) return [...run(0x40a, 0x32), ...run(0x3cb, 0x32), ...run(0x43d, 0x32), ...run(0xc8a, 0x16), ...run(0x820, 0x27)];
  return [];
}

/** `FUN_00478c40`: what a figure's draw hook adds at its joints; `at` gives a joint's matrix while it draws a model. */
export function figureExtras(skel: number, motion: number, frame: number, counter: number, at: (joint: number) => DrawItem['world'] | undefined): DrawItem[] {
  const out: DrawItem[] = [];
  const add = (joint: number, model: number, alpha?: number) => {
    const world = at(joint);
    if (world) out.push(alpha === undefined ? { model, world, lightSet: 1 } : { model, world, alpha, lightSet: 1 });
  };
  // the two agents firing: the muzzle flash, three frames
  if ((skel === 0x42 || skel === 0x43) && (motion === 0xe8 || motion === 0xe9) && frame >= 1 && frame <= 3) add(5, 0xe61, muzzleAlpha(frame - 1));
  if (skel === 0x31 && motion === 0x26a) add(1, 0xf4b);
  else if (skel === 0x53) add(1, (counter % 100) + 0xa06);
  else if (skel === 0x54) add(0x1b, (counter % 0x32) + 0x37d);
  else if (skel === 0x55) {
    add(4, (counter % 0x32) + 0x40a);
    add(6, (counter % 0x32) + 0x40a);
    add(0xb, (counter % 0x32) + 0x3cb);
    add(0xd, (counter % 0x32) + 0x43d);
  }
  return out;
}

/** Model 0xe61's alpha on frame n (0, 1, 2) of a shot. */
export const muzzleAlpha = (n: number) => f32(1 - n * f32(0.3));

/** Figure 0x53's own backdrop (`FUN_00478b60`): model 0x13d0. */
export const figureBackdrop = (): DrawItem => ({ model: 0x13d0, world: rotateXLocal(rotateYLocal(translateLocal(identity(), f32(1595.6400146484375), 600, f32(-200.17999267578125)), 0xdc51), 0x4000) });

/** One picture of a name card (`FUN_004abe50`): `grow` 1 is squeezed flat and stretched up, `fade` picks its alpha's course. */
interface CardPart {
  id: number;
  x: number;
  y: number;
  sx: number;
  sy: number;
  alpha: number;
  frames: number;
  grow: 0 | 1;
  fade: 0 | 1 | 2;
  step: number;
  n: number;
}

/** When a part starts, its picture (from the card's first), offset, size. */
type Cue = [at: number, k: number, dx: number, dy: number, sx?: number, sy?: number];
const FLASHES: Cue[] = [[0x78, 1, 20, 20], [0x7d, 2, -10, 10, 2, 1.5], [0x82, 3, 0, -10], [0x87, 1, -30, -30], [0x8c, 3, 30, 30]];
const FLASHES_LAST: Cue[] = [[0x78, 0, 20, 20], [0x7d, 1, -10, 10], [0x82, 2, 0, -20], [0x87, 0, 10, 20], [0x8c, 1, -20, -10]];
/** Tail word 0 → the card's first picture. */
const CARDS: Record<number, number> = { 0xc: 0x2d, 0xd: 0x31, 0xe: 0x35, 0xf: 0x39, 0x10: 0x29 };

/** Every picture of the name cards. */
export const NAME_CARD_SPRITES = Object.values(CARDS).flatMap((b) => [b, b + 1, b + 2, b + 3]);

/**
 * Type 0x50 (`FUN_004ab950` → `FUN_004aba10`; kind 0x10 `FUN_004abbf0`): a name on the screen — in over 50 frames, held,
 * then broken by five others flashing 5 frames apart, and squeezed away; 160 frames in all.
 */
export class NameCard implements GameObject {
  dead?: boolean;
  private t = 0;
  private parts: CardPart[] = [];
  private readonly kind: number;
  private readonly pos: readonly number[];

  constructor(rec: SpawnRecord) {
    const t = rec.tail!;
    this.kind = new DataView(t.buffer, t.byteOffset, t.byteLength).getInt32(0, true);
    this.pos = rec.pos!;
  }

  update(w: World) {
    const base = CARDS[this.kind];
    if (base === undefined) {
      this.dead = true;
      return;
    }
    const last = this.kind === 0x10, main = base + (last ? 3 : 0), [x, y] = this.pos as [number, number];
    const add = (id: number, dx: number, dy: number, sx: number, sy: number, alpha: number, frames: number, grow: 0 | 1, fade: 0 | 1 | 2) =>
      this.parts.push({ id, x: x + dx, y: y + dy, sx, sy, alpha, frames, grow, fade, step: fade === 0 ? f32(alpha * f32(0.2)) : f32(alpha / frames), n: 0 });
    if (this.t === 0) add(main, 0, 0, 1, 1, 0, 0x82, 0, 2);
    for (const [at, k, dx, dy, sx = 1, sy = 1] of last ? FLASHES_LAST : FLASHES) if (this.t === at) add(base + k, dx, dy, sx, sy, 1, 0x14, 0, 0);
    if (this.t === 0x91) add(main, 0, 0, 1, 1, 1, 0x14, 1, 1);
    this.t++;
    this.parts = this.parts.filter((p) => this.stepPart(w, p));
    if (this.t > 0xa0 && !this.parts.length) this.dead = true;
  }

  private stepPart(w: World, p: CardPart): boolean {
    put(w, p.id, p.x, p.y, 1, p.sx, p.sy, Math.max(0, Math.min(1, p.alpha)), 10);
    if (p.grow === 1) {
      p.sx = f32(p.sx - f32(1 / p.frames));
      p.sy = f32(p.sy + 1);
    }
    if (p.fade === 0) {
      if (p.n > p.frames - 10) p.alpha = f32(p.alpha - f32(0.1));
    } else if (p.fade === 1) p.alpha = Math.max(0, f32(p.alpha - p.step));
    else {
      if (p.n < 0x32) p.alpha = f32(p.alpha + f32(0.02));
      if (p.n > p.frames - 0x14) p.alpha = f32(p.alpha - f32(0.05));
    }
    return p.n++ <= p.frames;
  }

  draw(): DrawItem[] {
    return [];
  }
}
