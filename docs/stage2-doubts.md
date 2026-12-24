# Stage 2 — doubts to check in the combined playtest

Things ported from the exe where the reading is uncertain, or where an approximation stands in for something not
found / not ported. Each line: what, where to look in the game, what the port does, what would prove it wrong.

## Open

1. **The motorbike rider (type 0x21, block 0).**
   - Its path index (+0x1354) and the bike's model row (+0x13f4) are never set for play — task memory. Taken as 0:
     the rider on path 362, the bike's first models (45 / 47 / 52 / 49). *Check:* the bike's look before the crash.
   - Riding in, the exe moves the rider by its yaw · (0, −t, −t) until camera time 50 (a constant read as 0): it is
     out of sight under the street until then. *Check:* when the rider first appears on the bike.
   - On camera paths other than 0x48–0x4a the bike's path id comes from the task's own address (garbage); the port
     leaves the bike where it was.
2. **The opening's cars (type 0x27).** The flame counter (+0x1324) is never set — taken as 0.
3. **Zombie behaviour 19** (blocks 24): it checks the camera time or the second view's (DAT_00a14d78), taken as 0
   with one player — a record time of 0 releases it at once. The attack cool-down (+0x1340) and +0x136c are not
   ported.
4. ~~**Camera mode 0x15** (block 23): its eye glide flag is recorded but not used.~~ Fixed 2026-12-17: each fight frame
   (FUN_0040cfe0 → FUN_0040d640) the eye eases to its base by 1/16 while DAT_00a39473 is set (cleared at a segment's
   start and by FUN_0044f390).
5. **Event file holes.** Blocks after a −1 entry exist (Stage 2: 37, 39; Stage 1: 16). Route 28 → 37 is a separate
   ending; block 37's rule (next block) is a hole, so the stage ends after it. *Check:* what the original shows
   after block 28's fight (the canal route) — another boss, or the results.
6. **Enemy counts.** (2026-12-17: traced through blocks 26 → 28 → 37 — not a leak: the ones still counted when block 28
   ends are untyped flying creatures and the boss's own, and the count is 0 again by the results.)

7. **The boss (type 0x14, block 35).**
   - Its legs bend to the ground under each foot and its weight tilts the floating boards (ported 2026-12-23).
     *Check:* the boards rock on for ever once it steps off — the exe tests a cosine for exactly 0 to calm them.
   - Its word can be typed only while its second head model is "open" (word flag 0x10000) — by rank: ranks 0–3
     open 600 frames then for good, higher ranks open 120–90 frames / closed 35–90. *Check:* whether the word is
     sometimes untypeable in the original.
   - Hit flash at joint 1 drawn with the impact flash at scale 2 (FUN_00411bc0 is the spark of the zombies' port).
   - Arcade uses only phases 0 → 1 (the scroll at 45 %) → 2 → death 18. Phases 3–9 (states 1, 2, 11, 13–15, 19,
     20 — its other appearances) are ported from the code but not seen in play.

8. **Arcade's chapter select** (types 0x68–0x6b over Stage 1's area 4, comevtbl +0x5c).
   - Camera mode 0x20 (FUN_0040da30) is decoded: the fixed eye / angles @005984c0[n] — the select shows the library.
     Its frame count (non-zero) is not modelled: the camera holds until the next camera command.
   - The typing HUD and the lives are hidden on the select. The exe's player is not "in play" there; its player-state
     machine (@005b9738) is not ported, so the port keys this on the select being up.
   - Lives carry from chapter to chapter (a clear does not run the game set-up FUN_00411690). The stage's points
     reset (FUN_00484be0 on a player state change; each chapter has its own results).
   - Training mode is ported (objects/training.ts; the port's "stage 7" = stage index 6, traevtbl.bin, with Stage 2's
     camera file and cp_test's path 285 — the exe keeps several camera files loaded). Not ported there: the light
     dimmed at the end (FUN_004a4130). After its results (a clear) or the time-up, the title. *Check:* what the
     original shows after "Training Mode is now over!".
   - The ending after chapter 6 is ported since (endevtbl.bin, the final evaluation, the score entry).
9. **Stage 2's placed props** (type 0x41, objects/t41-stage2.ts).
   - The lever in block 23 (kind 25) has a word: typing it sets route 1, so autotype now goes 23 → 26 → 27 → 28 → 37
     instead of 23 → 24. *Check:* that the lever's word shows in the original and that typing it changes the route.
   - The bottle in block 5 (kind 14) and the chest in block 7 (kind 19) also carry words that set route 1.
   - Kind 37's crates: (fixed 2026-12-17) each crate carries the group and counts it down; the item comes out of the
     one that takes it to 0 (FUN_00456610 / FUN_0045e250). The upper crate's fall onto the lower is approximated: it
     tips over and settles flat.
   - ~~Kind 16's floats fly away from the camera.~~ Fixed 2026-12-17: along the camera's yaw + 0x8000, 0.1 a frame.
   - Kind 48's lamp light and the vertex waves of kinds 1 and 26 are not ported.
   - Kinds 70–72 (hidden items) remove themselves at their first frame in the exe, so the port makes nothing.
10. **Civilian op 0x1e / 0x1f** (block 26's civilian): read as "go on at this segment once the current wait is over"
    (FUN_00480860's [0x15]). Without it she never left and block 26 stalled. Op 0x22 (her voice lines) is still not
    ported.

11. **The boat (type 0x33 hp 1, blocks 9 and 27) and its riders (behaviours 29 → 26 / 30).**
    - The boat follows its object path, with the wakes; its collision mesh is not ported (the riders are only
      offset from it).
    - Behaviour 30 (off the boat, block 27): the exe's jump uses a phase table (FUN_0043ca10 / FUN_0043c860 /
      FUN_0043c690). The port uses a plain ballistic jump to the record's target over its frame count (gravity
      0.0272). *Check:* the jump's arc and its landing spot.
    - The burst at the boat's burst time (block 9, effect 0x44) and the flames after it are drawn; their light is not.
12. **Type 0x51, the flying creatures (blocks 16, 24, 28).** The records put them under the water level (block 28:
    y −28, water −24.9). They rise above it as they bob, and when typed under it they splash straight into the water.
    They may be leaping fish rather than bats. *Check:* what they are, and whether they bite you (a hit within 8 of
    the player, the code's FUN_004846d0(p, 1, 9)). Their splashes and reflection light are not ported.
13. ~~**Type 0x53, the animals: block 8's one (mode 2)**~~ — settled: FUN_00437090 at the start of its set-up ends the
    task (FUN_004bec90 jumps out), so it never appears and its route 2 is never taken. The port no longer draws it.
14. **Door variants (type 0x44).**
    - hp 6 (block 23's gate): (read from the disassembly 2026-12-17) the swing is trunc(u16 @(*0x005b7ecc)[t] · 1.0)
      with the sign of tail +0xc; the spin starts at tail +0xc (0 → 0x100) and slows ×0.85 (@004e51cc) a frame.
    - hp 8 (block 11's window, block 18's wall): (read from the disassembly) the pieces bounce on trunc((default floor
      − y) + scale y · 5) in the wall's frame (block 0x12: 2 lower) at ×−0.9 (@004f8180; the port had −0.4).
    - The hp-2 doors' second half is added to the game outside the spawn; its collision mesh is registered the same way.
    - hp 15 makes nothing in Stage 2.
15. **Type 0x42, the hopping blobs (blocks 21, 26).** A pack drops from the ceiling, lands, crawls and wobbles. One
    at a time leaps at the player. Typed, they burst into a splat. One typed while still falling splits into two
    halves in the exe (motions 0xc1 / 0xc2 via FUN_00476da0). The port gives it the same splat as the others. Block
    21's kind 1 makes as many as there are free word slots. *Check:* how many drop there.
16. **Type 0x43, the big flies (blocks 5, 14): approximated.** Their model assembly (body, head, legs, wings) is
    exact. Their flight is not: the exe's steering, spline paths and speeds are x87 temporaries the decompile hides.
    The port circles them round their place and sends one at a time diving at the player, hitting within 5. Unplayed,
    the dives cost all the lives in block 5 in about 900 frames — possibly more aggressive than the original. The
    walls they bounce off once typed are not ported. *Check:* how they fly and how often they attack.
17. **Types 0x13 / 0x15 (block 16 and the routes through 20 / 39).** 0x13 is a placed model; block 16's raft
    follows path 0x173 with its wake, and the splash at 0x276. 0x15 is the row of 30 floating boards on the water.
    After flag 8, 24 of them sink 10 frames apart; 6 stay. The bob from the wading ripples (the boss's and zombies'
    steps) is not ported, so the boards only follow the waves. (An earlier note in this list called 0x13 "scene
    objects with sub-behaviours" — that came from misreading the task table, which holds {type, fn} pairs.)
18. **Type 0x24 modes 3 / 4** (block 5: a body that falls to the floor; block 14: one that slides) hold their motion's
    last frame once it ends. **Civilian op 0x22**: a list of {voice, frames} pairs played one after another.

## Not ported yet (Stage 2)

- Type 0x2b (block 11): a flickering point light. The port has no point lights yet, so it is not drawn.
- Some details listed under each item above (splashes, lights, ripples, the hopper's halves, the fly's real flight).

## Found by the bot (tools/play-bot.ts, 2026-12-24)
- **The rider (block 0)**: typed, it sets route 1 — the stage goes on by block 1, not 11 — and counts as one saved of one
  more to save (FUN_004407a0, FUN_00440aa0). The port left all three out, so block 1's road was never seen.
- **The chest (block 7)** left shut counts as one more to save (FUN_0045b860).
- **The lever, the bottle and the chest** take no second word once typed. The exe leaves their word flag 0x200 on, so there
  a new word may flash up for a few frames: left out on purpose.
- **Roads never taken**: each rule's third target. Their setters (FUN_00459f80, FUN_00462b60, FUN_00463640, FUN_0041e890)
  end at their first frame.
