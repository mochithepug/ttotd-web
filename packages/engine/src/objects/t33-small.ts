/**
 * Small scenery objects with their own spawn types.
 *
 * Type 0x33 (`FUN_004216f0` → by record hp; the record data +0x1394 = tail {i32 model, i32 collision mesh or −1,
 * f32 radius, …}):
 *   hp 4 `FUN_00422280` — a chair (block 1: model 0x10a1): T(pos) · rotZ · rotY · rotX (record angles); removed when
 *     flag tail +0xd is set; registered for the shot (radius tail +8 when it has no mesh). Once flag tail +0xc is
 *     set (flag 0x8000 cleared), characters walking into it push it (`FUN_004223e0` — the character collision is not
 *     ported, so it stays put).
 *   hp 2 `FUN_00422120` — a fixed model (blocks 5, 11, 14): T(pos) · rotZ · rotY · rotX; removed at camera time
 *     tail +0xc or by flag tail +0x11.
 * Type 0x52 (`FUN_0042d020` / `FUN_0042d100`) — a mouse (block 1, mouse.bin): models 0x13d3 … 0x13dc looping from a
 *   random one, running 0.4 a frame along its yaw; every 100 frames (count % 100 = 99) 40 % to stop for 0x3c frames,
 *   then turn by (rand & 0xfff) − (rand & 0xfff); gone after 600 frames. Tail short 0 ≥ 2: removed at once.
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, transformPoint, translateLocal, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import type { ShotTarget } from '../core/shot.ts';
import { pushTest, takePush, type Pushable } from '../core/push.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const RAD = (2 * Math.PI) / 65536;

const place = (p: readonly number[], a: readonly number[]) =>
  rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), p[0]!, p[1]!, p[2]!), a[2]!), a[1]!), a[0]!);

/** Type 0x33 hp 4 / hp 2. */
export class Furniture implements GameObject {
  dead?: boolean;
  flags = 1;
  private readonly pos: Vec3;
  private readonly angles: Vec3;
  private readonly model: number;
  private readonly radius: number;
  private readonly pushFlag: number;
  /** +0x138 (core/push.ts). */
  pushedBy?: Pushable['pushedBy'];
  private readonly removeFlag: number;
  private readonly removeTime: number;
  private readonly chair: boolean;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord) {
    const t = rec.tail!;
    const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.angles = [...(rec.angles ?? [0, 0, 0])] as Vec3;
    this.model = dv.getInt32(0, true);
    this.chair = rec.hp === 4;
    this.radius = this.chair && dv.getInt32(4, true) === -1 ? dv.getFloat32(8, true) : 0;
    this.removeFlag = this.chair ? dv.getUint8(0xd) : dv.getUint8(0x11);
    this.pushFlag = this.chair ? dv.getUint8(0xc) : -1;
    this.removeTime = this.chair ? -2 : dv.getInt32(0xc, true);
    this.flags = rec.param | 1;
  }

  update(w: World) {
    if (w.flags[this.removeFlag] === 1 || (this.removeTime !== -2 && w.camTime === this.removeTime)) {
      this.dead = true;
      this.items = [];
      return;
    }
    if (this.chair) {
      // FUN_00422280: flag tail +0xc clears 0x8000; then FUN_004223e0 — pushed, and pushing away (x, z)
      if (w.flags[this.pushFlag] === 1) this.flags &= ~0x8000;
      if (!(this.flags & 0x8000)) {
        const y0 = this.pos[1];
        takePush(this, this.pos);
        const s = this.pushSphere();
        const hit = s && pushTest(w, this, s.centre, s.radius);
        if (hit) {
          const k = f32(hit.depth * f32(0.1));
          this.pos[0] = f32(hit.dir[0] * k + this.pos[0]);
          this.pos[2] = f32(hit.dir[2] * k + this.pos[2]);
        }
        // the wall / floor test FUN_0040ff10 that follows is not ported: kept on its floor instead
        const floor = w.floorAt?.(this.pos[0], f32(y0 + 2), this.pos[2]);
        this.pos[1] = Math.max(this.pos[1], floor !== undefined && Number.isFinite(floor) ? floor : y0);
      }
    }
    this.items = [{ model: this.model, world: place(this.pos, this.angles) }];
  }

  /** FUN_00422500: the chair's sphere (x, y + r, z), radius tail +8. */
  pushSphere(): { centre: Vec3; radius: number } | undefined {
    return this.chair && this.radius > 0 && !this.dead ? { centre: [this.pos[0], f32(this.radius + this.pos[1]), this.pos[2]], radius: this.radius } : undefined;
  }

  /** FUN_0040f8c0 (the chair): its position, radius tail +8. */
  shotTargets(w: World): ShotTarget[] {
    return this.chair && this.radius > 0 && !this.dead && !(this.flags & 0x8000) ? [{ view: transformPoint(w.view, this.pos) as Vec3, radius: this.radius, obj: this }] : [];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Type 0x52: a mouse. */
export class Mouse implements GameObject {
  dead?: boolean;
  private readonly pos: Vec3;
  private yaw: number;
  private vel: [number, number];
  private model: number;
  private stopped = false;
  private wait = 0;
  private count = 0;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.yaw = rec.angles?.[1] ?? 0;
    this.vel = this.speed();
    this.model = (w.rand() % 10) + 0x13d3;
    const t = rec.tail;
    if (t && t.byteLength >= 2 && new DataView(t.buffer, t.byteOffset).getInt16(0, true) >= 2) this.dead = true;
  }

  private speed(): [number, number] {
    return [f32(Math.sin(this.yaw * RAD) * f32(0.4)), f32(Math.cos(this.yaw * RAD) * f32(0.4))];
  }

  update(w: World) {
    if (!this.stopped) {
      this.pos[0] = f32(this.vel[0] + this.pos[0]);
      this.pos[2] = f32(this.vel[1] + this.pos[2]);
      if (++this.model > 0x13dc) this.model = 0x13d3;
      if (this.count % 100 === 99 && w.rand() % 10 < 4) {
        this.stopped = true;
        this.model = 0x13d3;
      }
    } else if (++this.wait > 0x3c) {
      this.stopped = false;
      this.wait = 0;
      const a = w.rand() & 0xfff, b = w.rand() & 0xfff;
      this.yaw += a - b;
      this.vel = this.speed();
    }
    this.items = [{ model: this.model, world: rotateYLocal(translateLocal(identity(), ...this.pos), this.yaw) }];
    if (++this.count > 600) {
      this.dead = true;
      this.items = [];
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
