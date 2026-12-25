/**
 * Which words enemies get — the exe's word state (re/notes/overview.md "Typing: words, word boxes, targeting").
 *
 *   setup(group, budget)  FUN_004b1510 via event op 0x61: level from the time budget and rank (FUN_004b16b0) →
 *                         0: category 1 (built-in two-letter words), n: the group's word file of level n;
 *                         budget −2: a random file of the group (and boxes then ignore their own categories).
 *   pick(slot, flags, hp) FUN_004b1f80: category by the owner's word flags / hp (FUN_004b2400), a random index
 *                         not among the last 16 picks (FUN_004b19f0), accepted when its first key differs from
 *                         every other box slot's (FUN_004b23a0 / FUN_004020a0; 14 slots).
 *   rank                  DAT_00a3b856 (FUN_00437c60 / FUN_00451ff0): starts at 1 (a fresh save, one player:
 *                         @004f43cc[0] −3 + 4 per player), +1 every 0x708 frames (+2 with ≥ 4 lives), plus
 *                         the pending change DAT_00a11d14 (−2 per hit, core/player.ts); 0–15; when it drops the
 *                         0x708 timer restarts; read capped at 12 in Stage 1.
 * Item word lists (DAT_00a3bac0 & 4 / 8) are applied by WordBoxes.applySetup (objects/items.ts).
 * A game starts at rank 1 (FUN_00451fc0, @004f43cc[2]) and keeps it from chapter to chapter (`keepRank`); Boss mode by its
 * level (FUN_00423250).
 */
import { charsetToAscii, readBuiltinWords, readWordLevelTables, wordFileName, wordLevel, type PeImage, type WordEntry } from '@ttotd/formats';
import type { CrtRand } from './rand.ts';

export interface PickedWord {
  entry: WordEntry;
  category: number;
}

/** The rank DAT_00a3b856, its timer DAT_00a3b43c, the change to come DAT_00a11d14 and the player count DAT_00a3b842. */
export interface RankState {
  rank: number;
  timer: number;
  pending: number;
  count: number;
}

/** First key of a word (FUN_00402120 for the English charset: the first character, upper-cased). */
const firstKey = (e: WordEntry) => (e.text[0] ?? '').toUpperCase();

/**
 * The groups of word files a stage can ask for, to load before it starts: group 0, by its script (event op 0x61: 2 in
 * Stage 1; 9, 4 and 10 in Drill mode's block 7 — two letters, one key, three letters), by the items 11 / 6 (5 / 7) and by its bosses:
 * Stage 3's quiz and its rematch in Stage 6 (3, FUN_00405190), Stage 4's chain (6, FUN_0048c1a0), Stage 6's last phase
 * (8, FUN_00415910).
 */
export function stageWordGroups(stage: number): number[] {
  if (stage === 8) return [0, 4, 9, 10];
  const items = stage <= 6 ? [5, 7] : [];
  return [0, 2, ...(stage === 3 || stage === 6 ? [3] : stage === 4 ? [6] : []), ...(stage === 6 ? [8] : []), ...items];
}

export class WordDeck {
  /** Current default category (DAT_00839cc0) and its list. */
  category = 1;
  private file: WordEntry[] = [];
  /** FUN_004b1910: every box takes its word from built-in list `category` (DAT_00839cc0, DAT_00839c94 = 1). */
  useList(category: number) {
    this.category = category;
    this.forceDefault = true;
  }
  /** FUN_004b3f80(2, i): entry `i` of the loaded word file (a quiz file's question is entry 0), if one is loaded. */
  fileEntry(i: number): WordEntry | undefined {
    return this.category === 2 ? this.file[i] : undefined;
  }
  /**
   * DAT_00a3bacc with DAT_00a3bac0 & 0x104 (the Stage 6 boss's answers, FUN_00415910; the Stage 4 boss's chain,
   * FUN_0048c1a0; item 6's bonus list, FUN_004b1510): boxes of category 2 (or word flag 0x2000000) take the loaded
   * file's entries in order from this index; −1 off (and off once the file runs out). While on, set-ups of group 0 are
   * passed over.
   * The staff roll's lists (categories 3 / 4, FUN_004b1910) go the same way, from entry 0.
   */
  ordered = -1;
  /** The released items (DAT_00a3bac0 & 4 / & 8), for `setup` — FUN_004b1510 reads them for every caller. */
  items?: () => { flags: number } | undefined;
  /** DAT_00a3bac0 & ~0x104, DAT_00a3bacc = 0 (FUN_004b4330, and FUN_004b1f80 at the list's end). */
  endOrder() {
    this.ordered = -1;
    const s = this.items?.();
    if (s) s.flags &= ~4;
  }
  /** DAT_00839c94: boxes keep the default category. */
  private forceDefault = false;
  /** Last 16 picked indexes (DAT_00839cc4) and the write position (DAT_00839d04). */
  private recent = new Int32Array(16).fill(-1);
  private recentPos = 0;
  /** First key per box slot (DAT_00839c80). */
  readonly slots: string[] = Array(14).fill('');
  rank = 1;
  /** DAT_005eaa14: the rank saved by event op 0x2f (−1 none). */
  savedRank = -1;
  /** FUN_004b3de0(n): 1 saves the rank (if none is saved), 0 puts a saved one back; any other n drops it; clamp 0–15. */
  saveRank(n: number) {
    if (n === 1) {
      if (this.savedRank === -1) this.savedRank = this.rank;
    } else {
      if (n === 0 && this.savedRank !== -1) this.rank = this.savedRank;
      this.savedRank = -1;
    }
    this.rank = Math.max(0, Math.min(15, this.rank));
  }
  /** FUN_004b3d00, called by every set-up (WordBoxes.clearWords). */
  onSetup?: () => void;
  /** DAT_005ea734 / DAT_00839ca8: the level value's clamp (event op 0x68; 2000 / 0 until set). */
  clamp: [number, number] = [2000, 0];
  /**
   * FUN_004b1a50(2, chars) → DAT_00839d08 / DAT_00839c3c: keys a word should not have (Tutorial mode's FREE with
   * numbers or symbols off) — a pick first tries twice the list for one without them (FUN_004b24c0).
   */
  exclude = '';
  /**
   * FUN_004b1a50(1, keys) (DAT_00839d08 = 1, the keys at DAT_00839c3c): words with one of these keys are tried first
   * (FUN_004b24c0) — Drill mode's practice of the worst keys.
   */
  include = '';
  /** The last set-up's group and budget (DAT_00839cb8 / DAT_00839cbc) — FUN_004b1990 repeats it. */
  lastSetup?: [number, number];
  private readonly tables;
  private readonly builtin = new Map<number, WordEntry[]>();
  private readonly pe: PeImage;
  private readonly loadFile: (name: string) => WordEntry[] | undefined;
  private readonly rng: CrtRand;
  /** Stage index DAT_00a10c08 (0 = Stage 1). */
  private readonly stageIndex: number;

  constructor(pe: PeImage, loadFile: (name: string) => WordEntry[] | undefined, rng: CrtRand, stageIndex = 0) {
    this.pe = pe;
    this.loadFile = loadFile;
    this.rng = rng;
    this.stageIndex = stageIndex;
    this.tables = readWordLevelTables(pe);
  }

  /** DAT_00a3e760 = 4: Boss mode keeps the rank by its level (FUN_0040a0f0), not by the stage. */
  bossMode = false;
  /**
   * DAT_005ea9e4 (FUN_004aea10): the level value of a budget — 0.1, in Arcade and Original by the Options' difficulty
   * (`difficultyScale`).
   */
  scale = 0.1;
  /** DAT_00a143a8 ≠ 0 (event op 0x2f, a boss's fight): no items' lists, the level kept near the budget's own. */
  op2f = false;
  private scriptClamp?: [number, number];

  /** @0058e410[difficulty] · 0.1: 0.06, 0.08, then 0.1 — Hard and Very Hard have Normal's words. */
  difficultyScale(difficulty: number): number {
    return this.stageIndex < 7 ? Math.fround(this.pe.f32(0x0058e410 + difficulty * 4) * Math.fround(0.1)) : 0.1;
  }

  /** Event op 0x68's clamp, once for each time the script sets it: the set-ups and the drill body put their own over it. */
  putClamp(c: [number, number]) {
    if (c !== this.scriptClamp) this.scriptClamp = this.clamp = c;
  }

  /** Rank as read by the word code and the enemies (FUN_00437c60): 12 at most in Stage 1, 14 in Stage 2 — and it stays so. */
  get effectiveRank() {
    if (!this.bossMode && this.stageIndex < 2) this.rank = Math.min(this.stageIndex === 0 ? 12 : 14, this.rank);
    return Math.max(0, Math.min(15, this.rank));
  }

  /** DAT_00a11d14: rank change waiting for the next update (−2 per hit). */
  private rankPending = 0;
  /** DAT_00a3b43c: the rank timer (starts at 1, FUN_00409f70; restarts when the rank drops). */
  private rankTimer = 1;
  /** The level of the current word set-up (0: the built-in two-letter words) — for the debug line. */
  level = 0;

  /** What goes on into the next chapter: FUN_004515a0 sets the rank once a game, FUN_00451ac0 (a chapter's end) leaves it. */
  keepRank(): RankState {
    return { rank: this.rank, timer: this.rankTimer, pending: this.rankPending, count: this.lastCount };
  }
  putRank(s: RankState) {
    [this.rank, this.rankTimer, this.rankPending, this.lastCount] = [s.rank, s.timer, s.pending, s.count];
  }

  adjustRank(delta: number) {
    this.rankPending += delta;
  }

  /** DAT_00a3b842: the player count at the last update. */
  private lastCount = 0;

  /**
   * FUN_00451ff0 (+ FUN_00451f20's timer), once a frame; `lives` = player 1's. Two players (`two`): a change in the
   * player count DAT_00a3b840 moves the rank by 4 a player; the +2 every 0x708 frames needs 4 lives of the one in
   * (DAT_00a39540 0 / 1) or 6 of both together (2).
   */
  tick(lives = 0, two?: { set: number; lives2: number; count: number }) {
    const before = this.rank;
    if (two && this.lastCount !== 0) this.rank += (two.count - this.lastCount) * 4;
    let r = this.rank;
    const bonus = !two || two.set === 0 ? lives >= 4 : two.set === 1 ? two.lives2 >= 4 : two.set === 2 && lives + two.lives2 >= 6;
    if (this.rankTimer % 0x708 === 0) r += bonus ? 2 : 1;
    if (two) this.lastCount = two.count;
    r += this.rankPending;
    this.rankPending = 0;
    r = Math.max(0, Math.min(15, r));
    if (r < before) this.rankTimer = 0;
    this.rank = r;
    this.rankTimer++;
  }

  private list(category: number): WordEntry[] {
    if (category === 2) return this.file;
    let l = this.builtin.get(category);
    if (!l) this.builtin.set(category, (l = readBuiltinWords(this.pe, category)));
    return l;
  }

  /** An entry of the special one-key lists (12 bytes: i16 value, i16 flags, …, +8 → the one-character text). */
  private special(table: number, i: number): WordEntry {
    const a = table + i * 12, p = this.pe.u32(a + 8);
    const code = this.pe.u8(p);
    // the English charset: digits, letters and punctuation (formats/words.ts charsetToAscii)
    const text = charsetToAscii(code) ?? '?';
    return { value: this.pe.i16(a), text, codes: new Uint8Array([code]) };
  }

  /** FUN_004b19f0: random index in [lo, hi) avoiding the last 16 picks, remembered. */
  private randomIndex(lo: number, hi: number): number {
    let i = lo;
    for (let n = 0; n < 16; n++) {
      i = (this.rng.next() % Math.max(1, hi - lo)) + lo;
      if (!this.recent.includes(i)) break;
    }
    this.recentPos = (this.recentPos + 1) & 15;
    this.recent[this.recentPos] = i;
    return i;
  }

  /**
   * FUN_004b1510(group, budget) for budget ≥ 0 or −2. `rankFree`: FUN_004b1510(−1, budget) — group 0, and
   * FUN_004b16b0(budget, 1) takes the level from the budget alone (no rank, no clamp).
   */
  setup(group: number, budget: number, rankFree = false) {
    if (!this.op2f && group === 0) {
      // (DAT_00a143a8 = 0) item 11: the lists of group 5; item 6: a bonus list (group 7) in order, once
      const f = this.items?.()?.flags ?? 0;
      if (f & 8) [group, budget] = [5, -2];
      if (group === 0 && this.ordered >= 0) return;
      if (group === 0 && f & 4) {
        this.ordered = 0;
        [group, budget] = [7, -2];
      }
    }
    this.lastSetup = [group, budget]; // DAT_00839cb8 / DAT_00839cbc
    this.onSetup?.(); // FUN_004b3d00: every live box loses its word
    // FUN_004b1510: budget −1 → 100 by the rank; group −1 (budget ≥ 0) → group 0, the level from the budget alone
    // (FUN_004b16b0(budget, 1)) — the drills' "word_setup −1 n"
    if (budget === -1) budget = 100;
    else if (group === -1 && budget !== -2) [group, rankFree] = [0, true];
    if (budget === -2) {
      const files = this.groupSize(group);
      // group 7 (the item-6 bonus lists): a level from @0058ed50 (stages 1–3; @0058eec4 entries), else @0058edf0
      // (@0058eec8 entries)
      const [levels, count] = this.stageIndex < 3 ? [0x0058ed50, 0x0058eec4] : [0x0058edf0, 0x0058eec8];
      const level = group === 7 ? this.pe.i32(levels + (this.rng.next() % this.pe.i32(count)) * 4) : group === 9 || group === 10 ? 1 : this.randomIndex(0, files) + 1;
      this.level = level;
      if (group === 2 || group === 9 || group === 10) this.forceDefault = true; // (a later −2 leaves it as it is)
      this.useFile(group, level);
      return;
    }
    this.forceDefault = false; // DAT_00839c94
    const p = Math.fround(Math.trunc(budget) * Math.fround(this.scale));
    // FUN_004b16b0 with DAT_00a143a8: the level value at most 20 from the budget's own, whatever the rank (it stays set)
    if (!rankFree && this.op2f) this.clamp = [Math.trunc(Math.trunc((p + 20) * 10) / 10), Math.trunc(Math.trunc((p - 20) * 10) / 10)];
    const level = rankFree ? (p < 3 ? 0 : Math.min(19, Math.trunc((p + 5) * Math.fround(0.1)))) : wordLevel(this.tables, budget, this.effectiveRank, this.scale, this.clamp);
    this.level = level;
    if (level === 0) this.category = 1;
    else this.useFile(group, level);
  }

  private groupSize(group: number) {
    let n = 0;
    while (wordFileName(this.pe, group, n + 1)) n++;
    return n;
  }

  private useFile(group: number, level: number) {
    const name = wordFileName(this.pe, group, level);
    const words = name ? this.loadFile(name) : undefined;
    if (words?.length) {
      this.file = words;
      this.category = 2;
    } else this.category = 1;
  }

  /** FUN_004b2400: the owner's category (may set short-word flags from hp 1 / 2). */
  categoryFor(flags: number, hp: number): { category: number; flags: number } {
    if (flags === 0 || this.forceDefault) return { category: this.category, flags };
    if (hp === 1) flags |= 0x14;
    if (hp === 2) flags |= 0x24;
    if (flags & 0x10) return { category: 0, flags };
    if (flags & 0x20) return { category: 1, flags };
    if (flags & 0xc0 || flags & 0x100) return { category: 5, flags };
    return { category: this.category, flags };
  }

  /** FUN_004b23a0: claim `slot` for a word whose first key differs from every other slot's. */
  private claim(e: WordEntry, slot: number): boolean {
    const k = firstKey(e);
    for (let i = 0; i < this.slots.length; i++) if (i !== slot && this.slots[i] && this.slots[i] === k) return false;
    this.slots[slot] = k;
    return true;
  }

  release(slot: number) {
    if (slot >= 0 && slot < this.slots.length) this.slots[slot] = '';
  }

  /**
   * FUN_004b1f80 for a box in `slot` whose owner has word flags `flags` and hp `hp`. `drillKeys`: Drill mode's blocks
   * 1, 7 and 0x17 (DAT_00a10c08 = 7) — their one-key words. `block`: the script's (DAT_00a11874).
   */
  pick(slot: number, ownerFlags: number, hp: number, frame = 0, drillKeys = false, block = -1): PickedWord | undefined {
    const { category, flags } = this.categoryFor(ownerFlags, hp);
    const list = this.list(category);
    if (!list.length) return undefined;
    // FUN_004b1f80 with DAT_00a3bac0 & 0x104: the next entry in order (FUN_004b3f80(category, DAT_00a3bacc++))
    if (this.ordered >= 0 && (category === 2 || category === 3 || category === 4 || ownerFlags & 0x2000000)) {
      // (Stage 4's block 1 passes over a word that starts as another box's; elsewhere it is taken as it comes, and its
      // key is not kept from the other boxes)
      const free = this.stageIndex === 3 && block === 1;
      while (free && list[this.ordered] && !this.claim(list[this.ordered]!, slot)) this.ordered++;
      const e = list[this.ordered];
      if (e) {
        this.ordered++;
        return { entry: e, category };
      }
      this.endOrder();
    }
    // Drill mode's one-key words: rand % 75 — up to 25 a letter as usual; 26–43 a digit 1–9 (@0058eee8), 44–53 one of
    // 0 ( ) * : (@0058ef58), 54–74 one of * : $ ? ! % # (@0058ef7c) — if no other box starts with it
    if (category === 0 && drillKeys) {
      const r = this.rng.next() % 0x4b;
      if (r > 0x19) {
        const e = r < 0x2c ? this.special(0x0058eee8, (r - 0x1a) >> 1) : r < 0x36 ? this.special(0x0058ef58, (r - 0x2c) >> 1) : this.special(0x0058ef7c, Math.trunc((r - 0x36) / 3));
        if (this.claim(e, slot)) return { entry: e, category };
      }
    }
    // FUN_004b1f80, one-key owners (category 0): half the time first a special key — below rank 7 "F" / "J" (@0058eed0
    // by frame parity), above rank 13 a quarter of that a digit 1–9 (@0058eee8[rand % 9])
    else if (category === 0 && (this.rng.next() & 1) === 0) {
      let e: WordEntry | undefined;
      if (this.rank < 7) e = this.special(0x0058eed0, frame & 1);
      else if (this.rank > 13 && (this.rng.next() & 3) === 0) e = this.special(0x0058eee8, this.rng.next() % 9);
      if (e && this.claim(e, slot)) return { entry: e, category };
    }
    let lo = 0, hi = list.length;
    if (flags & 0x40) [lo, hi] = [0, 0x1d];
    else if (flags & 0x80) [lo, hi] = [0x1c, 0x2d];
    else if (flags & 0x100) lo = 0x2c;
    else if (flags & 0x1000000) [lo, hi] = [1, 9];
    else if (flags & 0x800000) lo = 9;
    hi = Math.min(hi, list.length);
    lo = Math.min(lo, hi - 1);
    if (this.include) {
      // FUN_004b1f80 with DAT_00839d08 = 1: up to 2 · hi tries for a word holding one of the keys
      const inc = this.include.toUpperCase();
      for (let n = 0; n < hi * 2; n++) {
        const e = list[this.randomIndex(lo, hi)];
        if (e && [...e.text.toUpperCase()].some((c) => inc.includes(c)) && this.claim(e, slot)) return { entry: e, category };
      }
    }
    if (this.exclude) {
      const ex = this.exclude;
      for (let n = 0; n < hi * 2; n++) {
        const e = list[this.randomIndex(lo, hi)];
        if (e && ![...e.text].some((c) => ex.includes(c)) && this.claim(e, slot)) return { entry: e, category };
      }
    }
    for (let n = 0; n < 16; n++) {
      const e = list[this.randomIndex(lo, hi)];
      if (e && this.claim(e, slot)) return { entry: e, category };
    }
    for (let i = hi - 1; i >= 0; i--) if (this.claim(list[i]!, slot)) return { entry: list[i]!, category };
    return { entry: list[0]!, category };
  }
}
