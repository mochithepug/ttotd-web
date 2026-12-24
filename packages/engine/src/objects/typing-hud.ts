/**
 * The typing HUD of play (modes 0 / 1): the rank of each finished word, the PERFECT count and its gauge.
 *
 * Rank popup — the box's finish task `FUN_0040aa90` (FUN_0040aef0(box, 3), 0x5A frames). At its first frame:
 *   rank = 5 (none) for words of fewer than 2 characters (+0x98), word flag 0x10, or the challenge's flag 0x20
 *   (FUN_004b2730); else r = frames the player spent on the word (+0xa0[p]: 0 at the target's start FUN_004b3080, +1
 *   each frame it is the target, FUN_004b32f0, max 0x708) / (record value +0x9e · 0.01): < 200 → 0 (A), < 260 → 1,
 *   < 320 → 2, < 380 → 3, else 4 (E); `FUN_0040aeb0` adds @00597a60[rank] (40 30 20 20 20, a byte) and at 100 the
 *   game rank DAT_00a3b856 + 1. The popup sits at the box's position (x within ±(z / P) · 220), each frame
 *   `FUN_004adda0`: {x, y, z + 0.01, scale 1.2, alpha 1.5 − t / 90, sx, sy} fitted like a box of width 8
 *   (FUN_004affd0), "RANK" 0x1b80 at scale × 0.75, z − 0.01, then the letter (0x1cc3 + 0x1cc4 + rank). Over the last 15
 *   frames it narrows: sx = n / 15, sy = 15 / (n + 0.01) + 1 (n frames left).
 * PERFECT — DAT_00839c78[p]: + 1 per word finished without a wrong key (FUN_004b3b30, max 999; not with the
 *   challenge's flag 0x20), 0 on a wrong key (FUN_004b32f0, mode ≠ 5) or a word finished after one. Shown by
 *   `FUN_004ad520` at (−224, 132) on the 640×480 screen, depth 30: "PERFECT" 0x1cab, ones 0x1cb6 + n % 10, tens
 *   0x1cac + n / 10 (n ≤ 99). A new non-zero count: a shine for 16 frames (FUN_004ad8a0: the light turned by
 *   (16 − t)·0x400 − 0x2000 — the digits 4 and 8 frames behind); back to 0: 0x1ca5 blinking (t & 8) for 80 frames.
 * Gauge — `FUN_004adb50` at (−310, 154): each change of the count adds the new count to a sum; past the threshold
 *   (400, then + 100 each time; FUN_004ada70) the sum restarts and the player gets a life (FUN_00484aa0, up to
 *   DAT_00a11340 = 5; else FUN_00484b00, which counts nothing) with the "1UP" 0x11b3 + frame (FUN_004ad980 → FUN_004ad9d0,
 *   51 frames at view (−1.879, 1.597, −5.12), rotZ 0x8000, scale 0.1). Bar 0x1c28, the sum 0x1c27 (x scale
 *   (sum − 1) / threshold) and the shown sum 0x1c26 (a step towards the sum every other frame).
 * Glass — the box breaks (`FUN_0040a330`, FUN_0040aa90's first frame): its position fitted like the box (FUN_004affd0,
 *   the scale left at size · 0.95), then 5 rows (r = 1 … −3) of `width` shards (task `FUN_0040a550`, 60 frames): at
 *   (x + (c + k) · s · 0.75, y + r · s · 0.75, z) for k = width / 2 down by 1 (c = (width − 1) / 2 − width / 2), scale
 *   (1 − (rand % 25) · 0.01) · s, speed (k · 0.05, (rand % 5) · 0.07, (rand % 5) · −0.05), spins ((rand % 20) ·
 *   0x2000 / 90, (rand % 80) · …, (rand % 20) · …), model 0xd56 + rand % 5. Each frame: vy −= 0.01, moved, turned
 *   rotX · rotY · rotZ, sized by depth like a box, alpha 1 − (t / 60)².
 * All drawn in FUN_004aeae0 while the letterbox is in play (mode 2) for a player in play or at the continue (states
 * 5 / 4), with FUN_004ad410: translate(p · 0.2), scale(sx · s · 0.08, sy · s · 0.08, s · 0.08), the box light
 * (rotY 0x2000 · rotX 0x2000).
 */
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, translateLocal, type Mat4 } from '@ttotd/formats';
import type { DrawItem, World } from '../core/object.ts';
import { fitToScreen } from './wordbox.ts';
import { addLife, statsOf } from '../core/stats.ts';

const f32 = Math.fround;
/** An overlay item in game view space; `light` = FUN_0046d780's angles for its light (default 0x2000, 0x2000). */
export interface HudItem extends DrawItem {
  light?: [number, number];
  /** The typing layer's white light at this level instead of 1 (FUN_004c2b30): a word box that can't be typed, dimmed. */
  lightLevel?: number;
}

export interface HudPos {
  x: number;
  y: number;
  z: number;
  s: number;
  alpha: number;
  sx: number;
  sy: number;
}

/** FUN_004ad410 (k = 0.2, s · 0.4) / FUN_004ad8a0 (k = 0.1, the light turned): one model of the HUD. */
export function hudModel(p: HudPos, model: number, toWorld: (m: Mat4) => Mat4, light?: [number, number]): HudItem {
  const k = light ? f32(0.1) : f32(0.2);
  const s = f32(p.s * f32(0.4));
  const sx = light ? s * k : f32(p.sx * s * k), sy = light ? s * k : f32(p.sy * s * k);
  const m = scaleLocal(translateLocal(identity(), p.x * k, p.y * k, p.z * k), sx, sy, s * k);
  const item: HudItem = { model, world: toWorld(m), overlay: true };
  if (p.alpha < 1) item.alpha = p.alpha;
  if (light) item.light = light;
  return item;
}

/** FUN_004ad520 / FUN_004adb50: (−30 / P) · (x, y) at depth 30 — (224, −132) is the upper left. */
function screenAt(x: number, y: number, projScale: number): HudPos {
  const r = f32(-30 / projScale);
  return { x: f32(r * x), y: f32(r * y), z: -30, s: 1, alpha: 1, sx: 1, sy: 1 };
}

/** The rank popup of a finished word (FUN_0040aa90). */
export class RankPopup {
  t = 0;
  readonly pos: [number, number, number];
  readonly rank: number;
  constructor(pos: [number, number, number], rank: number) {
    this.pos = pos;
    this.rank = rank;
  }

  /** FUN_004adda0 for this frame. */
  draw(projScale: number, toWorld: (m: Mat4) => Mat4, out: HudItem[], side = 0) {
    const n = 0x5a - this.t;
    const p: HudPos = { x: this.pos[0], y: this.pos[1], z: f32(this.pos[2] + f32(0.01)), s: f32(1.2), alpha: f32(1.5 - this.t * f32(1 / 90)), sx: 1, sy: 1 };
    if (n < 15) {
      p.sx = f32(n * f32(1 / 15));
      p.sy = f32(15 / (n + f32(0.01)) + 1);
    }
    fitToScreen(p, 8, projScale, side);
    const s = p.s;
    p.s = f32(s * 0.75);
    p.z = f32(p.z - f32(0.01));
    out.push(hudModel(p, 0x1b80, toWorld));
    p.s = s;
    p.z = f32(p.z + f32(0.01));
    if (this.rank < 5) {
      out.push(hudModel(p, 0x1cc3, toWorld));
      out.push(hudModel(p, 0x1cc4 + this.rank, toWorld));
    }
  }
}

/** One glass piece of a broken box (FUN_0040a550). */
interface Shard {
  t: number;
  pos: [number, number, number];
  vel: [number, number, number];
  rot: [number, number, number];
  spin: [number, number, number];
  scale: number;
  model: number;
}

/** One player's PERFECT count and gauge (the arrays DAT_00839c78[p], DAT_008395a0[p] …, DAT_00839580[p] …). */
class PlayerHud {
  /** DAT_00839c78[p]: the PERFECT count. */
  perfect = 0;
  /** FUN_004ad520's state: the count last seen (DAT_008395a0), its timer (…a8), "broken" (…b0). */
  seen = 0;
  timer = 0;
  broken = false;
  /** FUN_004adb50's state: threshold (DAT_00839580), count seen (…588), shown sum (…590), sum (…598). */
  threshold = 400;
  gaugeSeen = 0;
  shown = 0;
  sum = 0;
  /** "1UP" effects (FUN_004ad980): their frame. */
  oneUps: number[] = [];
  /** Shown this frame (FUN_004aeae0: the player in state 5 / 4). */
  on = false;
}

export class TypingHud {
  /** The broken boxes' glass (FUN_0040a330). */
  private shards: Shard[] = [];
  /** DAT_005f1bec: the rank points of finished words (a byte). */
  private rankPoints = 0;
  /** Each player's PERFECT and gauge. */
  private readonly ps = [new PlayerHud(), new PlayerHud()] as const;
  /** Player 1's PERFECT count. */
  get perfect(): number {
    return this.ps[0].perfect;
  }
  set perfect(v: number) {
    this.ps[0].perfect = v;
  }
  /** FUN_004aeae0's Drill-mode choice: PERFECT (FUN_004ad520) and the gauge (FUN_004adb50) shown and kept. */
  private perfectOn = true;
  private gaugeOn = true;
  popups: RankPopup[] = [];
  /** Shown this frame (FUN_004aeae0's conditions; the how-to-play screen 9 draws it always, FUN_004aefb0). */
  private on = false;
  /** The how-to-play's gauge demonstration (FUN_004adab0(n)): the shown sum's bar at x scale n · 0.01, on top. */
  fill?: number;

  /** FUN_004ad980: the "1UP" effect. */
  oneUp(p = 0) {
    this.ps[p === 0 ? 0 : 1].oneUps.push(0);
  }

  /** FUN_004b3b30: a word finished by player `p` — `missed` when a wrong key came while it was their target. */
  wordFinished(missed: boolean, challenge: boolean, p = 0) {
    const h = this.ps[p === 0 ? 0 : 1];
    if (missed) h.perfect = 0;
    else if (!challenge) h.perfect = Math.min(999, h.perfect + 1);
  }

  /** FUN_004b32f0: a wrong key from player `p` (outside mode 5). */
  miss(p = 0) {
    this.ps[p === 0 ? 0 : 1].perfect = 0;
  }

  /** FUN_0040aa90's first frame: the rank, its points (FUN_0040aeb0) and the popup. */
  /** Returns the rank (0–4 = A–E, 5 none) — FUN_0040aa90's +0x48, also for the statistics. */
  rankWord(w: World, pos: [number, number, number], chars: number, value: number, frames: number, noRank: boolean, p = 0): number {
    let rank = 5;
    if (chars >= 2 && !noRank) {
      const r = f32(frames / f32(value * f32(0.01)));
      rank = r < 200 ? 0 : r < 260 ? 1 : r < 320 ? 2 : r < 380 ? 3 : 4;
      this.rankPoints = (this.rankPoints + [40, 30, 20, 20, 20][rank]!) & 0xff;
      // DAT_005f1be4 / DAT_005f1bdc: the word's typing frames and its keys − 1 (words longer than one)
      const st = statsOf(w, p);
      st.typeFrames += frames;
      st.typeKeys += chars - 1;
      if (this.rankPoints >= 100) {
        if (w.words) w.words.rank++;
        this.rankPoints = 0;
      }
    }
    const lim = f32(f32(pos[2] / w.projScale) * (220 + (w.sideRoom ?? 0)));
    let x = pos[0];
    if (x <= -lim) {
      if (x < lim) x = lim;
    } else x = -lim;
    const popup = new RankPopup([x, pos[1], pos[2]], rank);
    // Drill mode's Typing Speed 1 (block 0x19): the popup starts at frame 0x46 — only its last 20 frames show
    if (w.drill && w.block === 0x19) popup.t = 0x46;
    // … and Typing Speed 2 (block 9) and Reflex 2 (0x11) sound a word: 0x3616a9, below rank B in block 9 0x5417a9
    if (w.drill && (w.block === 9 || w.block === 0x11)) w.sound?.(w.block === 9 && rank > 1 ? 0x5417a9 : 0x3616a9);
    this.popups.push(popup);
    return rank;
  }

  /** FUN_0040a330: break a box (game view position ×10, frame width +0xa4, size +0x40) into glass. */
  shatter(w: World, pos: [number, number, number], width: number, size: number) {
    const s = f32(size * f32(0.95));
    const p = { x: pos[0], y: pos[1], z: pos[2], s };
    fitToScreen(p, width, w.projScale, w.sideRoom);
    const c = Math.trunc((width - 1) / 2) - Math.trunc(width / 2);
    for (let r = 1; r > -4; r--) {
      for (let k = Math.trunc(width / 2), n = width; n > 0; n--, k--) {
        const scale = f32(f32(1 - (w.rand() % 25) * f32(0.01)) * s);
        const vy = f32((w.rand() % 5) * f32(0.07)), vz = f32((w.rand() % 5) * f32(-0.05));
        const spin: [number, number, number] = [0, 0, 0];
        spin[0] = Math.trunc(((w.rand() % 20) * 0x2000) / 0x5a);
        spin[1] = Math.trunc(((w.rand() % 80) * 0x2000) / 0x5a);
        spin[2] = Math.trunc(((w.rand() % 20) * 0x2000) / 0x5a);
        const model = (w.rand() % 5) + 0xd56;
        this.shards.push({
          t: 0,
          pos: [f32((c + k) * s * f32(0.75) + p.x), f32(r * s * f32(0.75) + p.y), p.z],
          vel: [f32(k * f32(0.05)), vy, vz],
          rot: [0, 0, 0],
          spin,
          scale,
          model,
        });
      }
    }
  }

  update(w: World) {
    // FUN_0040a550
    for (const g of this.shards) {
      if (++g.t > 0x3c) continue;
      g.vel[1] = f32(g.vel[1] - f32(0.01));
      for (const i of [0, 1, 2] as const) {
        g.pos[i] = f32(g.pos[i] + g.vel[i]);
        g.rot[i] += g.spin[i];
      }
    }
    this.shards = this.shards.filter((g) => g.t <= 0x3c);
    for (const p of this.popups) p.t++;
    this.popups = this.popups.filter((p) => p.t <= 0x5a);
    for (const h of this.ps) h.oneUps = h.oneUps.map((f) => f + 1).filter((f) => f < 0x33);
    // FUN_004ad9d0: 0x3b17a9 as a "1UP" shows its frame 0xf
    for (const h of this.ps) for (const f of h.oneUps) if (f === 0xf) w.sound?.(0x3b17a9);
    // (not during Arcade's chapter select: the exe's player is not in play there)
    // FUN_004aeae0: only with the letterbox gone (mode 2) and DAT_00a14048 & 0x18 clear (barsHidden: a drill's briefing,
    // its end); in Drill mode PERFECT only in blocks 0xf / 0xd, the gauge only in 0xf; each player in state 5 / 4
    this.on = w.screen === 9 || (w.hud?.mode === 2 && !w.barsHidden && !w.arcade?.live && !w.lesson);
    const drill = w.drill ? w.block ?? -1 : -1;
    this.perfectOn = drill < 0 || drill === 0xf || drill === 0xd;
    this.gaugeOn = drill < 0 || drill === 0xf;
    // FUN_004adaa0 (Drill mode's blocks 0xf / 0x11): the threshold set
    if (w.gaugeThreshold !== undefined) {
      this.ps[0].threshold = w.gaugeThreshold;
      w.gaugeThreshold = undefined;
    }
    this.ps.forEach((h, p) => {
      const s = w.players?.[p];
      const state = s ? (s.state ?? 'playing') : p === 0 ? 'playing' : 'waiting';
      h.on = this.on && (w.screen === 9 ? p === 0 : state === 'playing' || state === 'continue');
      if (!h.on || !this.perfectOn) return;
      // FUN_004ad520
      const n = h.perfect;
      if (h.seen !== n) {
        if (n === 0) {
          h.broken = true;
          h.timer = 0x50;
        } else {
          w.sound?.(0x3616a9); // the PERFECT count went up
          h.timer = 0x10;
          h.broken = false;
        }
        h.seen = n;
      }
      if (h.timer !== 0 && --h.timer === 0) h.broken = false;
      if (!this.gaugeOn) return;
      // FUN_004adb50
      if (n !== h.gaugeSeen) {
        h.gaugeSeen = n;
        h.sum += n;
        if (h.threshold < h.sum) {
          h.shown = 0;
          h.sum = 0;
          h.threshold += 100;
          addLife(w, p); // FUN_00484aa0 (DAT_00a11340 = 5); else +150 points
          h.oneUps.push(0);
        }
      }
      if (w.frame & 2) {
        if (h.shown < h.sum) h.shown++;
        else if (h.shown > h.sum) h.shown--;
      }
    });
  }

  draw(w: World, toWorld: (m: Mat4) => Mat4): HudItem[] {
    const out: HudItem[] = [];
    for (const g of this.shards) {
      if (g.t === 0) continue;
      const z = g.pos[2];
      let s = g.scale;
      if (z < -32) s = f32((f32(-32 - z) / 32 + 1) * s);
      if (-28 < z) s = f32((1 - f32(z + 28) / 28) * s);
      const k = f32(0.1);
      let m = translateLocal(identity(), g.pos[0] * k, g.pos[1] * k, z * k);
      m = rotateZLocal(rotateYLocal(rotateXLocal(m, Math.trunc(g.rot[0]) & 0xffff), Math.trunc(g.rot[1]) & 0xffff), Math.trunc(g.rot[2]) & 0xffff);
      const f = g.t * f32(1 / 60);
      out.push({ model: g.model, world: toWorld(scaleLocal(m, s * k, s * k, s * k)), overlay: true, alpha: f32(1 - f * f) });
    }
    for (const p of this.popups) p.draw(w.projScale, toWorld, out, w.sideRoom);
    // widescreen: out at the sides (the 1UP is at depth 5.12)
    const out5 = ((w.sideRoom ?? 0) * 5.12) / w.projScale;
    this.ps.forEach((h, p) => {
      for (const f of h.oneUps) {
        // FUN_004ad9d0: view space, no 0.1 scale on the position but x; player 2's at +18.79 with models 0x11e5 …
        const m = scaleLocal(rotateZLocal(translateLocal(identity(), f32(f32(p === 0 ? -18.79 : 18.79) * f32(0.1)) + (p === 0 ? -out5 : out5), f32(1.597), f32(-5.12)), 0x8000), 0.1, 0.1, 0.1);
        out.push({ model: (p === 0 ? 0x11b3 : 0x11e5) + f, world: toWorld(m), overlay: true });
      }
      if (h.on && this.perfectOn) this.drawPlayer(w, h, p, toWorld, out);
    });
    return out;
  }

  /** FUN_004ad520 / FUN_004adb50 for player `p` (player 2's 436 px to the left: x 0xe0 / 0x136 − 0x1b4). */
  private drawPlayer(w: World, h: PlayerHud, pl: number, toWorld: (m: Mat4) => Mat4, out: HudItem[]) {
    const dx = pl === 0 ? (w.sideRoom ?? 0) : -0x1b4 - (w.sideRoom ?? 0);
    // FUN_004ad520: PERFECT and two digits (n ≤ 99); Drill mode's block 0xd three (n ≤ 999: the hundreds on the tens'
    // models, the tens on the ones', the ones 1.15 (@0058e3e8) further right)
    const three = !!w.drill && w.block === 0xd;
    const n = Math.min(three ? 999 : 99, h.perfect);
    const p = screenAt(224 + dx, -132, w.projScale);
    if (!h.broken) {
      const t = h.timer;
      const shine = (d: number): [number, number] | undefined => (t === 0 ? undefined : [((t + d) * 0x400 - 0x2000) | 0, 0]);
      out.push(hudModel(p, 0x1cab, toWorld, shine(0)));
      if (three) {
        out.push(hudModel(p, (Math.trunc(n / 100) % 10) + 0x1cac, toWorld, shine(4)));
        out.push(hudModel(p, (Math.trunc(n / 10) % 10) + 0x1cb6, toWorld, shine(8)));
        out.push(hudModel({ ...p, x: f32(p.x + f32(1.15)) }, (n % 10) + 0x1cb6, toWorld, shine(12)));
      } else {
        out.push(hudModel(p, (n % 10) + 0x1cb6, toWorld, shine(8)));
        out.push(hudModel(p, Math.trunc(n / 10) + 0x1cac, toWorld, shine(4)));
      }
    } else if (h.timer & 8) out.push(hudModel(p, 0x1ca5, toWorld));
    // FUN_004adb50: the gauge
    if (!this.gaugeOn) return;
    const g = screenAt(310 + dx, -154, w.projScale);
    // render groups 8 / 9 / 10 (FUN_004c0260) put the three at one depth in that order: the shown sum (green) over
    // the sum (its yellow tip while the green catches up) over the bar. Here each later one a hair nearer the eye,
    // or they fight over the depth and flicker.
    out.push(hudModel(g, 0x1c28, toWorld));
    g.sx = f32((h.sum - 1) / h.threshold);
    g.z = f32(-30 + 0.05);
    out.push(hudModel(g, 0x1c27, toWorld));
    g.sx = f32(h.shown / h.threshold);
    g.z = f32(-30 + 0.1);
    out.push(hudModel(g, 0x1c26, toWorld));
    if (this.fill !== undefined) {
      // FUN_004adab0: render group 10 (FUN_004c0260), drawn after the gauge
      g.sx = f32(this.fill * f32(0.01));
      g.z = f32(-30 + 0.15);
      out.push(hudModel(g, 0x1c26, toWorld));
    }
  }
}
