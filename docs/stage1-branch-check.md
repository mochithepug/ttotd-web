# Stage 1 — branch check of the ported functions

The function audit (docs/stage1-functions.md) only shows that each exe function is accounted for. This pass reads
each cited function's decompiled body (and the disassembly where Ghidra hides values) branch by branch, keeps the
branches Stage 1 can reach (its records, flags and modes), and compares them with the port. Verdicts per function:
**ok** (every reachable branch matches), **fixed** (a missing or wrong branch was ported — what), **n/a** (only
unreachable branches differ — why).

## Zombies (type 0x30, objects/t30-zombie.ts)

Stage 1's zombie records: skeleton 7 kind 0 (×24), 8 kind 0 (×6), 19 kind 2 (×7), 7 kind 2, 19 kind 7 (×4),
8 kind 3; start behaviours 0x12, 1, 0xd, 0xe, 0x1a, 0x21, 0x22, 0x23, 0x25, 0x27; record flags 0x20000, 0x40000,
0x400, 0x800000, 0x1000000, 0x8000000 in some.

| Function | Verdict | Notes |
|---|---|---|
| `FUN_00441d80` set-up | **fixed** | The rig counter starts at the slot % 10 (was 0); the head angles towards the player are set unless record flag 0x40000. n/a: start motion 0x457 and word flag 0x1000 for kind 4, behaviour 0x1f not counted (none in Stage 1). |
| `FUN_00442460` task | ok | Order: FUN_00443750, hits, behaviour, velocity, draw, queue (flags2 0x8000000), aim registration; footsteps / splash presentation. |
| `FUN_00442bc0` → `FUN_00442510` node hook | **fixed** (was not ported) | Joint 2 turns towards the player's eye height (`FUN_00442c60`: pitch / yaw eased 0xc0 a frame, within ±0x4000 of ahead; the head model only). Models that animate by id: skeleton 7's head 0x229f plays a 60-frame loop (every skeleton-7 zombie), and the other ids' cases (0x1e82, 0x1eb5/6, 0x1f19, 0x1f1f, 0x1f38/3a, 0x1fe3, 0x1fe4, 0x1ff6, 0x20e6, 0x211a, 0x214d) — phase = frames since the segment start (DAT_00a143b0) + slot · 10. Translucency (0x1fb9, 0x1fc9) not drawn. |
| `FUN_00475420` (aim joint) / `FUN_00436f00` | **fixed** | The aim point (+0x100) is the world position of joint 1 (9 for kind 5, 2 with flags2 0x10000000; flag byte 0x110 cases), +4 — the fight camera aimed at the hips + 4 (doubt 1 resolved). |
| `FUN_00420720` queue | ok | |
| `FUN_00444520` behaviour 1 | ok | Turn speed (fast·1.5 + 1)·416 confirmed in the disassembly. n/a: the groan's flags2 0x1000000 clear (needs flags2 0x2000000, never set), the 0x21 switch (`FUN_00447ff0`, kind 8 only). |
| `FUN_00444770` behaviour 2 | **fixed** | Each frame the band / allowance (`FUN_00445750`) and the arm kind (`FUN_00444970`: skeleton 19 — arms left → kind 0–2, lost bits) are updated; the **off-screen attack lock** (`FUN_00444e90` / `FUN_00436fa0`: an attack started off screen sets DAT_00a11a78 and no other zombie may start one until the attacker gives its slot back, stands off screen, or a fight starts — op 0x30 0x21); flags2 0x400 cleared near the idle motion's end. n/a: the cool-down +0x1340 (only behaviour 0x13 sets it). |
| `FUN_00444e90` attack request | **fixed** | The lock above; one player. |
| `FUN_00444ac0` behaviour 3 | ok | n/a: flag 0x2000000 (hit = 0 then leave, `FUN_004444e0`) — never set in Stage 1; the cool-down bit; mode 3. Hooks @005a2240 / @005a2244 are the attack effects (presentation). |
| `FUN_00444ce0` behaviour 4 | ok | |
| `FUN_004446c0` behaviour 5 | ok | |
| `FUN_00443d70` / `FUN_00445840` behaviour 6 | ok | n/a: behaviour 8 for skeletons 0x12 / 3; `FUN_00445680` skipped with +0x38 bit 1 (never set). |
| `FUN_00443f70` / `FUN_00443e50` behaviour 7 | **fixed** | The corpse twitch: each sinking frame the frozen frame comes from a two-entry table by the death motion, the twitch one time in 17 — and **one random number a frame per sinking corpse**, which the port skipped (the random sequence drifted after every death). |
| `FUN_00446700` behaviour 0x12 | ok | Also passes when the second camera's time (DAT_00a14d78, 0 with one player) equals the cue — no Stage 1 cue is 0. |
| `FUN_00446080` / `FUN_00446290` / `FUN_00446350` behaviours 0xd / 0xe / 0xf | **fixed** | 0xf's distance (record +4) is copied raw into a float (+0x1374): 0x41800000 = 16.0 — the port converted the integer (1.1·10⁹), so the challenge's zombies walked forever and never attacked. (0xd's +8 really is converted from an integer.) 0xd's dust (FUN_00412010) presentation. |
| `FUN_00447380` behaviour 0x1a (leap) | **fixed** | flags2 0x4000 while in the air (a kill does not start the death mid-air), killed in the air → motion 0x430, on landing flags2 0x20000000, flag 0x20000 off, the hold frames F − rand % 30 − 1 and the voice (two random numbers the port skipped), dead on landing → behaviour 6. n/a: kind 5's screen shake. |
| `FUN_00448310` behaviour 0x21 (thrower) | **fixed** | The end of a throw releases the off-screen lock too. n/a: stage 7 branches, kind 8 (`FUN_00448be0`), skeleton 1's second throw. |
| `FUN_0044a100` behaviour 0x22 | ok | |
| `FUN_0044a310` behaviour 0x23 | **fixed** | The civilian's kill frame counts only when the motion is not blending in (rig +0x37 bit 1). n/a: motions 0xb4 / 0xb9 / 0x1ca / 0x1ce / 0x1d2 / 0x25d / 0x2a0 (+0x136c bits, flags2 0x100002 and the fling point) — none in Stage 1's step lists. |
| `FUN_0044a900` behaviour 0x24 | **fixed** | The flag frame likewise only when not blending in. |
| `FUN_0044aaf0` behaviour 0x25 (held item) | **fixed** | The throw frame only when not blending in; after the throw or the break the kind becomes 0 (its motion set) — block 6's ledge zombie. |
| `FUN_0044af70` / `FUN_0044b280` / `FUN_0044b460` behaviours 0x26 / 0x27 / 0x28 | ok | Their rand calls are on the two-player branch. |
| `FUN_0044bf80` behaviour 0x2d | ok | |
| `FUN_00444130` behaviour 9 / `FUN_00445f20` behaviour 0xc | ok | |
| `FUN_00437ab0` voices | ok | One random number in each case 0–3 (the port draws it without playing). |
| `FUN_00445170` death start | n/a | The +0x136c cases (never set in Stage 1). |
| `FUN_004b3a60` letter-hit part | **fixed** | Legs are only picked (5 pairs) when the zombie is farther than 28 from the player (@0058f0d0, a double) and not kind 4; closer, head and arms only (3 pairs). |
| `FUN_00442f30` hits | ok | n/a: the flags2 0x8 case for behaviours 0x1b / 0x1c (not reached). |

## Civilians (type 0x10, objects/t10-civilian.ts)

| Function | Verdict | Notes |
|---|---|---|
| `FUN_0047ffc0` task | **fixed** | A skipped scene (DAT_00a1112c) makes her leave next frame unless segment flag 0x20000000; while she is dead her attackers lose flag 0x1000000 (no ledge fall) and get flags2 bit 1 (death motion swap) every frame — block 6's ledge zombie; the aim point is joint 1 (+4), not the hips. n/a: the shot-penalty path (flag 8 never reaches a civilian), the exit count 0 (only with exit path −1), [0x17] (always a no-op). |
| `FUN_00481060` script | ok | Ops Stage 1 uses and the port leaves out: 0x13–0x15 / 0x21 / 0x22 / 0x2a effects and voices, 0x16 / 0x17 the push sphere (civilians never push), 0x1b a display global, 0x2b drill mode only, 0x25 (its state has no reader anywhere in the exe). |
| `FUN_00480860` segment end | **fixed** | Segment flag 0x1000 (in Stage 1's civilian scripts 3–5 times each): in a fight the wait ends once the fight camera rests on its default view with no enemy registered (DAT_00a3946f, `FUN_0040cfe0` / `FUN_0040d7a0`, cleared each frame by `FUN_0040ca00`) or is back (DAT_00a3946d) — the port ignored it. n/a: 0x400 (its counter is never set). |
| `FUN_00481eb0` turn | ok | n/a: the riding branch (LAB_004807c0). |

## Word boxes and typing (objects/wordbox.ts, core/words.ts)

| Function | Verdict | Notes |
|---|---|---|
| `FUN_004b2a30` box task | ok | Box easing (1/30 a frame, 10-unit catch-up), one new word a frame, the cancel key, the scenery-box drop, the target / type loop. The cancel is now off while the challenge's typing flags are set. n/a: the two-player and mode 5 / 9 branches, word flags 0x800 / 0x1000 / 0x2000 (no Stage 1 owner). |
| `FUN_004b1ef0` / `FUN_004b1f80` word pick | **fixed** | One-key owners (category 0, e.g. word flag 0x10 or hp 1): half the time (rand & 1) a special key first — below rank 7 "F" / "J" (@0058eed0, by frame parity), above 13 one time in four a digit 1–9 (@0058eee8) — then the normal pick (16 random tries avoiding the last 16, then downwards). Two more random numbers per such pick. n/a: the item word list path (item 6 is not in Stage 1's item tables), the DAT_00839d08 filters (set only by modes Stage 1 doesn't reach), stage 7's list. |
| `FUN_004b2400` category | ok | |
| `FUN_004b19f0` / `FUN_004b23a0` | ok | |
| `FUN_004b3080` target start / `FUN_004b32f0` letter | **fixed** | The challenge's player flags (DAT_00839cac) were not ported: from "TIME OVER" / "CLEAR" (states 2 / 3, `FUN_004b2700`) the player can't take a target and keys are ignored; in state 6 (`FUN_004975e0` → `FUN_004b27e0`, flags 4 / 8 / 0x40) the first box takes the target by itself and its word completes — the zombies still up at "TIME OVER" die, one a frame — and the challenge ends after 61 frames **with no target** (DAT_00839d14), not 61 frames. n/a: mode 1 / 5 branches, player 2. |

## Agile zombie (type 0x31, objects/t31-agile.ts)

| Function | Verdict | Notes |
|---|---|---|
| task @004386f0 | ok | n/a: the +0x1340 timer (only skeleton 0x16 sets it, `FUN_00439210`). |
| `FUN_00438ca0` / `FUN_00438d40` node hook | **fixed** | The head turn (`FUN_00442c60`, shared with the zombie now) on the ground or ceiling unless flag 0x40000; the animated parts 0x23dd / 0x2410 count the frames since the segment start (DAT_00a143b0), not the game frame. n/a: skeleton 0x18's cases, model 0x2386's fade. |
| `FUN_00438b20` → `FUN_0043b420` / `FUN_0043b460` surface following | **fixed** | Was only a floor snap on the ground. Now the exe's segment test (yaw +0x8000 — Ghidra showed +0x2000 through a float pointer): on a wall the zombie is kept 6.5 out from the wall and, when the wall ends, switches to 8 (before, it walked off the wall's end in mid-air); on the ceiling the hit within 15; on the ground the hit or the default floor within 10, else falls (11). |
| `FUN_0040ff10` wall push-out | ok | Already ported (`pushOutOfWalls`; the header was out of date). |

## Frog (type 0x11, objects/t11-frog.ts)

| Function | Verdict | Notes |
|---|---|---|
| `FUN_004283a0` case 0 hop turn | **fixed** | Was an approximation (towards the player ± 0x1800, clamped ±0x2000). Now the exe's: the range from the angle to the player by where the frog is on screen (obj +0x70 / +0x78), cut when the frog is within 26 of either side of the view (camera yaw DAT_00a14d38 — the active camera slot 2 — ± the half view angle, state +0x10 from record +8 or atan2(320, P) − 0x200; asin(d / 26)); the pick and its clamp as the exe's five cases. |
| `FUN_004283a0` case 1 / `FUN_0040c040` | **fixed** | At the end of a turning hop joint 1 is re-expressed under the new yaw (R_root⁻¹·Ry(−d)·R_root·R_j1), so the next hop blends from the same pose — the body no longer jumps by the turn for a frame. |
| `FUN_00427e70` push | **fixed** (was not ported) | Joint 1's world position against last frame's push list (radius 3), the move scaled by the frog's own move this frame (×0.3, at most 0.6; 0.05 when still), not while attacking; the frog registers its sphere for others. |
| `FUN_00427b50` task, `FUN_00428080` commands, behaviours 0 / 4–8 | ok | |

## Boss (types 0x22 kind 1 / 0x23 kind 0, objects/t22-boss.ts)

| Function | Verdict | Notes |
|---|---|---|
| `FUN_0048a200` body fight | ok | Walk speed (5 − rank)·0.005 + 0.1, the swing tables @00518aa0 / @00518ac0, the flinch returns (saved state 5 → @00518ab4 = 953 / 954), the arena clamp, the danger FUN_004b3da0(70, 44). n/a: FUN_0048b6f0 (game mode 3 effects), kind 1's arena, two players. |
| `FUN_004b4b90` phase one | **fixed** | In state 10 the exe drops the daemon's word every frame (`FUN_004b3cb0`: target off, line cleared, letter freed — a half-typed word starts over with a new one); the port only hid the box. Everything else matches (speed table @0058faf4 is 0.3 throughout; swoop at 15 / 1; return 2 a frame). n/a: the +0x1328 timer (armed only by kind 0). |
| `FUN_004b54f0` phase two | **fixed** | The countdown (state 8) sets the words up again on its second frame (`FUN_004b1990` → every box loses its word, a fresh list); the eases (states 2, 6, 10: 60 frames; 13: 10) end one frame later than the port had (the exe's last step divides by zero and is overwritten by the target). n/a: mode 4's banner skip, two players. |
| `FUN_004b5f60` death | ok | Presentation (effects object `FUN_004b7480`, banners) left out. |

## Player (core/player.ts)

| Function | Verdict | Notes |
|---|---|---|
| `FUN_004846d0` hit / `FUN_00484850` | **fixed** | Every accepted hit clears DAT_0087b95c — the challenge flag — so a hit during the challenge fails it at once (states 0 / 1 → 2, "TIME OVER"); the port never failed it. Hits also count during the continue countdown (mode 6: player states 1, 4, 5): rank −2, grace; lives stay at 0 (`FUN_00483770`). n/a: mode 5, the no-damage flag, player 2. |
| `FUN_0040ed70` / `FUN_0040f5b0` shot | ok | The body-part write (+0x190 for owners without word flag 1) can't reach the agile zombie or the frog in practice: their own task clears flag 8 before that frame's hit test, so the shot finds a box owner without flag 8 and does nothing. n/a: player 2, impact effects (presentation), props with meshes (audit todo). |

## New creatures (types 0x40, 0x20 / 0x24, 0x25, 0x28 / 0x29, 0x12)

Ported in this session from the decompiled bodies branch by branch (objects/t40-eels.ts, t20-t24-figures.ts,
t25-actor.ts, t28-t29.ts, t12-flipbook.ts); their headers list what was left out (sounds, score, effects, other
stages' variants). Not re-read in this pass.

## Not checked in this pass

Placed props (breakables, oil drums, barrels, items), doors / chairs / mice, pushing — ported earlier from their
functions with tests; the props' own collision meshes are still the audit's open item.

## Playtest fixes (2026-11-27)

| Function | Verdict | Notes |
|---|---|---|
| `FUN_00481060` command 0x2B | **fixed** | 6 words when word 2 is 0 (in mode 6 it stores word 1 at +0xBC and &word 2 at +0xC0; nothing in Stage 1 reads them). The command reader did not know it, so block 6 / 11's man by the bins stopped at it after his attacker was typed — frozen in his last pose, the event script waiting for his "Thank you" for ever. (The earlier note "drill mode only" was wrong: mode 6 is Stage 1's.) |
| `FUN_0040ca70` / `FUN_0040dcd0` camera at a shot's end | ok | With the queue empty the camera function becomes a no-op: the time holds at the end. (So block 1's woman — exit cue path 55 / 280 past the held 190 — only leaves by being killed; her attacker kills her about 20 frames after the fight starts. If it is typed sooner — only the dev autotype does that — the script waits for her for ever, as the exe would.) |
| `FUN_00420a30` event op 0x62 / `FUN_004968a0` | **fixed** (was not ported) | The mission card before the challenge (block 4; the script dims the scene to half meanwhile): "MISSION" one letter every 10 frames (scr_tod_time.bin), then the instruction image (scr_tod_sirei01.bin, two halves) faded in, held for the op's 120 frames, then faded out (objects/mission-card.ts; drawn by the web layer from the exe's sprite tables). |
| word boxes for enemies off screen / behind | ok | The exe pins them to the screen edge (`FUN_004affd0`) and mirrors an owner behind the camera to z = −10 (`FUN_004afd50`), as the port does; a playthrough scan found no box for a dead, hidden or removed owner. |
| chain rig seams (`FUN_004737c0`, eels) | **fixed** | The seam points are taken from the neighbour joint's space into the joint's own: with D3D row vectors that is M_neighbour · inverse(M_own); the port multiplied the other way round, so the moved vertices landed 100–300 units away and the eels' segments were drawn as long spikes (user screenshot, block 3). |
