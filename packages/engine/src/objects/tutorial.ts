/**
 * The how-to-play scene of the attract loop (top-level screen 9, `FUN_004ab840`; the title's timeout leads here —
 * next-screen table @005b8af0: 3 → 9 → 5 → 0xf …). Set-up: stage index 10, models 0x1220 / 0x18ae, then the tasks of
 * FUN_004ac170. The task runner (FUN_004bedf0) runs a task, then its children: each zombie's word box
 * (FUN_004bec00(FUN_004b2a30)) right after its zombie, a new one first on the next frame. Each frame:
 *   the camera FUN_004ad210 — path 0x2e (cp_tuto.bin) at time t, t + 1 a frame until the timeline holds it (frame 60);
 *   the timeline FUN_004ac1f0 — counter c (DAT_0083956c) against the times @005e9f50 (T0 … T10): the instruction
 *     panels (FUN_004ace30, sprites @005e9e88 {id, frames, x, y, y-mode}), each pausing the zombies' animation for 120
 *     frames (DAT_0083957c); the point gauge filled for the demonstration (FUN_004adab0(n), n = 0 … 99 from T8 + 120,
 *     at 100 the "1UP", then 99 with a torch blinking back); the end at T10 (DAT_00839574); then c + 1;
 *   the lives HUD (FUN_004ad090 "1P" 0x62b at (20, 420); FUN_004acfe0 the torches 0x736 + ((n + 4i) / 3) % 7 at
 *     (52 + 32i, 420) for i < lives, DAT_00839570);
 *   three zombies (FUN_004ac4c0 / FUN_004ac790 / FUN_004acad0 → FUN_004ac570 / FUN_004ac840 / FUN_004acb80), each a
 *     script on c, then the pose and the box anchor: view (x, −3, z) of its position (+0x10c…+0x114). The script types
 *     with the demo flags DAT_00839cac (objects/wordbox.ts): FUN_004b2740 (4) — the next box to run takes the
 *     target (its own, as it runs right after) and its first letter; FUN_004ad2a0(z, joint) — with a target: sounds
 *     0x3416a9 + 0x216a9, the shot marker FUN_004879c0 at the joint's view position projected to depth −1 (joint 2,
 *     or 1 / 6 for the 0x40f / 0x40c reactions), flag 8 (FUN_004b2760: its box types the next letter); without one
 *     (the word done) the zombie dies (+0x194 | 0x400, & ~0x200: its box hides). Random hit reactions every 10 / 12
 *     frames; sinking away at the end (FUN_004ad370: y − 0.04 a frame for 120 frames, the pose held). The second
 *     zombie's hit: FUN_004aced0 (model 0x96a at view (0, 0, −1), scale 0.02, alpha 0.5, 48 frames). The third
 *     zombie's target is dropped at T6 − 30 (FUN_00496860, sound 0x3e16a9 — the next box's FUN_004b3080 moves the
 *     player's buffer off it, so FUN_00401d10 clears its typed letters);
 *   the scenery (FUN_004ad1a0: model 0x18ae at the origin);
 *   the typing HUD FUN_004aefb0 — the boxes from frame 61 (FUN_004aec20), PERFECT (FUN_004ad520), the gauge
 *     (FUN_004adb50). Words: FUN_004b1510(−1, 100) — group 0, level 1.
 * No letterbox: screen 9's tasks never spawn FUN_0047f470.
 * At T2 + 120 the second zombie's script calls FUN_00496840(1, its slot) — player `slot`'s target becomes slot 1.
 */
import { identity, invert, mul, scaleLocal, transformPoint, translateLocal, type CharacterType, type Mat4, type PeImage, type SkinPiece } from '@ttotd/formats';
import { CharacterRig, type Placement } from '../core/rig.ts';
import type { DrawItem, MotionLib, World } from '../core/object.ts';
import type { WordDeck } from '../core/words.ts';
import { ShotMarks } from './shot-marks.ts';
import { largeWords, separateBoxes, WordBox, type WordOwner } from './wordbox.ts';
import { TypingHud } from './typing-hud.ts';

export const TUTORIAL_CAMERA_PATH = 0x2e;
export const TUTORIAL_SCENERY = 0x18ae;
export const TUTORIAL_HUD = [0x62b, 0x736, 0x737, 0x738, 0x739, 0x73a, 0x73b, 0x73c];

export interface TutorialDeps {
  pe: PeImage;
  skeletons: CharacterType[];
  skins: SkinPiece[][];
  motions: MotionLib;
  rand: () => number;
  sound?: (id: number) => void;
  /** The words (FUN_004b1510(−1, 100) is set up here). */
  deck: WordDeck;
  /** 240 · cot(fov / 2). */
  projScale: number;
  settings?: World['settings'];
}

/** An instruction panel (FUN_004ace30): sprite top-left at (x, y), drawn for frames + 1 frames. */
export interface TutorialPanel {
  id: number;
  x: number;
  y: number;
  left: number;
}

const f = Math.fround;

class Zombie implements WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement;
  /** +0x194. */
  wordFlags: number;
  /** +0x11c, never set for these zombies; any value but 1 / 2 picks a normal word, and the box is shown. */
  hp = 3;
  /** +0x34: 1 — the box's fight condition (unused with word flag 0x200). */
  flags = 1;
  anchor?: [number, number, number];
  worldAnchor?: [number, number, number];
  boxSlot?: number;
  dead?: boolean;
  /** FUN_004ad370: frames of sinking left (undefined: not sinking). */
  sink?: number;
  box!: WordBox;

  constructor(d: TutorialDeps, skel: number, motion: number, pos: [number, number, number], yaw: number, wordFlags: number) {
    this.rig = new CharacterRig(d.skeletons[skel]!, skel, motion, d.motions, d.skins[skel]);
    this.place = { pos, angles: [0, yaw, 0] };
    this.wordFlags = wordFlags;
  }

  /** +0x194 & 0x400: the word is over (its box hides). */
  get finished() {
    return (this.wordFlags & 0x400) !== 0;
  }

  finish() {
    this.wordFlags = (this.wordFlags & ~0x200) | 0x400;
  }
}

export class TutorialScene {
  /** DAT_0083956c. */
  c = 0;
  /** DAT_00a14a30: the camera's time. */
  camTime = 0;
  /** DAT_00839564: the camera held. */
  private camHeld = false;
  /** DAT_0083957c: the zombies' animation paused (a panel is up). */
  private paused = false;
  /** DAT_00839570: torches shown. */
  lives = 3;
  /** DAT_00839574. */
  done = false;
  /** DAT_00a143a4: frames since the set-up. */
  frame = 0;
  private torchCount = 0;
  readonly panels: TutorialPanel[] = [];
  /** The game view (camera) of this frame; set by the caller before `step`. */
  view: Mat4 = identity();
  /** The word boxes' world (targets, demo flags DAT_00839cac, the frame). */
  readonly world: World;
  readonly hud = new TypingHud();
  private readonly T: number[];
  private readonly d: TutorialDeps;
  private readonly z: [Zombie, Zombie, Zombie];
  private readonly marks = new ShotMarks();
  /** FUN_004acf00's counter (+0x34): the hit flash's frames left. */
  private flash = 0;
  private flashItem?: DrawItem;

  constructor(d: TutorialDeps) {
    this.d = d;
    this.T = Array.from({ length: 11 }, (_, k) => d.pe.i32(0x005e9f50 + k * 4));
    this.z = [
      new Zombie(d, 7, 0x41c, [-5.5, f(1.9), f(-292.3)], 64000, 0x30000202), // FUN_004ac4c0
      new Zombie(d, 0x13, 0x33b, [f(5.6), f(1.9), f(-287.3)], 0x500, 0x30000202), // FUN_004ac790
      new Zombie(d, 7, 0x41c, [-20, f(1.9), -230], 64000, 0x30000402), // FUN_004acad0
    ];
    this.z.forEach((z, i) => {
      z.box = new WordBox(z, i, d.pe, d.deck);
      z.box.hud = this.hud;
      z.boxSlot = i;
    });
    this.world = {
      camPath: -1, camTime: 0, frame: 0, enter: false, titleUp: false, flags: new Uint8Array(0x400),
      path: () => undefined, pathLength: () => 0,
      skeletons: d.skeletons, skins: d.skins, motions: d.motions, eye: [0, 0, 0], bands: [],
      motionSet: () => undefined, rand: d.rand, attackTable: () => undefined, attackSlots: [0, 0], hitPlayer: () => {},
      view: identity(), projScale: d.projScale, inFight: true, words: d.deck, wordPickedFrame: -1, targets: [-1, -1],
      typingFlags: 0, camYaw: 0, enemies: 0, attackers: 0, active: 0, screen: 9, pe: d.pe, sound: d.sound, settings: d.settings,
    } as World;
    d.deck.setup(0, 100, true); // FUN_004aef70 → FUN_004b1510(−1, 100)
  }

  private panel(i: number) {
    const e = 0x005e9e88 + i * 0x14, pe = this.d.pe;
    // y-modes 1 / 2 add DAT_00a3c1e8 / DAT_00a3c1e9 (0 here)
    this.panels.push({ id: pe.i32(e), left: pe.i32(e + 4) + 1, x: pe.i32(e + 8), y: pe.i32(e + 12) });
  }

  /** FUN_004b2740(0): the next box to run takes the target. */
  private aim() {
    this.world.typingFlags = (this.world.typingFlags ?? 0) | 4;
  }

  /** FUN_00496860: no targets. */
  private dropTargets() {
    this.world.targets[0] = -1;
    this.world.targets[1] = -1;
  }

  /** FUN_004ad2a0(z, joint): false without a target (DAT_0083911c[0] = −1); else a shot and a letter. */
  private shoot(z: Zombie, joint = 2): boolean {
    if (this.world.targets[0] === -1) return false;
    this.d.sound?.(0x3416a9);
    this.d.sound?.(0x216a9);
    // the marker at the joint's view position (x / z, y / z) · −1 on the plane z = −1
    const m = z.rig.joints[joint]?.matrix;
    if (m) {
      const v = transformPoint(this.view, transformPoint(m, [0, 0, 0]));
      if (v[2] < 0) this.marks.addView([-v[0] / v[2], -v[1] / v[2], -1]);
    }
    this.world.typingFlags = (this.world.typingFlags ?? 0) | 8; // FUN_004b2760(0)
    return true;
  }

  /** The shooting loops' hit reactions: a random motion (crt_rand % 3, or % 10 for the third zombie), or the death. */
  private react(z: Zombie, three: boolean, die: () => void) {
    const r = this.d.rand();
    const k = three ? r % 3 : r % 10;
    const motion = k === 0 ? 0x40a : k === 1 ? 0x40f : 0x40c;
    if (!this.shoot(z, k === 0 ? 2 : k === 1 ? 1 : 6)) {
      this.dropTargets();
      z.finish();
      die();
    } else z.rig.blendTo(motion, 0, 5);
  }

  /** FUN_004ac570. */
  private scriptA(z: Zombie) {
    const T = this.T;
    if (this.c === 0x3c) z.rig.blendTo(0x437, 0, 10);
    if (this.c === T[0]! + 0x78) {
      this.aim();
      z.rig.blendTo(0x40a, 0, 5);
      this.shoot(z);
    }
    if (this.c > T[0]! + 0x78 && this.c < T[1]! && this.c % 10 === 0) this.react(z, true, () => (this.c = T[1]! - 1));
    if (this.c === T[1]! + 0x78) {
      this.d.sound?.(0x17a9);
      z.rig.blendTo(0x415, 0, 10);
      this.dropTargets();
      z.finish();
    }
    if (this.c === this.d.pe.i16(0x00503d3a) + 0x81 + T[1]!) z.sink = 0;
  }

  /** FUN_004ac840. */
  private scriptB(z: Zombie) {
    const T = this.T, d = this.d;
    if (this.c === T[2]! - 200) z.rig.blendTo(0x341, 0, 10);
    if (this.c === T[2]! - 0x5b) z.rig.blendTo(0x335, 0, 10);
    if (this.c === T[2]! - 0x15) {
      // FUN_004aced0: the hit flash, a torch lost
      d.sound?.(0x316a9);
      d.sound?.(0x1ea9);
      this.flash = 0x30;
      this.lives = 2;
    }
    if (this.c === T[2]! + 0x78) {
      z.rig.blendTo(0x33b, 0, 10);
      this.world.targets[z.boxSlot!] = 1; // FUN_00496840(1, slot): it is in slot 1, so player 2 aims at it
    }
    if (this.c === T[6]! + 0x78) {
      this.aim();
      z.rig.blendTo(0x40a, 0, 5);
      this.shoot(z);
    }
    if (this.c > T[6]! + 0x78 && !z.finished && this.c % 12 === 0)
      this.react(z, true, () => {
        d.sound?.(0x17a9);
        z.rig.blendTo(0x415, 0, 5);
        this.c = T[6]! + 0x79;
      });
    if (this.c === d.pe.i16(0x00503d3a) + 0x7c + T[6]!) z.sink = 0;
  }

  /** FUN_004acb80. */
  private scriptC(z: Zombie) {
    const T = this.T, d = this.d;
    if (this.c === T[3]! - 0x3c) z.wordFlags = (z.wordFlags & ~0x400) | 0x200; // its box may show
    if (this.c === T[3]! + 0x1e) {
      this.aim();
      z.rig.blendTo(0x40a, 0, 5);
      this.shoot(z); // no target yet: its box takes it (and the first letter) after it — so the shot sounds here
      d.sound?.(0x3416a9);
      d.sound?.(0x216a9);
    }
    if (this.c === T[3]! + 0x23) z.rig.blendTo(0x41c, 0, 5);
    if (this.c === T[6]! - 0x1e) {
      d.sound?.(0x3e16a9);
      this.dropTargets();
      z.box.typed = 0;
    }
    if (this.c === T[7]! + 0x78) {
      this.aim();
      z.rig.blendTo(0x40a, 0, 5);
      this.shoot(z);
    }
    if (this.c > T[7]! + 0x78 && !z.finished && this.c % 10 === 0)
      this.react(z, false, () => {
        d.sound?.(0x17a9);
        z.rig.blendTo(0x415, 0, 5);
        this.c = T[7]! + 0x79;
      });
    if (this.c === d.pe.i16(0x00503d3a) + 0x7c + T[7]!) z.sink = 0;
  }

  /** One frame. Returns 'next' when the scene is over (DAT_00839574), 'title' on Enter (FUN_0040eae0, screen 9). */
  step(enter: boolean): 'next' | 'title' | undefined {
    const d = this.d, T = this.T, w = this.world;
    if (enter && this.frame > 2) {
      d.sound?.(0x121a9);
      return 'title';
    }
    w.frame = this.frame;
    w.view = this.view;
    const inv = invert(this.view);
    w.eye = [inv[12]!, inv[13]!, inv[14]!];
    w.player = w.eye; // DAT_00a396a0 / …a8: the camera's eye (FUN_004ad210)
    w.key = undefined;
    // FUN_004ad210: the camera
    if (!this.camHeld) {
      this.camTime += 1;
      if (this.camTime > 0xe6) this.done = true;
    }
    // FUN_004ac1f0: the timeline
    const c = this.c;
    if (c === 0x3c) this.camHeld = true;
    for (const k of [0, 1, 2, 3, 6, 7, 8, 9]) {
      if (c === T[k]) {
        this.panel(k);
        this.paused = true;
      }
      if (c === T[k]! + 0x78) this.paused = false;
    }
    if (c === T[4]) {
      this.panel(5);
      this.paused = true;
    }
    if (c === T[4]! + 0x1e || c === T[4]! + 0x5a) this.panel(5);
    if (c === T[4]! + 0x3c || c === T[4]! + 0x78) this.panel(4);
    if (c === T[4]! + 0x96) this.paused = false;
    // FUN_004adab0: the gauge's demonstration
    this.hud.fill = undefined;
    if (T[8]! + 0x78 < c && c < T[8]! + 0xdc) this.hud.fill = c - T[8]! - 0x78;
    else if (c === T[8]! + 0xdc) {
      this.hud.fill = 100;
      this.hud.oneUp(); // FUN_004ad980(0)
    } else if (c > T[8]! + 0xdc) {
      this.hud.fill = 99;
      this.lives = ((~c & 0x10) | 0x20) >> 4; // a torch blinking back
    }
    if (c === T[10]) this.done = true;
    this.c = c + 1;
    // FUN_004acfe0: the torches' own counter
    this.torchCount++;
    // the zombies, each followed by its box
    const scripts = [this.scriptA, this.scriptB, this.scriptC];
    this.z.forEach((z, i) => {
      if (z.dead) return;
      if (z.sink === undefined) scripts[i]!.call(this, z);
      if (z.sink !== undefined) {
        // FUN_004ad370: state 0 sets 120 frames; then y − 0.04 a frame; the pose held; then gone with its box
        if (z.sink === 0) z.sink = 0x78;
        else {
          z.place.pos[1] = f(z.place.pos[1] - f(0.04));
          if (--z.sink < 1) z.dead = true;
        }
        if (!z.dead) z.rig.pose(z.place);
      } else {
        z.rig.pose(z.place);
        // the box anchor: view (x, −3, z) of the position (+0x10c…+0x114), the position (+0x100 / +0x108)
        const v = transformPoint(this.view, z.place.pos);
        z.anchor = [v[0], -3, v[2]];
        z.worldAnchor = [...z.place.pos];
        if (!this.paused) z.rig.counter++;
      }
      if (this.frame > 0) z.box.update(w);
    });
    w.shots = undefined; // the boxes' cursor: the tutorial's shots are FUN_004ad2a0's markers
    this.marks.update({ pe: d.pe, view: this.view });
    // FUN_004acf00: drawn, then the counter drops; gone below 1
    this.flashItem = undefined;
    if (this.flash > 0) {
      const local = scaleLocal(translateLocal(identity(), 0, 0, -1), 0.02, 0.02, 0.02);
      this.flashItem = { model: 0x96a, world: mul(local, inv), alpha: 0.5, group: 0xf };
      this.flash--;
    }
    this.hud.update(w);
    // FUN_004ad130: the panels
    for (const p of this.panels) p.left--;
    for (let i = this.panels.length - 1; i >= 0; i--) if (this.panels[i]!.left < 0) this.panels.splice(i, 1);
    this.frame++;
    return this.done ? 'next' : undefined;
  }

  /** The zombies (and their shadows), the hit flash. */
  draw(): DrawItem[] {
    const out: DrawItem[] = [];
    for (const z of this.z) {
      if (z.dead) continue;
      out.push(...z.rig.draw(), ...z.rig.skinItems());
      out.push(...z.rig.shadow(z.place.pos));
    }
    if (this.flashItem) out.push(this.flashItem);
    return out;
  }

  /** The shot flashes: drawn after the word boxes, over them. */
  drawFlashes(): DrawItem[] {
    return this.marks.draw();
  }

  /** FUN_004aefb0: the word boxes (from frame 61, FUN_004aec20), then PERFECT and the gauge — game view space. */
  drawTyping(toWorld: (m: Mat4) => Mat4): DrawItem[] {
    const w = this.world, items: DrawItem[] = [];
    if (this.frame > 0x3d) {
      const shown = this.z.filter((z) => !z.dead && z.box.shown).map((z) => z.box);
      separateBoxes(shown, w.projScale);
      for (const b of shown) {
        b.frameCounter = w.frame;
        b.projScale = w.projScale;
        b.large = largeWords(w);
        items.push(...b.draw(toWorld));
      }
    }
    return [...items, ...this.hud.draw(w, toWorld)];
  }

  /** The 2D layer: the panels, "1P", the torches (sprite, top-left x, y). */
  overlay(): { id: number; x: number; y: number }[] {
    const out = this.panels.map((p) => ({ id: p.id, x: p.x, y: p.y }));
    out.push({ id: 0x62b, x: 20, y: 420 });
    for (let i = 0; i < this.lives; i++) out.push({ id: 0x736 + (Math.trunc((this.torchCount + i * 4) / 3) % 7), x: 52 + 32 * i, y: 420 });
    return out;
  }
}
