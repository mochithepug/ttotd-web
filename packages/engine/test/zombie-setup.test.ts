/** Zombie set-up (FUN_00441f90): the unseen ones of Stage 6, the humming weapons, a thrower that stays; Stage 5's boss. */
import { describe, expect, it } from 'vitest';
import { BossBody, Zombie } from '../src/index.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

/** Plays a block, typing every word shown; `each` sees every frame. Returns the sounds with their frames. */
function play(stage: number, block: number, frames: number, each: (s: ReturnType<typeof loadScene>, n: number) => boolean | void, type = true) {
  const s = loadScene(dir!, stage, block, Infinity);
  s.world.screen = 6;
  const sounds: [number, number][] = [], old = s.world.sound;
  let n = 0;
  s.world.sound = (id) => {
    sounds.push([id, n]);
    old?.call(s.world, id);
  };
  for (; n < frames && !s.player.done; n++) {
    for (const q of s.world.players ?? []) q.lives = 5;
    if (type && n % 40 === 0) {
      const b = s.boxes.boxes.find((x) => x.shown && x.typed === 0 && x.word);
      if (b?.word) s.type(b.word);
    }
    s.step();
    if (each(s, n)) break;
  }
  return { s, sounds, n };
}
type Peek = { skeleton: number; kind: number; flags: number; state: number; behaviour: number; staysPut: boolean; dead?: boolean; draw(): { model: number; alpha?: number }[] };
const zombies = (s: ReturnType<typeof loadScene>) => s.objects.map((o) => o.obj).filter((o) => o instanceof Zombie) as unknown as Peek[];

describe.skipIf(!dir)('zombie set-up', () => {
  it('Stage 6: skeleton 18 is unseen at first, then shows itself; its outer figure fades', () => {
    let first: number | undefined, solid: number | undefined, outer = 0, last = 1;
    const { sounds } = play(6, 0, 12000, (s, n) => {
      const z = zombies(s).find((q) => q.skeleton === 0x12);
      if (!z) return;
      const alpha = z.draw().find((d) => d.model === 0x1fb9)?.alpha;
      if (first === undefined) {
        first = n;
        expect(z.flags & 0x100).toBe(0x100);
        expect(alpha).toBe(0);
      }
      const fig = s.objects.map((o) => o.obj).find((o) => o.constructor.name === 'OuterFigure') as unknown as Peek | undefined;
      const a = fig?.draw()[0]?.alpha;
      if (a !== undefined) {
        outer++;
        expect(a).toBeLessThanOrEqual(last);
        last = a;
      }
      if (alpha === undefined) {
        solid = n;
        expect(z.flags & 0x100).toBe(0);
        return true;
      }
    });
    expect(first).toBeDefined();
    expect(outer).toBeGreaterThan(5);
    expect(solid).toBeDefined();
    expect(solid! - first!).toBeLessThanOrEqual(131);
    expect(sounds.some(([id, n]) => id === 0x2225a9 && n === solid)).toBe(true);
  });

  it('Stage 2: one chainsaw loop for all, off when the last stops', () => {
    const { sounds } = play(2, 8, 20000, () => {});
    const on = sounds.filter(([id]) => id === 0x4d17a9), off = sounds.filter(([id]) => id === 0x4e17a9);
    expect(on.length).toBeGreaterThan(0);
    expect(off.length).toBe(on.length);
    expect(off[0]![1]).toBeGreaterThan(on[0]![1]);
  });

  it('Stage 3 block 9: a thrower with empty hands stays, counted out and without its word', () => {
    let stood = 0;
    play(3, 9, 9000, (s) => {
      const z = zombies(s).find((q) => q.staysPut);
      if (z?.behaviour !== 33 || z.state !== 6) return;
      stood++;
      expect(z.flags & 0x10100).toBe(0x10100);
      expect(s.world.enemies).toBe(0);
    }, false);
    expect(stood).toBeGreaterThan(0);
  });

  it("Stage 5's boss body stays in its own arena", () => {
    let fought = 0;
    const { sounds } = play(5, 1, 6000, (s) => {
      const b = s.objects.map((o) => o.obj).find((o) => o instanceof BossBody) as unknown as { behaviour: number; place: { pos: number[] } } | undefined;
      if (b?.behaviour !== 1) return;
      fought++;
      expect(b.place.pos[0]).toBeGreaterThanOrEqual(550);
      expect(b.place.pos[0]).toBeLessThanOrEqual(610);
      expect(b.place.pos[2]).toBeGreaterThanOrEqual(-1200);
      expect(b.place.pos[2]).toBeLessThan(-1100);
      return fought > 600;
    }, false);
    expect(fought).toBeGreaterThan(100);
    expect(sounds.some(([id]) => id === 0x2523a9)).toBe(true);
    expect(sounds.some(([id]) => id === 0x218a9)).toBe(false);
  });
});
