/**
 * Types 0x64 / 0x65 — route setters for the event script's branches (DAT_00a3b264), one frame each.
 *   0x64 `FUN_00423e50` by record hp: 0 → 1 when every civilian that appeared was saved (DAT_00a3e7ac == DAT_00a110b8),
 *        else 0; 1 → 1; 2 → 1 when the player's count DAT_00a143cc (FUN_00484b00(p, 1)) is at most 99999 — always.
 *   0x65 `FUN_00423ee0` → by DAT_00839ca0 (the low bytes of the finished words' values this stage): below 3 → 1, 3–4 → 2,
 *        5 and more → 0.
 */
import type { SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

export class RouteSetter implements GameObject {
  dead?: boolean;
  private readonly type: number;
  private readonly mode: number;
  constructor(rec: SpawnRecord) {
    this.type = rec.type;
    this.mode = rec.hp;
  }
  update(w: World) {
    let r = 0;
    if (this.type === 0x64) {
      if (this.mode === 0) r = (w.civiliansSaved ?? 0) === (w.civiliansSeen ?? 0) ? 1 : 0;
      else if (this.mode === 1) r = 1;
      // DAT_00a143cc (FUN_00484b00(p, 1)'s count) — never above 99999 in play
      else if (this.mode === 2) r = 1;
    } else {
      const n = w.wordValueSum ?? 0;
      r = n < 5 ? (n > 2 ? 2 : 1) : 0;
    }
    if (this.type !== 0x64 || this.mode <= 2) w.route?.(r);
    this.dead = true;
  }
  draw(): DrawItem[] {
    return [];
  }
}
