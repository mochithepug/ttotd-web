# Stage 3 — doubts to check in the combined playtest

Stage 3: `evt/st3evtbl.bin` (18 blocks), cameras `cp_st3` / `op_st3`. Dev start: `?dev&play=game&stage=3[&block=N]`.

## Ported

- **The boat** (type 0x26 hp 2, `FUN_00485970`, objects/t26-boat.ts): model 0x1aeb on the object path the camera path
  picks (0x8c … 0x97, 0x112 … 0x114), 2 higher, at the camera time; turned to face away from the camera between fixed
  camera times; its collision mesh registered; gone with flag 0xe0.

## Not ported yet

- Types 0x18 (block 0), 0x45 (blocks 11–17), 0x46 (blocks 2, 4); placed prop kinds 31, 36, 43, 59; door variants
  (type 0x44 hp 9, 10, 11, 15).

## Doubts

1. The boat's flag 0xe0 (DAT_00a397a0) read as the event flag array's entry 0xe0, as flag 0xf0 is DAT_00a397b0.
