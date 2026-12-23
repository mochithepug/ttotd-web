import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { PeImage, readSoundTables, resolveSound } from '@ttotd/formats';
import { loadScene } from './scene.ts';

const dir = process.env.TTOTD_DIR;

/** The game folder's files, lower-cased (the web's GameFS matches case-insensitively). */
function files(root: string): Set<string> {
  const out = new Set<string>();
  const walk = (d: string, rel: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n), r = rel ? `${rel}/${n}` : n;
      if (statSync(p).isDirectory()) walk(p, r);
      else out.add(r.toLowerCase());
    }
  };
  walk(root, '');
  return out;
}

describe.skipIf(!dir)('sounds (formats/sound.ts, real data)', () => {
  it('FUN_00495660: effect, music and voice ids resolve to the WAVs of the game folder', () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const t = readSoundTables(pe), have = files(dir!);
    expect(t.effects.size).toBe(332);
    const at = (id: number) => resolveSound(t, id);
    expect(at(0x116a9)).toEqual({ kind: 'effect', path: 'sound/SE/COMMON/BLOOD01_16.WAV', loop: false });
    expect(at(0x10000001)).toEqual({ kind: 'music', path: 'sound/bgm/ST1.WAV', loop: true });
    expect(at(0x80000000)).toEqual({ kind: 'stop', what: 'music' });
    // FUN_004b8910(1): slot 0x10, the voice (skipping a scene sends it: it must not end the stage's music)
    expect(at(0x80000002)).toEqual({ kind: 'stop', what: 'voice' });
    // every effect is a file, except the _OFF ids: they stop their loops (@005d3bc8 / @005d3c80)
    const missing = [...t.effects].filter(([id, n]) => !t.offs.has(id) && !have.has(`sound/se/${n.replace(/\\+/g, '/')}`.toLowerCase()));
    expect(missing).toEqual([]);
    expect(at(0x2218a9)).toEqual({ kind: 'stopLoop', loop: [...t.loops].find(([, o]) => o === 0x2218a9)![0] });
    expect(existsSync(join(dir!, 'sound'))).toBe(true);
  });

  it("every sound Stage 1's script and dialogue ask for is a file in the folder", () => {
    const pe = new PeImage(new Uint8Array(readFileSync(join(dir!, 'Tod_e.exe'))));
    const t = readSoundTables(pe), have = files(dir!);
    const asked = new Set<number>();
    for (const block of [0, 1, 3, 4, 13, 14]) {
      const s = loadScene(dir!, 1, block, Infinity);
      (s.player.opts as { sound?: (id: number) => void }).sound = (id) => void asked.add(id);
      for (let f = 0; f < 60 * 40 && !s.player.done; f++) {
        for (const b of s.boxes.boxes) if (b.shown && b.typed === 0 && b.word && f % 25 === 0) {
          s.type(b.word);
          break;
        }
        s.step();
      }
    }
    expect(asked.size).toBeGreaterThan(5);
    const bad = [...asked].filter((id) => {
      const r = resolveSound(t, id);
      return r?.kind !== 'stop' && r?.kind !== 'stopLoop' && !(r && have.has(r.path.toLowerCase()));
    });
    expect(bad.map((x) => x.toString(16))).toEqual([]);
  }, 60000); // six blocks played: slow when the whole suite runs at once
});
