/**
 * The hit on the screen (`FUN_00484530` in the player's hook → `FUN_00487ce0`, drawn by `FUN_00487b90` in the player
 * task): an attack that hits (FUN_004846d0 with hit ≠ 0: DAT_00a14430) starts it unless one is on — DAT_00a115c0 = 1,
 * 0x3c frames, the damage d (DAT_00a14432; its sound @005b9a48[d] not played). Each frame the counter drops; at 0 it is
 * over. While on (render group 0xf): view space T(@00518378[d] + @005183f4[player + players · 2], @0051837c[d], −1.02) ·
 * S(@005183d0[d] (0.02)), model @005b99ec[players + 2d] (one player: d 0 … 9 → 0x96c 0x96b 0x969 0x963 0x96a 0x964
 * 0x968 0x965 0x966 0x962), x offset @005183f4[player + players · 2] (one player 0), alpha 0.5. The pictures (common.bin
 * textures): 0x962 (#116, texture 26) a bite — a ring of teeth marks, the zombies' bite (damage 9); 0x963 (texture 27)
 * three claw slashes; 0x964 / 0x96a (texture 28) one slash (damage 4) … Not ported: the voice at frame 5 (0x11ea9 / 0x1ea9), player 2.
 */
import { identity, invert, mul, scaleLocal, translateLocal, type PeImage } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';

const f32 = Math.fround;

export class HitOverlay implements GameObject {
  private t = 0;
  private damage = 0;
  private items: DrawItem[] = [];

  /** FUN_00487ce0: a hit with damage `d`, unless one is showing. */
  start(d: number) {
    if (this.t > 0) return;
    this.t = 0x3c;
    this.damage = d;
  }

  update(w: World) {
    this.items = [];
    if (this.t <= 0) return;
    if (--this.t === 0) return;
    const pe: PeImage | undefined = w.pe;
    const d = this.damage;
    // FUN_00487ce0 keeps the players in play (DAT_00a3b844 → +0x10): the model @005b99ec[players + 2d], the x offset
    // @005183f4[player + players · 2] — one player: the odd column, offset 0
    const players = Math.max(1, (w.players ?? []).filter((p) => (p.state ?? 'playing') !== 'over').length);
    const model = pe && d >= 0 && d <= 10 ? pe.i32(0x005b99ec + (players + d * 2) * 4) : 0;
    if (model <= 0 || model >= 0x2446) return;
    const x = f32(pe!.f32(0x00518378 + d * 8) + pe!.f32(0x005183f4 + (0 + players * 2) * 4)), y = pe!.f32(0x0051837c + d * 8), s = pe!.f32(0x005183d0 + d * 4);
    const local = scaleLocal(translateLocal(identity(), x, y, f32(-1.02)), s, s, s);
    this.items.push({ model, world: mul(local, invert(w.view)), alpha: 0.5, group: 0xf });
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
