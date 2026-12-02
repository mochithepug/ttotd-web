/**
 * Screen layouts in the exe (the results screen @005bbeb0, its digit tables @005c0b88 …): a header {+4 element count,
 * +8 elements, +0xc texture count, +0x10 textures}, elements of 0x24 bytes: i32 x, y (640×480, top-left), f32 u0, v0,
 * u1, v1 (texture rectangle, v counted from the bottom — FUN_00495c50 hands 1 − v1 … 1 − v0 to the sprite draw),
 * f32 w, h (= u1 − u0, v1 − v0: the drawn size as a fraction of the texture), i16 +0x20 texture entry, u8 +0x22
 * shown, u8 +0x23 "a digit table's element is used" (then +8 = the table, +0xc = its element — FUN_00495eb0).
 * Texture entries (0xc bytes): f32 (unused here), f32 alpha factor, i32 anchor flags (5: top-left).
 * Drawn by FUN_00495da0(sprite, layout, alpha) → FUN_00495c50 per shown element: the sprite's texture (the results
 * screen: 0x240) cut to the rectangle, at z 30.2 − index · 1e-5.
 */
import type { PeImage } from './pe.ts';

export interface LayoutElement {
  x: number;
  y: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
  w: number;
  h: number;
  texture: number;
  shown: boolean;
}

export interface ScreenLayout {
  addr: number;
  elements: LayoutElement[];
  /** Alpha factor per texture entry. */
  alphas: number[];
}

export function readLayout(pe: PeImage, addr: number): ScreenLayout {
  const count = pe.i32(addr + 4), arr = pe.u32(addr + 8);
  const texCount = pe.i32(addr + 0xc), texList = pe.u32(addr + 0x10);
  const elements: LayoutElement[] = [];
  for (let i = 0; i < count; i++) {
    const e = arr + i * 0x24;
    elements.push({
      x: pe.i32(e),
      y: pe.i32(e + 4),
      u0: pe.f32(e + 8),
      v0: pe.f32(e + 0xc),
      u1: pe.f32(e + 0x10),
      v1: pe.f32(e + 0x14),
      w: pe.f32(e + 0x18),
      h: pe.f32(e + 0x1c),
      texture: pe.i16(e + 0x20),
      shown: pe.u8(e + 0x22) !== 0,
    });
  }
  const alphas = Array.from({ length: Math.max(0, texCount) }, (_, k) => pe.f32(texList + k * 0xc + 4));
  return { addr, elements, alphas };
}
