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
- **The ending** (mode 7, `FUN_0041ea20`): after Stage 6 (Story and Arcade) the game plays endevtbl.bin on cp_end.bin
  from block 0 (one player), its epilogue by the route (blocks 4–6), block 7, then the title. Players are in state 7
  ("ending"): no HUD, no hits. Dev URL: `?dev&play=ending[&block=B]`.

## Not ported yet

- Type 0x2b (point lights) and event ops 0x14–0x16 (all stages).
- Props 55 (`FUN_00457220` → task 0x461410: an 800-piece burst from a 48-offset table @005b6c8a) and 62
  (`FUN_00461f20`: eight flipbooks at (x, 2510, −9605 / −9568) facing the eye ×0.3 while DAT_00a12ccc = 2; gone at
  flag 0).
- The final boss: its light / alpha (+0x1348…, +0x1374) and the 0x7f9 charge variants of its draw hook; the parts'
  beams' and hits' effects (FUN_00419130 / FUN_004191e0 trails); the death effect (FUN_00416990); the phase-two
  projectiles' effects and variant 0's companion model (skeleton 0x4e).
- The ending's name entry / credits (mode 8 / 0xb) — after block 7 the port goes to the title.

## Doubts

1. Phase-two projectile variants 1–3 are simplified: they wait 30 frames, then glide at the player in
   @004de3e4 / @004de404[rank] frames (variant 1 really leaps on a gravity arc; 2 / 3 play an attack motion within 130
   / 50 units). Type them and the boss takes −24 hp; miss and you are hit.
2. The last phase's answers: in the exe all three boxes do the same (no right / wrong flags): any answer typed hurts
   the boss. Their danger colour follows the run's progress to its decision point — an approximation of
   FUN_004b3da0's arguments.
3. The boss's spin ring uses joint 0 and the "charge" point joint 4 (0-based, from the offsets +0x2c8 / +0x508).
4. With two players several values differ (@004de15e: 7 hp per word, answers 31 hp; 4 parts in pattern 1) — only one
   player is ported.
5. The ending always starts at block 0 (one player, player 1's side); block 1 (player 2's side) and 2 (two players) are
   not reachable.
6. Types 0x54 / 0x55 / 0x56 in the ending are spawned but their set-up is the empty FUN_00403090 — nothing to port.
