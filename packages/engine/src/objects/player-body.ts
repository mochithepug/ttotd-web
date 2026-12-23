/**
 * The player's body (re/notes/overview.md "The players' bodies"): a character made for each player at the stage
 * start (`FUN_004872b0`: DAT_00a14438[p], skeleton @005b99c0[p] = 57 "player1" / 58 "player2", motion
 * @005181c4[p] = 853). Each frame the player task (`FUN_00483770`) runs the body routine DAT_00a14440[p], then the
 * draw routine (`FUN_004844d0`): the rig is drawn while DAT_00a145c4[p] bit 0 is set, and its counter +1 always.
 * Routines:
 *   at the eye (`FUN_00486ca0`, the default and every fight's): placed at the player's eye — never shown.
 *   seated (camera mode 0x12 0 → `FUN_00486e60`: shown, motion 0x34b, then `FUN_00486ed0` each frame): on camera
 *     path 0x30 / 0x31 the car's object path 0x11f / 0x120 at camera time (0x31: up to time 0x104, then it stays),
 *     the seat T(path) · rotY(yaw) · (@00518230[p + players·2], 0, 0.239) — one player: (−4.6755, 0, 0.239), the
 *     driver's seat — y 0, yaw = the path's (0x31: + 0x8000); on path 0x32 it stays, and at time 0xc the get-out
 *     motion 0x342 (blend 5) starts and is held at its last frame (`FUN_00487100`).
 * Hidden (bit 0 cleared) by event ops 0x31 / 0x32 / 0x4D and when a fight starts; camera mode 0x10 sets the bit.
 * Two players: player 2's body (skeleton 58) is drawn only while their player task is the playing one (state 5,
 * FUN_00483770 runs FUN_004844d0); the seat x is @00518230[p + DAT_00a3b840 · 2]: one player −4.6755, two — player 1
 * −4.6755 (the driver), player 2 +4.6755.
 *   standing (camera mode 0x12 1 → `FUN_00487140`; Stage 2's block 6): at @00518248[p + (players − 1)·2], motion
 *     @00518274[p + players·2] — 0x37f (yaw 0xee05), its first frame until camera time 0x29, then to its last
 *     (`FUN_00487260`), picking up model 0x110f from frame 0x37 on (`FUN_004873d0`, joint 8); of two players the first
 *     stays on motion 0x372's first frame (yaw 0xf8e3, `FUN_00487240`).
 * `FUN_004873d0`'s extra for motion 0x353 is left out: no routine plays that motion.
 */
import { playerCount } from '../core/two-players.ts';
import { identity, rotateXLocal, rotateYLocal, rotateZLocal, scaleLocal, transformPoint, translateLocal } from '@ttotd/formats';
import type { DrawItem, GameObject, World } from '../core/object.ts';
import { CharacterRig, type Placement } from '../core/rig.ts';

const f32 = Math.fround;
type Routine = 'eye' | 'seatedStart' | 'seated' | 'hold' | 'standStart' | 'stand' | 'still';

export class PlayerBody implements GameObject {
  dead?: boolean;
  shown = false;
  routine: Routine = 'eye';
  readonly rig: CharacterRig;
  readonly place: Placement = { pos: [0, 0, 0], angles: [0, 0, 0] };
  private items: DrawItem[] = [];

  /** The player (DAT_00a14438[p]). */
  readonly player: number;

  constructor(w: World, skeleton = 57, motion = 853, player = 0) {
    this.player = player;
    this.rig = new CharacterRig(w.skeletons[skeleton]!, skeleton, motion, w.motions, w.skins[skeleton]);
  }

  /** Camera mode 0x12 [n] (FUN_0040de70). */
  setRoutine(n: number) {
    if (n === 0) this.routine = 'seatedStart';
    else if (n === 1) this.routine = 'standStart';
  }

  /** Ops 0x31 / 0x32 / 0x4D, a fight starting: hidden, back at the eye. */
  hide() {
    this.shown = false;
    this.routine = 'eye';
  }

  update(w: World) {
    this.runRoutine(w);
    // FUN_004844d0: drawn while shown; the counter goes on regardless
    this.items = [];
    const playing = this.player === 0 || (w.players?.[this.player]?.state ?? 'waiting') === 'playing';
    if (this.shown && !w.titleUp && playing) {
      const joints = this.rig.pose(this.place);
      this.items = [...this.rig.draw(), ...this.prop(joints[8]?.matrix), ...this.rig.shadow(this.place.pos)];
    }
    this.rig.counter++;
  }

  /** FUN_004873d0, motion 0x37f: model 0x110f where it stands, from frame 0x37 in the hand (joint 8). */
  private prop(hand: DrawItem['world'] | undefined): DrawItem[] {
    if (this.rig.motion !== 0x37f || !hand) return [];
    let m: DrawItem['world'];
    if (this.rig.counter < 0x37) {
      m = rotateYLocal(translateLocal(identity(), f32(-728.8), f32(36.01), f32(-1319.8)), this.place.angles[1]);
      m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(m, f32(-0.937), 0, f32(-7.9278)), 0xfb8d), 0xf476), 0x4133);
    } else m = rotateXLocal(rotateYLocal(rotateZLocal(translateLocal(hand, f32(0.1), -1.5, 0.5), 64000), 0x9c00), 0x1700);
    const s = f32(0.4);
    return [{ model: 0x110f, world: scaleLocal(m, s, s, s), lightSet: 1 }];
  }

  private runRoutine(w: World) {
    switch (this.routine) {
      case 'eye':
        // FUN_00486ca0: at the player's position (DAT_00a396a0)
        this.place.pos = [...(w.player ?? w.eye)];
        this.place.angles = [0, w.camYaw, 0];
        return;
      case 'seatedStart':
        // FUN_00486e60
        this.shown = true;
        this.rig.play(0x34b);
        this.routine = 'seated';
        return;
      case 'seated':
        return this.seated(w);
      case 'standStart': {
        // FUN_00487140
        const pe = w.pe, players = Math.max(1, playerCount(w));
        if (!pe) return;
        const a = 0x00518248 + (this.player - 2 + players * 2) * 0xc, still = players === 2 && this.player === 0;
        this.place.pos = [pe.f32(a), pe.f32(a + 4), pe.f32(a + 8)];
        this.place.angles = [0, still ? 0xf8e3 : 0xee05, 0];
        this.shown = true;
        this.rig.play(pe.i16(0x00518274 + (this.player + players * 2) * 2));
        w.prefetchModels?.([0x110f]);
        this.routine = still ? 'still' : 'stand';
        return;
      }
      case 'still':
        this.rig.counter = 0; // FUN_00487240
        return;
      case 'stand': {
        // FUN_00487260
        if (w.camTime < 0x29) this.rig.counter = 0;
        const F = w.motions.frames(this.rig.motion);
        if (this.rig.counter >= F - 1) this.rig.counter = F - 2;
        return;
      }
      case 'hold': {
        // FUN_00487100: the get-out motion held at its last frame
        const F = w.motions.frames(this.rig.motion);
        if (this.rig.counter === F - 1) this.rig.counter = F - 2;
        return;
      }
    }
  }

  /** FUN_00486ed0. */
  private seated(w: World) {
    const t = w.camTime;
    let path = -1, flip = 0;
    if (w.camPath === 0x30) path = 0x11f;
    else if (w.camPath === 0x31 && t <= 0x104) {
      path = 0x120;
      flip = 0x8000;
    }
    if (path >= 0) {
      const s = w.path(path, t);
      if (s) {
        const m = rotateYLocal(translateLocal(identity(), s.pos[0], s.pos[1], s.pos[2]), s.angles[1]);
        // @00518230[p + players · 2]
        const x = w.pe ? w.pe.f32(0x00518230 + (this.player + Math.max(1, playerCount(w)) * 2) * 4) : f32(-4.6755);
        const seat = transformPoint(m, [x, 0, f32(0.239)]);
        this.place.pos = [seat[0], 0, seat[2]];
        this.place.angles = [0, (s.angles[1] + flip) | 0, 0];
      }
    } else this.place.pos[1] = 0;
    if (w.camPath === 0x32 && t === 0xc) {
      this.rig.blendTo(0x342, 0, 5);
      this.routine = 'hold';
    }
  }

  draw(): DrawItem[] {
    return this.items;
  }
}
