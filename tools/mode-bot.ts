// Plays Drill mode's thirteen drills and Boss mode's nine fights headless, from the first frame to the results page, and
// reports what a player would call a bug (tools/play-bot.ts does the stages).
// Run them all: npm run scan:modes. One: TTOTD_DIR=<game folder> node --experimental-transform-types tools/mode-bot.ts
//   drill <block> <good|mid|slow|wrong|none|civ> · boss <0-8> <good|slow|wrong|none> [level 0-4]
// mid / slow: at half / a third of that speed; wrong: a wrong key now and then; none: nobody types; civ: citizens' words too (Reflex 2).
import { drillFiles, loadScene } from '../packages/engine/test/scene.ts';
import { newDrillState } from '../packages/engine/src/objects/drill.ts';
import { BossResult, bossBlock, raiseLevel } from '../packages/engine/src/objects/boss-mode.ts';

type Any = any;
const dir = process.env.TTOTD_DIR!, [what, idArg, style = 'good', levelArg = '0'] = process.argv.slice(2);
const id = Number(idArg), every = { good: 4, mid: 8, slow: 14, wrong: 6, civ: 6, none: 0 }[style] ?? 6;
const MAX = Number(process.env.MAX ?? 40000), SEED = Number(process.env.SEED ?? 0);
const notes = new Map<string, { n: number; at: string }>();
const note = (k: string, at: string) => {
  const e = notes.get(k);
  if (e) e.n++;
  else notes.set(k, { n: 1, at });
};
const name = (o: Any) => (o ? `${o.constructor.name}${o.skeleton !== undefined ? `/s${o.skeleton}` : ''}${o.behaviour !== undefined ? ` beh ${o.behaviour}` : ''}` : '?');
const facts: string[] = [];

/** Watches one run frame by frame; `types()` presses the keys. */
class Watch {
  f = 0;
  words = 0;
  wrong = 0;
  hits = 0;
  list: string[] = [];
  private readonly life = new Map<object, Any>();
  private readonly still = new Map<object, { key: string; f: number }>();
  private readonly s: Any;
  private readonly w: Any;
  constructor(s: Any) {
    this.s = s;
    const w = (this.w = s.world);
    for (let i = 0; i < SEED; i++) w.rand();
    const hit = w.hitPlayer;
    w.hitPlayer = (p: number, h: number, d: number) => {
      const o = w.updating, e = o && this.life.get(o);
      this.hits++;
      if (w.drill && !w.drill.playing) return hit(p, h, d); // (Accuracy 3 ends with everyone running at the player)
      if (e?.words && !/Boss|Head|DrillBody|Agile/.test(o.constructor.name)) note(`hit by one already typed: ${name(o)}`, this.at());
      if (o && !e?.seen && !/Boss|Body|Head/.test(o.constructor.name)) note(`hit by one that never had a word: ${name(o)}`, this.at());
      hit(p, h, d);
    };
    // a spawn record that makes nothing
    const st = s.stepper as Any, add = st.add.bind(st);
    st.add = (...a: Any[]) => {
      const n = st.objects.length, made = add(...a);
      const r = a[0]?.record ?? a[0]?.rec ?? a[0];
      if (st.objects.length === n) note(`nothing made for type ${r?.type?.toString(16)} kind ${r?.kind} hp ${r?.hp}`, this.at());
      return made;
    };
  }
  at = () => `f${this.f}`;
  of(o: object) {
    let e = this.life.get(o);
    if (!e) this.life.set(o, (e = { words: 0, seen: false, last: '', off: 0, ghost: 0 }));
    return e;
  }
  type(live: boolean) {
    const { s, w } = this;
    if (!live || !every || this.f % every || s.stepper.keys.length) return;
    const can = s.boxes.boxes.filter((b: Any) => b.shown && b.word && !b.finish && !(b.owner.wordFlags & 0x10000) && (style === 'civ' || !/Civil/.test(b.owner.constructor.name)));
    const b = can.find((x: Any) => w.targets[0] === x.slot) ?? can.find((x: Any) => x.owner.wordFlags & 0x1000000) ?? can.reduce((a: Any, x: Any) => (!a || (x.owner.anchor?.[2] ?? -999) > (a.owner.anchor?.[2] ?? -999) ? x : a), undefined);
    if (!b) return;
    const c = [...b.word].slice(b.typedBy[0]).find((x: string) => x !== ' ');
    if (!c) return;
    if (style === 'wrong' && b.typedBy[0] > 0 && this.f % 90 < every) {
      this.wrong++;
      s.stepper.keys.push(c.toUpperCase() === 'Q' ? 'X' : 'Q');
    } else s.stepper.keys.push(c.toUpperCase());
  }
  step(enter = false, playing = true) {
    const { s, w } = this, before = new Map(s.boxes.boxes.map((b: Any) => [b, b.finish]));
    try {
      s.step(enter);
    } catch (e) {
      note(`error ${((e as Error).stack ?? '').split('\n').slice(0, 3).join(' | ')}`, this.at());
      return false;
    }
    this.f++;
    if (w.enemies < 0 || w.attackers < 0 || (w.civilians ?? 0) < 0) note(`a count below zero: enemies ${w.enemies} attackers ${w.attackers} civilians ${w.civilians}`, this.at());
    const letters = new Set<string>();
    for (const b of s.boxes.boxes as Any[]) {
      const o = b.owner, e = this.of(o);
      if (b.finish > 0 && !((before.get(b) as number) > 0)) {
        this.words++;
        e.words++;
        if (b.word.length > 1 && this.list.slice(-3).includes(b.word)) note(`the same word again within 3 words (${name(o)})`, this.at());
        this.list.push(b.word);
      }
      if (!b.shown || !b.word || b.finish) {
        e.off = e.ghost = 0;
        continue;
      }
      e.seen = true;
      if (!playing) note(`a word shown while the drill is not on: ${name(o)}`, this.at());
      const k = b.word[0].toUpperCase();
      if (o.wordFlags & 0x10000) continue; // shown early, not to be typed yet (the chain's next line)
      if (letters.has(k) && !b.typedBy[0]) note('two words with one first letter', this.at());
      letters.add(k);
      if (![...b.pos, b.size].every(Number.isFinite)) note(`not a number: box of ${name(o)}`, this.at());
      const P = w.projScale, wide = Math.abs((b.width * b.size * P) / b.pos[2]);
      if (wide > 900) note(`a box as wide as the screen: ${name(o)}`, `${this.at()} ${Math.round(wide)}px`);
      const v = o.anchor;
      if (v && !(o.wordFlags & 0x4000) && (v[2] > 0 || Math.abs((P * v[0]) / v[2]) > 400 || Math.abs((P * v[1]) / v[2]) > 400)) {
        if (++e.off === 120) note(`a word 2 s on one out of sight: ${name(o)}`, `${this.at()} at ${v.map(Math.round)}`);
      } else e.off = 0;
      // (the boxes of the chain and of the last boss's answers hang on nothing)
      const drawn = o.draw && !/ChainSlot|Answer/.test(o.constructor.name) ? o.draw(w).length > 0 : true;
      if (o.flags & 0x4000000 || o.dead || (!drawn && !(o.flags & 0x100))) {
        if (++e.ghost === 10) note(`a word on one dead or not drawn: ${name(o)}`, this.at());
      } else e.ghost = 0;
    }
    if (this.f % 10 === 0) this.crowd(playing);
    return true;
  }
  /** Enemies standing on one spot, and one that has not moved for long. */
  private crowd(playing: boolean) {
    const { s, w } = this, near: Any[] = [];
    for (const { obj: o } of s.objects as Any[]) {
      const p = o.place?.pos;
      if (!p || !o.rig || o.dead || !/Zombie|Agile|Frog|Civil|Rider/.test(o.constructor.name)) continue;
      if (![...p].every(Number.isFinite)) note(`not a number: ${name(o)}`, this.at());
      if (!playing) continue;
      if (Math.hypot(p[0] - w.eye[0], p[2] - w.eye[2]) < 25) near.push(o);
      const key = p.map((x: number) => Math.round(x)).join(), e = this.still.get(o);
      if (!e || e.key !== key) this.still.set(o, { key, f: this.f });
      else if (this.f - e.f === 1500) note(`stands 25 s on one spot: ${name(o)}`, `${this.at()} at ${key} word ${this.of(o).seen}`);
    }
    if (near.length > 4) note(`${near.length} right in front of the player`, `${this.at()} ${near.map(name).slice(0, 3).join(', ')}`);
  }
  multi() {
    const m = new Map<string, number[]>();
    for (const [o, e] of this.life) if (e.words > 1) m.set((o as Any).constructor.name, [...(m.get((o as Any).constructor.name) ?? []), e.words]);
    return [...m].map(([k, v]) => `${k} ${v.join('/')}w`).join(' ');
  }
}
const cut = (t: string[]) => `${new Set(t).size} different of ${t.length}`;

function drill() {
  const st = newDrillState() as Any;
  st.allOpen = true;
  for (const retry of [false, true]) {
    const s = loadScene(dir, 8, id, Infinity, true, drillFiles(id), true) as Any, w = s.world;
    w.drill = st;
    const me = w.players[0], W = new Watch(s);
    let go = -1, end = -1, menu = 0, results = 0;
    for (; W.f < MAX && st.startBlock === undefined; ) {
      const on = !!st.playing;
      if (on && go < 0) go = W.f;
      if (go >= 0 && !on && end < 0 && w.flags[0xf2]) end = W.f;
      if (retry && go >= 0 && W.f - go > 2400 && !w.flags[0xf2]) w.flags[0xf2] = 1; // a practice run: 40 s are enough
      W.type(on && W.f - go < 9000); // the endless drills: the bot gives up after 150 s, and the drill must end
      let enter = false;
      if (go < 0) enter = !w.flags[0xf0] && W.f === 60;
      else if (w.sceneOff || w.viewItems) {
        results++;
        const q = w.nameEntry;
        // the name (a letter, Enter, up to YES, Enter), then YES to the practice question
        menu = w.viewItems ? 0 : menu + 1;
        if (menu ? menu === 10 : results % 40 === 0) s.stepper.keys.push(menu || q ? 'ArrowUp' : 'B');
        if (menu ? menu === 30 : results % 40 === 20) enter = true;
      }
      if (!W.step(enter, on || go < 0 || W.f - end < 5)) break;
    }
    const c = w.stats?.[0] ?? {};
    facts.push(`${retry ? 'practice' : 'drill   '} ${style}: go ${go} played ${((end - go) / 60).toFixed(1)} s; words ${W.words} (${cut(W.list)}) wrong ${W.wrong} hits ${W.hits} | game: done ${c.counts?.[0]} shots ${c.shots} grades ${st.grades.filter(Boolean)} fail ${w.drillFail} | end f${W.f} → block ${st.startBlock} retry ${st.retry} ${W.multi()}`);
    if (W.f >= MAX && style === 'none' && [0xf, 0x19].includes(id)) return void facts.push('   (this drill has no end for who types nothing, as in the original)');
    if (W.f >= MAX) note(`${retry ? 'practice' : 'drill'} never ends: waits at ${JSON.stringify(s.player.currentCommand?.())} enemies ${w.enemies} attackers ${w.attackers} go ${go} end ${end}`, W.at());
    if (go < 0) note('never starts', W.at());
    const rec = st.records.find((r: Any) => r.plays);
    if (!retry) {
      facts.push(`   record ${JSON.stringify(rec)}`.slice(0, 260));
      if (!rec) note('no record kept', W.at());
      if (st.startBlock !== id || !st.retry) {
        note(`YES to practice did not start it again (block ${st.startBlock} retry ${st.retry} keys "${st.keys}")`, W.at());
        break;
      }
      st.startBlock = undefined;
    } else if (st.startBlock !== 0) note(`after practice: block ${st.startBlock}, not the select`, W.at());
    void me;
  }
}

function boss() {
  const level = Number(levelArg), saved: Any = {};
  const st: Any = { levels: Array(12).fill(level), boss: id, level, chain: false, clockOn: false, time: 0, times: () => [], saveTimes: (b: number, l: Any) => (saved[b] = l), save() {} };
  const pe = loadScene(dir, 1, 0).pe, { stage, block } = bossBlock(pe, id);
  const s = loadScene(dir, stage, block, Infinity, true, undefined, true) as Any, w = s.world;
  Object.assign(w, { stage, gameMode: 4, bossMode: st, credits: { left: 0 } });
  w.players = [{ lives: 5, grace: 0, hits: 0, startLives: 5, state: 'playing' }];
  s.player.opts.gameMode = 4;
  const W = new Watch(s), me = w.players[0];
  let on = -1, off = -1, lastWord = 0, lostAt = -1, bar0: number | undefined, bar1: number | undefined;
  for (; W.f < MAX && !s.player.done; ) {
    if (style !== 'none') me.lives = Math.max(me.lives, 2);
    if (st.clockOn && on < 0) on = W.f;
    if (!st.clockOn && on >= 0 && off < 0) off = W.f;
    if (st.clockOn && off >= 0) note('the clock starts again', W.at());
    const n = W.words;
    W.type(!st.selecting);
    // (boss 0's block is the select's own)
    if (!W.step(st.selecting && W.f === 20)) break;
    if (W.words > n) lastWord = W.f;
    if (w.bossBar !== undefined || w.lifeBar !== undefined) bar1 = w.lifeBar ?? w.bossBar;
    bar0 ??= bar1;
    if (style !== 'none' && W.f - lastWord > 2400 && on >= 0 && off < 0) note('40 s of fight with no word done', W.at()), (lastWord = W.f);
    if (me.lives <= 0) {
      lostAt = W.f;
      break;
    }
  }
  facts.push(`boss ${id} (stage ${stage} block ${block}) level ${level} ${style}: clock ${on}–${off} time ${(st.time / 60).toFixed(1)} s; words ${W.words} (${cut(W.list)}) wrong ${W.wrong} hits ${W.hits} lives ${me.lives}; bar ${JSON.stringify(bar0)?.slice(0, 40)} → ${JSON.stringify(bar1)?.slice(0, 40)}; end f${W.f} done ${s.player.done} lost ${lostAt} ${W.multi()}`);
  if (W.f >= MAX) note(`never ends: waits at ${JSON.stringify(s.player.currentCommand?.())} enemies ${w.enemies} attackers ${w.attackers} state ${me.state}`, W.at());
  if (style === 'none' && lostAt < 0) note('nobody types and the game is not over', W.at());
  if (style !== 'none' && (on < 0 || off < 0)) note(`the clock: on ${on} off ${off}`, W.at());
  if (style === 'none' || !s.player.done) return;
  raiseLevel(st);
  if (st.levels[id] !== Math.min(5, level + 1)) note(`level ${level} beaten, the card's now ${st.levels[id]}`, '');
  const res = new BossResult(w, st, true) as Any;
  let n = 0;
  for (; n < 3000 && !res.dead; n++) {
    w.key = n % 40 === 0 ? (w.nameEntry ? 'ArrowUp' : 'B') : undefined;
    w.enter = n % 40 === 20;
    w.sprites2d = [];
    res.update(w);
    w.frame++;
  }
  if (!res.dead) note('the result page never closes', `${n}`);
  if (saved[id]?.[0]?.time !== st.time) note(`the time is not kept: ${JSON.stringify(saved[id]?.[0])} of ${st.time}`, '');
}

if (what === 'drill') drill();
else boss();
console.log(`== ${what} ${id} ${style}${what === 'boss' ? ` level ${levelArg}` : ''}`);
for (const f of facts) console.log(`  ${f}`);
for (const [k, e] of [...notes].sort()) console.log(`${String(e.n).padStart(6)} ${k}   first ${e.at}`);
