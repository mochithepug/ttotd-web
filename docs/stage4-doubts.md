# Stage 4 — port notes and doubts

## Ported

- **Type 0x26 hp 3** (block 12, objects/t26-boat.ts `PathModel26`): model 0x190f on object paths 0x195 / 0x196 by camera
  path.
- **Placed props**: kind 56 (the hanging prop with a word — flag 0xe when typed, its 0x1110 falls; swings at flag 5),
  kinds 74 / 75 (one frame: flags 0x13 / 0x14). Kinds 70 / 76 end on their first frame, 78 only loads a model.
- **Door hp 15** in every stage is a breakable box (FUN_004651b0 → FUN_004590c0, objects/t41-breakable.ts
  `createDoorBox`), none in Stage 2 block 0x15, Stage 3 blocks 1 / 4 / 8, Stage 6 block 1.
- **The lift** (type 0x13 sub 8 variants 2 / 9): on object path 0x197, its two doors opening.
- **The boss** (type 0x19, objects/t19-boss4.ts): the intro on the lift (kinds 0 / 1; retries 2 / 3 standing), its
  book @005b9ec0 / @005b9f00, the four-box word chain (group 6: four phrases a file), the arena loop on camera
  paths 0xdb / 0xdc (the camera and the player move with it), the chase and swipe when a box's timer runs out,
  flinch / knock-back on a finished chain (−34% hp), the death (flag 0x20), +900 points, footstep shakes, its lamps.
- Group 6's word files are decoded up front in Stage 4.

## Not ported yet

- The boss's states reached only by the gun game or not at all in the typing flow (5, 6, 8–0xc, 0xe, 0xf, 0x11–0x13,
  0x17), the gun game's part hits. (Since ported: the second light set, op 0x12, op 0x47, prop 73, the face by damage;
  the arena walls FUN_0048c970 act only with a state flag 0x20 nothing sets.)

## Doubts

1. In the arena loop the exe pins the phase byte at 8 / 0x11 (FUN_0048d090), so the hp thresholds start no further
   camera scenes after the first — ported as read.
2. The chain's timer takes the value of the first slot that is typable (FUN_0048c140 scans from slot 0, which stays
   typable after it is typed) — ported as read.
3. The knock-back's velocity: y = sin(pitch) · 0.3 − 2 (downwards) as decoded; the pitch / yaw from the player to the
   boss through look_angles.
4. A box shown by flag 0x200 now shows with hp 0 in every mode (FUN_004ae960 shows any box holding a word).
