/**
 * Drill mode's "Typing Speed 2" (block 9): the Stage 1 boss's body standing in place, type 0x23 kind 2 (`FUN_00489e30`
 * → behaviours @005b9e0c: 0 `FUN_0048b0d0`, 1 `FUN_0048b230`; 2 / 3 the collapse and lying of kind 0).
 *
 * Set-up (`FUN_00489e30`): skeleton 0x44, motion 0x3b8, enemies + 1 and fighters + 1; variant +0x1324 = 0.
 * Behaviour 0: at (35, 23, −1839) facing yaw 0x4000; frozen until the drill's GO (flag 0xf1, DAT_00a397b1), then the
 * rank 2, the level clamp (`FUN_004b3d50(1500, 100)`), words at budget 100 (`FUN_004b1510(−1, 100)`), its box (word flags
 * 0x30004402: hidden 0x400 until behaviour 1), motion 953 (@00518ab0[v]); at its end 958 (@00518aa4) from frame 175
 * (@00518af0) in 15 frames → behaviour 1.
 * Behaviour 1 (nothing but the pose while the drill is over, flag 0xf2):
 * - `FUN_0048b6f0` (Drill mode, hit flag 8): each player's hit part (2 → joint 9) gets the effect `FUN_00412890` —
 *   0x5a (0x5b / 0x5c / 0x5d) with 0x1216a9 on parts 1 2 3 4 6 7 9 11 14, else 0x5c with 0x1316a9 — at the joint's view
 *   position; a letter (flag 0x1000) ends there, a finished word goes to state 6.
 * - 0: a side (rand & 1), motion 953, the box shown, the attack timer restarted (`FUN_004b1410(2)`); 1: it turns to the
 *   player (`FUN_0048b8c0`); once the attack timer has run out (`FUN_004b14c0`) the swing @00518ac0[v + side · 2]
 *   (942 / 944, its roar 0x18a9 at the row's +8 frame, the hit at +2: 4 damage) → 2; at its end 953 from frame 28 → 3
 *   (it stays there: the hit ends the drill).
 * - 6 (a word finished): the box hidden, hits landed + 1 (DAT_00a143e6), the rank from them (< 4 → 2, < 7 → 3, else
 *   hits / 5 + 3, at most 15); any word of rank C, D or E so far (+0x13c…+0x140) → the swing at once; else words at
 *   budget 100 (< 5 hits), (hits / 5 + 1) · 100 (< 35), hits / 5 · 100, the flinch 947 / 948 (@00518ab8, by the frame
 *   counter) → 7; 7: at its end the box shown, 953 / 954 (@00518ab0) → 1 and the attack timer restarted.
 * - Kept to x 32…38, z −1842…−1836; the aim point (`FUN_00436f00(6.0)`).
 * Drill mode's task (`FUN_004a7090` case 9) counts the attack timer down once more a frame past 70 hits and clears
 * it past 80 (objects/drill.ts).
 * Not ported: the life bar value (DAT_00a3b7d0; nothing shows it in the drill).
 */
import { invert, transformPoint, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { restartAttackTimer } from '../core/player.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { partSphere, partView } from '../core/shot.ts';
import { statsOf } from '../core/stats.ts';
import { GroundEffect } from './effects.ts';
import { heading } from './t30-zombie.ts';
import type { WordOwner } from './wordbox.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** @005ea9fc: the part pairs FUN_004b3a60 picks from (head, arms, legs). */
const PART_PAIRS = [[2, 1], [3, 4], [6, 7], [10, 11], [13, 14]] as const;
/** FUN_0048b6f0: joints whose hit shows 0x5a (the rest 0x5c). */
const BIG_SPARK = [1, 2, 3, 4, 6, 7, 9, 0xb, 0xe];
/** FUN_00412890's sizes by kind. */
const SPARK_SIZE: Record<number, number> = { 0x5b: 4, 0x5c: 2, 0x5d: 2 };

/** FUN_00412890: the flipbook facing the eye, its size by the view depth (z > −30: z · −1/30 of it, at least 0.25). */
function spark(w: World, pos: Vec3, kind: number) {
  const base = SPARK_SIZE[kind]!, z = transformPoint(w.view, pos)[2]!;
  let s = base;
  if (z > -30) {
    s = f32(f32(z * f32(-0.0333333)) * base);
    if (s < 0.25) s = 0.25;
  }
  w.addObject?.(new GroundEffect(w, { pos, kind, facing: 1, scale: [s, s, s], silent: true }));
}

/** The sparks of a hit on the armour at joint `j`; whether it is in sight. */
export function armourSparks(w: World, rig: CharacterRig, j: number): boolean {
  const v = partView(rig, j, w);
  if (!v) return false;
  // the part's view centre, its radius (+0x288) nearer the eye, back to the world
  const model = rig.joints[j]?.node.model ?? 0;
  const r = partSphere(rig, j, w)?.radius ?? (model > 0 ? (w.modelBounds?.(model)?.radius ?? 0) : 0);
  const pos = transformPoint(invert(w.view), [v[0], v[1], f32(v[2] + r)]) as Vec3;
  for (const kind of BIG_SPARK.includes(j) ? [0x5b, 0x5c, 0x5d] : [0x5c]) spark(w, pos, kind);
  return true;
}

export class DrillBody implements GameObject, WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement = { pos: [0, 0, 0], angles: [0, 0, 0] };
  behaviour = 0;
  state = 0;
  flags = 1;
  hp: number;
  dead?: boolean;
  wordFlags = 0x30004402;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  boxSlot?: number;
  /** +0x131e: the swing's side. */
  private side = 0;
  /** +0x190: each player's hit part. */
  private readonly hitPart = [0, 0];
  /** The joints' +0x284 & 0x100: parts already hit (FUN_004b3a60 takes the other of a pair). */
  private readonly partsHit = new Set<number>();
  private items: DrawItem[] = [];

  constructor(rec: SpawnRecord, w: World) {
    this.rig = new CharacterRig(w.skeletons[0x44]!, 0x44, 0x3b8, w.motions, w.skins[0x44]);
    this.rig.order = 1;
    this.hp = rec.hp;
    w.enemies++; // DAT_00a39546
    w.attackers++; // DAT_00a3ba4a
  }

  private row(w: World) {
    const a = 0x00518ac0 + this.side * 2 * 12, pe = w.pe;
    return pe
      ? { motion: pe.i16(a), hit: pe.i16(a + 2), voice: pe.i16(a + 8), damage: (pe.u8(a + 10) << 24) >> 24 }
      : this.side ? { motion: 944, hit: 150, voice: 139, damage: 4 } : { motion: 942, hit: 164, voice: 149, damage: 4 };
  }

  private atEnd(w: World) {
    return this.rig.frame >= w.motions.frames(this.rig.motion) - 1;
  }

  update(w: World) {
    const r = this.rig;
    let count = true;
    if (this.behaviour === 0) count = this.intro(w);
    else if (w.flags[0xf2]) count = false; // FUN_0048b230: the drill is over — the pose only
    else if (this.behaviour === 1) this.fight(w);
    if (count) r.counter++;
    r.pose(this.place);
    this.items = [...r.draw(), ...r.shadow(this.place.pos, this.flags, w)];
    if (this.behaviour === 1 && !w.flags[0xf2]) this.aim(w);
  }

  /** Behaviour 0 (FUN_0048b0d0); false while it waits (no frame counted). */
  private intro(w: World): boolean {
    const r = this.rig;
    if (this.state === 0) {
      this.place.pos = [35, 23, -1839];
      this.place.angles = [0, 0x4000, 0];
      this.state = 1;
    }
    if (this.state === 1) {
      if (!w.flags[0xf1]) return false;
      if (w.words) {
        w.words.rank = 2; // DAT_00a3b856
        w.words.clamp = [150, 10]; // FUN_004b3d50(1500, 100)
      }
      this.setup(w, 100);
      r.play(953); // @00518ab0[0]
      this.state = 2;
    }
    if (r.motion === 953 && this.atEnd(w)) {
      r.blendTo(958, 175, 0xf); // @00518aa4[0] from @00518af0[0]
      this.behaviour = 1;
      this.state = 0;
    }
    return true;
  }

  /** FUN_004b1510(−1, budget): the level from the budget alone; every box's word goes. */
  private setup(w: World, budget: number) {
    w.words?.setup(0, budget, true);
  }

  /** Behaviour 1 (FUN_0048b230). */
  private fight(w: World) {
    const r = this.rig, p = this.place.pos;
    this.takeHits(w);
    if (this.hp < 1) {
      // the collapse (not reached in the drill: a word takes no hp)
      w.attackers--;
      r.blendTo(0x3b5, 0, 3);
      this.behaviour = 2;
      this.state = 0;
      return;
    }
    const swing = () => {
      r.blendTo(this.row(w).motion, 0, 5);
      this.state = 2;
      this.flags = (this.flags | 0x10000000) >>> 0;
    };
    switch (this.state) {
      case 0:
        this.side = w.rand() & 1;
        r.blendTo(953, 0, 5);
        this.wordFlags &= ~0x400;
        restartAttackTimer(w);
        this.state = 1;
      // falls through
      case 1: {
        const e = w.player ?? w.eye;
        this.place.angles[1] = heading(p[0] - e[0], p[2] - e[2]) & 0xffff; // FUN_0048b8c0
        if ((w.attackTimer ?? 0) === 0) swing();
        break;
      }
      case 2: {
        const a = this.row(w);
        if (r.frame === a.voice && !(this.flags & 0x40000000)) w.sound?.(0x18a9);
        if (r.frame === a.hit && !(this.flags & 0x40000000)) w.hitPlayer(0, 1, a.damage);
        if (r.ended) {
          this.flags = (this.flags & ~0x10000000) >>> 0;
          r.blendTo(953, 28, 5); // @00518ab4[0] from @00518af4[0]
          this.state = 3;
        }
        break;
      }
      case 6: {
        this.wordFlags |= 0x400;
        const st = statsOf(w);
        st.shots = Math.min(0x7fff, st.shots + 1);
        const n = st.shots;
        if (w.words) w.words.rank = n < 4 ? 2 : n < 7 ? 3 : Math.min(15, Math.trunc(n / 5) + 3);
        if (st.counts[3] || st.counts[4] || st.counts[5]) {
          swing();
          break;
        }
        this.setup(w, n < 5 ? 100 : (n < 0x23 ? Math.trunc(n / 5) + 1 : Math.trunc(n / 5)) * 100);
        r.blendTo(w.frame & 1 ? 948 : 947, 0, 3); // @00518ab8[g_rng_counter & 1]
        this.state = 7;
        break;
      }
      case 7:
        if (this.atEnd(w)) {
          this.wordFlags &= ~0x400;
          r.blendTo(w.frame & 1 ? 954 : 953, 0, 5); // @00518ab0[g_rng_counter & 1]
          this.state = 1;
          restartAttackTimer(w);
        }
        break;
    }
    if (p[0] > 38) p[0] = 38;
    if (p[0] < 32) p[0] = 32;
    if (p[2] > -1836) p[2] = -1836;
    if (p[2] < -1842) p[2] = -1842;
    this.flags = (this.flags & ~8) >>> 0;
  }

  /** FUN_0048b6f0: this frame's letter hits — the effect at each hit part; a finished word → state 6. */
  private takeHits(w: World) {
    if (!(this.flags & 8)) return;
    for (let pl = 0; pl < 2; pl++) {
      let j = this.hitPart[pl]!;
      if (j !== 0) {
        if (j === 2) j = 9;
        if (armourSparks(w, this.rig, j)) w.sound?.(BIG_SPARK.includes(j) ? 0x1216a9 : 0x1316a9);
      }
      this.hitPart[pl] = 0;
      this.flags = (this.flags & ~(1 << (pl + 1))) >>> 0;
    }
    if (this.flags & 0x1000) {
      this.flags = (this.flags & ~0x1000) >>> 0;
      return;
    }
    this.state = 6;
  }

  /**
   * FUN_00475420 then FUN_00436f00(6.0): the box's anchor is joint 1 (skeletons from 0x15 always joint 1) in view space
   * (+0x10c), the aim point its world position (+0x100) 6 higher.
   */
  private aim(w: World) {
    const j = this.rig.joints[1]?.matrix;
    const h: Vec3 = j ? [j[12]!, j[13]!, j[14]!] : (this.rig.rootPosition() as Vec3);
    this.anchor = transformPoint(w.view, h) as Vec3;
    this.worldAnchor = [h[0], f32(h[1] + 6), h[2]];
    w.active++;
    w.aims?.push({ pos: [...this.place.pos], aim: [...this.worldAnchor], slot: -1 });
  }

  /** FUN_004b32f0 (word flag 2) for a correct letter: the hit bits and a part (FUN_004b3a60). */
  letterHit(w: World, player: number) {
    this.flags = (this.flags | (1 << (player + 1)) | 0x1008) >>> 0;
    // FUN_004b3a60 (word flag 0x10000000): head and arms within 28 of the player, farther the legs too
    const e = w.player ?? w.eye, p = this.place.pos;
    const far = Math.hypot(p[2] - e[2], p[0] - e[0]) > 28;
    const pair = PART_PAIRS[w.rand() % (far ? 5 : 3)]!;
    let i = 1;
    while (i > 0 && this.partsHit.has(pair[i]!)) i--;
    this.partsHit.add(pair[i]!);
    this.hitPart[player] = pair[i]!;
  }

  /** The finished word: flag 0x1000 cleared, so FUN_0048b6f0 takes it as a word. */
  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  hitPartView(w: World, player: number) {
    const j = this.hitPart[player]!;
    return j > 0 ? partView(this.rig, j, w) : undefined;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
