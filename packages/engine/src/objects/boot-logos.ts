/**
 * The logos at start-up (top-level screen 0xf, `FUN_004afa30`; the first screen after 0 — next-screen table
 * @005b8af0: 0 → 0xf → 0xb → 0xa → 3 the title).
 *
 * Set-up (state 0): texture set 0x1bd, the frame counter DAT_00a143a4 = 0xf0. States 1 and 2: one sprite each —
 * 0xb16, then 0x756 — at (320, 240), scale 1, flags 10 (centred), alpha from the counter t (240 → 1):
 * t > 180: (240 − t) / 60 (fading in), t > 60: 1, else t / 60 (fading out); drawn while t > 4. When t reaches 0 it
 * is reset to 0xf0 and the next state starts. State 3: FUN_00472210, on to the next screen. No key is read.
 */

export const BOOT_LOGOS = [0xb16, 0x756];
const LENGTH = 0xf0;

export class BootLogos {
  /** DAT_00a3baa8 − 1: the logo shown (0, 1), 2 when done. */
  private part = 0;
  /** DAT_00a143a4. */
  private t = LENGTH;
  private shown?: { id: number; alpha: number };

  /** One frame (states 1 and 2). True once both logos are over. */
  step(): boolean {
    if (this.part >= BOOT_LOGOS.length) return true;
    const t = this.t;
    const alpha = t > 180 ? (240 - t) / 60 : t > 60 ? 1 : t / 60;
    this.shown = t > 4 ? { id: BOOT_LOGOS[this.part]!, alpha: Math.fround(alpha) } : undefined;
    if (--this.t === 0) {
      this.t = LENGTH;
      this.part++;
    }
    return false;
  }

  /** The sprite drawn this frame, if any. */
  draw(): { id: number; alpha: number } | undefined {
    return this.shown;
  }
}
