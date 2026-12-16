import { describe, expect, it } from 'vitest';
import { bossBlock, BossSelect, clampBossRank, raiseLevel, type BossModeState } from '../src/objects/boss-mode.ts';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

function state(levels: number[] = []): BossModeState {
  return {
    levels: Array.from({ length: 12 }, (_, i) => levels[i] ?? 0),
    boss: 0,
    level: 0,
    chain: false,
    clockOn: false,
    time: 0,
    times: () => [],
    saveTimes: () => {},
    save: () => {},
  };
}

describe('Boss mode (re/notes/boss-mode.md)', () => {
  it('FUN_0040a0f0: the rank stays within the level’s range', () => {
    expect(clampBossRank(9, 0)).toBe(4);
    expect(clampBossRank(0, 2)).toBe(7);
    expect(clampBossRank(11, 3)).toBe(11);
    expect(clampBossRank(20, 4)).toBe(15);
  });

  it('FUN_0040a030: a clear at the card’s level raises it; the run in a row raises card 9 after boss 8', () => {
    const st = state([1]);
    st.level = 1;
    raiseLevel(st);
    expect(st.levels[0]).toBe(2);
    st.level = 0;
    raiseLevel(st);
    expect(st.levels[0]).toBe(2);
    const run = state();
    run.chain = true;
    run.boss = 3;
    raiseLevel(run);
    expect(run.levels[9]).toBe(0);
    run.boss = 8;
    raiseLevel(run);
    expect(run.levels[9]).toBe(1);
  });

  it.skipIf(!dir)('@004dd5e4: the cards’ {stage, block}', () => {
    const s = loadScene(dir!, 1, 0);
    const got = Array.from({ length: 9 }, (_, c) => bossBlock(s.pe, c));
    expect(got).toEqual([
      { stage: 1, block: 16 },
      { stage: 2, block: 41 },
      { stage: 2, block: 39 },
      { stage: 3, block: 15 },
      { stage: 3, block: 17 },
      { stage: 4, block: 27 },
      { stage: 4, block: 29 },
      { stage: 5, block: 9 },
      { stage: 6, block: 19 },
    ]);
  });

  it.skipIf(!dir)('Stage 1 block 0x10’s entry 0 spawns the select; right + Enter picks boss 1', () => {
    const s = loadScene(dir!, 1, 16, Infinity, false, undefined, true);
    const st = state();
    s.world.gameMode = 4;
    s.world.bossMode = st;
    for (let f = 0; f < 10; f++) s.step(false);
    expect(s.objects.some((o) => o.obj instanceof BossSelect)).toBe(true);
    expect(st.selecting).toBe(true);
    s.key('ArrowRight');
    for (let f = 0; f < 12; f++) s.step(false);
    s.step(true);
    expect(st.result).toEqual({ kind: 'boss', stage: 2, block: 41 });
    expect(st.boss).toBe(1);
    expect(st.selecting).toBe(false);
  }, 120000);
});
