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

## Done (objects, commits 4147126 … de9ae04)
- Victims: zombies / agile zombies (FUN_00444e90 / FUN_0043b860: core/two-players.ts zombieVictim), the frog
  (FUN_00428080), creatures / hoppers / flies / bats / eels (pickVictim: rand & 1 with two playing), the Stage 2 boss
  (FUN_0040a270: livesWeightedVictim), the Stage 3 boss (rand % 2).
- Hits: the Stage 1 daemon and body, the serpent, the Stage 6 boss (hitPlayersIn: both with two), the Stage 5 boss
  (FUN_0046e9a0 each playing; FUN_00470750 by the screen side).
- The bosses' bonuses to both players' blocks; the Stage 2 / 4 bosses' rank by each player's lives (3 hits a step for
  Stage 4 with two).
- Items to the player whose hit broke the box (+0x34 bits 2 / 4; both → rand & 1); player 2's 1UP 0xbea at (464, 362).
- The challenge's lock for both, its auto-finish for the one playing (player 1 with two).
- The voice variant by DAT_00a39540; the script's player counts live (ops 0x12 / 0x64 / 0x65 / 0x6c / 0x6d / 0x03 /
  0x07); moving fights stop with nobody playing (FUN_00452a30).
- Player 2's body (skeleton 58, the passenger seat); the actors' player parts (DAT_00a39540).
- The gifts by the players in (the rescuer not kept: at random with two).
- The chapter select steered by either player in; player 2's lives / state kept across chapters.
- The single box line shows the buffer of the one playing (FUN_004b1100).

- The stage results for two (objects/results-two.ts, 711c7bc).

## The network (packages/web/src/net.ts, net-lobby.ts)
- Mode select code 9 (or `?join=CODE`, dev `?dev&play=net`): the lobby — Create session (a six-letter code and a
  link, PeerJS id `ttotd-web-CODE` on the public broker) / Join session (the code). The host is player 1; it sends
  its settings (life, difficulty, continues, word size — FUN_00476ed0's four) and the protocol version.
- Lockstep: each frame a side sends its input (one key, Enter) for the frame `delay` ahead, tagged with the game
  number (every startGame — a chapter, the next screen — counts from 0); a frame is stepped once both inputs are in.
  The delay adapts: pings every 0.5 s (and 5 while connecting) measure the round trip; at each new game the host
  chooses ceil((second slowest of the last 10 rtt / 2 + 8 ms) / 16.7) + 1 (+1 if the last game waited), 2 … 20, and
  announces it; the joiner holds its first frame until it has it. `?netdelay=N` on the host: fixed. The own keys are
  shown at once (WordBox.preview) and their gunshot / miss sounds played when typed. Every
  120 frames a checksum (the counters, players, targets, the objects' types). Either player's Enter skips a scene.
- Messages as the exe's: "Player1 / Player2 has disconnected." (closed / Esc), "Time Out Disconnected." (16 s with
  no frame), "Failed Disconnected." (an error).

## Still to do
- The final evaluation / score entry for two (FUN_004a2a10 …).

## Doubts
- The start prompt: the exe picks one of four by the credit mode (`FUN_00411490`: @004ddfb8 {dx, dy, scale, sprite});
  here sprite 0x971 at x − 8, scale 1.4 always, and the credit count (`FUN_00411030`) is not drawn.
- The two typing lines' letter size (+0x1c = 0.8 read as the line's scale).
- The shared countdown with two players down uses player 1's countdown.
- Run statistics (w.run) and the hit effects stay player 1's.
- Victims picked at the hit (creatures, hoppers, flies, bats, eels) rather than at the attack's start.
- The rider / barrels' per-player counter DAT_00a1441c[DAT_00a39540] reads past the two blocks with two players in the
  exe; here player 1's.
- Determinism across browsers: the simulation uses the exe's rand and 32-bit floats, but Math.sin / cos may differ
  between engines (Chrome vs Safari) — the checksum reports a drift.
- The network screen: the exe's own (FUN_00477210 / FUN_00477060: the blits @005b8b28 from tex/scr_etc00N.bin, BMP
  files; the edit box at (170, 224)); the host's code shown in the blank panel 11's box with a port-made label — the
  exe's host typed and showed nothing (the joiner typed the host's IP address).
