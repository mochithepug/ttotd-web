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
- Drills: Lesson 1's key runs (`@005e9a08`), Lesson 2's random keys (no zombies), Lesson 3's chosen keys; the home-row
  hands; the results (speed analysis, the worst 5 keys, FAILED → the drill again / SUCCESS).

## Not ported yet

- Lesson 2's zombies with letters (flag 2 in block 3, `FUN_00499770` case 3 → spawn_record).
- Flag 8's figures (`FUN_0049a990`: Lesson 1's zombie and the man at (−24, 1, 43); Lesson 4's zombie).
- Lesson 4 (block 5: `FUN_0049d7f0`'s three-way menu) and FREE (block 7: settings `FUN_0049b8a0`, the zombie words
  `FUN_0049a140` with the moving camera).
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
