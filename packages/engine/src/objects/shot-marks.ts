/**
 * The shot marker — the flash where a typed letter's bullet goes (`FUN_00487aa0` records it when the trigger fires,
 * `FUN_004876e0` draws it from the player task; render mode 0xF). Six slots per player (DAT_00a11600, 0x30 bytes):
 * view position (cursor x / P, cursor y / P, −1), angles from FUN_0040bd10 of that direction (yaw + 0x8000, −pitch),
 * a frame counter; shown while the counter ≤ 8. Each frame: T(pos) · rotY(yaw) · rotX(pitch) in view space, the
 * model @005b99e8[player] + frame at scale 0.05 and then @005b99ec[player] + frame at a further 0.25 (0.375 for type 4;
 * type 3 none). Player 1: 0x175… and 0xBAD…. Not ported: the shells (DAT_00a11360), player 2.
 */
import { identity, invert, lookAngles, mul, rotateXLocal, rotateYLocal, scaleLocal, translateLocal } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

interface Mark {
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  frame: number;
}

export class ShotMarks implements GameObject {
  private marks: Mark[] = [];
  private items: DrawItem[] = [];
  private next = 0;

  /** FUN_00487aa0 for player 1's shot through screen point (x, y). */
  add(x: number, y: number, projScale: number) {
    this.addView([x / projScale, y / projScale, -1]);
  }

  /** A mark at view-space point `v` on the depth −1 plane (FUN_004ad2a0 projects a joint there). */
  addView(v: [number, number, number]) {
    const [pitch, yaw] = lookAngles(v[0], v[1], v[2]);
    this.marks[this.next] = { pos: v, yaw: (yaw + 0x8000) & 0xffff, pitch: -pitch, frame: 0 };
    this.next = (this.next + 1) % 6;
  }

  update(w: Pick<World, 'pe' | 'view'>) {
    this.items = [];
    const pe = w.pe;
    if (!pe) return;
    const inner = pe.i16(0x005b99e8), outer = pe.i16(0x005b99ec);
    const inv = invert(w.view);
    for (const m of this.marks) {
      if (!m || m.frame > 8) continue;
      const base = rotateXLocal(rotateYLocal(translateLocal(identity(), ...m.pos), m.yaw), m.pitch);
      // the second scale is applied on top of the first (no pop in between): 0.05 · 0.25
      const s1 = scaleLocal(base, 0.05, 0.05, 0.05);
      this.items.push({ model: inner + m.frame, world: mul(s1, inv) });
      this.items.push({ model: outer + m.frame, world: mul(scaleLocal(s1, 0.25, 0.25, 0.25), inv) });
      m.frame++;
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
