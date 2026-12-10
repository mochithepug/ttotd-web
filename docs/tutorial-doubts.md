# Tutorial mode — doubts and what is not ported yet

Mode Select → Tutorial (DAT_00a3e760 = 2): stage index 8, `evt/lesevtbl.bin`, the lesson task type 0x6f
(`packages/engine/src/objects/lesson.ts`). Dev start: `?dev&play=lessons[&block=N]` (0 the menu; 1 / 3 / 9 / 5 / 7 the
five lessons).

## Ported

- The menu (`FUN_0049ddf0`): background, "TUTORIAL MODE", the film-strip cards, the aim mark, the arrows, the
  instructor's greeting then each card's text, locked cards ("You can't select this yet!"), Esc back to the mode select.
- A lesson's frame: the laptop keyboard flying in / opening / closing (`FUN_0049ef30`), the instructor's first walk-in
  (`FUN_0049c0c0`), the title / subtitle / hint / frames (`FUN_0049bdf0`), the screen's black masks (0x96f ×3).
- Part menus, "TRAINING IS OVER! RETRY? YES / NO", progress per lesson (local storage `ttotd.tutorial`).
- The script's panels (op 0x72), voice waits (op 0x74), the drill's restart point (op 0x70 / `FUN_0044fd20`).
- Key prompts (`FUN_0049f980` kinds 0–5): the letter, the finger picture, the timer bar, the lit keys (yellow / blue
  Shift), the keyboard's flashing rows and groups.
- Lesson 3's screens (`FUN_0049c470`): KEY REGISTRATION (up to 8 keys, Backspace, Enter) and LETTER FREQUENCY
  (3 / 5 / 10 / 20 / 30 times, START TRAINING, EXIT). Esc there leaves the lesson (the exe's '<' with 0x44).
- Drills: Lesson 1's key runs (`@005e9a08`), Lesson 2's random keys, Lesson 3's chosen keys; the home-row
  hands; the results (speed analysis, the worst 5 keys, FAILED → the drill again / SUCCESS).
- Lesson 2's zombies (flag 2, `FUN_00499770` case 3): real type-0x30 zombies (behaviour 26, dropping onto z 64) with one
  key each as their word (`FUN_004b1cd0` → `WordOwner.fixedWord`), up to 3 at once, @0058d312[entry] in all, then the
  screen closing (0x96f) — kills timed into the stats.
- Flag 8's figures (`FUN_0049a990` / `FUN_0049aa80`): Lesson 1's zombie walking up to the man and hitting him, Lesson 4's
  zombie walking up to the screen.
- Lesson 4 (block 5): its part, then `FUN_0049d7f0`'s menu (tell me again / my own way — the zombie walks up / I'll try:
  the closing part introducing FREE, then back to the menu with the FREE card open).
- FREE (block 7): the settings (`FUN_0049b8a0`: word length, numbers, Shift symbols, how many zombies, START / EXIT),
  the drill (`FUN_0049a140`): the set 0x1d25, the three sliding doors (`FUN_0049a640`), the camera moving in and up,
  zombies walking out with words from the deck at the chosen level (`FUN_0049a890`), "Rest n", the end; numbers /
  symbols off kept out of the words (`FUN_004b1a50` / `FUN_004b24c0` → `WordDeck.exclude`). NO → the settings again.
- Depth sprites (FUN_00493df0's z) are drawn after the scene at their view depth, depth-tested: the scene's nearer
  models cover them (the menu's instructor over the bubble, the zombie set over the lesson's HUD).

## Not ported yet

- The keyboard's light direction (`FUN_0046d810(&DAT_00a11ac0, 0x8e00, 0xcc00)`); the Japanese keyboard tables.

## Doubts (check in a playtest)

1. Sprite flags: read as x bits 0–1 (0 / 1 left, 2 centre, 3 right) and y bits 2–3 (top / middle / bottom). The
   right arrow on the menu (0x17) and the speed bars (0x0b) depend on it.
2. Held keys: the port has no key-up for letters, so a prompt ends 11 frames after its key (the exe waits for the key
   to be let go). Shift is tracked held.
3. A special key (below 8) met one at a time in Lesson 1's runs is asked as "hold it" (kind 5); the exe would ask for
   the character (kind 0) — no run seems to need it.
4. The keyboard's status lights (0xd9c / 0xd9d / 0xd9e): places and alphas read from `FUN_0049f540`, flags 0xaaa
   taken as centred.
5. Lesson 2's zombies never attack: the exe's attack request (`FUN_00444e90`) finds no player in the game
   (DAT_00a3b844 = 0) in Tutorial mode — read from the code, the port checks `w.lesson`.
6. The finger list of Lesson 2's zombies (`FUN_0049a0e0`): its free (`FUN_0049a120`) is given box +0x2a4 (taken as the
   key, which never equals a finger), so only the five-place window keeps two zombies off one finger.
7. The zombies' word box +0x4c |= 0x400 and the anchor shift for a target with +0x1f8 = 7 (`FUN_00499770`) are not
   ported; a zombie's word value is taken as 12 (@0058ef58's single keys).
8. FREE's doors are not drawn while fully open (`FUN_0049a640` state 2 skips the draw) — read literally; their yaw
   (an `__ftol` of a table float, all 0) is left out.
9. FREE's zombies never attack (as Lesson 2's); they walk up to the near band and stand.
10. Depth sprites are depth-tested less-or-equal against the scene (the exe's z-buffer, assumed); the sprite quads'
    own material (ISP 0xe4…) says "always".
