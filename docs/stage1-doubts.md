# Stage 1 — doubts to check in the combined playtest

Things ported from the exe where the reading is uncertain, or where an approximation stands in for something not
found / not ported. Each line: what, where to look in the game, what the port does, what would prove it wrong.

## Open

0. **Placed props (2026-11-26).**
   - The player's shot (ported): every correct letter fires at the target's screen point and the nearest prop on
     that ray is hit — books fall, stacks slide, shutters open, empty urns break. Characters are tested by joint
     model spheres (the exe's per-node radius +0x288 is assumed to be the model's bounding radius). *Check:* do props in front of a zombie react like this in the original?
   - Block 6's barrel: in the exe it breaks when shot, held or let go (flag 8, `FUN_0042f970`; corrected 2026-12-24); the port
     also breaks it when it reaches the floor (an earlier guess, kept so the ledge zombie never waits forever).
     (2026-12-17: confirmed — the flight `FUN_004308d0` has no floor test; the exe's box falls through until it is
     off the screen and gone. The port's floor break stays as a deliberate difference.)
   - Item boxes show **single letters** (word flags 0x400018 → category 0, as for frogs). *Check:* what an item
     box / urn / drum shows in the original.
   - Fields the exe never sets for these objects are taken as 0: the item's yaw (+0x1d8), the drum pieces' start
     velocity terms and frame counter, the books' y tilt. *Check:* the pickup sparkle's facing; the pieces' flight.
   - ~~The item model fades after 25 frames in the exe (alpha 1 − 0.02·t); here it just disappears at 25.~~ Fixed
     2026-12-17 (`FUN_00463eb0` → FUN_00488360 with 1 − t · 0.02).
   - Not ported: banners' wave, the screen (kind 3, the opening car's glass scrolling its texture, is ported)
     shake (DAT_00a3b84c — signs also swing when it starts).
   - Fields never set for the barrel stack's objects (+0x40..+0x48, read when a falling barrel checks the others)
     are taken as 0, which means a falling barrel never rests on another one. *Check:* block 3's top barrel.

1. ~~**Aim point of zombies (+0x100).**~~ Resolved 2026-11-26: FUN_00475420 sets it from joint 1 (9 / 2 in some cases), +4 — now used by the fight camera too.
2. **Props with collision** (`FUN_0040fc70`, objects flagged 0x10 | 0x40) are not ported — floors under objects
   (e.g. crates, platforms) fall back to the area meshes / default floor. *Check:* anything falling through an object.
3. ~~**Death effects** (blood, dust, water splash, the green pool) are not drawn.~~ Done since (objects/effects.ts,
   blood-pool.ts: GroundEffect, FlyingHead, BloodPool, WaterSplash).
4. **Frog hop direction.** `FUN_004283a0` case 0 limits a hop's direction by where the camera looks (an exact
   transcription was not finished); the port picks towards the player ± 45° (wander) / up to 45° (approach), within
   ±45° of the heading. Frogs do not take part in the push between objects yet (`FUN_00427e70` → `FUN_00410230`; corrected: it is object against object, not walls). *Check:* block 3's frogs hop off
   the screen or into walls.
5. **Agile zombie (block 4) — what a word does.** Its words (word flag 4) are "hits" whose body part is read from
   memory the exe never sets for it (left over from an earlier object); the port takes the head (2), which takes 35
   hp — three words kill it. *Check:* how many words it takes in the original, and whether it flinches / is knocked
   back after each.
6. **Agile zombie on walls.** It clings to walls and the ceiling via the area collision meshes; the exe's surface
   following (`FUN_0043b460`) is only ported for the ground, and props are not in the tests. *Check:* where it
   jumps to in block 4, and whether it floats off a wall.
7. **The boss.** Ported from the exe; the banners (G's file, the boss card's scroll), the "3, 2, 1" countdown of phase
   two (0xb8d…), sounds and the life bar (objects/life-bar.ts) are drawn since. *Check:* the order of events (intro,
   the body walking in, when the words appear, the phase-two runs and when they can be typed), and the death scene's
   camera. One oddity copied from the exe: if the body is made to flinch while turning around (its state 4), it
   walks on without swinging again until the next flinch.
8. **The creatures in the water (type 0x40, blocks 3 and 8 — new 2026-11-26).** Four eel-like creatures (mol.bin) with
   one-letter words surface one after another, swim, then take turns leaping at you (a life each). Ported from the
   exe, but: their chain rig's blend (`FUN_00473e30`) is taken to be the same as the characters' (`FUN_00476550`);
   their seams (vertices moved onto the next segment) are ported but unchecked against the original; the panel in the
   doorway (komono_st1b #12, a translucent quad) is what falls flat when they come out. One exe oddity is copied: a
   dead one stays in the turn list, so if the turn lands on it the others never leap again. *Check:* how often they
   leap, whether the bodies look joined up, the reflection copy in block 3, and the panel.

9. **Cut-scene people (new 2026-11-26).** Bodies on the ground (blocks 1, 2, 10), the background zombies of the
   opening street, the wounded agent in block 1's library scene and the ending's agents are now drawn. Their
   motions move them (root motion, which the exe's rig set-up turns on). *Check:* where they stand and that they leave
   when the scene ends; the boss's empty life bar still shows during the ending (not checked against the original).
10. **Zombie flinch (new 2026-11-26).** Typed letters make a zombie's upper body jerk (about 10 frames) while its legs
    keep walking; a hit on the legs makes it stagger. *Check:* that it looks like the original's reaction to each
    letter, and that zombies don't stall mid-walk after being typed at.
11. **Player position (new 2026-11-26).** Characters now aim at a point 15 below the camera (the exe's player
    position) instead of the camera itself. *Check:* zombies' and the boss daemon's distances and heights in fights
    feel the same as the original (e.g. where the daemon flies, how close zombies come).

- **Challenge and hits** (2026-11-27): the mission card says only "Defeat 10 zombies in 30 seconds", but the exe's hit
  routine `FUN_004846d0` clears DAT_0087b95c on every accepted hit, and the challenge's states 0 / 1 then end it as
  "TIME OVER". Ported as the code says; worth a check in the original (does one hit end the challenge?).

- **The daemon's wings and the shadow (2026-12-02).** `FUN_004b6d70` draws the body and then the wings, each through
  `FUN_00474ff0`, which ends with the shadow (`FUN_00437950`) of the object in DAT_00a115a0 — for the wings, the wing
  object at the body's joint 1, so its shadow would sit at that height in the air unless its flags (+0x34 & 0x80000,
  +0x1fc & 1) rule it out. (2026-12-17: traced — the set-up `FUN_004b48d0` gives the wing object flags | 0x88000, so
  FUN_00437950 skips its shadow: only the body has one, as the port draws.)

- **The block 13 woman's gift** (civilian kind 40): the PC data gives her a random collectible from @00516e90 (shotgun
  12/16, kinds 2 / 6 otherwise) with a Japanese caption; a capture of the original (likely another release) shows her
  holding the LIFE box (record @00512ac8, a life) with short hair. Ported as the PC data has it, by the user's choice.
