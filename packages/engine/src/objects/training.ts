/**
 * Arcade's Training mode (stage index 6, traevtbl.bin): the task `FUN_004a4330` that op 0x69 [0, 1] starts.
 * Every frame the players' lives are 4 (no game over). A clock of 0x3138 frames (210 s) counts down while op 0x69 [0, 2]
 * has started it (and not during message 2); op 0x69 [0, 3] fades it in / out (0.05 a frame, DAT_00a11878). Drawn
 * (`FUN_004a3f70`): seconds as digits @0058dfa8[d] (0xb9e + d) centred at x 280 / 320 / 360, y 45 — hundreds and
 * tens only when not 0. At 6, 5, 4, 3, 2 seconds left (0x168 … 0x78 frames) the beep 0xb00a9.
 * A hit on the player (FUN_004846d0 sets DAT_00a3baa4) costs 5 seconds (`FUN_004a4220`): "-5SEC" 0xb7d at (320, 100)
 * for 90 frames, then fading 0.05 a frame while the clock drops 60 frames every 3rd frame, five times (at the end 5).
 * Messages (op 0x69 [n], DAT_00a39680; sprites @0058df84[n] at (320, 200), centred): fade in 0.05 a frame, held 90
 * frames (3 and the time up / clear 180, 15 "READY?" / 16 "GO!!" 60 — "GO!!" already shown), Enter cuts the hold short
 * (not for 1 / 2), fade out — then the message is 0 again (op 0x6a waits on that). 15 ends at its hold. 3 also shows
 * 0xe65 "You will lose 5 seconds…" at (320, 300); 1 "TIME UP!!" and 2 "STAGE CLEAR!!" "Training Mode is now over!"
 * 0xbd4 there. The clock reaching 2 puts up message 1 (the clock stops). After 1 or 2: 61 frames (FUN_004b27e0), 30
 * more, then the mode is over (DAT_00a3b1a8 → DAT_00a3baa8 = 5). Message 2 also plays the voice 0x20000144.
 * The end dims both light sets to half in 30 frames, then — the message gone — to black (FUN_004a4130).
 */
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { playerCount, playersIn } from '../core/two-players.ts';

const f32 = Math.fround;
const MESSAGES = 0x0058df84;
const DIGITS = 0x0058dfa8;

export interface Sprite2D {
  id: number;
  x: number;
  y: number;
  alpha: number;
  /**
   * The flags' place bits: x (bits 0–1) 0 / 1 left, 2 centre, 3 right; y (bits 2–3) 0 / 1 top, 2 middle, 3 bottom —
   * 10 centred, 0 / 5 top-left, 9 left and middle.
   */
  anchor: number;
  /** Depth (FUN_00493df0's z): with one the sprite is drawn behind the 3D scene, far ones first. */
  z?: number;
  /** The light colour it is drawn under (sprite flag 0x2000: FUN_004c2b30's colour), else white. */
  tint?: [number, number, number];
  /** Scale x / y (a negative x mirrors it). */
  sx?: number;
  sy?: number;
  /** A rectangle of the texture (u0, v0, u1, v1; v from the top here) drawn instead of all of it (FUN_00495c50). */
  uv?: [number, number, number, number];
  /** With `uv`: the drawn size as a share of the texture (layout element +0x18 / +0x1c). */
  size?: [number, number];
  /** Rotation in Sega units about the anchor (FUN_00493d60, FUN_004c0320's corners). */
  rot?: number;
}

export interface TrainingState {
  seq: number;
  stopped: boolean;
  clock: boolean;
  shown: boolean;
  msg: number;
}

export class TrainingTask implements GameObject {
  dead?: boolean;
  private time = 0x3138;
  private phase = 0;
  private alpha = 0;
  private hold = 0x78;
  private last = 0;
  private over = false;
  private clockAlpha = 0;
  private penalty = { step: 0, alpha: 0, n: 0, k: 0 };
  private wait = 0;
  private readonly st: TrainingState;
  private readonly pe: NonNullable<World['pe']>;

  constructor(st: TrainingState, w: World) {
    this.st = st;
    this.pe = w.pe!;
  }

  update(w: World) {
    const st = this.st, pe = this.pe;
    const sprites: Sprite2D[] = [];
    w.sprites2d = sprites;
    const inPlay = playerCount(w), on = playersIn(w);
    w.players?.forEach((q, p) => {
      if (inPlay !== 1 || on === p) q.lives = 4; // (one playing: that one's; else both players')
    });
    if (st.stopped) {
      st.msg = 0;
      this.dead = true;
      return;
    }
    if ([0x168, 300, 0xf0, 0xb4, 0x78].includes(this.time)) w.sound?.(0xb00a9);
    if (this.time === 2 && !this.over) {
      st.msg = 1;
      st.clock = false;
      this.over = true;
      [this.phase, this.hold] = [0, 0xb4];
      w.lightFadeTo = 0.5;
    }
    if (!this.over && this.last !== st.msg) {
      this.last = st.msg;
      [this.phase, this.alpha, this.hold] = [0, 0, 0x5a];
      if (st.msg === 3) this.hold = 0xb4;
      if (st.msg === 2) {
        st.clock = false;
        w.sound?.(0x20000144);
        this.hold = 0xb4;
        this.over = true;
      }
      if (st.msg === 0xf) this.hold = 0x3c;
      if (st.msg === 0x10) [this.hold, this.alpha, this.phase] = [0x3c, 1, 1];
    }
    if (st.msg !== 0) {
      let draw = true;
      if (this.phase === 0) {
        this.alpha = f32(this.alpha + f32(0.05));
        if (this.alpha >= 1) [this.alpha, this.phase] = [1, 1];
      } else if (this.phase === 1) {
        this.hold--;
        if (w.enter && st.msg !== 1 && st.msg !== 2) this.hold = 0;
        if (this.hold <= 0) {
          [this.alpha, this.phase] = [1, 2];
          if (st.msg === 0xf) {
            st.msg = 0;
            this.last = 0;
            draw = false;
          }
        }
      } else if (this.phase === 2) {
        this.alpha = f32(this.alpha - f32(0.05));
        if (this.alpha <= 0) {
          this.alpha = 0;
          if (!this.over) {
            st.msg = 0;
            this.last = 0;
            draw = false;
          } else [this.phase, this.wait] = [3, 0];
        }
      } else if (this.phase === 3) {
        if (++this.wait >= 0x3d) {
          [this.phase, this.wait] = [4, 0x1e];
          w.lightFadeTo = 0;
        }
      } else if (this.phase === 4 && --this.wait <= 0) {
        st.msg = 0;
        w.trainingOver = true;
        draw = false;
      }
      if (draw && st.msg !== 0) {
        const id = pe.i16(MESSAGES + st.msg * 2);
        if (id > 0) sprites.push({ id, x: 320, y: 200, alpha: this.alpha, anchor: 10 });
        if (st.msg === 1 || st.msg === 2) sprites.push({ id: pe.i16(MESSAGES + 17 * 2), x: 320, y: 300, alpha: this.alpha, anchor: 10 });
        if (st.msg === 3) sprites.push({ id: pe.i16(MESSAGES + 14 * 2), x: 320, y: 300, alpha: this.alpha, anchor: 10 });
      }
    }
    this.stepPenalty(w, sprites);
    this.stepClock(sprites);
  }

  /** FUN_004a4220. */
  private stepPenalty(w: World, sprites: Sprite2D[]) {
    const p = this.penalty;
    if (this.time === 0) return;
    if (p.step === 0) {
      if (w.trainingHit) [p.alpha, p.k, p.step] = [1, 0x5a, 1];
    } else if (p.step === 1) {
      if (--p.k === 0) [p.n, p.step] = [5, 2];
    } else if (p.step === 2) {
      p.alpha = p.alpha < 0 ? 0 : f32(p.alpha - f32(0.05));
      if (++p.k === 3) {
        p.k = 0;
        if (p.n === 0) [p.alpha, p.step] = [0, 0];
        else {
          this.time = this.time < 0x3c ? 5 : this.time - 0x3c;
          p.n--;
        }
      }
    }
    w.trainingHit = false;
    if (p.alpha >= 0 && p.step > 0 && !this.over) sprites.push({ id: 0xb7d, x: 320, y: 100, alpha: p.alpha, anchor: 10 });
  }

  /** FUN_004a3f70. */
  private stepClock(sprites: Sprite2D[]) {
    const st = this.st;
    if (st.shown) this.clockAlpha = Math.min(1, f32(this.clockAlpha + f32(0.05)));
    else this.clockAlpha = Math.max(0, f32(this.clockAlpha - f32(0.05)));
    if (st.clock && this.time !== 0 && st.msg !== 2) this.time--;
    if (this.clockAlpha <= 0) return;
    const s = Math.trunc(this.time / 60), h = Math.trunc(s / 100), t = Math.trunc(s / 10) % 10;
    const d = (n: number, x: number) => sprites.push({ id: this.pe.i16(DIGITS + n * 2), x, y: 45, alpha: this.clockAlpha, anchor: 10 });
    if (h !== 0) d(h, 280);
    if (t !== 0 || h !== 0) d(t, 320);
    d(s % 10, 360);
  }

  draw(): DrawItem[] {
    return [];
  }
}
