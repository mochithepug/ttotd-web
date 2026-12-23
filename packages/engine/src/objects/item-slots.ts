/**
 * Original mode's item slots (DAT_00a3e760 = 1): the pieces a player collected (items 0x11–0x15, FUN_00454b50) wait in
 * four slots at the upper left, over the gauge (`FUN_004adf70`; player 2's 436 px to the left) and the keys F1–F4 use them
 * (`FUN_004ae220` → `FUN_004ae370`), each frame of play from `FUN_004aeae0` — only with one player in play.
 *   0x11  the word rank −6 (the item timer + 2)
 *   0x12  15 seconds in which any key is the right one (DAT_00a3bad0 & 0x400: FUN_004b4260 mode 2)
 *   0x13  every word on the screen types itself, until none has come for 0x3d frames (0x800; `FUN_004b27e0`)
 *   0x14  one word types itself (`FUN_004b2840` / task `FUN_004b2870`)
 *   0x15  15 seconds without being hit (0x2000: the grace held at 10)
 * 0x13 and 0x14 need a word on the screen (`FUN_004ae1e0`), and nothing is used while 0x12, 0x13 or 0x15 runs: sound
 * 0x200a9 instead. The item used shows large at the bottom and both light sets take its colour (`FUN_004ae560`).
 * The coins' unlocks (DAT_00a3e5c8, FUN_00483e50 as a player comes in): 8 — two 0x13 to start with; 0x10 — the first
 * slot always holds a 0x12.
 * The slots stay from chapter to chapter; what the items do (DAT_00a3bac0 … 0xa3badc) starts afresh (FUN_004afd90).
 */
import { identity, rotateYLocal, scaleLocal, translateLocal, type Mat4, type PeImage } from '@ttotd/formats';
import type { ItemState, World } from '../core/object.ts';
import { keyOf, playersIn, setKeyOf, setTypingFlags, typingFlagsOf } from '../core/two-players.ts';
import { itemState } from './items.ts';
import type { HudItem } from './typing-hud.ts';

const f32 = Math.fround;
/** The slot's frame, "empty", and the labels F1–F4 (@0058e3e0). */
const FRAME = 0x1ba5, EMPTY = 0x1b9b, LABELS = [0x1b7f, 0x1b81, 0x1b83, 0x1b84];
export const ITEM_SLOT_MODELS = [FRAME, EMPTY, ...LABELS];
export const ITEM_KEYS = ['F1', 'F2', 'F3', 'F4'];

/** The slots a chapter starts with: those kept from the last one, or a new run's (FUN_00483e50). */
export function startItemSlots(w: World, unlocks: number, kept?: ItemState['collected']) {
  const s = itemState(w);
  w.itemUnlocks = unlocks;
  s.collected = kept ? [...kept] : [0, 0, 0, 0];
  if (!kept && unlocks & 8) {
    const at = unlocks & 0x10 ? 1 : 0;
    s.collected[at] = s.collected[at + 1] = 0x13;
  }
}

/** DAT_00a3bad0 & 0x400: any key counts as the right one. */
export function anyKeyRight(w: World): boolean {
  return w.gameMode === 1 && ((w.items?.used ?? 0) & 0x400) !== 0;
}

export class ItemSlots {
  private readonly pe: PeImage;
  private player = 0;
  private shown = false;
  /** DAT_00839d14: item 0x13's frames without a word. */
  private quiet = 0;
  /** FUN_004b2870's task: its state and frames. */
  private one?: { p: number; state: number; t: number };
  /** FUN_004ae560's task: the item, its frames. */
  private effect?: { item: number; t: number; alpha: number; scale: number; draw: boolean };
  private pressed?: string;

  constructor(pe: PeImage) {
    this.pe = pe;
  }

  /** Before the boxes: F1–F4 are no typing keys. */
  takeKey(w: World) {
    this.pressed = undefined;
    if (w.gameMode !== 1) return;
    for (const p of [0, 1]) {
      const k = keyOf(w, p);
      if (k === undefined || !ITEM_KEYS.includes(k)) continue;
      if (p === playersIn(w)) this.pressed = k;
      setKeyOf(w, p, undefined);
    }
  }

  /** After the boxes: FUN_004aeae0's part, then the tasks. `words`: a word box shows (FUN_004ae1e0). */
  update(w: World, words: boolean) {
    this.shown = false;
    if (w.gameMode !== 1) return;
    const p = playersIn(w), state = w.players?.[p]?.state ?? 'playing';
    if (!w.barsHidden && !w.arcade?.live && (p === 0 || p === 1)) {
      this.player = p;
      if (state === 'playing' && w.hud?.wordsOn) this.step(w, p, words);
      this.shown = (state === 'playing' || state === 'continue') && w.hud?.mode === 2;
    }
    this.stepOne(w);
    this.stepEffect(w);
  }

  /** FUN_004ae220. */
  private step(w: World, p: number, words: boolean) {
    const s = itemState(w);
    if (s.used & 0x2400) {
      const me = w.players?.[p];
      if (s.used & 0x2000 && me) me.grace = 10;
      if (--s.usedLeft < 1) {
        s.usedLeft = 0;
        s.used &= ~0x2400;
      }
    }
    if (s.used & 0x800) {
      let over = true;
      if (w.hud?.mode === 2) over = this.typeAll(w, p);
      else this.stopTyping(w, p);
      if (over) s.used &= ~0x800;
    }
    if ((w.itemUnlocks ?? 0) & 0x10) s.collected[0] = 0x12;
    const i = this.pressed === undefined ? -1 : ITEM_KEYS.indexOf(this.pressed);
    this.pressed = undefined;
    if (i >= 0) this.use(w, p, i, words);
  }

  /** FUN_004ae370. */
  private use(w: World, p: number, i: number, words: boolean) {
    const s = itemState(w), item = s.collected[i]!;
    if (s.used & 0x3c00 || ((item === 0x13 || item === 0x14) && !words)) return void w.sound?.(0x200a9);
    if (item === 0x11) {
      s.timer += 2;
      if (w.words) w.words.rank = Math.max(0, w.words.rank - 6);
    } else if (item === 0x12 || item === 0x15) {
      s.usedLeft = 900;
      s.used |= item === 0x12 ? 0x400 : 0x2000;
    } else if (item === 0x13) {
      s.used |= 0x800;
      this.typeAll(w, p);
    } else if (item === 0x14) {
      this.one = { p, state: 0, t: 0 };
      setTypingFlags(w, p, typingFlagsOf(w, p) | 0x20); // FUN_004b2700(p, 0)
    } else return;
    // FUN_004ae4d0
    this.effect = { item, t: 0, alpha: 0, scale: 1, draw: false };
    w.sound?.(this.pe.u32(0x005e9fa8 + item * 4));
    s.collected[i] = 0;
  }

  /** FUN_004b27e0: each frame a word taken and finished; true once 0x3d frames had none. */
  private typeAll(w: World, p: number): boolean {
    if (w.targets[p] === -1) this.quiet++;
    setTypingFlags(w, p, typingFlagsOf(w, p) | 0x4c);
    if (this.quiet < 0x3d) return false;
    this.stopTyping(w, p);
    return true;
  }

  /** FUN_004b27c0. */
  private stopTyping(w: World, p: number) {
    this.quiet = 0;
    setTypingFlags(w, p, typingFlagsOf(w, p) & ~0x4c);
  }

  /** FUN_004b2870. */
  private stepOne(w: World) {
    const o = this.one;
    if (!o) return;
    const none = w.targets[o.p] === -1;
    if (o.state === 0) {
      if (++o.t > 5) [o.state, o.t] = [1, 0];
    } else if (o.state === 1) {
      if (++o.t > 5) [o.state, o.t] = [3, 0];
      else if (none) setTypingFlags(w, o.p, typingFlagsOf(w, o.p) | 4);
      else o.state = 2;
    } else if (o.state === 2) {
      if (none) [o.state, o.t] = [3, 0];
      else setTypingFlags(w, o.p, typingFlagsOf(w, o.p) | 0x48);
    } else if (++o.t >= 5) {
      setTypingFlags(w, o.p, 0);
      this.one = undefined;
    }
  }

  /** FUN_004ae560: the item large at the bottom, the lights in its colour. */
  private stepEffect(w: World) {
    const e = this.effect;
    w.itemLight = undefined;
    if (!e) return;
    e.draw = false;
    if (++e.t < 2) return;
    const s = itemState(w), timed = (s.used & 0x2400) !== 0, play = w.hud?.mode === 2;
    if (timed ? s.usedLeft <= 0 : e.t >= 0x3d || !play) {
      this.effect = undefined;
      return;
    }
    if (play) {
      const at = 0x005e9fb0 + (e.item - 0x11) * 12, color = [0, 1, 2].map((k) => this.pe.f32(at + k * 4)) as [number, number, number];
      let k = 1 - e.t * f32(1 / 45);
      if (timed) {
        const a = ((w.frame % 0x1e) * 0x888) & 0x7fff;
        k = (Math.sin((a * 2 * Math.PI) / 65536) * 0.3 + 0.7) * s.usedLeft * (1 / 900);
      }
      w.itemLight = { color, k };
    }
    if (e.t < 0xf) {
      e.alpha = f32(e.t * f32(1 / 15));
      e.scale = f32(f32(1 - e.alpha) * 10 + 1);
    } else {
      if (timed && s.usedLeft < 0x5a && w.frame & 4) return; // about to end: it blinks
      e.alpha = e.scale = 1;
    }
    e.draw = play && !w.barsHidden;
  }

  draw(w: World, toWorld: (m: Mat4) => Mat4): HudItem[] {
    const out: HudItem[] = [];
    const r = f32(-30 / w.projScale), k = f32(0.2);
    const put = (model: number, x: number, y: number, scale: number, turn: number, alpha = 1) => {
      const m = rotateYLocal(translateLocal(identity(), f32(r * x) * k, f32(r * y) * k, -30 * k), turn & 0xffff);
      const it: HudItem = { model, world: toWorld(scaleLocal(m, scale * k, scale * k, scale * k)), overlay: true };
      if (alpha < 1) it.alpha = alpha;
      out.push(it);
      return it;
    };
    if (this.effect?.draw) put(this.pe.u16(0x00597ad4 + this.effect.item * 4), 0, 200, this.effect.scale, w.frame << 10, this.effect.alpha);
    if (!this.shown) return out;
    // FUN_004adf70 (FUN_004ade50: scale · 0.4)
    const s = itemState(w), s4 = f32(0.4);
    for (let i = 0; i < 4; i++) {
      const x = 267 - 40 * i - (this.player === 0 ? -(w.sideRoom ?? 0) : 436 + (w.sideRoom ?? 0)), item = s.collected[i]!;
      put(FRAME, x, -175, s4, 0x8000);
      if (item === 0) {
        put(EMPTY, x + 21, -184, 2 * s4, 0).color = [1, 1, 1];
        put(LABELS[i]!, x + 11, -184, 2 * s4, 0).color = [1, 1, 1];
      } else put(this.pe.u16(0x00597ad4 + item * 4), x + 17, -182, f32(this.pe.f32(0x005e9f54 + item * 4) * s4), w.frame << 8);
    }
    return out;
  }
}
