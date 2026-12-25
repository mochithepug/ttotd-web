# Stage 6 and the ending — port notes and doubts

## Ported

- **Type 0x26 hp 5** (objects/t26-boat.ts `Stage6Lift`): the lift with its floor display; **hp 6 / 7**
  (`Stage6Piece`): the arena pieces, reading the op-0x2f value (event op 0x2f, the saved rank).
- **Types 0x64 / 0x65** (objects/t64-route.ts): the route setters (civilians saved vs seen; the finished words' value
  sum), which pick the ending's epilogue.
- **Type 0x33 hp 12 / 13**: an explosion, a fire. **Hp 11** (the ending): its music, always 0x1000000d in Typing mode.
- **Placed props** 61 (standing figures) / 63 (item drops) and **door hp 12** (the sliding doors, the lift's in its
  frame) (objects/t41-stage6.ts, t41-stage5.ts).
- **The final boss** (type 0x2d kind 1, objects/t2d-boss6.ts; decoded in re/notes/stage6-boss.md):
  - the intro on object paths 0x1a6 / 0x1a7 by camera path 0xf2 (flags 0x31 / 0x32), the camera flash at 0x667;
  - eight parts circling a point by its chest; pattern 1 (three parts fly at you one by one — type each), pattern 2
    (parts pair up and four fly at once), pattern 3 (it charges: one word on it stops it; else a hit);
  - its own box only in patterns 2 and 3 (the type's word flags 0x4000c04 hide it otherwise); each word on it −24
    hp; the last part typed in a round is also a hit on it;
  - phase two (hp ≤ 260): a projectile to type while the parts hide (variant 0 runs on object paths 0x1b4 / 0x1b5);
  - the last phase (hp ≤ 140): along paths 0x1aa–0x1b1 near the camera, a question (group 8's file, entry 0) slides in
    with three answers (entries 1, 2, 3 in order — the exe's sequential pick, DAT_00a3bac0 | 0x104); each answer −46
    hp in all; not enough answers by the run's decision point → it hits;
  - the death on object path 0x1a8 by camera path 0xf5, +1500 points; its draw hook's overlay models and orb.
- **The ending** (mode 7, `FUN_0041ea20`): the staff roll (objects/staff-roll.ts) after Stage 6, and after Boss mode's
  cards 10 / 11: eight zombies in cells, the credits with a word each; typing them lets the zombies out to dance; every
  word typed (not in Boss mode) shows the password page and adds to the reward. Then the final evaluation. Players are
  in state 7 ("ending"): no HUD, no hits. Dev URL: `?dev&play=ending[&roll=1]` (1: Original's).
  The epilogue in endevtbl.bin, which the port played here before, is never started by the exe: dev URL
  `?dev&play=epilogue[&block=B]`.

## Not ported yet

- Two players' evaluation (FUN_004a2a10); Boss mode (its Rankings book stays empty); the Options screen (Original
  mode's unlocks are saved but change nothing yet); continues.
(Since ported: the Rankings screen (screen 0x11) with its six books, the score table entry after the ending and screen
8, Original mode — re/notes/rankings-original.md.)
(Since ported: the final boss's charge look (0x7f9 → 0x786 + n with the stretched flipbook 0x1a67, growing while a
part is out in pattern 3, shrinking after) and the orb's second flipbook 0x7c3 in the last phase; the pattern-2 beams lit
by their own white light along the camera (and their last frame 0x787); the projectiles shown only as a glow flipbook
0x1a50 × 10 until the boss sends them (their own +0x1328 — the rider too), variant 2's strike flipbooks 0x9ab / 0x1a50;
the second light set, props 55 (62 draws nothing: DAT_00a12ccc is never set), the boss's fade, light,
hit flash, the parts' hits and trails, the death burst, the phase-two projectiles as the exe moves them.)

- **The final evaluation** (objects/final-evaluation.ts; re/notes/final-evaluation.md): after the ending and on
  Arcade's game over — the run's statistics (core/stats.ts RunStats, kept across Arcade's chapters), the five grades
  and the total, the card with its radar on the book, the name entry into ranking table 4 (kept in this browser).

- **The chapter title card per stage** (objects/t60-titlecard.ts, FUN_00422c00): each stage's eight sprites (Stage 2's
  slot 3 is its texture 7) and FUN_004241b0's points (Stage 1 / 4: 190, 80, 400, 350; 2 / 5: 320, 80, 320, 350; 3:
  350, 80, 190, 350; 6: 350, 80, 222, 350) — the port drew every stage with Stage 1's; the scene light turned to the
  camera at intensity 0.7 (FUN_0046d810 / FUN_00451410); Stage 6's white plate (model 0x17e4 in view space at z −30,
  × 2) behind its dark title.
- **The name entry's second label** on the evaluation: 0xbbc, as on a stage's results (((~0xb & 8) | 0x2ef0) >> 2 —
  the comment's 0xbbe was a slip).

## Doubts

1. Phase-two projectiles: variants 2 / 3 ease towards the player by a fixed 1 / (1 + n) a frame (the exe never advances
   that frame counter), so they slow as they come; the strike lands at their motion frame within 130 / 50 units.
2. The last phase's answers: in the exe all three boxes do the same (no right / wrong flags): any answer typed hurts
   the boss.
3. (Settled: the spin ring and the camera's aim are at joint 1, the "charge" point is joint 5; the answers' danger
   colour is FUN_00415a50's, read from the machine code.)
4. (Settled: the two-player numbers are in — @004de15e hp per word, answers 31 hp, 4 parts in pattern 1, the answers
   needed, who typed what, pattern 2's hit by the side of the screen.) Not played by two people yet.
5. The ending always starts at block 0 (one player, player 1's side); block 1 (player 2's side) and 2 (two players) are
   not reachable.
6. Types 0x54 / 0x55 / 0x56 in the ending are spawned but their set-up is the empty FUN_00403090 — nothing to port.
7. The final evaluation outside an Arcade run (only the dev URLs `?dev&play=game&stage=6` / `?dev&play=ending` reach
   it: the mode select's other mode with an evaluation, Original — DAT_00a3e760 = 1 — is not ported) only knows the
   last stage played: its chapters before are empty. The exe adds each stage's reaction times and the civilians as they happen; the port adds them at
   the stage's results (the same sums by the evaluation).
