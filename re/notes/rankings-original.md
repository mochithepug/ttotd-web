# The Rankings screen, the score tables and Original mode

## Screens and states
- Mode select (screen 4): 0…5 a game mode (DAT_00a3e760 = the ring place; FUN_00411690), 6 → screen 0x11 (Rankings,
  DAT_005e9bd0 = 1), 7 → 0xc, 8 → 0x10, 9 → 0x12.
- Screen 0x11 `FUN_004a1d60`: state 0 set-up `FUN_004a1f40`, 1 the menu `FUN_004a2010`, 2…7 a book `FUN_004a2320`
  (2 / 3 score tables, 4 evaluations, 5 chapter top 10s, 6 Boss mode, 7 drills). Engine: objects/rankings.ts.
- Screen 8 `FUN_0047d860` (`FUN_0047e240` / task `FUN_0047e310`): the score table after an entry, shown on its own.
- Game screen states (table @004f4368): 0xb / 0xc the evaluation, 0xd / 0xe the score entry (`FUN_004893e0`), 0x11 /
  0x12 Original mode's pieces (`FUN_004a0680` / `FUN_004a09a0`).

## Score tables @00a3c8c8 (Arcade) / @00a3cdc8 (Original)
Eight records of 0xa0 bytes: +0 score (FUN_00484ed0), +2 player, +3 speed class, +4 / +6 / +7 date, +8 name (12),
+0x21 age (2 digit characters), +0x26 job (12), +0x3f comment (45), +0x9c check word (FUN_0047e200). Filled only after
the ending (FUN_0047ea30: DAT_00a10c08 = 0xb), the player's state 7: FUN_00484b80 → the entry (objects/score-entry.ts)
→ FUN_00489d20 → screen 8. FUN_00484ed0 there is Stage 6's points (the ending resets nothing).

## Original mode (DAT_00a3e760 = 1)
Arcade's run with: the pieces (coins) after each chapter (objects/puzzle-pieces.ts), five a chapter, every five an
unlock (DAT_00a3e5c8 bits — Options items; the Options screen is not ported); sub-type 0xb boxes drawn as their item
(FUN_00456070 / FUN_004590c0); continues counted (+0x4 → coin 5; continues are not ported); its own score table;
the evaluation record +0 = 1 ("DC mode" card) and no table-4 entry (that is Arcade's only).
