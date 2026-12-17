/**
 * Two players (re/notes/two-players.md): per-player access to the frame's keys and typing flags, and who is in play.
 * Player 1's fields are the World's original ones (key, enter, typingFlags); player 2's sit beside them.
 */
import type { World } from './object.ts';

/** FUN_00453ee0(p): the key player `p` typed this frame. */
export function keyOf(w: World, p: number): string | undefined {
  return p === 0 ? w.key : w.key2;
}

export function setKeyOf(w: World, p: number, k: string | undefined) {
  if (p === 0) w.key = k;
  else w.key2 = k;
}

/** Player `p` pressed Enter (Start) this frame. */
export function enterOf(w: World, p: number): boolean {
  return p === 0 ? !!w.enter : !!w.enter2;
}

/** DAT_00839cac[p]. */
export function typingFlagsOf(w: World, p: number): number {
  return (p === 0 ? w.typingFlags : w.typingFlags2) ?? 0;
}

export function setTypingFlags(w: World, p: number, v: number) {
  if (p === 0) w.typingFlags = v;
  else w.typingFlags2 = v;
}

/**
 * FUN_004b2a30's player test: player `p` types — in state 5 (playing) or 7 (the ending), or on the demo (screen 5);
 * player 1 also on screen 9. Player 1 with no player list (the tools, tests) always does.
 */
export function typingInPlay(w: World, p: number): boolean {
  const s = w.players?.[p];
  if (p === 0 && !s) return true;
  if (!s) return false;
  if (w.screen === 5 || (p === 0 && w.screen === 9)) return true;
  const st = s.state ?? 'playing';
  if (p === 0) return st !== 'over' && st !== 'waiting'; // (the port's player 1 keeps its single-player rules)
  return st === 'playing' || st === 'ending';
}

/** DAT_00a3b840: the players in. */
export function playerCount(w: World): number {
  return (w.players ?? []).filter((s) => s.state !== 'over' && s.state !== 'waiting').length;
}

/** DAT_00a39540 (FUN_004842d0): −1 none, 0 player 1 only, 1 player 2 only, 2 both. */
export function playersIn(w: World): number {
  const on = (p: number) => {
    const s = w.players?.[p];
    return !!s && s.state !== 'over' && s.state !== 'waiting';
  };
  const a = w.players ? on(0) : true, b = on(1);
  return a && b ? 2 : a ? 0 : b ? 1 : -1;
}
