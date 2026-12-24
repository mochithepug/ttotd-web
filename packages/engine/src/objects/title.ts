/**
 * The title screen (top-level screen 3, `FUN_00497680`; its task `FUN_00497850` → the draw `FUN_004978a0`).
 *
 * Set-up: stage number 10 (DAT_00a10c08) — the stage task draws the title's own area table (@005976d8 area 0 into the
 * Stage 1 model list @00596380: 0x1887, 0x18b7, 0x18b8, 0x18c0, 0x17f8 — FUN_004033c0 with DAT_00a3b858 = 3), the sky
 * row 0 turning (FUN_0047efe0), the default lights. The frame counter DAT_00a143a4 runs from 0.
 *   Camera (FUN_00497aa0): path 0x12 (cp_demo.bin) at time = the frame (DAT_00a14a30); before time 0x1e0 the eye's
 *     height is held at 14.284.
 *   The zombie (FUN_00497bb0 → task FUN_00497c80): skeleton 7, motion 0x3ea at (−1070.25, 13.519, −521.56), joint 1
 *     drawn with model 0x1cfa (rig +0x108 = joint block 0x78 + 1 · 0x90) — a torso whose meshes 2…11 (the title's
 *     letters) start hidden (FUN_00497d80(i, 0): mesh alpha −1) and show one at a time at frames @005e995c[i]
 *     (60, 80, 90, 100, 180, 190, 260, 270, 300, 320) — mesh @005e9984[i] + 2 — each with the typing sound 0x836a9.
 *     At camera time 0x1e0 motion 0x428 (blend 5) and y = 0; groans (0x17a9 / 0x117a9 by rand & 1) every 0x78 frames
 *     from 0x1e0 to 0x258. Gone after frame 0x35c (FUN_004bec90). One title in ten: the big-heads item (DAT_00a3bac0
 *     | 2, rand % 10 == 1).
 *   Seven more zombies (FUN_00497e00 → FUN_00497e30, positions @0058ce50 {x, —, z}): skeleton 7, motion 0x439, y 0,
 *     yaw (rand & 31) << 11, turning 0x40 a frame (FUN_00497ec0).
 *   Frames 801…860 (FUN_004978a0): the light colour −(0.00667, 0.00667, 0.005) a frame; the logo (sprites 0xb61 …
 *     0xb65 at x = 36 + 128 · i, y 28, top-left) at alpha (frame − 800) / 60. Frame 800: the voice 0x20000131.
 *     After 860 the logo, "PRESENTED BY" 0x970 centred at (372, 379), SEGA 0xb15 at (320, 454) (flags 0xe: centred,
 *     bottom) and the copyright 0x247 top-left at (183, 426). "PRESS ENTER KEY": see TitleOverlay.prompt.
 *   Enter (after frame 2, FUN_0040eae0: the shot 0x121a9, DAT_005f2c88 = 1): before frame 800 → frame 800 (the logo's fade starts); after → the mode select (screen 4,
 *     FUN_00472240(4)). At frame 1380 (@00598550) → the attract loop (FUN_00472210: screen 9, the how-to-play scene — web game.ts titleFrame).
 */
import type { CameraSample, CharacterType, PeImage, SceneLight, SkinPiece } from '@ttotd/formats';
import { CharacterRig, type Placement } from '../core/rig.ts';
import type { DrawItem, MotionLib } from '../core/object.ts';

export const TITLE_CAMERA_PATH = 0x12;
/** The title's scenery (area 0 of @005976d8 into the model list @00596380). */
export const TITLE_SCENERY = [0x1887, 0x18b7, 0x18b8, 0x18c0, 0x17f8];
export const TITLE_TORSO = 0x1cfa;
export const TITLE_LOGO = [0xb61, 0xb62, 0xb63, 0xb64, 0xb65];
const REVEAL_FRAMES = [60, 80, 90, 100, 180, 190, 260, 270, 300, 320];
const REVEAL_MESHES = [2, 1, 3, 5, 4, 6, 7, 8, 9, 0].map((m) => m + 2);
const LOGO_FRAME = 800;
const SHOWN_FRAME = 0x35c;
const DEMO_FRAME = 1380;

export interface TitleDeps {
  pe: PeImage;
  skeletons: CharacterType[];
  skins: SkinPiece[][];
  motions: MotionLib;
  rand: () => number;
  sound?: (id: number) => void;
}

interface TitleZombie {
  rig: CharacterRig;
  place: Placement;
  turn: number;
}

/** What the 2D layer shows this frame. */
export interface TitleOverlay {
  /** The logo's alpha (0: not shown). */
  logo: number;
  /** "PRESENTED BY" 0x970, SEGA 0xb15 and the copyright 0x247 (after frame 860). */
  credits: boolean;
  /**
   * "PRESS ENTER KEY" (FUN_00410ee0, every screen flagged @004de038 — the title among them): sprite 0x974 top-left at
   * (160, 334) after frame 3, shown while bit 0x20 of its own frame counter (DAT_005fa13c, from 0 at the set-up
   * FUN_00410eb0) is clear — 32 frames on, 32 off.
   */
  prompt: boolean;
}

export class TitleScene {
  /** DAT_00a143a4. */
  frame = 0;
  /** DAT_005fa13c: frames since the set-up (Enter's jump to 800 does not touch it). */
  private ticks = 0;
  private readonly d: TitleDeps;
  private main?: TitleZombie;
  private readonly others: TitleZombie[] = [];
  private readonly hidden = new Set<number>(REVEAL_MESHES);
  private revealed = 0;
  /** The big-heads item for this title (DAT_00a3bac0 & 2). */
  readonly bigHeads: boolean;
  /** Light set 0's colour (DAT_00a11d00 …), dimmed while the logo comes in. */
  readonly lightColor: [number, number, number];

  /**
   * `atLogo` (FUN_00497680's set-up with DAT_005f2c88 set — how the original opens, by the user's capture): the voice
   * at once and the frame counter at 0x35c, past the intro (the "TYPE OR DIE!" zombie, the logo's fade and the light
   * dimming of frames 801…860 never run).
   */
  constructor(d: TitleDeps, light: SceneLight, atLogo = false) {
    this.d = d;
    if (atLogo) {
      d.sound?.(0x20000131);
      this.frame = SHOWN_FRAME;
    }
    this.lightColor = [...light.color];
    const zombie = (motion: number, pos: [number, number, number], yaw: number): TitleZombie => {
      const rig = new CharacterRig(d.skeletons[7]!, 7, motion, d.motions, d.skins[7]);
      return { rig, place: { pos, angles: [0, yaw, 0] }, turn: 0 };
    };
    // FUN_00497bb0 (gone at once past frame 0x35c)
    this.main = atLogo ? undefined : zombie(0x3ea, [-1070.25, 13.519, -521.56], 0);
    this.main?.rig.modelOverride.set(1, TITLE_TORSO);
    this.bigHeads = d.rand() % 10 === 1;
    // FUN_00497e00
    const n = d.pe.i32(0x0058cea4);
    for (let i = 0; i < n; i++) {
      const e = 0x0058ce50 + i * 12;
      const z = zombie(0x439, [d.pe.f32(e), 0, d.pe.f32(e + 8)], (d.rand() & 31) << 11);
      z.turn = 0x40;
      this.others.push(z);
    }
  }

  /** One frame. Returns 'menu' when Enter is pressed after the logo, 'demo' at the timeout. */
  step(enter: boolean): 'menu' | 'demo' | undefined {
    const d = this.d;
    // FUN_00497680, state 1: the frame, then Enter
    this.frame++;
    this.ticks++;
    if (enter && this.frame > 2) {
      d.sound?.(0x121a9); // FUN_0040eae0, screen 3: the shot
      if (this.frame < LOGO_FRAME) this.frame = LOGO_FRAME;
      else return 'menu';
    }
    if (this.frame === DEMO_FRAME) return 'demo';
    const t = this.frame;
    // FUN_00497c80
    const m = this.main;
    if (m) {
      if (t > SHOWN_FRAME) this.main = undefined;
      else {
        if (t === 0x1e0) {
          m.rig.blendTo(0x428, 0, 5);
          m.place.pos[1] = 0;
        }
        if (t >= 0x1e0 && t < 0x259 && t % 0x78 === 0) d.sound?.(d.rand() & 1 ? 0x117a9 : 0x17a9);
        if (this.revealed < 10 && t === REVEAL_FRAMES[this.revealed]) {
          d.sound?.(0x836a9);
          this.hidden.delete(REVEAL_MESHES[this.revealed]!);
          this.revealed++;
        }
        m.rig.pose(m.place);
      }
    }
    for (const z of this.others) {
      z.place.angles[1] = (z.place.angles[1] + z.turn) & 0xffff;
      z.rig.pose(z.place);
    }
    // FUN_004978a0
    if (t > LOGO_FRAME && t < 0x35d) {
      this.lightColor[0] -= 0.006666667;
      this.lightColor[1] -= 0.006666667;
      this.lightColor[2] -= 0.005;
    }
    if (t === LOGO_FRAME) d.sound?.(0x20000131);
    return undefined;
  }

  /** FUN_00497aa0: the camera this frame from path 0x12's sample at time = the frame. */
  camera(sample: (t: number) => CameraSample): CameraSample {
    const s = sample(this.frame);
    if (this.frame < 0x1e0) s.eye = [s.eye[0], 14.284, s.eye[2]];
    return s;
  }

  /** The zombies (light set 1, FUN_004af880 around their draw). */
  draw(): DrawItem[] {
    const out: DrawItem[] = [];
    const big = this.bigHeads ? { joint: 2, s: [2, 2, 2] as [number, number, number] } : undefined;
    for (const z of [...(this.main ? [this.main] : []), ...this.others]) {
      for (const it of z.rig.draw(big)) {
        const item: DrawItem = { ...it, lightSet: 1 };
        if (z === this.main && it.model === TITLE_TORSO && this.hidden.size) item.hiddenMeshes = [...this.hidden];
        out.push(item);
      }
      // the round shadow (FUN_00437950) — not the first zombie's (object flag 0x80000)
      if (z !== this.main) out.push(...z.rig.shadow(z.place.pos));
    }
    return out;
  }

  overlay(): TitleOverlay {
    const t = this.frame;
    return { logo: t > SHOWN_FRAME ? 1 : t > LOGO_FRAME ? (t - LOGO_FRAME) / 60 : 0, credits: t > SHOWN_FRAME, prompt: t > 3 && (this.ticks & 0x20) === 0 };
  }
}
