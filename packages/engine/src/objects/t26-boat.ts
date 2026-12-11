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
