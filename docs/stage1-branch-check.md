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
