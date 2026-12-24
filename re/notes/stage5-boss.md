# Stage 5 boss — type 0x32 (decoded, not yet ported)

Set-up `FUN_00470a20`; task `FUN_0046db80`; states @005b8720[+0x1314] (sub +0x1316). Record extra (+0x1394 →
obj +0x4e5 ptr `pcVar2`): +0 skeleton, +2 the first state, +0x10 a minion's hp, +0x12 its fire period, +0x14 its
scale factor, +0x19 the trail period, +0x1a, +0x1c fade frames, +0x20 fade target, +0x28 speed (state 3), +0x2c / +0x34
(state 2 burst count / period). Motion 0x90; rig order 1; +0x1fc | 0xc; radius @004e5460[skel]; aim height 5. Not in
boss mode: its look angles at the player (FUN_0040bd10) into +0x1324 / +0x1328. Enemies / attackers + 1. The book
`FUN_004253d0(@005b8aa8)` (BossFile record: flag 22, path 230, end 300, page 6494, plates 0xd3 / 0xe1).

Each frame (FUN_0046db80): the bar = hp / max; +0x1390 += 1; the hit (FUN_0046de10); the state; position += velocity
(+0x4c…); its yaw +0x68 = look_angles(pos − player); pose / draw (FUN_00471270: counter and +0x19c + 1 unless
+0x34 & 0x4000); the aim (FUN_00436f00(0)).

Hit (FUN_0046de10, +0x34 & 8): FUN_0046df30 (per player bit: the part +0x190+p → FUN_0046e000: unless +0x34 & 0x100:
hp − 15 (state < 10) or − 20, sound 0x1e16a9, a spark at the part (FUN_00412010(pos, 0x50, 2)); hp < 1 → +0x34 |
0x4000000, +1300 points each (0x514), DAT_00a3e7aa = 0. With 0x100: FUN_00412010(…, 0x35, 1) only). Then: dead
(0x4000000) → +0x1338 = 8, +0x1370 | 2, state 2. hp dropped: +0x1338 = 8; mode +0x131e = 1 (state 8): counter
+0x136c − 1, at 0 → +0x34 | 0x100, saved state = state, state 5; else when hp < max / 10 · @005b875c[phase +0x1368]
→ same, state 5.

States:
- 0 `FUN_00471480`: +0x34 | 0x4000; from camera time 0x1a4 on object path 0x1a2 at the camera time; past 0x256 →
  waits flag 0x16 (DAT_00a396d6), then flag 0x17 → state 1.
- 1 `FUN_0046e1f0`: +0x34 | 0x100, life bar (320, 35), target (580.75, −65, −8832), 0x91 frames; then −0x100, rank
  +0x1322 = get_rank, phase 0, DAT_00818274 = 1 → state @005b8758[0] = 8; DAT_00a3e7aa = 1.
- 2 `FUN_00471570` (death): +0x34 | 0x100, sounds 0xc23a9 / 0x80000000, 60 frames, letterbox 3; motion 0x91 (blend 4);
  from frame 0x1e sound 0x1023a9 and +0x2c frames bursting (every +0x34 frames FUN_004719f0: a spark 0xc8a at a random
  joint 1–15, random angles, scale 1–4, sound 0xb16a9) → state 3.
- 3 `FUN_004716c0`: +0x131e = −1, +0x34 & ~0x4000 | 0x10100, motion 0x90, attackers / enemies − 1, the fight camera
  done; placed (580, −35, −8832.85) and flies to its target at speed +0x28 → state 4.
- 4 `FUN_004718a0`: motion 0x91 (from 0x1e, blend 1) loops; +0x34 | 0x10000, flag 0x18, yaw 0x8000; on object path
  0x1a3 at the camera time until 0xaa; then the flash FUN_00471bf0 (0x825 at its aim point), 120 + 180 frames, flag 0x1e,
  gone.
- 5 `FUN_0046dc50` (flinch): mode 0 / 1 / 3: sound 0x1123a9, motion 0x8a (hp above the phase threshold) or 0x8b;
  +0x34 | 0x40000000; at the motion's end motion 0x8f, mode 0 / 1 → state 8 sub 1, mode 3 → state 10 sub 3; hp below
  the threshold → phase + 1, state @005b8758[phase].
- 6 `FUN_0046e2d0` (mode 0: fly to 4 points around the player @005b8788 (±50, 25, ±50), 25 frames each, trail every
  +0x19; then pick a player (FUN_004712c0) → state 9).
- 7 `FUN_0046e4c0` (throw minions): +0x1364 cycles 0–2 (2 when +0x1330 == 2 → 0): 0 motion 0x84 / 0x8e, two minions
  kind 0; 1 motion 0x8d, kind 1 ×2; 2 motion 0x8c, kinds 0, 0, 1, 1; then motion 0x90; when none left (+0x1354 < 1) →
  state 8 sub 1.
- 8 `FUN_0046e690` (mode 1, words 0 / 600): circles the player through @005b8800 ((0,20,120), (120,20,0), …) in
  @005b8830[rank][0] frames a leg, then waits [1]; [2] legs; FUN_004712c0 → state 9. The box's danger 1 − legs / (n −
  1). Hits count down +0x136c from 1.
- 9 `FUN_0046e9a0` (the dash): +0x34 | 0x10000100; target = the player's view point (z − 28), motion 0x86,
  @005b883c[rank] frames; a minion kind 2; sound 0x4817a9 in the last 30; at the end sound 0xd23a9 and the player hit
  (FUN_004846d0(p, 1, 7)), rank − 3 → state 8 sub 1.
- 10 / 11 `FUN_0046ee90` (the last phase, mode 3): hidden word (0x400), the card 0xdb1 (FUN_00425150 /
  FUN_00425330), to (580, −3, −8677) in 30 frames, the trail; 150 frames; then rising (vy 0.2, motion 0x96, sound
  0xb23a9) and at frame 0xa5 words (0, 200 / 300); throws kind-4 / 5 minions every 15 frames (@005b8990[rank]:
  max alive 10; the first 3 of a throw kind 4, all the others kind 5: +0x132c is reset only at the start of a throw); three typed (DAT_0081827c == 3) → sub 8: words (0, 700), rising again; sub 10:
  the boss open to hits (+0x34 & ~0x100 | 0xe once DAT_0081827c), back in 40 frames, rank + 1, again.

Minions (FUN_004701b0(boss, kind) → task FUN_00470390, states @005b8a98: 0 FUN_0046f7d0 appear at a joint (5 / 8)
or between joints (kind 4: hands +0x6f8 / +0x548) until the boss's motion reaches its throw frame; 1 FUN_0046fba0
fly at the player in @005b8940[rank] frames (spinning), then FUN_00470750 hits (1, 7), rank −3; 2 FUN_0046fd10 (kind
4 / 5: to a random screen point FUN_0046feb0, in @005b8940[rank] (kind 5: ×1.25, half bright), hit only if on screen
FUN_00470020); 3 FUN_00470090 fade out (sound 0x3c16a9). Kind 4 has words (flags 0x38000004, hp 5); typed → state 3,
DAT_0081827c + 1. Model 0xb39 → 0xb6a (+1 a frame), scale grows +0.5 a frame to @00503de8 · 1.6 (×5 for kind 6),
trail copies FUN_00470830 every +0x1338 frames (fading −5 a frame from +0x1324).
