/**
 * Type 0x1b — Drill mode's Reflex 2 "Peek-a-boo" (block 0x11): one round of zombies and citizens (`FUN_004ab2e0`, then
 * `FUN_004ab500` a frame).
 *
 * Set-up: none once the drill has failed (DAT_00a11130 1 / 2). The record's extra data (+0x24) is a table {n, n + 1
 * list pointers}; one list is taken (rand % (n + 1), the first with n 0), each list the zombie records (spawned as
 * FUN_00420050 does, −1 ends them) and then the citizen records (FUN_00420240, −1 ends them). Their places are then
 * shuffled: each swaps its position with a random one of them. By the round (DAT_00839558, the rounds done) a pause
 * (DAT_0087b884: 240 / 200 / 180 / 160 / 140 / 140 / 120 by 4 / 8 / 16 / 24 / 36 / 48; a few rounds of each eight +60
 * … +10) and a word budget (50 / 100 / 100 / 100 / 200 / 200 / 300, FUN_004b1510(−1, …)).
 * Each frame, until the camera's time reaches the record's hp: the script's wait (DAT_00a3b2c4 — 600 frames in every
 * round) is cut to the pause, so a round lasts 4 seconds at first and 2 in the end (the boxes' danger it also sets is
 * worked out again by the boxes themselves); then the round is counted (DAT_00839558 + 1) and,
 * with an attacker left (DAT_00a3ba4a), the drill fails (DAT_00a11130 = 1). Gone then, or once the drill has failed.
 */
import type { SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

export class PeekSpawner implements GameObject {
  dead?: boolean;
  private readonly limit: number;
  /** The record's extra data (+0x24): {n, list pointers…}. */
  private readonly table: DataView;
  private started = false;
  /** DAT_0087b884: the longest the script may wait in this round. */
  private pause = 0xf0;

  constructor(rec: SpawnRecord) {
    this.limit = rec.hp;
    const t = rec.tail ?? new Uint8Array(8);
    this.table = new DataView(t.buffer, t.byteOffset, t.byteLength);
  }

  update(w: World) {
    if (!this.started) {
      this.started = true;
      if (w.drillFail === 1 || w.drillFail === 2) {
        this.dead = true;
        return;
      }
      this.setUp(w);
    }
    if (w.drillFail === 1 || w.drillFail === 2) {
      this.dead = true;
      return;
    }
    if (w.camTime < this.limit) {
      const left = w.script?.waitLeft();
      if (left !== undefined && this.pause < left) w.script!.setWaitLeft(this.pause);
      return;
    }
    w.drillKills = (w.drillKills ?? 0) + 1;
    if (w.attackers > 0) w.drillFail = 1;
    this.dead = true;
  }

  /** FUN_004ab2e0. */
  private setUp(w: World) {
    const word = (p: number) => w.eventWord?.(p);
    const n = this.table.byteLength >= 4 ? this.table.getInt32(0, true) : 0;
    const pick = n !== 0 ? w.rand() % (n + 1) : 0;
    const at = 4 + pick * 4;
    let p = at + 4 <= this.table.byteLength ? this.table.getUint32(at, true) : 0;
    const spawned: { place?: { pos: number[] } }[] = [];
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < 32; k++) {
        const r = word(p);
        p += 4;
        if (r === undefined || r === -1) break;
        const rec = w.recordAt?.(r >>> 0);
        const o = rec && w.spawn?.(rec);
        if (o) spawned.push(o as { place?: { pos: number[] } });
      }
    }
    const k = spawned.length;
    for (const a of spawned) {
      const b = spawned[w.rand() % k]!;
      if (!a.place || !b.place) continue;
      const t = [...a.place.pos];
      a.place.pos = [...b.place.pos];
      b.place.pos = t;
    }
    const r = w.drillKills ?? 0;
    const budget = r < 4 ? 0x32 : r < 0x18 ? 100 : r < 0x30 ? 200 : 300;
    this.pause = r < 4 ? 0xf0 : r < 8 ? 200 : r < 0x10 ? 0xb4 : r < 0x18 ? 0xa0 : r < 0x30 ? 0x8c : 0x78;
    const k8 = r & 7;
    if (k8 === 2 || (k8 === 4 && pick === 0) || (k8 === 6 && pick === 1) || (k8 === 7 && pick === 1)) this.pause += r < 0x18 ? 0x3c : r < 0x24 ? 0x28 : r < 0x30 ? 0x14 : 10;
    w.words?.setup(0, budget, true);
  }

  draw(): DrawItem[] {
    return [];
  }
}
