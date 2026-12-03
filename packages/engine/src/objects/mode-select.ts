/**
 * The mode select (top-level screen 4, `FUN_00497f00`; set-up `FUN_00497fc0` → the ring task `FUN_00498030` /
 * `FUN_004980e0`, the background `FUN_00498430`).
 *
 * Set-up: the voice 0x20000131; the ring holds 9 modes (@005e99e0: 0 1 2 3 4 6 7 8 9) — 10 (@005e99ec, with 5 "VS CPU")
 * once DAT_00a3e5c8 & 0x40 is set. Mode codes (model 0x13a2 + code, komono_title.bin): 0 Arcade, 1 Original,
 * 2 Tutorial, 3 Drill, 4 Boss, 5 VS CPU, 6 Rankings, 7 Options, 8 Password Entry, 9 Network. The selection
 * (DAT_00a11126) starts at 0 (the title clears it); its item is drawn ×1.6 under a white light, the others ×1 under a
 * light of 0.5.
 *   Each frame the items first (game view space, no camera): item i at T(0, −19.7, −84.4) · rotX(i · 0x10000 / n +
 *   0xf97c + ring) · scale — a drum turning about the x axis — then the input: Up (pad 0x10 / key 0x11) the previous
 *   mode, Down (0x20 / 0x22) the next, both wrapping, sound 0x3e16a9, then 8 frames of turning — the ring angle
 *   from the old place to the new, the old item's scale −0.075 and light −0.0625 a frame, the new one's +. Enter
 *   (0xc) while still: sound 0x121a9 and the mode — 0…5 a game mode (DAT_00a3e760 = the place in the ring; on to the
 *   game set-up FUN_00411690), 6 → screen 0x11, 7 → 0xc, 8 → 0x10, 9 → 0x12.
 *   Behind: the picture of 75 tiles 0x757… (128 × 32, five to a row from (0, 0), z 600) and the logo 0xb61 … 0xb65 at
 *   x = 36 + 128 · i, y 28 (z 500), both top-left.
 */
import { identity, rotateXLocal, scaleLocal, translateLocal, type Mat4 } from '@ttotd/formats';

export const MODE_NAMES = ['Arcade', 'Original', 'Tutorial', 'Drill', 'Boss', 'VS CPU', 'Rankings', 'Options', 'Password Entry', 'Network'];
export const MODE_MODEL = 0x13a2;
export const MODE_BACKGROUND = Array.from({ length: 75 }, (_, k) => ({ id: 0x757 + k, x: (k % 5) * 128, y: Math.trunc(k / 5) * 32 }));
export const MODE_LOGO = [0xb61, 0xb62, 0xb63, 0xb64, 0xb65].map((id, i) => ({ id, x: 36 + 128 * i, y: 28 }));

/** One ring item this frame: its model, its matrix in game view space and its light (FUN_004c2b30). */
export interface ModeItem {
  model: number;
  view: Mat4;
  light: number;
}

export class ModeSelect {
  /** The ring's mode codes. */
  readonly modes: number[];
  /** DAT_00a11126: the place selected. */
  selected: number;
  /** +0x34 the ring's angle, +0x38 frames of turning left, +0x39 the direction (−1, 0, 1), +0x3a the old place. */
  private angle: number;
  private left = 0;
  private dir = 0;
  private old = 0;
  /** DAT_008392e4 / DAT_008392bc: each place's scale and light. */
  private readonly scale: number[];
  private readonly light: number[];
  private items: ModeItem[] = [];

  /** FUN_00498030. `vsCpu`: the 10-mode ring (DAT_00a3e5c8 & 0x40). */
  constructor(selected = 0, vsCpu = false) {
    this.modes = vsCpu ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [0, 1, 2, 3, 4, 6, 7, 8, 9];
    const n = this.modes.length;
    this.selected = selected;
    this.angle = Math.trunc((selected * -0x10000) / n) & 0xffff;
    this.scale = this.modes.map((_, i) => (i === selected ? Math.fround(1.6) : 1));
    this.light = this.modes.map((_, i) => (i === selected ? 1 : 0.5));
  }

  /**
   * One frame of FUN_004980e0: the items as drawn this frame, then the input. Returns the mode code chosen with
   * Enter.
   */
  step(input: { up?: boolean; down?: boolean; enter?: boolean }, sound?: (id: number) => void): number | undefined {
    const n = this.modes.length;
    this.items = this.modes.map((code, i) => {
      const a = (Math.trunc((i * 0x10000) / n) + 0xf97c + this.angle) & 0xffff;
      const s = this.scale[i]!;
      return { model: MODE_MODEL + code, view: scaleLocal(rotateXLocal(translateLocal(identity(), 0, -19.7, -84.4), a), s, s, s), light: this.light[i]! };
    });
    if (this.dir === 0) {
      if (input.up || input.down) {
        this.old = this.selected;
        sound?.(0x3e16a9);
        if (input.up) {
          this.selected = this.selected - 1 < 0 ? n - 1 : this.selected - 1;
          this.dir = -1;
        } else {
          this.selected = this.selected + 1 >= n ? 0 : this.selected + 1;
          this.dir = 1;
        }
        this.left = 8;
      }
      if (input.enter) {
        sound?.(0x121a9);
        return this.modes[this.selected];
      }
      return undefined;
    }
    const t = this.left, sel = this.selected;
    this.angle =
      (this.dir < 0
        ? Math.trunc((t * -0x10000 + 0x10000) / (n * 8)) + Math.trunc(((n - sel) * 0x10000) / n)
        : Math.trunc((t * 0x10000 - 0x10000) / (n * 8)) - Math.trunc((sel << 16) / n)) & 0xffff;
    this.scale[this.old] = Math.fround(this.scale[this.old]! - Math.fround(0.075));
    this.scale[sel] = Math.fround(this.scale[sel]! + Math.fround(0.075));
    this.light[this.old] = this.light[this.old]! - 0.0625;
    this.light[sel] = this.light[sel]! + 0.0625;
    if (--this.left === 0) this.dir = 0;
    return undefined;
  }

  /** The ring as drawn this frame. */
  draw(): ModeItem[] {
    return this.items;
  }
}
