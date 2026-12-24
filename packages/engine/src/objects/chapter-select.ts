/**
 * Arcade's mode and chapter select — the common event script (comevtbl.bin +0x5c, block 0's entry 0 of stage index 0
 * in Arcade: FUN_0044e780 takes entry 0 for stage 0) spawns types 0x68–0x6b over Stage 1's area 4 (fixed camera
 * @005984c0[0]). The script waits (DAT_00a39546 = 1) until the chosen chapter's script takes over.
 *   0x68 `FUN_004943a0` / `FUN_00494430` — "Mode Select": Training (left, 0xdbe at (46, 150)) or Story (right, 0xdc0 at
 *     (340, 150)), cursor 0xdc1 + frame 0xdc2 on the choice, title 0xdbd (64, 48), "Press the enter key" 0xbd6 (192,
 *     80); left / right choose (sound 0x3e16a9), Enter after 60 frames or the 0x2d0-frame timer ends it (0x3416a9); the
 *     seconds (FUN_00494730, the HUD's digits) under 11. Skipped when a chapter was just cleared (DAT_00a11a20 = 1).
 *     Esc goes back to the menu.
 *   0x69 `FUN_004947b0` / `FUN_00494890` — the ring: the six chapters' films 0xe42 + i at angle a_i (60° apart, the
 *     chosen one in front): (320 + 204 sin a, 200 + 40 cos a), depth 21.1 − 20 cos a, scale 1 − 0.1775 (1 − cos a),
 *     alpha (cos a + 1) / 2 (1 in front); cleared ones marked 0xb9c (just cleared) / 0xb92 (before); the paper 0xe26
 *     at (320, 384) and the chapter's name 0xb94 + i at (320, 379), fading while the ring turns (24 frames of 2.5°).
 *   0x6a `FUN_004953a0` / `FUN_00494ea0` — "Chapter Select" 0xb9a (320, 80), the timer (0x2d0 frames), left / right
 *     turn the ring (the next / previous chapter, wrapping), Enter on a chapter not cleared confirms (a cleared one:
 *     0x1316a9); three frames later the chapter starts (a cleared choice or the timer's falls to the first chapter not
 *     cleared; Training → stage index 6).
 *   0x6b `FUN_00494370` — nothing in Arcade. In Original mode: with Up held (0xe1f instead of 0xe1e at (252, 118)) Enter
 *     shows the front chapter's puzzle pieces (`FUN_004a09d0`, objects/puzzle-pieces.ts); the timer starts again after.
 * Original mode has no "Mode Select" (FUN_00494430: any mode but 0 goes straight on to Story).
 * Keys (FUN_00453e10's table): Enter 8, Esc 2, left 0x40, right 0x80.
 */
import { playersIn } from '../core/two-players.ts';
import type { Mat4 } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { hudModel } from './typing-hud.ts';
import { PuzzleScreen, type PieceStore } from './puzzle-pieces.ts';

/** The time left (of 0x2d0) from which Enter counts: a quarter of a second in — the exe waits a second (< 0x294). */
const ENTER_FROM = 0x2d0 - 15;

const f32 = Math.fround;

/** Every sprite the select shows. */
export const SELECT_SPRITES = [0xe1e, 0xe1f, 0xdbd, 0xbd6, 0xdbe, 0xdc0, 0xdc1, 0xdc2, 0xb9a, 0xe26, 0xb9c, 0xb92, 0xe42, 0xe43, 0xe44, 0xe45, 0xe46, 0xe47, 0xb94, 0xb95, 0xb96, 0xb97, 0xb98, 0xb99];
const SEGA = 65536 / 360;

export interface SelectInput {
  left?: boolean;
  right?: boolean;
  enter?: boolean;
  esc?: boolean;
  /** Up, held down. */
  up?: boolean;
}

/** A 2D sprite (640 × 480): anchor 0 top-left, 10 centred. */
export interface SelectSprite {
  id: number;
  x: number;
  y: number;
  /** Depth (larger is further back). */
  z: number;
  scale: number;
  alpha: number;
  anchor: 0 | 10;
}

export type SelectResult = { kind: 'story'; stage: number } | { kind: 'training' } | { kind: 'menu' };

export class ChapterSelect {
  /** DAT_00a11a20: 0 not cleared, 1 cleared just now, 2 cleared before. */
  readonly cleared: number[];
  /** DAT_00a10c08: the chapter in front. */
  stage = 0;
  /** DAT_008388c0 the timer, DAT_008388c4 it ran out. */
  private timer = 0x2d0;
  private timedOut = false;
  /** DAT_0087b960 Story (1) / Training (0); DAT_0087b964 the prompt is over. */
  private story = 1;
  private promptDone = false;
  /** DAT_0083887c (1 / 2 turning), DAT_008388cc its frames, DAT_008388bc the name shown. */
  private turn = 0;
  private turnN = 0;
  private named = 0;
  /** DAT_005c8e3c, DAT_008388d8, DAT_00a11128 (still choosing), DAT_008388dc (the bars' fade). */
  private latch = -1;
  private phase = 0;
  private choosing = true;
  private fade = 0;
  private angles = new Array<number>(6).fill(0);
  private ringAlive = true;
  private items: SelectSprite[] = [];
  /** The seconds shown (FUN_00494730), or undefined. */
  seconds?: number;

  private readonly original: boolean;
  /** DAT_008388e4: the pieces of the chapter in front are asked for. */
  showPieces = false;

  constructor(cleared: number[], original = false) {
    this.cleared = [...cleared];
    this.original = original;
    // 0x68's set-up: the prompt is skipped after a clear (the whole time is left), and in Original mode always
    if (this.cleared.includes(1)) this.promptDone = true;
    else if (original) this.timer = -1;
    // 0x69's set-up: the first chapter not cleared in front
    this.stage = Math.max(0, this.cleared.findIndex((c) => c === 0));
    this.named = this.stage;
    this.resetAngles();
    if (this.cleared.includes(1)) this.fade = 0xf;
  }

  private resetAngles() {
    let a = 0;
    for (let i = this.stage; i < this.stage + 6; i++) {
      this.angles[i % 6] = a;
      a -= 60;
      if (a < 0) a += 360;
    }
  }

  /** Back from the pieces (FUN_00495430): the time starts again. */
  piecesClosed() {
    this.showPieces = false;
    this.timer = 0x2d0;
  }

  /** One frame. Returns the choice when made. */
  step(input: SelectInput, sound: (id: number) => void): SelectResult | undefined {
    this.items = [];
    this.seconds = undefined;
    // FUN_00494430: the prompt
    if (!this.promptDone) {
      const was = this.story;
      this.timer--;
      if (this.timer <= ENTER_FROM && input.enter) this.timer = -1;
      if (this.timer >= 0) {
        if (input.left) this.story = 0;
        if (input.right) this.story = 1;
        if (was !== this.story) sound(0x3e16a9);
        this.put(0xdbd, 64, 48, 0.1);
        this.put(0xbd6, 192, 80, 0.1);
        this.put(0xdc0, 340, 150, 0.1);
        this.put(0xdbe, 46, 150, 0.1);
        const x = this.story === 0 ? 46 : 340;
        this.put(0xdc1, x, 150, 0.05);
        this.put(0xdc2, x, 150, 0.05);
        if (this.timer < 0x294) this.digits();
        if (input.esc) {
          sound(0x100a0);
          sound(0x500a9);
          return { kind: 'menu' };
        }
        return undefined;
      }
      sound(0x3416a9);
      this.promptDone = true;
      if (this.story === 0) {
        this.timer = -1;
        this.latch = 0;
      } else this.timer = 0x2d0;
    }
    // Port only (the exe's ring reads no Esc): before a run's first clear, back to the prompt — Original mode has none:
    // to the menu
    if (input.esc && this.latch < 0 && this.phase === 0 && this.choosing && !this.timedOut && !this.cleared.includes(1)) {
      sound(0x100a0);
      sound(0x500a9);
      if (this.original) return { kind: 'menu' };
      this.promptDone = false;
      this.timer = 0x2d0;
      return undefined;
    }
    // FUN_00494890: the ring
    if (this.ringAlive && this.latch < 0 && this.phase !== 1) {
      if (this.original) {
        const ready = this.timer <= ENTER_FROM && this.turn === 0 && !!input.up;
        this.put(ready ? 0xe1f : 0xe1e, 252, 118, 0.1);
        if (ready && input.enter) {
          sound(0x3016a9);
          this.showPieces = true;
        }
      }
      this.ring();
      if (this.showPieces) return undefined;
    }
    // FUN_00494ea0: the selector
    if (this.latch > 0) return undefined;
    if (this.latch !== 0) {
      if (this.phase !== 2) this.put(0xb9a, 320, 80, 0.1, 1, 10);
      if (this.choosing || this.phase !== 2) this.put(0xbd6, 192, 80, 0.05);
    }
    if (this.fade > 0) {
      this.fade--;
      return undefined;
    }
    if (--this.timer < 0) {
      this.timer = 0;
      this.timedOut = true;
      this.choosing = false;
    }
    if (this.turn === 0 && (!this.choosing || this.timedOut)) {
      if (this.latch < 0 && this.phase === 0) {
        sound(0x3416a9);
        this.phase = 2;
        return undefined;
      }
      if (this.phase === 2 && this.latch === -1) {
        sound(0x3416a9);
        this.latch = 0;
        return undefined;
      }
      this.latch = -1;
      if (this.cleared[this.stage] !== 0) this.stage = Math.max(0, this.cleared.findIndex((c) => c === 0));
      return this.story === 0 ? { kind: 'training' } : { kind: 'story', stage: this.stage };
    }
    if (input.left && this.turn !== 1) {
      this.turn = 1;
      this.stage = (this.stage + 1) % 6;
      sound(0x3e16a9);
    }
    if (input.right && this.turn !== 2) {
      this.turn = 2;
      this.stage = (this.stage + 5) % 6;
      sound(0x3e16a9);
    }
    if (this.timer <= ENTER_FROM && this.choosing && !this.timedOut && input.enter) {
      if (this.cleared[this.stage] === 0) this.choosing = false;
      else sound(0x1316a9);
    }
    return undefined;
  }

  /** FUN_00494890's drawing and turning. */
  private ring() {
    if (this.story === 0) return;
    for (let i = 0; i < 6; i++) {
      if (this.turn === 1) {
        this.angles[i] = f32(this.angles[i]! + 2.5);
        if (this.angles[i]! >= 360) this.angles[i] = 0;
      } else if (this.turn === 2) {
        this.angles[i] = f32(this.angles[i]! - 2.5);
        if (this.angles[i]! <= 0) this.angles[i] = f32(this.angles[i]! + 360);
      }
      const a = Math.trunc(this.angles[i]! * SEGA) * ((2 * Math.PI) / 65536);
      const c = Math.cos(a), s = Math.sin(a);
      const scale = f32(1 - (1 - c) * f32(0.1775));
      const alpha = Math.abs(this.angles[i]!) < 0.1 ? 1 : f32((c + 1) * 0.5);
      const x = f32(s * 204 + 320), y = f32(c * 40 + 200);
      this.put(0xe42 + i, x, y, f32(0.1 - c * 20 + 21), scale, 10, alpha);
      const done = this.cleared[i]!;
      if (done !== 0) this.put(done === 1 ? 0xb9c : 0xb92, x, y, f32(0.1 - c * 20 + 20.5), scale, 10, alpha);
    }
    this.put(0xe26, 320, f32(200 + 184), f32(0.1 + 0.1), 1, 10);
    const n = Math.abs(this.turnN);
    let alpha: number;
    if (n <= 8) alpha = 1 - n * 0.125;
    else if (n <= 16) {
      this.named = this.stage;
      alpha = 0;
    } else alpha = n >= 24 ? 1 : (n - 16) * 0.125;
    if (this.cleared[this.named] !== 0) alpha *= 0.5;
    this.put(0xb94 + this.named, 320, f32(200 + 179), 0.1, 1, 10, alpha);
    if (this.turn !== 0) {
      this.turnN += this.turn === 1 ? 1 : -1;
      if (this.turnN >= 24 || this.turnN <= -24 || this.turnN === 0) {
        this.turn = 0;
        this.turnN = 0;
        this.resetAngles();
      }
    }
    this.digits();
    if (!this.choosing && this.turn === 0) this.ringAlive = false;
  }

  /** FUN_00494730: the seconds left under 11. */
  private digits() {
    const s = Math.trunc(this.timer / 60);
    if (s < 11) this.seconds = s;
  }

  private put(id: number, x: number, y: number, z: number, scale = 1, anchor: 0 | 10 = 0, alpha = 1) {
    this.items.push({ id, x, y, z, scale, alpha, anchor });
  }

  /** The sprites, back to front. */
  sprites(): SelectSprite[] {
    return this.showPieces ? [] : [...this.items].sort((a, b) => b.z - a.z);
  }

  /** FUN_004add00 with FUN_004ad410: the seconds as the HUD's digits at view (5400 / P, 4920 / P, −30). */
  digitItems(projScale: number, toWorld: (m: Mat4) => Mat4): DrawItem[] {
    if (this.seconds === undefined || this.showPieces) return [];
    const p = { x: f32(5400 / projScale), y: f32(4920 / projScale), z: -30, s: 1, alpha: 1, sx: 1, sy: 1 };
    const out: DrawItem[] = [];
    if (this.seconds > 9) out.push(hudModel(p, Math.trunc(this.seconds / 10) + 0x1cac, toWorld));
    out.push(hudModel(p, (this.seconds % 10) + 0x1cb6, toWorld));
    return out;
  }
}

/**
 * FUN_004955b0: a new run's chapters (@005c8e0c) — the sixth counts as cleared (2) until the fifth is (FUN_00451a30),
 * except in Original mode with the coin's unlock 0x20.
 */
export function newChapters(mode = 0, unlocks = 0): number[] {
  return [0, 0, 0, 0, 0, mode === 1 && unlocks & 0x20 ? 0 : 2];
}

/** Arcade's chapter state, kept across stages (DAT_00a11a20) and the choice once made. */
export interface ArcadeSelect {
  /** The slots of Original mode (DAT_00a145b4), kept from chapter to chapter. */
  slots?: number[];
  cleared: number[];
  /** Player 1's lives (DAT_00a143c6): kept from chapter to chapter (a clear does not run the game set-up). */
  lives?: number;
  /** Player 2's lives and state (two players), kept the same way. */
  player2?: { lives: number; state?: import('../core/player.ts').PlayerStatus['state'] };
  /** The word rank (DAT_00a3b856) as the last chapter left it. */
  rank?: import('../core/words.ts').RankState;
  /** DAT_00a3b820: the continues left in the run (core/object.ts World.credits). */
  credits?: { left: number };
  /** The run's statistics across its chapters (core/stats.ts; FUN_00483e50 clears them at the run's start). */
  run?: import('../core/stats.ts').RunStats;
  result?: SelectResult;
  /** Original mode's puzzle pieces, to look at from the select. */
  pieces?: PieceStore;
  /** The select on screen, for the 2D layer. */
  live?: ChapterSelect;
}

/**
 * Type 0x6a's task: the select (the prompt, the ring and the selector run as one here — 0x68 / 0x69 / 0x6b spawn
 * nothing of their own). Counts as an enemy while it runs (DAT_00a39546 = 1) so the script waits (op 0x43); Stage 1
 * chosen: the count drops and the script goes on to block 0's entry 1 (the opening). Another chapter, Training or
 * Esc: `w.arcade.result` for the game to start it.
 */
export class SelectTask implements GameObject {
  dead?: boolean;
  private readonly sel: ChapterSelect;

  /** Original mode: the pieces on show over the select. */
  private pieces?: PuzzleScreen;

  constructor(w: World) {
    w.arcade ??= { cleared: newChapters() };
    this.sel = new ChapterSelect(w.arcade.cleared, w.gameMode === 1);
    w.arcade.live = this.sel;
    w.arcade.result = undefined;
    w.enemies = 1;
  }

  update(w: World) {
    if (this.pieces) {
      this.pieces.update(w);
      if (!this.pieces.dead) return;
      this.pieces = undefined;
      this.sel.piecesClosed();
      return;
    }
    // FUN_00494430 / FUN_00494ea0: the pad of each player in (DAT_00a39540 0 / 2 player 1's, 1 / 2 player 2's)
    const set = w.players && w.players.length > 1 ? playersIn(w) : 0;
    const keys = [set === 0 || set === 2 ? w.key : undefined, set === 1 || set === 2 ? w.key2 : undefined];
    const has = (k: string) => keys.includes(k);
    const input: SelectInput = { left: has('ArrowLeft'), right: has('ArrowRight'), enter: has('Enter') || (set >= 1 && !!w.enter2), esc: keys[0] === 'Escape', up: !!w.heldKeys?.up };
    const r = this.sel.step(input, (id) => w.sound?.(id));
    if (this.sel.showPieces && w.pe && w.arcade?.pieces) {
      this.pieces = new PuzzleScreen(w.pe, w, w.arcade.pieces, { chapter: this.sel.stage });
      return;
    }
    if (!r) return;
    this.dead = true;
    w.arcade!.live = undefined;
    if (r.kind === 'story' && r.stage === 0) w.enemies = 0;
    else w.arcade!.result = r;
  }

  draw(): DrawItem[] {
    return [];
  }
}
