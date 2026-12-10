/**
 * The results book (`FUN_00498610(book, pos, flags)` — Drill mode's results, @005e9e40; the records screens' others not
 * ported). A book {pages: i8 codes, n}; code c → model @0058ceb8[c]. Models in view space at T(0, 0, −17) · rotY(a)
 * (`FUN_00498530`). pos: 0 closed … 1 page 1 … n page n … n + 1 closed again (kept below n + 1 − 0.001); i = trunc(pos),
 * f its fraction.
 *   Light colour (FUN_004c2b30) 2f while pos < 0.5, 2(1 − f) past n + 0.5, else 1: the book fades in and out.
 *   The left cover 0x2a5 at f · −65536 while pos < 0.5, else −0x8000; the right one 0x2a6 at 0x8000 below n + 0.5, else
 *   (f − 0.5) · −65536 + 32768.
 *   Opening (pos < 1): for k = 1 … 5 a leaf at t = f − 0.1k − 0.02 when 0 ≤ t ≤ 0.5 (`FUN_00498570(2t, 0, page 1,
 *   page 0)`), page 1 at 0x8000; the contents' alpha (f − 0.85) · 6.667 past 0.85.
 *   Closing (pos > n): k = 0 … 4 at t = f − 0.1k (pages 2n − 1, 2n − 2), page 2n − 2 at 0x8000; alpha 1 − 6.667f below
 *   0.15.
 *   Between: page 2i − 2 at 0x8000 while f < 0.9, page 2i + 1 while f > 0.1, the turning leaf `FUN_00498570(f, flags &
 *   0x800, page 2i − 1, page 2i)`; alpha 1 − 6.667f below 0.15, (f − 0.85) · 6.667 past 0.85, else 0.
 *   `FUN_00498570(t, back, A, B)`: A at 32768 · (1 − t) while t < 0.36 (back: 0.64), else B at −32768 · t. A page model
 *   lies on one side of the spine (even codes x > 0, odd x < 0), facing −z: at 0x8000 it faces the camera.
 *   Flags: 1 / 2 layouts 0x5e8a78 / 0x5e8bc0's element 0; 4 / 8 sprite 0xac3, 0x10 / 0x20 0xac4, 0x40 / 0x80 0xac5 at
 *   (106 / 406, 34), z 0.2 — all at the contents' alpha.
 */
import { identity, rotateYLocal, translateLocal, type PeImage } from '@ttotd/formats';
import type { DrawItem, World } from '../core/object.ts';
import type { LayoutPainter } from './layout-painter.ts';

const f32 = Math.fround;
const MODELS = 0x0058ceb8;

function leaf(items: DrawItem[], angle: number, model: number) {
  items.push({ model, world: rotateYLocal(translateLocal(identity(), 0, 0, -17), angle & 0xffff) });
}

/** FUN_00498570: below the threshold (0.36; `back` 0.64) A at 32768 · (1 − t), else B at −32768 · t. */
function turn(items: DrawItem[], t: number, back: boolean, a: number, b: number) {
  if (t < (back ? f32(0.64) : f32(0.36))) leaf(items, Math.trunc(f32(32768 - f32(t * 32768))), a);
  else leaf(items, Math.trunc(f32(t * -32768)), b);
}

/** FUN_00498610: the book's models (w.viewItems) and overlays; returns the contents' alpha. */
export function drawBook(w: World, pe: PeImage, book: number, pos: number, flags: number, layouts?: LayoutPainter): number {
  const n = pe.i32(book + 4), codes = pe.u32(book);
  const M = (k: number) => pe.i32(MODELS + ((pe.u8(codes + k) << 24) >> 24) * 4);
  if (pos >= n + 1) pos = f32(n + 1 - f32(0.001));
  const i = Math.trunc(pos), f = f32(pos - i);
  let light = 1;
  if (pos < 0.5) light = f32(f + f);
  else if (n + 0.5 < pos) light = f32(2 * f32(1 - f));
  const items: DrawItem[] = [];
  leaf(items, pos < 0.5 ? Math.trunc(f32(f * -65536)) : -0x8000, 0x2a5);
  leaf(items, n + 0.5 > pos ? 0x8000 : Math.trunc(f32(f32(f32(f - 0.5) * -65536) + 32768)), 0x2a6);
  let alpha = 0;
  const k6 = f32(6.6666665);
  if (pos < 1) {
    for (let k = 1; k <= 5; k++) {
      const t = f32(f32(f - f32(k * f32(0.1))) - f32(0.02));
      if (t >= 0 && t <= 0.5) turn(items, f32(t + t), false, M(1), M(0));
    }
    leaf(items, 0x8000, M(1));
    if (f > f32(0.85)) alpha = f32(f32(f - f32(0.85)) * k6);
  } else if (pos > n) {
    for (let k = 0; k < 5; k++) {
      const t = f32(f - f32(k * f32(0.1)));
      if (t >= 0 && t <= 0.5) turn(items, f32(t + t), false, M(2 * n - 1), M(2 * n - 2));
    }
    leaf(items, 0x8000, M(2 * n - 2));
    if (f < f32(0.15)) alpha = f32(1 - f32(f * k6));
  } else {
    if (f < f32(0.9)) leaf(items, 0x8000, M(2 * i - 2));
    if (f > f32(0.1)) leaf(items, 0x8000, M(2 * i + 1));
    turn(items, f, (flags & 0x800) !== 0, M(2 * i - 1), M(2 * i));
    if (f < f32(0.15)) alpha = f32(1 - f32(f * k6));
    else if (f > f32(0.85)) alpha = f32(f32(f - f32(0.85)) * k6);
  }
  w.viewItems = { items, light };
  if (flags & 1) layouts?.element(w, 0xe29, 0x005e8a78, 0, alpha);
  if (flags & 2) layouts?.element(w, 0xe29, 0x005e8bc0, 0, alpha);
  const mark = (bit: number, id: number, x: number) => {
    if (flags & bit) (w.sprites2d ??= []).push({ id, x, y: 34, z: f32(0.2), alpha, anchor: 5 });
  };
  mark(4, 0xac3, 106);
  mark(8, 0xac3, 406);
  mark(0x10, 0xac4, 106);
  mark(0x20, 0xac4, 406);
  mark(0x40, 0xac5, 106);
  mark(0x80, 0xac5, 406);
  return alpha;
}
