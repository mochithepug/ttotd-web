/**
 * The mission card before a challenge (event op 0x62 → task `FUN_004968a0`; Stage 1 block 4 — the script dims the
 * scene to half meanwhile). 20 frames, then "MISSION" spelled one letter every 10 frames (sprites @0058cdc0 by
 * @0058cdcc: 0xDB9 0xDB8 0xDBC 0xDBC 0xDB8 0xDBB 0xDBA, x @0058cddc, y 120 — scr_tod_time.bin), then the instruction
 * image (sprites @0058cdec[kind] and + 1, the left and right halves at (192, 250) / (448, 250) — kind 0:
 * scr_tod_sirei01.bin) fades in 0.1 a frame and holds for the op's frames; then both fade out 0.1 a frame and the task
 * ends. Each letter types (0x836a9), then the voice 0x20000146. DAT_00839128 = @0058cdfc[kind] (the count the HUD starts at).
 */
import type { PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

/** What the screen layer draws this frame (640×480 points; sprites centred). */
export interface MissionCardView {
  letters: { sprite: number; x: number; y: number }[];
  letterAlpha: number;
  image: { sprite: number; x: number; y: number }[];
  imageAlpha: number;
}

const f32 = Math.fround;

export class MissionCard implements GameObject {
  dead?: boolean;
  private state = 0;
  private t = 0;
  private shown = 0; // +0x48: letters shown − 1
  private letterAlpha = 1; // +0x38
  private imageAlpha = 0; // +0x3c
  private hold: number; // +0x44
  private readonly kind: number;
  private readonly letterIds: number[];
  private readonly letterX: number[];
  private readonly imageId: number;

  constructor(kind: number, frames: number, pe?: PeImage) {
    this.kind = kind;
    this.hold = frames;
    const i16 = (a: number) => (pe ? pe.i16(a) : 0);
    this.letterIds = Array.from({ length: 7 }, (_, i) => i16(0x0058cdc0 + i16(0x0058cdcc + i * 2) * 2));
    this.letterX = Array.from({ length: 7 }, (_, i) => i16(0x0058cddc + i * 2));
    this.imageId = i16(0x0058cdec + kind * 2);
  }

  update(w: World) {
    switch (this.state) {
      case 0:
        if (++this.t > 0x13) {
          this.t = 0;
          this.state = 1;
        }
        break;
      case 1:
        if (this.t === 1) w.sound?.(0x836a9);
        if (++this.t > 9) {
          this.t = 0;
          this.shown++;
        }
        if (this.shown === 7) {
          w.sound?.(0x20000146);
          this.shown--;
          this.state = 2;
        }
        break;
      case 2:
        this.imageAlpha = Math.min(1, f32(this.imageAlpha + f32(0.1)));
        if (--this.hold === 0) {
          this.imageAlpha = 1;
          this.state = 3;
        }
        break;
      case 3:
        this.letterAlpha = f32(this.letterAlpha - f32(0.1));
        this.imageAlpha = f32(this.imageAlpha - f32(0.1));
        if (this.imageAlpha <= 0) {
          this.dead = true;
          w.missionCard = undefined;
          return;
        }
        break;
    }
    w.missionCard = {
      letters: this.state === 0 ? [] : Array.from({ length: this.shown + 1 }, (_, i) => ({ sprite: this.letterIds[i]!, x: this.letterX[i]!, y: 120 })),
      letterAlpha: Math.max(0, this.letterAlpha),
      image: [
        { sprite: this.imageId, x: 192, y: 250 },
        { sprite: this.imageId + 1, x: 448, y: 250 },
      ],
      imageAlpha: Math.max(0, this.imageAlpha),
    };
    void this.kind;
  }

  draw(): DrawItem[] {
    return [];
  }
}
