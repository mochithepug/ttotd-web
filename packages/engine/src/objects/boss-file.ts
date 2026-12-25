/**
 * "G's file" — the boss's introduction (`FUN_004253d0(record)` from the boss's set-up `FUN_004b4330`, kind 1:
 * record @0058fc38; task `FUN_00425420`). Record: i16 flag index (2: DAT_00a396c2, set by the daemon's intro at
 * camera time 830), i16 camera path (64), i16 end time (300), i16 the boss's picture page (0x18d1, boss1z #33);
 * f32 x, y, z (0.18, −0.07, −1) the pages' place in view space, f32 x, y (0.06, 0.01) where the picture ends up; two
 * sprites {id, x, y, z}: the boss's name plate 0xcf at (310, 84) and its type 0xdd at (526, 84).
 *   Waits for its flag; then (t = 1) eight models: the cover 0x81e, pages 0x81f, the picture page as the 7th; each
 *   at (x, y, z − 0.01·i), turn 0, scale 0.03. Each frame the camera is the record's path at time t (FUN_0040e8b0
 *   into the eye / look-at, saved first and put back at the end).
 *   t < 0x50: page i < 6 turns from frame 5i + 15 by −0x300 (the cover) / −0x200 a frame down to −0x8000; at −0x4200
 *     it moves back to z − 0.01·(8 − i) — the book opens like a folding screen.
 *   t ≥ 0x50 until the end time: the picture page grows by 0.001 a frame to 0.06 while it slides a 30th of the way to
 *     its place each frame; the others shrink by 0.005 to 0. The two sprites fade in over 60 frames (top-left).
 *   At the end time: FUN_00425150 (the light steps of the scroll that follows); then the boss's introduction scroll
 *     for 0xb4 frames (FUN_00425330(@004dedf0[stage]): Stage 2 0xbdc, 4 0xe48, 5 0xdad; none in Stages 1 and 6 and in
 *     Boss mode; Stage 3 has its own book), the camera left alone (scriptCamera); then the letterbox slides away (mode 1) — the bosses wait
 *     for that —, the camera is put back, the task ends.
 */
import { identity, invert, mul, rotateYLocal, scaleLocal, translateLocal, type PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

const f32 = Math.fround;

interface Page {
  x: number;
  y: number;
  z: number;
  rot: number;
  s: number;
  model: number;
}

export interface BossFileView {
  /** The name plates: sprite, top-left x, y and alpha. */
  sprites: { id: number; x: number; y: number; alpha: number }[];
}

export class BossFile implements GameObject {
  dead?: boolean;
  private state: 'wait' | 1 | 2 | 3 | 4 = 'wait';
  private t = 0;
  private pages: Page[] = [];
  private items: DrawItem[] = [];
  private readonly rec: number;
  private readonly pe: PeImage;

  constructor(pe: PeImage, rec = 0x0058fc38) {
    this.pe = pe;
    this.rec = rec;
  }

  update(w: World) {
    const pe = this.pe, r = this.rec;
    this.items = [];
    if (this.state === 'wait') {
      if (w.flags[pe.i16(r)]) this.state = 1;
    } else if (this.state === 1) {
      this.t = 1;
      this.pages = Array.from({ length: 8 }, (_, i) => ({
        x: pe.f32(r + 8),
        y: pe.f32(r + 12),
        z: f32(pe.f32(r + 16) - i * f32(0.01)),
        rot: 0,
        s: f32(0.03),
        model: i === 0 ? 0x81e : i === 6 ? pe.i16(r + 6) : 0x81f,
      }));
      this.state = 2;
    } else {
      if (this.state === 2 && this.t === 0x50) this.state = 3;
      if (this.state === 2) {
        this.pages.forEach((p, i) => {
          if (i < 6 && i * 5 + 0xf <= this.t) {
            p.rot = Math.max(-0x8000, p.rot - (i === 0 ? 0x300 : 0x200));
            if (p.rot === -0x4200) p.z = f32(pe.f32(r + 16) - (8 - i) * f32(0.01));
          }
        });
        this.draw3d(w);
      } else if (this.state === 3) {
        if (this.t === pe.i16(r + 4)) {
          this.state = 4;
          if (this.hasCard(w)) {
            w.bossCard = 0; // FUN_00425150
            this.scriptCamera(w); // (from here on)
            w.bossCardBase = pe.u32(0x004dedf0 + (w.stage! - 1) * 4);
          }
        } else {
          this.pages.forEach((p, i) => {
            if (i === 6) {
              if (p.s < f32(0.06)) {
                p.s = f32(p.s + f32(0.001));
                if (p.s <= f32(0.06)) {
                  p.x = f32((pe.f32(r + 20) - pe.f32(r + 8)) * f32(1 / 30) + p.x);
                  p.y = f32((pe.f32(r + 24) - pe.f32(r + 12)) * f32(1 / 30) + p.y);
                } else {
                  p.s = f32(0.06);
                  p.x = pe.f32(r + 20);
                  p.y = pe.f32(r + 24);
                }
              }
            } else p.s = Math.max(0, f32(p.s - f32(0.005)));
          });
          this.draw3d(w);
        }
      } else if (this.state === 4) {
        // FUN_00425330: one step of the scroll; done after 0xb4 frames
        if (this.hasCard(w) && (w.bossCard = (w.bossCard ?? 0) + 1) <= 0xb3) {
          w.bossFile = undefined;
          this.scriptCamera(w);
          return;
        }
        // the letterbox slides away, the camera goes back
        w.bossCard = undefined;
        w.setHudMode?.(1);
        w.cameraOverride = undefined;
        w.bossFile = undefined;
        this.dead = true;
        return;
      }
    }
    // the name plates once the book is open
    if ((this.state === 2 || this.state === 3) && this.t > 0x4f) {
      const alpha = Math.min(1, (this.t - 0x50) * f32(1 / 60));
      w.bossFile = {
        sprites: [0x20, 0x30].map((o) => ({ id: pe.u32(r + o), x: pe.f32(r + o + 4), y: pe.f32(r + o + 8), alpha })),
      };
    }
    this.t++;
  }

  /** The boss's introduction scroll follows the book (DAT_00a10c08 not 0 or 5; not in Boss mode). */
  private hasCard(w: World): boolean {
    return w.stage !== undefined && w.stage > 1 && w.stage < 6 && w.gameMode !== 4;
  }

  /**
   * While the scroll shows, the book no longer writes the camera but the fights still do not either (DAT_00a3e768 = 1:
   * FUN_0040cda0's state 6, empty): it stays where the book left it (Stages 2 and 4) until the script's next camera
   * path puts it there (Stage 5: path 229 at 598 … 599, the boss before the building).
   */
  private scriptCamera(w: World) {
    const at = `${w.camPath} ${w.camTime}`;
    if (this.camAt !== undefined && this.camAt !== at) {
      const s = w.sampleCamera?.(w.camPath, w.camTime);
      if (s) w.cameraOverride = { eye: [s.eye[0]!, s.eye[1]!, s.eye[2]!], target: [s.target[0]!, s.target[1]!, s.target[2]!] };
    }
    this.camAt = at;
  }
  private camAt?: string;

  /** The camera on the record's path at t, and the eight models in its view space. */
  private draw3d(w: World) {
    const s = w.sampleCamera?.(this.pe.i16(this.rec + 2), this.t);
    if (!s) return;
    const eye: [number, number, number] = [s.eye[0]!, s.eye[1]!, s.eye[2]!], target: [number, number, number] = [s.target[0]!, s.target[1]!, s.target[2]!];
    w.cameraOverride = { eye, target };
    // the exe draws the pages with the view off (FUN_004c2100(0)): screen-fixed. Place them with the view this frame
    // is drawn with (the camera was set before the objects run), not the one just sampled — that one is next frame's.
    const inv = invert(w.view);
    for (const p of this.pages) {
      if (p.s <= 0) continue;
      const local = scaleLocal(rotateYLocal(translateLocal(identity(), p.x, p.y, p.z), p.rot & 0xffff), p.s, p.s, p.s);
      this.items.push({ model: p.model, world: mul(local, inv) });
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
