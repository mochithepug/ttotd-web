/**
 * A timed challenge (event op 0x60 → task `FUN_00496cd0`; Stage 1 block 4's second part: zombies keep coming for
 * 30 seconds). Counts as one enemy (DAT_00a39546) until it ends, so the script's `wait_enemies_alive 0` waits for it.
 * States (+0x34):
 * The player must not be hit: any hit clears the flag DAT_0087b95c (FUN_004846d0) and states 0 / 1 then end it as
 * time over (2).
 *   0 `FUN_00496d60` spawning: every `delay` frames (after the first: @[90, 70, 50, 30][rank / 4]) one record from the
 *     weighted slots, while fewer than `maxAlive` attack (DAT_00a3ba4a); all `count` spawned → 1; time up → 2
 *     (not all spawned) or 3.
 *   1 `FUN_004971b0` all spawned: none left → 3 (clear); time up → 2.
 *   2 `FUN_00497210` time over / 3 `FUN_004973a0` clear: the flag DAT_0087b95c = 0 (op 0x63 waits for it), the
 *     players can't be hit (grace 10), 180 frames of "TIME OVER" / "CLEAR" (sprites — here `w.challengeHud`) → 6.
 *   While 2 / 3 / 6 the player can't take a new target or type (DAT_00839cac 0x20, FUN_004b2700 each frame).
 *   6 `FUN_004975e0`: each frame FUN_004b27e0 lets the game finish the words left — the first box takes the target
 *     by itself and its word completes (flags 4 / 8 / 0x40: a zombie still up at "TIME OVER" dies, one a frame);
 *     once 61 frames have passed with no target (DAT_00839d14) the flags are cleared (FUN_004b27c0 / FUN_004b2700),
 *     enemies −1, the task ends.
 * The timer and the "remaining" count (FUN_00496a80) are shown in typing modes — here through `w.challengeHud`.
 * The clear (3) gives a bonus item at its frame 0x3c (objects/items.ts challengeBonus: FUN_00467570 / FUN_00454a90).
 * The stages' own rules (FUN_00496d60, by DAT_00a10c08 / DAT_00a11874): Stage 2 block 3 — sound 0x2116a9 with its first
 * skeleton-0xb zombie (flag 0x1f); Stage 4 blocks 1 / 4 — nothing new while more than three enemies are up (this task
 * is one); Stage 6 block 3 — the two records by turns, the second first. A new one also needs a free word slot
 * (FUN_00497190). Not ported, no block has them: the kind with no delay (all at once), Stage 4's blocks 0 / 3.
 */
import { playerCount, playersIn, setTypingFlags, typingFlagsOf } from '../core/two-players.ts';
import type { SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { challengeBonus } from './items.ts';

export interface ChallengeSpec {
  time: number;
  delay: number;
  maxAlive: number;
  count: number;
  records: SpawnRecord[];
  slots: number[];
}

export class Challenge implements GameObject {
  state = 0;
  dead?: boolean;
  private time: number;
  private delay: number;
  private t: number;
  private spawned = 0;
  private wait = 0;
  /** +0xa0: whose turn it is. */
  private turn = 0;
  private readonly spec: ChallengeSpec;
  private readonly onEnd: () => void;

  /** DAT_0087b95c ≠ 0: still on (a hit on the player clears it — FUN_004846d0 — and the challenge fails). */
  private readonly isOn: () => boolean;

  constructor(spec: ChallengeSpec, w: World, onEnd: () => void, isOn: () => boolean = () => true) {
    this.isOn = isOn;
    this.spec = spec;
    this.time = spec.time;
    this.delay = spec.delay;
    this.t = spec.delay - 1;
    this.onEnd = onEnd;
    w.enemies++;
  }

  update(w: World) {
    const s = this.spec;
    if (this.state === 0 && !this.isOn()) {
      // FUN_00496d60: the flag cleared (the player was hit) → time over, no spawn
      this.t = 0;
      this.end(w, 2);
    } else if (this.state === 0) {
      if (w.stage === 4 && (w.block === 1 || w.block === 4) && w.enemies > 3) this.t = this.delay - 2;
      if ((w.freeBoxSlots?.() ?? 1) > 0 && ++this.t === this.delay) {
        if (w.attackers < s.maxAlive) {
          this.t = 0;
          const rank = w.words?.effectiveRank ?? 0;
          this.delay = [90, 70, 50, 30][Math.trunc(rank / 4)] ?? 30;
          let slot = s.slots[w.rand() % 10] ?? 0;
          if (w.stage === 6 && w.block === 3) slot = s.slots[(++this.turn & 1) * 5] ?? 0;
          const rec = s.records[slot];
          if (w.stage === 2 && w.block === 3 && rec?.skeleton === 0xb && !w.flags[0x1f]) {
            w.flags[0x1f] = 1;
            w.sound?.(0x2116a9);
          }
          if (rec) w.spawn?.(rec);
          if (s.count !== 0) {
            this.spawned++;
            this.hud(w);
            return;
          }
        } else this.t--;
      }
      if (s.count !== 0 && s.count === this.spawned) {
        this.state = 1;
        this.t = 0;
      }
      if (this.time !== -1 && this.time-- === 0) {
        this.t = 0;
        this.end(w, s.count !== 0 && this.spawned < s.count ? 2 : 3);
      }
    } else if (this.state === 1) {
      // FUN_004971b0: time left and the flag still set (not hit) → clear when none is left; else time over
      if ((this.time === -1 || --this.time !== 0) && this.isOn()) {
        if (w.attackers === 0) this.end(w, 3);
      } else this.end(w, 2);
    } else if (this.state === 2 || this.state === 3) {
      // FUN_004b2700(0 / 1, 0): both players' keys ignored; the grace (DAT_00a3b7c8[p] = 10) for the one playing, or both
      for (const p of [0, 1]) setTypingFlags(w, p, typingFlagsOf(w, p) | 0x20);
      const one = playerCount(w) === 1 ? playersIn(w) : -1;
      (w.players ?? []).forEach((p, i) => {
        if (one === -1 || one === i) p.grace = Math.max(p.grace, 10);
      });
      ++this.t;
      // frame 0x3c: the voice — time over 0x20000137 (FUN_00497210), clear 0x20000147 (FUN_004973a0) — not in stage
      // index 6 (DAT_00a10c08, w.stage 7); the clear's bonus item only below it
      if (this.t === 0x3c && w.stage !== 7) w.sound?.(this.state === 2 ? 0x20000137 : 0x20000147);
      if (this.state === 3 && this.t === 0x3c && w.pe && (w.stage ?? 1) < 7) challengeBonus(w, w.pe);
      if (this.t === 0xb4) {
        this.state = 6;
        this.wait = 0;
      }
    } else if (this.state === 6) {
      // FUN_004b27e0: frames with no target counted (DAT_00839d14); flags 4 | 8 | 0x40 (not 0x40 in mode 5)
      // FUN_004975e0: for the one playing (DAT_00a3b840 = 1: DAT_00a39540), else player 1
      const q = playerCount(w) === 1 ? Math.max(0, playersIn(w)) : 0;
      if (w.targets[q] === -1) this.wait++;
      setTypingFlags(w, q, typingFlagsOf(w, q) | 0x4c);
      if (this.wait >= 0x3d) {
        for (const p of [0, 1]) setTypingFlags(w, p, typingFlagsOf(w, p) & ~(0x4c | 0x20)); // FUN_004b27c0, FUN_004b2700(p, 1)
        w.enemies--;
        w.challengeHud = undefined;
        this.dead = true;
        return;
      }
    }
    this.hud(w);
  }

  private end(w: World, state: 2 | 3) {
    this.state = state;
    this.t = 0;
    this.onEnd(); // DAT_0087b95c = 0
    void w;
  }

  private hud(w: World) {
    // DAT_00839128: count − spawned + attacking (FUN_00496d60), attacking only once all are out (FUN_004971b0)
    const remaining = this.state === 1 ? w.attackers : this.spec.count - this.spawned + w.attackers;
    w.challengeHud = {
      time: this.state <= 1 ? this.time : -1,
      remaining: Math.max(0, remaining),
      showRest: this.state <= 1 && this.spec.count !== 0,
      result: this.state === 2 ? 'time over' : this.state === 3 ? 'clear' : undefined,
      resultFrame: this.t,
    };
  }

  draw(): DrawItem[] {
    return [];
  }
}
