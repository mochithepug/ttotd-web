/**
 * Type 0x27 — a car of Stage 2's opening (`FUN_004210d0`, draw `FUN_00421210`; block 0, record hp 0 / 1): on object
 * path @00599078[hp] (363 / 364) at the camera time as model 0x2b (+0x13f4); after camera time 189 — or at once when
 * the scene is skipped, placed at path time 190 — the wreck, model 0x33, burning, and it stays (`FUN_004211f0`) until
 * flag 0 (DAT_00a396c0). Drawn T · rotZ · rotY · rotX (path angles); burning (+0x1328) while hp < 2: a counter c (+0x1324,
 * task memory — taken as 0) + 1 a frame, the flames facing the camera eye at (x, y + 5, z): 0x1482 + c % 40 for c < 40,
 * then 0x1d71 + c % 40; at T(0, 0, 5) · S(5) the fire 0xb9e + (c & 7).
 */
import { identity, lookAngles, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

export class OpeningChaseCar implements GameObject {
  dead?: boolean;
  private readonly hp: number;
  private state = 0;
  private model = 0x2b;
  private burning = false;
  private fire = 0;
  private pos: Vec3 = [0, 0, 0];
  private angles: Vec3 = [0, 0, 0];
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord) {
    this.hp = rec.hp;
  }

  private place(w: World, t: number) {
    const s = w.pe ? w.path(w.pe.i32(0x00599078 + this.hp * 4), t) : undefined;
    if (!s) return;
    this.pos = [...s.pos];
    this.angles = [...s.angles];
  }

  update(w: World) {
    if (this.state === 2) {
      if (w.flags[0] === 1) {
        this.dead = true;
        return;
      }
    } else {
      if (this.state === 0) this.state = 1;
      if (w.camTime > 0xbd) [this.burning, this.model, this.state] = [true, 0x33, 2];
      this.place(w, w.camTime);
    }
    this.items = [];
    this.draw1(w);
    if (this.state !== 2 && w.sceneSkipped) {
      [this.burning, this.model, this.state] = [true, 0x33, 2];
      this.place(w, 190);
    }
  }

  /** FUN_00421210. */
  private draw1(w: World) {
    const [ax, ay, az] = this.angles;
    this.items.push({ model: this.model, world: rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.pos), az), ay), ax) });
    if (!this.burning || this.hp >= 2) return;
    const c = ++this.fire;
    const [, yaw] = lookAngles(w.eye[0] - this.pos[0], 0, w.eye[2] - this.pos[2]);
    const m = rotateYLocal(translateLocal(identity(), this.pos[0], f32(this.pos[1] + 5), this.pos[2]), yaw);
    this.items.push({ model: c < 0x28 ? (c % 0x28) + 0x1482 : (c % 0x28) + 0x1d71, world: m });
    this.items.push({ model: (c & 7) + 0xb9e, world: scaleLocal(translateLocal(m, 0, 0, 5), 5, 5, 5) });
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
