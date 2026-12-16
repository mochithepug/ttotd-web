# Stage 5 — port notes and doubts

## Ported

- **Type 0x26 hp 4** (objects/t26-boat.ts `Stage5Car`): the car on object paths 0x19c–0x19f by camera path, its
  parts, its windshield shattering at flag 0xd.
- **The daemon's rematch** (block 1): type 0x22 kind 2 (`BossDaemon` with the intro FUN_004b6460, word budgets 700 /
  500, the death place by kind) and its body type 0x23 kind 1 (intro FUN_0048af20). Object paths now resolve across
  every op_*.bin (it flies op_st1's 0x126…).
- **Type 0x14 kind 2** (block 3): the Stage 2 creature, starting in its third intro state — the existing port.
- **Type 0x2d kind 0** (objects/t2d-figure.ts): the standing figure of the opening.
- **Type 0x33 hp 7 / 8 / 9**: a sound list, an explosion, a fire.
- **Placed props** 51 / 53 / 54 / 65 and **door hp 13** (objects/t41-stage5.ts).
- **The boss** (type 0x32, objects/t32-boss5.ts; decoded in re/notes/stage5-boss.md): the path, the circling (typed;
  −15 a word), the dash, flinches and phases, the last phase's minions (kind 4 with words — five each — and kind 5),
  the death and departure, +1300 points.

## Not ported yet

- The boss's states 6 / 7 (not reached through @005b8758). (Since ported: the second light set, op 0x37, the boss's
  trails, sparks, death bursts and flicker models, type 0x2d's overlay models. Op 0x13 only ever sets the sky light
  flag to 0.)

## Doubts

1. The boss's minions of kind 4 take five words each (word flag 4: a hit only per finished word, hp 5) while they cross
   the screen in 280–400 frames, with the box's 90-frame finish between words — ported as read, worth checking in play.
2. The boss's facing: its yaw is look_angles(pos − player) each frame (FUN_0040bd10 into +0x68), as read.
3. The rematch's body: placed at (584, −70.9, −1170) — kind 1's set place; its walk afterwards is kind 0's.
4. The daemon's death camera (FUN_004b5f60's later states) is Stage 1's, relative to the daemon's place.
5. (Fixed) The car's riders (block 1, "Let's hurry"): the cut-scene actors (type 0x25, skeletons 0x39 / 0x3a) follow the
   car's object path 0x19c in their seats (actor op 11 with the seat table @005b8e50) after a jump (op 15); before,
   ops 11 / 15 were not ported and the actor stood at the origin. With one player only player 1's actor rides (the
   other ends at op 18, as in the exe), so the passenger seat stays empty.
