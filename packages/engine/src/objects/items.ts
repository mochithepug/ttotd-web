/**
 * Items released by breakable props (re/notes/overview.md "Breakable props and items").
 *
 * A breakable that holds an item (its record's skeleton byte, obj +0x1a0 / +0x19a) shares a counter with every
 * box of the same item (DAT_00a39560[item]: 1, or rand % angle x + 1 when the record's angle x is above 1). Each
 * box broken counts it down; at 0 the item comes out (`FUN_00458220`):
 *   - the rank is remembered (DAT_00a3bac8 = DAT_00a3b856) and `FUN_00454b50(item)` applies the item:
 *       5 → flags | 2 (big heads: zombies draw node 2 ×2), 6 → | 4 (the next word set-up of group 0 uses the
 *       bonus lists ZE05, once), 7 / 8 / 9 → rank −2 / −4 / −6, 10 → +2 (each for two fights: timer += 2),
 *       11 → | 8 (word set-ups of group 0 use ZE03, for two fights), 12 → | 0x10 (nothing reads it), 13 → | 0x20 (no
 *       gunshots, core/frame.ts), 14 / 15 → | 0x40 / 0x80 (the two heroes as others in the cut scenes, `heroSwap`),
 *       0x11–0x15 → the player's four slots (Original mode: objects/item-slots.ts);
 *   - item 1 → a life (`FUN_00463ad0` → task `FUN_00463bf0`: FUN_00484aa0 — +1 up to 5, else score), other items
 *     → `FUN_00463de0` → task `FUN_00463eb0` (score from @005b6dba / @005b6ec0[item]: 3 → +50, 4 → +100 — score
 *     not ported); both are collected at once (they start with flag 8) and show for 0x31 frames: the item model
 *     (@005b6db8[item]: model, scale, y offset) for 25 frames (then fading — alpha not drawn here) and the
 *     pickup sparkle, models 0x11b3 + frame (player 1);
 *   - the rank is clamped to 0–15.
 * Random items (16, `FUN_004674c0`): from @005b80b4[stage][angle x] (three items) with weights by the lowest
 * lives of the players in play: 0–1 lives 70/20/10, 2 → 50/30/20, 3 → 30/40/30, 4 → 20/30/50, 5 → 10/20/70.
 * The timer (DAT_00a3bac4) counts down when an enemy wait ends with none left (`FUN_004b29d0` → `FUN_0040b2d0`):
 * at 0 the rank goes back to the saved one and flags & 0xe6.
 * Not ported: sounds, statistics (FUN_004581a0), score, the
 * item-4 / stage-4 draw variant (FUN_00454860), game modes other than 0 (mode 1's hidden items, sub-type 11).
 */
import { addLife, addPoints, statsOf } from '../core/stats.ts';
import { identity, rotateXLocal, rotateYLocal, scaleLocal, transformPoint, translateLocal, type PeImage } from '@ttotd/formats';
import type { ShotTarget } from '../core/shot.ts';
import { toAngle } from '../core/angles.ts';
import type { DrawItem, GameObject, ItemMessage, ItemState, World } from '../core/object.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

export function itemState(w: World): ItemState {
  return (w.items ??= { flags: 0, timer: 0, savedRank: 0, counts: new Int8Array(32), collected: [0, 0, 0, 0], used: 0, usedLeft: 0 });
}

/** FUN_004674c0: a random item for record angle x `a` (from the stage's table, weighted by lives). */
export function randomItem(w: World, pe: PeImage, stage: number, a: number): number {
  const table = pe.u32(pe.u32(0x005b80b4 + stage * 4) + a * 4);
  let low = 5;
  for (const p of w.players ?? []) if ((p.state ?? 'playing') === 'playing' && p.lives < low) low = p.lives;
  const weights = low === 0 ? 0x005b80cc : low < 5 ? 0x005b80c9 + low * 3 : 0x005b80d8;
  const r = w.rand() % 100;
  let k = a & 0xff, sum = 0;
  for (let i = 0; i < 3; i++) {
    sum += pe.u8(weights + i);
    if (r < sum) {
      k = i;
      break;
    }
  }
  const item = (pe.u8(table + ((k << 24) >> 24)) << 24) >> 24;
  return item < 1 || item > 20 ? 1 : item;
}

/** The box's counter set-up (FUN_00456070 / FUN_00454d30 case 0x22): returns the item group (+0x19a). */
export function setUpItem(w: World, pe: PeImage, item: number, angleX: number, stage = Math.max(0, Math.min(5, (w.stage ?? 1) - 1))): number {
  const s = itemState(w);
  if (item === 16) {
    const it = randomItem(w, pe, stage, angleX);
    s.counts[it] = 1;
    return it;
  }
  if (item > 0) s.counts[item] = angleX > 1 ? (w.rand() % angleX) + 1 : 1;
  return item;
}

/** A broken box of item group `group`: counts down, and at 0 releases the item at `pos`. */
/** True when the group's item came out (its counter reached 0). */
export function boxBroken(w: World, pe: PeImage, group: number, pos: Vec3, lifetime: LifeTime, hitFlags = 2): boolean {
  if (group <= 0) return false;
  const s = itemState(w);
  if (--s.counts[group]! !== 0) return false;
  release(w, pe, group, pos, lifetime, hitFlags);
  return true;
}

/**
 * FUN_00463bf0 / FUN_00463eb0: whose item it is, from the box's hit bits (+0x34, passed on to the item): 2 player 1,
 * 4 player 2, both → one of them at random; none → player 1.
 */
export function itemPlayer(w: World, hitFlags: number): number {
  const a = hitFlags & 2, b = hitFlags & 4;
  if (a && b) return w.rand() & 1;
  return b ? 1 : 0;
}

/** FUN_00458220. */
function release(w: World, pe: PeImage, item: number, pos: Vec3, lifetime: LifeTime, hitFlags = 2) {
  const s = itemState(w);
  const deck = w.words;
  s.savedRank = deck?.rank ?? 0;
  applyItem(w, item);
  if (item === 1) w.addObject?.(new LifeUp(w, pos, lifetime, hitFlags));
  else {
    w.addObject?.(new ItemPickup(pe, item, pos, lifetime, hitFlags));
    w.itemMessages?.push(item); // FUN_0040b0b0: the item's message (mode 5 has none)
  }
  if (deck) deck.rank = Math.max(0, Math.min(15, deck.rank));
}

/**
 * The challenge's clear bonus (FUN_004973a0 at its frame 0x3c): `FUN_00467570` picks an item as FUN_004674c0 does but
 * from @005b8010 with the weights @005b80dc (0 lives) / @005b80d9 + 3·lives / @005b80e8 (5); `FUN_00454a90` saves the
 * rank, applies it (item 1: a life for each player in play; 2–4: score, not ported), the HUD message (not drawn),
 * and clamps the rank.
 */
export function challengeBonus(w: World, pe: PeImage): number {
  let low = 5;
  for (const p of w.players ?? []) if ((p.state ?? 'playing') === 'playing' && p.lives < low) low = p.lives;
  const weights = low === 0 ? 0x005b80dc : low < 5 ? 0x005b80d9 + low * 3 : 0x005b80e8;
  const r = w.rand() % 100;
  let k = -1, sum = 0;
  for (let i = 0; i < 3; i++) {
    sum += pe.u8(weights + i);
    if (r < sum) {
      k = i;
      break;
    }
  }
  let item = k < 0 ? 1 : (pe.u8(0x005b8010 + k) << 24) >> 24;
  if (item < 1 || item > 20) item = 1;
  const s = itemState(w), deck = w.words;
  s.savedRank = deck?.rank ?? 0;
  applyItem(w, item);
  if (item === 1) (w.players ?? []).forEach((p, i) => (p.state ?? 'playing') === 'playing' && addLife(w, i)); // FUN_00484aa0
  w.itemMessages?.push(item, -160); // FUN_0040b1d0: its message, 160 higher
  if (deck) deck.rank = Math.max(0, Math.min(15, deck.rank));
  return item;
}

/** FUN_00454b50. */
function applyItem(w: World, item: number) {
  const s = itemState(w);
  const deck = w.words;
  const rank = (d: number) => {
    if (deck) deck.rank += d;
    s.timer += 2;
  };
  switch (item) {
    case 5: s.flags |= 2; break;
    case 6: s.flags |= 4; break;
    case 7: rank(-2); break;
    case 8: rank(-4); break;
    case 9: rank(-6); break;
    case 10: rank(2); break;
    case 11: s.timer += 2; s.flags |= 8; break;
    case 12: s.flags |= 0x10; break;
    case 13: s.flags |= 0x20; break; // (FUN_004119c0(1) clears DAT_005fa150 whatever it is given)
    case 14: s.flags = (s.flags & ~0x80) | 0x40; break;
    case 15: s.flags = (s.flags & ~0x40) | 0x80; break;
    case 0x11: case 0x12: case 0x13: case 0x14: case 0x15:
      // the first free slot; none: the oldest goes
      if (s.collected.includes(0)) s.collected[s.collected.indexOf(0)] = item;
      else s.collected = [...s.collected.slice(1), item];
      break;
  }
}

/**
 * Items 14 / 15 (FUN_004782e0, FUN_004796a0 → FUN_004795f0): the heroes of the cut scenes (skeletons 0x39 / 0x3a) are
 * others — 7 / 8 or 0x34 / 0x21 — each with a body model of its own at joint 1; 0x21 also with the part list @005b8fb8.
 */
export function heroSwap(w: World, skeleton: number): { skeleton: number; body?: number; parts?: number } {
  const f = (w.items?.flags ?? 0) & 0xc0, k = skeleton - 0x39;
  if (!f || (k !== 0 && k !== 1)) return { skeleton };
  if (f & 0x40) return k === 0 ? { skeleton: 7, body: 0x1cfb } : { skeleton: 8, body: 0x1cfc };
  return k === 0 ? { skeleton: 0x34, body: 0x1ba2 } : { skeleton: 0x21, body: 0x1ba1, parts: 0x005b8fb8 };
}

/** FUN_0040b2d0: an enemy wait ended with none left — the item timer ticks. */
export function itemTimerTick(w: World) {
  const s = itemState(w);
  if (s.timer === 0 || --s.timer !== 0) return;
  if (w.words && w.words.rank !== s.savedRank) w.words.rank = s.savedRank;
  s.flags &= 0xe6;
}

/**
 * FUN_004b1510's item branch for an event word set-up (group, budget): flag 8 → group 5 (−2); flag 4 → group 7
 * (−2) once (flag 0x100; while it is set further group-0 set-ups are skipped). Undefined = skip the set-up.
 */
export function itemWordSetup(w: World, group: number, budget: number): [number, number] | undefined {
  const s = w.items;
  if (!s) return [group, budget];
  if (s.flags & 8 && group === 0) [group, budget] = [5, -2];
  if (s.flags & 4 && group === 0) {
    if (s.flags & 0x100) return undefined;
    s.flags |= 0x100;
    [group, budget] = [7, -2];
  }
  return [group, budget];
}

/** A prop's lifetime in script changes (FUN_00454a20: obj +0x11c, +0x19c, +0x19d). */
export interface LifeTime {
  hp: number;
  scene: number;
  count: number;
}

/** FUN_00454a20: true once the scene counter has changed more than `hp` times. */
export function outlived(w: World, l: LifeTime): boolean {
  const scene = w.scene ?? 0;
  if (scene === l.scene) return false;
  l.count = ((l.count + 1) << 24) >> 24;
  l.scene = scene;
  return l.hp < l.count;
}

/** Pickup sparkle of player 1 (models 0x11b3 + frame − 1; player 2's 0x11e5 not used). */
const SPARKLE = 0x11b3;

/** FUN_00463ad0 / task FUN_00463bf0: a life. */
class LifeUp implements GameObject {
  dead?: boolean;
  flags = 0x80000009;
  private t = 0;
  private readonly pos: Vec3;
  private readonly yaw: number;
  private readonly life: LifeTime;
  private items: DrawItem[] = [];

  private readonly hitFlags: number;

  constructor(w: World, pos: Vec3, lifetime: LifeTime, hitFlags = 2) {
    this.hitFlags = hitFlags;
    this.pos = [pos[0], f32(pos[1] + 1), pos[2]];
    // faces the player (atan2 of the offset from the eye, + 0x8000)
    this.yaw = (toAngle(Math.atan2(pos[0] - w.eye[0], pos[2] - w.eye[2])) + 0x8000) & 0xffff;
    this.life = { ...lifetime };
  }

  update(w: World) {
    if (outlived(w, this.life)) {
      this.dead = true;
      return;
    }
    if (this.t === 0) {
      // collected at once (flag 8): FUN_00484aa0 — a life up to DAT_00a11340 = 5 (else +150 points)
      const p = itemPlayer(w, this.hitFlags);
      addLife(w, p);
      // FUN_0040b270: player 1 flags 2 → sprite 0xbe9 at (176, 362), player 2 flags 4 → 0xbea at (464, 362)
      w.itemMessages?.push(1, 0, p === 0 ? 0xbe9 : 0xbea);
      this.t = 1;
    }
    if (this.t > 0 && ++this.t > 0x31) {
      this.dead = true;
      return;
    }
    const [x, y, z] = this.pos;
    this.items = [{ model: SPARKLE - 1 + this.t, world: rotateYLocal(translateLocal(identity(), x, y, z), this.yaw) }];
  }

  /** FUN_0040f8c0: (x, y + 3, z), radius 4. */
  shotTargets(w: World): ShotTarget[] {
    return this.dead ? [] : [{ view: transformPoint(w.view, [this.pos[0], f32(this.pos[1] + 3), this.pos[2]]) as Vec3, radius: 4, obj: this }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** FUN_00463de0 / task FUN_00463eb0: any other item. */
/**
 * The item messages (`FUN_0040b0b0` / `FUN_0040b1d0` / `FUN_0040b270` → tasks `FUN_0040b110` / `FUN_0040b220`): each
 * takes a ticket (DAT_005f1bed) and waits for its turn (DAT_005f1bee); shown for t = 0…0x78, then the next. Drawn by
 * `FUN_0040af60` (web game.ts): the window sprite @00597a7c[item] centred at (320, 362 + y) and over it the item's model
 * @00597ad4[item] at view (−(x + bx) / P, −(y + by) / P, −1), rotY(364·t − 21840), scale s · 0.03 ({bx, by, s}
 * @00597b30[item]), white light.
 */
export class ItemMessages implements GameObject {
  private queue: ItemMessage[] = [];

  push(item: number, y = 0, extra?: number) {
    this.queue.push(extra === undefined ? { item, t: 0, y } : { item, t: 0, y, extra });
  }

  update(w: World) {
    const m = this.queue[0];
    w.itemMessage = m ? { ...m } : undefined;
    if (m && ++m.t > 0x78) this.queue.shift();
  }

  draw(): DrawItem[] {
    return [];
  }
}

class ItemPickup implements GameObject {
  dead?: boolean;
  flags = 0x80000009;
  private t = 0;
  private readonly item: number;
  private readonly pos: Vec3;
  private readonly model: number;
  private readonly scale: number;
  private readonly yOffset: number;
  private readonly life: LifeTime;
  private readonly points: number;
  private items: DrawItem[] = [];

  private readonly hitFlags: number;

  constructor(pe: PeImage, item: number, pos: Vec3, lifetime: LifeTime, hitFlags = 2) {
    this.hitFlags = hitFlags;
    const e = 0x005b6db8 + item * 12;
    this.item = item;
    this.points = pe.u8(0x005b6ec0 + item);
    this.model = pe.u16(e);
    this.scale = pe.f32(e + 4);
    this.yOffset = pe.f32(e + 8);
    this.pos = [pos[0], f32(this.yOffset + pos[1]), pos[2]];
    this.life = { ...lifetime };
  }

  update(w: World) {
    if (outlived(w, this.life)) {
      this.dead = true;
      return;
    }
    // collected at once (flag 8): its points @005b6ec0[item] (3 → 50, 4 → 100) to the shooter (FUN_00484c40)
    if (this.t === 0) {
      w.sound?.(0x3616a9); // ITEM_22
      addPoints(statsOf(w, itemPlayer(w, this.hitFlags)), this.points);
      this.t = 1;
    }
    if (this.t > 0 && ++this.t > 0x31) {
      this.dead = true;
      return;
    }
    const [x, y, z] = this.pos, s = this.scale;
    this.items = [];
    let m = translateLocal(identity(), x, y, z); // rotY(+0x1d8): never set for these (0)
    if (this.item === 3) m = rotateXLocal(m, 0x4000); // FUN_004c2270
    // the model for 25 frames, then fading out (FUN_00488360: alpha 1 − t · 0.02)
    if (this.t < 0x19) this.items.push({ model: this.model, world: scaleLocal(m, s, s, s) });
    else this.items.push({ model: this.model, world: scaleLocal(m, s, s, s), alpha: f32(1 - f32(this.t * f32(0.02))) });
    this.items.push({ model: SPARKLE - 1 + this.t, world: translateLocal(identity(), x, f32(y - 2.5), z) });
  }

  /** FUN_0040f8c0: its position, radius 3. */
  shotTargets(w: World): ShotTarget[] {
    return this.dead ? [] : [{ view: transformPoint(w.view, this.pos) as Vec3, radius: 3, obj: this }];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
