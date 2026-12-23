/**
 * The staff roll (mode 7, `FUN_0041ea20` → `FUN_0041ebe0` → `FUN_0041ed00`): what the exe shows after Stage 6, and after
 * Boss mode's cards 10 / 11. It loads endevtbl.bin but starts no event script (`FUN_0044e780` is called from the normal
 * stages, `FUN_00451f60`, and the attract demo, `FUN_00401110`, only) — the scene is all code:
 *
 * A room (model 0x1b9a) with eight cells (0x12a0; 0x1c29 … 0x1ca0 as a door opens), a zombie in each. The credits (one
 * sprite a section) come one after the other, and each brings a word — the lists of categories 3 (Arcade; Boss mode's
 * card 10) or 4 (Original, card 11), in order. The words typed in time open the cells — a section with a count in the
 * table opens one when that many were typed — and those zombies come out and dance. With every word typed (not in Boss
 * mode) a last page shows a code of seven letters (one of three) and the final evaluation gets its bonus (DAT_00839ca4).
 *
 * The phases, their lengths in frames (@004de9a0 / @004deac8), n = 21 / 27 words: 0 the camera comes in (path 0x105) and
 * the band for the words slides up; 1 … n the credits; n + 1, n + 2 the closing cards; n + 3 the camera's way out (path
 * 0x10a); n + 4 the last picture (model 0x17e4), the lights go out; n + 5 the code page; then DAT_00a39678 = 1.
 */
import { cameraFromSample, identity, invert, mul, rotateYLocal, scaleLocal, translateLocal, type CameraSample, type PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { put } from './drill.ts';

const f32 = Math.fround;
const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));

/** The staff roll's shared state (World.staffRoll). */
export interface StaffRollState {
  /** What the camera shows (paths 0x105 / 0x10a; core/frame.ts). */
  cam: CameraSample;
  /** `FUN_00489310`: the screen line the picture's centre is on (240; 180 while the words' band is up). */
  centreY: number;
  /** How much the lights have lost (both sets; the last 30 frames of phase n + 4). */
  dark: number;
  /** DAT_00839ca4: every word was typed. */
  bonus: boolean;
  /** DAT_00a39678: it is over. */
  over: boolean;
}

/** The two rolls: Arcade / Boss mode's card 10, and Original / card 11 (`FUN_0041ed00`). */
const SETS = [
  { lengths: 0x004de9a0, needed: 0x004dea6c, sprites: 0x004dea10, slow: 0x13, n: 0x15, category: 3 },
  { lengths: 0x004deac8, needed: 0x004debc8, sprites: 0x004deb54, slow: 0x15, n: 0x1b, category: 4 },
] as const;

/** The dance's motions, shared by all who are out (@00598f5c). */
const DANCE = 0x00598f5c, DANCES = 0x17;
/** The code page's letters (@00599010[code] → seven sprites). */
const CODES = 0x00599010;

const cellZ = (i: number) => (7 - i) * 18 - 72 + 9;

/** Models to have loaded before it starts. */
export function staffRollModels(): number[] {
  return [0x96f, 0x12a0, 0x1b9a, 0x17e4, ...Array.from({ length: 0x78 }, (_, k) => 0x1c29 + k)];
}

/** Its sprites: the credits of roll `set`, the closing cards, the last page. */
export function staffRollSprites(pe: PeImage, set: 0 | 1): number[] {
  const s = SETS[set], ids = new Set<number>([0xb42, 0xb44, 0xb46, 0xb50, 0x2b5, 0xc01, 0xc12, 0xc19]);
  for (let k = 0; k < 5; k++) ids.add(0xbfa + k);
  for (let k = 1; k <= s.n; k++) ids.add(pe.i32(s.sprites + k * 4));
  for (let c = 0; c < 3; c++) for (let k = 0; k < 7; k++) ids.add(pe.i32(pe.u32(CODES + c * 4) + k * 4));
  return [...ids].filter((id) => id > 0);
}

/** What the figures and the words read of the roll. */
interface Shared {
  /** DAT_005fa30c: each cell's door, 0 shut … 0x78. */
  doors: number[];
  /** DAT_005fa33c / DAT_005fa330: the dance's frame and the motion's place in the list. */
  clock: number;
  dance: number;
  /** DAT_005fa2f4: words typed in all; DAT_005fa340: in this section. */
  typed: number;
  section: number;
  /** DAT_005fa2fc: the cell the next full section opens. */
  cell: number;
  phase: number;
}

export class StaffRoll implements GameObject {
  dead?: boolean;
  readonly state: StaffRollState;
  readonly shared: Shared = { doors: Array(8).fill(0) as number[], clock: 0, dance: 0, typed: 0, section: 0, cell: 0, phase: 0 };
  /** Words in this roll (DAT_005fa32c). */
  readonly n: number;
  private readonly set: (typeof SETS)[number];
  private readonly code: number;
  private readonly bossMode: boolean;
  private readonly pe: PeImage;
  private t = 0;
  private camTime = 0;
  private items: DrawItem[] = [];

  constructor(w: World, set: 0 | 1, bossMode = false) {
    this.pe = w.pe!;
    this.set = SETS[set];
    this.n = this.set.n;
    this.bossMode = bossMode;
    this.code = w.rand() % 3;
    // DAT_00a149e0: (0, 3, −40), turned 0x8000, until the path's first frame
    this.state = w.staffRoll = { cam: { eye: [0, 3, -40], target: [0, 3, 0], roll: 0 }, centreY: 240, dark: 0, bonus: false, over: false };
    // FUN_004b1910: the list's words in order from its first
    if (w.words) {
      w.words.useList(this.set.category);
      w.words.ordered = 0;
    }
    this.stepCamera(w);
  }

  /** The eight zombies (`FUN_0041ee00`): tasks of their own. */
  figures(w: World): GameObject[] {
    return this.shared.doors.map((_, i) => new Dancer(w, this.shared, i, (k) => this.danceMotion(k)));
  }

  private danceMotion(k: number) {
    return this.pe.i32(DANCE + k * 4);
  }

  private length(phase: number) {
    return this.pe.i32(this.set.lengths + phase * 4);
  }

  /** `FUN_0041ec60`: the camera's way in. */
  private stepCamera(w: World) {
    if (this.camTime < 0x78) this.look(w, 0x105, ++this.camTime);
  }

  private look(w: World, path: number, t: number) {
    const c = w.sampleCamera?.(path, t);
    if (c) this.state.cam = { eye: [c.eye[0]!, c.eye[1]!, c.eye[2]!], target: [c.target[0]!, c.target[1]!, c.target[2]!], roll: 0 };
  }

  update(w: World) {
    const s = this.shared, st = this.state, n = this.n;
    this.items = [];
    if (st.over) return;
    // (the camera's task comes first; the constructor did frame 0's)
    if (this.t > 0 || s.phase > 0) this.stepCamera(w);
    if (++this.t === this.length(s.phase)) {
      this.t = 0;
      s.phase++;
      if (s.phase < n + 1) this.addWord(w);
      // the code page only with every word typed, and not in Boss mode
      if (s.phase === n + 5 && (s.typed < n || this.bossMode)) s.phase++;
      if (s.phase === n + 6) {
        st.over = this.dead = true;
        return;
      }
    }
    const t = this.t, phase = s.phase;
    if (phase < n + 5) {
      // FUN_0041fba0: the dance's clock
      if (w.motions.frames(this.danceMotion(s.dance)) < ++s.clock) {
        s.clock = 0;
        s.dance = (s.dance + 1) % DANCES;
      }
    }
    const inv = invert(w.view);
    this.band(inv, phase, t);
    if (phase >= 1 && phase <= n) this.credits(w, phase, t);
    else if (phase === n + 1 || phase === n + 2) {
      const d = Math.abs(t - 0x87);
      const a = d > 0x4a ? 1 - (d - 0x4b) / 60 : 1;
      if (phase === n + 1) put(w, 0xb44, 320, 290, 1, 1, 1, a, 10);
      else {
        put(w, 0xb46, 320, 275, 1, 1, 1, a, 10);
        put(w, 0xb42, 320, 348, 1, 1, 1, a, 10);
      }
      put(w, 0xb50, 320, 434, 1, 1, 1, a, 10);
    } else if (phase === n + 3) {
      if (t === 0) this.camTime = 0x78;
      if (this.camTime <= 0x216) this.look(w, 0x10a, ++this.camTime);
    } else if (phase === n + 4) {
      const left = this.length(phase) - t;
      const model = Math.min(1, t / 30);
      let sprite = model;
      if (t >= 30 && left <= 30) {
        sprite = left / 30;
        st.dark = Math.min(1, st.dark + 1 / 30);
      }
      const at = scaleLocal(rotateYLocal(translateLocal(identity(), 0, 0, -30), 0x8000), 2, 2, 2);
      this.items.push({ model: 0x17e4, world: mul(at, inv), alpha: model });
      put(w, 0x2b5, 238, 214, 1, 1, 1, sprite, 5);
    } else if (phase === n + 5) {
      if (t === 0) {
        w.sound?.(0x80000001);
        st.bonus = true;
      }
      const left = this.length(phase) - t;
      this.codePage(w, t < 30 ? t / 30 : left <= 30 ? left / 30 : 1);
      return; // (no scene behind it)
    }
    this.room();
  }

  /** Model 0x96f × 100 before the eye: the words' band, sliding in and out, and the picture's centre with it. */
  private band(inv: DrawItem['world'], phase: number, t: number) {
    const n = this.n;
    let y = -6;
    if ((phase === 0 || phase === n + 3) && t < 0xb4) {
      const p = phase === 0 ? t / 180 : 1 - t / 180;
      this.state.centreY = f32((1 - p) * 240 + p * 180);
      y = f32((p * -0.06 + (1 - p) * -0.11) * 100);
    } else if (phase > n + 2) return;
    this.items.push({ model: 0x96f, world: mul(scaleLocal(translateLocal(identity(), 0, y, -11), 100, 100, 100), inv) });
  }

  /** The section's credits; the last of its phases fades them over 120 frames and moves on to the next cell. */
  private credits(w: World, phase: number, t: number) {
    const pe = this.pe, s = this.shared;
    const id = pe.i32(this.set.sprites + phase * 4), left = this.length(phase) - t;
    const last = id !== pe.i32(this.set.sprites + (phase + 1) * 4) && left < 0x78;
    put(w, id, 320, 260, 1, 1, 1, last ? left / 120 : 1, 10);
    if (last && left === 1) {
      s.section = 0;
      s.cell++;
    }
  }

  /** `FUN_0041fbf0`. */
  private codePage(w: World, a: number) {
    for (let k = 0; k < 5; k++) put(w, 0xbfa + k, 64 + k * 128, 240, 2, 1, 1, a, 10);
    put(w, 0xc01, 320, 95, 1, 1, 1, a, 10);
    put(w, 0xc19, 320, 137, 1, 1, 1, a, 10);
    const letters = this.pe.u32(CODES + this.code * 4);
    for (let k = 0; k < 7; k++) put(w, this.pe.i32(letters + k * 4), 208 + k * 32, 240, 1, 1, 1, a, 10);
    put(w, 0xc12, 320, 425, 1, 1, 1, a, 10);
  }

  /** `FUN_0041fd20`: the cells and the room. */
  private room() {
    const doors = this.shared.doors;
    for (let i = 0; i < 8; i++) {
      const world = rotateYLocal(translateLocal(identity(), -40, 0, cellZ(i)), 0x4000);
      this.items.push({ model: doors[i] ? 0x1c28 + doors[i]! : 0x12a0, world });
      if (doors[i]! > 0 && doors[i]! < 0x78) doors[i]!++;
    }
    this.items.push({ model: 0x1b9a, world: identity() });
  }

  /** `FUN_0041f750`: a word for the section — none once the list has run out. */
  private addWord(w: World) {
    const k = Math.max(0, w.words?.ordered ?? 0);
    if (k === this.n) return;
    const kind = k === this.set.slow - 1 ? 1 : k === this.n - 1 ? 2 : 0;
    w.addObject?.(new RollWord(w, this.shared, kind, (phase) => this.pe.i32(this.set.needed + phase * 4)));
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** `FUN_0041eed0`: a zombie in its cell; once the door is open it steps out (motion 0x160) and joins the dance. */
class Dancer implements GameObject {
  private readonly rig: CharacterRig;
  private readonly place: Placement;
  private readonly s: Shared;
  private readonly i: number;
  private readonly motion: (k: number) => number;
  private items: DrawItem[] = [];

  constructor(w: World, s: Shared, i: number, motion: (k: number) => number) {
    this.s = s;
    this.i = i;
    this.motion = motion;
    this.rig = new CharacterRig(w.skeletons[7]!, 7, 0x160, w.motions, w.skins[7]);
    this.rig.order = 1;
    this.place = { pos: [-42, 0, cellZ(i)], angles: [0, 0x4000, 0] };
  }

  update(w: World) {
    if (this.s.doors[this.i]) this.dance(w);
    this.rig.pose(this.place);
    this.items = [...this.rig.draw().map((d) => ({ ...d, lightSet: 1 as const })), ...this.rig.shadow(this.place.pos)];
  }

  /** `FUN_0041ef20`. */
  private dance(w: World) {
    const rig = this.rig, s = this.s, now = this.motion(s.dance);
    if ((rig.motion === 0x160 && rig.counter < w.motions.frames(0x160)) || rig.flags & 1) rig.counter++;
    else if (rig.motion === now) rig.counter = s.clock;
    else {
      // FUN_0041efb0: where the dance will be when the 5-frame blend is over
      let k = s.dance, f = s.clock + 5;
      const F = w.motions.frames(now);
      if (F < f) {
        k = (k + 1) % DANCES;
        f -= F;
      }
      rig.blendTo(this.motion(k), f, 5);
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** `FUN_0041f870`: a section's word — in from the right, held for 90 frames, then down; faster the more were typed. */
class RollWord implements GameObject {
  dead?: boolean;
  flags = 1;
  hp = 1;
  readonly wordFlags = 0x32100208;
  anchor: [number, number, number];
  private vel = 0;
  private stage = 0;
  private t = 0;
  private readonly s: Shared;
  private readonly kind: number;
  private readonly needed: (phase: number) => number;

  /** `kind` (+0x131f): 1 the slow one, 2 the last, which leaves to the side. */
  constructor(w: World, s: Shared, kind: number, needed: (phase: number) => number) {
    this.s = s;
    this.kind = kind;
    this.needed = needed;
    const k = f32(-40 / w.projScale);
    this.anchor = [f32(k * -400), f32(k * 130), -40];
  }

  wordDone() {
    this.hp = 0;
    this.flags = (this.flags | 0x4000000) >>> 0;
  }

  update(w: World) {
    const s = this.s, a = this.anchor;
    if (this.stage === 0) {
      this.vel = f32(clamp(this.vel - (s.typed * f32(0.002) + f32(0.02)), 2));
      a[0] = Math.max(0, f32(a[0] + this.vel));
      if (++this.t > (this.kind === 2 ? 0xb4 : 0x5a)) {
        this.stage = 1;
        if (this.kind === 2) this.t = this.vel = 0;
      }
    } else if (this.kind === 2) {
      this.vel = f32(clamp(this.vel - (s.typed * f32(0.002) + f32(0.02)), 1));
      a[0] = f32(a[0] + this.vel);
      if (++this.t > 0xb4) {
        this.dead = true;
        return;
      }
    } else a[1] = f32(a[1] - (s.typed * f32(0.001) + f32(0.03)) * (this.kind === 1 ? f32(0.5555556) : 1));
    if (this.flags & 0x4000000) {
      s.section++;
      const need = this.needed(s.phase);
      if (need !== -1 && s.section === need) {
        w.sound?.(0x2f16a9);
        s.doors[s.cell] = 1;
      }
      s.typed++;
      w.sound?.(0x116a9);
      this.dead = true;
    } else if (a[1] < -22) this.dead = true;
  }

  draw(): DrawItem[] {
    return [];
  }
}

/** The roll's camera as core/frame.ts puts it up. */
export const staffRollCamera = (s: StaffRollState) => cameraFromSample({ eye: [...s.cam.eye], target: [...s.cam.target], roll: 0 });
