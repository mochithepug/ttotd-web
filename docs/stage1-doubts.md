# Stage 1 — doubts to check in the combined playtest

Things ported from the exe where the reading is uncertain, or where an approximation stands in for something not
found / not ported. Each line: what, where to look in the game, what the port does, what would prove it wrong.

## Open

1. **Aim point of zombies (+0x100).** Where the exe sets it was not found. The fight camera aims at the hips + 4;
   behaviour 9's knock-off target uses the feet + 4. *Check:* the camera framing in fights (too high / low?).
2. **Props with collision** (`FUN_0040fc70`, objects flagged 0x10 | 0x40) are not ported — floors under objects
   (e.g. crates, platforms) fall back to the area meshes / default floor. *Check:* anything falling through an object.
3. **Death effects** (blood, dust, water splash, the green pool) are not drawn. *Check:* only cosmetic.
4. **Frog hop direction.** `FUN_004283a0` case 0 limits a hop's direction by where the camera looks (an exact
   transcription was not finished); the port picks towards the player ± 45° (wander) / up to 45° (approach), within
   ±45° of the heading. Frogs also do not get pushed off walls (`FUN_00410230`). *Check:* block 3's frogs hop off
   the screen or into walls.
5. **Agile zombie (block 4) — what a word does.** Its words (word flag 4) are "hits" whose body part is read from
   memory the exe never sets for it (left over from an earlier object); the port takes the head (2), which takes 35
   hp — three words kill it. *Check:* how many words it takes in the original, and whether it flinches / is knocked
   back after each.
6. **Agile zombie on walls.** It clings to walls and the ceiling via the area collision meshes; the exe's surface
   following (`FUN_0043b460`) is only ported for the ground, and props are not in the tests. *Check:* where it
   jumps to in block 4, and whether it floats off a wall.
7. **The boss.** Ported from the exe, but much of what it shows is not drawn yet: the banners and the "3, 2, 1"
   countdown of phase two (sprites), sounds / voices, the life bar's real look. *Check:* the order of events (intro,
   the body walking in, when the words appear, the phase-two runs and when they can be typed), and the death scene's
   camera. One oddity copied from the exe: if the body is made to flinch while turning around (its state 4), it
   walks on without swinging again until the next flinch.

