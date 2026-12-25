/** Character viewer (M5): skeletons from the exe + motions from mot/, played at the game's 60 Hz. */
import {
  identity,
  mul,
  rotateYLocal,
  modelRef,
  Motion,
  motionFits,
  poseCharacter,
  readCharacterTypes,
  readMotionTable,
  readSkins,
  readSkyTable,
  translateLocal,
  type CharacterType,
  type SkinPiece,
  type MotionInfo,
  type Mat4,
  type PolModel,
} from '@ttotd/formats';
import { markFlesh } from './flesh.ts';
import { markGloss } from './gloss.ts';
import { markScales } from './scales.ts';
import { markMetal, shadeMetal } from './metal.ts';
import { Glass, HEART, markGlass, underLayer } from './glass.ts';
import { roomModel } from './room.ts';
import { boss6Overlays, skinItems, Sky, type DrawItem } from '@ttotd/engine';
import { Assets } from './assets';
import type { GameFS } from './ingest/gamefs';
import { fixedLighting, OrbitCamera } from './gl/orbit';
import { patchedModel } from './gl/patch';
import { Renderer, type GpuModel, type TextureSource } from './gl/renderer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

interface Ctx {
  assets: Assets;
  types: CharacterType[];
  motions: MotionInfo[];
  renderer: Renderer;
  cam: OrbitCamera;
  type?: CharacterType;
  motion?: Motion;
  /** Per drawable node and skin piece: GPU model + textures (by global model id). */
  parts: Map<number, { gpu: GpuModel; tex?: TextureSource; model: PolModel }>;
  /** Skin pieces by skeleton (they fill the joins, e.g. a zombie's belly). */
  skins: SkinPiece[][];
  frame: number;
  playing: boolean;
  acc: number;
  last: number;
  token: number;
  /** The motion's middle, its lowest joint and size (fitView), and the simple stage made for them. */
  middle: [number, number, number];
  floor: number;
  size: number;
  room?: GpuModel;
  /** Frames played in all, for the glass boss's heart; the sky over his last fight, mirrored without the room. */
  clock: number;
  night?: Map<number, { gpu: GpuModel; tex?: TextureSource; model: PolModel }>;
  nightTaken?: boolean;
}
let ctx: Ctx | undefined;

export async function initCharacters(fs: GameFS, params = new URLSearchParams()) {
  const assets = await Assets.open(fs);
  const cam = new OrbitCamera();
  ctx = {
    assets,
    types: readCharacterTypes(assets.pe),
    motions: readMotionTable(assets.pe),
    renderer: new Renderer($<HTMLCanvasElement>('chr-canvas')),
    cam,
    parts: new Map(),
    skins: readSkins(assets.pe),
    frame: 0,
    playing: params.get('play') !== '0',
    acc: 0,
    last: performance.now(),
    token: 0,
    middle: [0, 0, 0],
    floor: 0,
    size: 1,
    clock: 0,
  };
  cam.attach($<HTMLCanvasElement>('chr-canvas'));
  cam.onChange = () => redraw();
  renderTypeList();
  new ResizeObserver(() => redraw()).observe($('chr-canvas').parentElement!);
  const want = params.get('char');
  const type = (want && ctx.types.find((t) => t.name === want || String(t.index) === want)) || ctx.types.find((t) => t.name === 'player1')!;
  await selectType(type, params.get('motion') ?? undefined);
  if (params.has('frame')) setFrame(Number(params.get('frame')));
  if (params.get('room') === '1') $<HTMLInputElement>('chr-room').checked = true;
  if (params.has('yaw')) cam.yaw = Number(params.get('yaw'));
  updatePlayButton();
  requestAnimationFrame(tick);
}

function renderTypeList() {
  if (!ctx) return;
  const q = $<HTMLInputElement>('chr-filter').value.trim().toLowerCase();
  $('chr-type-list').replaceChildren(
    ...ctx.types
      .filter((t) => !q || t.name.toLowerCase().includes(q) || String(t.index) === q)
      .map((t) => {
        const d = document.createElement('div');
        d.className = 'set-item' + (t === ctx!.type ? ' active' : '');
        d.dataset.index = String(t.index);
        const a = document.createElement('span');
        a.textContent = t.name;
        const b = document.createElement('span');
        b.className = 'n';
        b.textContent = `#${t.index}`;
        d.title = `${t.joints} joints`;
        d.append(a, b);
        d.onclick = () => void selectType(t);
        return d;
      }),
  );
}
$<HTMLInputElement>('chr-filter').addEventListener('input', renderTypeList);

async function selectType(t: CharacterType, motionHint?: string) {
  if (!ctx) return;
  const token = ++ctx.token;
  ctx.type = t;
  for (const el of document.querySelectorAll<HTMLElement>('#chr-type-list .set-item')) el.classList.toggle('active', el.dataset.index === String(t.index));
  $('chr-title').textContent = `${t.name} (#${t.index})`;
  $('chr-info').textContent = 'loading…';

  // Upload every drawable part.
  for (const p of ctx.parts.values()) p.gpu.dispose();
  ctx.parts.clear();
  const nodes: { model: number; file: string; index: number }[] = [];
  const walk = (n: CharacterType['root']) => {
    if (n.ref) nodes.push({ model: n.model, file: n.ref.file, index: n.ref.index });
    n.children.forEach(walk);
  };
  walk(t.root);
  for (const piece of ctx.skins[t.index] ?? []) {
    const ref = modelRef(ctx.assets.pe, piece.model);
    if (ref) nodes.push({ model: piece.model, file: ref.file, index: ref.index });
  }
  // the Stage 6 boss: what the game lays over his parts, and his heart
  if (nodes.some((n) => n.model === CHEST)) {
    const there = new Set(nodes.map((n) => n.model));
    for (const d of boss6Overlays(nodes.map((n) => ({ model: n.model, world: identity() })), 0)) {
      const ref = there.has(d.model) ? undefined : modelRef(ctx.assets.pe, d.model);
      if (ref) nodes.push({ model: d.model, file: ref.file, index: ref.index });
    }
  }
  for (const n of nodes) {
    const models: PolModel[] = await ctx.assets.models(n.file);
    const m = models[n.index];
    if (!m || token !== ctx.token) continue;
    markFlesh(m, n.model);
    markGloss(m, n.model);
    markScales(m, n.model);
    markMetal(m, n.model);
    const under = underLayer(n.model), part = under && modelRef(ctx.assets.pe, under);
    markGlass(m, n.model, part && part.file === n.file ? models[part.index] : undefined);
    if (m.glass) m.envMap = true; // (as the original draws it, with the light off)
    await shadeMetal(ctx.assets, n.model);
    if (token !== ctx.token) return;
    ctx.parts.set(n.model, { gpu: ctx.renderer.upload([m]), tex: await ctx.assets.textures(n.file), model: m });
  }
  if (token !== ctx.token) return;
  if (hasGlass(ctx)) await loadNight(ctx);
  if (token !== ctx.token) return;

  // Motions with exactly this joint count; same-named mot file first.
  const fitting: MotionInfo[] = [];
  for (const m of ctx.motions) {
    if (!ctx.assets.fs.has(`mot/${m.file}`)) continue;
    if (motionFits(await ctx.assets.file(`mot/${m.file}`), m, t.joints)) fitting.push(m);
  }
  if (token !== ctx.token) return;
  const own = t.name.toLowerCase() + '.bin';
  fitting.sort((a, b) => Number(b.file === own) - Number(a.file === own) || a.file.localeCompare(b.file) || a.index - b.index);
  renderMotionList(fitting);
  $('chr-motions-head').textContent = `${fitting.length} motions (${t.joints} joints)`;
  const hinted = motionHint ? fitting.find((m) => String(m.id) === motionHint || `${m.file}#${m.index}` === motionHint) : undefined;
  if (hinted ?? fitting[0]) await selectMotion((hinted ?? fitting[0])!, true);
  else {
    ctx.motion = undefined;
    $('chr-info').textContent = `${t.joints} joints · ${ctx.parts.size} parts · no motions fit`;
    fitView();
    redraw();
  }
}

function renderMotionList(list: MotionInfo[]) {
  const items: HTMLElement[] = [];
  let group = '';
  for (const m of list) {
    if (m.file !== group) {
      group = m.file;
      const h = document.createElement('div');
      h.className = 'group-head';
      h.textContent = `mot/${m.file}`;
      items.push(h);
    }
    const d = document.createElement('div');
    d.className = 'set-item';
    d.dataset.id = String(m.id);
    const a = document.createElement('span');
    a.textContent = `#${m.index} · id ${m.id}`;
    const b = document.createElement('span');
    b.className = 'n';
    b.textContent = `${m.frames}f`;
    d.append(a, b);
    d.onclick = () => void selectMotion(m, false);
    items.push(d);
  }
  $('chr-motion-list').replaceChildren(...items);
}

async function selectMotion(info: MotionInfo, fit: boolean) {
  if (!ctx?.type) return;
  const file = await ctx.assets.file(`mot/${info.file}`);
  ctx.motion = new Motion(file, info, ctx.type.joints);
  for (const el of document.querySelectorAll<HTMLElement>('#chr-motion-list .set-item')) el.classList.toggle('active', el.dataset.id === String(info.id));
  const slider = $<HTMLInputElement>('chr-frame');
  slider.max = String(Math.max(0, info.frames - 1));
  $('chr-info').textContent = `${ctx.type.joints} joints · ${ctx.parts.size} parts · mot/${info.file} #${info.index} · ${info.frames} frames (${(info.frames / 60).toFixed(2)} s)`;
  setFrame(0);
  if (fit) fitView();
  redraw();
}

function currentPose() {
  if (!ctx?.type) return [];
  const s = ctx.motion ? ctx.motion.sample(ctx.frame) : { pos: [0, 0, 0], rot: new Int32Array(ctx.type.joints * 3) };
  if ($<HTMLInputElement>('chr-inplace').checked) s.pos = [0, s.pos[1]!, 0];
  return poseCharacter(ctx.type, s, identity());
}

/** Fit the camera to the whole motion (every 4th frame), so the character stays in view while it moves. */
function fitView() {
  if (!ctx?.type) return;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const inPlace = $<HTMLInputElement>('chr-inplace').checked;
  const frames = ctx.motion?.info.frames ?? 1;
  for (let f = 0; f < frames; f += 4) {
    const s = ctx.motion ? ctx.motion.sample(f) : { pos: [0, 0, 0], rot: new Int32Array(ctx.type.joints * 3) };
    if (inPlace) s.pos = [0, s.pos[1]!, 0];
    for (const { matrix } of poseCharacter(ctx.type, s, identity())) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k]!, matrix[12 + k]!);
        hi[k] = Math.max(hi[k]!, matrix[12 + k]!);
      }
    }
  }
  const c = lo.map((v, k) => (v + hi[k]!) / 2) as [number, number, number];
  ctx.cam.fit(c, Math.max(Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) / 2 + 2, 3));
  [ctx.middle, ctx.floor, ctx.size] = [c, lo[1]!, ctx.cam.radius];
  dropRoom(ctx);
}

function setFrame(f: number) {
  if (!ctx) return;
  const n = ctx.motion?.info.frames ?? 1;
  ctx.frame = ((f % n) + n) % n;
  $<HTMLInputElement>('chr-frame').value = String(ctx.frame);
  $('chr-frame-label').textContent = `${ctx.frame} / ${n}`;
  redraw();
}

function updatePlayButton() {
  $('chr-play').textContent = ctx?.playing ? '❚❚ pause' : '▶ play';
}

// Fixed 60 Hz stepping, like the game's frame pacer.
function tick(now: number) {
  requestAnimationFrame(tick);
  if (!ctx) return;
  const dt = Math.min(now - ctx.last, 250);
  ctx.last = now;
  if (!ctx.playing || !ctx.motion || $('tab-chars').hidden) return;
  ctx.acc += dt * Number($<HTMLSelectElement>('chr-speed').value);
  const step = 1000 / 60;
  if (ctx.acc >= step) {
    const n = Math.floor(ctx.acc / step);
    ctx.acc -= n * step;
    ctx.clock += n;
    setFrame(ctx.frame + n);
  }
}

/** The simple stage around the character (room.ts), and its picture for the shiny metal: made anew when the view is fitted to another motion. */
function drawRoom(c: Ctx, view: Mat4, proj: Mat4, eye: [number, number, number]) {
  const o = { world: identity(), lit: false, culling: true };
  if (!c.room) {
    const [x, , z] = c.middle, half = c.size * 2.4, height = c.size * 2.6;
    c.room = c.renderer.upload([roomModel([x, c.floor, z], half, height)]);
    const box = { min: [x - half, c.floor, z - half], max: [x + half, c.floor + height, z + half] } as const;
    c.renderer.captureScenery(c.middle, box, { view, proj }, (f) => c.renderer.draw(c.room!, undefined, { ...o, ...f, eye: c.middle }));
  }
  c.renderer.draw(c.room, undefined, { ...o, view, proj, eye });
}

function dropRoom(c: Ctx) {
  c.room?.dispose();
  c.room = undefined;
  c.nightTaken = false;
  c.renderer.dropScenery();
}

/** The Stage 6 boss's chest, and the platform he fights on with the sky over it (a row of the game's table). */
const CHEST = 0x7f4, PLATFORM = 0x19c0, NIGHT_SKY = 11;
const hasGlass = (c: Ctx) => [...c.parts.values()].some((p) => p.model.glass);

async function loadNight(c: Ctx) {
  if (c.night) return;
  const row = readSkyTable(c.assets.pe)[NIGHT_SKY]!, night: NonNullable<Ctx['night']> = new Map();
  for (const id of [row.model, row.layer, PLATFORM]) {
    const ref = modelRef(c.assets.pe, id), m = ref && (await c.assets.models(ref.file))[ref.index];
    if (m) night.set(id, { gpu: c.renderer.upload([m]), tex: await c.assets.textures(ref.file), model: m });
  }
  c.night = night;
}

/** What the glass mirrors without the room: the platform of his fight under it, and the night sky before him and, turned round, behind him. */
function mirrorNight(c: Ctx, view: Mat4, proj: Mat4) {
  if (c.nightTaken || !c.night) return;
  const at = c.middle, sky = new Sky(readSkyTable(c.assets.pe)), items: DrawItem[] = [];
  const from = translateLocal(identity(), -at[0], -at[1], -at[2]);
  for (const yaw of [0x8000, 0]) {
    sky.update(NIGHT_SKY, 2, at, mul(from, rotateYLocal(identity(), yaw)), 0);
    items.push(...sky.draw());
  }
  const [x, , z] = c.night.get(PLATFORM)?.model.center ?? [0, 0, 0];
  items.push({ model: PLATFORM, world: translateLocal(identity(), at[0] - x, c.floor, at[2] - z) });
  const box = { min: [at[0] - 4000, c.floor, at[2] - 4000], max: [at[0] + 4000, at[1] + 4000, at[2] + 4000] } as const;
  c.renderer.captureScenery(at, box, { view, proj }, (f) => {
    for (const pass of ['opaque', 'translucent'] as const) for (const d of items) {
      const m = c.night!.get(d.model);
      if (m) c.renderer.draw(m.gpu, m.tex, { ...f, world: d.world, lit: false, culling: true, eye: at, pass });
    }
  }, undefined, [0.05, 0.06, 0.19], 256);
  c.nightTaken = true;
}

let pending = false;
export function redraw() {
  if (!ctx || pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    if (!ctx || $('tab-chars').hidden) return;
    const r = ctx.renderer, canvas = r.canvas;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    r.clear();
    const room = $<HTMLInputElement>('chr-room').checked, own = $<HTMLSelectElement>('chr-light').value === 'own';
    const { view, proj, lighting: camLight, eye } = ctx.cam.matrices(w / h, room ? ctx.cam.dist + ctx.size * 8 : undefined);
    const light = (id: string) => Number($<HTMLInputElement>(`chr-light-${id}`).value);
    const lighting = own ? fixedLighting(light('around'), light('up'), light('bright') / 100) : camLight;
    if (room) drawRoom(ctx, view, proj, eye);
    else if (ctx.room) dropRoom(ctx);
    if (!room && hasGlass(ctx)) mirrorNight(ctx, view, proj);
    const lit = $<HTMLInputElement>('chr-lit').checked, culling = $<HTMLInputElement>('chr-cull').checked;
    const byJoint: Mat4[] = [];
    let items: DrawItem[] = [];
    for (const { node, matrix } of currentPose()) {
      byJoint[node.joint] = matrix;
      if (node.ref) items.push({ model: node.model, world: matrix });
    }
    if (ctx.parts.has(CHEST)) items = boss6Overlays(items, ctx.clock);
    items.push(...(ctx.type ? skinItems(ctx.skins[ctx.type.index] ?? [], (j) => byJoint[j]) : []));
    // (his heart beats, and lights the glass)
    const heart = items.find((d) => d.model === HEART)?.world, beat = Math.max(0, Math.sin(((ctx.clock % 60) / 60) * 2 * Math.PI)) ** 2;
    const o = { view, proj, lit, culling, lighting, eye, heart: heart && ([heart[12]!, heart[13]!, heart[14]!, 0.65 + 0.35 * beat] as [number, number, number, number]) };
    const list = items.flatMap((d) => {
      const part = ctx!.parts.get(d.model);
      return part ? [{ part, world: d.world, gpu: d.patch?.length ? r.upload([patchedModel(part.model, d.patch)]) : part.gpu }] : [];
    });
    for (const d of list) r.draw(d.gpu, d.part.tex, { ...o, world: d.world, pass: 'opaque' });
    const clear = list.filter((d) => d.gpu.meshes.some((m) => m.glass === Glass.BODY));
    if (clear.length) r.grabScene(clear.map((d) => ({ at: [d.world[12]!, d.world[13]!, d.world[14]!], radius: 8 })), view, proj);
    for (const d of list) r.draw(d.gpu, d.part.tex, { ...o, world: d.world, pass: 'translucent' });
    for (const d of list) if (d.gpu !== d.part.gpu) d.gpu.dispose();
    // the light's place
    if (own) r.drawMarkers([{ pos: [0, 1, 2].map((k) => ctx!.middle[k]! + lighting.toLight[k]! * ctx!.size * 0.9) as [number, number, number], color: [1, 0.9, 0.3], size: ctx.size * 0.04 }], view, proj);
  });
}

$('chr-play').addEventListener('click', () => {
  if (!ctx) return;
  ctx.playing = !ctx.playing;
  updatePlayButton();
});
$<HTMLInputElement>('chr-frame').addEventListener('input', (e) => {
  if (!ctx) return;
  ctx.playing = false;
  updatePlayButton();
  setFrame(Number((e.target as HTMLInputElement).value));
});
for (const id of ['chr-lit', 'chr-cull', 'chr-room', 'chr-light']) $(id).addEventListener('change', () => redraw());
// a light slider moved: the light has its own place from now on
for (const el of document.querySelectorAll('input.chr-light')) el.addEventListener('input', () => {
  $<HTMLSelectElement>('chr-light').value = 'own';
  redraw();
});
$('chr-inplace').addEventListener('change', () => {
  fitView();
  redraw();
});
$('chr-reset').addEventListener('click', () => {
  if (!ctx) return;
  ctx.cam.yaw = 0.6;
  ctx.cam.pitch = 0.2;
  fitView();
  redraw();
});
document.addEventListener('keydown', (e) => {
  if (!ctx || $('tab-chars').hidden || (e.target as HTMLElement).tagName === 'INPUT') return;
  if (e.key === ' ') {
    e.preventDefault();
    ctx.playing = !ctx.playing;
    updatePlayButton();
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    ctx.playing = false;
    updatePlayButton();
    setFrame(ctx.frame + (e.key === 'ArrowRight' ? 1 : -1));
  }
});
