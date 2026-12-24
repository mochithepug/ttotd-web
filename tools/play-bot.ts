// Plays every block of a stage headless and reports what a player would call a bug.
// Run them all: npm run scan. One: TTOTD_DIR=<game folder> node --experimental-transform-types tools/play-bot.ts <stage> <good|slow|none|late|scenery|noscenery> [first block] [last block]
//
// Each block is entered from the one before it, as a player does (start at every block, go on where its outcome leads).
// late: lets a fight with people in it run 20 s first; scenery / noscenery: words on things first / never.
// It knows nothing of how the port is meant to work: it types the words on the screen and notes, per kind of enemy,
//   words    how many words one of them took          hit-typed   hits from one whose word had been typed
//   hit-unseen   hits from one that never showed a word    ghost   a word on something dead or not drawn
//   unseen   a word on something out of sight              stuck   a fight with nothing to type
//   same-letter  two open words starting alike           nan / error
//   unfinished   still in one block after MAX frames (env, 6000: a boss needs more — try 25000)
// `missed`: the roads no run took. A rule's third road is the arcade's (things to shoot): the PC game never takes it.
import { existsSync } from 'node:fs';
import { loadScene } from '../packages/engine/test/scene.ts';

const dir = process.env.TTOTD_DIR!, stage = Number(process.argv[2]), style = process.argv[3] ?? 'good';
if (!existsSync(`${dir}/Tod_e.exe`)) throw new Error('TTOTD_DIR?');
const from = Number(process.argv[4] ?? 0), to = Number(process.argv[5] ?? 99);
const every = style === 'slow' ? 14 : 5, MAX = Number(process.env.MAX ?? 6000);

type Any = any;
const kindOf = (o: Any) => (o ? `${o.constructor.name}${o.skeleton !== undefined ? `/s${o.skeleton}k${o.kind}` : o.kind !== undefined ? `/k${o.kind}` : ''}` : '?');
const notes = new Map<string, { n: number; at: string }>();
let quiet = false;
const note = (k: string, at: string) => {
  if (quiet) return;
  const e = notes.get(k);
  if (e) e.n++;
  else notes.set(k, { n: 1, at });
};
const edges = new Set<string>();
const words = new Map<string, Map<number, number>>();
const total = loadScene(dir, stage, 0, Infinity).player as Any;
const nBlocks = total.opts?.rules?.length ?? 64;

for (let block = from; block <= Math.min(to, nBlocks - 1); block++) {
  if (!total.opts.rules[block]) continue;
  let s: ReturnType<typeof loadScene>;
  try {
    s = loadScene(dir, stage, block, Infinity, true);
  } catch (e) {
    note(`load-error ${(e as Error).message}`, `b${block}`);
    continue;
  }
  const w = s.world as Any, start = block, pl = s.player as Any;
  if (block) pl.hudMode = 2; // the bars are away, as a route leaves them (EventPlayer.prime runs every script of a block)
  let entered = 0, was = block;
  w.stage = stage;
  const life = new Map<object, { words: number; seen: boolean; last: string; doneAt: number; off: number; ghost: number }>();
  const of = (o: object) => life.get(o) ?? (life.set(o, { words: 0, seen: false, last: '', doneAt: -1, off: 0, ghost: 0 }), life.get(o)!);
  const HOPS = 1;
  let hops = 0, f = 0, idle = 0, fight = 0, alike = 0;
  const hit = w.hitPlayer;
  w.hitPlayer = (p: number, h: number, d: number) => {
    const o = w.updating, src = (new Error().stack ?? '').split('\n').map((l) => /at (?:new )?([\w.$]+) \(.*objects/.exec(l)?.[1]).filter(Boolean)[0] ?? '?';
    const e = o && life.get(o);
    if (!e?.seen) note(`hit-unseen ${kindOf(o)} ${src} dmg ${d}`, `b${s.player.block} from ${start} f${f - entered}`);
    else if (e.words) note(`hit-typed ${kindOf(o)} ${src} words ${e.words} dmg ${d}${s.boxes.boxes.find((b) => b.owner === o)?.finish ? ' DURING-FINISH' : ''}`, `b${s.player.block} from ${start} f${f - entered}`);
    hit(p, h, d);
  };
  const open = new Set<Any>();
  try {
    for (; !s.player.done; f++) {
      if (s.player.block !== was) {
        edges.add(`${was}>${s.player.block}`);
        if (++hops > HOPS) break;
        [was, entered, idle] = [s.player.block, f, 0];
      }
      // (a start part-way lacks what the block before left: only what follows it counts, but for the stage's start)
      quiet = hops === 0 && start !== 0;
      if (f - entered > MAX) {
        quiet = false;
        note(`unfinished b${s.player.block}: waits at ${JSON.stringify(pl.currentCommand?.())} fight ${w.inFight} enemies ${w.enemies} attackers ${w.attackers} civilians ${w.civilians}`, `from ${start}`);
        break;
      }
      for (const q of w.players) q.lives = 5;
      const boxes = s.boxes.boxes as Any[];
      const can = boxes.filter((b) => b.shown && b.word && !b.finish && !(b.owner.wordFlags & 0x10000));
      fight = w.inFight ? fight + 1 : 0;
      const thing = (b: Any) => !b.owner.rig && !/Boss|Head|Slot|Minion|Eel|Item|Creature|Owl|Frog/.test(b.owner.constructor.name);
      const go = style === 'late' && w.civilians > 0 && fight < 1200 ? [] : style === 'noscenery' ? can.filter((b) => !thing(b)) : style === 'scenery' && can.some(thing) ? can.filter(thing) : can;
      if (style !== 'none' && f % every === 0 && !s.stepper.keys.length && go.length) {
        const b = go.find((x) => w.targets[0] === x.slot) ?? go.find((x) => x.owner.wordFlags & 0x1000000) ?? (Math.trunc(f / 40) % 4 === 3 ? go[Math.trunc(f / 160) % go.length] : undefined) ?? go.reduce((a, x) => ((x.owner.anchor?.[2] ?? -999) > (a.owner.anchor?.[2] ?? -999) ? x : a));
        const c = [...b.word].slice(b.typedBy[0]).find((x) => x !== ' ');
        if (c) s.stepper.keys.push(c.toUpperCase());
      }
      const before = new Map(boxes.map((b) => [b, b.finish]));
      s.step(false);
      for (const b of s.boxes.boxes as Any[]) {
        const o = b.owner, e = of(o);
        if (b.finish > 0 && !(before.get(b)! > 0)) {
          e.words++;
          e.doneAt = f;
          if (e.last === b.word && b.word.length > 1) note(`same-word ${kindOf(o)}`, `b${s.player.block} from ${start} f${f - entered}`);
          e.last = b.word;
        }
        if (!b.shown || !b.word || b.finish) {
          e.off = e.ghost = 0;
          continue;
        }
        e.seen = true;
        open.add(o);
        const a = b.pos;
        if (![...a].every(Number.isFinite)) note(`nan box ${kindOf(o)}`, `b${s.player.block} from ${start} f${f - entered}`);
        // (a box is pulled back onto the screen as it is drawn: what counts is whether its owner can be seen)
        const v = o.anchor, vx = v ? (w.projScale * v[0]) / -v[2] : 0, vy = v ? (w.projScale * v[1]) / -v[2] : 0;
        if (v && (v[2] > 0 || Math.abs(vx) > 400 || Math.abs(vy) > 400)) {
          if (++e.off === 150) note(`unseen ${kindOf(o)} beh ${o.behaviour} has a word 2.5 s, b${s.player.block}`, `f${f - entered} at ${Math.round(vx)},${Math.round(vy)} z ${Math.round(v[2])}`);
        } else e.off = 0;
        const drawn = o.draw ? o.draw(w).length > 0 : true;
        if (o.flags & 0x4000000 || o.dead || (!drawn && !(o.flags & 0x100))) {
          if (++e.ghost === 10) note(`ghost ${kindOf(o)} ${o.flags & 0x4000000 ? 'dead-flag' : 'not drawn'} beh ${o.behaviour} words ${e.words}`, `b${s.player.block} from ${start} f${f - entered}`);
        } else e.ghost = 0;
      }
      const letters = can.filter((b) => b.word).map((b) => b.word[0]?.toUpperCase());
      if (new Set(letters).size < letters.length && ++alike === 30) note('same-letter', `b${s.player.block} from ${start} f${f - entered}`);
      if (w.inFight && !can.length && !boxes.some((b) => b.finish)) {
        if (++idle === 900) note(`stuck nothing to type 15 s; enemies ${w.enemies} [${[...new Set(boxes.map((b) => `${kindOf(b.owner)} beh ${b.owner.behaviour} st ${b.owner.state} wf ${(b.owner.wordFlags >>> 0).toString(16)}`))].slice(0, 4).join('; ')}]`, `b${s.player.block} from ${start} f${f - entered}`);
      } else idle = 0;
      for (const { obj } of s.objects as Any[]) {
        const p = obj.place?.pos ?? obj.pos;
        if (p && Array.isArray(p) && !p.every(Number.isFinite)) note(`nan pos ${kindOf(obj)}`, `b${s.player.block} from ${start} f${f - entered}`);
      }
    }
  } catch (e) {
    note(`error ${((e as Error).stack ?? '').split('\n').slice(0, 3).join(' | ')}`, `b${s.player.block} from ${start} f${f - entered}`);
  }
  for (const [o, e] of life) {
    if (!e.seen || quiet) continue;
    const k = `${kindOf(o)} wf ${((o as Any).wordFlags >>> 0).toString(16)}`, m = words.get(k) ?? new Map<number, number>();
    m.set(e.words, (m.get(e.words) ?? 0) + 1);
    words.set(k, m);
  }
}
const missed: string[] = [];
total.opts.rules.forEach((x: Any, b: number) => x?.kind < 2 && x.targets.slice(0, x.kind === 1 ? 3 : 1).forEach((t: number) => t >= 0 && !edges.has(`${b}>${t}`) && missed.push(`${b}>${t}`)));
console.log(`== stage ${stage} ${style}`);
console.log(`  edges ${[...edges].join(' ')}\n  missed ${missed.join(' ')}`);
for (const [k, e] of [...notes].sort()) console.log(`${String(e.n).padStart(5)} ${k}   first ${e.at}`);
if (style === 'good') for (const [k, m] of [...words].sort()) console.log(`  words ${k}: ${[...m].sort((a, b) => a[0] - b[0]).map(([n, c]) => `${n}w×${c}`).join(' ')}`);
