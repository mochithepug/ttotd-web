/**
 * Stage 4's placed props (type 0x41, `FUN_00454d30` → @005b52d4[kind]).
 *
 *   56  case 0x38 / FUN_004615f0  model 0x191a at T(pos) · rotY(0x6b00) · rotZ · rotY · rotX (the record's yaw), with
 *                                 0x1110 hanging at (4.8, dy − 0.55, −10.5) · rotY(0x2b00) · ×1.1. Word flags 8; the
 *                                 box shows from camera time 200 (| 0x200) and goes at camera time 0 or 30 frames into
 *                                 the swing (| 0x400, its word dropped). Typed: flag 0xe, sound 0xf16a9, a hit counted,
 *                                 0x1110 falls (dy velocity − 0.02722 a frame). Flag 5 (once): sound 0x2116a9 and 60
 *                                 frames of swing — angles from the table @005b7900 (x, y, z: x and z added to the
 *                                 record's). Anchor (x + 4.8, y − 0.55, z − 10.5).
 *   74 / 75  FUN_00463360 / FUN_004634c0: end on their first frame (FUN_00437090) — that frame sets flag 0x13 / 0x14.
 *   76  FUN_00463640: ends on its first frame. 78  FUN_00463aa0: a model load (0x1d24), then ends.
 *   73  FUN_00463190 (block 7): model 0x1925 at object path 0x19b's point at +0x2c8 (0: nothing in the exe sets its
 *       running state +0x198, which would step the time 1 a frame — sound 0x371ba9 at 70, done at 105) · rotZ · rotY · rotX
 *       (the path's angles); registered for the shot (radius 12, FUN_00454d30 case 0x49) at y + 8; gone after the
 *       record's hp script entries (3) or in the demo.
 * Kind 56's shot also bursts (FUN_00459600, effects.ts HitBurst).
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { statsOf } from '../core/stats.ts';
import type { ShotTarget } from '../core/shot.ts';
import { outlived, type LifeTime } from './items.ts';
import { hitBurst } from './effects.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

export function createStage4Prop(rec: SpawnRecord, w: World, pe: PeImage): GameObject | undefined {
  switch (rec.kind) {
    case 56:
      return new HangingProp(rec, w, pe);
    case 73:
      return new PathProp73(rec);
    case 74:
    case 75:
      return new FlagOnce(rec.kind === 74 ? 0x13 : 0x14);
  }
  return undefined;
}

/** A prop whose only frame sets an event flag. */
class FlagOnce implements GameObject {
  dead?: boolean;
  private readonly flag: number;
  constructor(flag: number) {
    this.flag = flag;
  }
  update(w: World) {
    w.flags[this.flag] = 1;
    this.dead = true;
  }
  draw(): DrawItem[] {
    return [];
  }
}

export class HangingProp implements GameObject, WordOwner {
  dead?: boolean;
  wordFlags = 8;
  hp: number;
  flags = 0x80000001;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  private readonly pe: PeImage;
  private readonly pos: Vec3;
  private readonly base: Vec3;
  private ang: Vec3;
  private dy = 0;
  private vy = 0;
  private swing = 0;
  private swinging = false;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, _w: World, pe: PeImage) {
    this.pe = pe;
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    const a = rec.angles ?? [0, 0, 0];
    this.base = [a[0] ?? 0, a[1] ?? 0, a[2] ?? 0];
    this.ang = [0, a[1] ?? 0, 0];
    this.hp = rec.hp;
  }

  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  update(w: World) {
    const pe = this.pe;
    if (w.camTime === 200) this.wordFlags = (this.wordFlags | 0x200) >>> 0;
    if (this.flags & 8 && !(this.flags & 0x40000000)) {
      w.flags[0xe] = 1;
      const st = statsOf(w, (this.flags & 2) === 0 ? 1 : 0);
      st.shots = Math.min(0x7fff, st.shots + 1); // FUN_004581a0
      w.sound?.(0xf16a9);
      hitBurst(w, this.flags, this.pos, f32(0.75)); // FUN_004615f0
      this.flags = (this.flags | 0x40000000) >>> 0;
      this.swing = 0;
    }
    if (w.camTime === 0 || this.swing === 0x1e) {
      this.wordFlags = ((this.wordFlags & ~0x200) | 0x400) >>> 0;
      this.dropWord = true;
    }
    if (this.flags & 0x40000000) {
      this.vy = f32(this.vy - f32(0.02722));
      this.dy = f32(this.dy + this.vy);
    }
    if (w.flags[5] && !this.swinging) {
      this.swinging = true;
      w.sound?.(0x2116a9);
    }
    if (this.swinging && this.swing < 0x3c) {
      const e = 0x005b7900 + this.swing * 6;
      this.ang = [pe.i16(e) + this.base[0], pe.i16(e + 2), pe.i16(e + 4) + this.base[2]];
      this.swing++;
    }
    const [x, y, z] = this.pos;
    const [ax, ay, az] = this.ang;
    this.items = [
      { model: 0x191a, world: rotateXLocal(rotateYLocal(rotateZLocal(rotateYLocal(translateLocal(identity(), x, y, z), 0x6b00), az), ay), ax) },
      { model: 0x1110, world: scaleLocal(rotateYLocal(translateLocal(identity(), f32(x + f32(4.8)), f32(y + f32(this.dy - f32(0.55))), f32(z - f32(10.5))), 0x2b00), f32(1.1), f32(1.1), f32(1.1)) },
    ];
    const a: Vec3 = [f32(x + f32(4.8)), f32(y - f32(0.55)), f32(z - f32(10.5))];
    this.worldAnchor = a;
    this.anchor = transformPoint(w.view, a) as Vec3;
    this.flags = (this.flags & ~6) >>> 0;
  }

  dropWord?: boolean;

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Kind 73 (FUN_00463190): a model on object path 0x19b, standing at its start. */
class PathProp73 implements GameObject {
  dead?: boolean;
  /** FUN_00463190: FUN_004883c0 while the second light set is on. */
  readonly secondLight = true;
  flags = 0x80000001;
  private readonly life: LifeTime;
  private t = 0;
  private pos: Vec3 = [0, 0, 0];
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord) {
    this.life = { hp: rec.hp, scene: -1, count: 0 };
  }

  update(w: World) {
    this.items = [];
    if (this.life.scene === -1) this.life.scene = w.scene ?? 0;
    if (w.screen === 5 || outlived(w, this.life)) {
      this.dead = true;
      return;
    }
    this.flags = (this.flags & ~6) >>> 0;
    const s = w.path(0x19b, this.t);
    if (!s) return;
    this.pos = [...s.pos];
    const [ax, ay, az] = s.angles;
    this.items = [{ model: 0x1925, world: rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...s.pos), az), ay), ax) }];
  }

  shotTargets(w: World): ShotTarget[] {
    return [{ view: transformPoint(w.view, [this.pos[0], f32(this.pos[1] + 8), this.pos[2]]) as Vec3, radius: 12, obj: this }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
