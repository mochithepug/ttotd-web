/**
 * A debug start part-way through a stage that is played, not guessed: the stage runs from its beginning to the wanted
 * block with a simple typist (a word every half second), undrawn, so everything the earlier blocks placed is there as in
 * a real game (Stage 5's car, broken scenery, flags). Then the lives, the counts and the rank go back to the start's.
 * EventPlayer.prime is the short way: only the lasting state, no objects but the last block's props.
 */
import type { EventPlayer } from '@ttotd/formats';
import type { FrameStepper } from './frame.ts';
import type { GameObject, World } from './object.ts';
import type { WordBoxes } from '../objects/wordbox.ts';
import { Civilian } from '../objects/t10-civilian.ts';
import { statsOf } from './stats.ts';

/** More frames than any stage takes, and than any one script (the last boss's fight: about 10000). */
const LIMIT = 60000, SCRIPT_LIMIT = 15000;

/**
 * A branch was taken against the play's own (she lived where the route needs her dead, or the other way): the block's
 * civilians get 600 frames to go by themselves (leaving, they turn the letterbox off), then they are taken away — one
 * whose cue never comes on this route would stay for ever, and the scripts wait for them.
 */
class Leftovers implements GameObject {
  dead?: boolean;
  private left = 600;
  private readonly people: Civilian[];
  constructor(people: Civilian[]) {
    this.people = people;
  }
  update(w: World) {
    if (this.left-- > 0) return;
    const stay = this.people.filter((c) => !c.dead);
    for (const c of stay) c.remove(w);
    if (stay.length && w.hud?.mode === 4) w.setHudMode?.(1); // (she would have, going)
    this.dead = true;
  }
  draw() {
    return [];
  }
}

export class QuickRun {
  frames = 0;
  private readonly player: EventPlayer;
  private readonly world: World;
  private readonly boxes: WordBoxes;
  private readonly stepper: FrameStepper;
  private readonly block: number;
  private readonly restore: () => void;

  /** The route must exist (EventPlayer.takeRoute(block)); the player is started at block 0. */
  constructor(player: EventPlayer, world: World, boxes: WordBoxes, stepper: FrameStepper, block: number) {
    [this.player, this.world, this.boxes, this.stepper, this.block] = [player, world, boxes, stepper, block];
    const players = structuredClone(world.players ?? []), run = structuredClone(world.run), rank = world.words?.keepRank();
    const stats = players.map((_, p) => structuredClone(statsOf(world, p)));
    const saved = [world.civiliansSaved, world.civiliansSeen, world.rescues] as const;
    this.restore = () => {
      players.forEach((p, i) => Object.assign(world.players![i]!, p));
      stats.forEach((s, p) => Object.assign(statsOf(world, p), s));
      if (run && world.run) Object.assign(world.run, run);
      if (rank) world.words?.putRank(rank);
      [world.civiliansSaved, world.civiliansSeen, world.rescues] = saved;
      stepper.keys.length = 0;
    };
  }

  /** The block is reached. */
  get arrived() {
    return this.player.block === this.block;
  }

  /** It never will be. */
  get failed() {
    return !this.arrived && (this.player.done || this.frames >= LIMIT || this.frames - this.scriptAt >= SCRIPT_LIMIT);
  }
  /** The script running and the frame it began. */
  private script = -1;
  private scriptAt = 0;

  /** One frame of the run; `step` steps the game. */
  frame(step: () => void) {
    this.type();
    if (this.script !== this.player.sceneCount) [this.script, this.scriptAt] = [this.player.sceneCount, this.frames];
    const people = this.stepper.objects.map((o) => o.obj).filter((o) => o instanceof Civilian), diverted = this.player.diverted;
    step();
    if (this.player.diverted !== diverted && people.length) this.stepper.objects.push({ obj: new Leftovers(people), type: -1 });
  }

  /** Before each frame: the lives kept up, and now and then a word typed. */
  private type() {
    for (const p of this.world.players ?? []) p.lives = 5;
    const f = this.frames++;
    if (f % 30 !== 0 || this.stepper.keys.length) return;
    const open = this.boxes.boxes.filter((b) => b.shown && b.word && !(b.owner.wordFlags & 0x10000)); // (not the dimmed ones)
    // (the Stage 3 boss's quiz: the right answer)
    const box = open.find((b) => b.typed > 0) ?? open.find((b) => this.world.stage === 3 && b.owner.wordFlags & 0x1000000) ?? open[(f / 30) % Math.max(1, open.length)];
    if (box) this.stepper.keys.push(...[...box.word!].slice(box.typed).filter((c) => c !== ' ').map((c) => c.toUpperCase()));
  }

  /** At the block: the game goes on from here as if it had just begun. */
  finish() {
    this.restore();
  }
}
