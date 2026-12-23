/**
 * A civilian's held item (re/notes/overview.md "Civilians' held items"). Script ops: 0x15 (`FUN_00482250`) picks a
 * record from a weighted list {i32 weight, record}… −1 with crt_rand; 0x14 (`FUN_004821c0`) attaches the pick, 0x13
 * (`FUN_00482140`) a given record, each with a flag mask. Record (32 words): joint, model, kind, rotX, rotY, rotZ,
 * the callback, then six rows {x, y, z, scale} (picked by civilian +0x82 — no op sets it: row 0).
 * Each frame (`FUN_00482370`, from the civilian task after its pose): the joint's matrix · rotX · rotZ · rotY ·
 * T(x, y, z) · S(scale) draws the model (kinds 3–6 also a second model at the same place, @ the switch below); then
 * the callback. When the civilian's segment flags hold the mask, the callback clears it and the item is gone:
 *   `FUN_004832e0` (the life record @00512ac8): a life for the player (`FUN_00484aa0`) and, when one was added,
 *     the "Life +1" window (`FUN_00483530` → `FUN_0040b270`);
 *   `FUN_00483380` (the others): a collection count (save data DAT_00a3bae0[kind] — no save data here) and a caption
 *     (`FUN_00467470(@00512a36[kind])` → task `FUN_00467360`, see GiftCaption).
 * One player (DAT_00a3b840 = 1): the item goes to that player — no rand call.
 * Not ported: the sounds, the second model of kinds 7–10 / 0xe–0x12 (drawn upright in view space).
 */
import { pickVictim } from '../core/two-players.ts';
import { identity, invert, mul, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4, type PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { addLife } from '../core/stats.ts';

const f32 = Math.fround;
const LIFE_CALLBACK = 0x004832e0;

/** FUN_00482250: a record from the weighted list at `list`. */
export function pickHeldItem(pe: PeImage, list: number, rand: () => number): number {
  let total = 0;
  for (let a = list; pe.i32(a) !== -1; a += 8) total += pe.i32(a);
  let a = list;
  for (let r = (rand() % total) - pe.i32(a); r > -1; r -= pe.i32(a)) a += 8;
  return pe.u32(a + 4);
}

/** The second model by kind (FUN_00482370's switch; kinds 3–6 at the same place). */
const SECOND: Record<number, number> = { 3: 0x10e2, 4: 0x10e4, 5: 0x10e6, 6: 0x10e0 };
/** Kinds whose second model faces the camera: the model and the height of its middle in the item's frame. */
const FACING: Record<number, [number, number]> = {
  7: [0x10bc, 6.5], 8: [0x10be, 6.5], 9: [0x10c0, 6.5], 0xa: [0x10ba, 6.5],
  0xe: [0x10d5, 2], 0xf: [0x10d6, 2], 0x10: [0x10c9, 2], 0x12: [0x10c8, 2],
};

export class HeldItems {
  private held: { rec: number; mask: number }[] = [];

  /** Ops 0x13 / 0x14. */
  attach(rec: number, mask: number) {
    this.held.push({ rec, mask: mask >>> 0 });
  }

  /**
   * FUN_00482370: the models at their joints and the callbacks. Returns the draw items and the segment flags with
   * the handed-over masks cleared.
   */
  step(w: World, pe: PeImage, joints: readonly ({ matrix: Mat4 } | undefined)[], segFlags: number): { items: DrawItem[]; segFlags: number } {
    const items: DrawItem[] = [];
    const keep: { rec: number; mask: number }[] = [];
    for (const h of this.held) {
      const r = h.rec, j = joints[pe.i32(r)];
      if (j) {
        const s = pe.f32(r + 28 + 12);
        let m = rotateYLocal(rotateZLocal(rotateXLocal(j.matrix, pe.i32(r + 12) & 0xffff), pe.i32(r + 20) & 0xffff), pe.i32(r + 16) & 0xffff);
        m = translateLocal(m, pe.f32(r + 28), pe.f32(r + 32), pe.f32(r + 36));
        if (s !== 1) m = scaleLocal(m, s, s, s);
        items.push({ model: pe.i32(r + 4), world: m });
        const second = SECOND[pe.i32(r + 8)];
        if (second) items.push({ model: second, world: m });
        const f = FACING[pe.i32(r + 8)];
        if (f) {
          const v = transformPoint(mul(m, w.view), [0, f[1], 0]);
          items.push({ model: f[0], world: mul(translateLocal(scaleLocal(translateLocal(identity(), v[0]!, v[1]!, v[2]!), s, s, s), 0, -f[1], 0), invert(w.view)) });
        }
      }
      if (segFlags & h.mask) {
        segFlags = (segFlags & ~h.mask) >>> 0;
        this.handOver(w, pe, r);
      } else keep.push(h);
    }
    this.held = keep;
    return { items, segFlags };
  }

  private handOver(w: World, pe: PeImage, rec: number) {
    // FUN_004832e0 / FUN_00483380: the player (civilian +0x6c) — one playing: that one; two: the one recorded, or at
    // random (the port keeps no rescuer: at random)
    const p = pickVictim(w);
    const me = w.players?.[p];
    if (pe.u32(rec + 24) === LIFE_CALLBACK) {
      // FUN_00484aa0: a life up to 5 (else +150 points); only when one was added FUN_00483530 → FUN_0040b270: the
      // "Life +1" message window (player 1: sprite 0xbe9, as the street's life box; player 2: 0xbea)
      if (me && addLife(w, p)) w.itemMessages?.push(1, 0, p === 0 ? 0xbe9 : 0xbea);
      return;
    }
    // FUN_00483380: the collection count is save data (not kept); the caption
    w.addObject?.(new GiftCaption(pe.i16(0x00512a36 + pe.i32(rec + 8) * 4)));
  }

  /** Every model a held item can draw (for preloading). */
  static models(pe: PeImage): number[] {
    const out = new Set<number>([...Object.values(SECOND), ...Object.values(FACING).map((f) => f[0])]);
    for (let r = 0x00512ac8; r <= 0x00513148; r += 0x80) out.add(pe.i32(r + 4));
    return [...out];
  }
}

export interface GiftCaptionView {
  id: number;
  alpha: number;
}

/**
 * FUN_00467360: the caption for 150 frames — sprite `id` centred at (320, 378) and 0x652 at (322, 410); alpha 1, from
 * frame 135 (150 − t) / 15. Ends after frame 150 (the exe draws that last frame too, at a negative alpha: unseen).
 */
export class GiftCaption implements GameObject {
  dead?: boolean;
  private t = 0;
  private readonly id: number;

  constructor(id: number) {
    this.id = id;
  }

  update(w: World) {
    const t = ++this.t;
    if (t > 0x96) this.dead = true;
    w.giftCaption = this.dead ? undefined : { id: this.id, alpha: t < 0x87 ? 1 : f32((0x96 - t) * f32(1 / 15)) };
  }

  draw(): DrawItem[] {
    return [];
  }
}
