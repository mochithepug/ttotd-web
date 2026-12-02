/**
 * The boss's life bar (`FUN_00423ca0(x, y)` starts task `FUN_00423ae0`; Stage 1: (320, 35 + 8)). It follows
 * DAT_00a3b7d0, the boss's hp / max (−1 ends it at once); +0x40 `shown` starts at 0, +0x44 `trail` at 1.
 *   Each frame: target ≤ shown → shown = target (a hit drops it at once); else shown += 0.01 (up to the target) and
 *   trail = shown (the fill when it appears). Then trail −= 0.001, not below shown — the yellow piece that runs down
 *   after a hit. At target 0 a counter starts: hidden while counter % 10 < 5 (blinks), the task ends at 120.
 *   Drawn (anchor flags 0x29: left edge, centred vertically; 16-px pieces × 10.8 = 172.8 across, from x − 86.4):
 *   0xc9 blue from the left, width shown; 0xcb yellow from shown to trail; 0xca red from trail to the end;
 *   the frame 0xcc centred at (x, y), scale (0.72, 0.8). All 0.8 high.
 */
import type { DrawItem, GameObject, World } from '../core/object.ts';

const f32 = Math.fround;

export interface LifeBarView {
  x: number;
  y: number;
  /** Blue: 0–1. */
  shown: number;
  /** The yellow piece's end (red from here): shown–1. */
  trail: number;
  /** False on the blink's off frames. */
  visible: boolean;
}

export class LifeBar implements GameObject {
  dead?: boolean;
  private shown = 0;
  private trail = 1;
  private blink = 0;
  private readonly x: number;
  private readonly y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = f32(y + 8);
  }

  update(w: World) {
    const target = w.bossBar ?? 0;
    if (target === -1) return this.end(w);
    if (target <= this.shown) this.shown = target;
    else {
      this.shown = f32(this.shown + 0.01);
      if (target <= this.shown) this.shown = target;
      this.trail = this.shown;
    }
    this.trail = f32(this.trail - 0.001);
    if (this.trail < this.shown) this.trail = this.shown;
    if (this.blink === 0 && target === 0) this.blink = 1;
    let visible = true;
    if (this.blink !== 0) {
      const n = this.blink++;
      if (n === 0x78) return this.end(w);
      if (this.blink % 10 < 5) visible = false;
    }
    w.lifeBar = { x: this.x, y: this.y, shown: this.shown, trail: this.trail, visible };
  }

  /** Drawn by the HUD from w.lifeBar (sprites), no models. */
  draw(): DrawItem[] {
    return [];
  }

  private end(w: World) {
    this.dead = true;
    w.lifeBar = undefined;
  }
}
