/**
 * The port's own, not in the original: what comes off the Stage 1 boss's armour once it has cracked — smoke, lit from
 * below by the heat in the cracks, and a soft light behind him. The smoke goes on for a while after the heat is out.
 * Only what is seen: it uses none of the game's random numbers and nothing of the fight reads it.
 */
import { identity, invert, mul, rotateZLocal, scaleLocal, transformPoint, translateLocal, type Mat4 } from '@ttotd/formats';
import type { DrawItem, World } from '../core/object.ts';
import type { CharacterRig } from '../core/rig.ts';
import { partView } from '../core/shot.ts';

type Vec3 = [number, number, number];

/** Two flat squares, 1 wide and facing +z, that the web layer makes from the game's own dust and flare pictures. */
export const SMOKE_PUFF = 0x10000, HEAT_LIGHT = 0x10001;

/** The joints it rises from: the chest, the shoulders, the waist. */
const FROM = [1, 3, 1, 6, 1, 9];

interface Puff {
  pos: Vec3;
  drift: [number, number];
  roll: number;
  spin: number;
  age: number;
  life: number;
  hot: number;
}

export class ArmourHeat {
  private puffs: Puff[] = [];
  private due = 0;
  private made = 0;
  private smoke = 0;
  private seed = 1;
  items: DrawItem[] = [];

  private random() {
    this.seed = (this.seed * 16807) % 0x7fffffff;
    return this.seed / 0x7fffffff;
  }

  /** wear, glow: as drawn on the armour; lying: he is down, and it burns out. */
  update(w: World, rig: CharacterRig, wear: number, glow: number, lying: boolean) {
    const k = Math.max(0, Math.min(1, (wear - 0.45) / 0.5));
    this.smoke = lying ? Math.max(0, this.smoke - 1 / 300) : k;
    const back = invert(w.view), chest = rig.joints[1]?.node.model ?? 0;
    const size = (chest > 0 ? w.modelBounds?.(chest)?.radius : undefined) ?? 4;
    this.due += 0.28 * this.smoke;
    if (this.due >= 1) {
      this.due--;
      const j = FROM[this.made++ % FROM.length]!, v = partView(rig, j, w), m = rig.joints[j]?.node.model ?? 0;
      const r = (m > 0 ? w.modelBounds?.(m)?.radius : undefined) ?? size / 2;
      if (v) this.puffs.push({
        pos: transformPoint(back, [v[0] + (this.random() - 0.5) * r, v[1] + (0.2 + 0.7 * this.random()) * r, v[2] + r * 0.7]) as Vec3,
        drift: [(this.random() - 0.5) * 0.01 * size, (0.012 + 0.008 * this.random()) * size],
        roll: this.random() * 0x10000, spin: (this.random() - 0.5) * 300,
        age: 0, life: 60 + 35 * this.random(), hot: glow,
      });
    }
    this.items = [];
    const at = (p: Vec3, s: number, roll: number): Mat4 => mul(scaleLocal(rotateZLocal(translateLocal(identity(), ...p), roll & 0xffff), s, s, s), back);
    const c = glow > 0.02 ? partView(rig, 1, w) : undefined;
    if (c) this.items.push({ model: HEAT_LIGHT, world: at([c[0], c[1], c[2] - size], size * 6, 0), color: [0.55 * glow, 0.3 * glow, 0.18 * glow] });
    this.puffs = this.puffs.filter((p) => p.age < p.life);
    for (const p of this.puffs) {
      const t = p.age / p.life, hot = p.hot * Math.max(0, 1 - 4 * t);
      p.pos = [p.pos[0] + p.drift[0], p.pos[1] + p.drift[1], p.pos[2]];
      p.roll += p.spin;
      p.age++;
      // quickly there, slowly gone; grey, and orange while it is still in the light of the cracks
      this.items.push({
        model: SMOKE_PUFF, world: at(transformPoint(w.view, p.pos) as Vec3, size * (0.4 + 1.4 * t), p.roll),
        alpha: 0.85 * Math.min(1, t * 5) * (1 - t), color: [0.5 + 0.35 * hot, 0.48 + 0.02 * hot, 0.46 - 0.18 * hot],
      });
    }
  }
}
