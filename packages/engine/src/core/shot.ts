/**
 * The player's shot and its hit test (re/notes/overview.md "The player's shot").
 *
 * Typing: every key the targeted box takes points the player's cursor at the box's owner — its view anchor projected
 * to the screen, x = trunc(−P·ax / az), y = trunc(−P·ay / az) (`FUN_004b31f0`; P = DAT_00a11a10) — and a correct
 * letter pulls the trigger (DAT_00839c70[p] → `FUN_004b14e0` → the player task `FUN_004840a0` the next frame:
 * `FUN_00410820` makes the ray from the eye through the cursor).
 * The hit test `FUN_0040ed70` (after that frame's tasks): every object that registered this frame
 * (`FUN_0040f8c0`: view position +0x70 with z ≤ 0, radius +0x124 — characters per body part instead: each joint
 * model's bounding sphere, `FUN_0040ef00`) within its radius of the ray (`FUN_004109b0`), and the walls along the ray
 * (`FUN_0040f380`: the area collision meshes over 1000 units, `FUN_0040f4b0`); key trunc(−z·10) as unsigned, radix
 * sorted (stable): the nearest entry takes the shot (`FUN_0040f5b0`): a wall — an impact effect of its material (`FUN_0040f980`); an
 * object that owns a word box (+0x33 = 0xdc, `FUN_004ae920`) and is not already hit (flag 8) — nothing; anything else
 * — +0x34 |= the player's hit bit | 8. So typing at a zombie behind a prop knocks the prop.
 * Not ported: which body part a character takes (`+0x190`, only for owners without word flag 1).
 */
import { invert, lookAngles, mul, transformPoint } from '@ttotd/formats';
import { GroundEffect } from '../objects/effects.ts';
import type { World } from './object.ts';
import { CharacterRig } from './rig.ts';

type Vec3 = [number, number, number];
const f32 = Math.fround;

/** A sphere an object registers for the hit test (FUN_0040f8c0), in view space. */
export interface ShotTarget {
  view: Vec3;
  radius: number;
  /** The object hit (its +0x34 flags get the hit bit and 8). */
  obj: { flags: number };
}

/** An object that registers spheres for the shot (most props). */
export interface Shootable {
  shotTargets(w: World): ShotTarget[];
}

/** A shot of player `player` through screen point (x, y) (DAT_00a143d0 / d4). */
export interface Shot {
  player: number;
  x: number;
  y: number;
}

/** FUN_004b31f0: the cursor on the targeted owner's view anchor. */
export function cursorAt(anchor: readonly number[], projScale: number): { x: number; y: number } {
  const z = anchor[2]!;
  return { x: Math.trunc(-f32(f32(projScale * anchor[0]!) / z)), y: Math.trunc(-f32(f32(projScale * anchor[1]!) / z)) };
}

/**
 * A part's hit sphere in its joint's space (the part record's +0x7c..+0x84 and +0x78): not the model's bounds but the
 * exe's own table @004ef874[skeleton], 0x14 bytes a joint {model, centre, radius} (FUN_00474740 at the set-up). A
 * damaged part's model looks its own up in the rows after the joints' (from @00503464[skeleton], FUN_00436d30, then
 * those of skeleton 7 — 0xb for 0xd); none there: as it was. A part shot off (model 0 / 1) keeps its centre, radius 0.
 * undefined where the table has no row for the joint's model (some bosses).
 */
export function partSphere(rig: Pick<CharacterRig, 'joints' | 'skel' | 'modelOverride'>, joint: number, w: World): { center: Vec3; radius: number } | undefined {
  const pe = w.pe, base = rig.joints[joint]?.node.model ?? 0;
  const tableOf = (sk: number) => (pe && sk >= 0 && sk < 0x48 ? pe.u32(0x004ef874 + sk * 4) : 0);
  const table = tableOf(rig.skel);
  if (!pe || !table || joint < 1 || base <= 0) return undefined;
  const row = (a: number) => ({ center: [pe.f32(a + 4), pe.f32(a + 8), pe.f32(a + 12)] as Vec3, radius: pe.f32(a + 16) });
  let at = table + (joint - 1) * 0x14;
  if (pe.i32(at) !== base) return undefined;
  const now = rig.modelOverride.get(joint);
  if (now === undefined || now === base) return row(at);
  if (now <= 1) return { ...row(at), radius: 0 };
  for (const sk of [rig.skel, rig.skel === 0xd ? 0xb : 7]) {
    for (let a = tableOf(sk) + (pe.i16(0x00503464 + sk * 2) - 1) * 0x14; pe.i32(a) !== -1; a += 0x14)
      if (pe.i32(a) === now) {
        at = a;
        break;
      }
  }
  return row(at);
}

/** Body-part spheres of a character (FUN_0040ef00 → FUN_0040efd0), in view space. */
export function partTargets(obj: { flags: number; rig: CharacterRig }, w: World): ShotTarget[] {
  const out: ShotTarget[] = [];
  const rig = obj.rig;
  for (let j = 1; j < rig.joints.length; j++) {
    const p = rig.joints[j], model = rig.joints[j]?.node.model ?? 0;
    if (!p || model <= 0) continue;
    const b = partSphere(rig, j, w) ?? w.modelBounds?.(model);
    if (!b || b.radius === 0) continue;
    out.push({ view: transformPoint(mul(p.matrix, w.view), b.center) as Vec3, radius: b.radius, obj });
  }
  return out;
}

/** A joint's part centre in view space (the part record's +0x278..+0x280). */
export function partView(rig: CharacterRig, joint: number, w: World): Vec3 | undefined {
  const p = rig.joints[joint], model = p?.node.model ?? 0;
  if (!p) return undefined;
  const b = partSphere(rig, joint, w) ?? (model > 0 ? w.modelBounds?.(model) : undefined);
  return transformPoint(mul(p.matrix, w.view), b ? b.center : [0, 0, 0]) as Vec3;
}

/** What the objects registered this frame. */
export function collectTargets(objects: readonly unknown[], w: World): ShotTarget[] {
  const out: ShotTarget[] = [];
  for (const o of objects) {
    const x = o as { dead?: boolean; flags?: number; rig?: unknown; shotTargets?: (w: World) => ShotTarget[]; draw?: (w: World) => unknown[] };
    if (x.dead || (typeof x.flags === 'number' && x.flags & 0x8000)) continue; // FUN_0040f8c0: not flag 0x8000
    if (typeof x.shotTargets === 'function') out.push(...x.shotTargets(w).filter((t) => t.view[2] <= 0));
    else if (x.rig instanceof CharacterRig && typeof x.flags === 'number' && (x.draw?.(w).length ?? 0) > 0)
      out.push(...partTargets(x as { flags: number; rig: CharacterRig }, w));
  }
  return out;
}

/** Perpendicular distance of `c` from the line through the origin along `d` (unit). */
function rayDistance(c: Vec3, d: Vec3): number {
  const t = c[0] * d[0] + c[1] * d[1] + c[2] * d[2];
  return Math.hypot(c[0] - t * d[0], c[1] - t * d[1], c[2] - t * d[2]);
}

const depthKey = (z: number) => Math.trunc(f32(-f32(z * 10))) >>> 0;

/**
 * FUN_0040ed70 for one shot: the nearest registered sphere or wall along the ray takes it. Returns what was hit
 * (for tests): the object, 'wall', or undefined.
 */
export function resolveShot(shot: Shot, targets: readonly ShotTarget[], w: World, hasWordBox: (o: unknown) => boolean): unknown {
  const len = Math.hypot(shot.x, shot.y, w.projScale);
  const d: Vec3 = [shot.x / len, shot.y / len, -w.projScale / len];
  type Wall = NonNullable<ReturnType<NonNullable<World['segment']>>>;
  const hits: { key: number; obj?: { flags: number }; wall?: Wall }[] = [];
  for (const t of targets) if (rayDistance(t.view, d) <= t.radius) hits.push({ key: depthKey(t.view[2]), obj: t.obj });
  // walls: the collision meshes from the eye along the ray, 1000 units (the hit nearest the eye)
  if (w.segment) {
    const inv = invert(w.view);
    const o = transformPoint(inv, [0, 0, 0]), e = transformPoint(inv, d);
    const dirW = [0, 1, 2].map((k) => e[k]! - o[k]!);
    const far: Vec3 = [w.eye[0] + dirW[0]! * 1000, w.eye[1] + dirW[1]! * 1000, w.eye[2] + dirW[2]! * 1000];
    const hit = w.segment(far, [...w.eye]);
    // a door's / gate's own mesh (FUN_0040f200, flags 0x51) takes the shot like an object: hit bits | 8
    if (hit) hits.push({ key: depthKey(transformPoint(w.view, hit.point)[2]), obj: hit.owner, wall: hit });
  }
  if (!hits.length) return undefined;
  hits.sort((a, b) => a.key - b.key);
  const first = hits[0]!;
  const impact = () => {
    // FUN_0040f980: water (5 / 0x37) splashes towards the eye, the rest pitched as the face's normal, yaw 0
    const h = first.wall;
    if (!h) return;
    const n = h.normal ?? [0, 0, 1], wet = h.material === 5 || h.material === 0x37;
    w.addObject?.(new GroundEffect(w, { pos: [...h.point], kind: h.material, facing: wet ? 1 : 0, angles: [lookAngles(n[0], n[1], n[2])[0], 0] }));
  };
  if (!first.obj) {
    impact();
    return 'wall';
  }
  const o = first.obj;
  if (hasWordBox(o) && !(o.flags & 8)) return undefined;
  o.flags = (o.flags | (1 << (shot.player + 1)) | 8) >>> 0;
  impact();
  return o;
}
