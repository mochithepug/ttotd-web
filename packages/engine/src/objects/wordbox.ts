/**
 * Word box: the task `FUN_004b2a30` that `spawn_record` adds to enemies with word flags (@005a2848). It takes a
 * word when it may first show, follows its owner's anchor (view-space point stored by the rig at joint 1,
 * owner +0x10c..+0x114) with smoothing, and is drawn by `FUN_004aec20` → `FUN_004b0c90`: a frame of nine
 * `tod_boxetc` models (FUN_004b01a0) coloured by danger (distance), the word in yellow and the line to type in
 * white (FUN_004b0890, letters FUN_004b2530). Everything is in game view space, drawn at one tenth of the
 * anchor (the screen position is unchanged, the box is in front of the scene).
 * Typing (one player, English rules of the matcher FUN_004013b0: one key per character, upper-cased; a space
 * may be skipped by typing the character after it): with no target, the first box whose next key matches takes
 * the key (FUN_004b3080) and becomes the target, then each key goes to the target (FUN_004b31f0 → FUN_004b32f0):
 * correct → a letter hit on the owner, the last letter → the word is done (owner hp 0) and the target is free;
 * wrong → a miss. Targeted boxes get the spinning red brackets (FUN_004b07f0 → FUN_004b0530).
 * Two players (re/notes/two-players.md): each has their own target, key, typing flags and progress (the buffer
 * DAT_0087b5e0 + p · 0x150, set from the word's start when the player takes the box); player 2 is served first; the
 * first to finish the word completes the box and both lose it as a target. With both in play the box shows both
 * players' lines (FUN_004b0c90, DAT_00839cb4); brackets red for player 1, blue for player 2 alone.
 * An owner with word flag 0x2000000 (box flag 0x200: the staff roll's words) gets the letters only (FUN_004b1100).
 */
import { addKeyTime, addRankTotals, statsOf, wordDifficulty, wordFinishedPoints } from '../core/stats.ts';
import { asciiToSjis, charMetrics, identity, letterModelId, readWordFlags, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type Mat4, type PeImage } from '@ttotd/formats';
import type { DrawItem, World } from '../core/object.ts';
import type { WordDeck } from '../core/words.ts';
import { restartAttackTimer } from '../core/player.ts';
import { cursorAt } from '../core/shot.ts';
import { TypingHud, type HudItem } from './typing-hud.ts';
import { anyKeyRight, ItemSlots } from './item-slots.ts';
import { keyOf, playersIn, setKeyOf, typingFlagsOf, setTypingFlags, typingInPlay } from '../core/two-players.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;
const K = f32(0.1); // _DAT_004de158

/** What a box needs from its owner. */
export interface WordOwner {
  /** View-space anchor (+0x10c..+0x114), set by the owner's draw; undefined before. */
  anchor?: Vec3;
  /** World-space anchor (+0x100..+0x108). */
  worldAnchor?: Vec3;
  /** Word flags (+0x194). */
  wordFlags: number;
  /** Its slot (+0x3c; set by WordBoxes.attach). */
  boxSlot?: number;
  /** Words left (+0x11c, record hp). */
  hp: number;
  /** Object flags (+0x34). */
  flags: number;
  dead?: boolean;
  /** With word flag 0x4000000: the box's danger, set by the owner (the boss: FUN_004b3d90). */
  danger?: number;
  /** A correct letter from `player` reached it (the +0x34 hit bits, part +0x190). */
  letterHit?(w: World, player: number): void;
  /** The word is complete (hp 0, dead flag 0x4000000). */
  /** The word is complete. false: the attack timer is not restarted. */
  wordDone?(w: World, player: number): boolean | void;
  /** The view position of the part `player`'s last letter hit (+0x190: the joint's +0x278..+0x280), if any. */
  hitPartView?(w: World, player: number): Vec3 | undefined;
  /** Set by the owner (FUN_004b3cb0): drop the target on it, its word and its letter; the box clears it. */
  dropWord?: boolean;
  /** The box's word value (box +0x9e), set when it takes a word (the Stage 3 boss times its attack by it). */
  wordValue?: number;
  /** FUN_004b1cd0: a word given by the owner (Tutorial mode's one-key zombies) instead of one from the deck. */
  fixedWord?: string;
  /** Box +0x4c & 0x400: the box stays on its owner, not pushed off the others (separateBoxes). */
  boxStays?: boolean;
}

/** Frame models @005ea738: corners / edges / centre, top to bottom. */
const FRAME = { tl: 0x129e, t: 0x1373, tr: 0x170c, l: 0x12a3, c: 0x19d, r: 0x1738, bl: 0x12c5, b: 0x13dd, br: 0x1769 };

/** Per-letter metrics and the line's centring offset (FUN_004b0b20 / FUN_004b0b80). */
function lineMetrics(pe: PeImage, text: string) {
  const m = [...text].map((c) => charMetrics(pe, asciiToSjis(pe, c.charCodeAt(0))));
  const width = m.length ? m[0]![1] + m.reduce((s, [adv, left]) => s + f32(adv - left), 0) : 0;
  const centre = m.length ? f32(m[0]![0] * 0.5 - width * 0.5) : 0;
  return { m, width, centre };
}

export class WordBox {
  readonly owner: WordOwner;
  /** Box slot (owner +0x3c) — one first letter per slot. */
  readonly slot: number;
  /**
   * The owner got an entry of DAT_00a3b280 at its set-up (FUN_00420980: only while one of the 14 is free); without
   * one (+0x3c = −1) the box takes no word in typing mode (FUN_004b2a30).
   */
  entry = true;
  word?: string;
  /** Characters typed by each player (their buffers DAT_0087b5e0 + p · 0x150; +0x99 as loaded). */
  typedBy: [number, number] = [0, 0];
  /** Player 1's characters typed. */
  get typed(): number {
    return this.typedBy[0];
  }
  set typed(v: number) {
    this.typedBy[0] = v;
  }
  /** Position (+0x34..+0x3c), size (+0x40), centre alpha (+0x44), danger (+0x48). */
  pos: Vec3 = [0, 0, 0];
  size = 1;
  alpha = f32(0.45);
  danger = 1;
  /** Frame width (+0xa4). */
  width = 0;
  /** Queued for drawing this frame (+0x4c & 8). */
  shown = false;
  /** Player 1 targets this box (+0x4c & 0x20). */
  targeted = false;
  /** Player 2 targets this box (+0x4c & 0x40). */
  targeted2 = false;
  /**
   * FUN_0040a760 (FUN_0040aef0(box, 0)): its frame since a player took the box as the target — for 15 frames the
   * brackets close in on the corners (zoomBrackets) instead of standing there (+0x4c & 0x80); 16: over. The box is drawn
   * before that task runs: on its first frame (0) the standing ones are there too — six sets — and on 15 there are none.
   */
  zoom = 16;
  /** Wrong keys while targeted. */
  misses = 0;
  /** +0x4c & 2 / 4: a wrong key since player 1 / 2 took it as the target (FUN_004b32f0; cleared by FUN_004b3080). */
  missedBy: [boolean, boolean] = [false, false];
  get missed(): boolean {
    return this.missedBy[0];
  }
  set missed(v: boolean) {
    this.missedBy[0] = v;
  }
  /** +0xa0[p]: frames it has been player p's target (0 at the start, + 1 a frame up to 0x708; the word's rank). */
  timers: [number, number] = [0, 0];
  get timer(): number {
    return this.timers[0];
  }
  set timer(v: number) {
    this.timers[0] = v;
  }
  /** Both players in play (DAT_00839cb4, set by the draw's caller): two typing lines. */
  twoLines = false;
  /** The one line's player (FUN_004b1100: the buffer of DAT_00a39540). */
  solo: 0 | 1 = 0;
  /**
   * The network's instant feedback (drawing only): this side's player's keys not yet played by the game (they wait for
   * the input delay) replayed on the boxes — this player's progress and target here as they will be. Set by the host
   * each frame; the game itself never reads it.
   */
  preview?: { p: 0 | 1; typed: number; target: boolean };

  /** Player `q`'s progress as drawn (the preview's for this side's player). */
  shownTyped(q: 0 | 1): number {
    return this.preview && this.preview.p === q ? this.preview.typed : this.typedBy[q];
  }

  /** Player `q` targets this box as drawn. */
  shownTarget(q: 0 | 1): boolean {
    if (this.preview && this.preview.p === q) return this.preview.target;
    return q === 0 ? this.targeted : this.targeted2;
  }

  /**
   * The English matcher on a typed position: how far `key` takes the word from `at` (1, or 2 over a skipped space),
   * 0 when it is the wrong key. (For the preview; the game types through `type`.)
   */
  advanceFor(key: string, at: number): number {
    if (!this.nextKeyMatches(key, at)) return 0;
    const t = this.word ?? '';
    return t[at] === ' ' && key !== ' ' ? 2 : 1;
  }
  /** +0x9e: the word record's value (its low half; the rank's time base, FUN_0040aa90). */
  value = 0;
  /** The typing HUD (set by WordBoxes). */
  hud?: TypingHud;
  /** Frames of the finish popup left (FUN_0040aa90, box +0x4c & 0x10): then the word is cleared for a new one. */
  finish = 0;
  dead?: boolean;
  private readonly pe: PeImage;
  private readonly deck: WordDeck;

  constructor(owner: WordOwner, slot: number, pe: PeImage, deck: WordDeck) {
    this.owner = owner;
    this.slot = slot;
    this.pe = pe;
    this.deck = deck;
  }

  /** FUN_004b2a30 for one player. */
  update(w: World) {
    const o = this.owner;
    this.shown = false;
    if (o.dead) {
      // FUN_00437090 → FUN_00437050 → FUN_004b3cb0: whoever was typing it is free for another
      if (this.word !== undefined && this.finish === 0) for (const p of [0, 1]) if (w.targets[p] === this.slot) w.targets[p] = -1;
      this.deck.release(this.slot);
      this.dead = true;
      return;
    }
    if (this.zoom < 16) this.zoom++;
    if (this.finish > 0) {
      // FUN_0040aa90: 0x5a frames, then +0x4c & ~0x10 and the word cleared (FUN_00401260) — an owner that lives on
      // (word flag 4: the agile zombie) gets a new word
      if (--this.finish === 0) {
        this.word = undefined;
        this.typedBy = [0, 0];
      }
      return;
    }
    if (o.dropWord) {
      // FUN_004b3cb0: targets on it dropped, the line cleared (a new word next time), its letter slot freed
      o.dropWord = false;
      if (this.word !== undefined) {
        for (const p of [0, 1]) if (w.targets[p] === this.slot) w.targets[p] = -1;
        this.word = undefined;
        this.typedBy = [0, 0];
        this.deck.release(this.slot);
      }
    }
    if (!this.entry && w.screen === undefined) return;
    // FUN_004b2a30 in mode 6 (DAT_00a3baa8 = 0 in play): only while words are allowed (DAT_00a3b7c0 — the letterbox
    // task sets it as the bars slide away and clears it once they are back in, core/frame.ts stepHud); on the other
    // screens (the demo, 5) and in the staff roll (mode 8, screen 6) always
    if (w.hud && !w.hud.wordsOn && w.screen === undefined) return;
    const f = o.wordFlags;
    // FUN_004b2a30: the usual conditions, or word flag 0x200 (always — thrown items)
    const may =
      (!(f & 0x400000) && !(f & 0x8000) && w.inFight && o.hp !== 0 && !(o.flags & 0x8100) && !(f & 0x400) && (o.flags & 1) !== 0) ||
      (f & 0x200) !== 0 ||
      ((f & 0x408000) !== 0 && sceneryOnScreen(o, w));
    if (!may || !o.anchor) return;
    let a = o.anchor;
    if (this.word === undefined && o.fixedWord !== undefined) {
      // FUN_004b1cd0 → FUN_004b1d60: the owner's word, at once (value 12: @0058ef58's single keys)
      this.word = o.fixedWord;
      o.fixedWord = undefined;
      this.value = 12;
      this.width = Math.trunc(f32(lineMetrics(this.pe, this.word).width + f32(2.3)));
      this.pos = [a[0], a[1], a[2]];
      this.danger = 1;
      return;
    }
    if (this.word === undefined) {
      if (w.wordPickedFrame === w.frame) return; // one new word per frame (DAT_00839d24)
      const picked = this.deck.pick(this.slot, f, o.hp, w.frame, !!w.drill && [1, 7, 0x17].includes(w.block ?? -1), w.block);
      if (!picked) return;
      this.word = picked.entry.text;
      this.value = picked.entry.value & 0xffff;
      o.wordValue = this.value;
      this.width = Math.trunc(f32(lineMetrics(this.pe, this.word).width + f32(2.3)));
      this.pos = [a[0], a[1], a[2]];
      this.danger = 1;
      w.wordPickedFrame = w.frame;
      // FUN_004b1ef0: no box shown yet this frame (DAT_008395fc) → the reaction clock starts (FUN_00484fb0)
      if (!w.boxesShown) statsOf(w, 0).reactStart = w.frame || 1;
      statsOf(w, 0).wordsPicked++; // DAT_00839c98
      if (w.run && this.owner.wordFlags & 0x400000) w.run.sceneryShown++; // FUN_004b1ef0: +0x176
      restartAttackTimer(w); // FUN_004b1ef0 → FUN_004b1410(2)
      return;
    }
    if (!(f & 0x4000000)) this.danger = dangerOf(o, w);
    else if (o.danger !== undefined) this.danger = o.danger;
    // word flags 0x800 / 0x1000 / 0x2000: the anchor's y (+0x110) moves by z · 64 (@0058f0cc), −z · 96 (@0058e428),
    // −z · 48 (@0058d628) over P — the box a fixed 64 px below its owner (thrown items) or 96 / 48 px above it
    if (f & 0x3800) {
      let y = a[1];
      if (f & 0x800) y = f32(f32(f32(a[2] * 64) / w.projScale) + y);
      if (f & 0x1000) y = f32(y - f32(f32(a[2] * 96) / w.projScale));
      if (f & 0x2000) y = f32(y - f32(f32(a[2] * 48) / w.projScale));
      a = [a[0], y, a[2]];
    }
    if (f & 0x508000) this.pos = [a[0], a[1], a[2]];
    const az = f32(a[2] + 5);
    const scale = this.pos[2] === 0 ? 1 : f32(f32(az - this.pos[2]) / az + 1);
    for (const k of [0, 1] as const) {
      let p = this.pos[k];
      const d = f32(a[k] - p), ad = Math.abs(d);
      if (ad > 10) p = f32(f32(ad - 10) * (a[k] <= p ? -1 : 1) + p);
      this.pos[k] = f32(f32(f32(a[k] - p) * f32(1 / 30) + p) * scale);
    }
    // FUN_004b2a30: player 2 first, then player 1 — each in play (state 5 / 7; player 1 also on screens 5 / 9); a word
    // completed (DAT_00839d10) ends the loop
    for (const p of [1, 0] as const) {
      if (!typingInPlay(w, p)) continue;
      if (this.typing(w, p)) break;
    }
    this.targeted = w.targets[0] === this.slot;
    this.targeted2 = w.targets[1] === this.slot;
    this.alpha = f32(this.targeted || this.targeted2 ? 0.85 : 0.45);
    this.size = 1;
    this.pos[2] = az;
    if (f & 0x4000) {
      // FUN_004ae960: word flag 0x4000 — the box held at view (0, −40 / P · 100, −40) (Drill block 0x15: · 256)
      const k = w.drill && w.block === 0x15 ? 256 : 100;
      this.pos = [0, f32(f32(-40 / w.projScale) * k), -40];
    }
    // (an owner shown by word flag 0x8000 / 0x400000 needs no words left — Peek-a-boo's citizens have hp 0)
    // (and one shown by word flag 0x200 — the Stage 4 boss's chain: FUN_004ae960 shows any box holding a word)
    this.shown = this.owner.hp !== 0 || (f & 0x408200) !== 0;
    if (this.shown) w.boxesShown = (w.boxesShown ?? 0) + 1; // FUN_004ae960: DAT_008395fc + 1
  }

  /** FUN_004b3080 / FUN_004b31f0 for player `p` with this frame's key. Returns whether the word was completed. */
  private typing(w: World, p: 0 | 1): boolean {
    // FUN_004b2a30: owner word flag 0x10000 — shown, but neither targeted nor typed (the Stage 2 boss's closed eye)
    if (this.owner.wordFlags & 0x10000) return false;
    let key = keyOf(w, p);
    const f = typingFlagsOf(w, p);
    if (key !== undefined && key.length === 1 && anyKeyRight(w)) {
      // FUN_004b4260 mode 2 (Original mode's item 0x12): any typed key is the word's own next one
      const held = w.targets[p] === this.slot;
      if (!held && this.owner.wordFlags & 0x800000) return false; // FUN_004b3080: not a new target
      key = (this.word ?? '')[held ? this.typedBy[p] : 0]?.toUpperCase();
    }
    if (f & 0xc) {
      // flags 4 / 8 (the challenge's end): FUN_004b3080 / FUN_004b4260 mode 1 — the word's own next letter, no key
      // (the demo, screen 5: instead only not the other player's target)
      const free = w.screen === 5 ? w.targets[1 - p] !== this.slot : !(this.owner.wordFlags & 0x800000);
      if (w.targets[p] === -1 && f & 4 && free) {
        w.targets[p] = this.slot;
        this.typedBy[p] = 0;
        this.zoom = 0; // FUN_0040aef0(box, 0)
        setTypingFlags(w, p, (f & ~4) | 8);
      }
      if (w.targets[p] === this.slot && this.timers[p] < 0x708) this.timers[p]++;
      if (w.targets[p] === this.slot && typingFlagsOf(w, p) & 8) {
        const g = typingFlagsOf(w, p);
        setTypingFlags(w, p, g & ~(g & 0x40 ? 0x48 : 8));
        return this.accept(w, p, g & 0x40 ? (this.word ?? '').length : undefined); // 0x40 → 0x80: the word is complete
      }
    } else if (f & 0x20) {
      // FUN_004b3080 / FUN_004b32f0: no new target, keys ignored
    } else {
      const st = statsOf(w, p);
      if (w.targets[p] === -1) {
        // FUN_004b3080 → FUN_004013b0 every frame no target is held: the word's next key waited on (FUN_00402220 + 1),
        // a key it doesn't take + 20
        const c = (this.word ?? '')[0];
        addKeyTime(st, c, 1);
        if (key !== undefined && !this.nextKeyMatches(key, 0)) addKeyTime(st, c, 0x14);
      }
      if (w.targets[p] === -1 && key !== undefined && this.nextKeyMatches(key, 0)) {
        // FUN_004b3080: the target taken — the player's buffer from the word's start, its timer and wrong-key flag
        // start again
        w.targets[p] = this.slot;
        this.typedBy[p] = 0;
        this.zoom = 0; // FUN_0040aef0(box, 0)
        this.timers[p] = 0;
        this.missedBy[p] = false;
        // FUN_00484fe0: the frames from the word's appearance to this first key
        if (st.reactStart) {
          st.reactSum += w.frame - st.reactStart;
          st.reactCount++;
          st.reactStart = 0;
        }
      }
      if (w.targets[p] === this.slot) {
        // FUN_004b31f0 → FUN_004b32f0, every frame it is the target: the timer, then this frame's key
        if (this.timers[p] < 0x708) this.timers[p]++;
        addKeyTime(st, (this.word ?? '')[this.typedBy[p]], 1); // FUN_004013b0: the next key waited on
        if (key !== undefined) {
          setKeyOf(w, p, undefined); // one box takes the key
          return this.type(w, p, key);
        }
      }
    }
    return false;
  }

  private nextKeyMatches(key: string, at: number): boolean {
    const t = this.word ?? '';
    const c = t[at];
    if (c === undefined) return false;
    return c.toUpperCase() === key || (c === ' ' && (t[at + 1] ?? '').toUpperCase() === key);
  }

  /** The English matcher: 0x40 correct (a letter hit), 0x80 complete, 0x10 miss. Returns whether it completed. */
  private type(w: World, p: 0 | 1, key: string): boolean {
    const t = this.word ?? '';
    const st = statsOf(w, p);
    st.keys++; // FUN_00484d80: every key the target takes
    const at = this.typedBy[p];
    if (!this.nextKeyMatches(key, at)) {
      addKeyTime(st, t[at], 0x14); // FUN_004013b0: a miss on the key waited for
      // FUN_004b32f0, a wrong key (outside mode 5): the PERFECT count is broken, the word is marked
      this.misses++;
      this.hud?.miss(p);
      w.sound?.(p === 0 ? 0x5517a9 : 0x5617a9); // FUN_004b32f0: MISINPUT1 / MISINPUT2
      if (p === 0) w.missFlag = true; // DAT_00a1450e + p · 0x208
      else w.missFlag2 = true;
      if (w.run && p === 0) w.run.missed = true; // block +0x14e (kept for the run)
      if (w.stage === 5) w.clearChallenge?.(); // a wrong key fails Stage 5's challenges
      if (!(this.owner.wordFlags & 0x200000)) this.missedBy[p] = true;
      else {
        // the Stage 5 boss: the box breaks (FUN_0040a330), every word goes, and it attacks (FUN_004b3e50)
        this.hud?.shatter(w, [this.pos[0], this.pos[1], this.pos[2]], this.width, this.size);
        w.words?.onSetup?.();
        this.owner.flags = (this.owner.flags | 0x100) >>> 0;
        w.mistyped = p;
      }
      return false;
    }
    st.correct++; // FUN_00484da0: a hit / the word complete
    if (this.owner.wordFlags & 8) w.sound?.(p === 0 ? 0x3416a9 : 0x3316a9); // FUN_004b32f0, owner word flag 8: GUN5 / GUN4
    return this.accept(w, p, at + (t[at] === ' ' && key !== ' ' ? 2 : 1)); // a skipped space
  }

  /** A correct letter (typed up to `to`, default the next one): the shot, the hit and, at the end, the word done. */
  private accept(w: World, p: 0 | 1, to = this.typedBy[p] + 1): boolean {
    const t = this.word ?? '';
    this.typedBy[p] = to;
    // FUN_004b31f0: all of the letter first (FUN_004b32f0 → the part hit; the word's last one: the head, wordDone), then
    // the cursor — on that part (word flags 0x20000000, not 0x10, a part set) or else on the owner's anchor; a correct
    // letter pulls the trigger (DAT_00839c70) — core/shot.ts
    this.owner.letterHit?.(w, p);
    const aim = () => {
      const f = this.owner.wordFlags, part = f & 0x20000000 && !(f & 0x10) ? this.owner.hitPartView?.(w, p) : undefined;
      const at = part ?? this.owner.anchor;
      if (at) (w.shots ??= []).push({ player: p, ...cursorAt(at, w.projScale) });
    };
    if (this.typedBy[p] < t.length) aim();
    else {
      // FUN_004b32f0: both players lose the box as a target
      for (const q of [0, 1]) if (w.targets[q] === this.slot) w.targets[q] = -1;
      // FUN_004b32f0: an owner shown by word flag 0x8000 loses it and takes no more words (Reflex 2's zombies — a dead one
      // would get a new box as it sinks)
      if (this.owner.wordFlags & 0x8000) this.owner.wordFlags = ((this.owner.wordFlags & ~0x8000) | 0x400) >>> 0;
      if (this.owner.wordDone?.(w, p) !== false) restartAttackTimer(w); // FUN_004b32f0, word complete → FUN_004b1410(2)
      aim();
      this.deck.release(this.slot); // FUN_004b23e0
      this.finish = 0x5b; // FUN_0040aef0(box, 3)
      statsOf(w, p).wordsDone++; // DAT_00839c9c
      // FUN_004b3b30: the PERFECT count; FUN_0040aa90's first frame: the rank and its popup at the box
      const challenge = (typingFlagsOf(w, p) & 0x20) !== 0;
      this.hud?.wordFinished(this.missedBy[p], challenge, p);
      w.wordValueSum = (w.wordValueSum ?? 0) + (this.value & 0xff); // FUN_004b3b30: DAT_00839ca0 + box +0x9c (byte)
      const rank = this.hud?.rankWord(w, [this.pos[0], this.pos[1], this.pos[2]], t.length, this.value, this.timers[p], (this.owner.wordFlags & 0x10) !== 0 || challenge, p) ?? 5;
      // FUN_0040aa90 → FUN_00484d10: the word's points and its rank bonus (core/stats.ts)
      wordFinishedPoints(statsOf(w, p), this.value, rank, this.owner.wordFlags);
      // FUN_004b32f0: +0x178 a scenery word typed; FUN_0040aa90 → FUN_004850e0 (words without flag 0x8000000) with the
      // word's difficulty (FUN_00485030)
      if (w.run && p === 0) {
        if (this.owner.wordFlags & 0x400000) w.run.sceneryTyped++;
        if (!(this.owner.wordFlags & 0x8000000)) addRankTotals(w.run, rank, wordDifficulty(t));
      }
      this.hud?.shatter(w, [this.pos[0], this.pos[1], this.pos[2]], this.width, this.size); // FUN_0040a330: the glass
      return true;
    }
    return false;
  }

  /** FUN_004b0c90 → items in game view space (`toWorld` turns them into world matrices). */
  draw(toWorld: (m: Mat4) => Mat4): DrawItem[] {
    if (!this.shown || this.word === undefined) return [];
    const items: DrawItem[] = [];
    const p = { x: this.pos[0], y: this.pos[1], z: this.pos[2], s: this.size };
    const at = { ...p };
    const bare = (this.owner.wordFlags & 0x2000000) !== 0; // FUN_004b1100: no frame, no brackets
    if (!bare) this.frame(p, items, toWorld);
    p.z = f32(p.z + 0.01);
    if (!bare && (this.shownTarget(0) || this.shownTarget(1))) {
      if (this.zoom === 0 || this.zoom > 15) this.brackets(p, items, toWorld);
      this.zoomBrackets(at, items, toWorld);
    }
    const { centre } = lineMetrics(this.pe, this.word);
    const n = [...this.word].length;
    const x0 = p.x, y0 = p.y, s = p.s;
    if (n > 1) this.line(items, toWorld, this.word, f32(centre * s * 0.75 + x0), f32(s * f32(0.13) + y0), p.z, s, true, 0);
    // the typing line: the buffer of the one playing (FUN_004b1100, DAT_00a39540); with both in play (DAT_00839cb4) a
    // word of two or more letters shows both players' lines at 0.8 — player 1's at y − s · @0058f0bc, player 2's at
    // y − s · 0.8 · @0058f0b8
    const shown = this.shownTyped(this.solo);
    if (n === 1) this.line(items, toWorld, this.word, x0, f32(y0 - s * f32(0.65)), p.z, f32(s * f32(1.2)), false, shown);
    else if (this.twoLines) {
      const s8 = f32(s * f32(0.8)), x = f32(centre * s8 * 0.75 + x0);
      this.line(items, toWorld, this.word, x, f32(y0 - s * this.pe.f32(0x0058f0bc)), p.z, s8, false, this.shownTyped(0));
      this.line(items, toWorld, this.word, x, f32(y0 - f32(s8 * this.pe.f32(0x0058f0b8))), p.z, s8, false, this.shownTyped(1));
    } else this.line(items, toWorld, this.word, f32(centre * s * 0.75 + x0), f32(y0 - s * f32(1.3)), p.z, s, false, shown);
    // FUN_004aec20: box flag 0x100 (set while the owner has word flag 0x10000 — shown, but it can't be typed: the
    // Stage 2 boss's closed eye) → the box drawn with the light at 0.1 (FUN_004c2b30(0.1, 0.1, 0.1)) instead of 1:
    // frame and letters dimmed
    if (this.owner.wordFlags & 0x10000) for (const it of items as HudItem[]) it.lightLevel = f32(0.1);
    return items;
  }

  private line(items: DrawItem[], toWorld: (m: Mat4) => Mat4, text: string, x: number, y: number, z: number, s: number, word: boolean, hidden: number) {
    letterLine(this.pe, items, toWorld, text, x, y, z, s, word, hidden);
  }

  /** FUN_004b01a0 (with FUN_004affd0 / FUN_004afd50 applied to `p`): the nine frame pieces. */
  private frame(p: { x: number; y: number; z: number; s: number }, items: DrawItem[], toWorld: (m: Mat4) => Mat4) {
    fitToScreen(p, this.width, this.projScale, this.sideRoom, this.large);
    const w = this.width, s = p.s;
    const span = f32((w - 2) * s), half = f32(span * 0.5);
    const left = f32(p.x - half), right = f32(left + span), mid = f32(half + left);
    // (two players, DAT_00839cb4: the frame from 0.65 · s higher, its middle row 1.3 tall)
    let y = f32(p.y - s);
    if (this.twoLines) y = f32(y - f32(s * this.pe.f32(0x0058f0ac)));
    const d = this.danger;
    const blink = (this.frameCounter & 4) !== 0 ? 1 : 0;
    const color: [number, number, number] = d === 0 ? [1, blink, 0] : d <= 0.5 ? [1, f32(d + d), 0] : [f32((1 - d) * 2), 1, 0];
    // The centre is set black once at start-up (FUN_004afd90) and left out of the danger colouring.
    const piece = (model: number, x: number, y: number, sx: number, sy: number, tint = true) => {
      const local = scaleLocal(translateLocal(identity(), x * K, y * K, p.z * K), sx * s * K, sy * s * K, s * K);
      const item: DrawItem = { model, world: toWorld(local), color: tint ? color : [0, 0, 0], overlay: true };
      // the black centre lets a little of the scene through. The PC exe v1.0 sets an alpha for it (+0x44: 0.45, 0.85 once
      // it is a player's target, FUN_004b2a30), but FUN_004b0490 never uses it: solid there. A sharp picture of the
      // original game (Stage 1 block 0), laid over ours: 0.20 of the scene through an untyped box; nothing to be seen
      // through typed ones in others
      if (!tint) item.alpha = this.targeted || this.targeted2 ? 0.98 : 0.8;
      items.push(item);
    };
    const lh = this.twoLines ? f32(1.3) : 1;
    piece(FRAME.tl, left, y, 0.25, 0.25);
    piece(FRAME.t, mid, y, f32((w - 1) * 0.5 - 0.03), 0.25);
    piece(FRAME.tr, right, y, 0.25, 0.25);
    y = f32(lh * s + y);
    const h = f32(lh + 0.25);
    piece(FRAME.l, left, y, 0.25, h);
    piece(FRAME.c, mid, y, f32((f32((w - 0.5) * 0.5) - f32(w * 0.08) - 0.03) * 0.5), f32(h * 0.5 + 0.025), false);
    piece(FRAME.r, right, y, 0.25, h);
    y = f32(lh * s + y);
    piece(FRAME.bl, left, y, 0.25, 0.25);
    piece(FRAME.b, mid, y, f32((w - 1) * 0.5 - 0.03), 0.25);
    piece(FRAME.br, right, y, 0.25, 0.25);
  }

  /** FUN_0040a760 → FUN_004b0830: up to five sets of brackets, 3 frames apart, shrinking from twice the size onto the box. */
  private zoomBrackets(at: { x: number; y: number; z: number }, items: DrawItem[], toWorld: (m: Mat4) => Mat4) {
    for (let i = this.zoom; i < 15; i += 3) {
      const p = { x: at.x, y: at.y, z: f32(at.z - f32(0.01)), s: f32(2 - i * f32(1 / 15)) };
      fitToScreen(p, this.width, this.projScale, this.sideRoom, this.large);
      this.brackets(p, items, toWorld);
    }
  }

  /** FUN_004b07f0 → FUN_004b0530: four bracket models 0x1ccb at the corners, spinning (frame × 1092), red. */
  private brackets(p: { x: number; y: number; z: number; s: number }, items: DrawItem[], toWorld: (m: Mat4) => Mat4) {
    const hw = f32(f32(this.width + 0.2) * p.s * 0.5), sc = f32(p.s * f32(0.075));
    const h = this.twoLines ? f32(f32(p.s * f32(2.1)) * this.pe.f32(0x004f1100)) : f32(p.s * f32(2.1)); // FUN_004b0530: × 1.3 with two players
    const spin = (this.frameCounter * 1092) | 0;
    for (const [sx, sy, rz] of [[-1, 1, 0xa000], [-1, -1, 0xe000], [1, 1, 0x6000], [1, -1, 0x2000]] as const) {
      let m = translateLocal(identity(), f32(p.x + sx * hw) * K, f32(p.y + sy * h) * K, p.z * K);
      m = scaleLocal(rotateYLocal(rotateZLocal(m, rz), spin), sc, sc, sc);
      // FUN_004b0530: player 1's target red, player 2's alone blue
      items.push({ model: 0x1ccb, world: toWorld(m), color: this.shownTarget(0) ? [1, 0, 0] : [0, 0, 1], overlay: true });
    }
  }

  /** Set by the owner of the box list each frame (g_rng_counter for the blink, DAT_00a11a10). */
  frameCounter = 0;
  projScale = 1;
  /** World.sideRoom. */
  sideRoom = 0;
  /** The Options' word size Large (DAT_00a3c1e7 = 1). */
  large = false;
}

/** FUN_004b3bc0: 0 within 20 of the player, 1 beyond 60. */
function dangerOf(o: WordOwner, w: World): number {
  const a = o.worldAnchor;
  if (!a) return 1;
  const e = w.player ?? w.eye; // DAT_00a396a0: the player position, not the eye
  const d = f32(Math.hypot(a[2] - e[2], a[0] - e[0]));
  if (d < 20) return 0;
  if (d > 60) return 1;
  return f32(f32(d - 20) * f32(0.025));
}

/** DAT_00a3c1e7: the Options' word size, 1 Large. */
export const largeWords = (w: World) => w.settings?.wordSize === 1;

/**
 * FUN_004affd0's size by depth: as at the depth 28 when nearer, as at 32 when farther — with word size Large 5 less,
 * which is some 20 % bigger on the screen.
 */
export function sizeAtDepth(s: number, z: number, large: boolean): number {
  const near = large ? 23 : 28, far = large ? 27 : 32;
  if (z < -far) s = f32((f32(-far - z) / far + 1) * s);
  if (-near < z) s = f32((1 - f32(z + near) / near) * s);
  return s;
}

/** FUN_004afd50 + FUN_004affd0: bring a near box to depth 10, size by depth, keep it on screen. */
export function fitToScreen(p: { x: number; y: number; z: number; s: number }, width: number, projScale: number, side = 0, large = false) {
  if (-10 < p.z) {
    const z = p.z;
    p.z = -10;
    p.x = f32(f32(p.x / z) * -10);
    p.y = f32(f32(p.y / z) * -10);
  }
  const room = f32(270 + side - f32(width + width) * p.s * 4);
  p.s = sizeAtDepth(p.s, p.z, large);
  const r = f32(p.z / projScale);
  if (width > (large ? 23 : 25)) p.x = 0;
  else {
    const lim = f32(r * room);
    if (p.x <= -lim) {
      if (p.x < lim) p.x = lim;
    } else p.x = -lim;
  }
  if (r * -150 < p.y) p.y = f32(r * -150);
  else if (p.y < r * 150) p.y = f32(r * 150);
}

/**
 * FUN_004aec20's first pass: push overlapping boxes apart vertically (screen space, 96 px). Not a box with +0x4c & 0x600:
 * 0x400 set by its owner (Reflex 1's barrels, Reflex 2, the lessons' one-key zombies), 0x200 the staff roll's words —
 * the others still move off it.
 */
export function separateBoxes(boxes: WordBox[], projScale: number, side = 0) {
  const s = projScale, wide = 270 + side;
  boxes.forEach((a, i) => {
    if (a.owner.boxStays || a.owner.wordFlags & 0x2000000) return;
    boxes.forEach((b, j) => {
      if (i === j || a.pos[2] === 0 || b.pos[2] === 0) return;
      const ra = f32(a.pos[2] / s), rb = f32(b.pos[2] / s);
      for (const [box, r] of [[a, ra], [b, rb]] as const) {
        box.pos[0] = Math.min(Math.max(box.pos[0], f32(r * wide)), f32(r * -wide));
        box.pos[1] = Math.min(Math.max(box.pos[1], f32(r * 150)), f32(r * -150));
      }
      const ya = f32((s * a.pos[1]) / a.pos[2]), yb = f32((s * b.pos[1]) / b.pos[2]);
      const dy = Math.abs(ya - yb);
      if (dy >= 96) return;
      const dx = Math.abs(f32((s * a.pos[0]) / a.pos[2]) - f32((s * b.pos[0]) / b.pos[2]));
      if (dx < a.width * 25 || a.width > 8) a.pos[1] = f32(f32(96 - dy) * (ya <= yb ? -ra : ra) * f32(0.2) + a.pos[1]);
    });
  });
}

/**
 * Esc as a frame key: the exe's key table @008479f0 gives it code ')' (scan code 1) and the box task cancels the target
 * on that code. A named token here, so a typed ')' (Drill mode's special keys) stays a letter.
 */
export const CANCEL_KEY = 'Cancel';

/** FUN_004b3c30: a scenery owner's view position projects inside the 640×480 screen and op 0x66 allows boxes. */
function sceneryOnScreen(o: WordOwner, w: World): boolean {
  const a = o.anchor;
  if (!a || w.sceneryWords !== 1) return false;
  const x = f32(f32(w.projScale * a[0]) / a[2]), y = f32(f32(w.projScale * a[1]) / a[2]);
  return x >= -320 && x <= 320 && y >= -240 && y <= 240;
}

const isWordOwner = (o: unknown): o is WordOwner => typeof o === 'object' && o !== null && 'wordFlags' in o;

/** All word boxes: created with their owners (spawn_record), updated after the objects, drawn last. */
export class WordBoxes {
  boxes: WordBox[] = [];
  /** The rank popups, PERFECT and its gauge (FUN_004aeae0). */
  readonly hud = new TypingHud();
  /** Original mode's item slots (FUN_004aeae0). */
  readonly slots: ItemSlots;
  private readonly pe: PeImage;
  readonly deck: WordDeck;
  /** Word setups applied (EventPlayer.words.count). */
  private setups = 0;

  constructor(pe: PeImage, deck: WordDeck) {
    this.pe = pe;
    this.deck = deck;
    this.slots = new ItemSlots(pe);
  }

  /** spawn_record: a box for `obj` if its type has word flags (@005a2848; typing mode assumed). */
  add(obj: unknown, type: number) {
    // a placed prop's set-up adds its own box (FUN_004bec00(FUN_004b2a30) with the kind's flags)
    if (!readWordFlags(this.pe, type) && !(isWordOwner(obj) && obj.wordFlags)) return;
    // spawn_record marks every owner of the type (+0x33 |= 0xdc) — civilians too, whose box never shows
    if (typeof obj === 'object' && obj !== null) this.owners.add(obj);
    this.attach(obj);
  }

  /** Owners that got a box (+0x33 = 0xdc, FUN_004ae920): they take no stray shots. */
  private readonly owners = new WeakSet<object>();

  hasWordBox(o: unknown): boolean {
    return typeof o === 'object' && o !== null && this.owners.has(o);
  }

  /** A box for an owner that brings its own word flags (FUN_004bec00(FUN_004b2a30) — e.g. a thrown item). */
  attach(obj: unknown) {
    // only an owner with word flags gets a box (a barrel of the stack without an item has none: FUN_00455ca0 starts
    // no box task for it — with flags 0 it used to pass the box's fight condition and show a word)
    if (!isWordOwner(obj) || !obj.wordFlags) return;
    this.owners.add(obj as object);
    const used = new Set(this.boxes.map((b) => b.slot));
    let slot = 0;
    while (used.has(slot) && slot < 13) slot++;
    const box = new WordBox(obj, slot, this.pe, this.deck);
    box.entry = this.register(obj as object);
    box.hud = this.hud;
    this.boxes.push(box);
    obj.boxSlot = slot; // owner +0x3c
  }

  /**
   * FUN_004b3d00 (start of every word set-up, FUN_004b1510): each owner's box (FUN_004b3cb0) — players targeting it
   * lose the target, its line is cleared (FUN_00401260) and its letter slot freed (FUN_004b23e0); both typing buffers
   * are emptied. The boxes then pick new words at the new level.
   */
  clearWords(w: World) {
    for (const b of this.boxes) {
      if (b.owner.dead || b.word === undefined || b.finish > 0) continue;
      for (const p of [0, 1]) if (w.targets[p] === b.slot) w.targets[p] = -1;
      b.word = undefined;
      b.typedBy = [0, 0];
      this.deck.release(b.slot);
    }
  }

  /**
   * DAT_00a3b280: 14 entries. A character's rig set-up (FUN_004742a0) and a thrown item (FUN_00449980) take the first
   * free one (FUN_00420980) — none when all are taken; the object's end frees it. Here: the owners with a box.
   */
  private readonly table: ({ dead?: boolean } | undefined)[] = Array(14).fill(undefined);
  private register(o: { dead?: boolean }): boolean {
    const i = this.table.findIndex((e) => !e || e.dead);
    if (i < 0) return false;
    this.table[i] = o;
    return true;
  }

  /** DAT_00a3b280's live owners, in entry order. */
  tableOwners(): object[] {
    return this.table.filter((e): e is { dead?: boolean } => !!e && !e.dead);
  }

  /** FUN_0041ac10: the free DAT_00a3b280 entries. */
  freeSlots(): number {
    return this.table.filter((e) => !e || e.dead).length;
  }

  /** Event op 0x61 since the last frame → FUN_004b1510. */
  applySetup(words: { group: number; budget: number; count: number; op2f?: number; clamp?: [number, number] }, w?: World) {
    for (; this.setups < words.count; this.setups++) {
      if (w) this.deck.items ??= () => w.items;
      // (as they were at the op: the script may set them again in the same frame)
      if (words.clamp) this.deck.putClamp(words.clamp);
      if (words.op2f !== undefined) this.deck.op2f = words.op2f !== 0;
      this.deck.setup(words.group, words.budget);
    }
  }

  update(w: World) {
    this.deck.items ??= () => w.items;
    w.boxesShown = 0; // DAT_008395fc: the boxes in this frame's draw list
    this.hud.update(w);
    this.slots.takeKey(w);
    // FUN_004b2a30: key ')' — Esc (scan code 1 → @008479f0) — with a target cancels it: the player's buffer is
    // emptied and the word starts again (FUN_00401310 / FUN_00401ce0) with sound 0x3e16a9.
    for (const p of [1, 0] as const) {
      if (keyOf(w, p) === CANCEL_KEY && !(typingFlagsOf(w, p) & ~0x102) && (!w.hud || w.hud.wordsOn)) {
        const t = this.boxes.find((b) => b.slot === w.targets[p]);
        if (t) t.typedBy[p] = 0;
        w.targets[p] = -1;
        w.sound?.(0x3e16a9);
        setKeyOf(w, p, undefined);
      }
      // FUN_004b2a30: a targeted scenery box (flags 0x408000) loses the target once op 0x66 turned boxes off
      if (w.sceneryWords !== 1) {
        const t = this.boxes.find((b) => b.slot === w.targets[p]);
        if (t && t.owner.wordFlags & 0x408000) {
          t.typedBy[p] = 0;
          w.targets[p] = -1;
          w.sound?.(0x3e16a9);
        }
      }
    }
    // FUN_004b0c90: DAT_00839cb4 — both players in play (states 5 / 4, or 7 / 4) or the demo
    const st = (q: number) => (w.players?.[q] ? (w.players[q]!.state ?? 'playing') : undefined);
    const two = (['playing', 'continue'].includes(st(0) ?? '') && ['playing', 'continue'].includes(st(1) ?? '')) || (['ending', 'continue'].includes(st(0) ?? '') && ['ending', 'continue'].includes(st(1) ?? ''));
    const solo = playersIn(w) === 1 ? 1 : 0;
    for (const b of this.boxes) {
      b.twoLines = two;
      b.solo = solo;
      b.update(w);
      b.frameCounter = w.frame;
      b.projScale = w.projScale;
      b.sideRoom = w.sideRoom ?? 0;
      b.large = largeWords(w);
    }
    this.boxes = this.boxes.filter((b) => !b.dead);
    // FUN_004aec20: the overlap separation runs once a game frame — it moves each box's position, so doing it in the
    // draw (once per displayed frame) made the boxes jitter against a still enemy at refresh rates above 60 Hz.
    separateBoxes(this.boxes.filter((b) => b.shown), w.projScale, w.sideRoom);
    this.slots.update(w, this.boxes.some((b) => b.shown && b.word !== undefined));
  }

  /** FUN_004aec20: draw each shown box (its position already settled by update). */
  draw(w: World, toWorld: (m: Mat4) => Mat4): DrawItem[] {
    const items: DrawItem[] = this.boxes.filter((b) => b.shown).flatMap((b) => b.draw(toWorld));
    // FUN_004aeae0 after the boxes: the rank popups (their own tasks), PERFECT and the gauge
    return [...items, ...this.hud.draw(w, toWorld), ...this.slots.draw(w, toWorld)];
  }
}

/** FUN_004b0890 / FUN_004b2530: one line of letter models in game view space; `word` line yellow, typing line white. */
export function letterLine(pe: PeImage, items: DrawItem[], toWorld: (m: Mat4) => Mat4, text: string, x: number, y: number, z: number, s: number, word: boolean, hidden = 0) {
  const { m } = lineMetrics(pe, text);
  [...text].forEach((ch, i) => {
    const [adv, left] = m[i]!;
    x = f32(x - left * s * 0.75);
    if (i >= hidden) {
      const c = ch.charCodeAt(0) & 0x7f;
      const model = letterModelId(pe, c);
      if (model) {
        const drop = c === 0x67 || c === 0x70 || c === 0x71 || c === 0x79 ? f32(s * -0.2) : c === 0x6a ? f32(s * -0.1) : 0;
        const local = scaleLocal(translateLocal(identity(), x * K, (drop + y) * K, z * K), s * K, s * K, s * K);
        items.push({ model, world: toWorld(local), color: [1, 1, word ? 0 : 1], overlay: true });
      }
    }
    x = f32(adv * s * 0.75 + x);
  });
}

/**
 * FUN_004b1030 (the Stage 3 boss's question, FUN_004b1b60): the line at (slide · −30 / P, 130 · −30 / P, −30) in game
 * view space, size 1 — z + 0.01, x + the centring offset · 0.75, y − 0.4 — in yellow.
 */
export function questionLine(pe: PeImage, text: string, slide: number, projScale: number, toWorld: (m: Mat4) => Mat4): DrawItem[] {
  const k = f32(-30 / projScale), items: DrawItem[] = [];
  const { centre } = lineMetrics(pe, text);
  letterLine(pe, items, toWorld, text, f32(centre * 0.75 + f32(slide * k)), f32(f32(130 * k) - f32(0.4)), f32(-30 + f32(0.01)), 1, true);
  return items;
}
