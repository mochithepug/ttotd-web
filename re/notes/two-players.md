# Two players and the network mode — decoding notes

## The network mode (DirectPlay 6)
- `FUN_00477210` (the network screen's states, DAT_00818a1c): 0 set-up (`FUN_004774c0`: the DirectPlay object
  `FUN_004ba1a0` — CoCreateInstance CLSID_DirectPlay / IID_IDirectPlay4A, and the lobby CLSID_DirectPlayLobby /
  IID_IDirectPlayLobby3A; the screens' textures scr_etc000…002), 1 the menu (`FUN_00477bb0`), 3 host (`FUN_00477800`),
  4 join (`FUN_00477860`: a Win32 edit box for the host's address → `FUN_004ba520`; the sessions enumerated, the one
  named "typingordead" joined as "Player2"), 6 (`FUN_004775f0`), 7 the start, 8 leave, 9 / 10 the error pages.
- The start (state 7): the rand counter, the frame counters and the event state copied from the host
  (DAT_00818a28…34), Arcade (DAT_00a3e760 = 0), DAT_00818a18 = 1 (the network on), the credits FUN_00411690.
- The host's settings (DAT_005b8d55…58 → life DAT_00a3c1e1, difficulty c1e0, continues c1ea, c1e5) replace the
  joiner's for the session; `FUN_00476ed0` puts the joiner's own back afterwards.
- The frame exchange (`FUN_00477f40` / `FUN_00478130`, lockstep): each frame a 0x18-byte packet {u8 kind, i32 frame
  counter (g_rng_counter), the local input (FUN_004b8010: 8 bytes)}; the peer's packet for the same counter is waited
  for (WaitForSingleObject 16 s; a time-out re-sends, after 3 → "Time Out" disconnect); kind 0xff a resend request.
  Messages: "Player1 / Player2 has disconnected.", "Failed Disconnected.", "Time Out Disconnected." (@005b8de0…).

## The player count
- DAT_00a3b840: players in (0 / 1 / 2). DAT_00a39540 (`FUN_004842d0`): −1 none, 0 player 1 only, 1 player 2 only, 2
  both (then DAT_009e63a0 = 1). Used by 113 functions (DAT_00a3b840 by 88).
- The players' blocks DAT_00a14434 + p · 0x208 (the state at −0x72: DAT_00a143c2 / DAT_00a145ca — 5 playing, 7 …).

## Typing for two (`FUN_004b2a30`)
- Each player has a key slot (DAT_00818015 + p · 0x14, `FUN_00453ee0(p)`), typing flags DAT_00839cac[p], a working
  buffer DAT_0087b5e0 + p · 0x150, a target DAT_0083911c[p] (`FUN_00496850(p)` / `FUN_00496840(id, p)`).
- The loop runs player 2 first, then player 1. Esc (')') with a target cancels it (sound 0x3e16a9).
- The typed progress is each player's own: the buffer (FUN_004012d0(buffer, box line) — the word from its start, the
  position +0x44) is set when the player takes the box (`FUN_004b3080`), keyed by `FUN_004b4260(buffer, p, mode)`,
  emptied by `FUN_00401310`; FUN_00401ce0(box line, buffer) loads it into the box's line to type / draw. Either player
  may take any box, both may type the same word; the first to finish it completes the box and both lose it as a
  target (FUN_004b32f0: FUN_00496840(−1, 0 / 1)); DAT_00839d10 = 1 (a box took the key) ends the box's loop.
- The box's draw (`FUN_004b0c90`): with both players in play (states 5 / 4, or 7 / 4) — DAT_00839cb4 — two typing
  lines at 0.8: player 1's buffer (+0x14 colour 1) at y − s · @0058f0bc and player 2's (colour 2) below it
  (s · 0.8 · @0058f0b8); else one line. Brackets (`FUN_004b0530`): box +0x4c 0x20 (player 1) red, 0x40 alone (player
  2) blue.
- Taking a target (`FUN_004b3080(box, p)`): the box's timer +0xa0[p] = 0, its wrong-key bit (2 for player 1, 4 for
  player 2) cleared; in the challenge (flags 4) with mode 5 not the other player's target. Box +0x4c: 0x20 / 0x40 the
  player 1 / 2 targeted bits.
- `FUN_004b31f0(box, p)`: `FUN_004b32f0` (the key), then the player's cursor (DAT_00a3b9c4 + p · 0x28).

## Plan
1. Core: per-player keys, typing flags, targets, buffers; the word boxes for both players; shots per player; lives,
   damage and continues per player; the player count / set; the HUD's second side; dialogue variants.
2. The objects' two-player branches (the 113 + 88 functions, triaged in this file as they are ported).
3. The results and evaluations for two.
4. A local test: player 2 typed by a bot (like the demo's typist).
5. The network: PeerJS (create a session → a code; join with the code), lockstep with an input delay, the host's
   settings, the disconnect messages.

## The player states (`FUN_00483e50` and the table @005b9738, 5 words a state)
0 start (`FUN_00483650`), 1 continue paid (`FUN_00483690`: rank − 1, lives back), 2 (`FUN_00483720`), 3 joined in
play (`FUN_00483730`), 4 the continue countdown (`FUN_004838f0` / `FUN_00483970`), 5 playing (task `FUN_00483770`),
6 game over (`FUN_00483b90` / `FUN_00483c30`: 0x78 frames, then 9), 7 / 8 (`FUN_00483c90`), 9 not in
(`FUN_00483cb0` / `FUN_00483cf0`: Start — `FUN_0047ed40(p)`, pad bit 8 / 0x80000 from the player's key slot — with a
credit `FUN_004114f0` → state 3), 10 waiting for the game screen (`FUN_00483d80`), 11 (`FUN_00483e30`).
The transition flags @005b9850 + kind · 0x18: 0x10 the player count + 1 (kinds 0, 3, 5).
- The rank (`FUN_00451ff0`): + (count − last count) · 4 when the count changes; the +2 every 0x708 frames needs 4
  lives of the one in, or 6 of both together.
- Everybody down (`FUN_00451cc0`, game state 0xa): one shared countdown (the big "CONTINUE" at (128, 200)); a player
  in play again → back to the game; at 0 → the evaluation. While the other plays, a player's own countdown is the
  small pair `FUN_00487620` / `FUN_00487660` at (48 / 368, 170).
- The HUD for player 2: lives `FUN_00487d40` ("2P" 0x62c at (584, 412), the torches 0x73e … leftwards from 548);
  PERFECT / the gauge 436 px to the left of player 1's (x 0xe0 / 0x136 − 0x1b4); the 1UP 0x11e5 … at x +18.79;
  the start prompt `FUN_004113f0` at (392, 412).

## Done (core)
Per-player keys (World.key2 / enter2, FrameStepper.keys2), typing flags (typingFlags2), the word boxes for both
(core/two-players.ts helpers), the HUD's PERFECT / gauge / 1UP per player, the player states join / continue /
game over / waiting, the rank's player-count change, the two-line boxes, player 2's lives / continue / start prompt.
Dev: `?p2=bot` — player 2 a bot (Start, then the typing flags 4 | 8 now and then).

## Doubts
- The start prompt: the exe picks one of four by the credit mode (`FUN_00411490`: @004ddfb8 {dx, dy, scale, sprite});
  here sprite 0x971 at x − 8, scale 1.4 always, and the credit count (`FUN_00411030`) is not drawn.
- The two typing lines' letter size (+0x1c = 0.8 read as the line's scale).
- The shared countdown with two players down uses player 1's countdown.
- Run statistics (w.run) and the hit effects stay player 1's.
