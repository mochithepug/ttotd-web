# Drill mode — what is ported, and doubts

Mode Select → Drill (DAT_00a3e760 = 3): stage index 7, `evt/trnevtbl.bin`, cameras `cp_train` (+ `cp_st1` / `cp_st2` /
`cp_st6` / `cp_test` for the other drills' paths), the drill task type 0x6d (`packages/engine/src/objects/drill.ts`).
Dev start: `?dev&play=drill[&block=N]` (0 the select; a drill's block: 25 9 21 11 15 13 5 17 19 1 7 23 3 for drills 0–12).
Blocks start at their entry 0. All thirteen drills are ported.

## Ported

- The select (`FUN_004a64c0` hp 0 → `FUN_004a6830`): the open drills (`FUN_004a67d0`; the web game opens them all, `DrillState.allOpen`) on the film strip, Left / Right
  sliding it (`FUN_004a8fb0`), the lights, "DRILL MODE", the drill's name, the pulse, the arrows, the text box
  (`FUN_004a9430`), the instructor (motion 0x343 → 0x345, 0x343 again on a move); Enter chooses, Esc → the mode select;
  the exit card (index 13) → the mode select. The stored grades and the place (local storage `ttotd.drill`).
- A drill's briefing (`FUN_004a6d20` / `FUN_004a9540`): title, icon, text, the grade table (thresholds, units, "over" /
  "under"), Enter starts, Esc → the select.
- READY? / GO!! with their voices (`FUN_004a6f70`), flags 0xf0 / 0xf1 / 0xf2 / 0xf4 for the script.
- Drill 9 (block 1, `FUN_004a7090` case 1): the score is the hits landed (DAT_00a143e6: each part hit on a zombie,
  `FUN_00436890`, and each thrown item typed, `FUN_00449d20`), the rank from it, the HUD (0xea4, 0xea1, three digits),
  `FUN_004ab5e0`'s script peeks (at 0x117 / 0x1a3 with 160 hits the wait and the line's two outer zombies are passed;
  at 0x123 / 0x1af the line moves by 0 / 20 / 40); the first hit taken ends it.
- The end: the script to entry 3 with the camera dropped (`FUN_004a7090`: queue emptied, no camera mode, DAT_00a10c10 =
  1), the grade (`FUN_004a7c60`, thresholds @0058e0b4) saved as 4 − grade if better (`FUN_004aa9c0`), "DRILL IS OVER!"
  (`FUN_004a83c0`): words dropped, attack timer, 300 frames of grace, from frame 30 the zombies go (behaviour 10 →
  `FUN_004444e0`) and the axes fly off.
- "Do you want to practice your worst keys? YES / NO" (`FUN_004a8c00`, FUN_00498fb0 in mode 0x40): YES plays the drill
  again (no briefing, no grade, then back to the select), NO → the select.
- Zombies: record param 0x20 → no word (`FUN_00441f90`: +0x194 | 0x400); behaviour 10 (`FUN_004444e0`).
- Drill 9's throwers (`FUN_00448310` in blocks 1 / 0x17): the slot timer by hits (`FUN_004ab7e0`), the early release
  when a table entry is free, state 7, the next throw at once; afterwards (block 1) the record's next behaviour — 18,
  which reads its motion / camera time 0xc further on (`FUN_00446700`) and then leaves (10). Skeleton 0x14's hand
  items (the second line's axes, `FUN_00449980`).
- The 14-entry table DAT_00a3b280 (`FUN_00420980`): an owner takes an entry at its set-up only while one is free; a box
  whose owner has none takes no word (`FUN_004b2a30`); `FUN_0041ac10` counts the free entries.
- `FUN_004ab5e0`'s hold on "wait_frames 0xff" (`FUN_004ab710`): while more than 60 frames are left, the wait is set
  to 255 as long as a thrower has an axe in hand or an axe flies, else to 60 — the next line comes 60 frames after the
  last axe of the one before.
- The axes' sounds (`FUN_00448cc0` / `FUN_004493f0`): the looping whoosh KNIFE1_44 at the throw (not while another
  axe has it going), its _OFF on the hit or when the last flying one is typed, the metal ping BULLET_MET3_22 when typed
  (none once the drill is over, DAT_00a397b4); a typed axe leaves the attack slot to the thrower's timer.
- The one-key words in blocks 1 / 7 / 0x17 (`FUN_004b1f80`, DAT_00a10c08 = 7): rand % 75 — 0–25 a letter, 26–43 a
  digit 1–9 (@0058eee8), 44–53 `0 ( ) * :` (@0058ef58), 54–74 `* : $ ? ! % #` (@0058ef7c); no F / J rule. Esc is a
  named frame key now (not ')'), so ')' can be typed.
- Word flag 0x800 (thrown items): the box follows a point 64 px below its owner (`FUN_004b2a30`: +0x110 += z · 64 / P;
  0x1000 / 0x2000: 96 / 48 px above).
- The score kind 6 (drill 2's: `FUN_004a33e0` — q = v · 0.001, trunc(q / 60) and trunc((q − that) · 16.667 + 0.5)).
- Drill 0 "Typing Speed 1" (block 25, `FUN_004a7090` case 0x19): the words done (+0x136) set the rank (4 / 6 / 8 / 10)
  and end it at 30; the clock (1/60 s, `FUN_0040c5c0`) and "Rest 30 − words" (`FUN_004a98a0` 0 / 0xd); a hit's +5 SEC
  (`FUN_004aabe0`: 90 frames, then 5 × 60 on the clock); the time = clock + the penalty seconds not yet added; the
  grade by time ≤ 60 / 90 / 130 / 200 s (`FUN_004a7c60`). The rank popup starts at frame 0x46 (`FUN_0040aa90`);
  skeleton 0's attack row 3 (`FUN_00444ac0`, also block 0xd: row 0).
- Drill 1 "Typing Speed 2" (block 9, `FUN_004a7090` case 9): the boss's body, type 0x23 kind 2
  (`objects/t23-drill-body.ts`: `FUN_0048b0d0` / `FUN_0048b230` / `FUN_0048b6f0`) — still at (35, 23, −1839), turned to
  the player; GO → rank 2, words at budget 100 (`FUN_004b1510(−1, 100)`); a letter: a spark (`FUN_00412890` 0x5a / 0x5c)
  on a random part with 0x1216a9 / 0x1316a9; a word: hits + 1, the rank and the budget from the hits, the flinch
  947 / 948; with any word of rank C / D / E so far the swing comes at once instead; when the attack timer (restarted at
  each key, word and box) runs out, the swing 942 / 944 (4 damage), and the hit ends the drill. The HUD: the hits
  (`FUN_004a98a0` 9); past 70 hits the timer counts down twice a frame, past 80 it is cleared. Grade: the words of rank
  A + B (`FUN_004a7c60` case 9: +0x138 + +0x13a) against 35 / 15 / 6 / 3.
- Drill 2 "Typing Speed 3" (block 0x15, `FUN_004a7090` case 0x15): ten zombies one at a time (behaviour 14, walking
  their frames); the boxes held at the screen's foot (`FUN_004aaa40`: word flag 0x4000 → `FUN_004ae960` view (0,
  −40 / P · 256, −40), kept on screen 150 px down); `FUN_004aad30`: the countdown 0xb90 / 0xb8f / 0xb8e over the last
  180 walking frames (fading each second, 0xa00a9) with the box shown but not typed (0x10200), then "GO" 0xbd0 fading
  in 60; past x 435 the attack timer held at 120 at least. "Rest 10 − words"; ten words end it, a hit first ends it
  with no grade (DAT_00a11130: score 0, E). Score: the typing frames per key (+0x158 / +0x15c, zeroed at the start)
  · 1000 + 0.5, at most 12 / 18 / 24 frames for A / B / C, else D; no digit or sign in the words (`FUN_004b1a50(2,
  @005e9e48)`, not in a practice run). The briefing's kind 6 shows the frames · 1.6667 (@0058e384) — 0.2 … 0.5 s.
- Drill 3 "Accuracy 1" (block 0xb, `FUN_004a7090` case 0xb): zombies and agile zombies across the hall (coli 1,
  `FUN_004a6d20`); the HUD: the words done (+0x136, `FUN_004a98a0` 7) and the seconds left of 120 (0x12: the last
  three yellow / orange / red, a tick each); an enemy missed walks its 75 units and is gone on the right (its record's
  next behaviour: zombies 10, agile ones 6 — `FUN_00446350` / `FUN_0043d0a0`), it never attacks; a wrong key on the target (DAT_00a1450e, `FUN_004aaab0`) takes that
  zombie's word for good (word flag 0x400, `FUN_004b3cb0`), makes it run (+0x34 | 0x8000000) with 0x5417a9, and
  "MISS" 0xbd1 blinks over it for 16 frames (`FUN_004aab10`); the time's end ends it (a hit doesn't). Grade: the
  words done against 40 / 25 / 15 / 10.
- Drill 4 "Accuracy 2" (block 0xf, `FUN_004a7090` case 0xf): the script loops a rider (type 0x21) each pass; in Drill
  mode (`FUN_004407a0` → `FUN_004415e0` / `FUN_004416a0`, objects/t21-rider.ts) it counts itself (DAT_00a1441c), takes
  path (count & 7) + 3 (object paths 0x1bc…0x1c3 in op_train), its word budget by the count (one in 16 a skeleton 0 /
  0xf rider ±100), waits until 20 frames after the camera's time 0, rides the path on its own clock with its box always
  shown, drops its word at @004f11a6[path] and leaves at the path's end; past 30 riders each start cuts the script's
  wait by 100. The car (`FUN_004419a0` / `FUN_00441a20`, row 0 of @004f113c) the same, 0x719a9 at @004f11b6[path].
  The gauge's threshold 50 (`FUN_004adaa0`); the clock; MISS marks 48 higher; the life a full gauge gives (2 lives)
  ends it. Grade: the time against 45 / 90 / 120 / 180 s.
- Drill 5 "Accuracy 3" (block 0xd, `FUN_004a7090` case 0xd): agile zombies (coli 1); the rank by the words done
  (2 / 4 / 6 / 10 / 12 / 15 at 13 / 31 / 61 / 91 / 121), past 210 the attack timer cleared; one wrong key (the word
  taken, MISS) or one hit ends it; the typing HUD's PERFECT in three digits (`FUN_004ad520`: ≤ 999, the ones 1.15
  right). Grade: the words done against 45 / 30 / 15 / 10.
- Drill 6 "Reflex 1" (block 5, `FUN_004a7090` case 5): placed prop kind 67 (`FUN_00454d30` case 0x43 / `FUN_00462520`,
  objects/t41-rolling-barrels.ts) — a set of barrels rolling on object path @005b7588[v] (faster with the hits past 21
  hits + passes), 3–5 child barrels (`FUN_00462830`) with one-key words, shown inside a view-x window and taken outside
  it; one past the edge adds to DAT_00a1441c; typed, it bursts (0x1a16a9, the 15 pieces) and counts a hit
  (`FUN_004581a0`). The HUD: the hits (`FUN_004a98a0` 8) and "5 − passed" (0xe); five past end it. Grade: the hits
  against 100 / 60 / 40 / 20.
- Drill 7 "Reflex 2" (block 0x11, `FUN_004a7090` case 0x11): each script entry spawns a round, type 0x1b
  (`FUN_004ab2e0` / `FUN_004ab500`, objects/t1b-peek-spawner.ts): one list of its table (record +0x24) — the zombies
  (FUN_00420050) then the citizens (type 0x10 via FUN_00420240: word flags 0x20000414, flags param | 1), their places
  shuffled, a word budget by the rounds done. Every frame the drill shows each owner's word while on screen (+0x8800,
  op 0x66 opens the window); a citizen typed (her dead flag → `FUN_0047ffc0` DAT_00a11130 = 2) takes her word off the
  count and ends it; a zombie left when the next entry's camera reaches the round's hp (its time) ends it (1), as a hit
  does (`FUN_00483770`). The HUD: the words done (7). Grade: the words done against 45 / 30 / 20 / 10.
- Drill 8 "Reflex 3" (block 0x13, `FUN_004a7090` case 0x13): the coin — type 0x13 sub-behaviour 9 (`FUN_00432660`,
  objects/t13-coin.ts): at GO its box (always shown, 64 px below); each word throws it up 1.2 with a sideways speed from
  where the cursor hit it and a spin, kept between two bounds 22.5° either side; its motion runs on a clock that speeds
  up with the throws; it registers as the fight camera's aim (camera 0x21 [4] follows it); at the floor the drill fails.
  Its air time is on the clock (`FUN_004a9880`). Grade: the drill's time against 120 / 60 / 45 / 30 s.
- Drill 10 "Special Key 2" (block 7, `FUN_004a7090` case 7): frogs (type 0x11, one-key words incl. digits and signs)
  — by its script single keys, then two-letter words (group 9), a list of single keys (4) and three-letter words (10) —
  spawned on a loop, event op 0x6b (`FUN_0044fbc0`: wait until at most n attackers) between them; a typed frog counts a
  hit (`FUN_00427c50`: DAT_00a143e6 + 1); the rank by those (6 … 15; past 80, 15 and no attack wait for 20 of each 30);
  the HUD the frogs (`FUN_004a98a0` 0xb); a hit ends it. Grade: the frogs against 70 / 50 / 30 / 18.
- Drill 11 "Special Key 3" (block 0x17, `FUN_004a7090` case 0x17): swamp zombies (skeleton 0xf) and lines of axe
  throwers (0x13 kind 7, the one-key words as block 1's) in waves (coli 2); a new word budget by the words done when
  each wave's "wait_frames 20" starts with every word done (200 … 700); the rank by the words done (0 … 15); the HUD
  the words done (7); a hit ends it. Grade: the words done (ranked words — typed axes count none) against 36 / 24 /
  16 / 8.
- Drill 12 "Final Exam" (block 3, `FUN_004a7090` case 3): a course of zombies, agile zombies, doors and a dog (coli
  2); rank 0; the clock; the kills (DAT_00a1441c) counted by phase (DAT_00839538: the words done to 4, the attackers'
  drops to 8, the words done − 8 to 70, the drops again until they meet the words done); "Rest 100 − kills"; a hit
  ends it ungraded (E), 100 kills or the course's end (the script's flag 0xf2) graded by the time: 280 / 320 / 360 s.
- "DRILL IS OVER!" (`FUN_004a83c0`) also: frogs (skeleton 0x1b) knocked away (state 8) from frame 30 in blocks 1 / 3 /
  7 / 0x15 / 0x17; in block 0xd no attack waits, and while the camera's time is below 0x5b every owner loses its word
  and a skeleton-6 zombie standing (2) attacks (3).
- Word set-ups with group −1 (`FUN_004b1510(−1, n)`, every drill's "word_setup −1 n"; also some in stages 2–5 and
  Training): group 0's word file at the budget's own level, trunc((n · 0.1 + 5) · 0.1) — no rank, no clamp. The port
  had looked up a file for group −1, found none and given the built-in two-letter words. Budget −1: 100 by the rank.
- Zombies drop out of the attackers / enemies counts once (`FUN_00445660` / `FUN_00445680` guard +0x38 bits 2 / 4, the
  death start `FUN_004456a0` too) — the port had dropped them twice when a dying zombie was then removed (the count went
  below zero in the Final Exam).
- The typing HUD (`FUN_004aeae0`): only with DAT_00a14048 & 0x18 clear (not over a drill's briefing or end); in Drill
  mode PERFECT only in blocks 0xf / 0xd and the gauge only in 0xf. The lives (`FUN_00487d40`): the same gate, and not
  in Drill blocks 5 / 0xb / 0xf / 0x11 / 0x13 / 0x19.
- Zombies in Drill mode draw with `FUN_00442ba0` (the joint's model only: no head turn, no added / animated models).
- The results (after "DRILL IS OVER!", not in a practice run): at the script's flag 0xf5 the scene goes (DAT_00a14048 |
  0x20, the stage's models unloaded); the letterbox back to its mode before the ending's 8 (DAT_00a3e7b4 = 7); the record
  (`FUN_004a8750`: the drill's top 5 — higher or lower better by block —, 30 past grades, the plays; saved in local
  storage); the book `FUN_00498610` (@005e9e40: covers 0x2a5 / 0x2a6, pages 0x156e / 0x1571 / 0x1567 turned in 60
  frames, Enter / Esc) with `FUN_004a9de0`'s pages drawn from the layouts @005dda90 / 5de8c8 / 5e0198 / 5e0cc0 (sprite
  0xe29): rank, score (time or count with its unit), grade and its table; words appeared / finished (DAT_00839c98 /
  c9c), accuracy, the average reaction (word shown → first key), frames per key, the five worst keys with their shares;
  the records page with the top 5, the plays and the grade graph (`FUN_004a3a20`), and the name entry (letters 0x736a9;
  Enter → "Is this name OK?" 0x536a9). Then the practice question.
- The worst keys: per key the frames it was waited on (each shown box's next key while nothing is targeted, the
  target's next key) + 20 a miss (`FUN_00402220` from `FUN_004013b0`); YES → after 30 frames the five largest
  (`FUN_00402260`) go to DAT_00839544 and the drill restarts with words holding them tried first (`FUN_004b1a50(1)`).
- The drill clock is real time (GetTickCount · 0.06 + 0.5; the page's hidden time left out).
- Depth sprites at the exe's depth-buffer value (0.9 · (1 − 1/z) + 0.1, z ≥ 1), not at distance z — the results' text
  at z 30.2 sits just in front of the book's pages (17). This also moves the tutorial's depth sprites.
- Camera mode 0x21 [7] (`FUN_0040d500` / `FUN_0040d550`): the moving fight's camera follows its path, not aimed.
- The letterbox: mode 4's bars are not drawn while DAT_00a14048 & 0x30 (the select, the briefing, the ending).

## Not ported yet

- ~~Type 0x2b (a flickering light, `FUN_004259f0` → `FUN_00425a40`, the Final Exam's block 3)~~ — ported since
  (objects/t2b-light.ts, hp 0: the second light set's flickering point light).
- ~~"DRILL IS OVER!"'s item 0x207e (behaviour 6)~~ — ported 2026-12-24: the chest creatures (objects/chest-creature.ts) —
  the Final Exam has them; they fall when the drill ends.
- ~~Holding Left / Right on the select~~ — ported (a407250: a move every 60 frames held).
- ~~The exit card's fade~~ — ported 2026-12-17: the exit card (`FUN_004a6c80`) opens the drills' ranking book
  (`FUN_004a22b0(7, 1)` / `FUN_004a2320(7)`, objects/rankings.ts — Left / Right turn it, Esc closes it), then the mode
  is left. (The stage behind it is not drawn while the book is up — the port draws books with the scene off.)
- ~~Zombies' callback in Drill mode (`FUN_00441d80`: +0x4bc = `FUN_00442ba0` instead of `FUN_00442bc0`)~~ — ported: it is the
  joint drawing hook (the joint's model only until GO, t30-zombie.ts).
- ~~`FUN_00445700` in the ending~~ — ported: the humming weapons' count (`Zombie.stopHum`).

Nothing known is left. Checked 2026-12-24: all thirteen drills run in the browser with an automatic typist, no errors, every
spawn record of the parts reached has its object.

## The drill checks in the shared code (2026-12-24)

Every branch of the exe on the mode (DAT_00a3e760 = 3), the stage index 7, flags 0xf1 … 0xf6, the drill's index / level
and DAT_00a11130 was compared with the port, and each of the thirteen drills run three ways (typing well; wrong keys and
enemies left alone; nobody typing). Found missing and added:

- Zombies hold their pose from the ending script's flag 0xf3 on (`FUN_004438b0`), as before GO.
- The end's clearing (`FUN_004a83c0`, blocks 1 / 3 / 7 / 0x15 / 0x17) also takes the agile zombies (skeleton 0x19: 6,
  gone) and stops the water creatures (0x1d: state 6) — only the Final Exam has them.
- An agile zombie's leap no longer follows the camera once the drill is over (`FUN_0043a4a0`); in block 0xd its motion
  runs whatever its flag 0x4000 (`FUN_00438ca0`); no big heads.
- The attack timer by the table @005ea67c whatever the difficulty (`FUN_004b1410`).
- A finished word's sound in blocks 9 (0x3616a9 for A / B, else 0x5417a9) and 0x11 (0x3616a9) (`FUN_0040aa90`).
- No shot marks once the drill is over (`FUN_00483770`).
- Reflex 2: a zombie typed gives up word flag 0x8000 and takes no more words (`FUN_004b32f0`: & ~0x8000 | 0x400) — it had
  got a new box as it sank, which also counted as a word. And every run had the same words (all modes): the random
  numbers are now seeded at the start as the exe does (`seed_rng`; a network game keeps a fixed seed).
- Props of kind 12 never under the second light set (`FUN_0045a800`); the water's drift only from GO to the end
  (`FUN_00460950`); window set 1 always whole at its start (`FUN_00456a70` / `FUN_0045f100`); a citizen still before GO
  (`FUN_0047ffc0`).

Read, but reached by no record or op of trnevtbl.bin (not ported): the level's own script lists (event ops 0x49–0x4b),
type 0x0e (`FUN_004aaeb0` / `FUN_004ab070`), type 0x20 in block 0xd, the agile run motions of drill index 5 in behaviour
18 (block 0xd's use 19), a civilian's attackers' hp by level, behaviour 37's held motion, the barrel stacks. Block 27
(place 13) is the exit card: never started as a drill.

## Doubts (check in a playtest)


1. Sprite flag 0x2000 read as "drawn under the light colour" (FUN_004c2b30): the strip's icons at 1 / 0.3 and the
   pulse 0xea8 yellow (1, 1, 0.2). The film frames 0xea9 have no 0x2000 and stay unlit.
2. Right reads the stored grade at the place, not the drill (`FUN_004a6830` indexes DAT_00a3b700 by +0x4d5) — kept as
   the exe has it; it only feeds DAT_00a3bb3c (the battle drills' level).
3. The exit card and the select's Esc go to the mode select (DAT_00a3baa8 = 1 / FUN_004a64a0 — read as the mode
   select).
4. Esc in a drill (the exe's '<' with 0x44): here Esc with no word begun (with one it cancels the word); it goes back
   to the select at once (the exe also sets flags 0xf0…0xf6 and moves the script to the ending).
5. Hits landed by other enemy types (FUN_0041b570 … each type's own) are counted only where a drill needs them (the
   zombies, the axes, Typing Speed 2's body, Reflex 1's barrels).
6. Sprites at z 0.1 (READY? / GO!! / the HUD / DRILL IS OVER!) are drawn just past the near plane (0.51).
7. The lives are held at 1 through the player tick (World.minLives); the exe's drill task sets DAT_00a143c6 = 1 each
   frame — a hit can't open the continue screen either way.
8. The start's rank (FUN_00451fc0: 1, + 4 · DAT_00a3b840) is set to 1; drill 9 overwrites it every frame.
9. A practice run (YES) keeps the stored grade and goes back to the select after "DRILL IS OVER!" — read from
   `FUN_004a7c60` / `FUN_004a83c0` (DAT_00839554 ≠ 0).
10. ~~The camera aimed at the axes~~ — fixed: the drill's moving fight is camera mode 0x21 [7], whose per-frame
   camera (`FUN_0040d500` → `FUN_0040d550`, @005982f0[7]) is the stored path's eye and target with no aim and no fight
   state (DAT_00a39460 = 0, so no end by `FUN_0040cda0`); DAT_00a3946d = 1 while nothing is registered. The port had
   treated 7 like 6 (aimed). Stage 1's fight 7 is replaced by fight 6 at once, so it did not show there.
11. With the table full (both lines up), axes thrown then have no entry and so no word — they can't be typed.
12. The clock is frames here; the exe's is real time (GetTickCount · 0.06), so a slow frame rate reads lower here.
13. The red figure at a finished word is the rank popup's player marker 0x1b80 (`FUN_004adda0`, 0x1b82 for player 2) —
   drawn as the exe does, large when the box is close (the axes). The typed axe's debris (`FUN_00412010(0x52)`) is
   made at (x, 0, 0) in the exe (y and z left 0) — far off, not seen; not ported.
14. ~~Results approximations~~ — checked against the exe: the page turn's masks (8 | 4 | 2 @005e9dc8…) are Enter and
   Esc for player 1 (the key table gives 8 for '(' / 'X', 2 for ')'; nothing gives 4); DAT_00846d28 is only set between
   a word file's load and its first pick, so every pick counts as a word that appeared; the counts are per run (the
   select's FUN_004aa910 and the player's start FUN_00483650 → FUN_00483e50(p, 0) clear them).
15. ~~The ending's letterbox mode 8~~ — fixed: the bar model 0x96f at view (0, 0, −1) × (1, 8, 1) over the screen in the
   3D pass (FUN_0047f4a0 case 8); the z 0.1 sprites stay in front.
16. ~~Black screen after a long Special Key 1 run~~ — fixed: op 0x71 is FUN_0044fd20, back to op 0x70's place (the
   drill's lines again) or on when none was kept — the port had run it as "next script", into the ending entry. The
   script's flag 0xf2 now ends a drill too (FUN_004a7090's DAT_00a397b2).
17. ~~Typing Speed 2's spark and box positions~~ — read: a spark sits at the part's view centre moved its radius
    (+0x288, the joint model's bounds — the shot sphere) towards the eye (`FUN_0048b6f0`); the box on joint 1's view
    position (`FUN_00475420`: skeletons from 0x15 always joint 1), the aim point 6 above it. The body stays frozen in
    its swing after the drill ends (`FUN_0048b230` with DAT_00a397b2: the pose only), as in the exe.
18. The drill's collision: the stage loads coliT (load_coli(DAT_00a10c08 + 1)); a drill's set-up loads coli 1 over it for
    blocks 0xb / 0xd and coli 2 for 3 / 0x17 (`FUN_004a6d20`) — here chosen when the block's stage starts.
19. Accuracy 2's rider is drawn under the character light (set 1, `FUN_004af880`) as in the exe, and its box sits on
    joint 1 — over the zombie on the car's bonnet, which it hides from straight ahead.
20. Peek-a-boo: the drill's box flag 0x400 (`FUN_004aaa40`'s +0x4c) is set but not read anywhere ported; the spawner's
    pause (DAT_0087b884) only feeds `FUN_0040b380` (empty) and a box danger the boxes recompute themselves — both have
    no effect here, as read. Citizens outside Drill mode keep their flags as the record's param (the exe's
    `FUN_0041ff60` sets param | 1 for every spawn — not changed for the stages yet).
21. Reflex 3's coin spin: a throw on an already spinning coin composes the two turns in the exe (`FUN_0040c3d0` /
    `FUN_004c2150`); here their rates are added as vectors. The look only — the throw itself is as read.

## Found by the bot that plays the modes (`npm run scan:modes`)

Every drill (five styles, with its practice run) and every Boss-mode fight (levels 0–4) plays to its end. Fixed:

- Special Key 2 (block 7) stayed on single keys: the web game never loaded word groups 4, 9 and 10, and FUN_004b1510's
  own rule for 9 / 10 (the file by the keyboard, the zombies' short-word flags passed over) was missing.
- Reflex 2 (block 0x11) waited the script's 600 frames in every round; FUN_004ab500 cuts the wait to 240 … 120.
- The Stage 4 boss's chain: the four lines of a file come in order (FUN_0048c1a0), not at random.
- Item 6 (all stages): its bonus list comes in order, ends, and the usual lists come back; stages 4–6 have their own
  table (@0058edf0). Items 6 and 11 had no lists in the web game (groups 5 and 7 were not loaded).

As in the original, though it looks odd: drills 0xf and 0x19 never end for a player who types nothing; Accuracy 3 ends
with a rush whose zombies have no words.
