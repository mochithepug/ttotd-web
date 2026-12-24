import type { PolModel } from '@ttotd/formats';

/** How a glossy part is drawn (renderer GLOSS_FS, uGloss): paint under a clear coat, bare chrome, worn steel, or brushed silver. */
export const Gloss = { PAINT: 1, CHROME: 2, STEEL: 3, SILVER: 4 } as const;
const { PAINT, CHROME, STEEL, SILVER } = Gloss;

const silver = (first: number, last: number, textures: readonly number[]) =>
  Array.from({ length: last - first + 1 }, (_, i) => [first + i, Object.fromEntries(textures.map((t) => [t, SILVER]))] as const);
/**
 * The silver enemies of Stage 6: skeleton 0x12 (znele.bin) but its brain (8), wires (9), red flesh (11) and glass; skeleton 3
 * with the electric swords (zndina.bin) but its visor (2), light (8), cables (13) and blades (14).
 */
const SILVER_SKIN = [
  ...silver(0x1fae, 0x1fbd, [0, 1, 2, 3, 4, 5, 6, 7, 10, 12, 13, 14]),
  ...silver(0x1f2b, 0x1f3e, [0, 1, 3, 4, 5, 6, 7, 9, 10, 11, 12]),
];

/** The axe zombies' things, in flight and in either hand: axes, toy hammer, ladle, knife, spatula, frying pan. Not the plunger and the leek. */
const THROWN: readonly (readonly [models: readonly number[], textures: Readonly<Record<number, number>>])[] = [
  [[0x271, 0x2217, 0x221f], { 20: STEEL }],
  [[0x224a, 0x2251], { 28: STEEL }],
  [[0x274, 0x221a, 0x2222], { 4: PAINT }],
  [[0x275, 0x221b, 0x2223], { 2: CHROME, 3: CHROME }],
  [[0x276, 0x224b, 0x2252], { 1: CHROME }],
  [[0x277, 0x224c, 0x2253], { 0: CHROME, 2: CHROME }],
  [[0x278, 0x224d, 0x2254], { 2: CHROME, 3: STEEL }],
];

/**
 * Glossy paint and chrome (the port's own), by model and texture: Stage 3's boats (0x1aeb: hull, rails, windscreen frame),
 * the players' white car of the opening (0x1603, its doors and wheels), Stage 2's red cars (0x2b, and 0x2d with
 * its door and wheels; not the burnt ones) and Stage 5's (0x8f8, 0x1e53). Not their seats, dashboards and soft tops.
 * Then what the axe zombies throw (THROWN) and the oil drums (0xa81 whole … 0xa87 pieces); not the wooden barrels.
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
  ...Object.fromEntries(THROWN.flatMap(([models, textures]) => models.map((id) => [id, textures]))),
  ...Object.fromEntries(SILVER_SKIN),
  ...Object.fromEntries([0xa81, 0xa82, 0xa83, 0xa84, 0xa85, 0xa86, 0xa87].map((id) => [id, { 0: STEEL }])),
};

/** Marks model `id`'s glossy parts, before its upload. */
export function markGloss(m: PolModel, id: number) {
  if (GLOSS[id]) m.gloss = GLOSS[id];
}
