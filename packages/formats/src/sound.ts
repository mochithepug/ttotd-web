/**
 * Sound requests (`FUN_00495660(id)`): the id's top nibble picks the kind.
 *   0 an effect: the table @005cf858 — 332 entries of 0x34 bytes {u32 id, char[48] name} — → `Sound\SE\<name>`
 *     (e.g. 0x116a9 COMMON\BLOOD01_16.WAV). 0x100a0 stops (not a file).
 *   1 music: index id & 0xfff into the name table @005c8f68 (typing mode, DAT_00a3e760 = 0) or @005c8ec4 (the "_AR"
 *     versions, other modes) → `Sound\bgm\<name>` (1: ST1.WAV).
 *   2 a voice: entries of 0x24 bytes @005c8fba {i16 (−1: none), char[34] name} by id & 0xfff → `Sound\Voice\<name>`.
 *   8 stop (FUN_00495b30): 0x80000000 / 0x80000002 → FUN_004b8910(DAT_00a3bab0 = 0 / DAT_00a3bab4 = 1), which stops
 *     sound slot 0xf / 0x10 — the MUSIC / the VOICE (FUN_004c4c40(path, n, slot): music plays in slot 0xf, voices in
 *     0x10, effects 0x11); 0x80000001 channels 1–3 (FUN_004c4b90(n, 0x1100a0)). Op 0x2e stops the voice with
 *     0x80000002 while a scene is skipped, and scripts send it after starting a stage's music.
 * After the effects, the looping effects @005d3bc8 (u32 ids to 0xffffffff) and, 0xb8 bytes on (@005d3c80), each one's
 * "_OFF" id: a loop id plays looping (FUN_004c4c40(path, 1, …)), its _OFF id (a name with no file, e.g.
 * STAGE1_SE\RAIN3ST_44_OFF.WAV) stops it (FUN_004c4b90(0, 0x300a0, 0)).
 */
import type { PeImage } from './pe.ts';

export interface SoundTables {
  effects: Map<number, string>;
  /** Looping effect id → its _OFF id, and back. */
  loops: Map<number, number>;
  offs: Map<number, number>;
  music: (string | undefined)[];
  musicAR: (string | undefined)[];
  voices: (string | undefined)[];
}

export type SoundRequest =
  | { kind: 'effect' | 'music' | 'voice'; path: string; loop: boolean }
  | { kind: 'stop'; what: 'music' | 'voice' }
  | { kind: 'stopLoop'; loop: number }
  | undefined;

const norm = (s: string) => s.replace(/\\+/g, '/');

function names(pe: PeImage, table: number, max: number): (string | undefined)[] {
  const out: (string | undefined)[] = [];
  for (let i = 0; i < max; i++) {
    try {
      const p = pe.u32(table + i * 4);
      out.push(p ? pe.cstr(p) : undefined);
    } catch {
      out.push(undefined);
    }
  }
  return out;
}

export function readSoundTables(pe: PeImage): SoundTables {
  const effects = new Map<number, string>();
  for (let a = 0x005cf858; a < 0x005d3bc8; a += 0x34) effects.set(pe.u32(a), pe.cstr(a + 4));
  const voices: (string | undefined)[] = [];
  for (let i = 0; i < 0x800; i++) {
    const e = 0x005c8fba + i * 0x24;
    try {
      if (pe.i16(e) === -1) {
        voices.push(undefined);
        continue;
      }
      const n = pe.cstr(e + 2);
      if (!/\.wav$/i.test(n)) break;
      voices.push(n);
    } catch {
      break;
    }
  }
  const loops = new Map<number, number>(), offs = new Map<number, number>();
  for (let k = 0; k < 0xb8 / 4; k++) {
    const l = pe.u32(0x005d3bc8 + k * 4);
    if (l === 0xffffffff) break;
    const o = pe.u32(0x005d3c80 + k * 4);
    if (l >>> 28 === 0 && o >>> 28 === 0) {
      loops.set(l, o);
      offs.set(o, l);
    }
  }
  return { effects, loops, offs, music: names(pe, 0x005c8f68, 40), musicAR: names(pe, 0x005c8ec4, 40), voices };
}

/** FUN_00495660's file for `id` (typing mode's music table unless `arcadeMusic`). */
export function resolveSound(t: SoundTables, id: number, arcadeMusic = false): SoundRequest {
  const u = id >>> 0;
  switch (u >>> 28) {
    case 0: {
      const l = t.offs.get(u);
      if (l !== undefined) return { kind: 'stopLoop', loop: l };
      const n = t.effects.get(u);
      return n ? { kind: 'effect', path: `sound/SE/${norm(n)}`, loop: t.loops.has(u) } : undefined;
    }
    case 1: {
      const n = (arcadeMusic ? t.musicAR : t.music)[u & 0xfff];
      return n ? { kind: 'music', path: `sound/bgm/${norm(n)}`, loop: true } : undefined;
    }
    case 2: {
      const n = t.voices[u & 0xfff];
      return n ? { kind: 'voice', path: `sound/voice/${norm(n)}`, loop: false } : undefined;
    }
    case 8:
      if (u === 0x80000001) return undefined;
      return { kind: 'stop', what: u === 0x80000000 ? 'music' : 'voice' }; // 0x80000002: slot 0x10, the voice
  }
  return undefined;
}
