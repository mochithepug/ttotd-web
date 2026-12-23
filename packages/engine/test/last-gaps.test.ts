/** Lessons' held keys and UK keyboard, a crawling half's fall, shadows on the floor, Training's lives for two. */
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KeyPrompt, newLessonState } from '../src/objects/lesson.ts';
import { TrainingTask } from '../src/objects/training.ts';
import { Furniture } from '../src/objects/t33-small.ts';
import { Zombie } from '../src/index.ts';
import type { World } from '../src/core/object.ts';
import { loadScene } from './scene.ts';

const DIR = process.env.TTOTD_DIR ?? '';
const run = existsSync(`${DIR}/Tod_e.exe`) ? describe : describe.skip;

function prompt(c: string, uk = false) {
  const w = loadScene(DIR, 1, 1).world, st = newLessonState();
  st.id = 1;
  st.uk = uk;
  st.kb = { state: 4 } as never;
  w.sceneSkipped = false;
  w.enemies = 0;
  w.sprites2d = [];
  const p = new KeyPrompt(0, c, st, w);
  const step = (key?: string) => {
    w.key = key;
    p.update(w);
  };
  return { w, st, p, step };
}

run('the last gaps', () => {
  it('a typed prompt waits until every key is let go, then 12 frames', () => {
    const { w, st, p, step } = prompt('F');
    st.held.set('KeyF', 'F');
    step('F');
    for (let f = 0; f < 100; f++) step();
    expect(p.dead).toBeFalsy();
    st.held.clear();
    step();
    for (let f = 0; f < 5; f++) step();
    st.shiftL = true; // Shift down: from the start again
    step();
    st.shiftL = false;
    step();
    for (let f = 0; f < 11; f++) step();
    expect(p.dead).toBeFalsy();
    step();
    expect(p.dead).toBe(true);
    expect(w.enemies).toBe(0);
  });

  it('the UK keyboard asks for the other Shift and lights its own keys', () => {
    // '@' is Shift + 2 (left) on the US keyboard, Shift + ' (right) on the UK one
    const us = prompt('@'), uk = prompt('@', true);
    us.step();
    uk.step();
    expect([...us.st.keyColor.keys()]).toContain(0x1c17);
    expect([...uk.st.keyColor.keys()]).toContain(0x1cf2);
    // the pound sign (0x7f) is a key there
    const pound = prompt('\x7f', true);
    pound.step('\x7f');
    expect(pound.st.total).toBe(1);
  });

  it('a crawling half over a drop falls, bounces, lands and walks on; its shadow waits on the floor', () => {
    const s = loadScene(DIR, 2, 22, Infinity, true);
    s.world.stage = 2;
    let z: Zombie | undefined;
    for (let f = 0; f < 3000 && !(z && z.behaviour === 1); f++) {
      const box = f % 30 === 0 && !s.stepper.keys.length && s.boxes.boxes.find((b) => b.shown && b.word && (b.owner as Zombie).kind !== 4);
      if (box) s.type([...box.word!].slice(box.typed).filter((c) => c !== ' ').join(''));
      s.step(false);
      z = s.objects.map((o) => o.obj).find((o): o is Zombie => o instanceof Zombie && o.skeleton === 0xc && o.kind === 4) ?? z;
    }
    expect(z).toBeDefined();
    const w: World = Object.create(s.world), sounds: number[] = [], seen: number[] = [];
    const floor = z!.place.pos[1] - 40;
    w.floorAt = () => floor;
    w.sound = (id) => void sounds.push(id);
    [z!.behaviour, z!.state] = [1, 0];
    z!.flags &= ~0xa0000;
    let last = z!.place.pos[1], shadow: number | undefined;
    for (let f = 0; f < 400 && !(seen.includes(11) && z!.behaviour !== 11); f++) {
      z!.update(w);
      seen.push(z!.behaviour);
      if (z!.behaviour === 11 && z!.place.pos[1] > floor + 5) shadow = z!.draw().find((d) => d.model === 0x110d)?.world[13];
      expect(z!.place.pos[1]).toBeGreaterThanOrEqual(floor);
      last = z!.place.pos[1];
    }
    expect(seen).toContain(11);
    expect(shadow).toBeCloseTo(floor + 0.1, 3);
    expect(sounds).toContain(0x2a16a9);
    expect(last).toBeCloseTo(floor, 3);
    expect(z!.behaviour).toBe(1);
  }, 60000);

  it('the chair pushes others only when pushed itself', () => {
    const tail = new Uint8Array(0x10), dv = new DataView(tail.buffer);
    dv.setInt32(4, -1, true);
    dv.setFloat32(8, 4, true);
    const chair = new Furniture({ type: 0x33, param: 0, hp: 4, kind: 0, skeleton: 0, pos: [0, 0, 0], angles: [0, 0, 0], source: 'stage', tail } as never);
    const other = { flags: 1, pushSphere: () => undefined } as { flags: number; pushSphere: () => undefined; pushedBy?: unknown };
    const w = { flags: [], camTime: 0, pushList: [{ obj: other, flags: 1, centre: [2, 4, 0], radius: 4 }] } as unknown as World;
    chair.update(w);
    expect(other.pushedBy).toBeUndefined();
    chair.pushedBy = { by: other as never, depth: 1, dir: [1, 0, 0] };
    chair.update(w);
    expect(other.pushedBy).toBeDefined();
  });

  it('Training keeps both players at 4 lives, or the one in play', () => {
    const w = loadScene(DIR, 1, 1).world;
    for (const [states, lives] of [[['playing', 'playing'], [4, 4]], [['out', 'playing'], [1, 4]], [['playing', 'out'], [4, 1]]] as const) {
      const players = states.map((state) => ({ lives: 1, grace: 0, state }));
      w.players = players as never;
      new TrainingTask({ msg: 0 } as never, w).update(w);
      expect(players.map((p) => p.lives)).toEqual(lives);
    }
  });
});
