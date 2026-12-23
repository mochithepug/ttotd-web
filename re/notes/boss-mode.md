# Boss mode (DAT_00a3e760 = 4) — decoding notes

## Flow
- Mode select item 4 → FUN_00411690(1) → the game screen: FUN_004515a0 loads Stage 1's table (DAT_00a10c08 = 0) at
  block 0x10 — the select. Its script spawns type 0x6c `FUN_004090a0` (the select task).
- The select: 12 cards on a strip (like Drill mode's): 0–8 the bosses, 9 "all in a row" (DAT_00a11858 = 1, from boss
  0), 10 / 11 (→ DAT_00a3baa8 = 7: the end — read further). Cards shown up to +0x1334 = 7 / 9 / 11 by how many bosses
  have a level (DAT_00a118b0[0…9] non-zero: < 8 → 7, < 10 → 9, else 11). Left / right (pad tables @00597a18 /
  @00597a20, held: every 60 frames) turn the strip (10 frames, sound 0xa9); up / down (@00597a08 / @00597a10) the
  level +0x1358 (0 … min(saved level, 4); sounds 0x700a9 / 0x600a9); Enter (@00597a28 / a30) on a shown card: 0x80000000
  + 0x121a9, DAT_00a10c08 / DAT_00a11874 = @004dd5e4[card] {i16 stage index, i16 block}, DAT_00a11168 = card,
  DAT_00a3b99c = the level; card 9 → boss 0 with DAT_00a11858 = 1; a card past the shown ones: 0x200a9. Esc
  (@00597a38): 0x100a0 + 0x500a9, back to the mode select (screen 4).
  Music 0x10000024; the presenter: skeleton 0x3a motion 0x343 (0x345 idle; 0x349 / 0x34a for a hidden card).
- @004dd5e4 (stage index, block): (0, 16) the select; 1 (1, 41), 2 (1, 39), 3 (2, 15), 4 (2, 17), 5 (3, 27),
  6 (3, 29), 7 (4, 9), 8 (5, 19) — the boss blocks no story route reaches.
- The fight's set-up FUN_00409f70: the rank DAT_00a3b856 = @004f43cc[level] (+ 4 · players − 1); FUN_0040a0f0
  clamps it each frame into the level's range {0–4, 4–7, 7–10, 10–13, 12–15}. Timer DAT_00a395c0 from 0.
- Cleared (FUN_00451a30 → FUN_00451ac0, mode 4): not in a row → game state 0xf (the result); in a row → the next boss
  (DAT_00a11168 + 1; after 8 → 0xf), its stage / block loaded, state 1. FUN_0040a030 at the clear: beating a boss
  at a level ≥ its saved one raises the saved level (DAT_00a118b0[boss] + 1; in a row: the "all" card's
  DAT_00a118b9), saved.
- Game over in Boss mode (FUN_004518e0) → screen 7.
- Result (state 0xf FUN_004088f0 / 0x10 FUN_00408a90): with lives left the time enters the boss's top 10 (table 6
  @00a3d828 + boss · 0xa0: {i32 time, name 5}) — a name entry (FUN_00402310, 5 letters; Enter → "OK?" FUN_00498fb0
  panel 0x20) — and the page FUN_00408d70 turns (book, 0x36a9 / 0x136a9 / 0x236a9 / 0x336a9); then back to the select
  (Stage 1 block 0x10, state 1).

## Decoded since (ported: packages/engine/src/objects/boss-mode.ts)
- The select's record is the last thing in st1evtbl.bin: its param word lies past the file's end (read as 0).
- FUN_00409830 (the select's 2D): the background 0xe83… (z 200), the title 0xec1 at (320, 54); the strip like Drill
  mode's (12 cards 0xd2 apart, wrap at 2520, a turn 10 frames of 21 px, light ±0.07); FUN_00409c80 per card: the frame
  0xea9, the picture @004dd614[card] (cards 2 / 4 / 6 mirrored at x + 221 − 56) under its light, the level marks; the
  pulse 0xea8, the name @004dd644[card] at (321, 100), the arrows 0xeba; the text box 0xebe with 0xebc (0xebd past the
  shown cards).
- FUN_00409ec0: a card's level marks — model 0x1d10 in view space at (x − 83, 32k − 2) on the screen, depth 36, one
  per saved level + 1 (at most 5); on the card in front those above the chosen level at alpha 0.3, the chosen ones
  turning (0x1fe a frame).
- FUN_00423250 (the title card in mode 4): the rank from the level {0, 4, 7, 10, 12}; the stage's picture
  @004dece4[stage] + 5r + c (20 tiles, z 2) until the stage's flag @004decf0[stage] (set almost at once: it covers the
  load); then the clock: from DAT_00a3e7aa (the run in a row goes on from its time, FUN_0040c610), minutes / seconds /
  hundredths in sprites 0xe72 + d (scale 0.8) at y 420 with 0x6ad / 0x6b5 between; stopped, it blinks for 120 frames.
- DAT_00a3e7aa (the clock runs) is written by every boss — the decompile shows only some (byte writes through BL /
  AL): set with the life bar (FUN_004042d0 Stage 3, FUN_00469380 / FUN_004695d0 Stage 2, FUN_0046e1f0 Stage 5 /
  FUN_0048d9e0 / FUN_0048dce0 Stage 4, FUN_004b48d0 Stage 1, FUN_00413940 Stage 6), cleared at the death
  (FUN_00406b90, FUN_0046c8e0 / FUN_0046cdf0, FUN_0046e000, FUN_0048f1e0, FUN_004b6ae0, FUN_00415140).
- All boss blocks end their stage (their rule's next block does not exist), so the clear is the script's end.
- FUN_00408d70 (the result page): the book @00597a00, the boss's header @0058dee0[boss] at (361, 34), its picture
  @0058dec8[boss] (negative: mirrored), the labels 0xe2e / 0xe30 / 0xe2f, layout 0xe29 (@005dcaf0): the place, the
  time, the name being typed, the ten times and names.
- Game over in mode 4 (FUN_004518e0 → FUN_00472240(7)): screen 7, the game-over screen (FUN_004521d0: Sleep(1000) in
  mode 4) — no result page. The ending in mode 4 (FUN_0041ea20) goes back to the select (Stage 1 block 0x10).
- The attack timer: one table @005ea67c in modes 3 / 4 (FUN_004b1410).

## Doubts
- The level marks' screen direction (32k up from the centre line) is read from FUN_00409ec0's view-space placement.
- (All nine fights checked against the mode-4 branches below, 2026-12-24; the word files table @00505054 is only the
  tail of each stage's own list, so nothing to port.)
- Held arrows (the pad tables repeat every 60 frames) turn the strip once a press here.

## The objects' mode-4 checks (triage)
- FUN_004035e0: Stage 3's boss mode = (block ≠ 0xf). FUN_00403830 / FUN_004042d0 / FUN_00406b90: Stage 3's boss —
  no opening wait; DAT_00a3e7aa (the timer runs) set / cleared; the scroll sprites 0xe54… not drawn.
- FUN_004134f0 (Stage 6 boss), FUN_00470a20, FUN_004867c0, FUN_00489f50 (Stage 2 boss), FUN_004b48d0 / FUN_004b54f0
  (Stage 1 daemon): placed at a fixed point / path at once, intros skipped.
- FUN_00422c00: the title card → FUN_00423250 (Boss mode's card; it also sets the rank from the level).
- FUN_00425150 / FUN_004251d0 / FUN_00425420: the boss card and G's file skipped / shortened.
- FUN_004239a0: no subtitles' voices in the game screen in mode 4.
- FUN_00437c60 / FUN_004b1410: the rank's caps and the attack timer table (@005ea67c for modes 3 / 4).
- FUN_00476dc0: the word files table @00505054 per stage.
- FUN_0041ea20 (the ending in mode 4 → back to the select, Stage 1 block 0x10), FUN_0041ed00 / FUN_004b1910 (the
  "all" run's ending as Arcade's).
- FUN_00460950 (a prop), FUN_004521d0 (screen 7: Sleep(1000)).

## The nine fights, checked (2026-12-24)
- G's file: every boss has its own two name plates (record +0x20 / +0x30: 0xcf … 0xd4, 0xdd … 0xe2).
- Stage 3's boss: the clock and the bar start at flag 2 (DAT_00a396c2), the script's own go: 40 frames after the book on
  block 15, with it on block 17.
- Stage 4's boss sets the fight's path times (DAT_00a3960c / DAT_00a39610, FUN_0048ce70: 0–220 on path 0xdb, 0–100 on
  0xdc). FUN_00452a30 runs them behind the arena camera, so at his death (DAT_00a3e768 = 0, still registered for 70
  frames) the fight camera stands at their end and turns to him. On 0xdc (block 29) a wall is in the way from there.
- DAT_00a3946d = 1 set by a boss (FUN_00406b90, FUN_004716c0, FUN_00415c90) ends the fight's camera at once: op 0x44 goes
  on next frame, with no glide back.
- An object's own camera and the fight camera share one eye / look (DAT_00a149e0 / DAT_00a149f8).
- Stage 6's platform pieces (type 0x26 hp 6 / 7, FUN_004867c0): at path time 1310, y 2781.1, closed and still.
