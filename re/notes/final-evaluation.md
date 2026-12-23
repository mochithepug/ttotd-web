# The final evaluation (after the ending) — decoding in progress

Flow: the ending (mode 7, `FUN_0041ea20`) loads endevtbl.bin but starts no event script — `FUN_0044e780` is called only by
the normal stages (`FUN_00451f60`) and the attract demo (`FUN_00401110`) — and runs the staff roll instead (`FUN_0041ed00`,
packages/engine/src/objects/staff-roll.ts); when that ends (DAT_00a39678) on screen 6 with
DAT_00a3e760 < 2 (Arcade / Original) → mode 0xb `FUN_0047e450` (set-up) → mode 0xc `FUN_0047ea30` (each frame) → at its
end mode 0xd (the ranking name entry, when FUN_00484b80(p) ≠ −1, DAT_00a10c08 = 0xb, no pause menu DAT_009e63a0 and
not DAT_00a3c1e4) else FUN_00472240(7).

## The record (DAT_00818a68 + p · 0x48, per joined player: player block +0x14c ≠ 0)
- +0 (DAT_00a3e760 ≠ 0), +1 p, +2 the speed number s = FUN_0040a990(p) (0…999: FUN_0040a8f0 → ftol of
  block +0x158 / +0x15c, FUN_0040a930's ratio; those two sum each stage's DAT_005f1be4 / bdc at FUN_0040a8b0).
- +3…+7 five grades 0 (best) … 4; each then + 3 / + 2 / + 1 when block +0x150 (the run's ranked words) < 5 / < 10 /
  < 15, at most 4. Block run totals, added at each stage end by FUN_00484f40 (FUN_00493510 after the results, or on a
  game over): +0x150 += counts[0] (+0x136), +0x160 += keys (+0x142), +0x164 += correct keys (+0x144), +0x158 / +0x15c
  += the stage's speed counters DAT_005f1be4 / bdc (FUN_0040aa90 per finished word longer than one letter, rank not
  5: frames to type it, letters − 1).
  - A (+3): (FUN_0040a9d0(s) >> 4) − 1 (if > 0); s = clamp(trunc(trunc(keys / (frames · 2.7778e-5) / 4.7) · 0.022222),
    0, 999) over the run totals +0x15c / +0x158 (FUN_0040a880 / FUN_0040a990). FUN_0040a9d0: s > 26 → 0, > 24 → 0x11, > 22 → 0x10, > 20 → 0x12,
    > 18 → 0x21, > 16 → 0x20, > 14 → 0x22, > 12 → 0x31, > 10 → 0x30, > 8 → 0x32, > 6 → 0x41, 6 → 0x40, 5 → 0x42,
    4 → 0x51, 3 → 0x50, else 0x52 (the low nibble a +/−/plain mark).
  - B (+4): block +0x164 · 100 / +0x160 (0 → 4): ≥ 98 → 0, ≥ 95 → 1, ≥ 90 → 2, ≥ 80 → 3, else 4.
  - C (+5): block +0x16c / +0x170 (frames from a word's appearance to its first key, FUN_00484fb0 / FUN_00484fe0;
    count 0 → 4): < 61 → 0, < 91 → 1, < 121 → 2, ≤ 150 → 3, else 4; + 1 when cleared chapters · 2 ≤ block +0x174 (u16).
  - D (+6): civilians saved · 100 / seen (DAT_00a3e7ac / DAT_00a110b8); block +0x176 ≠ 0 → trunc(that + (+0x178 · 100 /
    +0x176) · @004e51dc) (+0x176 / +0x178 (u16): words with word flag 0x400000 — scenery — shown, FUN_004b1cd0 /
    FUN_004b1ef0, and typed, FUN_004b32f0);
    block +0x17a ≠ 0 → + (+0x17a) · −5 / max(1, cleared); ≥ 120 → 0, ≥ 100 → 1, ≥ 70 → 2, ≥ 50 → 3, else 4.
  - E (+7): block +0x180 · 100 / +0x17c (0 → 4): ≥ 91 → 0, ≥ 81 → 1, ≥ 61 → 2, ≥ 41 → 3, else 4. (FUN_004850e0(p, rank
    0…4, from FUN_0040aa90 for words without flag 0x8000000): +0x17c += d · 5, +0x180 += d · (@00518214[rank] {4, 3, 2,
    1, 1} + 1 when block +0x14e = 0 — no miss); d = block +0x14d, the word's difficulty (FUN_00485030 at its finish:
    2 a digit, at most 4, plus @00518204 for the characters @005181f4 \.,?!_%[]'QWPZXV {2, 2, 2, 3, 3, 3, 3, 2, 2, 3,
    1, 1, 1, 1, 1, 1}).)
  - Hits (FUN_004846d0): +0x154 + 1; +0x174 + 1 when the hitting object has word flag 0x10 (0x30 Korean); +0x17a + 1
    when it is not the player's target.
- +8 the name (5), +0x14 the total, +0x18 the six chapters (8 bytes each, copied from block +0x184; byte 0: 1 cleared,
  2 …).
- The total: DAT_00818afc = 0 (neither block +0x1b4 nor player 2's is 1): the two best chapter values (ftol of each
  chapter i: trunc(@00508438[i] {10, 13, 18, 22, 28, 35} · 0.1 · v · 500), v = the entry's u16 (status 1) or
  FUN_00484ed0(p) (status 2), else 0; argmax (ties → the later), then the best other) summed with 0, × 1.2 with two or
  more chapters cleared, + 2000000 once with DAT_00839ca4; else FUN_00484ed0(p) · 500. Then for each grade i < 5:
  × @00508448[i] {15, 13, 11, 10, 10} · 0.1 · @00508440[grade] {20, 15, 10, 8, 6} · 0.1. × 0.0001: below 100 → 100,
  from 1e8 → 99999999, else trunc.
- Chapter entries (FUN_00493510 after each stage's results, per joined player): +0x184 + 8·stage: status 1
  (DAT_00819120, set by FUN_00492880), +1 DAT_00819110[p] (the results' place?), +2 u16 the result value
  (DAT_0087b96c), +4 float (FUN_00492880's fVar6); a game over at a stage: status 2.

## Each frame (FUN_0047ea30)
The book @005e9be8 through FUN_00498610 (objects/book.ts) at pos = counter · @004dd598 + page; page 0 → 1 → 2 (or 3
with two players / VS) every 60 frames with sounds 0x36a9 / 0x136a9 / 0x236a9, held 36000 frames (a key ends it); one
player: the card FUN_004a2860(pos, …, record); two: FUN_004a2a10. On page 2 with one player (Arcade, not VS) and a
place in ranking table 4 (FUN_004a1de0(4, 0, record) ≠ −1): the name entry (FUN_00498be0 / FUN_00498c30), then
FUN_004a1e50(4, 0, place, record). Page 3 → sound 0x336a9, the end.

## The card (FUN_004a2860(pos, …, flags, record, place))
Flags | 1 (record +0 = 0) or 2; place = −1 → | 0x10 / 0x40 by record +1, else with a total | 0x20 / 0x80. FUN_00498610
(the book, @005e9be8). With a place: layout @005e8a78 (0xe29 sprite) — the place + 1 (element 1, table @005db200), its
suffix (element 2: place + 10 below 3, else 13), the name (element 3, FUN_004a3210, 5 characters), FUN_00495e30(1, 7).
With a total: FUN_004a3450(record +1 + 2, …), layout @005d6860: FUN_004a3570(record, 0x54), FUN_004a38b0(record), and
per chapter (6, every 0xe elements): status 0 → layout @005d6f30's element 0x11 + i, 1 → FUN_004a37d0, 2 → @005d6bc8.
Not read yet: FUN_004a3210 / FUN_004a3450 / FUN_004a3570 / FUN_004a37d0 / FUN_004a38b0, FUN_004a2a10 (two players),
FUN_004a2590 (the Rankings screen 0x11), the chapter entries' writers (FUN_00483970, FUN_00451cc0 set status 2 on a
game over), block +0x150 / +0x174 / +0x176 / +0x17a writers (FUN_00483e50, FUN_004846d0, FUN_004b1cd0 / FUN_004b1ef0).

## Ranking table 4 (FUN_004a1de0 / FUN_004a1e50 with 4)
Eight records of 0x48 bytes @00a3d2c8 (the evaluation record above, total at +0x14), best first: a record's place is
the first whose total is below its total (else −1 — no entry); FUN_004a1e50 moves the rest down and copies it in.

## Port plan (in progress)
1. Run statistics per player (engine core/stats.ts RunStats): the block fields above, fed by the word boxes (speed
   counters and FUN_004850e0 at the rank popup, the miss flag +0x14e, scenery words 0x400000 shown / typed, the
   reaction timer FUN_00484fb0 / FUN_00484fe0), hitPlayer (+0x154 / +0x174 / +0x17a) and the stage end (FUN_00493510:
   roll-up FUN_00484f40 and the chapter entry; a game over: status 2).
2. The run's statistics kept across Arcade's chapters (web game.ts, with the lives).
3. objects/final-evaluation.ts: FUN_0047e450's record and FUN_0047ea30's book (@005e9be8 via objects/book.ts and
   LayoutPainter: FUN_004a2860's card — layouts @005e8a78 / @005d6860 / @005d6f30 / @005d6bc8, FUN_004a3450 /
   FUN_004a3570 / FUN_004a37d0 / FUN_004a38b0), the name entry into table 4; then the title.
4. The table kept in local storage; the Rankings screen (mode select 6 → screen 0x11: FUN_0047e240 / FUN_0047e310 /
   FUN_004a2590).
