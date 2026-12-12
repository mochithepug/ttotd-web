/**
 * Type 0x26 hp 2 — Stage 3's vehicle the players ride (`FUN_00485140` → `FUN_00485970`): model 0x1aeb with a
 * collision mesh (the record's extra data +0, registered with flags 0x51 and its matrix, `FUN_0040f8c0`), and an entry
 * in the owner table (FUN_00420980); DAT_00a14394 points at it. Flag 0xe0 (DAT_00a397a0) removes it.
 *
 * Each frame, by the camera path (DAT_00a11a18) an object path — 0x8c → 0x178, 0x8d → 0x179, 0x8e → 0x17a, 0x8f →
 * 0x17b, 0x92 → 0x17c, 0x95 → 0x17d, 0x96 → 0x17e, 0x97 → 0x17f, 0x112 … 0x114 → 0x1bb — at the camera time (at most
 * the path's length), 2 higher; its yaw the path's, or while +0x1354 is set the camera's yaw + 0x8000 (+0x1354 set and
 * cleared at fixed camera times of each path). Other camera paths leave it where it is. Drawn T · rotZ · rotY · rotX.
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, translateLocal, type Mat4, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** Camera path → [object path, camera times that set +0x1354, times that clear it]. */
const ROUTES: Record<number, [number, number[], number[]]> = {
  0x8c: [0x178, [0x3a2, 0x140], [0x29e, 0x401]],
  0x8d: [0x179, [0x3f7, 0x2ee], [0x33e, 0x45b]],
  0x8e: [0x17a, [0x24e, 0], [0x145, 0x339]],
  0x8f: [0x17b, [0x537], [0x794]],
  0x92: [0x17c, [0xe6, 0x3c5, 0x5c8], [0x15e, 0x483, 0x6ae]],
  0x95: [0x17d, [200, 0x1db, 0x33e, 0x3d9, 0x46f], [0x154, 0x24e, 0x375, 0x410, 0x4ba]],
  0x96: [0x17e, [0], [0xbe]],
  0x97: [0x17f, [0, 0x1d1], [0x149, 0x334]],
  0x112: [0x1bb, [], []],
  0x113: [0x1bb, [], []],
  0x114: [0x1bb, [], []],
};

export class RideBoat implements GameObject {
  dead?: boolean;
  flags = 0x51;
  collision?: { mesh: number; matrix: Mat4; owner: RideBoat };
  private readonly mesh: number;
  private pos: Vec3;
  private angles: Vec3;
  private facing = false;
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord) {
    const t = rec.tail ?? new Uint8Array(4);
    this.mesh = new DataView(t.buffer, t.byteOffset, t.byteLength).getUint32(0, true);
    this.pos = [...(rec.pos ?? [0, 0, 0])] as Vec3;
    this.angles = [...(rec.angles ?? [0, 0, 0])] as Vec3;
  }

  update(w: World) {
    if (w.flags[0xe0] === 1) {
      this.dead = true;
      this.items = [];
      this.collision = undefined;
      return;
    }
    const r = ROUTES[w.camPath];
    if (r) {
      const [id, on, off] = r;
      if (on.includes(w.camTime)) this.facing = true;
      else if (off.includes(w.camTime)) this.facing = false;
      const len = w.pathLength?.(id) ?? w.camTime;
      const s = w.path(id, Math.min(w.camTime, len));
      if (s) {
        this.pos = [s.pos[0], f32(s.pos[1] + 2), s.pos[2]];
        this.angles = [s.angles[0], this.facing ? (w.camYaw + 0x8000) | 0 : s.angles[1], s.angles[2]];
      }
    }
    const m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.pos), this.angles[2]), this.angles[1]), this.angles[0]);
    this.items = [{ model: 0x1aeb, world: m }];
    this.collision = { mesh: this.mesh, matrix: m, owner: this };
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * Type 0x26 hp 3 — Stage 4's (block 12, `FUN_00485ef0`): model 0x190f. On camera paths 0xbe / 0xbf / 0xc2 it sits at
 * object path 0x195's start; on 0xc0 / 0xc1 it rides path 0x195 / 0x196 at the camera time (at most the path's
 * length); elsewhere it stays. Drawn T · rotZ · rotY · rotX; flag 0xe0 removes it.
 */
export class PathModel26 implements GameObject {
  dead?: boolean;
  private pos: Vec3 = [0, 0, 0];
  private angles: Vec3 = [0, 0, 0];
  private items: DrawItem[] = [];

  update(w: World) {
    if (w.flags[0xe0]) {
      this.dead = true;
      return;
    }
    const cam = w.camPath;
    let s;
    if (cam === 0xbe || cam === 0xbf || cam === 0xc2) s = w.path(0x195, 0);
    else if (cam === 0xc0 || cam === 0xc1) {
      const id = cam === 0xc0 ? 0x195 : 0x196;
      s = w.path(id, Math.min(w.camTime, w.pathLength(id)));
    }
    if (s) {
      this.pos = [...s.pos];
      this.angles = [...s.angles];
    }
    const [ax, ay, az] = this.angles;
    this.items = [{ model: 0x190f, world: rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.pos), az), ay), ax) }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/**
 * Type 0x26 hp 4 — Stage 5's car (`FUN_00486030`, with `FUN_004670b0`'s windshield task `FUN_004671b0`). By camera
 * path: 0xde parks it at (528.4, −0.1, −308.2) yaw 0xa16d; 0xdf / 0xe0 / 0xe1 / 0xe3 put it on object path 0x19c /
 * 0x19d / 0x19e / 0x19f at the camera time (at most the path's length); 0xde / 0xe4 / 0xdf keep the shadow at the default
 * floor. +0x1354 (yaw the camera's + 0x8000 instead of the path's) is set / cleared at fixed camera times. Drawn: 0x8f8 and
 * 0x14d8, then its parts in its frame — 0x8ca at (−4.675, 0, 0.239) + (0, 9, 6) turned rotX 0xd000; 0x8fe at
 * (0, 10.739, 11.402) rotX −0x1c00 · rotZ 0x4000 · rotX 0x1c00; 0x8c7 at (−10.07, 6.177, 6.85); 0x8c4 at (10.077, 6.211,
 * 6.83); 0x1609 at (0, 3.85, 16.22) and 0x160a at (0, 3.85, −12.67) — and the shadow 0x14d9. The windshield 0x8fa;
 * at flag 0xd it is 0x8fb and 45 pieces 0x8cb… (@005b7edc · 0.001; vx x · 0.1, vy 0.5 less 0.02722 a frame, z − 0.5 a
 * frame; spinning ±0x200 a frame) for 60 frames. Flag 0xe0 removes both.
 */
export class Stage5Car implements GameObject {
  dead?: boolean;
  private pos: Vec3 = [0, 0, 0];
  private angles: Vec3 = [0, 0, 0];
  private onFloor = false;
  private faceCam = false;
  private items: DrawItem[] = [];
  private broken = false;
  private bt = 0;
  private pieces?: { p: Vec3; vx: number; vy: number; a: Vec3; da: Vec3 }[];

  update(w: World) {
    if (w.flags[0xe0]) {
      this.dead = true;
      return;
    }
    const cam = w.camPath, t = w.camTime;
    const set = (on: number[], off: number[]) => {
      if (on.includes(t)) this.faceCam = true;
      if (off.includes(t)) this.faceCam = false;
    };
    let path = -1;
    if (cam === 0xde) {
      this.pos = [f32(528.4), f32(-0.1), f32(-308.2)];
      this.angles = [0, 0xa16d, 0];
      this.onFloor = true;
    } else if (cam === 0xe4) this.onFloor = true;
    else if (cam === 0xdf) {
      this.onFloor = true;
      path = 0x19c;
    } else if (cam === 0xe0) {
      this.onFloor = false;
      path = 0x19d;
      set([100], [200]);
    } else if (cam === 0xe1) {
      this.onFloor = false;
      path = 0x19e;
      set([0x276, 0x46], [0x3ca, 0xe6]);
    } else if (cam === 0xe3) {
      this.onFloor = false;
      path = 0x19f;
      set([0x1d6, 0x50], [0x4bf, 0x140]);
    }
    if (path >= 0) {
      const s = w.path(path, Math.min(t, w.pathLength(path)));
      if (s) {
        this.pos = [...s.pos];
        this.angles = [s.angles[0], this.faceCam ? (w.camYaw + 0x8000) | 0 : s.angles[1], s.angles[2]];
      }
    }
    const [ax, ay, az] = this.angles;
    const base = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), ...this.pos), az), ay), ax);
    const at = (x: number, y: number, z: number) => translateLocal(base, f32(x), f32(y), f32(z));
    this.items = [
      { model: 0x8f8, world: base },
      { model: 0x14d8, world: base },
      { model: 0x8ca, world: rotateXLocal(translateLocal(at(-4.675, 0, 0.239), 0, 9, 6), 0xd000) },
      { model: 0x8fe, world: rotateXLocal(rotateZLocal(rotateXLocal(at(0, 10.739, 11.402), -0x1c00 & 0xffff), 0x4000), 0x1c00) },
      { model: 0x8c7, world: at(-10.07, 6.177, 6.85) },
      { model: 0x8c4, world: at(10.077, 6.211, 6.83) },
      { model: 0x1609, world: at(0, 3.85, 16.22) },
      { model: 0x160a, world: at(0, 3.85, -12.67) },
    ];
    const fy = this.onFloor ? (w.defaultFloor ?? this.pos[1]) : this.pos[1];
    this.items.push({ model: 0x14d9, world: rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(identity(), this.pos[0], fy, this.pos[2]), az), ay), ax) });
    // the windshield task (FUN_004671b0, render group 0xf)
    if (w.flags[0xd] && !this.broken) {
      this.broken = true;
      const pe = w.pe;
      this.pieces = Array.from({ length: 0x2d }, (_, i) => {
        const e = 0x005b7edc + i * 6;
        const p: Vec3 = pe ? [f32(pe.i16(e) * f32(0.001)), f32(pe.i16(e + 2) * f32(0.001)), f32(pe.i16(e + 4) * f32(0.001))] : [0, 0, 0];
        return { p, vx: f32(p[0] * f32(0.1)), vy: 0.5, a: [0, 0, 0], da: [(w.rand() % 0x401) - 0x200, (w.rand() % 0x401) - 0x200, (w.rand() % 0x401) - 0x200] };
      });
    }
    if (!this.broken) this.items.push({ model: 0x8fa, world: base, group: 0xf });
    else {
      this.items.push({ model: 0x8fb, world: base, group: 0xf });
      if (this.bt++ < 0x3c && this.pieces) {
        this.pieces.forEach((q, i) => {
          q.vy = f32(q.vy - f32(0.02722));
          q.p[0] = f32(q.p[0] + q.vx);
          q.p[1] = f32(q.p[1] + q.vy);
          q.p[2] = f32(q.p[2] - 0.5);
          q.a = [(q.a[0] + q.da[0]) | 0, (q.a[1] + q.da[1]) | 0, (q.a[2] + q.da[2]) | 0];
          const m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(base, ...q.p), q.a[2]), q.a[1]), q.a[0]);
          this.items.push({ model: 0x8cb + i, world: m, group: 0xf });
        });
      }
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
