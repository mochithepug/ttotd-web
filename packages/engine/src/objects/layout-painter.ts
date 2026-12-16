/**
 * The exe's screen layouts (formats/layout.ts) as the drill results page uses them — the functions keep a current
 * (sprite, layout, alpha) and change the layouts in place (they are globals in the exe; here copies per painter):
 *   FUN_00495e60(layout, e, on): element e shown / hidden (−1: every one).
 *   FUN_00495eb0(layout, e, table, d): element e drawn as the table's element d (+0x23 set, +8 / +0xc the table).
 *   FUN_00495f00(layout, e, n, keepZeros, table, v): v's n digits, the last at e + n − 1; leading zeros hidden unless
 *     keepZeros (the units always shown).
 *   FUN_004a3210(layout, e, text, n): elements e … e + n − 1 hidden, then a character per element from @005d53a0 by
 *     FUN_004a32c0 (A–Z 0–25, a–z 26–51, the 28 characters @005e9c3c from 0x34; a space is left hidden; anything else
 *     reads as 0, "A"); "\n" moves on to the next multiple of 15.
 *   FUN_00495de0(sprite, layout, alpha) the current; FUN_00495e30(e, n) / FUN_00495e00(e) draw from it;
 *   FUN_00495d50 / FUN_00495da0 / FUN_00495c50: an element shown → its texture rectangle (the table's when one is set)
 *     of the sprite's texture at (x, y), drawn the rectangle's share of the texture (w, h), at z 30.2 − e · 1e-5, alpha
 *     × the texture entry's factor, anchor flags from the texture entry.
 */
import type { PeImage } from '@ttotd/formats';
import type { World } from '../core/object.ts';
import type { Sprite2D } from './training.ts';

const f32 = Math.fround;

interface Element {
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
  /** +0x23: drawn as a table's element. */
  ref?: { table: number; index: number };
}

interface Layout {
  elements: Element[];
  alphas: number[];
  anchors: number[];
}

/** FUN_004a3210's character table and FUN_004a32c0's extra characters. */
const CHAR_TABLE = 0x005d53a0;
const CHARS = 0x005e9c3c;

export class LayoutPainter {
  private readonly layouts = new Map<number, Layout>();
  private cur: { sprite: number; addr: number; alpha: number } = { sprite: 0, addr: 0, alpha: 1 };

  private readonly pe: PeImage;

  constructor(pe: PeImage) {
    this.pe = pe;
  }

  private layout(addr: number): Layout {
    let l = this.layouts.get(addr);
    if (l) return l;
    const pe = this.pe, count = pe.i32(addr + 4), arr = pe.u32(addr + 8), texCount = pe.i32(addr + 0xc), tex = pe.u32(addr + 0x10);
    const elements: Element[] = [];
    for (let i = 0; i < count; i++) {
      const e = arr + i * 0x24, linked = pe.u8(e + 0x23) !== 0;
      elements.push({
        x: pe.i32(e), y: pe.i32(e + 4), u0: pe.f32(e + 8), v0: pe.f32(e + 0xc), u1: pe.f32(e + 0x10), v1: pe.f32(e + 0x14),
        w: pe.f32(e + 0x18), h: pe.f32(e + 0x1c), texture: pe.i16(e + 0x20), shown: pe.u8(e + 0x22) !== 0,
        ref: linked ? { table: pe.u32(e + 8), index: pe.i32(e + 0xc) } : undefined,
      });
    }
    const n = Math.max(0, texCount);
    l = {
      elements,
      alphas: Array.from({ length: n }, (_, k) => pe.f32(tex + k * 0xc + 4)),
      anchors: Array.from({ length: n }, (_, k) => pe.i32(tex + k * 0xc + 8)),
    };
    this.layouts.set(addr, l);
    return l;
  }

  /** Element e's shown flag (+0x22). */
  isShown(addr: number, e: number): boolean {
    return this.layout(addr).elements[e]?.shown ?? false;
  }

  /** Element e's x (+0). */
  x(addr: number, e: number): number {
    return this.layout(addr).elements[e]?.x ?? 0;
  }

  /** Element e's x written (FUN_004a3570 / FUN_004a37d0 move elements in place). */
  setX(addr: number, e: number, x: number) {
    const el = this.layout(addr).elements[e];
    if (el) el.x = x;
  }

  /** FUN_00495e60. */
  show(addr: number, e: number, on: boolean) {
    const els = this.layout(addr).elements;
    if (e === -1) for (const x of els) x.shown = on;
    else if (e >= 0 && e < els.length) els[e]!.shown = on;
  }

  /** FUN_00495eb0. */
  setDigit(addr: number, e: number, table: number, d: number) {
    const l = this.layout(addr), t = this.layout(table);
    if (e < l.elements.length && d < t.elements.length) l.elements[e]!.ref = { table, index: d };
  }

  /** FUN_00495f00. */
  setNumber(addr: number, e: number, n: number, keepZeros: boolean, table: number, v: number) {
    const l = this.layout(addr);
    if (n <= 0 || e - 1 + n >= l.elements.length) return;
    let at = e - 1 + n, unit = 1, mod = 10;
    for (let k = 0; k < n; k++) {
      const d = Math.trunc((v % mod) / unit);
      this.setDigit(addr, at, table, d);
      this.show(addr, at, keepZeros || k === 0 || v >= 1);
      v -= d * unit;
      at--;
      unit = mod;
      mod *= 10;
    }
  }

  /** FUN_004a3210. */
  text(addr: number, e: number, s: string, n: number) {
    for (let k = 0; k < n; k++) this.show(addr, e + k, false);
    let col = 0;
    for (let k = 0, i = 0; k < n && i < s.length; k++) {
      const c = s.charCodeAt(i++);
      if (c === 10) {
        col += 0xf - (col % 0xf);
        continue;
      }
      const d = this.charIndex(c);
      if (d !== -1) {
        this.setDigit(addr, e + col, CHAR_TABLE, d);
        this.show(addr, e + col, true);
      }
      col++;
    }
  }

  /** FUN_004a32c0. */
  private charIndex(c: number): number {
    if (c > 0x40 && c < 0x5b) return c - 0x41;
    if (c > 0x60 && c < 0x7b) return c - 0x47;
    for (let k = 0; k < 0x1c; k++) if (this.pe.u8(CHARS + k) === c) return k + 0x34;
    return c === 0x20 ? -1 : 0;
  }

  /** FUN_00495de0. */
  use(sprite: number, addr: number, alpha: number) {
    this.cur = { sprite, addr, alpha };
  }

  /** FUN_00495e30. */
  draw(w: World, e: number, n: number) {
    this.drawRange(w, this.cur.sprite, this.cur.addr, e, n, this.cur.alpha);
  }

  /** FUN_00495e00. */
  drawOne(w: World, e: number) {
    this.element(w, this.cur.sprite, this.cur.addr, e, this.cur.alpha);
  }

  /** FUN_00495d50. */
  drawRange(w: World, sprite: number, addr: number, e: number, n: number, alpha: number) {
    for (let k = 0; k < n; k++) this.element(w, sprite, addr, e + k, alpha);
  }

  /** FUN_00495da0. */
  drawAll(w: World, sprite: number, addr: number, alpha: number) {
    this.drawRange(w, sprite, addr, 0, this.layout(addr).elements.length, alpha);
  }

  /** FUN_00495c50. */
  element(w: World, sprite: number, addr: number, e: number, alpha: number) {
    const l = this.layout(addr), el = l.elements[e];
    if (!el || !el.shown) return;
    let src = el, owner = l;
    if (el.ref) {
      owner = this.layout(el.ref.table);
      const r = owner.elements[el.ref.index];
      if (!r) return;
      src = r;
    }
    const a = f32(alpha * (owner.alphas[src.texture] ?? 1));
    const s: Sprite2D = {
      id: sprite, x: el.x, y: el.y, z: f32(f32(30.2) - e * f32(1e-5)), alpha: a, anchor: owner.anchors[src.texture] ?? 5,
      uv: [src.u0, src.v0, src.u1, src.v1], size: [src.w, src.h],
    };
    (w.sprites2d ??= []).push(s);
  }
}
