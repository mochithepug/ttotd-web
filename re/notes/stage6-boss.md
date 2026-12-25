# Stage 6 final boss — type 0x2d kind 1 (ported: packages/engine/src/objects/t2d-boss6.ts)

Set-up `FUN_004134f0` (kind 1): skeleton 0x4c, motion record extra +2 from frame +4, draw hook `FUN_00416110` (each
joint model plus paired overlay models 0x7e3→0x7fe … at alpha +0x1374); the book `FUN_004253d0(@00598cc8)`; eight part
tasks `FUN_00416dd0` (part index +0x131f 0–7, each with a word box, word flags 0x38000008, owner table entry). Task
`FUN_00413700` (+0x194 & ~0x200 each frame) → states @00598ca8[+0x1314]:
- 0 `FUN_00413730` (camera path 0xf2): before t 0x51e on object path 0x1a6 at 1310 (x 752.9, z −9872.1, y path + c),
  then on 0x1a6 at the camera time (≤ @00598ba0), angles (0x8000, 0xa20, 0); past 0x628 held; at 0x667 a task
  FUN_00416900; at flag 0x31 (DAT_00a396f1; event op 0x48 0x31) yaw 0x8a20, y − 38, → 1.
- 1 `FUN_00413850`: on object path 0x1a7 at the camera time (≤ @00598ba4); motion 0xa3 → 0xa5 (blend 20); at camera
  time @005988d0 flag 0x32 (DAT_00a396f2), → 2.
- 2 `FUN_00413940`: frames: 0xa0 sound 0x1225a9, 0xf0 sound 0x25a9, at @005988d8: hp from record +10, life bar,
  enemies / attackers + 1, sound 0x1425a9, +0x34 | 0x100, pattern +0x1324 = 1, rank +0x1328 = get_rank, spot index
  +0x1354 through the five spots @004de168 (x, y, z ×5) → 3.
- 3 `FUN_00413ab0` (each frame FUN_00415f50 → typed flag): sub 0 glides 40 frames to the next spot (+0x1358 previous),
  then sub = the pattern +0x1324, motion 0xa6. Patterns:
  1 — motion 0xa6 → 0xa7 (at frame 0x37 sound 0x125a9, words (0, 0x15e)); at 0xa7's end FUN_00416750 (the parts
      appear) and the players' targets set, motion 0x99; typed (FUN_00415f50) → flinch 0xb2 (sound 0x2225a9) back to
      0x99; FUN_004167e0 (all parts typed?) → motion 0xa8 (+0x34 | 0x100); 0xa8 frame 0x26 → 0xa5; 20 frames later: hp
      at or below the record's +0xc → state 4 (sound 0x1425a9, glide target the spot), else back to sub 0 with a new
      pattern from @004de1a4.
  2 — motion 0xa9 (frame 0x1e: words (0, 0x96), sounds), then 0x9b; typed → flinch; parts all typed → motion 0xaa →
      0xa5 → as above (the next pattern from @004de1d4[rand & 3][rand % 10] when moving to state 4).
  3 — motion 0xac (frame 0xb sounds; flags), frame 0x37 sound 0x1625a9; words (0, 0x352); at 0xac's end it charges at
      the player (target the player's place, frames @004de1b4[rank], motion 0x9d, sound 0x1b25a9): each typed word
      counts +0x132c; reaching @004de1ae[players] stops it (flinch 0xb2, sounds 0x2225a9 / 0x1c25a9, sub 5); else at
      frame 0x2a it hits (FUN_004846d0(p, 1, 5)), rank − 3, then glides back (sub 3, motion 0xab → 0xa5) …
  Typed words on the boss itself (FUN_00415f50, subs 1–5): hp − @004de15e[players] each, rank + 1 (FUN_00415f10),
  its light flashes (1, 0.25, 0.5), sound 0x1625a9. Every frame: look at the player (FUN_004166f0), the bar, the draw,
  aim height 5. The parts' table DAT_00a14860 (8 × 20 bytes: +1 active, +2 index, +3, +4 distance) — FUN_00416750
  sorts it, FUN_004167e0 = none active.
- 4 `FUN_004149f0` (phase two, below the record's hp +0xc): sub 0 glides to the next spot, then (flag DAT_00a11348)
  words (0, {100, 300, 500, 600, 700}[pattern]) and a projectile task by pattern (0 FUN_00419350, 1 FUN_00419b10, 2
  FUN_00419fb0, 3 / 4 FUN_0041a6f0; at the player's place + @004de2c0[pattern] turned to the boss's spot; word flags
  0x30000008) → sub 4: motion 0xa6 → 0xad (sound 0x1225a9) → all parts active, motion 0xaf; all parts typed → 0xb0
  (+0x34 | 0x10000) → 0xb1 (typed: flinch 0xb2) → all parts typed again → 0xae → 0xa5; 20 frames later hp above the
  record's +0xe → sub 0 with the next pattern @004de1d4[pattern][rand % 10], else state 5.
- 5 `FUN_00415140` (the last phase, from hp ≤ the record's +0xe): hp < 1 at any time → state 6 (+1500 points each,
  motion 0xa1, sound 0x325a9, FUN_004158b0). Subs: 0 target = object path 0x1aa + spot at t 60 (FUN_00416600: the
  path's point − (0, c, 0) taken relative to camera path 0xf2's eye at 1810, y − 15), 1 glide 40 frames, 2 motion 0xa6
  → 0x9f (sounds 0x125a9 / 0x225a9) → 0xa0 (its light +0x1374 fades 60 frames) → motion 0xa4, joints' extras cleared,
  FUN_00415880 (sound reset) and FUN_00415910 (a word task FUN_00415950; words group 8, budget −2); 3 on the path at
  t (+@004de200[spot] a frame), each typed word counts and brings the next word; at @004de20c[spot] − c the box shows;
  reaching it: typed ≥ @004de210[spot][players] → next spot (0–7), sound 0x2625a9, glide @004de210[spot] frames (sub
  5); else sub 4: on to @004de208[spot] → it hits (FUN_004846d0(p, 1, 7)), rank − 3, sound 0x2725a9; past @004de204 →
  next spot, sub 3.
- Last phase's answers (`FUN_00415950` → three tasks `FUN_00415a50`, word flags 0x34100008, view x −200·k, y (−120 +
  80i)·k, z −40): they slide in like Stage 4's chain boxes; shown once the question (FUN_004b1aa0, group 8 entry 0) is
  in; danger by the path's progress; typed → the boss hp − 22 (31 two players) and a hit on it, every box cleared.
- 6 `FUN_00415c90` (the death): enemies / attackers − 1, the fight camera done; on camera path 0xf5 along object path
  0x1a8 at the camera time (to 200; motion 0xa3 from 0xc at t 100); at 200 an effect task FUN_00416990; 30 frames
  later gone (+0x1370 = 4).
Tables: @004de15e hp per own word by players {0, 12, 7}; spots @004de168 ×5; @004de1a4 / @004de1d4 next patterns;
@004de1ae words to stop the charge {0, 1, 1}; @004de1b4 charge frames by rank (370 … 190); runs @004de200 ×8 (0x18
bytes: step, end, hit at, box at, i16 glide, i16[players] answers needed); @004de2c0 projectile offsets ×5.
Parts (`FUN_00416dd0` → `FUN_00416e00` → states @00598d08): 0 FUN_00416e30 wait for the boss (+0x1370 ≠ 0), placed
(FUN_00418ee0, y −15); 1 FUN_00416e90 the appearance (240 frames: flipbooks 0x1a70 − n % 33 ×0.5 from frame 10, 0x16e4
+ n % 24 ×(0.4, 4, 0.4) frames 200–229, fading in); 2 FUN_00417050 hovering (typed: FUN_00419060, active cleared,
sound 0x1116a9), switching by the boss's pattern when its +0x1370 = 2 (1 → 3, 2 → 4, 3 → 5, 4 → 6, 5 → 7) and to 8
when it is 4; 3 FUN_004171e0 (pattern 1): with the boss's +0x1370 = 3, the active parts in their sorted order (the order
index +2 = time / @004de368[rank]) fly at the player — to a point 2.5 in front of the camera at their screen place — in
@004de388[rank] frames, the word shown until 10 frames from the end (sound 0x1125a9, FUN_00419180 trail); typed → back
to their place in 30 frames; else a hit (FUN_004846d0(p, 1, 7)), the boss's rank − 3, the players' grace 180; then
wait for +0x1370 = 1 → state 2. 4 FUN_00417840 (pattern 2): the parts pair up (odd ones move to their even neighbour's place over 10
frames; the even one grows a beam 0x75e + n towards its pair for 40 frames, then the pair is active with a word,
radius 2.7), then fly at the player like state 3 (@004de3a8[rank] frames, sound 0xe25a9). 5 FUN_004183f0 (pattern 3, the charge): the parts gather onto the
boss's joint 5 over 40 frames (active, hidden while there), and when its +0x1370 = 1 leave one every 3 frames and
glide back to their places over 40 → state 2. 6 FUN_00418830 (phase two): to their saved
place over 10 frames (inactive), wait for the boss's +0x1370 = 3, hidden while the projectile is out (DAT_00a11348),
then from the monster's joints (the same saved places) back to the ring over 20 frames (inactive) → state 2 at +0x1370 = 1. 7 FUN_00418bb0 (the last phase):
the ring spins 2 (+0x1370 = 2) or 1 (3) a frame; flipbooks 0x1a50 + n % 24 ×0.8 with the boss's +0x135c, 0x16e4 + n %
24 ×(0.4, 4, 0.4) with +0x1360; +0x1370 = 4 → 8 FUN_00418d40 (gone).
The ring (FUN_00418ee0): P = joint 1 (+0x2c8 = +0x210 + 1 · 0x90 + 0x28) · (2.3121, 0.1097, 0); T(P) · rotY(boss yaw) · rotX(boss pitch) · rotZ(a) ·
rotY(trunc((a − 0x4000) · 1.75 + 4096)) · (0, 0, d) for a = (index · 16 + spin) · 0x200 (unmasked; the other branch, for
a in [0xc000, 0x4000), is dead).
Projectiles (phase two, word flags 0x30000008, all wait for the boss's +0x1370 = 3; typed (FUN_00419ec0): the boss hp −
2 · @004de15e[players], rank + 1, sound 0x1117a9; done: the boss's 0x10000 cleared, DAT_00a11348 = 0). Each registers with the
fight camera every frame (FUN_00436f00, joint 1 + 2 / 15 / 0 / 15 by kind) — the boss, with 0x10000, does not — and its
draw hook (FUN_004199b0 / FUN_0041a590) writes its joints' places into DAT_00a14864[part] (@004de428: joints 1, 2, 4, 5,
7, 9, 11, 14 → parts 0–7; variant 2 @004de438: 26 … 19), the "saved place" the parts fly to and come out of:
- 0 FUN_00419350 / FUN_00419440 (skeleton 0x4d motion 0x445, with a second model skeleton 0x4e motion 0xf): object
  path 0x1b4 + rand & 1 from @004de424[i] (70 / 56) to @00598a90[i] (130 / 120) at @00598d2c[rank] a frame, in the frame
  T(player) · rotY · rotX (player − boss) · T(0, 0, −10) (FUN_00419770); 30 frames gliding there first (box | 0x4200);
  past the end it hits (1, 7), rank − 3.
- 1 FUN_00419b10 / FUN_00419bb0 (skeleton 0x4f motion 0x35): 30 frames, then at motion frame 0x23 it leaps (vy 4,
  gravity −0.068, towards the player at (distance − c) · −0.0077 × @00598d6c[rank]); lands below the player's y + c →
  hits (1, 6).
- 2 FUN_00419fb0 / FUN_0041a050 (skeleton 0x50 motion 0x3d): 30 frames, then eases to the player in @004de3e4[rank]
  frames (sound 0x3f25a9); within 130 → sound 0x4125a9, its attack motion; frame 0x32 hits (1, 9).
- 3 / 4 FUN_0041a6f0 / FUN_0041a790 (skeleton 0x51 motion 0x7b): likewise in @004de404[rank] frames, within 50; hits
  (1, 8).
The last phase's answers take the loaded file's entries 1, 2, 3 in order: FUN_00415910 sets DAT_00a3bac0 | 0x104 and
DAT_00a3bacc = 1, and FUN_004b1f80 then hands category-2 boxes FUN_004b3f80(2, DAT_00a3bacc++) until an empty entry.
The draw hook FUN_00416110: each joint's model with alpha +0x1374 and, for 0x7e3/4, 0x7ea–0x7ee, 0x7f1–0x7f4, 0x7f8–0x7fb,
the overlay model + 0x1b; 0x7f4 also 0x817 and the orb 0x7c2 at joint · (2.3121, 0.1097, 0) · rotX(0x4000) · rotZ(n ·
65536 / 60) (with +0x1368 a second flipbook 0x7c3 + n % 30); 0x7f9 by +0x1364: 0x814, or 0x786 + n growing / shrinking.

## Checked again, function by function (0x4134f0–0x41ac10)

- Pattern 2's beam: T(part) · rotY(yaw) · rotX(pitch) · rotX(0x4000) · T(0, (0x28 − t) · 0.05, 0), model 0x75e + t from t = 0.
  Its way to the player: aim x · 1/3, y · 1/4 (pattern 1: 1/2, 1/3); its hit FUN_00484970: only within ±304 / ±224 of the
  screen's middle, with two players the one on that side.
- Pattern 1's hit sets both players' grace to 180 frames (DAT_00a3b7c8 / cc), not 90.
- The parts' count +0x1334 goes up inside single cases only: the frame that starts one leaves it at 0.
- State 7 (last phase): FUN_00419180 (trail) at sub 0; the boss is turned to the player level (FUN_00415140, dy 0).
- FUN_00415a50, an answer's danger: 1 with enough answers; else FUN_004b3da0(end / 2, trunc(step · 60), end − t), end = the
  run's decision frame (@004de20c + spot · 0x18), step @004de200. The question slides in only while a player plays.
- Hit flash FUN_00416830: at joint 1's sphere centre, its radius nearer; × 1 beyond 20, else 0.25 + depth · 0.0375; × 0.3.
