/** Stage 2's boss on the floating boards (block 39): its feet stand on them, and they give way under it. */
import { describe, expect, it } from 'vitest';
import { Stage2Boss } from '../src/objects/t14-boss2.ts';
import { Board } from '../src/objects/t15-boards.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR;

describe.skipIf(!DIR)('the Stage 2 boss on the boards', () => {
  it('stands on the ground and tilts the boards', () => {
    const sc = loadScene(DIR!, 2, 39, Infinity, true), w = sc.world;
    w.stage = 2;
    const gaps: number[] = [];
    let sink = 0, tilt = 0;
    for (let f = 0; f < 2500; f++) {
      for (const q of w.players!) q.lives = 5;
      sc.step(false);
      for (const { obj } of sc.objects) {
        if (obj instanceof Board) {
          const b = obj as unknown as { sink: number; tilt: number };
          [sink, tilt] = [Math.max(sink, b.sink), Math.max(tilt, Math.abs(b.tilt))];
        }
        // (motion 0x35: in the air, leaping)
        if (!(obj instanceof Stage2Boss) || obj.dead || obj.flags & 0x20000 || obj.rig.flags & 1 || obj.rig.motion === 0x35) continue;
        for (const [side, joint] of [[0, 15], [1, 12]] as const) {
          if (!w.footWeights?.[side]?.weight) continue;
          const m = obj.rig.joints[joint]!.matrix, y = m[13]! - 1.25 * m[5]!;
          gaps.push(Math.abs(y - w.floorAt!(m[12]! - 1.25 * m[4]!, m[13]! + 100, m[14]! - 1.25 * m[6]!)));
        }
      }
    }
    gaps.sort((a, b) => a - b);
    expect(gaps.length).toBeGreaterThan(500);
    expect(gaps[gaps.length >> 1]).toBeLessThan(0.2);
    expect(sink).toBeGreaterThan(0.3);
    expect(sink).toBeLessThan(4);
    expect(tilt).toBeGreaterThan(0);
    expect(Number.isFinite(tilt)).toBe(true);
  }, 60000);
});
