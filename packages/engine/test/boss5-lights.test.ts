/** The Stage 5 boss's lights and last-phase effects, and Training mode's dimming (needs TTOTD_DIR). */
import { describe, expect, it } from 'vitest';
import { loadScene } from './scene.ts';
import { Stage5Boss } from '../src/objects/t32-boss5.ts';

const dir = process.env.TTOTD_DIR;

describe.skipIf(!dir)('Stage 5 boss: lights', () => {
  it('flashes when hit, turns the lights, shows its aura, sparks and the minions trails, and leaves nothing behind', () => {
    const sc = loadScene(dir!, 5, 7, Infinity, true);
    sc.world.stage = 5;
    const seen = { red: 0, black: 0, warm: 0, aura: 0, sparks: 0, trails: 0, dimMinion: 0 };
    const pitches = new Set<number>();
    let most = 0, words = 0, balls = 0;
    for (let f = 0; f < 14000 && !sc.player.done; f++) {
      for (const p of sc.world.players!) p.lives = 5;
      if (f % 60 === 0 && !sc.stepper.keys.length) {
        const b = sc.boxes.boxes.filter((q) => q.shown && q.word);
        const x = b.find((q) => q.typed > 0) ?? b[0];
        if (x) sc.type([...(x.word ?? '')].slice(x.typed).filter((c) => c !== ' ').join(''));
      }
      sc.step(false);
      const boss = sc.objects.map((o) => o.obj).find((o) => o instanceof Stage5Boss) as Stage5Boss | undefined;
      const c = boss?.draw()[0]?.lightTint?.color;
      if (c && c[1] === 0) c[0] ? seen.red++ : seen.black++;
      if (c && c[1] > 0.7) seen.warm++, pitches.add(sc.player.light1.pitch);
      let live = 0;
      for (const { obj } of sc.objects) {
        const n = obj.constructor.name;
        if (n === 'Boss5Aura') seen.aura++;
        if (n === 'Boss5Spark') seen.sparks++, live++;
        if (n === 'MinionTrail') seen.trails++, live++;
        for (const d of obj.draw?.(sc.world) ?? []) for (const v of d.world) if (!Number.isFinite(v)) throw new Error(`${n}: not a number`);
      }
      most = Math.max(most, live);
      const thrown = sc.objects.filter(({ obj }) => obj.constructor.name === 'Boss5Minion').length;
      if (boss && thrown > 1) {
        balls = Math.max(balls, thrown);
        words = Math.max(words, sc.boxes.boxes.filter((q) => q.shown && q.word).length);
      }
    }
    expect(sc.player.done).toBe(true);
    expect(seen.red).toBeGreaterThan(20);
    expect(seen.black).toBeGreaterThan(20);
    expect(seen.warm).toBeGreaterThan(100);
    expect(pitches.size).toBeGreaterThan(20);
    expect(seen.aura).toBeGreaterThan(500);
    expect(seen.sparks).toBeGreaterThan(500);
    expect(seen.trails).toBeGreaterThan(200);
    expect(most).toBeLessThan(400);
    expect(balls).toBeGreaterThan(8); // a throw: ten balls, only the first three with a word
    expect(words).toBe(3);
    expect(sc.objects.some(({ obj }) => /^(Boss5(Aura|Spark|Minion)|MinionTrail)$/.test(obj.constructor.name))).toBe(false);
  }, 60000);
});
