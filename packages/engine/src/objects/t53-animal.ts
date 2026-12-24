/**
 * Type 0x53 — an animal (skeleton 0x1a; set-up `FUN_0041e6c0`; Stage 2 blocks 3, 5, 8, 11). Record tail: i16 list,
 * i16 mode. Its motions come from the list's row of @00598ee4 (five i16, −1 ends it), each played
 * @00598f20[row][i] times (−2: for ever), then the next (wrapping) — `FUN_0041e7a0`; it goes after 1000 frames.
 * Root motion moves it (FUN_00474ff0); the counter +1 a frame.
 * Mode 2 (block 8) never appears: its set-up starts with FUN_00437090, which ends the task (FUN_004bec90 jumps out), so
 * `FUN_0041e890` — an arcade target that chose route 2 when shot — never runs.
 */
import { type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';

type Vec3 = [number, number, number];
const SKELETON = 0x1a;

export class Animal implements GameObject {
  dead?: boolean;
  flags = 0x80000001;
  private readonly rig: CharacterRig;
  private readonly place: Placement;
  private readonly row: number;
  private idx = 0;
  private reps = 0;
  private t = 0;
  private items: DrawItem[] = [];
  private readonly pe: NonNullable<World['pe']>;

  constructor(rec: SpawnRecord, w: World) {
    const d = new DataView(rec.tail!.buffer, rec.tail!.byteOffset, rec.tail!.byteLength);
    this.pe = w.pe!;
    this.row = d.getInt16(0, true);
    this.place = { pos: [...rec.pos!] as Vec3, angles: [...(rec.angles ?? [0, 0, 0])] as Vec3 };
    const motion = this.motionAt(0);
    this.rig = new CharacterRig(w.skeletons[SKELETON]!, SKELETON, motion, w.motions, w.skins[SKELETON]);
    this.rig.rootMotion = true;
  }

  private motionAt(i: number) {
    return this.pe.i16(0x00598ee4 + (this.row * 5 + i) * 2);
  }

  update(w: World) {
    const r = this.rig;
    // FUN_0041e7a0
    this.pose(w);
    r.counter++;
    this.t++;
    if (r.counter === w.motions.frames(this.motionAt(this.idx)) - 1) {
      r.counter = 0;
      this.reps++;
      const n = this.pe.i16(0x00598f20 + (this.row * 5 + this.idx) * 2);
      if (n !== -2 && n === this.reps) {
        this.idx++;
        if (this.motionAt(this.idx) === -1) this.idx = 0;
        r.play(this.motionAt(this.idx));
        r.counter = 0;
        this.reps = 0;
      }
    }
    if (this.t > 1000) this.dead = true;
  }

  private pose(_w: World) {
    this.rig.pose(this.place);
    this.items = [...this.rig.draw(), ...this.rig.shadow(this.place.pos, this.flags)];
  }

  draw(): DrawItem[] {
    return this.dead ? [] : this.items;
  }
}

export function createType53(rec: SpawnRecord, w: World): GameObject | undefined {
  if (rec.tail && rec.tail.byteLength >= 4 && new DataView(rec.tail.buffer, rec.tail.byteOffset).getInt16(2, true) > 1) return undefined; // mode 2: gone in its set-up
  return rec.pos && rec.tail && rec.tail.byteLength >= 4 && w.skeletons[SKELETON] && w.pe ? new Animal(rec, w) : undefined;
}
