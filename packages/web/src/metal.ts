import type { PolModel } from '@ttotd/formats';

/**
 * The Stage 1 boss's body (Stage 5's too), 0x2c0…0x2d0: its armour, rivets and axe are drawn as shiny metal (the port's
 * own, renderer METAL_FS), by their textures in char_adv04 — not its skin (6, 7) and clothes (11, 75 … 77).
 */
const ARMOUR = [3, 4, 5, 8, 9, 10, 12, 80];

/** Marks model `id`'s metal parts, before its upload. */
export function markMetal(m: PolModel, id: number) {
  if (id >= 0x2c0 && id <= 0x2d0) m.metal = ARMOUR;
}
