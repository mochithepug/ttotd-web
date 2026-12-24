import type { PolModel } from '@ttotd/formats';

/** How a part of the demon is drawn (renderer FLESH_FS, uFlesh). */
export const Flesh = { SKIN: 1, WING: 2, FACE: 3 } as const;

/**
 * The Stage 1 boss's flying demon (Stage 5's too), body 0x2d1…0x2f1 and wings 0x2f2…0x2f9: damp skin, wings the light
 * shines through and embers in the eye sockets (the port's own), by their textures in char_adv04 — not its hair (73),
 * mouth (78) and tongue (74).
 */
const DEMON: Readonly<Record<number, number>> = {
  13: Flesh.SKIN, 14: Flesh.SKIN, 15: Flesh.SKIN, 17: Flesh.SKIN, 18: Flesh.SKIN, 19: Flesh.SKIN, 20: Flesh.SKIN, 21: Flesh.SKIN, 22: Flesh.SKIN,
  16: Flesh.FACE,
  23: Flesh.WING,
};

/** Marks model `id`'s flesh, before its upload. */
export function markFlesh(m: PolModel, id: number) {
  if (id >= 0x2d1 && id <= 0x2f9) m.flesh = DEMON;
}
