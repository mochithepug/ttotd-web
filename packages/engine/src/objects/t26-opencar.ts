/**
 * The players' car in the Stage 1 opening: object type 0x26 (`FUN_00485140`), scene variant 1
 * (`FUN_004854b0`), spawned by event op 0x0B. Ported from Tod_e.exe; see re/notes/overview.md.
 *
 * Each frame it places itself on an object path (`cam/op_st1.bin`) chosen by the current camera path,
 * at the camera time, then draws its parts with the matrix stack. It is not drawn once the gameplay
 * HUD is on (DAT_00a14048 & 0x20).
 */
import {
  identity,
  lookAngles,
  rotateXLocal,
  rotateYLocal,
  rotateZLocal,
  scaleLocal,
  translateLocal,
  type Mat4,
  type ObjectPathSample,
} from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { playerCount } from '../core/two-players.ts';

type CarInputs = Pick<World, 'camPath' | 'camTime' | 'path' | 'pathLength'> & {
  /** DAT_00a3b840: with two players playing (2) the right door opens as well. */
  players?: World['players'];
};

const RAD = (2 * Math.PI) / 65536;
/** f32 from its bit pattern, as the exe passes constants to the matrix ops. */
const F = (bits: number) => new Float32Array(new Uint32Array([bits]).buffer)[0]!;

export class OpeningCar implements GameObject {
  pos: [number, number, number];
  /** Sega angles x, y, z (obj +0x64, +0x68, +0x6c). */
  angles: [number, number, number];
  /** Wheels turning and dust shown (obj +0x1324). */
  moving = false;
  /** Wheel angle (obj +0x1334). */
  wheel = 0;
  /** Door angle (obj +0x1338). */
  door = 0;
  /** Right door follows (obj +0x1328). */
  bothDoors = false;

  constructor(spawn: { pos?: [number, number, number]; angles?: [number, number, number] }) {
    this.pos = [...(spawn.pos ?? [0, 0, 0])];
    this.angles = [...(spawn.angles ?? [0, 0, 0])];
  }

  private place(s: ObjectPathSample | undefined) {
    if (!s) return;
    this.pos = [...s.pos];
    this.angles = [...s.angles];
  }

  /** One frame of FUN_004854b0's update part. */
  /** Placed on its paths at least once. */
  private placed = false;

  update(w: CarInputs) {
    const { camPath, camTime } = w;
    if (!this.placed && camPath !== 0x30 && camPath !== 0x31 && camPath !== 0x32) {
      // a debug start after block 0 (the car carried over): where block 0's last camera path leaves it — parked at
      // path 0x120 / 350, the door open (path 0x121 at 150)
      this.place(w.path(0x120, 350));
      const d = w.path(0x121, 150);
      if (d) this.door = d.angles[1] - 0x4000;
      this.placed = true;
      return;
    }
    this.placed = true;
    if (camPath === 0x30 || (camPath === 0x31 && camTime <= 0x15d)) {
      const id = camPath === 0x30 ? 0x11f : 0x120;
      this.moving = true;
      this.place(w.path(id, Math.min(w.pathLength(id), camTime)));
    } else if (camPath === 0x31) {
      this.moving = false;
    } else if (camPath === 0x32) {
      this.place(w.path(0x120, 350));
      this.moving = false;
      const t = camTime < 0 || camTime > 0x31 ? 150 : camTime + 100;
      const d = w.path(0x121, t);
      if (d) this.door = d.angles[1] - 0x4000;
      if (w.players && playerCount(w as World) === 2) this.bothDoors = true;
    }
    if (this.moving) this.wheel += 0x2000;
  }

  /** FUN_004854b0's draw part: hidden while the title card is up; `frame` = g_rng_counter. */
  draw(w: Pick<World, 'frame' | 'titleUp'>): DrawItem[] {
    if (w.titleUp) return [];
    const frame = w.frame;
    const out: DrawItem[] = [];
    const add = (model: number, world: Mat4) => out.push({ model, world });
    let base = translateLocal(identity(), ...this.pos);
    base = rotateZLocal(base, this.angles[2]);
    base = rotateYLocal(base, this.angles[1]);
    base = rotateXLocal(base, this.angles[0]);
    add(0x1603, base);
    add(0x1608, base);

    let m = translateLocal(base, F(0xc0959db2), 0, F(0x3e74bc6a));
    m = translateLocal(m, 0, 9, 6);
    add(0x8c9, rotateXLocal(m, 0xd000));

    m = translateLocal(base, 0, F(0x412bd2f2), F(0x41366f00));
    m = rotateXLocal(m, -0x1c00);
    m = rotateZLocal(m, Math.trunc(Math.sin(((frame << 9) | 0) * RAD) * 10240));
    add(0x8fd, rotateXLocal(m, 0x1c00));

    m = rotateYLocal(translateLocal(base, F(0xc1211f8a), F(0x40c5ac71), F(0x40db35a8)), this.door);
    add(0x1606, m);
    add(0x1607, m);
    m = translateLocal(base, F(0x41213b64), F(0x40c6c083), F(0x40da9100));
    if (this.bothDoors) m = rotateYLocal(m, -this.door);
    add(0x1604, m);
    add(0x1605, m);

    add(0x1609, rotateXLocal(translateLocal(base, 0, F(0x4076617c), F(0x4181ca8c)), this.wheel));
    add(0x160a, rotateXLocal(translateLocal(base, 0, F(0x4076617c), F(0xc14ac56d)), this.wheel));

    if (this.moving) {
      const dust = (frame % 12) + 0x8ff;
      for (const z of [F(0x417fd2f2), F(0xc14e9c78)]) {
        add(dust, translateLocal(base, F(0xc11a147b), 0, z));
        add(dust, scaleLocal(translateLocal(base, F(0x411a147b), 0, z), -1, 1, 1));
      }
    }
    return out;
  }
}

/**
 * hp 0 (`FUN_00485200`): the same car parked and burning in the opening's second part (advevtbl block 0), at a fixed
 * place, part 0x8fd turned 0x4000, doors shut; the flames as type 0x27's: a counter c + 1 a frame, facing the
 * eye at (x, y + 5, z) 0x1482 + c % 40 (c < 40), then 0x1d71 + c % 40, and at T(0, 0, 5) · S(5) the fire 0xb9e + (c & 7).
 * Gone at flag 0xe0 (DAT_00a397a0).
 */
export class ParkedCar implements GameObject {
  dead?: boolean;
  private c = 0;
  private items: DrawItem[] = [];
  readonly pos: [number, number, number] = [F(0xc2801838), 0, F(0x43097b02)];

  update(w: World) {
    this.items = [];
    if (w.flags[0xe0] === 1) {
      this.dead = true;
      return;
    }
    const [x, y, z] = this.pos;
    const add = (model: number, world: Mat4, group?: number) => this.items.push(group === undefined ? { model, world } : { model, world, group });
    const base = rotateYLocal(translateLocal(identity(), x, y, z), 0x4e81);
    add(0x1603, base);
    add(0x1608, base);
    add(0x8fd, rotateXLocal(rotateZLocal(rotateXLocal(translateLocal(base, 0, F(0x412bd2f2), F(0x41366f00)), -0x1c00), 0x4000), 0x1c00));
    const left = translateLocal(base, F(0xc1211f8a), F(0x40c5ac71), F(0x40db35a8));
    add(0x1606, left, 0xc);
    add(0x1607, left, 0xc);
    const right = translateLocal(base, F(0x41213b64), F(0x40c6c083), F(0x40da9100));
    add(0x1604, right);
    add(0x1605, right);
    add(0x1609, translateLocal(base, 0, F(0x4076617c), F(0x4181ca8c)));
    add(0x160a, translateLocal(base, 0, F(0x4076617c), F(0xc14ac56d)));
    const c = ++this.c;
    const [, yaw] = lookAngles(w.eye[0] - x, 0, w.eye[2] - z);
    const m = rotateYLocal(translateLocal(identity(), x, y + 5, z), yaw);
    add((c % 0x28) + (c < 0x28 ? 0x1482 : 0x1d71), m);
    add((c & 7) + 0xb9e, scaleLocal(translateLocal(m, 0, 0, 5), 5, 5, 5));
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Global model ids the opening car can draw (to preload). */
export const OPENING_CAR_MODELS = [
  0x1603, 0x1604, 0x1605, 0x1606, 0x1607, 0x1608, 0x1609, 0x160a, 0x8c9, 0x8fd,
  ...Array.from({ length: 12 }, (_, k) => 0x8ff + k),
];

/**
 * Placed prop kind 3 (set-up FUN_00456050 → FUN_00458af0, then FUN_00458ce0 each frame): the car's glass (models
 * 0x1608 / 0x1607 / 0x1605) reflecting the passing scene by moving its texture coordinates — rewritten in the model
 * data itself, so every draw of those models shows it (World.modelUV).
 *   Set-up: 0x1608 u × 1/3, v × 2/3; the others v × 2/3 (on the opening's second screen, DAT_00a10c08 = 0xc: 0x1608 v / 3
 *   + 0.7, the others u / 3 and v / 3 + 0.5).
 *   Each frame (a, b, c): normally from the car's path (0x11f on camera path 0x30, else 0x120) at the camera time,
 *   a = c = |its yaw − the camera's| (folded at 0x4000) · 2.25e-5, b = the eye's rise · 0.006; from camera path 0x31 time
 *   0x15e on, for camera times 0–49, path 0x121's yaw − 0x4000 at time + 100: its change · 0.001 less the first one
 *   (b 0); on the second screen the eye's move · 0.0032. Then v + b for all three, 0x1607's u + √(a² + c²) · 0.016
 *   (0x1605's u − that with two players).
 *   Gone at flag 0xe0 or a skip on camera path 0x31.
 */
export class CarGlassScroll implements GameObject {
  dead?: boolean;
  private late = false;
  private started = false;
  private prev = 0;
  private k34 = 0;
  private k3c = 0;
  private prevEyeY = Math.fround(196.77);
  private prevEye: [number, number, number];
  private readonly adv: boolean;

  constructor(w: World) {
    this.adv = w.screen === 0xa;
    this.prevEye = [...w.eye];
    const uv = (w.modelUV ??= new Map());
    const third = Math.fround(1 / 3), twoThirds = Math.fround(2 / 3);
    if (this.adv) {
      uv.set(0x1608, [third, third, 0, Math.fround(0.7)]);
      uv.set(0x1607, [third, third, 0, 0.5]);
      uv.set(0x1605, [third, third, 0, 0.5]);
    } else {
      uv.set(0x1608, [third, twoThirds, 0, 0]);
      uv.set(0x1607, [1, twoThirds, 0, 0]);
      uv.set(0x1605, [1, twoThirds, 0, 0]);
    }
  }

  update(w: World) {
    if (w.flags[0xe0] || (w.camPath === 0x31 && w.sceneSkipped)) {
      this.dead = true;
      return;
    }
    let a = 0, b = 0, c = 0;
    if (this.adv) {
      const k = Math.fround(0.0032);
      a = (w.eye[0] - this.prevEye[0]) * k;
      b = (w.eye[1] - this.prevEye[1]) * k;
      c = (w.eye[2] - this.prevEye[2]) * k;
    } else if (this.late || (w.camPath === 0x31 && w.camTime > 0x15d)) {
      this.late = true;
      if (w.camTime >= 0 && w.camTime < 0x32) {
        const s = w.path(0x121, w.camTime + 100);
        if (s) {
          const yaw = s.angles[1] - 0x4000;
          const d = Math.abs(yaw - this.prev) * Math.fround(0.001);
          if (!this.started) {
            this.started = true;
            this.k34 = this.k3c = d;
          } else {
            a = d - this.k34;
            c = d - this.k3c;
          }
          this.prev = yaw;
        }
      }
    } else {
      const s = w.path(w.camPath === 0x30 ? 0x11f : 0x120, w.camTime);
      let d = Math.abs((s?.angles[1] ?? 0) - w.camYaw);
      if (d > 0x4000) d = 0x8000 - d;
      a = c = d * 2.25e-5;
      b = (w.eye[1] - this.prevEyeY) * Math.fround(0.006);
      this.prevEyeY = w.eye[1];
    }
    const sp = Math.sqrt(a * a + c * c) * Math.fround(0.016);
    const uv = (w.modelUV ??= new Map());
    for (const [model, du] of [[0x1608, 0], [0x1607, sp], [0x1605, (w.players?.length ?? 1) > 1 ? -sp : 0]] as const) {
      const t = uv.get(model);
      if (t) uv.set(model, [t[0], t[1], t[2] + du, t[3] + b]);
    }
    this.prevEye = [...w.eye];
  }

  draw(): DrawItem[] {
    return [];
  }
}
