// Stage 1 function audit: every exe function reachable from what Stage 1 uses, minus what the port cites.
// Run: TTOTD_DIR=<game folder> npx tsx tools/audit-functions.ts [--all]
//
// Roots: the per-frame game systems, the handlers of the event ops Stage 1's scripts use, the set-ups of the spawn
// types (and placed-prop kinds / door variants) its records use, the camera modes its scripts use, and the zombie
// behaviours its records start with or the port switches to. Edges: every FUN_ mention in a function's decompiled
// body (calls and function pointers), and pointer tables (PTR_FUN_…) expanded from the exe — except the big
// dispatch tables, which are limited to the entries Stage 1 uses. "Ported" = the address is cited in the port's
// TypeScript (packages/*/src) on a line that does not say "not ported".
import { readFileSync, readdirSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { PeImage, EventFile, EVT_COM_BASE, STAGE_EVENT_FILES, readSpawnRecords } from '../packages/formats/src/index.ts';

const dir = process.env.TTOTD_DIR!;
const root = new URL('..', import.meta.url).pathname;
const pe = new PeImage(new Uint8Array(readFileSync(join(dir, 'Tod_e.exe'))));
const ef = new EventFile(new Uint8Array(readFileSync(join(dir, 'evt', STAGE_EVENT_FILES[0]!))));
const com = new EventFile(new Uint8Array(readFileSync(join(dir, 'evt', 'comevtbl.bin'))), EVT_COM_BASE);
const hex = (n: number) => n.toString(16).padStart(8, '0');

// --- decompiled functions
const src = readFileSync(join(root, 're/out/decompiled.c'), 'utf8');
const fns = new Map<number, { size: number; body: string }>();
const re = /^\/\/ ===== (?:FUN|thunk_FUN|[A-Za-z_]\w*) @ ([0-9a-f]{8}) \(size (\d+)\) =====$/gm;
const heads = [...src.matchAll(re)];
heads.forEach((m, i) => fns.set(parseInt(m[1]!, 16), { size: Number(m[2]), body: src.slice(m.index! + m[0].length, heads[i + 1]?.index ?? src.length) }));
const isFn = (a: number) => fns.has(a);

// --- the port's citations
const cited = new Map<number, 'ported' | 'noted'>();
const walk = (d: string) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts')) for (const line of readFileSync(p, 'utf8').split('\n'))
      for (const m of line.matchAll(/FUN_([0-9a-f]{8})/g)) {
        const a = parseInt(m[1]!, 16), not = /not ported|Not ported|not decoded/.test(line);
        if (!not) cited.set(a, 'ported');
        else if (!cited.has(a)) cited.set(a, 'noted');
      }
  }
};
for (const pkg of ['engine', 'formats', 'web']) walk(join(root, 'packages', pkg, 'src'));

// --- what Stage 1 uses
const ops = new Set<number>(), cams = new Set<number>(), types = new Set<number>(), kinds41 = new Set<number>(), hp44 = new Set<number>(), hp33 = new Set<number>(), behaviours = new Set<number>();
ef.blocks().forEach((b) => b.scripts.forEach((sc) => {
  let cmds;
  try { cmds = ef.script(sc); } catch { return; }
  for (const c of cmds) {
    ops.add(c.op);
    if (c.op === 0x30) cams.add(c.words[1]!);
    if ([0x03, 0x07, 0x09, 0x0a, 0x0b, 0x0c].includes(c.op)) {
      let rs;
      try { rs = readSpawnRecords(ef, com, c.offset); } catch { continue; }
      for (const r of rs) for (const x of [r, ...(r.children ?? [])]) {
        types.add(x.type);
        if (x.type === 0x41) kinds41.add(x.kind);
        if (x.type === 0x44) hp44.add(x.hp);
        if (x.type === 0x33) hp33.add(x.hp);
        if (x.type === 0x30 && x.tail) behaviours.add((x.tail[2]! << 24) >> 24).add((x.tail[3]! << 24) >> 24);
      }
    }
  }
}));
// behaviours the port's zombie switches to
for (const m of readFileSync(join(root, 'packages/engine/src/objects/t30-zombie.ts'), 'utf8').matchAll(/behaviour (?:===|=) (0x[0-9a-f]+|\d+)/g)) behaviours.add(Number(m[1]));

// --- dispatch tables limited to Stage 1's entries (address → allowed indexes)
const limited = new Map<number, Set<number>>([
  [0x005a2a4c, ops], // g_evt_ops
  [0x005b5198, kinds41], [0x005b52d4, kinds41], // placed props: set-up / task by kind
  [0x005b78b8, hp44], // doors by record hp
  [0x005a215c, behaviours], // zombie behaviours
  [0x005a2a08, new Set([...cams].filter((m) => m >> 4 === 1).map((m) => m & 0xf))],
  [0x005a2a20, new Set([...cams].filter((m) => m >> 4 === 2).map((m) => m & 0xf))],
  [0x005a2a28, new Set([...cams].filter((m) => m >> 4 === 4).map((m) => m & 0xf))],
  [0x005a2a2c, new Set([...cams].filter((m) => m >> 4 === 6).map((m) => m & 0xf))],
]);
// the type table @005a741c: {i32 type, fn} pairs
const typeTable = new Map<number, number>();
for (let a = 0x005a741c; pe.i32(a) >= 0 && typeTable.size < 200; a += 8) typeTable.set(pe.i32(a), pe.u32(a + 4));
// functions whose switch / branches pick per-variant code: only the variants Stage 1 uses
const variantOnly = new Map<number, number[]>([
  [0x004216f0, [...hp33].map((h) => ({ 4: 0x00422280, 2: 0x00422120, 1: 0x004218f0 })[h as 1 | 2 | 4]).filter(Boolean) as number[]],
]);

function tableEntries(addr: number): number[] {
  const allow = limited.get(addr);
  const out: number[] = [];
  for (let i = 0; i < 256; i++) {
    let v: number;
    try { v = pe.u32(addr + i * 4); } catch { break; }
    if (!isFn(v)) {
      if (v === 0 && allow) continue; // holes in limited tables
      break;
    }
    if (!allow || allow.has(i)) out.push(v);
  }
  return out;
}

// verdicts (re/audit-triage.tsv); the walk stops at functions judged unreachable in Stage 1
const triage = new Map<number, { verdict: string; note: string }>();
for (const line of readFileSync(join(root, 're/audit-triage.tsv'), 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [a, verdict, note] = line.split('\t');
  triage.set(parseInt(a!, 16), { verdict: verdict!, note: note ?? '' });
}

// engine-level helpers (matrix stack, math, task allocator, model draw, sound) and the C runtime after them: code the
// port re-implements; the walk does not go into them
const runtime = (a: number) => a >= 0x004bec00;

function edges(a: number): number[] {
  if (runtime(a)) return [];
  if (triage.get(a)?.verdict === 'unreachable' || triage.get(a)?.verdict === 'presentation') return [];
  if (variantOnly.has(a)) return variantOnly.get(a)!;
  const f = fns.get(a);
  if (!f) return [];
  const out = new Set<number>();
  for (const m of f.body.matchAll(/\bFUN_([0-9a-f]{8})/g)) out.add(parseInt(m[1]!, 16));
  for (const m of f.body.matchAll(/PTR_FUN_([0-9a-f]{8})/g)) for (const e of tableEntries(parseInt(m[1]!, 16))) out.add(e);
  // limited tables referenced as DAT_ / PTR_DAT_ too
  for (const t of limited.keys()) if (f.body.includes(hex(t))) for (const e of tableEntries(t)) out.add(e);
  if (f.body.includes('005a741c')) for (const t of types) { const e = typeTable.get(t); if (e) out.add(e); }
  out.delete(a);
  return [...out].filter(isFn);
}

// --- roots
const roots: [number, string][] = [
  [0x0044e8b0, 'event interpreter'], [0x0040ca70, 'camera queue'], [0x00483770, 'player task'], [0x004b2a30, 'word box'],
  [0x0040ed70, 'shot test'], [0x00451f20, 'rank / timers'], [0x004872b0, 'player bodies'], [0x0040cda0, 'fight end rule'],
  [0x004204f0, 'fight aims'], [0x0040d7a0, 'fight camera'], [0x0040ec80, 'hit lists'], [0x004aec20, 'word box draw'],
  [0x00420050, 'spawn_record'], [0x00420240, 'spawn (light)'], [0x0041fe50, 'spawn (positioned)'],
  [0x00451f60, 'stage tasks'], // every per-stage task: events, camera, player, letterbox, scenery, the HUD (FUN_004aeae0)
];
for (const op of ops) { const h = pe.u32(0x005a2a4c + op * 4); if (isFn(h)) roots.push([h, `event op 0x${op.toString(16)}`]); }
for (const t of types) { const h = typeTable.get(t); if (h && isFn(h)) roots.push([h, `type 0x${t.toString(16)}`]); }

// --- reachability (BFS, keeping the first path)
let from = new Map<number, { root: string; parent?: number }>();
// repeated until no new zombie behaviour turns up: reached code that sets +0x1314 = N (in a zombie function) adds N
for (let pass = 0; pass < 10; pass++) {
  from = new Map();
  const queue: number[] = [];
  for (const [a, why] of roots) if (isFn(a) && !from.has(a)) { from.set(a, { root: why }); queue.push(a); }
  while (queue.length) {
    const a = queue.shift()!;
    for (const e of edges(a)) if (!from.has(e)) { from.set(e, { root: from.get(a)!.root, parent: a }); queue.push(e); }
  }
  const before = behaviours.size;
  for (const [a, f] of from) if (from.get(a)!.root.startsWith('type 0x30') || a >= 0x00441d80 && a < 0x0044e000)
    for (const m of fns.get(a)!.body.matchAll(/\+ 0x1314\) = (0x[0-9a-f]+|\d+);/g)) { const n = Number(m[1]); if (n < 0x3b) behaviours.add(n); }
  if (behaviours.size === before) break;
}
console.log(`zombie behaviours reached: ${[...behaviours].filter((n) => n >= 0).sort((x, y) => x - y).map((n) => '0x' + n.toString(16)).join(' ')}`);
const names = new Map<number, string>();
for (const line of readFileSync(join(root, 're/symbols.tsv'), 'utf8').split('\n')) {
  const [a, kind, name] = line.split('\t');
  if (kind === 'fn' && a && name) names.set(parseInt(a, 16), name);
}

// --- report
const all = process.argv.includes('--all');
const rows = [...from.keys()].map((a) => ({ a, size: fns.get(a)!.size, root: from.get(a)!.root, parent: from.get(a)!.parent, c: cited.get(a) }));
// --reached FILE: write every reached address (hex, one a line) — for the branch check's "can Stage 1 get here?"
const reachedOut = process.argv[process.argv.indexOf('--reached') + 1];
if (process.argv.includes('--reached') && reachedOut) writeFileSync(reachedOut, rows.map((r) => r.a.toString(16).padStart(8, '0')).sort().join('\n') + '\n');
const reached = rows.length, ported = rows.filter((r) => r.c === 'ported').length;
const triaged = rows.filter((r) => r.c !== 'ported' && triage.has(r.a) && triage.get(r.a)!.verdict !== 'todo');
const byVerdict = new Map<string, number>();
for (const r of triaged) byVerdict.set(triage.get(r.a)!.verdict, (byVerdict.get(triage.get(r.a)!.verdict) ?? 0) + 1);
console.log(`triaged (re/audit-triage.tsv): ${[...byVerdict].map(([v, n]) => `${n} ${v}`).join(', ') || 'none'}`);
const left = rows.filter((r) => r.c !== 'ported' && !(triage.has(r.a) && triage.get(r.a)!.verdict !== 'todo') && (all || !runtime(r.a)));
console.log(`Stage 1: ${reached} functions reached, ${ported} cited as ported, ${left.length} not cited${all ? '' : ' (runtime helpers from 004bec00 left out; --all shows them)'}`);
/** What a function does, roughly: sound, effects, model draws, prop poses, known callees. */
function hint(a: number): string {
  const b = fns.get(a)?.body ?? '';
  const h: string[] = [];
  if (/FUN_00495660|FUN_00495bb0|FUN_00495810/.test(b)) h.push('sound');
  if (/FUN_00412010|FUN_00411bc0|FUN_00459600|FUN_00458980/.test(b)) h.push('effect');
  if (/FUN_00488300|FUN_004883c0|FUN_00488360/.test(b)) h.push('draw');
  if (/FUN_00454650|FUN_00454890/.test(b)) h.push('prop pose');
  if (/FUN_004c2b30|FUN_004af880/.test(b)) h.push('light');
  const known = [...new Set([...b.matchAll(/FUN_([0-9a-f]{8})/g)].map((m) => parseInt(m[1]!, 16)))].filter((c) => names.has(c) || cited.get(c) === 'ported').slice(0, 4);
  if (known.length) h.push('→ ' + known.map((c) => names.get(c) ?? hex(c) + '*').join(', '));
  return h.join(' · ');
}
const byRoot = new Map<string, typeof left>();
for (const r of left) (byRoot.get(r.root) ?? byRoot.set(r.root, []).get(r.root)!).push(r);
for (const [rt, rs] of [...byRoot].sort((x, y) => y[1].reduce((n, r) => n + r.size, 0) - x[1].reduce((n, r) => n + r.size, 0))) {
  console.log(`\n## ${rt} — ${rs.length} functions, ${rs.reduce((n, r) => n + r.size, 0)} bytes`);
  for (const r of rs.sort((x, y) => y.size - x.size))
    console.log(`  ${hex(r.a)} ${String(r.size).padStart(5)}  ${(names.get(r.a) ?? '').padEnd(24)} ${r.c === 'noted' ? '(noted)' : '       '} from ${r.parent ? hex(r.parent) + (cited.get(r.parent) === 'ported' ? '*' : '') : 'root'}  ${hint(r.a)}`);
}
