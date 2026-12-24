// Looks for holes in the scenery at the sides of a wide picture. A typist plays a stage in headless Chrome (dev server
// running, tools/cdp.mjs) with the clear colour turned pink; what stays pink was never drawn. The picture is sampled every
// <every> frames, and a sample is reported when a side zone has over 3 points more pink than the 4:3 middle.
//   node tools/scenery-check.mjs <stage 1-6> [block=0] [every=150]
//   env: BASE (http://localhost:5173), CDP_PORT, SECONDS_TO_PLAY (40), OUT (a new temporary folder)
// Writes OUT/stage<n>_<block>.html with the reported pictures: game images, so keep OUT outside the repository.
// It misses: gaps shorter than a sample, routes this typist does not take, and scenery that is wrong but not empty.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [stage, block, every] = [process.argv[2], process.argv[3] ?? 0, process.argv[4] ?? 150].map(Number);
if (!(stage >= 1 && stage <= 6) || !(block >= 0) || !(every >= 1)) {
  console.error('usage: node tools/scenery-check.mjs <stage 1-6> [block] [every]');
  process.exit(2);
}
const BASE = process.env.BASE ?? 'http://localhost:5173';
const seconds = Number(process.env.SECONDS_TO_PLAY ?? 40);
const here = dirname(fileURLToPath(import.meta.url));

/** Runs in the page: pink for the clear colour, and a call back right after a drawn frame (the canvas is still readable). */
function patch() {
  const P = WebGL2RenderingContext.prototype, clearColor = P.clearColor, clear = P.clear;
  let drawn = false;
  P.clearColor = function () { clearColor.call(this, 1, 0, 1, 1); };
  P.clear = function (bits) {
    drawn = true;
    clear.call(this, bits);
  };
  const raf = requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (f) => raf((t) => {
    drawn = false;
    f(t);
    if (!drawn) return; // not the game's: the canvas holds a picture only in the callback that drew it
    const cb = window.__afterFrame;
    window.__afterFrame = undefined;
    cb?.();
  });
  return 'patched';
}

/** Runs in the page: plays and samples. */
async function play(every, ms) {
  const sleep = (n) => new Promise((r) => setTimeout(r, n));
  const start = performance.now();
  let g;
  while (!((g = window.ttotdGame)?.stepper?.step && g.world)) {
    if (performance.now() - start > 60000) return JSON.stringify({ error: 'the game did not start' });
    dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })); // the page's "press any key"
    await sleep(20);
  }
  const canvas = document.getElementById('game-canvas');
  const step = g.stepper.step.bind(g.stepper);
  g.stepper.step = () => {}; // the page only draws; the frames are advanced here
  const W = 360, H = 150, small = document.createElement('canvas');
  small.width = W;
  small.height = H;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  const samples = [];
  let frame = 0;
  const t0 = performance.now();
  while (performance.now() - t0 < ms && !g.player.done) {
    for (let i = 0; i < every && !g.player.done; i++) {
      // the typist: the next letter of the box it is on, or of the first one shown
      if (frame++ % 4 === 0 && !g.stepper.keys.length) {
        const boxes = g.stepper.boxes.boxes.filter((b) => b.shown && b.word);
        const box = boxes.find((b) => g.world.targets[0] === b.slot) ?? boxes[0];
        const c = box && [...box.word.toUpperCase()].slice(box.typed).find((x) => x !== ' ');
        if (c) g.stepper.keys.push(c);
      }
      step(false);
      for (const p of g.world.players ?? []) p.lives = 5;
    }
    await sleep(160); // models still loading
    await new Promise((r) => {
      window.__afterFrame = () => {
        ctx.drawImage(canvas, 0, 0, W, H);
        r();
      };
    });
    const aspect = canvas.width / canvas.height;
    if (aspect < 2.3) continue; // a page that stays 4:3
    // the share of pink in the 4:3 middle, and in what 16:9, 2:1 and 2.4:1 add
    const d = ctx.getImageData(0, 0, W, H).data, pink = [0, 0, 0, 0], all = [0, 0, 0, 0];
    for (let y = 0; y < H; y += 2) {
      for (let x = 0; x < W; x += 2) {
        const r = Math.abs(x / W - 0.5) * 2 * aspect, z = r < 4 / 3 ? 0 : r < 16 / 9 ? 1 : r < 2 ? 2 : 3, p = (y * W + x) * 4;
        all[z]++;
        if (d[p] > 200 && d[p + 1] < 60 && d[p + 2] > 200) pink[z]++;
      }
    }
    const pc = pink.map((n, i) => Math.round((100 * n) / all[i]));
    const hole = Math.max(...pc.slice(1)) > pc[0] + 3;
    samples.push({ frame, block: g.player.block, cam: g.world.camPath, time: g.world.camTime, pc, img: hole ? small.toDataURL('image/jpeg', 0.8) : undefined });
  }
  return JSON.stringify({ samples, done: !!g.player.done });
}

const url = `${BASE}/?dev&play=game&stage=${stage}&block=${block}&wide=1`;
const child = spawn('node', [join(here, 'cdp.mjs'), url, 'wait:1500', `eval:(${patch})()`, `eval:(${play})(${every}, ${seconds * 1000})`], {
  env: { ...process.env, CDP_W: '864', CDP_H: '360', CDP_LIMIT: String(seconds * 1000 + 80000) },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let text = '';
child.stdout.setEncoding('utf8').on('data', (s) => (text += s));
await new Promise((r) => child.on('close', r));

const line = text.split('\n').find((l) => l.startsWith('[eval] "{'));
const result = line ? JSON.parse(JSON.parse(line.slice(7))) : { error: text.slice(-1500) || 'no answer from the page' };
if (result.error || !result.samples.length) {
  console.error(`stage ${stage}: ${result.error ?? 'no wide picture was sampled'}`);
  process.exit(1);
}
const { samples, done } = result, holes = samples.filter((s) => s.img);
console.log(`stage ${stage} from block ${block}: ${samples.length} samples, ${samples.at(-1).frame} frames${done ? ' (to the end)' : ''}, blocks ${[...new Set(samples.map((s) => s.block))].join(' ')}; holes at the sides in ${holes.length}`);
const label = (s) => `block ${s.block} cam ${s.cam}@${s.time}: middle ${s.pc[0]}%, to 16:9 ${s.pc[1]}%, to 2:1 ${s.pc[2]}%, to 2.4:1 ${s.pc[3]}%`;
for (const s of holes) console.log('  ' + label(s));
if (holes.length) {
  const out = resolve(process.env.OUT ?? mkdtempSync(join(tmpdir(), 'scenery-')));
  if (!existsSync(out)) mkdirSync(out, { recursive: true });
  const file = join(out, `stage${stage}_${block}.html`);
  writeFileSync(file, `<!doctype html><body style="background:#222;color:#ff0;font:12px sans-serif;display:grid;grid-template-columns:repeat(3,1fr);gap:6px">${holes.map((s) => `<div>${label(s)}<img style="width:100%" src="${s.img}"></div>`).join('')}`);
  console.log('pictures: ' + file);
}
