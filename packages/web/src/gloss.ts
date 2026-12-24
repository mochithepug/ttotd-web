import type { PolModel } from '@ttotd/formats';

/** How a glossy part is drawn (renderer GLOSS_FS, uGloss): paint under a clear coat, or bare chrome. */
export const Gloss = { PAINT: 1, CHROME: 2 } as const;
const { PAINT, CHROME } = Gloss;

/**
 * Glossy paint and chrome (the port's own), by model and texture: Stage 3's boats (0x1aeb: hull, rails, windscreen frame),
 * the players' white car of the opening (0x1603, its doors and wheels), Stage 2's red cars (0x2b, and 0x2d with its door and wheels; not the burnt ones) and
 * Stage 5's (0x8f8, 0x1e53). Not their seats, dashboards and soft tops.
 */
const GLOSS: Readonly<Record<number, Readonly<Record<number, number>>>> = {
  0x1aeb: { 2: PAINT, 3: PAINT, 11: PAINT, 12: PAINT, 4: CHROME, 5: CHROME },
  0x1603: { 0: PAINT, 1: PAINT, 2: PAINT, 6: PAINT },
  0x1604: { 6: PAINT },
  0x1606: { 6: PAINT },
  0x1609: { 7: CHROME },
  0x160a: { 7: CHROME },
  0x2b: { 24: PAINT, 25: PAINT, 29: PAINT, 33: PAINT, 37: CHROME },
  0x2d: { 0: PAINT, 1: PAINT, 2: PAINT, 24: PAINT },
  0x2f: { 24: PAINT, 33: PAINT },
  0x31: { 37: CHROME },
  0x34: { 37: CHROME },
  0x8f8: { 10: PAINT, 11: PAINT, 14: PAINT },
  0x1e53: { 11: PAINT, 12: PAINT, 13: PAINT },
};

/** Marks model `id`'s glossy parts, before its upload. */
export function markGloss(m: PolModel, id: number) {
  if (GLOSS[id]) m.gloss = GLOSS[id];
}
