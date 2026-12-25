/**
 * The Stage 3 boss (type 0x45, set-up `FUN_004035e0`; blocks 11 / 13 and their retries 15 / 17). The kind picks the
 * part (record +0x25 → obj +0x1310):
 *   0  `LAB_004037b0` → `FUN_00406a20`  a head (skeleton 0x49, motion 0x5c / 0x5d) that follows kind 1 in the opening
 *   1  `FUN_00403ab0` → `FUN_00403f10`  the opening's figure (the record's skeleton, motion 0x266) — taken away
 *   2  `FUN_00403830` → `FUN_004042d0`  the quiz fight's heads by hp: 0 / 4 the side heads (skeleton 0x49, 20 joints),
 *                                       2 the big one (0x48, 27 joints)
 *   3  `FUN_00403b40` → `FUN_004041e0`  the people the side heads throw (the record's skeleton, motion 0x247)
 *   4  nothing
 *   5  `FUN_00403d20` → `FUN_00406b90`  the last form, swimming along a path (Boss3Serpent)
 * Mode DAT_005f1a01 by block: 0xb → 0, 0xd → 1 (block 2 → 2, not in Stage 3); every set-up but kind 5's resets the
 * shared state (DAT_005f1a4c phase 0, hp DAT_005f1a30 = 180, DAT_005f1a3c = 3, the question DAT_005f1b18 = −4, the
 * attack countdown DAT_005f1a2e from @00597928[rank] (600 + rand % 51)).
 *
 * The quiz fight (FUN_004042d0, the heads):
 *   Phase 0, the opening: the side heads (FUN_004066f0) wait for flag 0, then grab their kind 3 (motions 0x59 / 0x5b,
 *     theirs 0x246 / 0x248) and throw it at frame 0x21 / 0x49 (velocity (−2.4, 1.4, −0.2) / (−1.4, 1.8, −0.2); sounds
 *     0x20000012 / 0x1da9); head 0 starts the book (FUN_00408190) at flag 1; at flag 2 they go to state 4, head 0
 *     shows the life bar; with both side heads in state 4 the fight starts (phase 1).
 *   Phase 1: each head idles (state 4: a random idle motion @+0x7634 when the last ends — or, half the time, a side
 *     heads turns to its other side, FUN_00405400); the big head runs the question (DAT_005f1b18: −4 FUN_00405190
 *     clears every head's word, sets up the words (group 3, budget −2: a quiz file — entry 0 the question, 1–8
 *     right answers, 9… wrong ones) and gives one random head the right answer (word flag 0x1000000, the others
 *     0x800000); −1 FUN_00405170 starts the question line sliding in from the right (8 a frame from −960); −2
 *     FUN_00405240 waits for every head to be in state 4 and the line to be in, then shows the boxes and sets the
 *     countdown to rank% (@00597974) · (the right box's word value · 3 + 60)). The countdown runs down; at 0 the
 *     head with the right answer is chosen (+0x764a = 0) and attacks when its idle ends (state 5, @+0x7628: motion,
 *     hit frame): a hit at that frame (FUN_004846d0(p, 1, 9)), rank − 3, all words cleared, a new question.
 *   A word typed (flag 8): the right answer → hp − 30 (the bar hp / 180), all words cleared; a wrong one → the
 *     countdown is 1 (the right head attacks next) and the other wrong boxes are hidden. Either way the typed head
 *     flinches (state 6, @00597790 by side, or 0x4b) and a new question follows its end. hp < 1 → phase 2: every
 *     head dies (state 7, death motion 0x4e / 0x43; sound 0xb16a9 and a shake at frame 0x4b / 0x70); the big one
 *     ends the fight 0xb4 frames later (enemies − 1), the others go at phase 3.
 *   While attacking the side heads lean towards the player: each joint gets extra angles (rotZ, rotY, rotX before
 *     the motion's) (0, (516 − 258·hp)·f, (288 − 144·hp)·f), f rising from frame 0x28 to the hit frame and falling
 *     to the motion's end; in the flinch they fade by (8 − t) / 8 a frame (t + 1 a frame while blending).
 * The fight's end gives +700 points (FUN_00484c40). Mode 2 (Stage 6's rematch, block 2): no opening
 * — the fight starts at flag 0 —, hp 150 less 21 a right answer, the heads staying 0xf0 frames after the fight's end.
 * The question line's fit (FUN_004b0ff0) has no effect: FUN_004b1030 sets the size back to 1 after it.
 */
import { anyInFight, pickVictim, playerCount, setTypingFlags, typingFlagsOf, victimPlaying } from '../core/two-players.ts';
import { identity, invert, mul, rotateYLocal, scaleLocal, transformPoint, translateLocal, type PeImage, type SpawnRecord } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';
import { LifeBar } from './life-bar.ts';
import { addPoints, statsOf } from '../core/stats.ts';
import { impactFlashes } from './t30-zombie.ts';
import type { WordOwner } from './wordbox.ts';
import { Boss3Serpent } from './t45-serpent.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** The exe's globals the parts share (DAT_005f1a00 …). */
export interface Boss3Shared {
  /** DAT_005f1a01. */
  mode: number;
  /** DAT_005f1a4c: 0 opening, 1 fight, 2 dying, 3 over. */
  phase: number;
  /** DAT_005f1a30. */
  hp: number;
  /** DAT_005f1a3c (3; 0 once hp is gone). */
  lives: number;
  /** DAT_005f1a2e: frames to the next attack (−1 none). */
  countdown: number;
  /** DAT_005f1b20: its own rank 0–15 (+1 a word, −3 a hit). */
  rank: number;
  /** DAT_005f1b18: the question's step (−4 new, −1 start, −2 slide in, −5 / −3 shown). */
  quiz: number;
  /** DAT_005f1b28: the question line (text, slide DAT_00839d0c). */
  question?: { text: string; slide: number };
  /** DAT_005f1a00: heads chosen to attack. */
  attacking: number;
  /** DAT_005f1a2c. */
  lastAttacker: number;
  /** DAT_005f1a34: the player who typed a wrong answer (−1 none). */
  typedBy: number;
  /** DAT_005f1a04[hp]: the heads. */
  heads: (Boss3Head | undefined)[];
  /** DAT_005f1a40[hp]: the thrown people (kind 3). */
  victims: (Boss3Victim | undefined)[];
  /** DAT_005f1a40 as kind 1 writes it: the opening's figure. */
  rider?: Boss3Rider;
  /** DAT_005f1b00 …: kind 1's position. */
  riderPos: Vec3;
  /** DAT_005f1af0 …: the box's anchor while a head attacks or flinches, 0.15 of the way to its head a frame. */
  aim: Vec3;
}

/** DAT_005f1a01 by block (15 / 17 — the retries of 11 / 13 — keep the mode they had: taken as 0 / 1). */
export function boss3Mode(w: World): number {
  const b = w.block ?? 0;
  if (b === 2 && w.gameMode !== 4) return 2; // Stage 6's rematch
  return b === 0xd || b === 0x11 ? 1 : 0;
}

function shared(w: World, reset: boolean): Boss3Shared {
  let s = w.boss3;
  if (!s) {
    s = { mode: 0, phase: 0, hp: 180, lives: 3, countdown: 600, rank: 0, quiz: -4, attacking: 0, lastAttacker: 2, typedBy: -1, heads: [], victims: [], riderPos: [0, 0, 0], aim: [0, 0, 0] };
    w.boss3 = s;
  }
  s.mode = boss3Mode(w);
  if (reset) {
    s.phase = 0;
    s.lives = 3;
    s.quiz = -4;
    s.question = undefined;
    s.typedBy = -1;
    s.hp = maxHp(s);
    s.rank = Math.max(0, Math.min(15, w.words?.effectiveRank ?? 0)); // FUN_00437c60
    s.attacking = 0;
    s.lastAttacker = 2;
    s.countdown = newCountdown(w, s);
  }
  return s;
}

/** DAT_005f1a30 at the start: 0x96, + 0x1e in Stage 3. */
const maxHp = (s: Boss3Shared) => (s.mode === 2 ? 150 : 180);

/** @00597928[rank]: {base, range} → base + rand % (range + 1). */
function newCountdown(w: World, s: Boss3Shared): number {
  const pe = w.pe!;
  return (w.rand() % (pe.i16(0x0059792a + s.rank * 4) + 1)) + pe.i16(0x00597928 + s.rank * 4);
}

/** FUN_00405160. */
function rnd(w: World, n: number) {
  return w.rand() % (n + 1);
}

/** FUN_004041a0: the boss's voice n (Stage 3: @005976ec, else @00597708). */
export function boss3Voice(w: World, n: number) {
  const pe = w.pe;
  if (!pe) return;
  const id = pe.u32((w.stage === 3 ? 0x005976ec : 0x00597708) + n * 4);
  if (id) w.sound?.(id);
}

/** FUN_004b2700(0 / 1): both players' keys are ignored, or count again. */
function lockKeys(w: World, on: boolean) {
  for (const p of [0, 1]) setTypingFlags(w, p, on ? typingFlagsOf(w, p) | 0x20 : typingFlagsOf(w, p) & ~0x20);
}

/** FUN_00405390: every head loses its word (FUN_004b3cb0) and is hidden (word flags | 0x800400, not the answer). */
function clearAll(s: Boss3Shared) {
  s.question = undefined;
  for (const i of [0, 2, 4]) {
    const h = s.heads[i];
    if (!h) continue;
    h.dropWord = true;
    h.wordFlags = ((h.wordFlags & ~0x1000000) | 0x800400) >>> 0;
    h.flags = (h.flags & ~6) >>> 0;
  }
}

/** FUN_00405330: the heads without the right answer are hidden and lose any player's target. */
function hideWrong(w: World, s: Boss3Shared) {
  for (const i of [0, 2, 4]) {
    const h = s.heads[i];
    if (!h || h.wordFlags & 0x1000000) continue;
    h.wordFlags = (h.wordFlags | 0x400) >>> 0;
    for (const p of [0, 1]) if (h.boxSlot !== undefined && w.targets[p] === h.boxSlot) w.targets[p] = -1;
  }
}

export function createType45(rec: SpawnRecord, w: World): GameObject | undefined {
  if (!rec.pos || !w.pe) return undefined;
  switch (rec.kind) {
    case 0:
      return w.skeletons[0x49] ? new Boss3IntroHead(rec, w) : undefined;
    case 1:
      return w.skeletons[rec.skeleton] ? new Boss3Rider(rec, w) : undefined;
    case 2:
      return w.skeletons[rec.hp === 2 ? 0x48 : 0x49] && [0, 2, 4].includes(rec.hp) ? new Boss3Head(rec, w) : undefined;
    case 3:
      return w.skeletons[rec.skeleton] ? new Boss3Victim(rec, w) : undefined;
    case 4:
      shared(w, true);
      return undefined;
    case 5:
      return w.skeletons[0x48] ? new Boss3Serpent(rec, w) : undefined;
  }
  return undefined;
}

// --- kind 2: the quiz fight's heads --------------------------------------------------------------------------------

export class Boss3Head implements GameObject, WordOwner {
  readonly rig: CharacterRig;
  readonly place: Placement;
  /** Record hp: 0 / 4 the side heads, 2 the big one (+0x131f). */
  readonly idx: number;
  /** Words left (+0x11c: 45). */
  hp = 45;
  flags: number;
  wordFlags: number;
  anchor?: Vec3;
  worldAnchor?: Vec3;
  dropWord?: boolean;
  boxSlot?: number;
  wordValue?: number;
  danger?: number;
  dead?: boolean;
  /** +0x1314. */
  state = 0;
  /** +0x1334 / +0x1344. */
  private t = 0;
  private fade = 0;
  private readonly big: boolean;
  /** The block's joint counts (+0x597 joints, +0x598 the head, +0x59b idles, +0x59c attacks). */
  private readonly nJ: number;
  private readonly headJ: number;
  private readonly idleN: number;
  private readonly attackN: number;
  /** +0x59d: the side heads' side (tables @00597728 / @00597764 or @00597740 / @00597774). */
  private side = 0;
  private idleTab: number;
  private attackTab: number;
  /** +0x7638 / +0x763a / +0x763c / +0x7640 / +0x7648 / +0x764a. */
  private flinch: number;
  private readonly death: number;
  private hitFrame = 0;
  private attackT = 0;
  private introT = 0;
  chosen = -1;
  /** Extra joint angles (block +0 / +0x6c / +0xd8: x, y, z). */
  private readonly extra: Int32Array;
  private extraOn = false;
  /** +0x121: the player it attacks. */
  private victim = 0;
  private flashes: { part: number; frame: number; scale?: number }[] = [];
  private items: DrawItem[] = [];
  private readonly pe: PeImage;
  private readonly s: Boss3Shared;

  constructor(rec: SpawnRecord, w: World) {
    const pe = (this.pe = w.pe!);
    const s = (this.s = shared(w, true));
    this.idx = rec.hp;
    this.big = rec.hp === 2;
    s.heads[this.idx] = this;
    const skel = this.big ? 0x48 : 0x49;
    this.place = { pos: [...rec.pos!], angles: [...(rec.angles ?? [0, 0, 0])] };
    if (this.big) {
      [this.nJ, this.headJ, this.idleN, this.attackN] = [0x1b, 0x18, 6, 3];
      this.idleTab = 0x00597758;
      this.attackTab = 0x00597784;
      this.flinch = 0x4b;
      this.death = 0x43;
    } else {
      [this.nJ, this.headJ, this.idleN, this.attackN] = [0x14, 0x11, 0xb, 4];
      this.idleTab = 0x00597728;
      this.attackTab = 0x00597764;
      this.flinch = pe.i16(0x00597790);
      this.death = 0x4e;
    }
    const motion = this.big ? pe.i16(0x00597758) : pe.i16(0x00597728 + this.idx * 2);
    this.rig = new CharacterRig(w.skeletons[skel]!, skel, motion, w.motions, w.skins[skel]);
    this.extra = new Int32Array(this.nJ * 3);
    this.rig.jointHook = (j) => {
      if (!this.extraOn || j >= this.nJ) return undefined;
      if (j === 0) this.leanExtras(w);
      if (j === 0x19 && this.big && this.s.mode === 2 && this.state === 4) this.blink(w);
      const e = this.extra;
      return { pre: [e[j * 3]!, e[j * 3 + 1]!, e[j * 3 + 2]!] };
    };
    this.flags = ((rec.param | 1) | 0x8000) >>> 0;
    this.wordFlags = 0x4080004; // @005a2848[0x45]
    if (this.big) {
      // DAT_005f1af0 …: the point the camera follows starts at the big head (else the first attack turns it to the world's origin)
      s.aim = [this.place.pos[0], f32(this.place.pos[1] + pe.f32(0x004dd4a0)), this.place.pos[2]];
      w.enemies++; // DAT_00a39546 / DAT_00a3ba4a
      w.attackers++;
    }
    // the opening's motions (not in boss mode): head 0 0x5a from 0, head 4 0x5a from 30
    if (this.idx === 0 || this.idx === 4) {
      this.rig.play(0x5a);
      this.rig.counter = this.idx === 4 ? 0x1e : 0;
    }
  }

  /** Word flag 4: a finished word is a hit from player `p`. */
  wordDone(_w: World, player: number) {
    this.flags = ((this.flags | (1 << (player + 1)) | 8) & ~0x1000) >>> 0;
  }

  private setIdle(w: World) {
    this.rig.play(this.pe.i16(this.idleTab + rnd(w, this.idleN - 1) * 2));
    this.rig.counter = 0;
  }

  /** FUN_00405400: a side head plays its turn (@00597798[side]) and takes the other side's tables. */
  private sideSwitch(w: World) {
    const pe = this.pe;
    this.rig.play(pe.i16(0x00597798 + this.side * 2));
    this.side = 1 - this.side;
    if (this.side === 0) {
      [this.idleTab, this.attackTab] = [0x00597728, 0x00597764];
      this.flinch = pe.i16(0x00597790 + rnd(w, 1) * 2);
    } else {
      [this.idleTab, this.attackTab] = [0x00597740, 0x00597774];
      this.flinch = pe.i16(0x00597790 + rnd(w, 1) * 2 + 2);
    }
    this.rig.counter = 0;
  }

  /** FUN_004058c0's extra angles (computed once a frame, on joint 0, with this frame's motion frame). */
  private leanExtras(w: World) {
    const e = this.extra;
    if (this.state === 5) {
      if (this.big) return;
      const fr = this.rig.frame, hit = this.hitFrame;
      let f: number | undefined;
      if (fr > 0x28 && fr < hit) f = f32((fr - 0x28) / (hit - 0x28));
      else if (hit <= fr && hit !== 0) {
        const F = w.motions.frames(this.rig.motion);
        f = F !== hit ? f32((F - fr) / (F - hit)) : 0;
      }
      if (f === undefined) return;
      const ax = Math.trunc(288 - 144 * this.idx), ay = Math.trunc(516 - 258 * this.idx);
      for (let j = 0; j < this.nJ; j++) {
        e[j * 3] = Math.trunc(f32(ax * f));
        e[j * 3 + 1] = Math.trunc(f32(ay * f));
        e[j * 3 + 2] = 0;
      }
    } else if (this.state === 6) {
      const k = f32(f32(8 - this.fade) * 0.125);
      for (let i = 0; i < e.length; i++) e[i] = Math.trunc(f32(e[i]! * k));
    }
  }

  /**
   * FUN_00406630, Stage 6's big head while idle: every 300–450 frames its joints 0x19 / 0x1a (the lids) turn about z
   * by ∓(sin · A − B) over half a turn at 0x200 a frame (A @004dd54c, B @004dd548).
   */
  private blinkT = -300;
  private blink(w: World) {
    if (this.blinkT < 0) this.blinkT++;
    if (this.blinkT < 0) return;
    this.blinkT += 0x200;
    const pe = this.pe, a = Math.sin(this.blinkT * 9.587379924285257e-5) * pe.f32(0x004dd54c), b = pe.f32(0x004dd548);
    this.extra[0x19 * 3 + 2] = Math.trunc(a - b);
    this.extra[0x1a * 3 + 2] = Math.trunc(b - a);
    if (this.blinkT > 0x7fff) this.blinkT = -300 - rnd(w, 0x96);
  }

  private resetExtras() {
    this.extra.fill(0);
  }

  update(w: World) {
    const s = this.s, pe = this.pe;
    s.heads[this.idx] = this;
    this.items = [];
    if (s.phase === 1 && this.state !== 7 && this.state !== 6 && this.flags & 8) this.takeHit(w);
    // FUN_00474ff0 (and FUN_004058c0's own joints in states 4–6)
    this.extraOn = this.state === 4 || this.state === 5 || this.state === 6;
    this.rig.pose(this.place);
    if (this.dead) return;
    if (s.phase === 1 && this.state === 0) {
      this.state = 4;
      this.flags = (this.flags & ~0x8000) >>> 0;
    }
    switch (s.phase) {
      case 0:
        // Boss mode has no opening cut-scene (FUN_004042d0's DAT_00a3e760 == 4 branch): once the title card has cleared
        // (BossClock → introDone), head 0 plays the flipping-book intro (FUN_00408190); when it finishes the fight
        // begins — every head jumps to state 4, phase 1, and the clock starts. Otherwise the heads wait on cut-scene
        // flags that never come, so no question / word boxes appear and the fight is stuck.
        if (w.gameMode === 4 && w.bossMode) {
          const bm = w.bossMode;
          if (bm.introDone && this.idx === 0 && !bm.bookShown) {
            bm.bookShown = true;
            w.addObject?.(new Boss3Book(this.pe));
          }
          // (DAT_00a396c2: the script's own go — with the letterbox's end; on the first route that is 40 frames later)
          if (bm.bookDone && w.flags[2]) {
            this.state = 4;
            this.flags = (this.flags & ~0x8000) >>> 0;
            if (this.idx === 0 && !bm.clockOn) {
              bm.clockOn = true; // the clock starts only now — after the book intro
              w.addObject?.(new LifeBar(320, 35));
              w.bossBar = 1;
              clearAll(s);
            }
            s.phase = 1;
          } else this.rig.counter++;
          break;
        }
        if (s.mode === 2) {
          // Stage 6: no opening — the fight starts at flag 0
          if (w.flags[0] === 1) {
            w.addObject?.(new LifeBar(320, 35));
            w.bossBar = 1;
            s.phase = 1;
          }
          if (this.introT++ === 0x4b) boss3Voice(w, 3);
          this.rig.counter++;
          break;
        }
        if (this.idx === 0 || this.idx === 4) this.opening(w);
        else this.rig.counter++;
        if (this.big) {
          this.introT++;
          if (this.introT === 0x3c || this.introT === 0x226) boss3Voice(w, 3);
          if (this.introT === 0x122) boss3Voice(w, 5);
        }
        break;
      case 1:
        this.fight(w);
        break;
      case 2:
        if (this.big && this.rig.frame === 0x70) {
          w.sound?.(0xb16a9);
          w.shakeStart = 0x18;
        }
        if (this.big && ++this.t === 0xb4) {
          w.enemies--;
          w.attackers--;
          s.phase = 3;
          this.t = 0;
          if (s.mode === 2) break; // (Stage 6's stays for phase 3's wait)
          this.dead = true;
          return;
        }
        if (!this.big && this.state === 7 && this.rig.frame === 0x38 && !(this.rig.flags & 1)) {
          w.sound?.(0xb16a9);
          w.shakeStart = 0x18;
        }
        if (this.state !== 7) {
          this.state = 7;
          this.t = 0;
          this.rig.blendTo(this.death, 8, 8);
        }
        if (!this.rig.ended) this.rig.counter++;
        break;
      case 3:
        if (s.mode === 2 && ++this.t < 0xf0) break;
        this.dead = true;
        return;
    }
    // +0x100: its position, or (states 5 / 6) the shared point moving to its head
    this.worldAnchor = [...this.place.pos];
    // the box's anchor: the last joint record's +0x7c — its sphere centre, the offset @004ef874[0x48 / 0x49][joint − 1]
    // in the joint's frame: (2.15, 0, 0) for the big head's last joints, 0 for the small heads'
    const lm = this.rig.joints[this.nJ - 1]?.matrix;
    const last = lm && this.big ? (transformPoint(lm, [f32(2.15), 0, 0]) as Vec3) : this.jointWorld(this.nJ - 1);
    if (this.extraOn) this.anchor = transformPoint(w.view, last) as Vec3;
    if (this.state === 5 || this.state === 6) {
      const hd = this.jointWorld(this.headJ), a = s.aim;
      for (let k = 0; k < 3; k++) a[k] = f32((hd[k]! - a[k]!) * f32(0.15) + a[k]!);
      this.worldAnchor = [...a];
      w.active++;
      w.aims?.push({ pos: [...this.place.pos], aim: [a[0], a[1] + 4, a[2]], slot: -1 });
    }
    this.items = this.rig.draw();
    for (const d of this.items) d.lightSet = 1;
    this.items.push(...this.rig.shadow(this.place.pos, this.flags));
    this.flashes = impactFlashes(this.flashes, this.rig, w, this.items);
    // the question line (FUN_004b1b60(…, 0)), drawn by the big head's frame
    if (this.big) w.bossQuestion = s.question && s.quiz !== -1 ? { text: s.question.text, slide: s.question.slide } : undefined;
    void pe;
  }

  private jointWorld(j: number): Vec3 {
    const m = this.rig.joints[j]?.matrix;
    return m ? [m[12]!, m[13]!, m[14]!] : [...this.place.pos];
  }

  /** FUN_004066f0: a side head's opening. */
  private opening(w: World) {
    const s = this.s, v = this.idx === 0 ? 0 : 1, rig = this.rig;
    const victim = s.victims[v];
    if (this.state === 0) {
      if (!victim) {
        rig.counter++;
        return;
      }
      if (victim.state === 0) {
        rig.counter++;
        if (!w.flags[0] || !rig.ended) return;
        rig.play(v === 0 ? 0x59 : 0x5b);
        victim.rig.play(v === 0 ? 0x246 : 0x248);
        victim.state = 1;
        return;
      }
      if (victim.state !== 1) return;
      const fr = rig.frame;
      if ((v === 0 && fr === 0x17) || (v === 1 && fr === 0x3f)) w.sound?.(0x3d16a9);
      if (fr < (v === 0 ? 0x21 : 0x49)) {
        rig.counter++;
        return;
      }
      victim.state = 2;
      this.state = 2;
      this.t = 0;
      victim.vel = v === 0 ? [f32(-2.4), f32(1.4), f32(-0.2)] : [f32(-1.4), f32(1.8), f32(-0.2)];
      w.sound?.(v === 0 ? 0x20000012 : 0x1da9);
      return;
    }
    if (this.state === 2) {
      rig.counter++;
      if (!rig.ended) return;
      this.side = 0; // hp & 1
      rig.blendTo(this.pe.i16(0x00597728 + this.idx * 2), 0, 4);
      [this.idleTab, this.attackTab] = [0x00597728, 0x00597764];
      this.t = 0;
      this.state = 3;
      return;
    }
    if (this.state === 3) {
      rig.counter++;
      if (w.flags[1] && this.idx === 0 && this.t === 0) {
        w.addObject?.(new Boss3Book(this.pe));
        this.t = 1;
      }
      if (w.flags[2]) {
        this.t = 0;
        this.state = 4;
        this.flags = (this.flags & ~0x8000) >>> 0;
        if (this.idx === 0) {
          if (w.bossMode && w.gameMode === 4) w.bossMode.clockOn = true; // Boss mode: DAT_00a3e7aa = 1, the clock starts
          w.addObject?.(new LifeBar(320, 35)); // FUN_00423ca0(320, 35)
          w.bossBar = 1;
          clearAll(s);
        }
        if (s.heads[0]?.state === 4 && s.heads[4]?.state === 4) s.phase = 1;
      }
    }
  }

  /** The hit (the head of FUN_004042d0). */
  private takeHit(w: World) {
    const s = this.s, f = this.flags;
    const p = !(f & 2) ? 1 : 0;
    this.flags = (f & ~8) >>> 0;
    this.flashes.push({ part: this.headJ, frame: 0 }); // FUN_00411ab0
    if (!(this.wordFlags & 0x1000000)) {
      // a wrong answer: the targets go (FUN_00496840), nobody can type until the bite, the right head attacks next frame
      w.targets[0] = w.targets[1] = -1;
      lockKeys(w, true);
      s.countdown = 1;
      hideWrong(w, s);
      s.typedBy = p;
    } else {
      s.hp -= s.mode === 2 ? 21 : 30;
      s.quiz = -3;
      if (s.hp < 1) s.lives = 0;
      s.countdown = newCountdown(w, s);
      clearAll(s);
    }
    w.bossBar = Math.max(0, f32(s.hp * f32(1 / maxHp(s))));
    if (s.rank < 15) s.rank++;
    if (s.lives === 0) {
      this.t = 0;
      s.phase = 2;
      w.bossBar = 0;
      for (const q of [0, 1]) if (w.players?.[q] || q === 0) addPoints(statsOf(w, q), 700); // both players' blocks // FUN_00484c40(0 / 1, 700, 0)
    } else {
      if (this.chosen >= 0) {
        if (s.attacking > 0) s.attacking--;
        this.chosen = -1;
      }
      boss3Voice(w, 1);
      this.state = 6;
      if (!this.big) this.flinch = this.pe.i16(0x00597790 + (rnd(w, 1) + this.side * 2) * 2);
      this.rig.blendTo(this.flinch, 8, 8);
      s.lastAttacker = this.idx;
      this.fade = 0;
    }
    this.flags = (this.flags & ~6) >>> 0;
  }

  /** Phase 1. */
  private fight(w: World) {
    const s = this.s, pe = this.pe, rig = this.rig;
    switch (this.state) {
      case 4: {
        rig.counter++;
        let looped = false;
        if (rig.ended) {
          if (rnd(w, 1) === 0 || this.big || this.chosen !== -1) {
            this.setIdle(w);
            looped = true;
          } else this.sideSwitch(w);
        }
        if (this.chosen === 0 && looped && anyInFight(w)) {
          const k = rnd(w, this.attackN - 1);
          this.state = 5;
          rig.play(pe.i16(this.attackTab + k * 4));
          rig.counter = 0;
          this.hitFrame = pe.i16(this.attackTab + k * 4 + 2);
          this.attackT = 0;
          hideWrong(w, s);
          // FUN_004042d0: two playing → FUN_00405160(1) (rand % 2), else the one playing
          this.victim = pickVictim(w);
        }
        break;
      }
      case 5: {
        this.attackT = Math.min(0x25, this.attackT + 1); // FUN_004054b0 on the head's other joint
        if (this.attackT === 3) boss3Voice(w, 4);
        if (this.attackT === 0xf) boss3Voice(w, 2);
        const c = rig.counter++;
        if (c === this.hitFrame) {
          if (w.inFight && playerCount(w) > 0 && victimPlaying(w, this.victim)) {
            // FUN_004846d0(p, 1, 9): who gave the wrong answer; nobody: both with two playing
            const hit = s.typedBy !== -1 ? [s.typedBy] : playerCount(w) === 2 ? [0, 1] : [this.victim];
            for (const p of hit) w.hitPlayer(p, 1, 9);
            lockKeys(w, false);
            s.rank -= 3;
            clearAll(s);
            s.quiz = -4;
            s.typedBy = -1;
          }
          if (s.attacking > 0) s.attacking--;
          this.chosen = -1;
          if (s.rank < 0) s.rank = 0;
          s.countdown = newCountdown(w, s);
          s.lastAttacker = this.idx;
        }
        if (rig.ended) {
          if (rnd(w, 1) === 0 || this.big) this.setIdle(w);
          else this.sideSwitch(w);
          this.state = 4;
          this.resetExtras();
        }
        break;
      }
      case 6:
        if (!(rig.flags & 1)) {
          rig.counter++;
          if (rig.ended) {
            this.setIdle(w);
            s.quiz = -4;
            this.state = 4;
            this.resetExtras();
          }
        } else {
          rig.counter++;
          this.fade = f32(this.fade + 1);
        }
        break;
      case 7:
        this.wordFlags = (this.wordFlags | 0x400) >>> 0;
        if (!rig.ended) rig.counter++;
        if (rig.frame === (this.big ? 0x70 : 0x4b) && !(rig.flags & 1)) {
          w.sound?.(0xb16a9);
          w.shakeStart = 0x18;
        }
        break;
    }
    // the box's danger: the countdown / 180 (FUN_004b3da0(180, 0, n) → FUN_004b3d90)
    this.danger = s.countdown < 0 ? 0 : Math.min(1, f32(s.countdown / 180));
    if (this.big && anyInFight(w)) {
      if (s.quiz === -4) {
        this.newQuestion(w);
        s.quiz = -1;
      } else if (s.quiz === -1) {
        // FUN_00405170: the question (FUN_004b1aa0 → entry 0 of the loaded file), sliding in
        const e = w.words?.fileEntry(0);
        s.question = e ? { text: e.text, slide: -0x3c0 } : undefined;
        s.quiz = -2;
      } else if (s.quiz === -2) {
        // (FUN_004b1b60 returns false while the line's letters are still loading: here, the word file)
        if (!s.question) {
          const e = w.words?.fileEntry(0);
          if (e) s.question = { text: e.text, slide: -0x3c0 };
        }
        if (this.questionIn(w)) s.quiz = -5;
      } else this.stepQuestion();
      if (--s.countdown === 0) {
        // the right answer's head is chosen (else one of three at random)
        const order = [0, 2, 4];
        let pick = order[w.rand() % 3]!;
        for (const i of order) {
          if (s.heads[i] && s.heads[i]!.wordFlags & 0x1000000) {
            pick = i;
            break;
          }
        }
        const h = s.heads[pick];
        if (h) h.chosen = 0;
        s.attacking++;
        s.countdown = -1;
        s.quiz = -3;
      }
    }
  }

  /** FUN_00405190: new words — group 3, budget −2 — and one random head the right answer. */
  private newQuestion(w: World) {
    const s = this.s;
    s.question = undefined;
    for (const i of [0, 2, 4]) {
      const h = s.heads[i];
      if (!h) continue;
      h.dropWord = true;
      h.wordFlags = ((h.wordFlags & ~0x1000000) | 0x800400) >>> 0;
    }
    w.words?.setup(3, -2);
    const h = s.heads[[0, 2, 4][w.rand() % 3]!];
    if (h) h.wordFlags = ((h.wordFlags & ~0x800000) | 0x1000000) >>> 0;
  }

  /** FUN_004b1b60(q, 0): the line slides in 8 a frame; true once it is in. */
  private stepQuestion(): boolean {
    const q = this.s.question;
    if (!q) return false;
    if (q.slide < 0) q.slide += 8;
    return q.slide >= 0;
  }

  /** FUN_00405240: with every head in state 4 (and the line in), the boxes show and the countdown starts. */
  private questionIn(w: World): boolean {
    const s = this.s;
    for (const i of [0, 2, 4]) {
      const h = s.heads[i];
      if (h && h.state !== 4) return false;
    }
    s.countdown = 0x78;
    if (!this.stepQuestion()) return false;
    let value = 0;
    for (const i of [0, 2, 4]) {
      const h = s.heads[i];
      if (!h) continue;
      h.wordFlags = (h.wordFlags & ~0x400) >>> 0; // show the box, so it can pick its word
      if (h.wordFlags & 0x1000000) value = h.wordValue ?? 0;
    }
    // FUN_00405240 reads the right answer's countdown from its box directly. Here the box sets the head's wordValue a
    // frame late (boxes update after objects, one new word a frame), so on the first question it is still unset: wait
    // for it, else the countdown keeps the 0x78 default and the first question times out the moment the boxes appear.
    const right = [0, 2, 4].map((i) => s.heads[i]).find((h) => h && h.wordFlags & 0x1000000);
    if (right && right.wordValue === undefined) return false;
    if (value) {
      const pct = this.pe.u8(0x00597974 + Math.max(0, Math.min(15, w.words?.effectiveRank ?? 0)));
      s.countdown = Math.trunc(f32(f32(pct * f32(0.01)) * f32(value * 3 + 60)));
    }
    return true;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

// --- kind 0: the opening's head ------------------------------------------------------------------------------------

/** `LAB_004037b0` / FUN_00406a20: follows kind 1 (state 2: rotY(0x6400)·(0, 3, 55.5) from it, mode 0), then leaves. */
export class Boss3IntroHead implements GameObject {
  readonly rig: CharacterRig;
  readonly place: Placement;
  dead?: boolean;
  private off = 15;
  private t = 0;
  private items: DrawItem[] = [];
  private readonly s: Boss3Shared;

  constructor(rec: SpawnRecord, w: World) {
    this.s = shared(w, true);
    this.place = { pos: [...rec.pos!], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[0x49]!, 0x49, w.block === 0xb || w.block === 0xf ? 0x5c : 0x5d, w.motions, w.skins[0x49]);
  }

  update(w: World) {
    const s = this.s, rider = s.rider, p = this.place.pos;
    this.items = [];
    this.rig.pose(this.place);
    if (rider?.state === 2) {
      if (s.mode === 0) {
        const v = transformPoint(rotateYLocal(identity(), 0x6400), [0, 3, f32(55.5)]);
        this.off = f32(this.off * f32(0.95));
        p[0] = f32(v[0]! + this.off + s.riderPos[0]);
        p[1] = f32(v[1]! + s.riderPos[1]);
        p[2] = f32(v[2]! + s.riderPos[2]);
        this.place.angles[1] = 0x5400;
      }
      this.rig.counter++;
    } else if (rider?.state === 3) {
      leave(s.mode, p);
      if (this.t++ > 0x27) {
        this.dead = true;
        return;
      }
    }
    this.items = this.rig.draw();
    this.items.push(...this.rig.shadow(p, 0x88000));
    void w;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

/** Kinds 0 / 1 leaving (state 3): mode 0 3 along 2.0617 rad less 2 in z a frame, mode 1 3 to −x. */
function leave(mode: number, p: number[]) {
  if (mode === 0) {
    const a = 2.0617444443702698; // double @004dd4d8
    p[0] = f32(Math.sin(a) * 3 + p[0]!);
    p[2] = f32(Math.cos(a) * 3 - 2 + p[2]!);
  } else p[0] = f32(p[0]! - 3);
}

// --- kind 1: the opening's figure ----------------------------------------------------------------------------------

/**
 * FUN_00403ab0 / FUN_00403f10: hidden until flag 3, then its motion (0x266; mode 0 turning 0x75 a frame) for 0x6c /
 * 0x45 frames, voice 4, 0x36 / 0x1d frames more, then 0x278 (yaw 0x5400) / 0x28d from 0x11 (sound 0x20000015) and it
 * leaves for 0x27 frames. The shadow 0x110d at y + 0.3, (10, 1, 10).
 */
export class Boss3Rider implements GameObject {
  readonly rig: CharacterRig;
  readonly place: Placement;
  dead?: boolean;
  state = 0;
  private t = 0;
  private items: DrawItem[] = [];
  private readonly s: Boss3Shared;

  constructor(rec: SpawnRecord, w: World) {
    const s = (this.s = shared(w, true));
    s.rider = this;
    this.place = { pos: [...rec.pos!], angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[rec.skeleton]!, rec.skeleton, 0x266, w.motions, w.skins[rec.skeleton]);
    s.riderPos = [...this.place.pos] as Vec3;
  }

  update(w: World) {
    const s = this.s, p = this.place.pos, rig = this.rig;
    s.rider = this;
    this.items = [];
    if (this.state > 0) {
      rig.pose(this.place);
      this.items = rig.draw();
      for (const d of this.items) d.lightSet = 1;
    }
    this.items.push({ model: 0x110d, world: scaleLocal(translateLocal(identity(), p[0]!, f32(p[1]! + f32(0.3)), p[2]!), 10, 1, 10), group: 0xd });
    switch (this.state) {
      case 0:
        if (w.flags[3]) this.state = 1;
        this.t = 0;
        break;
      case 1:
        rig.counter++;
        if (this.t++ > (s.mode === 0 ? 0x6c : 0x45)) {
          boss3Voice(w, 4);
          this.state = 2;
          this.t = 0;
        }
        if (s.mode === 0) this.place.angles[1] = (this.place.angles[1] + 0x75) | 0;
        break;
      case 2:
        rig.counter++;
        if (this.t++ === (s.mode === 0 ? 0x36 : 0x1d)) {
          if (s.mode === 0) {
            rig.play(0x278);
            this.place.angles[1] = 0x5400;
          } else rig.blendTo(0x28d, 0x11, 8);
          this.state = 3;
          w.sound?.(0x20000015);
          this.t = 0;
        }
        break;
      case 3:
        leave(s.mode, p);
        if (this.t++ > 0x27) this.dead = true;
        break;
    }
    s.riderPos = [p[0]!, p[1]!, p[2]!];
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

// --- kind 3: the thrown people -------------------------------------------------------------------------------------

/**
 * FUN_00403b40 / FUN_004041e0: placed by the side head it belongs to (hp 0 → head 0, 1 → head 4; mode 0 offsets
 * (−2.2, 1.8, 4.3) / (0.3, 2.2, 4.4), mode 1 those turned by rotY(0x1200)), motion 0x247 from frame 30. State 1: the
 * head's grab; state 2: thrown — velocity + (0.005, −0.02722, −0.05) a frame, x / y move; gone after 0xf0 frames.
 */
export class Boss3Victim implements GameObject {
  readonly rig: CharacterRig;
  readonly place: Placement;
  dead?: boolean;
  state = 0;
  vel: Vec3 = [0, 0, 0];
  private t = 0;
  private items: DrawItem[] = [];
  private readonly s: Boss3Shared;
  private readonly idx: number;

  constructor(rec: SpawnRecord, w: World) {
    const s = (this.s = shared(w, true));
    this.idx = rec.hp;
    s.victims[this.idx] = this;
    const p: Vec3 = [...rec.pos!];
    const off: Vec3 = this.idx !== 0 ? [f32(0.3), f32(2.2), f32(4.4)] : [f32(-2.2), f32(1.8), f32(4.3)];
    if (s.mode === 0) for (let k = 0; k < 3; k++) p[k] = f32(p[k]! + off[k]!);
    else {
      const q = transformPoint(rotateYLocal(translateLocal(identity(), ...p), 0x1200), off);
      [p[0], p[1], p[2]] = [q[0]!, q[1]!, q[2]!];
    }
    this.place = { pos: p, angles: [...(rec.angles ?? [0, 0, 0])] };
    this.rig = new CharacterRig(w.skeletons[rec.skeleton]!, rec.skeleton, 0x247, w.motions, w.skins[rec.skeleton]);
    this.rig.counter = 0x1e;
  }

  update(w: World) {
    const s = this.s;
    s.victims[this.idx] = this;
    this.rig.pose(this.place);
    this.items = this.rig.draw();
    for (const d of this.items) d.lightSet = 1;
    if (this.state < 2) this.rig.counter++;
    else {
      if (++this.t > 0xf0) {
        this.dead = true;
        return;
      }
      const v = this.vel, p = this.place.pos;
      v[0] = f32(v[0] + f32(0.005));
      v[1] = f32(v[1] - f32(0.02722));
      v[2] = f32(v[2] - f32(0.05));
      p[0] = f32(v[0] + p[0]!);
      p[1] = f32(v[1] + p[1]!);
    }
    void w;
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

// --- the book (FUN_00408190) ----------------------------------------------------------------------------------------

/**
 * FUN_00408190, started by head 0 at flag 1: as G's file (objects/boss-file.ts) without a camera — eight models
 * @00597984 (the cover 0x81e, pages 0x81f, the picture 0x1905 7th) at (0.18, −0.07, −1 − 0.01·i) in view space, scale
 * 0.03. t < 0x50: page i < 6 turns from frame 5i + 15 by −0x300 (cover) / −0x200 a frame to −0x8000, moving back to
 * −1 − 0.01·(8 − i) at −0x4200. Until 300: the picture grows by 0.001 to 0.06 (x − 0.002, y + 0.004 a step), the
 * others shrink by 0.005; the plates 0xd1 (344, 96) and 0xdf (492, 96) fade in from t 0x50 over 60 frames. At 300 the
 * boss card (FUN_00425150, then FUN_00425370(0xe50) until it is done).
 */
export class Boss3Book implements GameObject {
  dead?: boolean;
  private state = 0;
  /** DAT_005fa5c4: the card's frames held (FUN_00425150 sets 0x78). */
  private hold = 0x78;
  private t = 0;
  private pages: { x: number; y: number; z: number; rot: number; s: number; model: number }[] = [];
  private items: DrawItem[] = [];
  private readonly pe: PeImage;

  constructor(pe: PeImage) {
    this.pe = pe;
  }

  update(w: World) {
    this.items = [];
    if (this.state === 0) {
      this.t = 0;
      this.pages = Array.from({ length: 8 }, (_, i) => ({ x: f32(0.18), y: f32(-0.07), z: f32(-1 - i * f32(0.01)), rot: 0, s: f32(0.03), model: this.pe.i32(0x00597984 + i * 4) }));
      this.state = 1;
    } else if (this.state === 1 && this.t !== 0x50) {
      this.pages.forEach((p, i) => {
        if (i < 6 && i * 5 + 0xf <= this.t) {
          p.rot = Math.max(-0x8000, p.rot - (i === 0 ? 0x300 : 0x200));
          if (p.rot === -0x4200) p.z = f32(-1 - (8 - i) * f32(0.01));
        }
      });
      this.drawPages(w);
    } else if (this.state === 1 || this.state === 2) {
      this.state = 2;
      if (this.t === 300) {
        w.bossCard = w.gameMode === 4 ? 0xb4 : 0; // FUN_00425150 (Boss mode: no card)
        w.bossCardBase = 0xe50;
        this.state = 3;
      } else {
        this.pages.forEach((p, i) => {
          if (i === 6) {
            if (p.s < f32(0.06)) {
              p.s = f32(p.s + f32(0.001));
              p.x = f32(p.x - 0.002);
              p.y = f32(p.y + 0.004);
            }
          } else p.s = Math.max(0, f32(p.s - f32(0.005)));
        });
        this.drawPages(w);
      }
    } else if (this.state === 3) {
      // FUN_00425370(0xe50, 0): one step of the card, held at 0x1f for 0x78 frames (DAT_005fa5c4); done after 0xb4
      let i = (w.bossCard ?? 0) + 1;
      if (i === 0x20 && this.hold > 0) {
        this.hold--;
        i = 0x1f;
      }
      w.bossCard = i;
      if (i > 0xb3) {
        w.bossCard = undefined;
        w.bossFile = undefined;
        this.dead = true;
        if (w.gameMode === 4 && w.bossMode) w.bossMode.bookDone = true; // boss mode: the intro is over, start the fight
        return;
      }
    }
    if ((this.state === 2 || this.state === 3) && this.t > 0x4f) {
      const alpha = Math.min(1, f32((this.t - 0x50) * f32(1 / 60)));
      w.bossFile = { sprites: [{ id: 0xd1, x: 344, y: 96, alpha }, { id: 0xdf, x: 492, y: 96, alpha }] };
    }
    this.t++;
  }

  private drawPages(w: World) {
    const inv = invert(w.view);
    for (const p of this.pages) {
      if (p.s <= 0) continue;
      const local = scaleLocal(rotateYLocal(translateLocal(identity(), p.x, p.y, p.z), p.rot & 0xffff), p.s, p.s, p.s);
      this.items.push({ model: p.model, world: mul(local, inv) });
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}

