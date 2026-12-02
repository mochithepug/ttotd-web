# Stage 1 — what is not ported yet (audit 2026-11-24)

**Status 2026-12-02:** the function audit now also starts from the stage's task set-up (`FUN_00451f60`: letterbox,
HUD, scenery, lights, rain…), which the earlier roots missed. Ported since: the word rank popup, PERFECT and its gauge,
the box's glass, the shot marker. Still missing that shows in Stage 1, most visible first:
- ~~**Rain**~~ (done 2026-12-02: objects/rain.ts), ~~**hit shake**~~ (done: core/frame.ts stepShake — the look-at
  tipped up and down, not a roll), ~~**character shadows**~~ (done: CharacterRig.shadow, render group 0xd drawn
  after the scene).
- **Death / hit effects**: ~~the death-frame effects (dust / splash / rings), the landing effects, the flying head
  and its burst~~ (done 2026-12-03: objects/effects.ts); blood on hits never runs on PC (DAT_005fa150 never set).
  Still to do: wading into water (`FUN_00445a40` → `FUN_004130c0`), ~~the eels' splash / death (`FUN_0042bf90`,
  `FUN_0041e0a0`)~~ (done: effects.ts WaterSplash / ViewFlash), ~~breakable prop debris (`FUN_00458980`)~~ (done: the barrel stack — the only Stage 1 prop that
  makes it; kinds 43 / 58 / 67 / 69 are not placed in Stage 1), ~~the animated sign (`FUN_00493df0`)~~ (it is the mission card — already ported); ~~the boss body's landing wave (`FUN_0048b900`)~~ (done). Not in Stage 1:
  the agile zombie's draw variants (skeleton 0x18 only), behaviour 35's splash (motion 0xb4 never plays).
- ~~**Item message window**~~ (done 2026-12-02: `FUN_0040b0b0` / `FUN_0040b1d0` / `FUN_0040af60`).
- ~~**Light set 1**~~ (done 2026-12-03: the characters' light — every rig drawn with it; ops 0x19 / 0x24 / 0x27).
- **Systems**: ~~score and statistics, the results screen (type 0x61 after the boss)~~ (done 2026-12-03: core/stats.ts,
  objects/results.ts — the high-score name entry is not ported), sound / music / voices.
Not needed for Stage 1: op 0x1E (its value is never read), the point lights (`FUN_004724a0`, op 0x15 sets 0 only),
mode 1's item slots F1–F4. Gameplay: only `FUN_0040f0a0` (shot test, a part with its own mesh) is left.

**Status 2026-11-26:** every placed-prop kind Stage 1 uses is ported (breakables with items, the oil drum, the barrel
stack, window panes, scenery) except kind 3 (the opening car's vertex patch); the player's shot hit test is ported
(core/shot.ts). Still open: presentation (section 7) and the screen shake.
**Status 2026-11-25:** every gameplay item of the audit below is ported (struck through), except the scenery
objects of section 6 — the placed props (type 0x41, 19 kinds; kinds 0 / 4 / 34 are breakables with words that may
hold items) and the other scenery types — and the presentation of section 7 (sound / music / voices, score / HUD /
results, death and hit effects). Uncertain readings: `docs/stage1-doubts.md`.

How this list was made: every script of all 15 blocks of `evt/st1evtbl.bin`, every spawn record they create
(civilian attackers included) and every civilian script reachable from the civilians in it, compared with what the
port's code handles (`evtplayer.ts` op cases, `registry.ts` types, zombie behaviour dispatch, civilian `exec`
cases, segment-flag checks). Re-run: `TTOTD_DIR=<game folder> npx tsx tools/audit-stage1.ts`.

Block route (block rules): 0 → 1 → 9 (woman saved) or 10 (woman died); 10 → 3; 9 → 2 / 7 / 12; 2 → 3 → 4;
4 → 6 or 13; 6 → 11 or 5; 7 → 8 → 4; 5, 11 → 14 (boss).

Status: **G** = changes gameplay (a scene plays wrongly or cannot finish), **P** = presentation only
(sound, effects, display), **?** = not identified yet.

## 1. Objects that need typing (have a word box)

| Item | Where | Status | Notes |
|---|---|---|---|
| ~~Zombie behaviour 33 — thrower + thrown axes~~ | blocks 3, 4, 8 | done 2026-11-25 | the axe-type flight; other item types (state 2 `FUN_00448fa0`) and skeleton 0x14's items not ported |
| ~~Zombie behaviour 9 — knocked off (ledge throwers, kinds 4–6)~~ | block 3 | done 2026-11-25 | lands on the default floor until the collision meshes are ported |
| ~~Stage collision meshes (op 0x10, coli files, FUN_004c3620)~~ | all | done 2026-11-25 | floor lookup uses them; props with collision (FUN_0040fc70) not ported |
| ~~Behaviour 12 — falling off a ledge after death (flag 0x1000000, motion 0x432)~~ | block 4 | done 2026-11-25 | landing effects not ported |
| Death effects at set frames (@005a2238 `FUN_00445ad0`: blood / dust; `FUN_00445a40`: water splash) | all | P | |
| ~~Zombie behaviours 37 → 38 (`FUN_0044aaf0`, `FUN_0044af70`)~~ | block 6 (civilian attacker) | G | **done** (2026-11-25): held barrel (objects/held-item.ts), behaviour 36 too |
| ~~Zombie behaviour 39 (`FUN_0044b280`)~~ | blocks 6, 9 | done 2026-11-24 | hidden until the civilian's op 0x1A releases it |
| ~~Zombie behaviour 0x2D (`FUN_0044bf80`)~~ | after 34 / 35 | done 2026-11-24 | short pause after the victim dies, then the next behaviour |
| ~~Type 0x11 — frog (`FUN_004279f0`), single-letter words~~ | block 3 (×3) | G | **done** (2026-11-25, t11-frog.ts) |
| ~~Type 0x31 — agile zombie~~ (`FUN_004383c0`), skeleton 25 "zstin" | block 4 (1 for one player) | G | **done** (2026-11-25, t31-agile.ts): behaviours 19, 7, 8, 9/12/13, 10, 11, 14–16, 1, 2, 4, 17 |
| ~~Type 0x40 kind 1 — creatures in the water (mol.bin), one-letter words~~ | blocks 3, 8 (×4 each) | **done** (2026-11-26, t40-eels.ts): path, wander, turn-taking leaps, death; kind 2 the panel; voices / effects / score not drawn |
| ~~Type 0x22 kind 1 — the boss (daemon) + its body (type 0x23)~~ | block 14 | **done** (2026-11-25, t22-boss.ts): intro (G's file, the scroll), both phases, death → flag 3, the life bar (life-bar.ts), both scrolls, the 3-2-1-0 countdown; sounds / effects not drawn |

## 2. Event script commands (only logged by our player)

| Op | Uses (blocks) | Status | What it is (if known) |
|---|---|---|---|
| ~~0x0F attack_counts~~ | 7 (0,1,2,4,10) | done 2026-11-24 | zombies allowed per distance band (queue + behaviour 5) |
| ~~0x0D spawn variant~~ | 1 (block 1) | **done** (2026-11-26) | spawn_record each unless a scene is being skipped: James and Gary (type 0x25) in block 1's library scene |
| ~~0x10~~ | 15 | done | the area's collision meshes (DC pointers into coli1.bin) |
| ~~0x1A~~ | 14 | done | default floor height (the float it points at, DAT_00a3b80c) |
| 0x14, 0x15 | 1 each (block 0) | P | display globals (DAT_00a11852, DAT_00a3b70e) |
| 0x19, 0x24, 0x27 | 4 / 3 / 3 (1, 14) | P | second light set (@00a14140) |
| 0x1D, 0x1E, 0x1F | 6 / 5 / 22 | P ? | display globals (DAT_00a3b804, a3b438, a3e7b4) |
| 0x28 stage_area_load | 10 | P | area preload (we load everything up front — harmless) |
| 0x2B, 0x2F, ~~0x32~~ | 1 each (block 14) | 0x32 **done** (fight over, like 0x31); 0x2B end-of-stage score, 0x2F a boss flag used only by other stages |
| 0x2E stop_voice_if_skipping | 4 | P | voices not ported |
| 0x38 / 0x3A / 0x39 sound | 22 / 2 / 1 | P | sound not ported (0x38/0x3A have a case but only log) |
| 0x3D, 0x3E, 0x3F | 9 / 2 / 2 | — | no-ops in the PC exe (skip 3 / 1 / 0 words) |
| ~~0x46~~ | 8 | done | wait until ≤ N civilians in play (DAT_00a3e7a8) and the fight camera is done |
| ~~0x48~~ | 23 | **done**: flag byte n = 1 |
| 0x50–0x59 | ~250 | P | sound bank / sound commands |
| 0x5D, 0x5F | 1 each | P | music / stream |
| ~~0x60~~ / ~~0x63~~ | 1 (block 4) | **done** (2026-11-25, objects/challenge.ts): the 30-second horde; op 0x63 waits for it |
| 0x62, ~~0x63~~ | 1 each (block 4) | 0x62 P: an animated sign (FUN_004968a0); 0x63 **done** |
| ~~0x66~~ | 11 (1,4,6,8) | **done** (2026-11-26) | DAT_00839c90: word boxes on scenery owners (breakable boxes) |
| ~~0x68~~ | 2 (3,4) | **done** (2026-11-26): the word level's clamp (block 3: 10–19 — no two-letter words; block 4: 0–200) |
| ~~0x45 wait_flag 3~~ | block 14 | **done**: the boss's death sets flag 3 |

## 3. Camera

| Item | Where | Status |
|---|---|---|
| ~~Mode 0x60~~ — a fight's resting view by route (`FUN_0040df90`, `FUN_0040e4a0`) | blocks 1, 3, 11 | **done** (2026-11-25) |
| Modes 0x10, 0x11, 0x12, 0x14 (screen effect, player state, view) | block 0 | P ? |
| Mode 0x15 | block 3 | ? |
| Exact aim point on a body (object +0x100) | all fights | P — hips + 4 used |
| Eye glide during a fight (DAT_00a39473) | when set | P |

## 4. Civilians

Script commands used in Stage 1 but not ported:

| Op | Uses | What it does |
|---|---|---|
| 0x03 | 5 | motion blend length for the next motion start |
| ~~0x10~~ | 1 | Stage 1's only use has no function: resets the callback (nothing to do) |
| 0x13, 0x14, 0x15 | 1 each | P: effects attached to the civilian's joints (FUN_00482140 / FUN_004821c0 / random pick FUN_00482250; drawn by FUN_00482370, etc_1.bin models 0x10ba–0x10e6) — corrected 2026-11-26, not voice lists |
| 0x16 | 1 | P: fades the wall-push radius (+0x128) — wall push not ported |
| 0x17, 0x2A | 3 / 1 | P: 0x17 which point the wall push uses (+0x12c); 0x2A the voice set (FUN_004827a0) |
| ~~0x18~~ | 1 | **done**: jump to a point (block 6's man) |
| ~~0x1A~~ | 6 | done: releases hidden attackers (behaviour, count); 0x31 = remove them |
| 0x1B | 7 | global DAT_00a3e7b4 (display/sound state?) |
| 0x21, 0x22 | 10 / 5 | voice clip sequences (sound) |
| 0x25 | 5 | ? sets state +0xa0..+0xa8 — no reader found in the civilian code |
| 0x2B | 1 | drill-mode only |

Segment flags used but not handled:

| Bit | Uses | What it does |
|---|---|---|
| ~~0x100000, 0x200000, 0x8000, 0x20000~~ | 40 / 12 / 4 / 3 | **done** (2026-11-25): motion start `FUN_00481970` (root motion, root reset, blend, turn and position alignment); op 3 (blend) too |
| ~~0x80000~~ | 13 | done: civilian count −1 (also condition 8, event op 0x46) |
| ~~0x2000000~~ | 5 | **done** (2026-11-25): gone once off the screen (no fight, no attackers) |
| 0x800000, 0x1000000 | 1 / 7 | not read by the civilian code — meaning unknown |

Also not ported: rescue reward (+400, rescue count), −100 when a civilian dies, the player hitting a civilian
(flag 8 → `FUN_004848a0`), the green blood pool.

## 5. Zombies (behaviours that are ported)

- Per-motion flags (0x1ca / 0x1ce / 0x1d2 / 0xb4 …) and the corpse twitch (`FUN_00443e50`).
- ~~Hit flinches~~ (done 2026-11-26: the rig's second channel); lost arms / part models done in pass 1; blood.
- Spawn flag 0x20000 (thrower / item holder, used in `FUN_00443950`) is not handled.

## 6. Other object types (no word box — scenery / effects)

~~0x12 (block 6)~~ (done 2026-11-26: the door flipbook, t12-flipbook.ts), ~~0x20 (×5)~~, ~~0x24 (×3)~~ (done 2026-11-26: background zombies, bodies — t20-t24-figures.ts), ~~0x25 (×6)~~ (done 2026-11-26: cut-scene actors, t25-actor.ts), ~~0x28 (×4), 0x29 (×2)~~ (done 2026-11-26: burning cars, canal model sets — t28-t29.ts), 0x33 (×10, a car type), ~~0x40 (×4)~~ (done, typing — see section 1),
**0x41 placed props (×52): done 2026-11-26 except kinds 0 (stacked barrels), 3, 40 and the shot hit test —
t41-breakable.ts, t41-scenery.ts, items.ts**, 0x44 (×10), 0x52 (×4, library), 0x61
(block 14), 0x63 (×5 — the skip itself works through event op 0x2C).

## 7. Game systems

| Item | Status |
|---|---|
| ~~Game over / continue at 0 lives~~ | **done** (2026-11-25): countdown, Enter continues, game over → menu; the real continue / game over screens and credits are not ported (a plain overlay) |
| Score (kills, −100 per hit, rescue +400) and the results screen | P (G for ranking) |
| Health display (HUD), hit flash | P — debug line only |
| Sound effects, music, voices | P |
| Blood, gore, impact effects beyond the letter sparks | P |
| Two players | not planned for now |
| Starting rank from the save's clear count | P (fresh-save value used) |
