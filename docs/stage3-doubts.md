# Stage 3 — doubts to check in the combined playtest

Stage 3: `evt/st3evtbl.bin` (18 blocks), cameras `cp_st3` / `op_st3`. Dev start: `?dev&play=game&stage=3[&block=N]`.

## Ported

- **The boat** (type 0x26 hp 2, `FUN_00485970`, objects/t26-boat.ts): model 0x1aeb on the object path the camera path
  picks (0x8c … 0x97, 0x112 … 0x114), 2 higher, at the camera time; turned to face away from the camera between fixed
  camera times; its collision mesh registered; gone with flag 0xe0.

- **The opening's boats** (type 0x13 sub-behaviour 8, variants 1 and 6 — `FUN_0042dc20` / `FUN_0042e920`,
  objects/t13-model.ts): on their own clock along path A; with a citizen in play at the decision time they take path B
  and stop, else on along A to the burst (effect 3 and 0xb16a9) and the fire flipbook 0x1d71 … 0x1d98; their wakes
  (models 0x279 … 0x28e and + 0x16, fading). The last such model is the frame riders use (DAT_00a11920).
- **Riders**: the type-0x18 zombie (`FUN_0044c520` / `FUN_0044c550`) and the hp ≠ 0 citizen (LAB_004807c0) run their
  usual tasks in the boat's frame (their joints × the boat's matrix). The zombie: behaviour 0x2e (`FUN_0044c780`, on
  board facing the player) at the record's cue, 0x30 (`FUN_0044ccc0`, the jump off: out into the world at the take-off
  frame, an arc to (x, z), the splash and the floor under the water, then the approach); sinking or the boat's burst
  (flag 0x400000, as behaviour 38: `FUN_0044b1f0`) end the ride. The citizen goes on in the world when the boat has its
  dead flag (0x4000000).

- **The flying creatures** (type 0x46, `FUN_0041ac30`, objects/t46-creatures.ts): kind 0 single ones on two
  B-spline segments then a weaving dive at the eye (a hit at its end); kind 1 a flock of 25 flying past; kind 2 a ring
  circling a point, then diving. Each carries its companion (skeleton 0x1f, `FUN_0041c9e0`). Typed: a hit counted, the
  flash, a tumbling fall.

- **Placed props** (objects/t41-stage3.ts): kind 43, the floating crate / barrel (bobbing, tilting; typed: the barrel
  turns broken and floats on, the crate plays its break; its item group); kind 59, an unseen shot sphere.
- **Doors** (type 0x44): hp 9 (rises on a flag), hp 10 (an animated model; block 0xb's flames), hp 11 (rises on a
  flag; model 0xa89 shakes until then); hp 15 makes nothing in Stage 3.
- Type 0x18 records are zombies (the record layout read as type 0x30's).

- **The boss** (type 0x45, objects/t45-boss3.ts and t45-serpent.ts): the opening (kind 0's head following kind 1's
  figure, the side heads throwing kind 3's people), the book and its card 0xe50, the quiz fight (three heads; one holds
  the right answer to the question from a group-3 word file — entry 0 the question, 1–8 right, 9+ wrong; a right
  answer −30 of 180, a wrong one or the countdown → the right head attacks), then the last form swimming its path and
  driving the camera (rise, lunge, five words), its death, the mode-1 water (model 0x1904 and its pieces).
- **Placed prop kind 36** (block 1): three flickering flames (0x16cc…) at random spots near (−995, −12, −2970.7).
  Kind 70 (blocks 2, 8, 9) removes itself on its first frame in the exe (FUN_00459f80 → FUN_00437090), so nothing.
- Group 3's word files are decoded up front in Stage 3 (the boss asks for them in code, not through the script).

## Not ported yet

- Two players. (Since ported: the second light set — ops 0x14–0x16 and type 0x2b —, op 0x2f, the boss's +700, mode
  1's foam FUN_004086e0 and the water's wake FUN_004084e0. Op 0x1e's DAT_00a3b438 is never read; state 13 is never
  entered; state 14's per-joint sine reads a scratch value that stays 0.)

## Doubts

1. (Answered) The boat's flag 0xe0: DAT_00a397a0 = 0xa396c0 + 0xe0 — event flag 0xe0, as read.
2. (Answered) The boat's flag 0x400000 (set at the burst) is copied into the shot list (`FUN_0040f8c0`, entry +4),
   but nothing reads that copy back (the shot tests FUN_0040ed70 … FUN_00410230 read the object's own flags) — no effect.
3. (Fixed 2026-12-17) A riding zombie's / citizen's angles when they leave the boat: FUN_0040c140 is now ported
   exactly from the disassembly (anglesXZY: FUN_0040be60's x / z from the up vector, then y from the forward vector
   turned back by rotZ(−z) · rotX(−x)) instead of a numerical fit.
4. (Fixed) A rider's jump turn now runs on its take-off frame too, as in the exe: the target in the boat's frame,
   the rider already out of it.
5. (Answered) The creatures' pose order: the exe sets rig order 5 (+0x200) — the port's default order (core/rig.ts
   `order = 5`: rotZ, rotY, rotX), so they are posed as in the exe.
6. Two players are not ported: the creatures take one player (kind 0's hp > 4 skipped, kind 2 at most 4).
7. A debug start at block 2 skips its entry 0, whose flag 0x15 entry 3 waits for — block 2 stalls when started there
   directly (not in play through the route).
8. (Kind 43's burst — and every prop's shot burst, FUN_00459600 / FUN_00459e90 — is now ported: effects.ts
   HitBurst.) Hp 11's collision mesh (record +8) is never registered by its task — nothing to port; hp 10's
   FUN_00454970 passes the largest of its scales to the empty FUN_00403090 — nothing either.
9. (Answered) The boss's mode (DAT_005f1a01, FUN_004035e0) is set for blocks 2 / 0xb / 0xd only (Boss mode: block ≠
   0xf); 15 / 17 keep the global from the block they retry — 11 → 0, 13 → 1, as the port takes them.
10. (Answered) FUN_004041a0: Stage 3 (DAT_00a10c08 == 2) plays @005976ec, other stages @00597708 — as ported.
11. (Fixed 2026-12-17) A head's word box anchor: the last joint record's +0x7c, its sphere centre — the offset
    @004ef874[skeleton][joint − 1] in the joint's frame: (2.15, 0, 0) on the big head (skeleton 0x48), 0 on the small
    ones. The attacking head's shared aim point eases to the head joint's origin.
12. (Answered) The last form's body: each joint's yaw = atan2(dx, dz) · 65536/2π + 0x4000 less the parents' — the
    disassembly's FPATAN (ST1 = dx, ST0 = dz @405ee0) confirms the order. In a lunge joint 1 eases to −0x4000 − a (a
    sixth a frame) but is set to a − 0x4000 on lunge 4 of mode 0, as written.
13. The last form drives the camera through cameraOverride (eye from its camera path, yaw / pitch its own) — the port
    shows it a frame later than the exe, whose fight camera state 6 does nothing that frame.
14. (Answered) The question line's fit FUN_004b0ff0 sets the line's +0x18 / +0x1c, which its caller FUN_004b1030
    overwrites with 1.0 at once — it has no effect. The panel is sprite 0x97b centred at (320, 360) (FUN_00493cb0, z
    31), as drawn.
