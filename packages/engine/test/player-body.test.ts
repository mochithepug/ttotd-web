/** The player's body in Stage 2's block 6: standing (camera mode 0x12 1, FUN_00487140), picking model 0x110f up. */
import { describe, expect, it } from 'vitest';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

describe.skipIf(!dir)('the standing player', () => {
  it('waits for camera time 0x29, then plays motion 0x37f with its prop; gone with the block’s next camera path', () => {
    const s = loadScene(dir!, 2, 6);
    let shown = 0, props = 0, held = true, last = 0;
    for (let n = 0; n < 400; n++) {
      s.step();
      const b = s.stepper.body!;
      if (!b.shown) continue;
      shown++;
      expect(b.rig.motion).toBe(0x37f);
      if (s.world.camTime < 0x29 && b.rig.counter > 1) held = false;
      last = Math.max(last, b.rig.counter);
      if (b.draw().some((d) => d.model === 0x110f)) props++;
    }
    expect(held).toBe(true);
    expect(shown).toBeGreaterThan(100);
    expect(props).toBe(shown);
    expect(last).toBeGreaterThan(0x37);
  });
});
