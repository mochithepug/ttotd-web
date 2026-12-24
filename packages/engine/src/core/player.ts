/**
 * Player state for damage and the word rank (re/notes/overview.md "Lives and rank").
 *
 * Lives are DAT_00a143c6 + p·0x208, set at the start from the options' life setting (@004f2ba0[DAT_00a3c1e1]:
 * 1 2 3 4 5, default setting 2 → 3 lives). An attack that reaches a player (`FUN_004846d0`, from the zombie's hit
 * FUN_00445590) is ignored during that player's grace time (DAT_00a3b7c8[p]); otherwise: one life less, the rank
 * pending change DAT_00a11d14 −= 2, (FUN_00484b00 with −100 counts nothing in typing mode), grace 0x5A frames; outside a
 * fight a player keeps at least one life. Every frame (`FUN_00451f20`): the rank update (WordDeck.tick,
 * FUN_00451ff0), then the grace timers count down.
 * Out of lives (the player task `FUN_00483770`): state 4, the continue countdown (`FUN_00483970`): DAT_00a14428
 * from 0x9fff down 0x2d a frame (a digit 9…0 every 0x1000 — about 1.5 s); a typed key while below 8 jumps to the end
 * of the current digit; Start (Enter here — `FUN_00484350`) continues: state 1 (`FUN_00483690`: rank −1, lives refilled
 * by `FUN_00483e50`), then play; at 0 → state 6, game over. While nobody is playing (DAT_00816f7c = 0, set by the
 * event interpreter `FUN_0044e8b0`) the event script's waits hold.
 * A hit also clears the challenge flag DAT_0087b95c (a running challenge fails). Hits count during the continue
 * countdown too (FUN_00484850 in mode 6: player states 1, 4, 5); lives stay at 0 there (FUN_00483770).
 * The hit on the screen (DAT_00a14430) is objects/hit-overlay.ts, the shake core/frame.ts. Not used here: the no-damage
 * flag DAT_00a3c22d (nothing in the game sets it).
 */
import { clampBossRank } from '../objects/boss-mode.ts';
import { addPoints, statsOf } from './stats.ts';
import { enterOf, keyOf, playerCount, playersIn } from './two-players.ts';
import type { PeImage } from '@ttotd/formats';
import type { World } from './object.ts';

export interface PlayerStatus {
  /** DAT_00a143c6 + p·0x208. */
  lives: number;
  /** DAT_00a3b7c8[p]: frames left in which hits are ignored. */
  grace: number;
  /** Hits taken (for tests and the debug line). */
  hits: number;
  /**
   * Player state DAT_00a143c2: 'playing' (5), 'continue' (4: the countdown), 'over' (6), 'ending' (7: the ending, mode
   * 7 FUN_0041ea20 — no HUD, no hits), 'waiting' (9: not in — Start joins, FUN_00483cf0). Undefined = playing.
   */
  state?: 'playing' | 'continue' | 'over' | 'ending' | 'waiting';
  /** DAT_00a14428: the continue countdown (digit = countdown >> 12). */
  countdown?: number;
  /** DAT_00a11a5c: lives after a continue. */
  startLives?: number;
  /** DAT_00a143e8: frames in state 6 (game over) before state 9. */
  overT?: number;
}

/** Someone is playing (DAT_00816f7c): a player in play with lives left. */
export function anyonePlaying(w: World): boolean {
  const ps = w.players ?? [];
  // (the ending's state 7 holds nothing: its script runs on)
  return ps.length === 0 || ps.some((s) => ((s.state ?? 'playing') === 'playing' || s.state === 'ending') && s.lives >= 1);
}

/** Starting lives (@004f2ba0[life setting]; the default setting is 2). */
export function startLives(pe?: PeImage, setting = 2): number {
  return pe ? (pe.u16(0x004f2ba0 + setting * 2) << 16) >> 16 : 3;
}

/**
 * The attack timer DAT_005ea728 (FUN_004b1410): while it is above 0 no zombie may start an attack (FUN_00444e90 →
 * FUN_004b14c0). Restarted (case 2) to @005ea674[life/word setting 2][rank] frames — 390 390 360 330 300 270 …
 * 150 for ranks 0–15 — when a word box gets its word (FUN_004b1ef0), when a word is completed (FUN_004b32f0) and
 * when a hit counts (FUN_004846d0); counted down 1 a frame (case 1, from the main update FUN_00472030).
 */
export function restartAttackTimer(w: World) {
  const pe = w.pe;
  const rank = w.words?.effectiveRank ?? 0;
  // @005ea674[the difficulty, DAT_00a3c1e0]; Boss mode (4) and Drill mode (3) one table @005ea67c
  const table = w.gameMode === 4 || w.drill ? 0x005ea67c : 0x005ea674 + (w.settings?.difficulty ?? 2) * 4;
  w.attackTimer = pe ? pe.i32(pe.u32(table) + rank * 4) : 390;
}

/** FUN_004b1410(3): an agile zombie is hit — at least 120 frames more before an attack. */
export function holdAttackTimer(w: World) {
  w.attackTimer = Math.max(w.attackTimer ?? 0, 0x78);
}

/**
 * The gameplay demo's typist (screen 5: FUN_00483770 → FUN_00453e10, player 1, before the enemies and their boxes):
 * one life always; the attack timer restarted (FUN_004b1410(2)); the demo flags cleared (FUN_004b2770), then
 * FUN_004b27e0 — flags 4 | 8, a box takes the target and types its own next letter (objects/wordbox.ts) — with no
 * target at 1 in 60 (crt_rand % 0x3c), with one at 1 in 15. FUN_004b27e0 counts its calls without a target
 * (DAT_00839d14); at 61 the count and flags 4 / 8 are cleared.
 */
export function demoTypist(w: World) {
  const s = w.players?.[0];
  if (s) s.lives = 1;
  restartAttackTimer(w);
  w.typingFlags = 0;
  const odds = w.targets[0] === -1 ? 0x3c : 0xf;
  if (w.rand() % odds !== 0) return;
  if (w.targets[0] === -1) w.demoAims = (w.demoAims ?? 0) + 1;
  w.typingFlags = 4 | 8;
  if ((w.demoAims ?? 0) > 0x3c) {
    w.demoAims = 0;
    w.typingFlags = 0;
  }
}

/** FUN_004846d0: an attack reaches player `p`. Returns whether it counted. */
export function hurtPlayer(w: World, p: number, hit = 1, damage = 0): boolean {
  const s = w.players?.[p];
  // FUN_00484850 (mode 6): hits count in player states 1, 4 (the continue countdown) and 5 (playing); never in the
  // gameplay demo (screen 5)
  if (!s || s.grace > 0 || (s.state ?? 'playing') === 'over' || s.state === 'ending' || w.screen === 5) return false;
  s.lives--;
  // the run's hit counters: +0x154; +0x174 by an attacker with word flag 0x10; +0x17a when the player's target is
  // another box than the attacker's (FUN_00496850)
  const run = w.run;
  if (run) {
    run.hits++;
    const a = w.updating as { wordFlags?: number; boxSlot?: number } | undefined;
    if (a && (a.wordFlags ?? 0) & 0x10) run.hitsFlagged++;
    const t = w.targets[p];
    if (t !== undefined && t !== -1 && t !== a?.boxSlot) run.hitsOther++;
  }
  w.trainingHit = true; // DAT_00a3baa4 (Training mode's −5 seconds)
  w.clearChallenge?.(); // DAT_0087b95c = 0: a running challenge fails
  s.hits++;
  w.words?.adjustRank(-2);
  s.grace = 0x5a;
  // hit ≠ 0: DAT_00a14430 = 1, DAT_00a14432 = damage — the shake (FUN_00484640) and the hit on the screen (FUN_00487ce0)
  if (hit) {
    w.hitEffect = true;
    (w.hitDamage ??= [])[p] = damage;
  }
  restartAttackTimer(w);
  if (!w.inFight && s.lives < 1) s.lives = 1;
  return true;
}

/** FUN_00451f20, once a frame: the rank update (+2 every 0x708 frames instead of +1 with ≥ 4 lives), grace timers. */
export function tickPlayers(w: World) {
  const ps = w.players ?? [];
  const two = ps.length > 1 ? { set: playersIn(w), lives2: ps[1]!.lives, count: playerCount(w) } : undefined;
  w.words?.tick(ps[0]?.lives ?? 0, two);
  if (two?.count === 2) w.bothPlayed = true; // FUN_004842d0: DAT_009e63a0 = 1
  // FUN_0040a0f0: Boss mode keeps the rank within its level's range
  if (w.gameMode === 4 && w.bossMode && w.words) w.words.rank = clampBossRank(w.words.rank, w.bossMode.level);
  w.attackTimer = Math.max(0, (w.attackTimer ?? 0) - 1); // FUN_004b1410(1)
  ps.forEach((s, p) => {
    if (w.minLives && s.lives < w.minLives && s.state !== 'waiting') s.lives = w.minLives;
    s.grace = Math.max(0, s.grace - 1);
    const state = s.state ?? 'playing';
    const key = keyOf(w, p), enter = enterOf(w, p);
    if (state === 'waiting') {
      // state 9 (FUN_00483cf0 → FUN_00484350(p, 3)): Start with a credit (FUN_004114f0) joins — state 3
      // (FUN_00483730 → FUN_00483e50(p, 3)): the lives from the start, the player count + 1, then play
      if (enter && (w.credits?.left ?? 1) >= 1) {
        if (w.credits) w.credits.left -= 1;
        s.lives = s.startLives ?? 3;
        s.state = 'playing';
        s.grace = 0;
        s.countdown = 0;
        w.sound?.(0x121a9);
      }
    } else if (state === 'over') {
      // state 6 (FUN_00483b90 / FUN_00483c30): 0x78 frames, then state 9 — with a second player (the network game)
      // the seat can be joined again
      s.overT = (s.overT ?? 0) + 1;
      if (ps.length > 1 && s.overT >= 0x78) s.state = 'waiting';
    } else if (state === 'playing' && s.lives <= 0) {
      // FUN_00483770: no lives → state 4 (FUN_004838f0: countdown 0x9fff); FUN_00483970: no continue to pay for
      // (FUN_00411600) → the countdown is 1, so it ends at once
      s.lives = 0;
      s.state = 'continue';
      s.countdown = (w.credits?.left ?? 1) >= 1 ? 0x9fff : 1;
    } else if (state === 'continue') {
      if (s.lives < 0) s.lives = 0; // FUN_00483770: a hit during the countdown
      // FUN_00483970
      let c = s.countdown ?? 0;
      if (key !== undefined && c < 0x8000) c = (c & ~0xfff) + 1;
      c -= 0x2d;
      s.countdown = c;
      if (enter && (w.credits?.left ?? 1) >= 1) {
        // FUN_00484350 → FUN_004114f0: a continue paid (DAT_00a3b820 − DAT_00a3b838 = 1; never with Free Play) → state 1
        // (FUN_00483690): rank −1, lives refilled (FUN_00483e50(p, 1) — and −150 points for continuing), Original mode's
        // DAT_00a143c4 = 1, then play
        if (w.credits) w.credits.left -= 1;
        if (w.run && p === 0) w.run.continued = true;
        if (w.words) w.words.rank = Math.max(0, w.words.rank - 1);
        s.lives = s.startLives ?? 3;
        addPoints(statsOf(w, p), -0x96);
        s.state = 'playing';
        s.countdown = 0;
        s.grace = 0;
      } else if (c < 1) {
        s.countdown = 0;
        s.state = 'over'; // state 6
        s.overT = 0;
      }
    }
  });
}
