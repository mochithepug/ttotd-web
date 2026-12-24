import { modelRef, Motion, poseCharacter, readCharacterTypes, readMotionTable, type Mat4, type PolModel } from '@ttotd/formats';
import type { Assets } from './assets';
import { hit, trianglesOf, type V3 } from './rays.ts';

/**
 * The Stage 1 boss's body (Stage 5's too), 0x2c0…0x2d0: its armour, rivets and axe are drawn as shiny metal (the port's
 * own, renderer METAL_FS), by their textures in char_adv04 — not its skin (6, 7) and clothes (11, 75 … 77).
 */
const ARMOUR = [3, 4, 5, 8, 9, 10, 12, 80];
/** Its skeleton, and a motion and frame with the arms hanging: the pose its shade is worked out in. */
const SKELETON = 0x44, POSE_MOTION = 942, POSE_FRAME = 200;

const isArmour = (id: number) => id >= 0x2c0 && id <= 0x2d0;
const shaded = new WeakMap<Assets, Promise<void>>();

/** Marks model `id`'s metal parts, before its upload. */
export function markMetal(m: PolModel, id: number) {
  if (isArmour(id)) m.metal = ARMOUR;
}

/** Works out the metal parts' shade (once for the whole body; it takes a while): a model uploaded before is to be uploaded again. */
export function shadeMetal(a: Assets, id: number): Promise<void> | undefined {
  if (!isArmour(id)) return undefined;
  let p = shaded.get(a);
  if (!p) shaded.set(a, (p = shade(a).catch((e) => console.warn('no shade for the armour:', e))));
  return p;
}

async function shade(a: Assets) {
  const type = readCharacterTypes(a.pe)[SKELETON], info = readMotionTable(a.pe).find((x) => x.id === POSE_MOTION);
  if (!type || !info) return;
  const pose = new Motion(await a.file(`mot/${info.file}`), info, type.joints).sample(Math.min(POSE_FRAME, info.frames - 1));
  const parts: { model: PolModel; world: Mat4 }[] = [];
  for (const { node, matrix } of poseCharacter(type, pose)) {
    const ref = modelRef(a.pe, node.model), model = ref && (await a.models(ref.file))[ref.index];
    if (model) parts.push({ model, world: matrix });
  }
  await shadeParts(parts, ARMOUR);
}

/** How far around a corner the body closes it in, in the game's units (the boss is some 40 tall), and how many test lines. */
const REACH = 9, RAYS = 32;

/** Writes `open` (1 free … 0 closed in by the other parts) to every corner of the meshes with these textures, in slices of some 4 ms. */
export async function shadeParts(parts: readonly { model: PolModel; world: Mat4 }[], textures: readonly number[]): Promise<void> {
  const tris = trianglesOf(parts), near = new Float32Array(tris.length);
  const golden = Math.PI * (3 - Math.sqrt(5)), d = new Float64Array(3);
  let since = performance.now();
  for (const { model, world: w } of parts) {
    const known = new Map<string, number>(); // corners shared by triangles
    for (const mesh of model.meshes) if (textures.includes(mesh.texture)) for (const prim of mesh.prims) {
      const v = prim.vertices, open = new Float32Array(v.length / 8);
      for (let i = 0; i < open.length; i++) {
        const key = v.subarray(i * 8, i * 8 + 6).join();
        let o = known.get(key);
        if (o === undefined) {
          if (performance.now() - since > 4) {
            await new Promise((done) => setTimeout(done, 0));
            since = performance.now();
          }
          const turn = (x: number, y: number, z: number, t: number): V3 => [0, 1, 2].map((k) => w[k]! * x + w[4 + k]! * y + w[8 + k]! * z + w[12 + k]! * t) as V3;
          const p = turn(v[i * 8]!, v[i * 8 + 1]!, v[i * 8 + 2]!, 1), n = turn(v[i * 8 + 3]!, v[i * 8 + 4]!, v[i * 8 + 5]!, 0);
          const l = Math.hypot(...n) || 1;
          for (let k = 0; k < 3; k++) p[k]! += ((n[k]! /= l) * 0.2);
          // only the triangles within reach and not all behind the surface
          let c = 0;
          for (let t = 0; t < tris.length; t += 9) {
            let far = false;
            for (let k = 0; k < 3 && !far; k++) {
              const x = tris[t + k]!, y = tris[t + 3 + k]!, z = tris[t + 6 + k]!;
              far = Math.min(x, y, z) > p[k]! + REACH || Math.max(x, y, z) < p[k]! - REACH;
            }
            for (let q = 0, behind = 0; q < 9 && !far; q += 3) {
              if ((tris[t + q]! - p[0]) * n[0] + (tris[t + q + 1]! - p[1]) * n[1] + (tris[t + q + 2]! - p[2]) * n[2] <= 0) far = ++behind === 3;
            }
            if (!far) for (let k = 0; k < 9; k++) near[c++] = tris[t + k]!;
          }
          // directions around the normal, more of them the straighter up (sphere points + normal)
          const some = near.subarray(0, c);
          let sum = 0;
          for (let r = 0; r < RAYS; r++) {
            const y = 1 - (2 * r + 1) / RAYS, s = Math.sqrt(1 - y * y);
            d[0] = n[0] + Math.cos(golden * r) * s;
            d[1] = n[1] + y;
            d[2] = n[2] + Math.sin(golden * r) * s;
            const dl = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1;
            for (let k = 0; k < 3; k++) d[k]! /= dl;
            sum += hit(some, p, d, REACH) / REACH; // a near part closes in more than a far one
          }
          known.set(key, (o = sum / RAYS));
        }
        open[i] = o;
      }
      prim.open = open;
    }
  }
}
