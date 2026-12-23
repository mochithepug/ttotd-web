/**
 * Screen 7, the game-over screen (`FUN_004521d0`) — reached from a game over in Boss mode (`FUN_004518e0` →
 * `FUN_00472240(7)`). State 0: the tasks cleared, in Boss mode `Sleep(1000)`, sprite set 0x172, the music 0x10000009
 * (music channel 0), timer DAT_00a3e7b8 = 200; 1: until the timer, counting down, is below 0xbe (11 frames); 2: the
 * picture task (`FUN_00452440` → `FUN_00452470`), timer 0x168; 3: each frame the tasks, then with the timer below 0xaf
 * a press of Enter / Start (DAT_00a3ba28 & 2 / 0x20000) makes it 1; the timer − 1, and at 0 the screen ends — in
 * Tutorial, Drill and Boss mode (2–4) back to screen 6 (Boss mode: the select), otherwise (state 4) the title.
 *
 * The picture (`FUN_00452470`, its frame +0x34): sprite effects (`FUN_004abdd0`, below) — at 0 "GAME OVER" 0x4a7 at
 * (320, 240) fading in (alpha mode 2) for 300 frames; at 0x122 / 0x127 / 300 / 0x131 / 0x136 the splashes 0x4a8 /
 * 0x4a9 (scale 2 × 1.5) / 0x4aa / 0x4a8 / 0x4aa for 20 frames; at 0x13b 0x4a7 again, squashed away (scale mode 1,
 * alpha mode 1) over 20; at 0x159 the task ends.
 */
import type { World } from '../core/object.ts';

const f32 = Math.fround;

/**
 * A sprite effect (`FUN_004abdd0` → task `FUN_004abe50`): sprite `id` at (x, y), z 1, centred (anchor 10), scale
 * (sx, sy), alpha, for `frames` frames. Each frame: drawn (`FUN_004ac0e0` → FUN_00493cb0), then the scale mode (+0x40)
 * — 1: sx − 1 / frames, sy + 1; 2: both − 1 / frames; 3: both − 5 / frames; 4: both + 1 / frames, then as 5; 5: both
 * + 3 / frames — and the alpha mode (+0x44): 0: −0.1 a frame in the last 10; 1: − step (alpha / frames; alpha · 0.2
 * with mode 0), not below 0; 2: +0.02 for the first 50, −0.05 in the last 20; 4: +1/60 for the first 60, −1/30 in the
 * last 30; 5: ±0.1 in the first / last 10; 6: +0.1 in the first 10; 7: −1/30 in the last 30; 3 / 8: none. Past its
 * frames it ends.
 */
export class SpriteFx {
  dead = false;
  private t = 0;
  private sx: number;
  private sy: number;
  private alpha: number;
  private readonly step: number;
  private readonly id: number;
  private readonly x: number;
  private readonly y: number;
  private readonly frames: number;
  private readonly scaleMode: number;
  private readonly alphaMode: number;

  constructor(id: number, x: number, y: number, sx: number, sy: number, alpha: number, frames: number, scaleMode: number, alphaMode: number) {
    this.id = id;
    this.x = x;
    this.y = y;
    this.frames = frames;
    this.scaleMode = scaleMode;
    this.alphaMode = alphaMode;
    this.sx = f32(sx);
    this.sy = f32(sy);
    this.alpha = f32(alpha);
    this.step = alphaMode === 0 ? f32(this.alpha * f32(0.2)) : f32(this.alpha / frames);
  }

  update(w: World) {
    (w.sprites2d ??= []).push({ id: this.id, x: this.x, y: this.y, z: 1, sx: this.sx, sy: this.sy, alpha: Math.max(0, Math.min(1, this.alpha)), anchor: 10 });
    const n = this.frames;
    switch (this.scaleMode) {
      case 1:
        this.sx = f32(this.sx - f32(1 / n));
        this.sy = f32(this.sy + 1);
        break;
      case 2:
      case 3: {
        const d = f32((this.scaleMode === 2 ? 1 : 5) / n);
        this.sx = f32(this.sx - d);
        this.sy = f32(this.sy - d);
        break;
      }
      case 4:
        this.sx = f32(this.sx + f32(1 / n));
        this.sy = f32(this.sy + f32(1 / n));
      // falls through
      case 5:
        this.sx = f32(this.sx + f32(3 / n));
        this.sy = f32(this.sy + f32(3 / n));
        break;
    }
    const t = this.t, last = t > n;
    switch (this.alphaMode) {
      case 0:
        if (n - 10 < t) this.alpha = f32(this.alpha - f32(0.1));
        break;
      case 1:
        this.alpha = f32(this.alpha - this.step);
        if (this.alpha < 0) this.alpha = 0;
        break;
      case 2:
        if (t < 0x32) this.alpha = f32(this.alpha + f32(0.02));
        if (n - 0x14 < t) this.alpha = f32(this.alpha - f32(0.05));
        break;
      case 4:
        if (t < 0x3c) this.alpha = f32(this.alpha + f32(1 / 60));
        if (n - 0x1e < t) this.alpha = f32(this.alpha - f32(1 / 30));
        break;
      case 5:
        if (t < 10) this.alpha = f32(this.alpha + f32(0.1));
        if (n - 10 < t) this.alpha = f32(this.alpha - f32(0.1));
        break;
      case 6:
        if (t < 10) this.alpha = f32(this.alpha + f32(0.1));
        break;
      case 7:
        if (n - 0x1e < t) this.alpha = f32(this.alpha - f32(1 / 30));
        break;
    }
    if (last) this.dead = true;
    this.t++;
  }
}

/** FUN_00452470's sprite effects by its frame: [frame, id, x, y, sx, sy, alpha, frames, scale mode, alpha mode]. */
const PICTURE: readonly (readonly number[])[] = [
  [0, 0x4a7, 320, 240, 1, 1, 0, 300, 0, 2],
  [0x122, 0x4a8, 340, 260, 1, 1, 1, 0x14, 0, 0],
  [0x127, 0x4a9, 310, 250, 2, 1.5, 1, 0x14, 0, 0],
  [300, 0x4aa, 320, 230, 1, 1, 1, 0x14, 0, 0],
  [0x131, 0x4a8, 290, 210, 1, 1, 1, 0x14, 0, 0],
  [0x136, 0x4aa, 350, 270, 1, 1, 1, 0x14, 0, 0],
  [0x13b, 0x4a7, 320, 240, 1, 1, 1, 0x14, 1, 1],
];

/** Screen 7 (FUN_004521d0): see the file's notes. `done` once it is over (the caller goes on to the next screen). */
export class GameOverScreen {
  done = false;
  private state = 0;
  private timer = 0;
  /** Boss mode's Sleep(1000) before it starts: a second of the screen standing still. */
  private hold: number;
  /** FUN_00452470's frame (+0x34), −1 when not running. */
  private picture = -1;
  private fx: SpriteFx[] = [];

  constructor(bossMode: boolean) {
    this.hold = bossMode ? 60 : 0;
  }

  step(w: World, enter: boolean) {
    w.sprites2d = [];
    switch (this.state) {
      case 0:
        if (this.hold-- > 0) return;
        w.sound?.(0x10000009);
        this.timer = 200;
        this.state = 1;
        return;
      case 1:
        if (--this.timer < 0xbe) this.state = 2;
        return;
      case 2:
        this.picture = 0;
        this.timer = 0x168;
        this.state = 3;
        return;
      case 3:
        this.tasks(w);
        if (this.timer < 0xaf && enter) this.timer = 1;
        if (--this.timer === 0) this.done = true;
        return;
    }
  }

  /** FUN_004bee90: the picture task, then the sprite effects (those it made this frame included). */
  private tasks(w: World) {
    if (this.picture >= 0) {
      const t = this.picture;
      for (const [at, id, x, y, sx, sy, a, n, sm, am] of PICTURE) if (at === t) this.fx.push(new SpriteFx(id!, x!, y!, sx!, sy!, a!, n!, sm!, am!));
      this.picture = t === 0x159 ? -1 : t + 1;
    }
    for (let i = 0; i < this.fx.length; i++) this.fx[i]!.update(w);
    this.fx = this.fx.filter((f) => !f.dead);
  }
}
