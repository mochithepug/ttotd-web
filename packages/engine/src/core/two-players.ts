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
  // in play = state 5 (playing) or 7 (ending) — FUN_004b2a30. Not the continue countdown (state 4): typing must not
  // kill while "Continue?" is up (only Enter continues, Esc quits); nor 'over' / 'waiting'.
  const st = s.state ?? 'playing';
  return st === 'playing' || st === 'ending';
}

/** DAT_00a3b840: the players playing (state 5, or 7 in the ending). */
export function playerCount(w: World): number {
  if (!w.players) return 1; // (the tools: one player always)
  // (FUN_00483770: a player out of lives — state 4, the countdown — is no longer counted)
  return w.players.filter((s) => (s.state ?? 'playing') === 'playing' || s.state === 'ending').length;
}

/**
 * DAT_00a39540 (FUN_004842d0, from DAT_00a3b840): −1 nobody playing, 0 player 1 only, 1 player 2 only, 2 both. (With
 * one playing: 0 when player 1 is in state 5 or 7.)
 */
export function playersIn(w: World): number {
  if (!w.players) return 0;
  const on = (p: number) => {
    const s = w.players![p];
    return !!s && ((s.state ?? 'playing') === 'playing' || s.state === 'ending');
  };
  const n = playerCount(w);
  return n === 0 ? -1 : n === 2 ? 2 : on(0) ? 0 : 1;
}

/** DAT_00a3b844: the players in the game — playing or at the continue countdown. */
export function gameCount(w: World): number {
  const ps = w.players;
  if (!ps) return 1;
  return ps.filter((s) => (s.state ?? 'playing') === 'playing' || s.state === 'continue' || s.state === 'ending').length;
}

/** FUN_00437180's player test: player `p` playing (state 5; player 1 with no list, or on the demo, always). */
export function victimPlaying(w: World, p: number): boolean {
  if (w.screen === 5) return true;
  const s = w.players?.[p];
  if (!s) return p === 0 && !w.players;
  return (s.state ?? 'playing') === 'playing';
}

/**
 * The common victim choice (e.g. FUN_0041cfd0, FUN_0042afc0, FUN_00433530): two players playing → rand & 1, else the
 * one playing (DAT_00a39540; player 1 when nobody is).
 */
export function pickVictim(w: World): number {
  return playerCount(w) === 2 ? w.rand() & 1 : Math.max(0, playersIn(w));
}

/**
 * FUN_00444e90 / FUN_0043b860 (the zombies'): one player in the game (DAT_00a3b844 = 1) — that player if their slot is
 * free; two — with one playing a random one whose slot is free, with `onlyEnemy` (DAT_00a39546 = 1) a random one
 * (none if taken), else by `rightSide` (FUN_00437020) player 2 if free, from the left player 1 if free. −1 none.
 * (FUN_00437180 — in a fight, the victim playing — is the caller's.)
 */
export function zombieVictim(w: World, rightSide: () => boolean): number {
  const slots = w.attackSlots;
  const joined = gameCount(w);
  if (joined === 1) {
    const one = playersIn(w);
    if (one === 0 && !slots[0]) return 0;
    if (one === 1 && !slots[1]) return 1;
    return -1;
  }
  if (joined !== 2) return -1;
  if (playerCount(w) === 1) {
    const r = w.rand() & 1;
    return slots[r] ? -1 : r;
  }
  if (w.enemies === 1) {
    const r = w.rand() & 1;
    return slots[r] ? -1 : r;
  }
  if (rightSide()) return slots[1] ? -1 : 1;
  return slots[0] ? -1 : 0;
}

/** The bosses' hits by DAT_00a39540 (e.g. FUN_004b54f0, FUN_0048a200): 0 / 1 that player, 2 both (FUN_004846d0 each). */
export function hitPlayersIn(w: World, hit: number, damage: number) {
  const set = w.players ? playersIn(w) : 0;
  if (set === 0 || set === 2) w.hitPlayer(0, hit, damage);
  if (set === 1 || set === 2) w.hitPlayer(1, hit, damage);
}

/** Somebody can be hit: a fight (DAT_00a39448 = 2) and a player in state 5 (the bosses' test before an attack). */
export function anyInFight(w: World): boolean {
  return w.inFight && (victimPlaying(w, 0) || (!!w.players?.[1] && victimPlaying(w, 1)));
}

/** Each player in a fight and playing (FUN_00437180) takes the hit (e.g. FUN_0046e9a0 with no target). */
export function hitPlaying(w: World, hit: number, damage: number) {
  for (const p of [0, 1]) if (w.inFight && victimPlaying(w, p) && (p === 0 || w.players?.[1])) w.hitPlayer(p, hit, damage);
}

/**
 * FUN_0040a270 (the Stage 2 boss's victim): one playing → that one; two → the one not in their grace time
 * (DAT_00a3b7c8[p]), else at random weighted to the one with more lives: rand % (more − fewer + 2) = 0 picks the one
 * with fewer.
 */
export function livesWeightedVictim(w: World): number {
  if (playerCount(w) !== 2) return Math.max(0, playersIn(w));
  const [a, b] = [w.players![0]!, w.players![1]!];
  if (b.grace !== 0) return 0;
  if (a.grace !== 0) return 1;
  const more = a.lives <= b.lives ? 1 : 0, fewer = 1 - more;
  const r = w.rand() % (w.players![more]!.lives - w.players![fewer]!.lives + 2);
  return r === 0 ? fewer : more;
}
