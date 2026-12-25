/**
 * The shot marker — the flash where a typed letter's bullet goes (`FUN_00487aa0` records it when the trigger fires,
 * `FUN_004876e0` draws it from the player task; render mode 0xF). Six slots per player (DAT_00a11600, 0x30 bytes):
 * view position (cursor x / P, cursor y / P, −1), angles from FUN_0040bd10 of that direction (yaw + 0x8000, −pitch),
 * a frame counter; shown while the counter ≤ 8. Each frame: T(pos) · rotY(yaw) · rotX(pitch) in view space, the
 * model @005b99e8[player] + frame at scale 0.05 and then @005b99ec[player] + frame at a further 0.25 (0.375 for type 4;
 * type 3 none). Player 1: 0x175… and 0xBAD…, player 2: 0x17F… and 0xBBB…. The shells it also draws (DAT_00a11360): nothing in the
 * exe ever starts one (their slots are only cleared).
 */
import { identity, invert, lookAngles, mul, rotateXLocal, rotateYLocal, scaleLocal, translateLocal } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

/**
 * The glow (0xBAD…) is stronger than the exe's: it starts at 0.8 instead of 0.44 and fades at the same pace (0.14 → 0.25
 * at the end), as the user asked — pictures of the original on another machine show it far brighter than the PC exe does.
 */
const GLOW = 0.8 / 0.44;

interface Mark {
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  frame: number;
}

export class ShotMarks implements GameObject {
  /** Six of each player's (DAT_00a11600 + 0x120 · player). */
  private marks: Mark[][] = [[], []];
  private items: DrawItem[] = [];
  private next = [0, 0];

  /** FUN_00487aa0 for a player's shot through screen point (x, y). */
  add(x: number, y: number, projScale: number, player = 0) {
    this.addView([x / projScale, y / projScale, -1], player);
  }

  /** A mark at view-space point `v` on the depth −1 plane (FUN_004ad2a0 projects a joint there). */
  addView(v: [number, number, number], player = 0) {
    const [pitch, yaw] = lookAngles(v[0], v[1], v[2]);
    this.marks[player]![this.next[player]!] = { pos: v, yaw: (yaw + 0x8000) & 0xffff, pitch: -pitch, frame: 0 };
    this.next[player] = (this.next[player]! + 1) % 6;
  }

  update(w: Pick<World, 'pe' | 'view'> & Partial<Pick<World, 'drill' | 'flags'>>) {
    this.items = [];
    const pe = w.pe;
    if (!pe || (w.drill && w.flags?.[0xf2])) return; // FUN_00483770: none once a drill is over
    const inv = invert(w.view);
    for (const [player, marks] of this.marks.entries()) for (const m of marks) {
      if (!m || m.frame > 8) continue;
      const inner = pe.i16(0x005b99e8 + player * 2), outer = pe.i16(0x005b99ec + player * 2);
      const base = rotateXLocal(rotateYLocal(translateLocal(identity(), ...m.pos), m.yaw), m.pitch);
      // the second scale is applied on top of the first (no pop in between): 0.05 · 0.25
      const s1 = scaleLocal(base, 0.05, 0.05, 0.05);
      this.items.push({ model: inner + m.frame, world: mul(s1, inv) });
      this.items.push({ model: outer + m.frame, world: mul(scaleLocal(s1, 0.25, 0.25, 0.25), inv), strength: GLOW });
      m.frame++;
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
