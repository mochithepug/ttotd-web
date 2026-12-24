/**
 * The game's random numbers: MSVC `rand()` (crt_rand), seed × 214013 + 2531011, bits 16–30. The exe
 * seeds it at a stage's start with the frames counted so far (seed_rng), 0 for the demo; the web game likewise by the
 * clock (web/src/game.ts). Each behaviour draws the same number of values in the same order as the exe.
 */
export class CrtRand {
  private seed: number;
  constructor(seed = 1) {
    this.seed = seed >>> 0;
  }
  next(): number {
    this.seed = (Math.imul(this.seed, 214013) + 2531011) >>> 0;
    return (this.seed >>> 16) & 0x7fff;
  }
}
