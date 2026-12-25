/**
 * Game screen (PLAY): runs a stage as the game does, at a fixed 60 Hz.
 * Each frame: the event script, then every live object in spawn order (objects ported in @ttotd/engine;
 * the registry picks the class for a spawn record's type, unported types are skipped), then drawing.
 * Fights last until their enemies are dead (typing kills them); the enemies' attacks cost the player lives (core/player.ts).
 */
import { setUpFullscreen } from './fullscreen.ts';
import { Lockstep, fixedDelay, type NetSession, type NetSettings } from './net';
import { openLobby, showNetMessage } from './net-lobby';
import { markFlesh } from './flesh.ts';
import { markGloss } from './gloss.ts';
import { markScales } from './scales.ts';
import { markMetal, shadeMetal } from './metal.ts';
import { Glass, HEART, markGlass, underLayer } from './glass.ts';
import { markWater } from './water.ts';
import { boxAround, trianglesOf } from './rays.ts';
import { GameSound, audioAllowed, audioBlocked, unlockAudio } from './sound.ts';
import {
  meshState,
  CameraFile,
  DEFAULT_SCENE_LIGHT,
  type SceneLight,
  type PointLight,
  transformPoint,
  CollisionFiles,
  coliFileName,
  cameraFromSample,
  cameraProjection,
  cameraView,
  D3D_VIEW_FLIP,
  d3dLighting,
  EventFile,
  EventPlayer,
  EVT_COM_BASE,
  identity,
  Motion,
  motionFits,
  PropMotion,
  propMotionFits,
  readPropTypes,
  modelRef,
  mul,
  pathLength,
  readBlockRules,
  readCameraSlots,
  readCharacterTypes,
  readSkins,
  readApproachBands,
  decodeWordList,
  invert,
  wordFileName,
  rotateXLocal,
  rotateZLocal,
  rotateYLocal,
  transformDir,
  type WordEntry,
  readMotionSet,
  readAttackTable,
  readSkyTable,
  readStageAreas,
  areaModels,
  allAreaModels,
  type StageAreas,
  readDialogue,
  readMotionTable,
  STAGE_EVENT_FILES,
  type Mat4,
  type PolModel,
  type CharacterType,
  scaleLocal,
  translateLocal,
  Font,
  asciiToSjis,
  type PeImage,
} from '@ttotd/formats';
import { SMOKE_PUFF, CANCEL_KEY, ITEM_KEYS, ITEM_SLOT_MODELS, newChapters, startItemSlots, questionLine, CrtRand, FrameStepper, QuickRun, HeldItems, effectModels, Results, statsOf, addPoints, type ResultHistory, type ResultsView, type HighScore, type NameEntryView, hurtPlayer, startLives, OPENING_CAR_MODELS, Sky, TitleCard, WordBoxes, WordDeck, stageWordGroups, type GameObject, type HudItem, type MotionLib, type World, type DrawItem, TitleScene, TITLE_CAMERA_PATH, TITLE_SPRITES, TITLE_BACKDROP, titleIndex, TITLE_SCENERY, TITLE_TORSO, TITLE_LOGO, BootLogos, BOOT_LOGOS, OpeningCard, OPENING_CARD_TILES, openingCardTiles, TutorialScene, TUTORIAL_CAMERA_PATH, TUTORIAL_SCENERY, TUTORIAL_HUD, ModeSelect, MODE_MODEL, MODE_BACKGROUND, MODE_LOGO, SELECT_SPRITES, type ArcadeSelect, newRun, type RunStats, evaluate, FinalEvaluation, type EvaluationRecord, BossResult, raiseLevel, bossBlock, type BossModeState, type BossTime, OptionsScreen, GameOverScreen, defaultSettings, type GameSettings, type OptionsInput, PuzzleScreen, type PieceStore, accuracy, ScoreEntry, ScoreTableShow, scorePlace, insertScore, liveScore, speedClass, RankingsScreen, type RankingsInput, type RankingData, type ScoreRecord, resultValue, type ChapterSelect, newLessonState, type LessonState, type Sprite2D, newDrillState, type DrillState, type DrillRecord, DRILL_COUNT, playersIn, gameCount, playerCount, ResultsTwo, type WordBox, StaffRoll, staffRollModels, staffRollSprites, NAME_CARD_SPRITES } from '@ttotd/engine';
import { Assets } from './assets';
import type { GameFS } from './ingest/gamefs';
import { morphedModel, patchedModel, rippledModel } from './gl/patch';
import type { Layer2D } from './gl/layer2d';
import { Renderer, hasTranslucent, type DrawOptions, type GpuModel, type TextureSource } from './gl/renderer';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/**
 * Frames the bars take to slide in or out (provisional: the exe's bar code is not found yet — see
 * re/notes/overview.md "Letterbox bars"; the user reports they slide out rather than vanish).
 */
const CINE_SLIDE = 20;

/** A scripted scene that is not a stage's play: the opening (screens 0xb / 0xa), the gameplay demo (screen 5). */
export interface SceneSpec {
  fs: GameFS;
  /** DAT_00a3b858. */
  screen: number;
  /** The event table (load_stage_evtbl with DAT_00a10c08 = stage − 1); default the stage's. */
  evt?: string;
  /** The camera file its paths are in; default the stage's. */
  cam?: string;
  /** Screen 5: frames it lasts (DAT_005fa14c — over below 4) and the music asked for at its frame 2. */
  demo?: { frames: number; music: number };
  /** When the script has run out (FUN_0044e980: DAT_00a39678 → FUN_00472210, the next screen). */
  next: () => void;
  /**
   * The track from the screen before plays on and the script's own music requests are ignored (part 2: the user's
   * capture of the original has HOD1_ADV through it, not the ADV_AR its script asks for).
   */
  keepMusic?: boolean;
  /** The staff roll (mode 7, objects/staff-roll.ts) instead of the event script: 0 Arcade's, 1 Original's. */
  roll?: 0 | 1;
}

interface Game {
  stage: number;
  /** The final evaluation on screen (mode 0xb / 0xc), after the ending or Arcade's game over. */
  evaluation?: FinalEvaluation;
  /** Boss mode's result page (game states 0xf / 0x10). */
  bossResult?: BossResult;
  /** Original mode: the puzzle pieces between chapters (game states 0x11 / 0x12), then on as Arcade. */
  puzzle?: PuzzleScreen;
  puzzleDone?: boolean;
  /** After the ending's evaluation: the score table entry (states 0xd / 0xe), then the table (screen 8). */
  scoreEntry?: ScoreEntry;
  scoreShow?: ScoreTableShow;
  scene?: SceneSpec;
  /** Where the shiny metal's picture of the scenery was taken (mirrorScenery). */
  mirrorAt?: { area: number; pos: [number, number, number] };
  /** Which side of it is drawn anew next (mirrorGlass). */
  mirrorTurn?: number;
  /** Stage scenery by area (FUN_004031b0's tables); the event script picks the area (op 0x29). */
  areas: StageAreas;
  sky: Sky;
  camFile: CameraFile;
  camIds: number[];
  player: EventPlayer;
  world: World;
  /** The frame step shared with the simulation tests (engine core/frame.ts). */
  stepper: FrameStepper;
  /** Live objects (the stepper's, without their record types). */
  readonly objects: GameObject[];

  acc: number;
  last: number;
  enter: boolean;
  /** Letterbox bars shown, 0 (gone) … 1 (in), stepped per game frame. */
  bars: number;
  /** Frozen on a frame (debug `at`): keep drawing, no stepping. */
  frozen?: boolean;
  /** Frames since every player's game ended (state 6). */
  overFrames: number;
  /** Player 2 pressed Enter (Start) since the last frame (the bot's, or the other PC's over the network). */
  enter2?: boolean;
  /** The network: this game has handed over to the next (it steps no more). */
  netDone?: boolean;
  /** A status line to keep showing (e.g. a debug start that fell back). */
  note?: string;
  view?: { view: Mat4; eye: [number, number, number]; game: Mat4 };
  /** Word boxes of the enemies. */
  boxes: WordBoxes;
  /** Screen 5: DAT_005fa14c. */
  demoLeft?: number;
}

let game: Game | undefined;
let renderer: Renderer | undefined;
let assets: { fs: GameFS; assets: Assets; motions: ReturnType<typeof motionLibrary> } | undefined;
let token = 0;
let raf = 0;
let skipSign: HTMLCanvasElement | undefined;
/** 2D sprites by exe sprite id (g_sprite_set @005c1258 / g_sprite_tex @005c5028, 4-byte entries). */
const spriteImages = new Map<number, HTMLCanvasElement | undefined>();

/** Load sprite `id`: its texture set's file and the texture with that global id. */
async function loadSprite(a: Assets, id: number) {
  if (spriteImages.has(id)) return;
  spriteImages.set(id, undefined);
  const setIndex = a.pe.i32(0x005c1258 + id * 4), texId = a.pe.i32(0x005c5028 + id * 4);
  const set = a.sets.find((s) => s.index === setIndex);
  const k = set ? set.textures.findIndex((t) => t.id === texId) : -1;
  if (!set || k < 0) return;
  const t = (await a.textures(set.name, false))?.get(k);
  if (t) spriteImages.set(id, textureCanvas(t));
}
/**
 * Sprites drawn inside the 3D view (the item message window, which its item model is drawn over): a quad with the
 * sprite's texture, depth test always, no depth write, blended (ISP 0xE4000000, TSP 0x94902000), unlit; clamped at its
 * edges (TSP bits 16 / 15), so sprites laid edge to edge (the mode select's 75-tile picture) show no seams.
 */
const spriteQuads = new Map<number, { gpu: GpuModel; gpuZ: GpuModel; tex: TextureSource; width: number; height: number; k: number } | null>();

async function loadSpriteQuad(a: Assets, id: number) {
  if (spriteQuads.has(id) || !renderer) return;
  spriteQuads.set(id, null);
  const setIndex = a.pe.i32(0x005c1258 + id * 4), texId = a.pe.i32(0x005c5028 + id * 4);
  const set = a.sets.find((s) => s.index === setIndex);
  const k = set ? set.textures.findIndex((t) => t.id === texId) : -1;
  if (!set || k < 0) return;
  const tex = await a.textures(set.name, false);
  const t = tex?.get(k);
  if (!tex || !t) return;
  // a unit quad, (−0.5, −0.5)…(0.5, 0.5); texture row 0 is the picture's bottom
  const v = new Float32Array([-0.5, 0.5, 0, 0, 0, 1, 0, 1, -0.5, -0.5, 0, 0, 0, 1, 0, 0, 0.5, 0.5, 0, 0, 0, 1, 1, 1, 0.5, -0.5, 0, 0, 0, 1, 1, 0]);
  const model: PolModel = {
    index: 0, offset: 0, flags: 0, center: [0, 0, 0], radius: 1,
    meshes: [{ pcw: 0, isp: 0xe4000000, tsp: 0x94902000 | 0x18000, tcw: 0, center: [0, 0, 0], radius: 1, texture: k, specularPower: 0, ambientScale: 1, alpha: 1, color: [1, 1, 1], specular: [0, 0, 0],
      prims: [{ flags: 0, list: false, cull: 0, smooth: true, vertices: v, sources: new Int32Array(4) }] }],
  };
  // and one for the depth sprites: tested less-or-equal against the scene (ISP 4), no depth written
  const depthModel: PolModel = { ...model, meshes: model.meshes.map((m) => ({ ...m, isp: 0x84000000 })) };
  spriteQuads.set(id, { gpu: renderer.upload([model]), gpuZ: renderer.upload([depthModel]), tex, width: t.width, height: t.height, k });
}

/** The running game's sounds (sound.ts). */
let gameSound: GameSound | undefined;

/** Models by global id (null while loading or missing). */
const modelCache = new Map<number, { gpu: GpuModel; tex?: TextureSource; model: PolModel } | null>();

/** Each stage's bosses: their skeletons (@ the character table), loaded before play so that they are there when they appear. */
const BOSS_SKELETONS: Readonly<Record<number, readonly number[]>> = {
  1: [0x44, 0x45, 0x46], 2: [0x47], 3: [0x48, 0x49], 4: [0x4a], 5: [0x44, 0x45, 0x46, 0x4b], 6: [0x4c, 0x4d, 0x4e, 0x4f, 0x50, 0x51],
};
function bossModels(a: Assets, stage: number): number[] {
  const types = readCharacterTypes(a.pe), skins = readSkins(a.pe), ids = new Set<number>();
  for (const k of BOSS_SKELETONS[stage] ?? []) {
    const walk = (n: CharacterType['root']) => {
      if (n.model > 0) ids.add(n.model);
      n.children.forEach(walk);
    };
    if (types[k]) walk(types[k].root);
    for (const s of skins[k] ?? []) if (s.model > 0) ids.add(s.model);
  }
  return [...ids];
}

/**
 * The models drawn through FUN_00488480 → FUN_004c2e90 (the last boss's forms, 0xce…0x124 and 0x75c…0x817; the see-through
 * zombie's outer figure, 0x1fbe…0x1fcd): the parts so marked in the file get their texture as a reflection.
 */
const isChrome = (id: number) => (id >= 0xce && id <= 0x124) || (id >= 0x75c && id <= 0x817) || (id >= 0x1fbe && id <= 0x1fcd && id !== 0x1fc9);

async function loadModel(a: Assets, id: number) {
  if (modelCache.has(id)) return;
  modelCache.set(id, null);
  if (id === SMOKE_PUFF) return loadFlat(a, id);
  const ref = modelRef(a.pe, id);
  if (!ref) return;
  const m = (await a.models(ref.file))[ref.index];
  if (m) m.envMap = isChrome(id);
  if (m) markFlesh(m, id);
  if (m) markMetal(m, id);
  if (m) markGloss(m, id);
  if (m) markScales(m, id);
  const under = underLayer(id), part = under && modelRef(a.pe, under);
  if (m) markGlass(m, id, part && part.file === ref.file ? (await a.models(part.file))[part.index] : undefined);
  if (m) markWater(m, id);
  if (!m || !renderer) return;
  const loaded = { gpu: renderer.upload([m]), tex: await a.textures(ref.file), model: m };
  modelCache.set(id, loaded);
  // the armour's shade comes later: drawn without it until then
  if (m.metal) void shadeMetal(a, id)?.then(() => {
    if (!renderer || modelCache.get(id) !== loaded) return;
    loaded.gpu.dispose();
    loaded.gpu = renderer.upload([m]);
  });
}

/** The armour's smoke (objects/armour-heat.ts): a square with the picture of the dust 0x94. */
async function loadFlat(a: Assets, id: number) {
  const ref = modelRef(a.pe, 0x94)!, m = (await a.models(ref.file))[ref.index], me = m?.meshes[0], p = me?.prims[0];
  if (!me || !p || !renderer) return;
  const vertices = new Float32Array([0.5, 0.5, 0, 0, 0, 1, 1, 0, 0.5, -0.5, 0, 0, 0, 1, 1, -1, -0.5, 0.5, 0, 0, 0, 1, 0, 0, -0.5, -0.5, 0, 0, 0, 1, 0, -1]);
  // (isp bit 26: it hides nothing behind it)
  const flat: PolModel = { ...m, unlit: true, center: [0, 0, 0], radius: 0.71, meshes: [{ ...me, isp: (me.isp | 0x4000000) >>> 0, alpha: 1, prims: [{ ...p, list: false, cull: 0, vertices, sources: new Int32Array(4) }] }] };
  modelCache.set(id, { gpu: renderer.upload([flat]), tex: await a.textures(ref.file), model: flat });
}

/** Motion loads in flight (the debug fast-forward waits for them). */
const pendingLoads = new Set<Promise<unknown>>();

/**
 * Motions by id. Every mot/ file is read before play (`preload`, as the exe has its motion banks in memory), so a
 * motion is there on the frame it is first asked for — a late one would start its blend from stale root data and
 * snap the character back (the first civilian's fall). Files not preloaded still load on first use.
 */
function motionLibrary(a: Assets): MotionLib & { preload(told?: (done: number, of: number) => void): Promise<void> } {
  const infos = new Map(readMotionTable(a.pe).map((m) => [m.id, m]));
  const cache = new Map<string, Motion | null>();
  const files = new Map<string, Uint8Array>();
  const props = new Map<string, PropMotion | null>();
  const propTypes = readPropTypes(a.pe);
  return {
    async preload(told) {
      const names = [...new Set([...infos.values()].map((m) => m.file))].filter((f) => !files.has(f) && a.fs.has(`mot/${f}`));
      let done = 0;
      await Promise.all(names.map(async (f) => {
        files.set(f, await a.file(`mot/${f}`));
        told?.(++done, names.length);
      }));
    },
    frames: (id) => infos.get(id)?.frames ?? 1,
    get(id, joints) {
      const key = `${id}/${joints}`;
      if (cache.has(key)) return cache.get(key) ?? undefined;
      cache.set(key, null);
      const info = infos.get(id);
      const ready = info && files.get(info.file);
      if (info && ready) {
        if (motionFits(ready, info, joints)) cache.set(key, new Motion(ready, info, joints));
        return cache.get(key) ?? undefined;
      }
      if (info && a.fs.has(`mot/${info.file}`)) {
        const load = a.file(`mot/${info.file}`).then((file) => {
          if (motionFits(file, info, joints)) cache.set(key, new Motion(file, info, joints));
        });
        pendingLoads.add(load);
        void load.finally(() => pendingLoads.delete(load));
      }
      return undefined;
    },
    prop(id, type) {
      const key = `p${id}/${type}`;
      if (props.has(key)) return props.get(key) ?? undefined;
      const info = infos.get(id), t = propTypes[type], file = info && files.get(info.file);
      if (!info || !t || !file) return undefined; // not preloaded: try again later
      let m: PropMotion | null = null;
      try {
        if (propMotionFits(file, info, t.n)) m = new PropMotion(file, info, t);
      } catch {
        /* no block */
      }
      props.set(key, m);
      return m ?? undefined;
    },
  };
}

/** What is being loaded, on the screen, as long as `my` is what the player waits for. */
class LoadingText {
  private readonly my: number;
  constructor(my: number) {
    this.my = my;
  }

  say(text: string) {
    if (this.my === token) setStatus(text, true);
  }

  /** Says it and lets the browser show it, before work that holds the page. */
  async show(text: string) {
    if (this.my !== token) return;
    setStatus(text, true);
    await new Promise<void>((done) => {
      setTimeout(done, 50); // (no animation frames in a hidden tab)
      requestAnimationFrame(() => setTimeout(done));
    });
  }

  /** Loads the models that are not there yet, counting them. */
  async models(a: Assets, text: string, ids: readonly number[]) {
    const left = [...new Set(ids)].filter((id) => !modelCache.has(id));
    let done = 0;
    if (left.length) this.say(`${text}… 0 / ${left.length}`);
    await Promise.all(left.map((id) => loadModel(a, id).then(() => this.say(`${text}… ${++done} / ${left.length}`))));
  }

  /** The game's program and tables, the characters' movements and the shaders: once, before the first screen that needs them. */
  async basics(fs: GameFS, movements = true) {
    if (assets?.fs !== fs) {
      this.say('Reading the game program…');
      const a = await Assets.open(fs);
      assets = { fs, assets: a, motions: motionLibrary(a) };
    }
    if (movements) await assets.motions.preload((done, of) => this.say(`Reading the characters' movements… ${done} / ${of}`));
    if (!renderer && this.my === token) {
      await this.show('Compiling the shaders…');
      renderer ??= new Renderer($<HTMLCanvasElement>('game-canvas'));
    }
    return assets;
  }
}

/** What startGame loads, by name. */
function placeName(stage: number, scene?: SceneSpec): string {
  if (scene && scene.screen === 6) return 'the ending';
  if (scene) return scene.demo ? 'the demo' : 'the opening';
  return stage === TRAINING_STAGE ? 'Training' : stage === DRILL_STAGE ? 'the drill' : stage === LESSON_STAGE ? 'the lesson' : `Stage ${stage}`;
}

/**
 * `at`: fast-forward this many 60 Hz frames before showing (for exact screenshots). `block`: start at this event
 * block (debug) — the blocks on the way are played quickly, undrawn (engine core/quick-run.ts), so what they placed is
 * there; where that is not possible (`primed`, a scene, the network) only their lasting state is set (EventPlayer.prime).
 */
export async function startGame(fs: GameFS, stage = 1, at = 0, block = 0, scene?: SceneSpec, primed = false) {
  // Arcade: the run's chapter state goes on; the select (Stage 1 block 0's entry 0) when asked for
  const withSelect = arcadeSelect && !scene;
  arcadeSelect = false;
  // the network: a new game (both sides reach this at the same frame) — its frames count from 0; the old one steps no more
  if (net && !scene) {
    if (game) game.netDone = true;
    net.lock.newGame();
  }
  quitGame(scene?.keepMusic);
  const my = ++token;
  $('game').hidden = false;
  $('game-help').textContent = scene && scene.screen !== 6 ? 'Enter: to the title' : ''; // (in play: updateHelp)
  (document.activeElement as HTMLElement | null)?.blur();
  const loading = new LoadingText(my), place = placeName(stage, scene);
  loading.say(`Loading ${place}…`);
  const a = (await loading.basics(fs)).assets;
  if (my !== token || !assets) return;

  const areas = readStageAreas(a.pe, stage);
  await loading.models(a, `Loading ${place}: buildings and textures`, allAreaModels(areas));
  if (my !== token) return;
  loading.say(`Loading ${place}: camera paths…`);

  // stage 7 = stage index 6, Arcade's Training mode (the select's left card): traevtbl.bin, cp_train / op_train;
  // stage 8 = index 7, Drill mode: trnevtbl.bin on the same cameras
  const camName = stage === TRAINING_STAGE || stage === DRILL_STAGE ? 'train' : stage === LESSON_STAGE ? 'tuto' : `st${stage}`;
  const slot = readCameraSlots(a.pe).find((x) => x.file === (scene?.cam ?? `cp_${camName}.bin`));
  const evtName = scene?.evt ?? (stage === TRAINING_STAGE ? 'traevtbl.bin' : stage === LESSON_STAGE ? 'lesevtbl.bin' : stage === DRILL_STAGE ? 'trnevtbl.bin' : STAGE_EVENT_FILES[stage - 1]);
  if (!slot || !evtName || !fs.has(`cam/${slot.file}`) || !fs.has(`evt/${evtName}`)) {
    setStatus(`Stage ${stage}: camera or event file missing`);
    return;
  }
  const camFile = new CameraFile(await a.file(`cam/${slot.file}`), slot.ids.length);
  // the exe keeps several camera files loaded (FUN_0040e560, by path id): Training's script also uses Stage 2's
  // paths 88 / 89 / 130 and cp_test's 285
  const extraCams: { file: CameraFile; ids: number[] }[] = [];
  // (Drill mode's scripts: cp_st1's 0x37 / 0x39, cp_st2's 0x58 / 0x59 / 0x5e, cp_st6's 0xf0, cp_test's 0x11d)
  if (!scene && (stage === TRAINING_STAGE || stage === DRILL_STAGE))
    for (const name of stage === DRILL_STAGE ? ['cp_st1.bin', 'cp_st2.bin', 'cp_st6.bin', 'cp_test.bin'] : ['cp_st2.bin', 'cp_test.bin']) {
      const sl = readCameraSlots(a.pe).find((x) => x.file === name);
      if (sl && fs.has(`cam/${name}`)) extraCams.push({ file: new CameraFile(await a.file(`cam/${name}`), sl.ids.length), ids: sl.ids });
    }
  const opSlot = readCameraSlots(a.pe).find((x) => x.file === `op_${camName}.bin`);
  const objPaths = opSlot && fs.has(`cam/${opSlot.file}`) ? { file: new CameraFile(await a.file(`cam/${opSlot.file}`), opSlot.ids.length), ids: opSlot.ids } : undefined;
  // FUN_0040e9a0 takes global path ids: the other stages' object paths too (Stage 5's daemon flies op_st1's 0x126…)
  const otherObjPaths: { file: CameraFile; ids: number[] }[] = [];
  for (const sl of readCameraSlots(a.pe)) {
    if (!sl.file.startsWith('op_') || sl.file === opSlot?.file || !fs.has(`cam/${sl.file}`)) continue;
    otherObjPaths.push({ file: new CameraFile(await a.file(`cam/${sl.file}`), sl.ids.length), ids: sl.ids });
  }
  const objectPath = (id: number) => {
    for (const op of [objPaths, ...otherObjPaths]) {
      const k = op ? op.ids.indexOf(id) : -1;
      if (k >= 0) return { op: op!, k };
    }
    return undefined;
  };
  await loading.models(a, `Loading ${place}: the car`, OPENING_CAR_MODELS);
  if (!scene) {
    const boss = bossModels(a, stage);
    // (the first metal works out its cracks as it is uploaded: that holds the page)
    const armour = boss.some((id) => id >= 0x2c0 && id <= 0x2d0 && !modelCache.has(id)), text = armour ? "Loading the boss: working out the cracks in the armour" : `Loading ${place}: the boss`;
    if (armour) await loading.show(`${text}…`);
    await loading.models(a, text, boss);
    if (bossRun && stage === 1) {
      loading.say("Working out the shade on the boss's armour…");
      await shadeMetal(a, 0x2c0); // his fight is next: no work left for it
    }
  }
  // the hit effects' frames, so the first shot shows them (they last only 9 / 25 frames): the shot marker
  // (@005b99e8 / @005b99ec + 0..8, shot-marks.ts) and the impact flash (0x3A + 0..0x18, FUN_00411ae0)
  const effects = [a.pe.i16(0x005b99e8), a.pe.i16(0x005b99ec)].flatMap((m) => Array.from({ length: 9 }, (_, i) => m + i));
  await loading.models(a, 'Loading the shots and hits', [...effects, ...Array.from({ length: 0x19 }, (_, i) => 0x3a + i)]);
  // the word boxes' frame and brackets; the typing HUD's models (objects/typing-hud.ts): the glass, RANK, its letters, PERFECT, the digits, the gauge, 1UP
  const hud = [0x129e, 0x1373, 0x170c, 0x12a3, 0x19d, 0x1738, 0x12c5, 0x13dd, 0x1769, 0x1ccb, 0xd56, 0xd57, 0xd58, 0xd59, 0xd5a, 0x1b80, 0x1cc3, 0x1cab, 0x1ca5, 0x1c26, 0x1c27, 0x1c28].concat(Array.from({ length: 5 }, (_, i) => 0x1cc4 + i), Array.from({ length: 20 }, (_, i) => 0x1cac + i), Array.from({ length: 0x66 }, (_, i) => 0x11b3 + i));
  if (arcade?.run?.mode === 1) hud.push(...ITEM_SLOT_MODELS);
  await loading.models(a, 'Loading the word boxes and the score display', hud);
  // the item messages (FUN_0040af60): each item's window sprite and model
  for (let i = 1; i < 22; i++) {
    loading.say(`Loading the items… ${i} / 21`);
    const sp = a.pe.i32(0x00597a7c + i * 4), md = a.pe.i32(0x00597ad4 + i * 4);
    if (sp) await loadSpriteQuad(a, sp);
    if (md) await loadModel(a, md);
  }
  await loadSpriteQuad(a, 0xbe9);
  // civilians' held items (objects/civilian-gift.ts): every record's model, and the gift captions
  // (@00512a36[kind] + 0x652 under it)
  await loading.models(a, 'Loading the gifts of the civilians', HeldItems.models(a.pe));
  // ground effects and water rings (objects/effects.ts: FUN_00412080's kinds, model 0xe60)
  // (+ FUN_00412890's 0x5b–0x5d: the drill body's hit sparks, objects/t23-drill-body.ts)
  await loading.models(a, 'Loading the smoke, water and sparks', effectModels([1, 2, 3, 5, 6, 0x46, 0x61, 0x62, 0x5b, 0x5c, 0x5d]).concat(SMOKE_PUFF));
  loading.say('Loading the captions…');
  for (let k = 0; k < 0x21; k++) {
    const id = a.pe.i16(0x00512a36 + k * 4);
    if (id > 0) await loadSprite(a, id);
  }
  await loadSprite(a, 0x652);
  // the opening's card (screen 0xb, objects/opening-card.ts)
  if (scene?.screen === 0xb) await Promise.all(OPENING_CARD_TILES.map((id) => loadSprite(a, id)));
  // its second part's name cards (type 0x50)
  if (scene?.screen === 0xa) await Promise.all(NAME_CARD_SPRITES.map((id) => loadSpriteQuad(a, id)));
  // "PRESS ENTER KEY" (FUN_00410ee0 on the screens flagged @004de038: 0xa, 0xb among them)
  if (scene) await loadSprite(a, 0x974);
  loading.say(`Reading ${place}'s script…`);
  const ef = new EventFile(await a.file(`evt/${evtName}`));
  const common = fs.has('evt/comevtbl.bin') ? new EventFile(await a.file('evt/comevtbl.bin'), EVT_COM_BASE) : undefined;
  // the game's sounds (FUN_00495660 → web sound.ts): the WAVs of the player's own game folder
  gameSound?.stopAll(scene?.keepMusic);
  gameSound = new GameSound(a.pe, async (path) => (fs.has(path) ? new Uint8Array(await fs.read(path)) : undefined));
  const sound = gameSound;
  // FUN_00495660: the typing table only on screen 6 in Arcade (DAT_00a3e760 = 0); Original, the Tutorial, Drill and Boss
  // mode take the "_AR" table (it alone has the select's, the Tutorial's and the rankings' tracks, 0x24 … 0x27)
  sound.arcadeMusic = (!!scene && scene.screen !== 6) || !!bossRun || (arcade?.run?.mode ?? 0) !== 0 || stage === LESSON_STAGE || stage === DRILL_STAGE;
  sound.holdMusic = !!scene?.keepMusic;
  // the volume button: 100 → 66 → 33 → off → 100 % (kept in local storage)
  const vol = $<HTMLButtonElement>('game-volume');
  const showVol = () => (vol.textContent = sound.level > 0 ? `♪ ${Math.round(sound.level * 100)}%` : '♪ off');
  showVol();
  vol.onclick = () => {
    const steps = [1, 0.66, 0.33, 0];
    const k = steps.findIndex((v) => Math.abs(v - sound.level) < 0.02);
    sound.setVolume(steps[(k + 1) % steps.length]!);
    showVol();
    vol.blur(); // Enter skips scenes: keep the keys away from the button
  };
  // (the world is made below; the script reads the players through it once it exists)
  let worldRef: World | undefined;
  const player = new EventPlayer(ef, {
    sound: (id) => sound.play(id),
    gameMode: bossRun && !scene ? 4 : (arcade?.run?.mode ?? 0), // DAT_00a3e760 (op 0x73, Boss mode's missing lines)
    rules: readBlockRules(a.pe, stage - 1, 64, ef.blocks().length),
    // FUN_004239a0: the variant by the players in (DAT_00a39540: 0 James, 1 Gary, 2 both)
    dialogue: (id) => {
      const v = worldRef ? Math.max(0, playersIn(worldRef)) : 0;
      return readDialogue(a.pe, id, v) ?? readDialogue(a.pe, id, 0) ?? readDialogue(a.pe, id, 2);
    },
    players: () => (worldRef ? gameCount(worldRef) : 1),
    playing: () => (worldRef ? playerCount(worldRef) : 1),
    common,
    holdFrames: Infinity, // the fight camera finishes by endFight() (FUN_0040cda0's rule)
    enemyCounts: () => ({ enemies: game?.world.enemies ?? 0, attackers: game?.world.attackers ?? 0, civilians: game?.world.civilians ?? 0, aims: game?.world.aims?.length ?? 0, camAimed: game?.world.fightCamAimed ?? false }),
    // (the network: the voice's end must not depend on this machine's audio — loading, a blocked sound, the device —
    // or the two games part: the line's subtitle time, from the data, stands in for it)
    channelBusy: (n) => n === 1 && (net ? player.subtitle !== undefined : (gameSound?.voiceBusy() ?? false)),
  });
  loading.say('Loading the chapter title, the messages and the menus…');
  await loadSkipSign(a);
  await loadTitle(a, stage);
  // the mission card (op 0x62): "MISSION" letters and the instruction images (objects/mission-card.ts)
  for (const id of [0xdb8, 0xdb9, 0xdba, 0xdbb, 0xdbc, 0xb72, 0xb73, 0xb74, 0xb75, 0xb78, 0xb79, 0xb7a, 0xb7b]) await loadSprite(a, id);
  // the lives (FUN_00487d40): "1P" 0x62B and the torch flames 0x736–0x73C
  for (let id = 0x62b; id <= 0x62b; id++) await loadSprite(a, id);
  for (let id = 0x736; id <= 0x73c; id++) await loadSprite(a, id);
  // player 2's (0x62C, 0x73E–0x744) and the start prompt 0x971
  for (const id of [0x62c, 0x971, ...Array.from({ length: 7 }, (_, k) => 0x73e + k)]) await loadSprite(a, id);
  // the subtitle font (FUN_00423ff0: @004decf0[char], '~' 0x69f)
  for (let c = 0x20; c < 0x80; c++) {
    const id = a.pe.i16(0x004decf0 + c * 2);
    if (id > 0) await loadSprite(a, id);
  }
  await loadSprite(a, 0x69f);
  if (scene?.roll !== undefined) {
    await Promise.all(staffRollModels().map((id) => loadModel(a, id)));
    await Promise.all(staffRollSprites(a.pe, scene.roll).map((id) => loadSpriteQuad(a, id)));
  }
  // the boss cards' scrolls (FUN_004251d0): scr_tod_boss1 0xb85…0xb8c; phase two's run sprite 0xb8d and "3, 2, 1"
  // 0xb8e…0xb90 (FUN_004b54f0); 0xb84 the Stage 5 boss's warning (FUN_004b3e70)
  for (let id = 0xb84; id <= 0xb90; id++) await loadSprite(a, id);
  // the other bosses' scrolls, four sprites each (@004dedf0 after the book, then the later phase's): Stage 2 0xbdc and
  // 0xbe0, 3 0xe50 and 0xe54, 4 0xe48, 5 0xdad and 0xdb1
  for (const base of { 2: [0xbdc, 0xbe0], 3: [0xe50, 0xe54], 4: [0xe48], 5: [0xdad, 0xdb1] }[stage] ?? []) for (let k = 0; k < 4; k++) await loadSprite(a, base + k);
  // G's file (FUN_00425420): the cover, the pages, Stage 1's picture page and the boss's name plates
  for (const id of [0x81e, 0x81f, 0x18d1]) await loadModel(a, id);
  // (each boss's own pair, from its record: Stage 1 … 6 = 0xcf … 0xd4 and 0xdd … 0xe2)
  for (let k = 0; k < 6; k++) for (const id of [0xcf + k, 0xdd + k]) await loadSprite(a, id);
  // the boss's life bar (FUN_00423ae0): blue 0xc9, red 0xca, yellow 0xcb, the frame 0xcc
  for (let id = 0xc9; id <= 0xcc; id++) await loadSprite(a, id);
  // the results screen (FUN_00492a60): the layout atlas 0x240, the gauge 0xdb5 / 0xdb6, the portraits 0 / 1
  for (const id of [0x240, 0xdb5, 0xdb6, 0, 1]) await loadSprite(a, id);
  // the name entry (FUN_00498fb0): the dimmer 0xe36, the notepaper 0xbc6 …, the places 0xbb2 … 0xbbb; the font
  for (const id of [0xe36, 0xbc6, 0xbc7, 0xbc8, 0xbbd, 0xbbc, 0xbcb, 0xbbe, 0xbca, 0xbcd, 0xbc9, 0xbcc]) await loadSprite(a, id);
  for (let id = 0xbb2; id <= 0xbbb; id++) await loadSprite(a, id);
  if (!nameFont) {
    const bin = await a.file('word/font.bin').catch(() => undefined);
    if (bin) nameFont = { font: new Font(a.pe, bin), pe: a.pe };
  }
  // the continue screen (FUN_00487620 / FUN_00487660): "CONTINUE" 0x242 and the digits 0x5f…0x68
  for (let id = 0x242; id <= 0x242; id++) await loadSprite(a, id);
  for (let id = 0x5f; id <= 0x68; id++) await loadSprite(a, id);
  // the challenge (FUN_00496a80, FUN_00497210 / FUN_004973a0): big digits 0xB9E…, small digits 0xDE2…, "Rest" 0xE3F,
  // "×" 0xE3B, the zombie head 0xE3E, "complete" 0xBEB / "failed" 0xBEC
  for (const id of [0xe3f, 0xe3b, 0xe3e, 0xbeb, 0xbec]) await loadSprite(a, id);
  for (let k = 0; k < 10; k++) {
    await loadSprite(a, a.pe.i16(0x0058ce0c + k * 2));
    await loadSprite(a, a.pe.i16(0x0058ce20 + k * 2));
  }
  if (my !== token) return;
  player.bands = readApproachBands(a.pe);
  // seed_rng (FUN_00451740): srand(the frames counted since the program's start) — 0 on the demo's screens (FUN_0047ed90:
  // 5, 9, 10, 11). A network game keeps one fixed seed: the two PCs exchange only their keys and must draw the same.
  // (?dev&seed=N: a run that repeats.)
  const query = new URLSearchParams(location.search);
  const devSeed = query.has('dev') && query.has('seed') ? Number(query.get('seed')) : undefined;
  const rng = new CrtRand(devSeed ?? (net ? 1 : scene && [5, 9, 10, 11].includes(scene.screen ?? 6) ? 0 : Math.trunc(Date.now() * 0.06) & 0x7fffffff));
  const world: World = {
    arcade: scene ? undefined : arcade,
    lesson: stage === LESSON_STAGE ? lessonState(a.pe) : undefined,
    drill: stage === DRILL_STAGE ? drillState() : undefined,
    heldKeys,
    voiceBusy: () => gameSound?.voiceBusy() ?? false,
    camPath: -1,
    camTime: 0,
    frame: 0,
    enter: false,
    titleUp: false,
    flags: player.flags,
    path: (id, t) => {
      const f = objectPath(id);
      return f ? f.op.file.objectSample(f.k, t) : undefined;
    },
    pathLength: (id) => pathLength(a.pe, id),
    skeletons: readCharacterTypes(a.pe),
    skins: readSkins(a.pe),
    motions: assets.motions,
    eye: [0, 0, 0],
    bands: player.bands,
    motionSet: (sk, kind) => readMotionSet(a.pe, sk, kind),
    rand: () => rng.next(),
    // the shot's body-part spheres (FUN_0040efd0): the model's bounds once loaded
    modelBounds: (id) => {
      const m = modelCache.get(id);
      if (m === undefined) void loadModel(a, id);
      return m ? { center: m.model.center, radius: m.model.radius } : undefined;
    },
    polModel: (id) => {
      const m = modelCache.get(id);
      if (m === undefined) void loadModel(a, id);
      return m?.model;
    },
    attackTable: (sk, set) => readAttackTable(a.pe, sk, set),
    attackSlots: [0, 0],
    hitPlayer: (p, hit, damage) => void hurtPlayer(world, p, hit, damage), // FUN_004846d0: a life, rank −2 (core/player.ts)
    nowMs: realTime, // GetTickCount
    // the ending (FUN_0041ea20): every player in state 7
    players: [
      { lives: (!scene && arcade?.lives) || startLives(a.pe, gameSettings(a.pe).life), grace: 0, hits: 0, startLives: startLives(a.pe, gameSettings(a.pe).life), state: scene?.evt === 'endevtbl.bin' ? 'ending' : undefined },
      // two players (re/notes/two-players.md): player 2's seat, not in until Start (state 9)
      ...(twoPlayers && !scene ? [{ lives: arcade?.player2?.lives ?? 0, grace: 0, hits: 0, startLives: startLives(a.pe, gameSettings(a.pe).life), state: arcade?.player2?.state ?? ('waiting' as const) }] : []),
    ],
    settings: gameSettings(a.pe),
    credits: arcade?.credits ?? { left: gameSettings(a.pe).continues === 0 ? Infinity : gameSettings(a.pe).continues },
    civilians: 0,
    // the run's statistics: Arcade's across its chapters, else this stage's (the ending keeps the last game's)
    run: (currentRun = arcade?.run ?? (scene?.evt === 'endevtbl.bin' && currentRun ? currentRun : newRun())),
    gameMode: bossRun && !scene ? 4 : (arcade?.run?.mode ?? 0),
    bossMode: bossRun && !scene ? bossRun : undefined,
    civiliansSaved: currentRun.civiliansSaved,
    civiliansSeen: currentRun.civiliansSeen,
    stage,
    screen: scene?.screen,
    // (the network: this side's gunshot / wrong key already played when the key was typed — previewSounds)
    sound: (id) => {
      if (!previewedSound(id)) sound.play(id);
    },
    // each stage's top 10 (objects/name-entry.ts) — kept in this browser
    highScores: {
      load: (st) => {
        if (net) return clone(net.records.highScores.get(st)); // (the network: the session's records)
        try {
          const v = localStorage.getItem(`ttotd.highscores.${st}`);
          return v ? (JSON.parse(v) as HighScore[]) : undefined;
        } catch {
          return undefined;
        }
      },
      save: (st, list) => {
        if (net) return void net.records.highScores.set(st, clone(list)!);
        try {
          localStorage.setItem(`ttotd.highscores.${st}`, JSON.stringify(list));
        } catch {
          /* storage full / off */
        }
      },
    },
    // the save's results history per stage (FUN_00492880) — kept in this browser
    resultHistory: {
      load: (st) => {
        if (net) return clone(net.records.results.get(st));
        try {
          const v = localStorage.getItem(`ttotd.results.${st}`);
          return v ? (JSON.parse(v) as ResultHistory) : undefined;
        } catch {
          return undefined;
        }
      },
      save: (st, h) => {
        if (net) return void net.records.results.set(st, clone(h)!);
        try {
          localStorage.setItem(`ttotd.results.${st}`, JSON.stringify(h));
        } catch {
          /* storage full / off */
        }
      },
    },
    view: identity(),
    projScale: 240 * cameraProjection(0x1d3b, 4 / 3)[5]!,
    inFight: false,
    wordPickedFrame: -1,
    targets: [-1, -1],
    camYaw: 0,
    enemies: 0,
    attackers: 0,
    active: 0,
    pe: a.pe,
    say: (id) => player.say(id, 'civilian: '),
    prefetchModels: (ids) => { for (const id of ids) if (id > 0) void loadModel(a, id); },
    route: (n) => player.setRoute(n),
  };
  worldRef = world;

  // Word files the stage can ask for (stageWordGroups), decoded up front
  const wordFiles = new Map<string, WordEntry[]>();
  const wordNames: string[] = [];
  for (const group of stageWordGroups(stage))
    for (let level = 1; ; level++) {
      const name = wordFileName(a.pe, group, level);
      if (!name) break;
      if (fs.has(`word/${name}`)) wordNames.push(name);
    }
  loading.say(`Reading the word lists… (${wordNames.length} files)`);
  await Promise.all(wordNames.map(async (name) => void wordFiles.set(name, decodeWordList(await a.file(`word/${name}`)))));
  if (my !== token) return;
  const deck = new WordDeck(a.pe, (name) => wordFiles.get(name), rng, stage - 1);
  world.words = deck;
  if (!scene && arcade?.rank) deck.putRank(arcade.rank);
  if (!scene && arcade?.run?.mode === 1) startItemSlots(world, pieceStore().unlocks, arcade.slots);
  let note = '';
  // the demo (FUN_00411820 → FUN_0044e9c0) starts its block as it is: nothing of the blocks before
  const quick = block > 0 && !primed && !scene && !bossRun && !net && !twoPlayers && stage <= 6 && player.takeRoute(block);
  if (block > 0 && !quick && !scene?.demo && stage !== LESSON_STAGE && stage !== DRILL_STAGE && !(bossRun && !scene) && !player.prime(block).length) {
    note = `Stage ${stage} has no block ${block} reachable from the start — playing from the beginning.`;
    block = 0;
  }
  if (withSelect) loading.say('Loading the chapter select…');
  if (withSelect) await Promise.all(SELECT_SPRITES.map((id) => loadSprite(a, id)));
  // Boss mode (FUN_00423250): the stage's picture @004dece4[stage] … (20 tiles), the clock's digits and marks
  if (bossRun && !scene && stage >= 1 && stage <= 6) {
    const pic = a.pe.u16(0x004dece4 + (stage - 1) * 2);
    await Promise.all([...Array.from({ length: 20 }, (_, k) => pic + k), ...Array.from({ length: 10 }, (_, k) => 0xe72 + k), 0x6ad, 0x6b5].map((id) => loadSprite(a, id)));
  }
  // Training mode's messages (@0058df84[1…17]), digits (0xb9e…) and "-5SEC"
  if (stage === TRAINING_STAGE)
    await Promise.all([...Array.from({ length: 18 }, (_, k) => a.pe.i16(0x0058df84 + k * 2)), ...Array.from({ length: 10 }, (_, k) => 0xb9e + k), 0xb7d].filter((id) => id > 0).map((id) => loadSprite(a, id)));
  if (my !== token) return;
  // (Drill mode: the select and a drill start their block at entry 0 — FUN_004a6830 leaves DAT_00a11850 0)
  // (Boss mode: the select and the bosses' blocks from entry 0 too — FUN_0044e780 with mode 4)
  player.start(quick ? 0 : block, !!scene?.demo || withSelect || stage === LESSON_STAGE || stage === DRILL_STAGE || (!!bossRun && !scene));
  const boxes = new WordBoxes(a.pe, deck);
  loading.say(`Loading ${place}: the ground…`);
  // load_coli(0) + load_coli(stage): the collision meshes event op 0x10 points into (the drill's coliT). Drill mode's
  // set-up (FUN_004a6d20) loads coli 1 over it for blocks 0xb / 0xd and coli 2 for 3 / 0x17
  const coliFile = async (n: string) => (fs.has(`coli/${n}`) ? await a.file(`coli/${n}`) : undefined);
  const drillColi = stage !== DRILL_STAGE ? 0 : block === 0xb || block === 0xd ? 1 : block === 3 || block === 0x17 ? 2 : 0;
  const coliIndex = drillColi || stage;
  const coli = new CollisionFiles(await coliFile(coliFileName(a.pe, 0)), scene && !scene.demo ? undefined : await coliFile(coliFileName(a.pe, coliIndex)));
  if (my !== token) return;
  const stepper = new FrameStepper(player, world, boxes, (id, t) => {
    // FUN_0040e8b0 takes any path id: the camera paths (cp_st) or, failing that, the object paths (op_st — e.g. 0x169)
    const k = slot.ids.indexOf(id);
    if (k >= 0) return camFile.sample(k, t);
    for (const x of extraCams) {
      const i = x.ids.indexOf(id);
      if (i >= 0) return x.file.sample(i, t);
    }
    const f = objectPath(id);
    return f ? f.op.file.sample(f.k, t) : undefined;
  }, a.pe, coli);
  // FUN_0041ea20: no event script (the table is loaded, FUN_0044e780 never called) — the staff roll's tasks and music
  if (scene?.roll !== undefined) {
    player.halted = true;
    const roll = new StaffRoll(world, scene.roll, !!bossRun);
    for (const obj of [roll, ...roll.figures(world)]) stepper.objects.push({ obj, type: -1 });
    sound.play(0x10000000);
  }
  game = {
    stage, scene, areas, sky: new Sky(readSkyTable(a.pe)), camFile, camIds: slot.ids, player, world, stepper, boxes,
    get objects() {
      return stepper.objects.map((o) => o.obj);
    },
    acc: 0, last: performance.now(), enter: false, bars: 0, note, overFrames: 0, demoLeft: scene?.demo?.frames,
  };
  // debug: the running game for inspection from the console / test scripts
  if (new URLSearchParams(location.search).has('dev')) Object.assign(window, { ttotdGame: game, ttotdResultsTwo: ResultsTwo, ttotdSound: () => gameSound, ttotdSprites: spriteImages, ttotdLoadSprite: (id: number) => loadSprite(a, id), ttotdTexture: async (set: string, k: number) => { const t = (await a.textures(set, false))?.get(k); return t ? textureCanvas(t) : undefined; } });
  // dev: `results` opens the results screen at once with sample statistics (objects/results.ts)
  // dev: `pieces=C` shows Original mode's puzzle pieces for chapter C (index 0…5) at once, every condition met
  const devPieces = new URLSearchParams(location.search).get('pieces');
  if (new URLSearchParams(location.search).has('dev') && devPieces !== null) {
    const pz = new PuzzleScreen(a.pe, world, pieceStore(), { chapter: Number(devPieces) || 0, value: 9999, accuracy: 100, wordsA: 99, continued: false });
    game.puzzle = pz;
    game.stepper.objects.push({ obj: pz, type: -1 });
  }
  if (new URLSearchParams(location.search).has('dev') && new URLSearchParams(location.search).has('results')) {
    const st = statsOf(world, 0);
    addPoints(st, 1834);
    [[1, 35, 12], [2, 20, 9], [3, 15, 6], [4, 10, 2], [5, 5, 1]].forEach(([c, pts, n]) => {
      for (let i = 0; i < n!; i++) addPoints(st, pts!, c);
    });
    st.keys = 412;
    st.correct = 398;
    world.rescues = 2;
    stepper.objects.push({ obj: new Results(world, a.pe, stage - 1), type: 0x61 });
  }
  if (quick) {
    const run = new QuickRun(player, world, boxes, stepper, block), prefetch = world.prefetchModels, running = game;
    const text = `Playing the ${place} blocks before block ${block}`;
    world.prefetchModels = undefined; // (nothing is drawn)
    sound.hold(true);
    await loading.show(`${text}…`);
    let shown = performance.now();
    while (!run.arrived && !run.failed) {
      run.frame(() => stepFrame(running, false));
      if (pendingLoads.size) await Promise.all([...pendingLoads]);
      if (performance.now() - shown > 200) {
        await loading.show(`${text}… ${Math.round(run.frames / 60)} s of play`);
        shown = performance.now();
      }
      if (my !== token) return;
    }
    if (run.failed) return startGame(fs, stage, at, block, scene, true);
    run.finish();
    world.prefetchModels = prefetch;
    sound.hold(false);
    // the models in place now, so the first picture has them
    await loading.models(a, `Loading ${place}: what stands in block ${block}`, stepper.objects.flatMap(({ obj }) => (obj.draw(world) ?? []).map((d) => d.model)).filter((id) => id > 0));
    if (my !== token) return;
    game.last = performance.now();
  }
  // dev: `autotype` types every shown word during the fast-forward (one word every 30 frames); `autotype=N` only
  // for the first N frames
  const q = new URLSearchParams(location.search);
  const autotype = q.has('autotype'), typeUntil = Number(q.get('autotype') || Infinity);
  for (let i = 0; i < at; i++) {
    if (autotype && i < typeUntil && i % 30 === 0 && !game.stepper.keys.length) {
      const b = game.boxes.boxes.find((x) => x.shown && x.typed === 0 && x.word);
      if (b?.word) game.stepper.keys.push(...[...b.word].filter((c) => c !== ' ').map((c) => c.toUpperCase()));
    }
    stepFrame(game, false);
    // a motion requested this frame: wait for it, as real-time play would have it a frame or two later
    if (pendingLoads.size) await Promise.all([...pendingLoads]);
    if (my !== token) return;
  }
  // models requested by the first draws load asynchronously; give them a moment
  if (at) {
    game.frozen = true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  setStatus(note);
  raf = requestAnimationFrame(frame);
}

// --- the start-up logos (engine objects/boot-logos.ts) ------------------------------------------------------------

interface BootRun {
  fs: GameFS;
  logos: BootLogos;
  acc: number;
  last: number;
}
let boot: BootRun | undefined;

/** Screen 0xf: the two logos; then the opening (screen 0xb); then the title. */
export async function startBoot(fs: GameFS) {
  playMode = true;
  quitGame();
  const my = ++token;
  $('game').hidden = false;
  const a = (await new LoadingText(my).basics(fs, false)).assets;
  for (const id of BOOT_LOGOS) await loadSprite(a, id);
  if (my !== token) return;
  boot = { fs, logos: new BootLogos(), acc: 0, last: performance.now() };
  setStatus('');
  $('game-help').textContent = document.body.classList.contains('play') ? '' : 'Esc: back to the tools';
  raf = requestAnimationFrame(bootFrame);
}

function bootFrame(now: number) {
  raf = requestAnimationFrame(bootFrame);
  const b = boot;
  if (!b) return;
  b.acc += Math.min(now - b.last, 250) * 0.06;
  b.last = now;
  for (let n = 0; b.acc >= 1 && n < 8; n++) {
    b.acc -= 1;
    if (b.logos.step()) {
      void startOpening(b.fs); // FUN_00472210 → screen 0xb
      return;
    }
  }
  const r = renderer!, canvas = r.canvas;
  const { cw, ch } = gameCanvasSize();
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  r.clear(0, 0, 0);
  const ov = $('game-overlay');
  const rect = canvas.getBoundingClientRect();
  Object.assign(ov.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  const dpr = renderDpr(rect.height);
  const cv = titleCanvas();
  const w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const ctx = cv.getContext('2d')!;
  ctx.clearRect(0, 0, cv.width, cv.height);
  const s = cv.width / 640;
  const d = b.logos.draw();
  const img = d && spriteImages.get(d.id);
  if (!d || !img) return;
  // FUN_00493cb0: (320, 240), flags 10 — centred
  ctx.globalAlpha = Math.max(0, Math.min(1, d.alpha));
  blit(ctx, img, (320 - img.width / 2) * s, (240 - img.height / 2) * s, img.width * s, img.height * s);
  ctx.globalAlpha = 1;
}

/**
 * The opening (next-screen table @005b8af0: 0xf → 0xb → 0xa → 3). Screen 0xb (FUN_00401160): DAT_00a10c08 = 0xd,
 * adv2evtbl.bin — the card, then the story (camera paths 0x22… of cp_demo2.bin). Screen 0xa (FUN_00401000):
 * DAT_00a10c08 = 0xc, advevtbl.bin (paths 0x00… of cp_demo.bin). Each ends when its script runs out (FUN_0044e980 →
 * DAT_00a39678 → FUN_00472210).
 */
/**
 * Port only: when the browser holds sound back until the page is clicked or a key pressed (its autoplay rule), a
 * full-screen gate waits for that first, so the opening is not played silent.
 */
async function soundGate(): Promise<void> {
  if (await audioAllowed()) return;
  const gate = document.createElement('div');
  gate.id = 'sound-gate';
  gate.innerHTML = '<div class="sound-gate-text">CLICK OR PRESS ANY KEY TO START</div><div class="sound-gate-note">The browser plays sound only after a click or key press.</div>';
  document.body.append(gate);
  await new Promise<void>((done) => {
    const go = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.removeEventListener('keydown', go, true);
      window.removeEventListener('pointerdown', go, true);
      unlockAudio();
      gate.remove();
      done();
    };
    window.addEventListener('keydown', go, true);
    window.addEventListener('pointerdown', go, true);
  });
}

/** `part` 2 (dev): from its second part. */
export async function startOpening(fs: GameFS, part = 1) {
  await soundGate();
  playMode = true;
  const part2 = () => void startGame(fs, 13, 0, 0, { fs, screen: 0xa, evt: 'advevtbl.bin', cam: 'cp_demo.bin', next: () => void startTitle(fs), keepMusic: true });
  if (part === 2) return part2();
  return startGame(fs, 14, 0, 0, { fs, screen: 0xb, evt: 'adv2evtbl.bin', cam: 'cp_demo2.bin', next: part2 });
}

/**
 * The ending (mode 7, FUN_0041ea20): the staff roll (objects/staff-roll.ts) — cameras cp_end.bin, no event script; then
 * the final evaluation (mode 0xb, startEvaluation) with its name entry and the title, or Boss mode's select. The roll is
 * Arcade's (0) or Original's (1); in Boss mode card 10's or 11's (FUN_0041ed00).
 */
export function startEnding(fs: GameFS, roll: 0 | 1) {
  playMode = true;
  return startGame(fs, 12, 0, 0, { fs, screen: 6, evt: 'endevtbl.bin', cam: 'cp_end.bin', roll, next: () => void startTitle(fs) });
}

/**
 * The epilogue in endevtbl.bin, which the exe loads but never starts (dev only): from block 0 one player (player 1's
 * side), 1 player 2's side, 2 two players; by the route (type 0x65 in block 3) blocks 4–6, then block 7.
 */
export function startEpilogue(fs: GameFS, side = 0) {
  playMode = true;
  return startGame(fs, 12, 0, side, { fs, screen: 6, evt: 'endevtbl.bin', cam: 'cp_end.bin', next: () => void startTitle(fs) });
}

export function quitBoot() {
  if (!boot) return;
  boot = undefined;
  cancelAnimationFrame(raf);
  titleCanvas().getContext('2d')?.clearRect(0, 0, 1e5, 1e5);
}

// --- the title screen (engine objects/title.ts) -------------------------------------------------------------------

interface TitleRun {
  fs: GameFS;
  scene: TitleScene;
  sky: Sky;
  cam: CameraFile;
  camIndex: number;
  light: SceneLight;
  light1: SceneLight;
  enter: boolean;
  acc: number;
  last: number;
  view?: { view: Mat4; eye: [number, number, number] };
}
let title: TitleRun | undefined;
/** Play mode (the page without ?dev / ?tools): the title comes back when a game ends. */
let playMode = false;
/** The tool page's ▶ PLAY: a game on its own (Esc quits), not part of the title → menu flow. */
export function setPlayMode(on: boolean) {
  playMode = on;
}

/** Play mode: the title screen, then (Enter) the mode select. */
export async function startTitle(fs: GameFS) {
  playMode = true;
  quitGame();
  const my = ++token;
  $('game').hidden = false;
  const loading = new LoadingText(my);
  loading.say('Loading the title…');
  const a = (await loading.basics(fs)).assets;
  if (my !== token || !assets) return;
  const slot = readCameraSlots(a.pe).find((x) => x.file === 'cp_demo.bin');
  if (!slot || !fs.has('cam/cp_demo.bin')) {
    setStatus('cam/cp_demo.bin missing');
    return;
  }
  const cam = new CameraFile(await a.file('cam/cp_demo.bin'), slot.ids.length);
  await loading.models(a, 'Loading the title: buildings and textures', [...TITLE_SCENERY, TITLE_TORSO, 0x110d]);
  loading.say('Loading the title: pictures…');
  for (const id of [...TITLE_LOGO, 0x970, 0xb15, 0x247, 0x974]) await loadSprite(a, id);
  if (my !== token) return;
  gameSound?.stopAll();
  gameSound = new GameSound(a.pe, async (path) => (fs.has(path) ? new Uint8Array(await fs.read(path)) : undefined));
  const sound = gameSound;
  // FUN_004959f0 at the set-up: the sounds and the music stop — the title and the menu have no music, only the voice
  sound.arcadeMusic = true;
  const rng = new CrtRand(Date.now() & 0x7fffffff);
  const light: SceneLight = { ...DEFAULT_SCENE_LIGHT, color: [...DEFAULT_SCENE_LIGHT.color], fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] };
  // the original opens on the logo (DAT_005f2c88 set at the title's set-up): no intro
  const scene = new TitleScene({ pe: a.pe, skeletons: readCharacterTypes(a.pe), skins: readSkins(a.pe), motions: assets.motions, rand: () => rng.next(), sound: (id) => sound.play(id) }, light, true);
  const camIndex = slot.ids.indexOf(TITLE_CAMERA_PATH);
  title = {
    fs, scene, cam, camIndex, light,
    light1: { ...DEFAULT_SCENE_LIGHT, color: [1, 1, 1], intensity: 0.7, pitch: 0, yaw: 0, fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] },
    sky: new Sky(readSkyTable(a.pe)), enter: false, acc: 0, last: performance.now(),
  };
  setStatus('');
  $('game-help').textContent = document.body.classList.contains('play') ? 'Enter: start' : 'Enter: start · Esc: back to the tools';
  raf = requestAnimationFrame(titleFrame);
}

function titleFrame(now: number) {
  raf = requestAnimationFrame(titleFrame);
  const t = title;
  if (!t) return;
  t.acc += Math.min(now - t.last, 250) * 0.06;
  t.last = now;
  for (let n = 0; t.acc >= 1 && n < 8; n++) {
    t.acc -= 1;
    const enter = t.enter;
    t.enter = false;
    const r = t.scene.step(enter);
    if (r === 'menu') {
      void startModeSelect(t.fs); // FUN_00472240(4)
      return;
    }
    // frame 1380 → FUN_00472210: screen 9, the how-to-play scene of the attract loop
    if (r === 'demo') {
      void startTutorial(t.fs);
      return;
    }
    const c = t.scene.camera((time) => t.cam.sample(t.camIndex, time));
    const view = cameraView(cameraFromSample(c));
    t.view = { view: mul(view, D3D_VIEW_FLIP), eye: c.eye };
    t.sky.update(0, 1, c.eye); // FUN_0047efe0: row 0, turning
  }
  drawTitleScreen(t);
}

function drawTitleScreen(t: TitleRun) {
  const r = renderer!, canvas = r.canvas;
  const { cw, ch } = gameCanvasSize(true);
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  const dpr = renderDpr(ch);
  const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  r.clear(0, 0, 0);
  if (t.view) {
    const sl = { ...t.light, color: t.scene.lightColor };
    const fog = sl.fog ? { color: sl.fogColor } : (false as const);
    const opts = { world: identity(), view: t.view.view, proj: cameraProjection(0x1d3b, w / h), lit: true, culling: true, lighting: d3dLighting(sl), eye: t.view.eye, fog };
    const scenery = TITLE_SCENERY.map((model) => ({ model, world: identity() }));
    drawScene3D(r, opts, d3dLighting({ ...t.light1, fog: sl.fog, fogStart: sl.fogStart, fogEnd: sl.fogEnd, fogColor: sl.fogColor }), [t.sky.draw(), scenery, t.scene.draw()]);
  }
  // the 2D layer (FUN_004978a0) on the overlay canvas
  const ov = $('game-overlay');
  const rect = canvas.getBoundingClientRect();
  Object.assign(ov.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  const cv = titleCanvas();
  const cw2 = Math.round(rect.width * dpr), ch2 = Math.round(rect.height * dpr);
  if (cv.width !== cw2 || cv.height !== ch2) { cv.width = cw2; cv.height = ch2; }
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  const s = centre2D(ctx, cv.width, cv.height);
  const o = t.scene.overlay();
  const put = (id: number, x: number, y: number, flags: number, alpha = 1) => {
    const img = spriteImages.get(id);
    if (!img || alpha <= 0) return;
    // FUN_004c0320's anchor: flags & 3 / (flags >> 2) & 3 — 0 → top-left, 10 → centred, 0xe → centred x, bottom
    let ax = flags & 3, ay = (flags >> 2) & 3;
    if (flags === 0) [ax, ay] = [1, 1];
    ctx.globalAlpha = Math.min(1, alpha);
    blit(ctx, img, x * s + ((1 - ax) * img.width * s) / 2, y * s + ((1 - ay) * img.height * s) / 2, img.width * s, img.height * s);
    ctx.globalAlpha = 1;
  };
  TITLE_LOGO.forEach((id, i) => put(id, 36 + 128 * i, 28, 0, o.logo));
  if (o.credits) {
    put(0x970, 372, 379, 10);
    put(0xb15, 320, 454, 0xe);
    put(0x247, 183, 426, 0);
  }
  if (o.prompt) put(0x974, 160, 334, 5);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// --- the how-to-play scene (screen 9, engine objects/tutorial.ts) -------------------------------------------------

interface TutorialRun {
  fs: GameFS;
  scene: TutorialScene;
  cam: CameraFile;
  camIndex: number;
  light: SceneLight;
  enter: boolean;
  acc: number;
  last: number;
  view?: { view: Mat4; eye: [number, number, number]; game: Mat4 };
}
let tutorial: TutorialRun | undefined;

export async function startTutorial(fs: GameFS) {
  playMode = true;
  quitGame();
  const my = ++token;
  $('game').hidden = false;
  if (assets?.fs !== fs) {
    const a = await Assets.open(fs);
    assets = { fs, assets: a, motions: motionLibrary(a) };
  }
  const a = assets.assets;
  await assets.motions.preload();
  renderer ??= new Renderer($<HTMLCanvasElement>('game-canvas'));
  const slot = readCameraSlots(a.pe).find((x) => x.file === 'cp_tuto.bin');
  if (!slot || !fs.has('cam/cp_tuto.bin')) {
    void startOpening(fs);
    return;
  }
  const cam = new CameraFile(await a.file('cam/cp_tuto.bin'), slot.ids.length);
  await loadModel(a, TUTORIAL_SCENERY);
  // the shot markers (@005b99e8 / @005b99ec + 0..8) and the hit flash 0x96a: loaded before they are first shown
  const marks = [a.pe.i16(0x005b99e8), a.pe.i16(0x005b99ec)].flatMap((m) => Array.from({ length: 9 }, (_, i) => m + i));
  await Promise.all([...marks, 0x96a].map((id) => loadModel(a, id)));
  // the word boxes' frame and the typing HUD's models (as for play)
  const hud = [0x129e, 0x1373, 0x170c, 0x12a3, 0x19d, 0x1738, 0x12c5, 0x13dd, 0x1769, 0x1ccb, 0xd56, 0xd57, 0xd58, 0xd59, 0xd5a, 0x1b80, 0x1cc3, 0x1cab, 0x1ca5, 0x1c26, 0x1c27, 0x1c28].concat(Array.from({ length: 5 }, (_, i) => 0x1cc4 + i), Array.from({ length: 20 }, (_, i) => 0x1cac + i), Array.from({ length: 0x66 }, (_, i) => 0x11b3 + i));
  await Promise.all(hud.map((id) => loadModel(a, id)));
  const panels = Array.from({ length: 10 }, (_, i) => a.pe.i32(0x005e9e88 + i * 0x14));
  for (const id of [...panels, ...TUTORIAL_HUD, 0x974]) await loadSprite(a, id);
  if (my !== token) return;
  gameSound?.stopAll();
  gameSound = new GameSound(a.pe, async (path) => (fs.has(path) ? new Uint8Array(await fs.read(path)) : undefined));
  const sound = gameSound;
  sound.arcadeMusic = true;
  const rng = new CrtRand(Date.now() & 0x7fffffff);
  // the words: group 0 (FUN_004b1510(−1, 100) → level 1)
  const wordFiles = new Map<string, WordEntry[]>();
  for (let level = 1; ; level++) {
    const name = wordFileName(a.pe, 0, level);
    if (!name) break;
    if (fs.has(`word/${name}`)) wordFiles.set(name, decodeWordList(await a.file(`word/${name}`)));
  }
  if (my !== token) return;
  const scene = new TutorialScene({
    pe: a.pe, skeletons: readCharacterTypes(a.pe), skins: readSkins(a.pe), motions: assets.motions,
    rand: () => rng.next(), sound: (id) => sound.play(id),
    deck: new WordDeck(a.pe, (name) => wordFiles.get(name), rng, 10),
    projScale: 240 * cameraProjection(0x1d3b, 4 / 3)[5]!,
    settings: gameSettings(a.pe),
  });
  const camIndex = slot.ids.indexOf(TUTORIAL_CAMERA_PATH);
  tutorial = { fs, scene, cam, camIndex, light: { ...DEFAULT_SCENE_LIGHT, color: [...DEFAULT_SCENE_LIGHT.color], fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] }, enter: false, acc: 0, last: performance.now() };
  if (new URLSearchParams(location.search).has('dev')) Object.assign(window, { ttotdTutorial: tutorial, ttotdSprites: spriteImages });
  setStatus('');
  $('game-help').textContent = 'Enter: to the title';
  raf = requestAnimationFrame(tutorialFrame);
}

function tutorialFrame(now: number) {
  raf = requestAnimationFrame(tutorialFrame);
  const t = tutorial;
  if (!t) return;
  t.acc += Math.min(now - t.last, 250) * 0.06;
  t.last = now;
  for (let n = 0; t.acc >= 1 && n < 8; n++) {
    t.acc -= 1;
    const enter = t.enter;
    t.enter = false;
    // FUN_004ad210, the first task: the camera at its time, before the timeline and the zombies
    const c = cameraFromSample(t.cam.sample(t.camIndex, t.scene.camTime));
    const view = cameraView(c);
    t.view = { view: mul(view, D3D_VIEW_FLIP), eye: c.eye, game: view };
    t.scene.view = view;
    const r = t.scene.step(enter);
    if (r === 'title') {
      void startTitle(t.fs).then(() => gameSound?.play(0x121a9));
      return;
    }
    if (r === 'next') {
      void startDemo(t.fs); // FUN_00472210 → screen 5
      return;
    }
  }
  const r = renderer!, canvas = r.canvas;
  const { cw, ch } = gameCanvasSize(true); // (the HUD and the captions that point at it stay in the 4:3 middle)
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  const dpr = renderDpr(ch);
  const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  r.clear(0, 0, 0);
  if (t.view) {
    const lighting = d3dLighting(t.light);
    const opts = { world: identity(), view: t.view.view, proj: cameraProjection(0x1d3b, w / h), lit: true, culling: true, lighting, eye: t.view.eye, fog: false as const };
    drawScene3D(r, opts, lighting, [[{ model: TUTORIAL_SCENERY, world: identity() }], t.scene.draw()]);
    drawTypingLayer(r, opts, t.view.game, (tw) => t.scene.drawTyping(tw));
    drawScene3D(r, opts, lighting, [t.scene.drawFlashes()]);
  }
  const ov = $('game-overlay');
  const rect = canvas.getBoundingClientRect();
  Object.assign(ov.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  const cv = titleCanvas();
  const cw2 = Math.round(rect.width * dpr), ch2 = Math.round(rect.height * dpr);
  if (cv.width !== cw2 || cv.height !== ch2) { cv.width = cw2; cv.height = ch2; }
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  const s = centre2D(ctx, cv.width, cv.height);
  const put = (id: number, x: number, y: number) => {
    const img = spriteImages.get(id);
    if (img) blit(ctx, img, x * s, y * s, img.width * s, img.height * s);
  };
  for (const o of t.scene.overlay()) put(o.id, o.x, o.y);
  // FUN_00410ee0 on screen 9: "PRESS ENTER KEY" at (160, 398)
  if (t.scene.frame > 3 && (t.scene.frame & 0x20) === 0) put(0x974, 160, 398);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// --- the gameplay demo (screen 5, FUN_00411820) -----------------------------------------------------------------

/** DAT_00a11a54: the demo shown next — one a round of the attract loop, the table @00598c78 in turn. */
let demoIndex = 0;

/**
 * Screen 5: entry DAT_00a11a54 of @00598c78 (12 bytes: u16 stage index, u16 start block DAT_00a11874, i16 frames
 * DAT_005fa14c, i16 —, u32 music; stage index −1 ends the table → entry 0), played as arcade play (DAT_00a3e760 = 0)
 * by the demo's typist. Then DAT_00a11a54 + 1 and the next screen: 0xf, the logos (skipped here) → the opening.
 * Not ported: the odd entries' DAT_005ea730 = 'K' (the romaji matcher, FUN_00402080) — typed by the English rules.
 */
export async function startDemo(fs: GameFS, index?: number) {
  if (index !== undefined) demoIndex = index;
  if (assets?.fs !== fs) {
    const a = await Assets.open(fs);
    assets = { fs, assets: a, motions: motionLibrary(a) };
  }
  const pe = assets.assets.pe;
  if (pe.u16(0x00598c78 + demoIndex * 12) === 0xffff) demoIndex = 0;
  const e = 0x00598c78 + demoIndex * 12;
  const stage = pe.u16(e) + 1, block = pe.u16(e + 2), frames = pe.i16(e + 4), music = pe.u32(e + 8);
  const next = () => {
    demoIndex++;
    void startOpening(fs);
  };
  return startGame(fs, stage, 0, block, { fs, screen: 5, next, demo: { frames, music } });
}

export function quitTutorial() {
  if (!tutorial) return;
  tutorial = undefined;
  cancelAnimationFrame(raf);
  titleCanvas().getContext('2d')?.clearRect(0, 0, 1e5, 1e5);
}

/** Arcade's Training mode: stage index 6 (DAT_00a10c08 = 6). */
const TRAINING_STAGE = 7;
/** Tutorial mode: stage index 8 (lesevtbl.bin, cp_tuto). */
const LESSON_STAGE = 9;
let lessons: LessonState | undefined;
/** The tutorial's progress (DAT_00a3e5da…de, the save file's) kept in local storage. */
function lessonState(pe: PeImage): LessonState {
  if (!lessons) {
    let saved: number[] | undefined;
    try {
      const v = JSON.parse(localStorage.getItem('ttotd.tutorial') ?? 'null');
      if (Array.isArray(v) && v.length === 5) saved = v.map(Number);
    } catch { /* none */ }
    lessons = newLessonState(saved);
    lessons.save = () => localStorage.setItem('ttotd.tutorial', JSON.stringify(lessons!.progress));
  }
  lessons.uk = gameSettings(pe).keyboard === 1; // the Options' Keyboard Type
  return lessons;
}

/** A lesson's key: upper-cased; the pound sign is the game's character 0x7f. */
const lessonKey = (k: string) => (k === '£' ? '\x7f' : k.toUpperCase());

/** Mode Select → Tutorial (DAT_00a3e760 = 2): the lesson menu, block 0. */
export function startTutorialMode(fs: GameFS, block = 0) {
  return startGame(fs, LESSON_STAGE, 0, block);
}

/** Drill mode: stage index 7 (trnevtbl.bin, cp_train). */
const DRILL_STAGE = 8;
let drills: DrillState | undefined;

/** GetTickCount for the drills' clock: real time, less the time the page was hidden (the frames stop then). */
let hiddenMs = 0, hiddenAt: number | undefined;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = performance.now();
  else if (hiddenAt !== undefined) {
    hiddenMs += performance.now() - hiddenAt;
    hiddenAt = undefined;
  }
});
const realTime = () => (hiddenAt ?? performance.now()) - hiddenMs;
/** The drills' stored grades (DAT_00a3b700…), records (DAT_00a3dfa8…) and the select's place, kept in local storage. */
function drillState(): DrillState {
  if (!drills) {
    let grades: number[] | undefined, place = 0, records: DrillRecord[] | undefined;
    try {
      const v = JSON.parse(localStorage.getItem('ttotd.drill') ?? 'null');
      if (Array.isArray(v?.grades) && v.grades.length === DRILL_COUNT) grades = v.grades.map(Number);
      place = Number(v?.place) || 0;
      if (Array.isArray(v?.records)) records = v.records;
    } catch { /* none */ }
    drills = newDrillState(grades, place, records);
    drills.allOpen = true; // (the original opens them by grades)
    drills.save = () => localStorage.setItem('ttotd.drill', JSON.stringify({ grades: drills!.grades, place: drills!.place, records: drills!.records }));
  }
  return drills;
}

/** Mode Select → Drill (DAT_00a3e760 = 3): the drill select, block 0. */
export function startDrillMode(fs: GameFS, block = 0) {
  return startGame(fs, DRILL_STAGE, 0, block);
}

/** Arcade's run (DAT_00a11a20, kept across stages) — set by the mode select's Arcade. */
let arcade: ArcadeSelect | undefined;
/** The statistics of the run being played (kept into the ending for its evaluation). */
let currentRun: RunStats | undefined;
/** The next startGame runs the chapter select first (block 0 from entry 0). */
let arcadeSelect = false;

/**
 * Two players (re/notes/two-players.md): player 2's seat in the games started — 'bot' a dev typist (`?p2=bot`), 'net'
 * the other PC (the network mode).
 */
let twoPlayers: { p2: 'bot' | 'net' } | undefined = new URLSearchParams(location.search).get('p2') === 'bot' ? { p2: 'bot' } : undefined;

/** The dev bot for player 2: Start a second after its seat is free, then the typing flags 4 | 8 now and then (like the demo's typist). */
function playerTwoBot(w: World): boolean {
  const s = w.players?.[1];
  if (!s) return false;
  if (s.state === 'waiting') return w.frame % 120 === 60;
  if (s.state === 'continue') return (s.countdown ?? 0) < 0x8000;
  if (s.state !== 'playing') return false;
  if ((w.typingFlags2 ?? 0) === 0 && w.frame % (w.targets[1] === -1 ? 40 : 9) === 0) w.typingFlags2 = 4 | 8;
  return false;
}

/** Arcade from its chapter select (the mode select's Arcade); `cleared` per chapter as DAT_00a11a20 (dev). */
export function startArcade(fs: GameFS, cleared: number[] = [], stage?: number, block?: number, mode = 0) {
  // FUN_00411690(FUN_00498500): the run's continues from the Options (Free Play: no limit)
  const c = assets ? gameSettings(assets.assets.pe).continues : 5;
  arcade = { cleared: newChapters().map((v, i) => cleared[i] ?? v), run: { ...newRun(), mode }, credits: { left: c === 0 ? Infinity : c }, pieces: mode === 1 ? pieceStore() : undefined };
  // dev: straight into a stage / block of the run (no select)
  if (stage !== undefined) return startGame(fs, stage, Number(new URLSearchParams(location.search).get('at') ?? 0) || 0, block ?? 0);
  arcadeSelect = true;
  return startGame(fs, 1);
}

// --- the network mode (net.ts) -------------------------------------------------------------------------------------

/** The network session in play: the connection, the frame exchange, the host's settings. */
let net: { session: NetSession; lock: Lockstep; settings: NetSettings; records: SessionRecords; desync?: boolean; waiting?: boolean } | undefined;

/**
 * A network session's records — the stage histories and top 10s, the score tables, the evaluation ranking — fresh and
 * alike on both sides and kept only for the session. Each browser's own saved records differ (what each player played
 * before) and decide the game: a top-10 place gives a life, a high score opens the name entry; read from them, the two
 * games would part (and one would wait in a name entry the other never shows). Each browser's records are left alone.
 */
interface SessionRecords {
  results: Map<number, ResultHistory>;
  highScores: Map<number, HighScore[]>;
  /** [Arcade, Original]. */
  scores: [(ScoreRecord | undefined)[], (ScoreRecord | undefined)[]];
  evaluations: EvaluationRecord[];
}

function newSessionRecords(): SessionRecords {
  return { results: new Map(), highScores: new Map(), scores: [[], []], evaluations: [] };
}

/** A copy (records loaded are changed in place by their readers). */
function clone<T>(v: T | undefined): T | undefined {
  return v === undefined ? undefined : structuredClone(v);
}

/** Leave the session (Esc, the game's end): the other side sees "has disconnected". */
function leaveNetwork() {
  if (!net) return;
  net.session.close();
  net = undefined;
  twoPlayers = undefined;
  stopNetTicker();
  setNetLost(false);
  setStatus('');
}

/** Mode select → Network (code 9): the lobby (create / join), then Arcade with two players over the connection. */
export async function startNetwork(fs: GameFS) {
  // (an invitation link opens this before anything else: the game's files first)
  if (assets?.fs !== fs) {
    const a = await Assets.open(fs);
    assets = { fs, assets: a, motions: motionLibrary(a) };
  }
  const ga = assets.assets;
  const mine = loadSettings(ga.pe);
  const r = await openLobby({ life: mine.life, difficulty: mine.difficulty, continues: mine.continues, wordSize: mine.wordSize }, {
    // tex/scr_etc00N.bin: plain BMP files (FUN_00476f70 loads them with LoadImageA)
    bitmap: async (n) => {
      try {
        const bytes = await ga.file(`tex/scr_etc00${n}.bin`);
        return await createImageBitmap(new Blob([bytes as BlobPart], { type: 'image/bmp' }));
      } catch {
        return undefined;
      }
    },
    sound: (id) => gameSound?.play(id),
  });
  if (!r) {
    void startModeSelect(fs);
    return;
  }
  const lock = new Lockstep(r.session, r.rtts, r.session.host ? fixedDelay() : undefined);
  net = { session: r.session, lock, settings: r.settings, records: newSessionRecords() };
  if (new URLSearchParams(location.search).has('dev')) Object.assign(window, { ttotdNet: () => net });
  twoPlayers = { p2: 'net' };
  r.session.onMessage = (m) => {
    if (m.t === 'bye') r.session.onClose?.(r.session.host ? 'Player2 has disconnected.' : 'Player1 has disconnected.');
    else lock.receive(m);
  };
  r.session.onClose = (reason) => {
    if (!net) return;
    net = undefined;
    twoPlayers = undefined;
    stopNetTicker();
    setNetLost(false);
    setStatus('');
    showNetMessage(reason);
    arcade = undefined;
    quitGame();
    if (playMode) void startTitle(fs);
  };
  lock.onDesync = (g, f) => {
    if (net && !net.desync) {
      net.desync = true;
      console.warn(`network: the two games differ (game ${g}, frame ${f})`);
      setStatus('The two games have drifted apart (desync).');
    }
  };
  startNetTicker();
  // FUN_00477210 state 7: Arcade (mode 0), the credits from the continues
  void startArcade(fs);
}

/**
 * The network's ticker: a worker's timer (60 a second), not the page's animation frames — a tab in the background
 * gets none of those, and the other side would wait for its inputs for ever (two players in one browser).
 */
let netTicker: Worker | undefined;
let netLast = 0;

function startNetTicker() {
  stopNetTicker();
  const src = 'setInterval(() => postMessage(0), 1000 / 120);';
  netTicker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  netLast = performance.now();
  netTicker.onmessage = () => {
    const now = performance.now(), g = game;
    // (shown: the animation frames step the game — frame())
    if (!net || !g || g.scene || !document.hidden) {
      netLast = now;
      return;
    }
    g.acc += Math.min(now - netLast, 250) * 0.06;
    netLast = now;
    g.last = now;
    netFrames(g);
  };
}

function stopNetTicker() {
  netTicker?.terminate();
  netTicker = undefined;
}

/** The network's frame loop: step only the frames both inputs are in for; the host is player 1. */
/** Seconds a network game may wait for the other side before we call it a lost connection and offer Esc to leave. */
const NET_LOST = 3;

function netFrames(g: Game) {
  const n = net!;
  if (g.netDone) return;
  n.lock.tick(performance.now()); // the round trip's pings
  // this side's input: what the key handler queued for player 1's slot, and Enter — its sounds at once (the preview)
  const typed = g.stepper.keys.splice(0);
  if (typed.length) previewSounds(g, n.lock.pendingKeys(), typed);
  n.lock.push(typed, g.enter);
  g.enter = false;
  g.acc = Math.min(g.acc, 8);
  for (let k = 0; g.acc >= 1 && k < 8 && !g.frozen; k++) {
    const io = n.lock.next();
    if (!io) break;
    g.acc -= 1;
    const [p1, p2] = n.session.host ? [io.mine, io.theirs] : [io.theirs, io.mine];
    if (p1.k !== undefined) g.stepper.keys.push(p1.k);
    if (p2.k !== undefined) g.stepper.keys2.push(p2.k);
    stepFrame(g, !!p1.e, !!p2.e);
    if (game !== g || g.netDone) return;
    n.lock.checksum(worldSum(g));
  }
  // waiting on the other side: say so (the game holds still meanwhile); after a few seconds, treat it as a drop and
  // put up a clear, central message that it can be left — the inputs may never arrive (the other browser closed
  // without a clean 'bye'). A small status line is easy to miss over a frozen scene, so use a prominent overlay.
  const wait = n.lock.stalled();
  if (wait > NET_LOST) {
    n.waiting = true;
    setStatus('');
    setNetLost(true);
  } else if (wait > 0.5) {
    n.waiting = true;
    setNetLost(false);
    setStatus('Waiting for the other player…');
  } else if (n.waiting) {
    n.waiting = false;
    setNetLost(false);
    setStatus('');
  }
}

/** The "lost connection" overlay (a silent drop gives no clean close): a central box the frozen scene can't hide. */
let netLostEl: HTMLDivElement | undefined;
function setNetLost(show: boolean) {
  if (show === !!netLostEl) return;
  if (show) {
    const el = document.createElement('div');
    el.style.cssText =
      'position:fixed;left:50%;top:40%;transform:translate(-50%,-50%);background:#16161a;border:1px solid #a33;border-radius:8px;padding:20px 28px;color:#eee;font:18px/1.5 system-ui,sans-serif;z-index:2001;text-align:center;box-shadow:0 4px 24px #000a';
    el.innerHTML = 'Lost connection to the other player.<br><span style="color:#9aa;font-size:15px">Press Esc to exit.</span>';
    document.body.append(el);
    netLostEl = el;
  } else {
    netLostEl?.remove();
    netLostEl = undefined;
  }
}

/**
 * The network's instant feedback (drawing and sound only — the game never sees it): this side's keys wait for the
 * input delay before the game plays them, so they are replayed here on the boxes as they stand — the progress and
 * target as they will be — and their gunshot / wrong-key sounds play at once (the game's own for this player are not
 * played again when it gets to them). Typing rules as WordBox.typing: no target → the first shown box whose first
 * letter it is; a target → its next letter, else a wrong key; the last letter frees the target; Esc cancels.
 */
function localPlayer(): 0 | 1 {
  return net?.session.host === false ? 1 : 0;
}

/** Replays `keys` from the game's present state; `each` gets every key's outcome. */
function replayKeys(g: Game, keys: string[], each?: (r: 'hit' | 'miss' | 'none') => void): Map<WordBox, { typed: number; target: boolean }> {
  const w = g.world, p = localPlayer(), boxes = g.boxes.boxes;
  const touched = new Map<WordBox, { typed: number; target: boolean }>();
  // (the challenge's typing flags drive the typing themselves: no preview then)
  const flags = p === 0 ? (w.typingFlags ?? 0) : (w.typingFlags2 ?? 0);
  if (flags) return touched;
  let target = boxes.find((b) => b.slot === w.targets[p] && b.word !== undefined && b.finish === 0);
  let typed = target ? target.typedBy[p] : 0;
  for (const k of keys) {
    if (k === CANCEL_KEY) {
      if (target) touched.set(target, { typed: 0, target: false });
      target = undefined;
      each?.('none');
      continue;
    }
    if (!target) {
      const b = boxes.find((x) => x.shown && x.word !== undefined && x.finish === 0 && !(x.owner.wordFlags & 0x10000) && x.advanceFor(k, 0) > 0);
      if (!b) {
        each?.('none'); // (no box takes it: the game ignores it too)
        continue;
      }
      [target, typed] = [b, 0];
    }
    const step = target.advanceFor(k, typed);
    if (!step) {
      each?.('miss');
      touched.set(target, { typed, target: true });
      continue;
    }
    typed += step;
    each?.('hit');
    if (typed >= (target.word ?? '').length) {
      touched.set(target, { typed, target: false });
      target = undefined;
    } else touched.set(target, { typed, target: true });
  }
  return touched;
}

/** The new keys' sounds, as the game would play them when it gets to them. */
function previewSounds(g: Game, pending: string[], fresh: string[]) {
  const p = localPlayer();
  let i = 0;
  replayKeys(g, [...pending, ...fresh], (r) => {
    if (i++ < pending.length) return;
    if (r === 'hit') gameSound?.play(p === 0 ? 0x3416a9 : 0x3316a9); // the gunshot (FUN_004840a0 / FUN_004b32f0)
    else if (r === 'miss') gameSound?.play(p === 0 ? 0x5517a9 : 0x5617a9); // MISINPUT1 / 2
  });
}

/** Before the boxes are drawn: this side's pending keys on them (or nothing outside the network). */
function applyPreview(g: Game) {
  for (const b of g.boxes.boxes) b.preview = undefined;
  if (!net || g.scene) return;
  const p = localPlayer();
  for (const [b, v] of replayKeys(g, net.lock.pendingKeys())) b.preview = { p, ...v };
}

/** The game's sounds this side's preview has played already (its own player's gunshot and wrong key). */
function previewedSound(id: number): boolean {
  if (!net) return false;
  return localPlayer() === 0 ? id === 0x3416a9 || id === 0x5517a9 : id === 0x3316a9 || id === 0x5617a9;
}

/**
 * A checksum of what both sides must agree on (the world's counters, the players, the script's objects — not the
 * effects objects add themselves, type −1: those may differ by this side's settings, e.g. the blood effects, without
 * any effect on the game).
 */
function worldSum(g: Game): number {
  const w = g.world;
  let h = 0x811c9dc5;
  const mix = (v: number) => {
    h = Math.imul(h ^ (v | 0), 0x01000193) >>> 0;
  };
  mix(w.frame);
  mix(w.words?.rank ?? -1);
  mix(w.enemies);
  mix(w.attackers);
  for (const p of w.players ?? []) {
    mix(p.lives);
    mix(['playing', 'continue', 'over', 'ending', 'waiting'].indexOf(p.state ?? 'playing'));
  }
  for (const t of w.targets) mix(t);
  for (const o of g.stepper.objects) if (o.type >= 0) mix(o.type);
  return h;
}

/** The game's frame counter (the fps meter's steps a second), undefined outside a game. */
export function gameFrame(): number | undefined {
  return game?.world.frame;
}

/** The fps meter's network line: the input delay this game and the latest round trip. */
export function netStatus(): string | undefined {
  if (!net) return undefined;
  const d = net.lock.delay, rtt = net.lock.rtt();
  return `delay ${d ?? '…'} frames${d !== undefined ? ` (${Math.round((d * 1000) / 60)} ms)` : ''}` + (rtt !== undefined ? ` · rtt ${Math.round(rtt)} ms` : '');
}

/** Boss mode's run (DAT_00a11168 …) and its save — the levels and the bosses' top 10s kept in this browser. */
let bossRun: BossModeState | undefined;

function newBossRun(): BossModeState {
  let levels: number[] = [];
  try {
    levels = (JSON.parse(localStorage.getItem('ttotd.bossmode') ?? '{}') as { levels?: number[] }).levels ?? [];
  } catch {
    /* none yet */
  }
  const st: BossModeState = {
    levels: Array.from({ length: 12 }, (_, i) => levels[i] ?? 0),
    boss: 0,
    level: 0,
    chain: false,
    clockOn: false,
    time: 0,
    times: (b) => bossTimes(b),
    saveTimes: (b, list) => {
      try {
        localStorage.setItem(`ttotd.bosstimes.${b}`, JSON.stringify(list));
      } catch {
        /* storage full / off */
      }
    },
    save: () => {
      try {
        localStorage.setItem('ttotd.bossmode', JSON.stringify({ levels: st.levels }));
      } catch {
        /* storage full / off */
      }
    },
  };
  return st;
}

function bossTimes(b: number): BossTime[] {
  try {
    return JSON.parse(localStorage.getItem(`ttotd.bosstimes.${b}`) ?? '[]') as BossTime[];
  } catch {
    return [];
  }
}

/** Mode select → Boss (DAT_00a3e760 = 4): Stage 1's table from block 0x10 — its entry 0 spawns the select (type 0x6c). */
export function startBossMode(fs: GameFS) {
  arcade = undefined;
  bossRun = newBossRun();
  return startGame(fs, 1, 0, 16);
}

/** A game is over (game over, Esc): in play mode back to the title, else back to the tools page. */
function endGame() {
  arcade = undefined;
  bossRun = undefined;
  leaveNetwork();
  const fs = assets?.fs;
  quitGame();
  if (playMode && fs) void startTitle(fs);
}

/** Esc on Arcade's or Original's select: back to the mode select (a network session is over: the title). */
function backToModes() {
  const fs = assets?.fs;
  if (net || !fs) return endGame();
  arcade = undefined;
  bossRun = undefined;
  void startModeSelect(fs);
}

// --- the mode select (engine objects/mode-select.ts) -------------------------------------------------------------

interface MenuRun {
  fs: GameFS;
  menu: ModeSelect;
  up: boolean;
  down: boolean;
  enter: boolean;
  acc: number;
  last: number;
}
let menu: MenuRun | undefined;

/** Screen 4 (FUN_00497f00): the ring of modes over the background picture. */
export async function startModeSelect(fs: GameFS) {
  playMode = true;
  quitGame();
  const my = ++token;
  $('game').hidden = false;
  if (assets?.fs !== fs) {
    const a = await Assets.open(fs);
    assets = { fs, assets: a, motions: motionLibrary(a) };
  }
  const a = assets.assets;
  renderer ??= new Renderer($<HTMLCanvasElement>('game-canvas'));
  await Promise.all(Array.from({ length: 10 }, (_, k) => loadModel(a, MODE_MODEL + k)));
  for (const s of [...MODE_BACKGROUND, ...MODE_LOGO]) await loadSpriteQuad(a, s.id);
  if (my !== token) return;
  gameSound?.stopAll();
  gameSound = new GameSound(a.pe, async (path) => (fs.has(path) ? new Uint8Array(await fs.read(path)) : undefined));
  const sound = gameSound;
  sound.arcadeMusic = true; // FUN_004959f0 at the set-up: no music
  sound.play(0x20000131); // FUN_00497f00's set-up: the voice
  menu = { fs, menu: new ModeSelect(0), up: false, down: false, enter: false, acc: 0, last: performance.now() };
  setStatus('');
  $('game-help').textContent = '↑ ↓: choose · Enter: start · Esc: back to the title';
  raf = requestAnimationFrame(menuFrame);
}

function menuFrame(now: number) {
  raf = requestAnimationFrame(menuFrame);
  const m = menu;
  if (!m) return;
  m.acc += Math.min(now - m.last, 250) * 0.06;
  m.last = now;
  for (let n = 0; m.acc >= 1 && n < 8; n++) {
    m.acc -= 1;
    const input = { up: m.up, down: m.down, enter: m.enter };
    m.up = m.down = m.enter = false;
    const mode = m.menu.step(input, (id) => gameSound?.play(id));
    // Arcade (0, the mode the port plays: DAT_00a3e760 = 0) → Stage 1; Tutorial (2) → its menu; Drill (3) → its select;
    // VS CPU (5) and Password Entry (8) are not ported yet
    if (mode === 0 || mode === 1) {
      // Arcade (0) / Original (1, DAT_00a3e760 = 1: the same run with the puzzle pieces and its own score table)
      void startArcade(m.fs, [], undefined, undefined, mode);
      return;
    }
    if (mode === 2) {
      void startTutorialMode(m.fs);
      return;
    }
    if (mode === 3) {
      void startDrillMode(m.fs);
      return;
    }
    // Network (9: FUN_00477210 — the session, then Arcade with two players)
    if (mode === 9) {
      void startNetwork(m.fs);
      return;
    }
    // Boss (4: DAT_00a3e760 = 4 — Stage 1's table from block 0x10, the select)
    if (mode === 4) {
      void startBossMode(m.fs);
      return;
    }
    // Options (7 → screen 0xc)
    if (mode === 7) {
      void startOptions(m.fs);
      return;
    }
    // Rankings (6 → screen 0x11, DAT_005e9bd0 = 1: the menu)
    if (mode === 6) {
      void startRankings(m.fs);
      return;
    }
  }
  drawModeSelect(m);
}

/** Port only: the light of a mode that does nothing yet, as a share of the original's. */
const MODE_DIM = 0.35;

function drawModeSelect(m: MenuRun) {
  const r = renderer!, canvas = r.canvas;
  const { cw, ch } = gameCanvasSize();
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  const dpr = renderDpr(ch);
  const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  r.clear(0, 0, 0);
  // game view space: no camera (FUN_004c2690 loads the identity), the D3D flip only
  const proj = cameraProjection(0x1d3b, w / h);
  const P = 240 * cameraProjection(0x1d3b, 4 / 3)[5]!;
  const base = { world: identity(), view: D3D_VIEW_FLIP, proj, lit: true, culling: true, eye: [0, 0, 0] as [number, number, number], fog: false as const };
  // the 2D layer behind the ring (z 600 / 500): sprite quads, top-left anchored, no depth written
  for (const s of [...MODE_BACKGROUND, ...MODE_LOGO]) {
    const q = spriteQuads.get(s.id);
    if (!q) continue;
    const local = scaleLocal(translateLocal(identity(), (s.x + q.width / 2 - 320) / P, (240 - s.y - q.height / 2) / P, -1), q.width / P, q.height / P, 1);
    r.draw(q.gpu, q.tex, { ...base, world: local, lit: false, culling: false });
  }
  // the ring: each item under its own light (FUN_004c2b30(v, v, v)); port only: the modes not ported yet (all but
  // Arcade, Tutorial and Drill) dimmed further
  for (const it of m.menu.draw()) {
    const v = [0, 1, 2, 3, 4, 6, 7, 9].includes(it.model - MODE_MODEL) ? it.light : it.light * MODE_DIM;
    const lighting = d3dLighting({ ...DEFAULT_SCENE_LIGHT, color: [v, v, v], fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] });
    drawScene3D(r, { ...base, lighting }, lighting, [[{ model: it.model, world: it.view }]]);
  }
  const ov = $('game-overlay');
  const rect = canvas.getBoundingClientRect();
  Object.assign(ov.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
}

// --- the Rankings screen (engine objects/rankings.ts) ----------------------------------------------------------------

interface RankRun {
  fs: GameFS;
  screen: RankingsScreen;
  world: World;
  input: RankingsInput;
  acc: number;
  last: number;
}
let rankings: RankRun | undefined;

/** The save's tables as the books read them (local storage). */
const rankingData: RankingData = {
  scores: (original) => {
    if (net) return [...net.records.scores[original ? 1 : 0]];
    try {
      return (JSON.parse(localStorage.getItem(original ? 'ttotd.scores.original' : 'ttotd.scores.arcade') ?? '[]') as (ScoreRecord | null)[]).map((r) => r ?? undefined);
    } catch {
      return [];
    }
  },
  evaluations: () => evaluationRanking.load(),
  stageTop: (st) => {
    try {
      return JSON.parse(localStorage.getItem(`ttotd.highscores.${st}`) ?? '[]') as HighScore[];
    } catch {
      return [];
    }
  },
  bossTimes: (b) => bossTimes(b),
  drills: () => drillState().records,
};

/** Original mode's pieces (DAT_00a3e5cc[6]) and the unlocks (DAT_00a3e5c8) — kept in this browser. */
let pieces: PieceStore | undefined;
function pieceStore(): PieceStore {
  if (pieces) return pieces;
  let v: { pieces?: number[]; unlocks?: number } = {};
  try {
    v = JSON.parse(localStorage.getItem('ttotd.pieces') ?? '{}') as typeof v;
  } catch {
    /* none yet */
  }
  const st: PieceStore = {
    pieces: Array.from({ length: 6 }, (_, i) => v.pieces?.[i] ?? 0),
    unlocks: v.unlocks ?? 0,
    save: () => {
      try {
        localStorage.setItem('ttotd.pieces', JSON.stringify({ pieces: st.pieces, unlocks: st.unlocks }));
      } catch {
        /* storage full / off */
      }
    },
  };
  return (pieces = st);
}

function saveScores(original: boolean, list: (ScoreRecord | undefined)[]) {
  if (net) return void (net.records.scores[original ? 1 : 0] = [...list]);
  try {
    localStorage.setItem(original ? 'ttotd.scores.original' : 'ttotd.scores.arcade', JSON.stringify(list.map((r) => r ?? null)));
  } catch {
    /* storage full / off */
  }
}

/** Mode select → Rankings (screen 0x11, FUN_004a1f40 → the menu). */
export async function startRankings(fs: GameFS) {
  playMode = true;
  quitGame();
  const my = ++token;
  $('game').hidden = false;
  if (assets?.fs !== fs) {
    const a = await Assets.open(fs);
    assets = { fs, assets: a, motions: motionLibrary(a) };
  }
  const a = assets.assets;
  renderer ??= new Renderer($<HTMLCanvasElement>('game-canvas'));
  if (my !== token) return;
  gameSound?.stopAll();
  gameSound = new GameSound(a.pe, async (path) => (fs.has(path) ? new Uint8Array(await fs.read(path)) : undefined));
  gameSound.play(0x10000006);
  const world = { frame: 0, sound: (id: number) => gameSound?.play(id) } as unknown as World;
  rankings = { fs, screen: new RankingsScreen(a.pe, rankingData), world, input: {}, acc: 0, last: performance.now() };
  setStatus('');
  $('game-help').textContent = '↑ ↓: choose · Enter: open · ← →: turn the page · Esc: back';
  raf = requestAnimationFrame(rankFrame);
}

function rankFrame(now: number) {
  raf = requestAnimationFrame(rankFrame);
  const rr = rankings;
  if (!rr) return;
  rr.acc += Math.min(now - rr.last, 250) * 0.06;
  rr.last = now;
  for (let n = 0; rr.acc >= 1 && n < 8; n++) {
    rr.acc -= 1;
    const input = rr.input;
    rr.input = {};
    (rr.world as { frame: number }).frame++;
    rr.screen.step(rr.world, input);
    // leaving (FUN_00472210): back to the mode select
    if (rr.screen.done) {
      void startModeSelect(rr.fs);
      return;
    }
  }
  drawRankings(rr);
}

function drawRankings(rr: RankRun) {
  const r = renderer!, canvas = r.canvas;
  const { cw, ch } = gameCanvasSize();
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  const dpr = renderDpr(ch);
  const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  r.clear(0, 0, 0);
  const P = 240 * cameraProjection(0x1d3b, 4 / 3)[5]!;
  const base = { world: identity(), view: D3D_VIEW_FLIP, proj: cameraProjection(0x1d3b, w / h), lit: true, culling: true, eye: [0, 0, 0] as [number, number, number], fog: false as const };
  const v = rr.world.viewItems?.light ?? 1;
  const lighting = d3dLighting({ ...DEFAULT_SCENE_LIGHT, color: [v, v, v], fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] });
  if (rr.world.viewItems) drawScene3D(r, { ...base, lighting }, lighting, [rr.world.viewItems.items]);
  drawSprites3D(r, { ...base, lighting }, { sprites: rr.world.sprites2d ?? [], P }, identity());
  const ov = $('game-overlay');
  const rect = canvas.getBoundingClientRect();
  Object.assign(ov.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
}

// --- the Options screen (engine objects/options.ts) ------------------------------------------------------------------

/** The save's settings (DAT_00a3c1e0 …) — kept in this browser. */
let settings: GameSettings | undefined;
function gameSettings(pe: PeImage): GameSettings {
  // the network: the host's settings replace this side's for the session (FUN_00477210 / FUN_00476ed0)
  if (net) return { ...loadSettings(pe), ...net.settings };
  return loadSettings(pe);
}

/** This side's settings (the Options' save). */
function loadSettings(pe: PeImage): GameSettings {
  if (settings) return settings;
  let v: Partial<GameSettings> = {};
  try {
    v = JSON.parse(localStorage.getItem('ttotd.options') ?? '{}') as Partial<GameSettings>;
  } catch {
    /* none yet */
  }
  // (the exe is the European one: its default keyboard is the UK's. Here only for a browser set to British English)
  return (settings = { ...defaultSettings(pe), keyboard: /^en-GB/i.test(navigator.language) ? 1 : 0, ...v });
}

interface OptionsRun {
  fs: GameFS;
  screen: OptionsScreen;
  world: World;
  input: OptionsInput;
  acc: number;
  last: number;
}
let options: OptionsRun | undefined;

/** Mode select → Options (screen 0xc, FUN_0047b930). */
export async function startOptions(fs: GameFS) {
  playMode = true;
  quitGame();
  const my = ++token;
  $('game').hidden = false;
  if (assets?.fs !== fs) {
    const a = await Assets.open(fs);
    assets = { fs, assets: a, motions: motionLibrary(a) };
  }
  const a = assets.assets;
  renderer ??= new Renderer($<HTMLCanvasElement>('game-canvas'));
  if (my !== token) return;
  gameSound?.stopAll();
  gameSound = new GameSound(a.pe, async (path) => (fs.has(path) ? new Uint8Array(await fs.read(path)) : undefined));
  const world = { frame: 0, sound: (id: number) => gameSound?.play(id) } as unknown as World;
  options = { fs, screen: new OptionsScreen(a.pe, gameSettings(a.pe), pieceStore().unlocks), world, input: {}, acc: 0, last: performance.now() };
  setStatus('');
  $('game-help').textContent = '↑ ↓: choose · ← →: change · Enter: play a sound / Default / EXIT (save) · Esc: back without saving';
  raf = requestAnimationFrame(optionsFrame);
}

function optionsFrame(now: number) {
  raf = requestAnimationFrame(optionsFrame);
  const op = options;
  if (!op) return;
  op.acc += Math.min(now - op.last, 250) * 0.06;
  op.last = now;
  for (let n = 0; op.acc >= 1 && n < 8; n++) {
    op.acc -= 1;
    const input = op.input;
    op.input = {};
    (op.world as { frame: number }).frame++;
    op.screen.step(op.world, input);
    if (op.screen.done) {
      // FUN_0047c600: EXIT writes the copy back (and the save); Esc drops it — then the mode select
      if (op.screen.done === 'save') {
        settings = { ...op.screen.settings };
        try {
          localStorage.setItem('ttotd.options', JSON.stringify(settings));
        } catch {
          /* storage full / off */
        }
      }
      void startModeSelect(op.fs);
      return;
    }
  }
  drawRankingsLike(op.world);
}

/** The 2D screens' draw (the Rankings and Options): the depth sprites and the view-space models. */
function drawRankingsLike(world: World) {
  drawRankings({ world } as RankRun);
}

export function quitOptions() {
  if (!options) return;
  options = undefined;
  cancelAnimationFrame(raf);
}

// --- screen 7, the game-over screen (engine objects/game-over.ts) ---------------------------------------------------

interface GameOverRun {
  screen: GameOverScreen;
  world: World;
  enter: boolean;
  /** Where it goes when over (Boss mode: the select). */
  next: () => void;
  acc: number;
  last: number;
}
let gameOver: GameOverRun | undefined;

/** Screen 7 (FUN_004521d0): Boss mode's game over — the picture over black, its music; then `next`. */
function startGameOver(next: () => void) {
  const a = assets!.assets, fs = assets!.fs;
  quitGame();
  $('game').hidden = false;
  // the game's layers off: the letterbox bars, the skip sign, its 2D layer
  $('game-skip').style.visibility = 'hidden';
  titleCanvas().getContext('2d')?.clearRect(0, 0, 1e5, 1e5);
  gameSound = new GameSound(a.pe, async (path) => (fs.has(path) ? new Uint8Array(await fs.read(path)) : undefined));
  gameSound.arcadeMusic = true; // FUN_00495660 off screen 6: the "_AR" music table
  const world = { frame: 0, sound: (id: number) => gameSound?.play(id) } as unknown as World;
  gameOver = { screen: new GameOverScreen(true), world, enter: false, next, acc: 0, last: performance.now() };
  setStatus('');
  $('game-help').textContent = 'Enter: skip';
  raf = requestAnimationFrame(gameOverFrame);
}

function gameOverFrame(now: number) {
  raf = requestAnimationFrame(gameOverFrame);
  const go = gameOver;
  if (!go) return;
  go.acc += Math.min(now - go.last, 250) * 0.06;
  go.last = now;
  for (let n = 0; go.acc >= 1 && n < 8; n++) {
    go.acc -= 1;
    const enter = go.enter;
    go.enter = false;
    (go.world as { frame: number }).frame++;
    go.screen.step(go.world, enter);
    if (go.screen.done) {
      quitGameOver();
      go.next();
      return;
    }
  }
  drawRankingsLike(go.world);
}

export function quitGameOver() {
  if (!gameOver) return;
  gameOver = undefined;
  cancelAnimationFrame(raf);
}

export function quitRankings() {
  if (!rankings) return;
  rankings = undefined;
  cancelAnimationFrame(raf);
}

export function quitMenu() {
  if (!menu) return;
  menu = undefined;
  cancelAnimationFrame(raf);
}

export function quitTitle() {
  if (!title) return;
  title = undefined;
  cancelAnimationFrame(raf);
  titleCanvas().getContext('2d')?.clearRect(0, 0, 1e5, 1e5);
}

/** `keepMusic`: the track plays on into the next screen (the opening → the title → the menu). */
export function quitGame(keepMusic = false) {
  // the wake's raised water (FUN_004084e0) lasts until the model is loaded again
  for (const st of wakes.values()) st.gpu?.dispose();
  wakes.clear();
  quitBoot();
  quitTutorial();
  quitTitle();
  quitMenu();
  quitRankings();
  quitOptions();
  quitGameOver();
  quitAsked(false);
  gameSound?.stopAll(keepMusic);
  gameSound = undefined;
  token++;
  cancelAnimationFrame(raf);
  game = undefined;
  $('game').hidden = true;
}

/** Copy a decoded texture (stored bottom-up) into a canvas the right way up. */
function textureCanvas(t: { width: number; height: number; rgba: Uint8ClampedArray }, cv = document.createElement('canvas')): HTMLCanvasElement {
  cv.width = t.width;
  cv.height = t.height;
  const img = new ImageData(t.width, t.height);
  for (let y = 0; y < t.height; y++) img.data.set(t.rgba.subarray((t.height - 1 - y) * t.width * 4, (t.height - y) * t.width * 4), y * t.width * 4);
  cv.getContext('2d')!.putImageData(img, 0, 0);
  return cv;
}

/** "Press the Enter key to skip": scr_common.bin texture 23 (sprite 0x20F), drawn at (384, 18). */
async function loadSkipSign(a: Assets) {
  if (skipSign) return;
  const t = (await a.textures('scr_common.bin', false))?.get(23);
  if (t) skipSign = textureCanvas(t, $<HTMLCanvasElement>('game-skip'));
}

/** The chapter title card's sprites (TITLE_SPRITES, FUN_00422c00) and Stage 6's backdrop model 0x17e4. */
async function loadTitle(a: Assets, stage: number) {
  for (const id of TITLE_SPRITES[titleIndex(stage)]!) await loadSprite(a, id);
  if (titleIndex(stage) === 5) await loadModel(a, TITLE_BACKDROP);
}

// Fixed 60 Hz steps, like the game's frame pacer; input is read once per step.
function frame(now: number) {
  raf = requestAnimationFrame(frame);
  const g = game;
  if (!g) return;
  g.acc += Math.min(now - g.last, 250) * 0.06;
  g.last = now;
  if (net && !g.scene) {
    // the network's frames: here, with the drawing, while the tab is shown (one step a picture, as alone — smooth);
    // by the ticker (startNetTicker) while it is hidden, where the page gets no animation frames
    if (!document.hidden) {
      netLast = now;
      netFrames(g);
    }
    if (game === g) draw(g);
    return;
  }
  for (let n = 0; g.acc >= 1 && n < 8 && !g.frozen; n++) {
    g.acc -= 1;
    const enter = g.enter;
    g.enter = false;
    const enter2 = !!g.enter2;
    g.enter2 = false;
    // FUN_0040eae0, screens 0xa / 0xb: Enter after frame 2 → sound 0x121a9, FUN_0044e6b0, DAT_005f2c88 = 1, the title
    if (g.scene && (g.scene.screen === 0xa || g.scene.screen === 0xb) && enter && g.world.frame > 2) {
      const fs = g.scene.fs;
      void startTitle(fs).then(() => gameSound?.play(0x121a9));
      return;
    }
    stepFrame(g, enter, enter2);
    // the frame started another screen (quitGame): this game steps no more
    if (game !== g) return;
  }
  draw(g);
}

/**
 * No letterbox task runs: the tutorial, the staff roll, the final evaluation (FUN_0041ebe0) and Boss mode's result page
 * (FUN_004088f0) — what the script left it at (bars, or mode 8's cover at a fight's end) is gone with the game screen.
 */
const noLetterbox = (g: Game) => !!(g.world.lesson || g.scene?.roll !== undefined || g.evaluation || g.bossResult);

/** One game frame (FrameStepper.step, shared with the tests), then what only PLAY needs: bars, sky, view. */
function stepFrame(g: Game, enter: boolean, enter2 = false) {
  const p = g.player;
  // the letterbox task (FUN_0047f4a0, engine core/frame.ts): bars in (1) … gone (0)
  // (Tutorial mode has none: its screens never spawn FUN_0047f470)
  g.bars = noLetterbox(g) ? 0 : (g.world.hud?.bars ?? Math.min(1, Math.max(0, g.bars + (p.skippable ? 1 : -1) / CINE_SLIDE)));
  // mode 4's bars are not drawn while DAT_00a14048 & 0x30 (Drill mode's screens)
  if (g.world.barsHidden && g.world.hud?.mode === 4) g.bars = 0;
  if (twoPlayers?.p2 === 'bot') enter2 = playerTwoBot(g.world) || enter2;
  g.stepper.step(enter, enter2);
  const demo = g.scene?.demo;
  if (demo && g.demoLeft !== undefined) {
    // FUN_00411820 at its frame 2: FUN_00495b90 — the music stopped, then the demo's own (the arcade table)
    if (g.world.frame === 2) {
      gameSound?.play(0x80000000);
      gameSound?.play(demo.music);
    }
    // FUN_004119a0: DAT_005fa14c − 1 a frame; below 4 the demo is over (FUN_00472210)
    if (--g.demoLeft < 4) {
      g.demoLeft = undefined;
      g.scene!.next();
      return;
    }
  }
  // game over (player state 6): with one player nothing is drawn; FUN_00483c30 waits 0x78 frames, then the title
  // (here: the score entry and the score table below when the run has one, then endGame → the title)
  if (g.scoreShow) {
    if (g.scoreShow.done) endGame();
    return;
  }
  if (g.scoreEntry) {
    if (g.scoreEntry.dead) {
      // FUN_00489d20: the record into the mode's table; FUN_00489b70 → screen 8 (DAT_005e9bd0 = 2: Arcade)
      const original = currentRun?.mode === 1;
      const rec = g.scoreEntry.record!, list = rankingData.scores(original), place = scorePlace(list, rec.score);
      if (place >= 0) saveScores(original, insertScore(list, place, rec));
      g.scoreEntry = undefined;
      const show = new ScoreTableShow(assets!.assets.pe, rankingData, original);
      g.scoreShow = show;
      g.stepper.objects.push({ obj: { update: (w: World) => { w.sceneOff = true; show.step(w, w.enter || w.key !== undefined); }, draw: () => [] }, type: -1 });
    }
    return;
  }
  if (g.evaluation) {
    if (g.evaluation.dead) {
      // FUN_0047ea30's end: after the ending (DAT_00a10c08 = 0xb), a score beating a record of the table → the entry
      // (dev: `&score=N` stands in for Stage 6's points when the ending is started on its own)
      const devScore = new URLSearchParams(location.search).has('dev') ? Number(new URLSearchParams(location.search).get('score') ?? 0) : 0;
      const score = currentRun?.endScore ?? devScore;
      if (g.scene?.evt === 'endevtbl.bin' && scorePlace(rankingData.scores(currentRun?.mode === 1), score) >= 0) {
        const d = new Date(), rec = g.evaluation.record;
        g.scoreEntry = new ScoreEntry(0, score, speedClass(rec.speed), [d.getFullYear(), d.getMonth() + 1, d.getDate()]);
        g.stepper.objects.push({ obj: g.scoreEntry, type: -1 });
        g.evaluation = undefined;
        gameSound?.play(0x10000006);
        return;
      }
      endGame();
    }
    return;
  }
  // Boss mode (re/notes/boss-mode.md): the select's choice, a fight's end, the result page
  const bm = g.world.bossMode;
  if (bm && g.world.gameMode === 4) {
    if (g.bossResult) {
      if (g.bossResult.dead) void startGame(assets!.fs, 1, 0, 16); // back to the select (Stage 1, block 0x10)
      return;
    }
    if (bm.result) {
      const r = bm.result;
      bm.result = undefined;
      if (r.kind === 'menu') void startModeSelect(assets!.fs);
      else if (r.kind === 'ending') void startEnding(assets!.fs, bm.boss === 10 ? 0 : 1);
      // (boss 0 is block 0x10 itself: its script goes on from the select's wait)
      else if (r.stage !== 1 || r.block !== 16) void startGame(assets!.fs, r.stage, 0, r.block);
      return;
    }
    const lost = g.world.players?.every((s) => s.state === 'over' || s.state === 'waiting') && ++g.overFrames > 0x78;
    // FUN_004518e0: a game over in Boss mode → screen 7, the game-over screen, then back to the select (screen 6:
    // Stage 1 block 0x10)
    if (lost) {
      const fs = assets!.fs;
      startGameOver(() => void startGame(fs, 1, 0, 16));
      return;
    }
    if (p.done) {
      // FUN_00451ac0: cleared → the levels (FUN_0040a030); a run in a row goes on to the next boss (after boss 8,
      // DAT_00a11168 = 9: the "all" card's table); else the result page (states 0xf / 0x10)
      raiseLevel(bm);
      if (bm.chain && bm.boss < 8) {
        bm.boss++;
        const nb = bossBlock(assets!.assets.pe, bm.boss);
        void startGame(assets!.fs, nb.stage, 0, nb.block);
        return;
      }
      if (bm.chain) bm.boss = 9;
      const res = new BossResult(g.world, bm, (g.world.players?.[0]?.lives ?? 0) > 0);
      g.bossResult = res;
      // (the game screen is gone in states 0xf / 0x10: the fight's objects, its life bar and clock with it)
      g.stepper.objects = [{ obj: res, type: -1 }];
      g.world.bossBar = g.world.lifeBar = undefined;
      g.world.enemies = g.world.attackers = 0;
      return;
    }
  }
  if (g.world.players?.every((s) => s.state === 'over' || s.state === 'waiting') && ++g.overFrames > 0x78) {
    // Arcade's game over (FUN_00451cc0): this chapter's entry ends with status 2, then the final evaluation (mode 0xb)
    const run = arcade?.run;
    if (run && g.stage >= 1 && g.stage <= 6) {
      run.chapters[g.stage - 1]!.status = 2;
      run.civiliansSaved = g.world.civiliansSaved ?? 0;
      run.civiliansSeen = g.world.civiliansSeen ?? 0;
      startEvaluation(g, run, resultValue(statsOf(g.world, 0), g.world.rescues ?? 0, gameSettings(assets!.assets.pe).difficulty));
      return;
    }
    endGame();
    return;
  }
  // Arcade: the select's choice — another chapter starts at its block 0 (Stage 1 goes on in the script); Training
  // starts its stage (TRAINING_STAGE); Esc goes back to the mode select
  const ar = g.world.arcade;
  if (ar?.result) {
    const r = ar.result;
    ar.result = undefined;
    ar.rank = g.world.words?.keepRank();
    // FUN_004954e0: a game that begins at another chapter than the first (none cleared in it yet) begins at rank 7
    if (ar.rank && (r.kind === 'story' || r.kind === 'training') && !ar.cleared.includes(1)) ar.rank.rank = 7;
    if (r.kind === 'story') void startGame(assets!.fs, r.stage + 1);
    else if (r.kind === 'training') void startGame(assets!.fs, TRAINING_STAGE);
    else backToModes();
    return;
  }
  // Arcade's stage cleared (FUN_00451a30): the chapters before it not cleared count as cleared before (2), this one
  // just now (1); then FUN_00451ac0: back to the select (Stage 1 block 0, entry 0) while a chapter is left and this
  // was not chapter 6 (after it: the ending, startEnding below)
  if (g.puzzle) {
    if (!g.puzzle.dead) return;
    g.puzzle = undefined;
    g.puzzleDone = true;
  }
  if (arcade && ar === arcade && !g.scene && p.done && g.stage !== TRAINING_STAGE) {
    const i = g.stage - 1;
    // Original mode (FUN_00451ac0 → game state 0x11): the chapter's puzzle pieces first
    if (arcade.run?.mode === 1 && !g.puzzleDone && g.stage <= 6) {
      const st = statsOf(g.world, 0);
      const pz = new PuzzleScreen(assets!.assets.pe, g.world, pieceStore(), { chapter: i, value: arcade.run.chapters[i]?.value ?? 0, accuracy: accuracy(st), wordsA: st.counts[1] ?? 0, continued: !!arcade.run.continued });
      if (!pz.empty) {
        g.puzzle = pz;
        g.stepper.objects.push({ obj: pz, type: -1 });
        return;
      }
    }
    arcade.lives = g.world.players?.[0]?.lives ?? arcade.lives;
    arcade.rank = g.world.words?.keepRank();
    const p2 = g.world.players?.[1];
    // (out at the clear → their seat is free in the next chapter)
    if (p2) arcade.player2 = { lives: p2.lives, state: p2.state === 'continue' || p2.state === 'over' ? 'waiting' : p2.state };
    for (let k = 0; k < i; k++) if (arcade.cleared[k] === 0) arcade.cleared[k] = 2;
    arcade.cleared[i] = 1;
    if (i === 4) arcade.cleared[5] = 0; // FUN_00451a30: Chapter 6 opens (ours is open from the start)
    arcade.slots = g.world.items?.collected;
    if (g.stage >= 6) {
      // FUN_00451ac0 after chapter 6: the ending (mode 7) — Stage 6's points carry into it (FUN_00484ed0 there)
      arcade = undefined;
      if (currentRun) currentRun.endScore = liveScore(statsOf(g.world, 0), 0, gameSettings(assets!.assets.pe).difficulty);
      void startEnding(assets!.fs, currentRun?.mode === 1 ? 1 : 0);
    } else if (arcade.cleared.every((c) => c !== 0)) endGame();
    else {
      arcadeSelect = true;
      void startGame(assets!.fs, 1);
    }
    return;
  }
  // Tutorial mode (objects/lesson.ts): a lesson chosen on its menu, or left — the screen starts again at that block
  // (FUN_00437090 + thunk_FUN_004b8970); Esc on the menu goes back to the mode select (FUN_004a64a0)
  const ls = g.world.lesson;
  if (ls && (ls.startBlock !== undefined || ls.exit)) {
    const block = ls.startBlock ?? 0, exit = ls.exit;
    ls.startBlock = ls.exit = undefined;
    ls.kb = undefined;
    ls.cam = undefined;
    if (exit === 'modes') void startModeSelect(assets!.fs);
    else void startGame(assets!.fs, LESSON_STAGE, 0, block);
    return;
  }
  // Drill mode (objects/drill.ts): a drill chosen, retried or left — the stage starts again at that block; the select's
  // Esc and the exit card go back to the mode select
  const dr = g.world.drill;
  if (dr && (dr.startBlock !== undefined || dr.exit)) {
    const block = dr.startBlock ?? 0, exit = dr.exit;
    dr.startBlock = dr.exit = undefined;
    if (exit === 'modes') void startModeSelect(assets!.fs);
    else void startDrillMode(assets!.fs, block);
    return;
  }
  // Training mode over (DAT_00a3b1a8 → DAT_00a3baa8 = 5): back to the title
  if (g.world.trainingOver) {
    g.world.trainingOver = false;
    endGame();
    return;
  }
  // the stage's last block has run (after the results): a story run has already gone on to the next stage from the
  // results' end; a single stage goes back to the title
  const rollOver = !!g.world.staffRoll?.over;
  if (g.scene && (p.done || rollOver)) {
    // Boss mode's ending (cards 10 / 11): FUN_0041ea20 goes back to the select (Stage 1 block 0x10)
    if (g.scene.evt === 'endevtbl.bin' && bossRun) {
      void startGame(assets!.fs, 1, 0, 16);
      return;
    }
    // the ending is over (FUN_0041ea20 → mode 0xb): the final evaluation, then the next screen
    if (g.scene.evt === 'endevtbl.bin' && currentRun) {
      const bonus = !!g.world.staffRoll?.bonus; // DAT_00839ca4: every word of the roll typed
      if (rollOver) {
        g.stepper.objects = [];
        g.world.staffRoll = undefined;
      }
      startEvaluation(g, currentRun, 0, bonus); // (its end → endGame: the title, as the ending's next)
      return;
    }
    g.scene.next();
    return;
  }
  if (playMode && p.done) {
    // Stage 6's last block: the ending (mode 7)
    if (g.stage === 6) {
      if (currentRun) currentRun.endScore = liveScore(statsOf(g.world, 0), 0, gameSettings(assets!.assets.pe).difficulty);
      void startEnding(assets!.fs, currentRun?.mode === 1 ? 1 : 0);
    } else endGame();
    return;
  }
  const c = g.stepper.camera;
  if (c) {
    g.view = { view: mul(g.world.view, D3D_VIEW_FLIP), eye: c.eye, game: g.world.view };
    g.sky.update(p.skyRow, p.skyMode, c.eye, g.world.view, g.world.camYaw, (g.world.modelUV ??= new Map()));
  } else if (!g.view && g.world.drill) {
    // a drill's briefing comes before its script's first camera: the sprites only need the screen (no camera)
    g.view = { view: D3D_VIEW_FLIP, eye: [0, 0, 0], game: identity() };
  }
}

function draw(g: Game) {
  const r = renderer!, canvas = r.canvas;
  // 640×480 picture (or a wider one), as large as fits the window.
  const { cw, ch } = gameCanvasSize(wideFrame(g));
  canvas.style.width = `${cw}px`;
  canvas.style.height = `${ch}px`;
  const dpr = renderDpr(ch);
  const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  g.world.sideRoom = sideRoomOf(w, h);

  const p = g.player;
  // the boss card (FUN_00425150 / FUN_004251d0): the light colour steps (c − 0.4) / 30 down a frame for t < 30, back
  // up for t > 150 (29 steps each way)
  const card = g.world.bossCard;
  const dim = card === undefined ? 0 : card < 0x1e ? card : card > 0x96 ? Math.max(0, 29 - (card - 0x96)) : 29;
  // the staff roll: its last picture's end takes both light sets down, and the picture's centre moves (FUN_00489310)
  const roll = g.world.staffRoll;
  const darker = (l: SceneLight): SceneLight => (roll?.dark ? { ...l, color: l.color.map((c) => Math.max(0, c - roll.dark)) as [number, number, number] } : l);
  // a slot item showing (FUN_004ae560): both sets in its colour
  const tint = g.world.itemLight;
  const itemLit = (l: SceneLight): SceneLight => (tint ? { ...l, color: l.color.map((c, i) => Math.max(0, tint.k * tint.color[i]! + (1 - tint.k) * c)) as [number, number, number] } : l);
  const sl = darker(itemLit(dim ? { ...p.light, color: p.light.color.map((c) => c - (dim * (c - 0.4)) / 30) as [number, number, number] } : p.light));
  const fog = sl.fog ? { color: sl.fogColor } : (false as const);
  // The exe clears every frame to black (ID3DXContext SetClearColor(0, 0, 0, 1) once at start-up, Clear(3)
  // after BeginScene, FUN_004bf3c0) — not the fog colour: the title card shows on black.
  r.clear(0, 0, 0);
  // the results screen (FUN_00492a60 → FUN_004884b0 unloads the stage's models; DAT_00a14048 | 0x10 hides the HUD):
  // nothing of the scene, the word boxes or the typing HUD — black behind it
  if (g.world.sceneOff) {
    // Drill mode's results (FUN_004a83c0 → FUN_004884b0: the stage's models unloaded): only the objects' view-space
    // models (the book, FUN_00498530 after FUN_004c2690's identity) under their light colour, and the depth sprites
    const base = { world: identity(), view: D3D_VIEW_FLIP, proj: cameraProjection(0x1d3b, w / h), lit: true, culling: true, eye: [0, 0, 0] as [number, number, number], fog: false as const };
    const v = g.world.viewItems?.light ?? 1;
    const lighting = d3dLighting({ ...DEFAULT_SCENE_LIGHT, color: [v, v, v], fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] });
    if (g.world.viewItems) drawScene3D(r, { ...base, lighting }, lighting, [g.world.viewItems.items]);
    drawCover(r, g, w, h);
    drawSprites3D(r, { ...base, lighting }, g, identity());
  } else if (g.view && !g.world.resultsUp) {
    const proj = cameraProjection(0x1d3b, w / h);
    const opts = { world: identity(), view: g.view.view, proj: roll && roll.centreY !== 240 ? mul(proj, translateLocal(identity(), 0, 1 - roll.centreY / 240, 0)) : proj, lit: true, culling: true, lighting: d3dLighting(sl), eye: g.view.eye, fog, waterTime: g.world.frame / 60 };
    // light set 1 (the characters', FUN_004af880): its own colour / intensity / direction; fog stays set 0's. The boss
    // card's dimming (FUN_004251d0) touches set 0 only.
    const charLighting = d3dLighting({ ...darker(itemLit(p.light1)), fog: sl.fog, fogStart: sl.fogStart, fogEnd: sl.fogEnd, fogColor: sl.fogColor });
    // the second light set (event ops 0x14–0x16, light_setup_multi): its ambient and lights, no directional light
    const light2 = g.world.light2On ? secondLighting(g, sl) : undefined;
    // Stage scenery for the current area — nothing while the title card is up (FUN_004031b0); type-1 models under the
    // second light set while it is on (FUN_004883c0)
    // (FUN_004031b0: the area's list with its special cases — formats/stagedraw.ts areaModels)
    const scenery = g.world.titleUp || roll ? [] : areaModels(g.areas, p.area, g.scene?.evt === 'endevtbl.bin').map((m) => ({ model: m.model, world: m.y ? translateLocal(identity(), 0, m.y, 0) : identity(), lightSet: light2 && m.flags === 1 ? (2 as const) : undefined }));
    const objectItems = g.objects.filter((o) => (o as unknown) !== g.stepper.shotMarks).map((o) => {
      const items = o.draw(g.world);
      return light2 && o.secondLight ? items.map((d) => ({ ...d, lightSet: 2 as const })) : items;
    });
    // FUN_004af820: an object's own light — set 0's direction, its colour and intensity
    const tinted = (t: NonNullable<DrawItem['lightTint']>) => d3dLighting({ ...sl, ...(t.set === 1 ? { pitch: p.light1.pitch, yaw: p.light1.yaw, intensity: p.light1.intensity, color: p.light1.color } : {}), ...(t.color ? { color: t.color } : {}), ...(t.intensity !== undefined ? { intensity: t.intensity } : {}), ...(t.dir ? { pitch: t.dir[0], yaw: t.dir[1] } : {}) });
    mirrorScenery(r, g, p.area, opts, charLighting, scenery, objectItems, light2);
    drawScene3D(r, opts, charLighting, [g.sky.draw(), scenery, ...objectItems], light2, tinted);
    drawCover(r, g, w, h);
    drawSprites3D(r, { ...opts, proj }, g, g.view.game);
    // Word boxes (FUN_004aec20), in front of the scene: game view space at one tenth, tinted, lit by their own
    // white light (FUN_004c2b30) along rotY(0x2000)·rotX(0x2000)·(0, 0, 1) in view space (FUN_0046d780 → FUN_004c2b70).
    const sel = g.world.arcade?.live;
    applyPreview(g);
    // The exe draws them at a tenth of their distance; a big thing right at the eye (the Stage 5 boss's balls) would still
    // cut into them: nothing of the scene does here. (Not over depth sprites or the cover, which may lie in front.)
    if (g.world.hud?.mode !== 8 && !g.world.sprites2d?.some((o) => o.z !== undefined)) r.clearDepth();
    const { toWorld, boxLight } = drawTypingLayer(r, opts, g.view.game, (tw) => [...g.boxes.draw(g.world, tw), ...(sel?.digitItems(g.world.projScale, tw) ?? [])]);
    // FUN_0040af60: the item message — its window, then the item's model over it (objects/items.ts ItemMessages)
    const msg = g.world.itemMessage, pe = assets!.assets.pe;
    if (msg) {
      const P = g.world.projScale;
      // a sprite centred at (x, y) on the 640×480 screen, in front of everything (game view space, z = −1)
      const quad = (id: number, x: number, y: number) => {
        const q = spriteQuads.get(id);
        if (!q) {
          if (q === undefined) void loadSpriteQuad(assets!.assets, id);
          return;
        }
        const local = scaleLocal(translateLocal(identity(), (x - 320) / P, (240 - y) / P, -1), q.width / P, q.height / P, 1);
        r.draw(q.gpu, q.tex, { ...opts, world: toWorld(local), lit: false, fog: false, culling: false });
      };
      const sprite = pe.i32(0x00597a7c + msg.item * 4), model = pe.i32(0x00597ad4 + msg.item * 4);
      if (sprite) quad(sprite, 320, 362 + msg.y);
      if (msg.extra) quad(msg.extra, msg.extra === 0xbea ? 464 : 176, 362 + msg.y); // (player 2's 0xbea at x 464)
      const m = model ? modelCache.get(model) : undefined;
      if (model && m === undefined) void loadModel(assets!.assets, model);
      if (m) {
        const e = 0x00597b30 + msg.item * 12, k = Math.fround(pe.f32(e + 8) * 0.03);
        let local = translateLocal(identity(), -pe.f32(e) / P, -(msg.y + pe.f32(e + 4)) / P, -1);
        local = scaleLocal(rotateYLocal(local, (364 * msg.t - 21840) & 0xffff), k, k, k);
        r.draw(m.gpu, m.tex, { ...opts, world: toWorld(local), lighting: boxLight, fog: false, normalizeNormals: true });
      }
    }
    // the Stage 3 boss's question (FUN_004b1b60): the panel 0x97b centred at (320, 360), then the line in yellow
    const qn = g.world.bossQuestion;
    if (qn) {
      const P = g.world.projScale, q = spriteQuads.get(0x97b);
      if (!q) {
        if (q === undefined) void loadSpriteQuad(assets!.assets, 0x97b);
      } else {
        const local = scaleLocal(translateLocal(identity(), 0, (240 - 360) / P, -1), q.width / P, q.height / P, 1);
        r.draw(q.gpu, q.tex, { ...opts, world: toWorld(local), lit: false, fog: false, culling: false });
      }
      drawTypingLayer(r, opts, g.view.game, (tw) => questionLine(pe, qn.text, qn.slide, P, tw));
    }
    // the shot flashes (FUN_004876e0, at depth 1): nearer than the boxes and translucent, so over them. Drawn before the
    // boxes, as part of the scene, they were hidden by them — or cut a hole into them where the depth was kept
    const flashes = g.stepper.shotMarks.draw();
    if (flashes.length) drawScene3D(r, opts, charLighting, [flashes]);
  }
  placeOverlay(g, canvas);
}


type SceneOpts = DrawOptions & { lighting: ReturnType<typeof d3dLighting> };

/** A sprite's place on 640 × 480 by its flags (Sprite2D.anchor) and scale. */
function spriteRect(o: Sprite2D, iw: number, ih: number) {
  const w = iw * Math.abs(o.sx ?? 1), h = ih * (o.sy ?? 1);
  const ax = o.anchor & 3, ay = (o.anchor >> 2) & 3;
  const x = ax === 2 ? o.x - w / 2 : ax === 3 ? o.x - w : o.x;
  const y = ay === 2 ? o.y - h / 2 : ay === 3 ? o.y - h : o.y;
  return { x, y, w, h };
}

/**
 * Objects' 2D sprites with a depth (the tutorial's: FUN_00493df0 z 1…300; Drill mode's results: z 30.2) — after the 3D
 * scene, far ones first, as game view space quads (the same place on screen at any depth). The exe draws them
 * pre-transformed at the depth-buffer value 0.9 · (1 − 1/z) + 0.1 (z ≥ 1, else 0.1 · z — FUN_004c0320): here at the
 * distance a model gets that value at (near 0.5, far 8000), so the z-buffer puts the scene's nearer models in front of
 * them and farther ones behind (alpha blended, no depth written). A texture rectangle (`uv`, a layout element) is
 * drawn its share of the texture; a rotation turns the quad about its anchor point.
 */
function drawSprites3D(r: Renderer, opts: SceneOpts, g: Game | { sprites: Sprite2D[]; P: number }, gameView: Mat4) {
  const all = 'sprites' in g ? g.sprites : (g.world.sprites2d ?? []);
  const list = all.filter((o) => o.z !== undefined && o.alpha > 0 && (o.sy ?? 1) !== 0);
  if (!list.length) return;
  const P = 'P' in g ? g.P : g.world.projScale, inv = invert(gameView);
  const near = 0.5, far = 8000, qz = far / (far - near);
  list.sort((a, b) => b.z! - a.z!);
  for (const o of list) {
    const q = o.uv ? uvQuad(o.id, o.uv) : spriteQuads.get(o.id);
    if (!q) {
      if (q === undefined && !spriteQuads.has(o.id)) void loadSpriteQuad(assets!.assets, o.id);
      continue;
    }
    const iw = o.size ? o.size[0] * q.width : q.width, ih = o.size ? o.size[1] * q.height : q.height;
    const { x, y, w, h } = spriteRect(o, iw, ih);
    const z = o.z!, zs = z >= 1 ? 0.9 * (1 - 1 / z) + 0.1 : 0.1 * z;
    const d = Math.max(0.501, (qz * near) / (qz - zs));
    const k = d / P;
    let local = translateLocal(identity(), (o.x - 320) * k, (240 - o.y) * k, -d);
    if (o.rot) local = rotateZLocal(local, o.rot & 0xffff);
    local = scaleLocal(translateLocal(local, (x + w / 2 - o.x) * k, (o.y - y - h / 2) * k, 0), w * k * Math.sign(o.sx ?? 1), h * k, 1);
    r.draw(q.gpuZ, q.tex, { ...opts, world: mul(local, inv), lit: false, fog: false, culling: false, alphaScale: o.alpha, colorOverride: o.tint });
  }
}

/**
 * The letterbox's mode 8 (FUN_0047f4a0, Drill mode's ending): the bar model 0x96f at view (0, 0, −1) scaled (1, 8, 1) —
 * over the whole screen, in the 3D pass, so the depth sprites nearer than it (z 0.1) still show.
 */
function drawCover(r: Renderer, g: Game, w: number, h: number) {
  if (g.world.hud?.mode !== 8 || noLetterbox(g)) return;
  const base = { world: identity(), view: D3D_VIEW_FLIP, proj: cameraProjection(0x1d3b, w / h), lit: true, culling: false, eye: [0, 0, 0] as [number, number, number], fog: false as const };
  const lighting = d3dLighting({ ...DEFAULT_SCENE_LIGHT, fogColor: [...DEFAULT_SCENE_LIGHT.fogColor] });
  drawScene3D(r, { ...base, lighting }, lighting, [[{ model: 0x96f, world: scaleLocal(translateLocal(identity(), 0, 0, -1), 1, 8, 1) }]]);
}

/** Quads for a rectangle of a sprite's texture (layout elements), by sprite and rectangle. */
const uvQuads = new Map<string, { gpuZ: GpuModel; tex: TextureSource; width: number; height: number }>();
function uvQuad(id: number, uv: [number, number, number, number]) {
  const base = spriteQuads.get(id);
  if (!base || !renderer) return base;
  const key = `${id}|${uv.join(',')}`;
  let q = uvQuads.get(key);
  if (!q) {
    // the port's texture row 0 is the picture's bottom: the rectangle's top (v0, counted from the top) is 1 − v0
    const [u0, v0, u1, v1] = uv, t = 1 - v0, b = 1 - v1;
    const v = new Float32Array([-0.5, 0.5, 0, 0, 0, 1, u0, t, -0.5, -0.5, 0, 0, 0, 1, u0, b, 0.5, 0.5, 0, 0, 0, 1, u1, t, 0.5, -0.5, 0, 0, 0, 1, u1, b]);
    const model: PolModel = {
      index: 0, offset: 0, flags: 0, center: [0, 0, 0], radius: 1,
      meshes: [{ pcw: 0, isp: 0x84000000, tsp: 0x94902000 | 0x18000, tcw: 0, center: [0, 0, 0], radius: 1, texture: base.k, specularPower: 0, ambientScale: 1, alpha: 1, color: [1, 1, 1], specular: [0, 0, 0],
        prims: [{ flags: 0, list: false, cull: 0, smooth: true, vertices: v, sources: new Int32Array(4) }] }],
    };
    uvQuads.set(key, (q = { gpuZ: renderer.upload([model]), tex: base.tex, width: base.width, height: base.height }));
  }
  return q;
}

/**
 * Word boxes and the typing HUD (FUN_004aec20 / FUN_004aeae0), in front of the scene: game view space at one tenth,
 * tinted, lit by their own white light (FUN_004c2b30) along rotY(0x2000)·rotX(0x2000)·(0, 0, 1) in view space
 * (FUN_0046d780 → FUN_004c2b70); some HUD items turn the light (FUN_004ad8a0) or fade. `gameView`: the camera without
 * the D3D flip.
 */
function drawTypingLayer(r: Renderer, opts: SceneOpts, gameView: Mat4, items: (toWorld: (m: Mat4) => Mat4) => DrawItem[]) {
  const inv = invert(gameView);
  const toWorld = (m: Mat4) => mul(m, inv);
  const lightAt = (yaw: number, pitch: number) => {
    const dir = transformDir(inv, transformDir(rotateXLocal(rotateYLocal(identity(), yaw), pitch), [0, 0, 1]));
    const len = Math.hypot(...dir) || 1;
    return { ...opts.lighting, lightDiffuse: [1, 1, 1] as [number, number, number], lightSpecular: [0, 0, 0] as [number, number, number], toLight: dir.map((v) => v / len) as [number, number, number] };
  };
  const boxLight = lightAt(0x2000, 0x2000);
  for (const d of items(toWorld) as HudItem[]) {
    const m = modelCache.get(d.model);
    if (!m) {
      if (m === undefined) void loadModel(assets!.assets, d.model);
      continue;
    }
    let lighting = d.light ? lightAt(d.light[0], d.light[1]) : boxLight;
    // a word box that can't be typed (HudItem.lightLevel, FUN_004c2b30(0.1…)): the same light, dimmed
    if (d.lightLevel !== undefined) lighting = { ...lighting, lightDiffuse: [d.lightLevel, d.lightLevel, d.lightLevel] };
    // faded: every mesh blended once (a solid mesh, the box's centre, not drawn solid first)
    const fade = d.alpha !== undefined && d.alpha < 1 ? { alphaScale: Math.max(0, d.alpha), pass: 'translucent' as const } : {};
    r.draw(m.gpu, m.tex, { ...opts, world: d.world, lighting, fog: false, colorOverride: d.color, normalizeNormals: true, ...fade });
  }
  return { toWorld, boxLight };
}

/** Models with some meshes left out (DrawItem.hiddenMeshes), by "model|meshes". */
const meshVariants = new Map<string, GpuModel>();

/**
 * FUN_004084e0's wake (World.waterWake): a copy of the water model whose vertices within 10 of the point (x, z) rise to
 * sin(trunc((10 − d) · 1638.4) · 2π / 65536) · 5.5 − 13.475 when below it — kept, as the exe writes its model data —
 * uploaded again when changed.
 */
const wakes = new Map<number, { model: PolModel; gpu?: GpuModel; frame: number }>();
function wakeModel(r: Renderer, w: World, model: number): GpuModel | undefined {
  const ww = w.waterWake;
  if (!ww || ww.model !== model) return undefined;
  const base = modelCache.get(model);
  if (!base) return undefined;
  let st = wakes.get(model);
  if (!st) {
    const copy: PolModel = { ...base.model, meshes: base.model.meshes.map((me) => ({ ...me, prims: me.prims.map((pr) => ({ ...pr, vertices: new Float32Array(pr.vertices) })) })) };
    wakes.set(model, (st = { model: copy, frame: -1 }));
  }
  if (st.frame !== w.frame) {
    st.frame = w.frame;
    let changed = false;
    if (ww.on) {
      const [ax, az] = ww.at;
      for (const me of st.model.meshes)
        for (const pr of me.prims) {
          const v = pr.vertices;
          for (let k = 0; k + 7 < v.length; k += 8) {
            const d = Math.hypot(v[k + 2]! - az, v[k]! - ax);
            if (d >= 10) continue;
            const y = Math.fround(Math.sin(Math.trunc(Math.fround((10 - d) * 1638.4)) * ((2 * Math.PI) / 65536)) * 5.5 - 13.475379943847656);
            if (v[k + 1]! < y) {
              v[k + 1] = y;
              changed = true;
            }
          }
        }
    }
    if (changed || !st.gpu) {
      st.gpu?.dispose();
      st.gpu = r.upload([st.model]);
    }
  }
  return st.gpu;
}

/** A model whose vertices move by themselves: the water sheets and the banners (DrawItem.sheet). */
function sheetModel(m: PolModel, s: NonNullable<DrawItem['sheet']>): PolModel {
  const K = Math.PI / 0x8000, { heights, drift: d, banner } = s;
  return {
    ...m,
    meshes: m.meshes.map((me) => ({
      ...me,
      prims: me.prims.map((pr) => {
        const v = new Float32Array(pr.vertices);
        for (let k = 0; k < v.length; k += 8) {
          const x = v[k]!, y = v[k + 1]!, z = v[k + 2]!;
          if (heights !== undefined) {
            // FUN_0045cac0: a ripple from (−472.5, −1230.7)
            const r2 = (x + 472.51580810546875) ** 2 + (z + 1230.6944580078125) ** 2;
            v[k + 1] = Math.sin(Math.trunc(r2 * 400 + heights) * K) * 0.1 - 4.805453777313232;
          }
          if (d && (d.maxZ === undefined || z <= d.maxZ)) {
            const a = Math.trunc(x) * 600 * K, b = Math.trunc(z) * 600 * K;
            v[k + 6] = v[k + 6]! + d.k * (d.sin * Math.cos(a) + d.cos * Math.sin(a));
            v[k + 7] = v[k + 7]! + d.k * (d.cos * Math.cos(b) - d.sin * Math.sin(b));
          }
          if (banner && Math.trunc(y) !== 0) v[k + 2] = y * -0.1 * Math.sin(((banner[0] - Math.trunc(y)) * 0x200 + banner[1]) * K);
        }
        return { ...pr, vertices: v };
      }),
    })),
  };
}

/**
 * FUN_004a38b0: the radar's vertices — per strip vertex k, axis @005e9c58[k], grade slot @005e9c68[axis] (0: none),
 * x / y = @005e9c84 / 88[axis] · f · 1e-4 with f = 1 or (5 − grade) · 0.2.
 */
function radarModel(m: PolModel, grades: number[]): PolModel {
  const pe = assets!.assets.pe;
  return {
    ...m,
    meshes: m.meshes.map((me) => ({
      ...me,
      prims: me.prims.map((pr) => {
        const v = new Float32Array(pr.vertices);
        for (let k = 0; k * 8 < v.length; k++) {
          const axis = (pe.u8(0x005e9c58 + k) << 24) >> 24;
          const slot = (pe.u8(0x005e9c68 + axis) << 24) >> 24;
          const f = slot === 0 ? 1 : Math.fround((5 - (grades[slot - 1] ?? 4)) * Math.fround(0.2));
          v[k * 8] = Math.fround(pe.i32(0x005e9c84 + axis * 8) * f * Math.fround(1e-4));
          v[k * 8 + 1] = Math.fround(pe.i32(0x005e9c88 + axis * 8) * f * Math.fround(1e-4));
        }
        return { ...pr, vertices: v };
      }),
    })),
  };
}

/** Ranking table 4 (the final evaluation's eight best records) — kept in this browser. */
const evaluationRanking = {
  load(): EvaluationRecord[] {
    if (net) return clone(net.records.evaluations)!;
    try {
      return JSON.parse(localStorage.getItem('ttotd.ranking4') ?? '[]') as EvaluationRecord[];
    } catch {
      return [];
    }
  },
  save(list: EvaluationRecord[]) {
    if (net) return void (net.records.evaluations = clone(list)!);
    localStorage.setItem('ttotd.ranking4', JSON.stringify(list));
  },
};

/** FUN_0047e450: the run's record (one player) and its screen. */
function startEvaluation(g: Game, run: RunStats, liveValue: number, bonus = false) {
  const rec = evaluate(run, 0, liveValue, run.mode ?? 0, bonus);
  g.evaluation = new FinalEvaluation(assets!.assets.pe, rec, evaluationRanking);
  g.stepper.objects.push({ obj: g.evaluation, type: -1 });
}

/**
 * The second light set (FUN_004724a0 → light_setup_multi @004c3490): AMBIENT from event op 0x16's three floats × 255
 * (FUN_004c3330), no directional light, the enabled slots — 1 the player's spot light (FUN_00472670, event op 0x15:
 * from 1 unit in front of the eye at the shot cursor, away from the eye; diffuse 4, attenuation 0.5, range 65536) and
 * 3… the type 0x2b lights (objects/t2b-light.ts). Fog as set 0.
 */
function secondLighting(g: Game, sl: SceneLight): SceneOpts['lighting'] {
  const w = g.world;
  const base = d3dLighting(sl);
  const q = (v: number) => (Math.trunc(Math.fround(v * 255)) & 0xff) / 255;
  const amb = w.light2Ambient ?? [0.5, 0.5, 0.5];
  const points: PointLight[] = [];
  const me = w.players?.[0];
  if (w.spotLightsOn && (me?.state ?? 'playing') === 'playing' && g.view) {
    const c = w.cursors?.[0] ?? { x: 0, y: 0 };
    const P = w.projScale;
    const pt = transformPoint(invert(w.view), [c.x / P, c.y / P, -1]) as [number, number, number];
    const e = g.view.eye;
    const d = [pt[0] - e[0], pt[1] - e[1], pt[2] - e[2]], n = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
    points.push({ type: 2, pos: pt, dir: [d[0]! / n, d[1]! / n, d[2]! / n], diffuse: [4, 4, 4], att: [0.5, 0, 0], range: 65536 });
  }
  for (const l of w.pointLights ?? []) if (l) points.push(l);
  return { ...base, ambient: [q(amb[0]), q(amb[1]), q(amb[2])], lightDiffuse: [0, 0, 0], lightSpecular: [0, 0, 0], lightAmbient: [0, 0, 0], points };
}

/** The shiny metal (metal.ts), the water (water.ts) and glossy paint (gloss.ts) mirror the scenery: pictured when they are first drawn, in a new area, or 300 away. */
function mirrorScenery(r: Renderer, g: Game, area: number, opts: SceneOpts, charLighting: SceneOpts['lighting'], scenery: readonly DrawItem[], objects: readonly (readonly DrawItem[])[], light2?: SceneOpts['lighting']) {
  let at: DrawItem | undefined;
  for (const items of objects) if ((at = items.find((d) => modelCache.get(d.model)?.model.metal))) break;
  if ((!at || objects.some((o) => o.some((d) => d.model === CHEST))) && mirrorGlass(r, g, area, opts, charLighting, scenery, objects, light2)) return;
  if (!scenery.length) return;
  if (!at) return mirrorAbove(r, g, area, opts, charLighting, scenery, objects, light2);
  const pos: [number, number, number] = [at.world[12]!, at.world[13]!, at.world[14]!], m = g.mirrorAt;
  if (m && m.area === area && Math.hypot(pos[0] - m.pos[0], pos[1] - m.pos[1], pos[2] - m.pos[2]) < 300) return;
  g.mirrorAt = { area, pos };
  const around = scenery.flatMap((d) => {
    const s = modelCache.get(d.model);
    return s ? [{ model: s.model, world: d.world }] : [];
  });
  r.captureScenery(pos, boxAround(trianglesOf(around, (s) => meshState(s).opaque), pos), opts, (o) => drawScene3D(r, { ...opts, ...o, eye: pos }, charLighting, [g.sky.draw(), scenery], light2));
}

/** The platform the Stage 6 boss fights over, and what his glass does not mirror: himself, his heart, his balls' trails, shadows. */
const PLATFORM = [0x19c0, 0x19c8], CHEST = 0x7f4;
const unmirrored = (d: DrawItem) => (d.model >= 0x786 && d.model <= 0x817) || d.model === 0x75c || d.model === 0x110d || (d.group ?? 0) > 8 || !!d.sheet || !!d.ripple;

/**
 * What the Stage 6 boss's glass (glass.ts) mirrors, from where he is: the sky, the scenery, and what flies around him, as
 * they are now. All six sides when he is first drawn; then two a frame: the one towards the eye, which most of what is
 * seen of him mirrors, and one of the others in turn. false: he is not there.
 */
function mirrorGlass(r: Renderer, g: Game, area: number, opts: SceneOpts, charLighting: SceneOpts['lighting'], scenery: readonly DrawItem[], objects: readonly (readonly DrawItem[])[], light2?: SceneOpts['lighting']): boolean {
  const all = objects.flat(), glass = all.filter((d) => d.model !== HEART && modelCache.get(d.model)?.model.glass);
  const him = (glass.find((d) => d.model === CHEST) ?? glass[0])?.world;
  if (!him) return false;
  const pos: [number, number, number] = [him[12]!, him[13]!, him[14]!], m = g.mirrorAt;
  const first = !m || m.area !== area || Math.hypot(pos[0] - m.pos[0], pos[1] - m.pos[1], pos[2] - m.pos[2]) > 60;
  const seen = (d: DrawItem) => {
    const v = transformPoint(opts.view, [d.world[12]!, d.world[13]!, d.world[14]!]), z = v[2]! * opts.proj[11]!, R = 15;
    return z > -R && Math.abs(v[0]! * opts.proj[0]!) < z + R * 2 && Math.abs(v[1]! * opts.proj[5]!) < z + R * 2;
  };
  if (!first && !glass.some(seen)) return true;
  g.mirrorAt = { area, pos };
  let faces: number[] | undefined;
  if (!first && opts.eye) {
    const e = opts.eye.map((x, k) => x - pos[k]!), k = [0, 1, 2].reduce((a, b) => (Math.abs(e[b]!) > Math.abs(e[a]!) ? b : a)), front = k * 2 + (e[k]! < 0 ? 1 : 0);
    g.mirrorTurn = ((g.mirrorTurn ?? 0) + 1) % 5;
    faces = [front, (front + 1 + g.mirrorTurn) % 6];
  }
  const floor = all.find((d) => PLATFORM.includes(d.model))?.world[13] ?? -1e4, about = all.filter((d) => !unmirrored(d));
  const box = { min: [pos[0] - 4000, floor, pos[2] - 4000] as const, max: [pos[0] + 4000, pos[1] + 4000, pos[2] + 4000] as const };
  // (his sky is there only before the player: behind the player, the same turned round)
  const sky = g.sky.draw(), eye = opts.eye ?? pos;
  const behind = sky.slice(0, 1).map((d) => ({ ...d, world: mul(d.world, translateLocal(rotateYLocal(translateLocal(identity(), ...eye), 0x8000), -eye[0], -eye[1], -eye[2])) }));
  r.captureScenery(pos, box, opts, (o, [R, U, F]) => {
    // only what this side sees: nothing lies wholly beyond one of its four edges
    const within = (d: DrawItem) => {
      const s = modelCache.get(d.model)?.model, c = s ? transformPoint(d.world, s.center) : [d.world[12]!, d.world[13]!, d.world[14]!];
      const rad = (s?.radius ?? 0) * Math.max(...[0, 4, 8].map((k) => Math.hypot(d.world[k]!, d.world[k + 1]!, d.world[k + 2]!))) * Math.SQRT2;
      const [x, y, z] = [R, U, F].map((a) => a[0] * (c[0]! - pos[0]) + a[1] * (c[1]! - pos[1]) + a[2] * (c[2]! - pos[2])) as [number, number, number];
      return z + rad > Math.abs(x) && z + rad > Math.abs(y);
    };
    drawScene3D(r, { ...opts, ...o, eye: pos, plain: true }, charLighting, [behind, sky, scenery, about.filter(within)], light2);
  }, faces, [0.05, 0.06, 0.19], 256); // (the night sky's own blue)
  return true;
}

/** The scenery for the water, from a little above it at the eye; with no water, for the first glossy thing, from above its middle. */
function mirrorAbove(r: Renderer, g: Game, area: number, opts: SceneOpts, charLighting: SceneOpts['lighting'], scenery: readonly DrawItem[], objects: readonly (readonly DrawItem[])[], light2?: SceneOpts['lighting']) {
  let level: number | undefined;
  for (const items of [scenery, ...objects]) for (const d of items) {
    const m = modelCache.get(d.model)?.model;
    if (m?.water) level = m.meshes.find((me) => m.water!.includes(me.texture))?.prims[0]?.vertices[1];
  }
  const gloss = level === undefined ? objects.flat().find((d) => modelCache.get(d.model)?.model.gloss)?.world : undefined;
  if ((level === undefined && !gloss) || !opts.eye) return;
  const pos: [number, number, number] = gloss ? [gloss[12]!, gloss[13]! + 10, gloss[14]!] : [opts.eye[0], level! + 12, opts.eye[2]], m = g.mirrorAt;
  if (m && m.area === area && Math.hypot(pos[0] - m.pos[0], pos[2] - m.pos[2]) < 300) return;
  g.mirrorAt = { area, pos };
  r.captureScenery(pos, { min: pos, max: pos }, opts, (o) => drawScene3D(r, { ...opts, ...o, eye: pos, waterTime: undefined }, charLighting, [g.sky.draw(), scenery], light2));
}

/**
 * The 3D scene's items (sky, scenery, objects): the opaque meshes first, the translucent ones after all of them far to
 * near (the exe's deferred pass — what lets the mirrored street under the wet road show through the puddles), then the
 * render groups after the default 8 (FUN_004c0260: 0xd shadows, 0xe rain).
 */
function drawScene3D(
  r: Renderer,
  opts: SceneOpts,
  charLighting: SceneOpts['lighting'],
  lists: readonly (readonly DrawItem[])[],
  light2?: SceneOpts['lighting'],
  tinted?: (t: NonNullable<DrawItem['lightTint']>) => SceneOpts['lighting'],
) {
  const temp: GpuModel[] = [];
  const opaque: Parameters<Renderer['drawOpaque']>[0][number][] = [];
  type Lighting = SceneOpts['lighting'];
  const deferred: { unlit?: boolean; gpu: GpuModel; tex?: TextureSource; world: Mat4; alpha?: number; lighting: Lighting; color?: [number, number, number]; uvTransform?: [number, number, number, number] }[] = [];
  const later: { group: number; gpu: GpuModel; tex?: TextureSource; world: Mat4; alpha?: number; lighting: Lighting; uvTransform?: [number, number, number, number] }[] = [];
  for (const items of lists) {
    for (const d of items) {
      const lighting = d.lightTint && tinted ? tinted(d.lightTint) : d.lightSet === 2 && light2 ? light2 : d.lightSet === 1 ? charLighting : opts.lighting;
      const uvTransform = game?.world.modelUV?.get(d.model);
      const m = modelCache.get(d.model);
      if (!m) {
        if (m === undefined) void loadModel(assets!.assets, d.model);
        continue;
      }
      let gpu = (game && wakeModel(r, game.world, d.model)) || m.gpu;
      if (d.radar) temp.push((gpu = r.upload([radarModel(m.model, d.radar)])));
      if (d.sheet) temp.push((gpu = r.upload([sheetModel(m.model, d.sheet)])));
      if (d.hiddenMeshes?.length) {
        const key = `${d.model}|${d.hiddenMeshes.join(',')}`;
        let v = meshVariants.get(key);
        if (!v) meshVariants.set(key, (v = r.upload([{ ...m.model, meshes: m.model.meshes.filter((_, i) => !d.hiddenMeshes!.includes(i)) }])));
        gpu = v;
      }
      if (d.morph) {
        const from = modelCache.get(d.morph.from), to = modelCache.get(d.morph.to);
        if (from && to) temp.push((gpu = r.upload([morphedModel(m.model, from.model, to.model, d.morph.t)])));
      }
      if (d.ripple) temp.push((gpu = r.upload([rippledModel(m.model, d.ripple)])));
      if (d.patch?.length) temp.push((gpu = r.upload([patchedModel(m.model, d.patch)])));
      if (d.group !== undefined && d.group > 8) {
        const a = d.alpha !== undefined && d.alpha < 1 ? Math.max(0, d.alpha) : undefined;
        later.push({ group: d.group, gpu, tex: m.tex, world: d.world, alpha: a, lighting, uvTransform });
        continue;
      }
      if (d.strength !== undefined) {
        deferred.push({ gpu, tex: m.tex, world: d.world, alpha: d.strength, lighting, color: d.color, uvTransform, unlit: true });
        continue;
      }
      if (d.alpha !== undefined && d.alpha < 1) {
        // faded (FUN_00488360): every mesh blended at that alpha, with the translucent ones
        deferred.push({ gpu, tex: m.tex, world: d.world, alpha: Math.max(0, d.alpha), lighting, color: d.color, uvTransform, unlit: m.model.unlit });
        continue;
      }
      // DrawItem.color: the meshes' material colour (FUN_00489140 — the tutorial keyboard's lit keys)
      opaque.push({ model: gpu, textures: m.tex, o: { ...opts, lighting, world: d.world, colorOverride: d.color, uvTransform, wear: d.wear, glow: d.glow } });
      if (hasTranslucent(gpu)) deferred.push({ gpu, tex: m.tex, world: d.world, lighting, color: d.color, uvTransform, unlit: m.model.unlit });
    }
  }
  // the Stage 6 boss's glass: his heart lights it (it beats), and what is behind his body is seen through it
  const heart = lists.flat().find((d) => d.model === HEART);
  if (heart) {
    const beat = Math.max(0, Math.sin(((game?.world.frame ?? 0) % 60) / 60 * 2 * Math.PI)) ** 2;
    opts = { ...opts, heart: [heart.world[12]!, heart.world[13]!, heart.world[14]!, (0.65 + 0.35 * beat) * Math.max(0, Math.min(1, heart.alpha ?? 1))] };
    for (const o of opaque) o.o.heart = opts.heart;
  }
  r.drawOpaque(opaque);
  // the Stage 1 boss's armour: light spills out of its hot cracks
  const hot = opaque.filter((d) => (d.o.glow ?? 0) > 0);
  if (hot.length) {
    const mid = [0, 1, 2].map((k) => hot.reduce((s, d) => s + d.o.world[12 + k]!, 0) / hot.length) as [number, number, number];
    r.spill(hot, mid, 7);
  }
  const clear = deferred.filter((d) => d.gpu.meshes.some((m) => m.glass === Glass.BODY));
  if (clear.length) r.grabScene(clear.map((d) => ({ at: [d.world[12]!, d.world[13]!, d.world[14]!], radius: 8 })), opts.view, opts.proj);
  // (model_draw_deferred: in the order they came — see hasTranslucent)
  for (const d of deferred) r.draw(d.gpu, d.tex, { ...opts, lit: opts.lit && !d.unlit, lighting: d.lighting, world: d.world, pass: 'translucent', alphaScale: d.alpha, colorOverride: d.color, uvTransform: d.uvTransform });
  later.sort((a, b) => a.group - b.group);
  for (const d of later) r.draw(d.gpu, d.tex, { ...opts, lighting: d.lighting, world: d.world, alphaScale: d.alpha, uvTransform: d.uvTransform });
  for (const t of temp) t.dispose();
}

function placeOverlay(g: Game, canvas: HTMLCanvasElement) {
  const ov = $('game-overlay');
  const rect = canvas.getBoundingClientRect();
  Object.assign(ov.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  const sy = rect.height / 480, sx = g.world.sideRoom ? sy : rect.width / 640;
  const p = g.player;
  const skip = $<HTMLCanvasElement>('game-skip');
  Object.assign(skip.style, { left: `${rect.width - 256 * sx}px`, top: `${18 * sy}px`, width: `${256 * sx}px`, height: `${32 * sy}px` });
  // skip_task @00423da0: visible while frame % 60 < 45
  skip.style.visibility = p.skippable && skipSign && p.frame % 60 < 45 && !g.world.lesson ? 'visible' : 'hidden'; // none in Tutorial mode (FUN_00423da0)
  // Letterbox bars (FUN_0047f4a0): model 0x96f, 0.1 high, at view (0, ±0.35, −1) — from the edge to 0.30·P of the
  // centre (48 of 480 rows); sliding 0.0025 a frame over 0x28 frames (0.1·P in all)
  const P = g.world.projScale; // 240 · cot(fov / 2): view units at depth 1 → 640×480 rows
  const barH = 240 - 0.3 * P, off = (1 - g.bars) * 0.1 * P * sy;
  const barsOn = g.bars > 0 && g.world.hud?.mode !== 8;
  drawTitle(g, rect, barsOn ? { height: barH * sy, out: off } : undefined);
  $('game-subtitle').textContent = ''; // the subtitle is drawn with the game's font (drawTitle)
  // debug line until the real HUD (lives display, score) is ported
  const me = g.world.players?.[0], deck = g.world.words;
  $('game-bossbar').hidden = true; // the boss's life bar is drawn from the exe's sprites (drawTitle)
  const ch = g.world.challengeHud, chEl = $('game-challenge');
  chEl.hidden = !ch;
  chEl.hidden = true; // drawn from the exe's sprites (drawTitle)
  // continue / game over are drawn from the exe's sprites (drawTitle) — no extra text, as in the original
  $('game-continue').hidden = true;
  // the browser's autoplay rule: say so on the volume button until a key press or click lets the sound play
  const vol = $('game-volume'), level = gameSound?.level ?? 1;
  const label = audioBlocked() ? '♪ click for sound' : level > 0 ? `♪ ${Math.round(level * 100)}%` : '♪ off';
  if (vol.textContent !== label) vol.textContent = label;
  // the debug line (lives · rank · word level) only in the dev mode
  const dev = new URLSearchParams(location.search).has('dev');
  $('game-debug').textContent = dev && !g.scene && me && deck ? `lives ${me.lives} · rank ${deck.effectiveRank} · word level ${deck.level === 0 ? '0 (two-letter)' : deck.level}` : '';
  if (p.done && !g.scene && !g.world.bossMode) setStatus(`End of Stage ${g.stage} so far — Esc to quit`);
  else setStatus(g.note ?? '');
  updateHelp(g);
}

/**
 * Being played — words can be typed: a stage, a boss, a drill or a lesson's part, the ending's staff roll; not a menu, a
 * briefing, a name entry or the demo. There Esc only cancels the word begun, and no key leaves
 * (the phone's Quit button does).
 */
function inPlay(g: Game): boolean {
  const w = g.world;
  if (w.drill) return !!w.drill.playing;
  if (w.lesson) return !!w.lesson.playing;
  if (g.scene) return g.scene.screen === 6;
  return !g.player.done && !w.arcade?.live && !w.bossMode?.selecting && !w.results?.entry && !g.evaluation && !g.scoreEntry && !g.scoreShow && !g.bossResult;
}

function updateHelp(g: Game) {
  if (g.scene && g.scene.screen !== 6) return;
  const el = $('game-help'), text = inPlay(g) ? 'Enter: skip scene · Esc: cancel word' : 'Enter: next · Esc: back';
  if (el.textContent !== text) el.textContent = text;
}

/** The phone's Quit button: the first tap asks, a second one soon after leaves. */
const QUIT_MS = 2500;
let quitTimer: ReturnType<typeof setTimeout> | undefined;
function quitAsked(on: boolean) {
  clearTimeout(quitTimer);
  quitTimer = on ? setTimeout(() => quitAsked(false), QUIT_MS) : undefined;
  const el = $('game-quit');
  el.textContent = 'Tap Quit again to quit';
  el.hidden = !on;
}
function quitKey(g: Game) {
  if (quitTimer === undefined) return quitAsked(true);
  quitAsked(false);
  // a drill or a lesson goes back to its own menu (their 'Escape'); the rest is over
  if (g.world.drill || g.world.lesson) g.stepper.keys.push('Escape');
  else endGame();
}

/**
 * The results screen (objects/results.ts): the layout's shown elements cut from sprite 0x240's texture (FUN_00495c50
 * hands the device 1 − v1 … 1 − v0; the port's textures are decoded top-down, so rows v0 … v1 here; top-left at
 * (x, y); drawn w × h of the texture), a digit table's
 * rectangle where one is set; the panel FUN_00491560: sprite 0xdb5 centred at (61, 240), the bar 0xdb6 in 32-row
 * strips from y 496 up to its top (FUN_00490a70: texture rows k … k + 32 of 512, centred on x 61, bottom at y), and the
 * portrait (sprite 0 for player 1) centred at (155, 115) × 0.25.
 */
/**
 * Draw an overlay image with its edges on whole canvas pixels: the 640×480 points scale by a fraction, so pieces laid
 * side by side (the boss card's scroll, four 128-wide sprites) would each half-cover their shared pixel and leave a
 * see-through seam.
 */
function blit(ctx: Layer2D, img: HTMLCanvasElement, x: number, y: number, w: number, h: number) {
  const x0 = Math.round(x), y0 = Math.round(y), x1 = Math.round(x + w), y1 = Math.round(y + h);
  if (x1 > x0 && y1 > y0) ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0);
}

function drawResults(ctx: Layer2D, r: ResultsView, s: number) {
  const atlas = spriteImages.get(0x240);
  if (atlas) {
    const W = atlas.width, H = atlas.height;
    r.layout.elements.forEach((e, i) => {
      if (!e.shown) return;
      const d = r.digits[i], src = d ? d.table.elements[d.index] : e, alphas = d ? d.table.alphas : r.layout.alphas;
      if (!src) return;
      const a = r.alpha * (alphas[src.texture] ?? 1);
      if (a <= 0) return;
      ctx.globalAlpha = Math.min(1, a);
      // the texture rectangle u0…u1 × v0…v1 (the port decodes textures top-down: no flip), drawn w × h of the texture
      // (frame edges and panel middles stretch a small patch)
      const dw = src.w * W, dh = src.h * H;
      ctx.drawImage(atlas, src.u0 * W, src.v0 * H, Math.max(1, (src.u1 - src.u0) * W), Math.max(1, (src.v1 - src.v0) * H), e.x * s, e.y * s, dw * s, dh * s);
    });
    ctx.globalAlpha = 1;
  }
  const put = (id: number, x: number, y: number, k: number) => {
    const img = spriteImages.get(id);
    if (!img || r.alpha <= 0) return;
    ctx.globalAlpha = Math.min(1, r.alpha);
    blit(ctx, img, (x - (img.width * k) / 2) * s, (y - (img.height * k) / 2) * s, img.width * k * s, img.height * k * s);
    ctx.globalAlpha = 1;
  };
  // FUN_00491560 per player: the panel 0xdb5 and the bar 0xdb6 at x 61 (player 2: 579)
  const bar = spriteImages.get(0xdb6);
  const panel = (x: number, top: number | undefined) => {
    put(0xdb5, x, 240, 1);
    if (!bar || top === undefined) return;
    const W = bar.width, H = bar.height;
    ctx.globalAlpha = Math.min(1, r.alpha);
    for (let k = 0, y = 496; k < top; k += 32, y -= 32) {
      const f = Math.min(k + 32, top), rows = ((f - k) / 512) * H;
      ctx.drawImage(bar, 0, (k / 512) * H, W, rows, (x - W / 2) * s, (y - rows) * s, W * s, rows * s);
    }
    ctx.globalAlpha = 1;
  };
  panel(61, r.bar);
  if (r.player2 !== undefined) panel(579, r.bar2);
  if (r.entry) drawNameEntry(ctx, r.entry, s);
  if (r.player >= 0) put(r.player, 155, 115, 0.25);
  if (r.player2 !== undefined && r.player2 >= 0) put(r.player2, 482, 115, 0.25);
}

/** The font for the name entry's letters (word/font.bin). */
let nameFont: { font: Font; pe: PeImage } | undefined;
const glyphCanvases = new Map<string, HTMLCanvasElement | undefined>();

/**
 * A letter as the exe builds it (FUN_004a1c40 → FUN_00453ab0: the character's 32×32 font texture on a unit quad) in a
 * material colour (FUN_00489140): the glyph's grey shades times the colour, its outline black.
 */
function glyphCanvas(sjis: number, rgb: readonly [number, number, number]): HTMLCanvasElement | undefined {
  const key = `${sjis}|${rgb.join(',')}`;
  if (glyphCanvases.has(key)) return glyphCanvases.get(key);
  let cv: HTMLCanvasElement | undefined;
  const tex = nameFont?.font.texture(sjis);
  if (tex) {
    cv = document.createElement('canvas');
    cv.width = cv.height = 32;
    const img = new ImageData(32, 32);
    for (let i = 0; i < 1024; i++) {
      const p = tex[i]!, v = (((p >> 10) & 31) * 255) / 31;
      img.data.set([v * rgb[0], v * rgb[1], v * rgb[2], p & 0x8000 ? 255 : 0], i * 4);
    }
    cv.getContext('2d')!.putImageData(img, 0, 0);
  }
  glyphCanvases.set(key, cv);
  return cv;
}

/**
 * The name entry (FUN_00498fb0 → FUN_00493df0 sprites; flags 5 top-left, 10 centred): the dimmer 0xe36 over the whole
 * screen at alpha 0.5, the notepaper 0xbc6 centred at (320, 240), the underline 0xbc7 at (192, 237); typing (flags
 * 0xd): "NAME ENTRY" 0xbc8 (192, 178), "CHAPTER RANKING" 0xbbd (192, 277), "AC MODE" 0xbbc (256, 254), the place
 * 0xbb2 + n (357, 261); confirming: "Is this name OK?" 0xbca (192, 187), YES 0xbcd (289, 242), NO 0xbc9 (288, 268),
 * the circle 0xbcc at (258, 243 / 270). The letters: glyph quads in view space at (0.116·i − 0.22, 0.044, −3) × 0.15
 * (FUN_00499370) — with the fixed projection (640 at depth 1) 32-pixel cells centred at (273.07 + 24.75·i, 230.61) —
 * in (0.392, 0.471, 0.627) at alpha 0.99; the cursor "＿" (0x8151) at its column below 5, in (0.204, 0.196, 0.353),
 * blinking.
 */
function drawNameEntry(ctx: Layer2D, e: NameEntryView, s: number) {
  const at = (id: number, x: number, y: number, centred = false, alpha = 1, sx = 1, sy = 1) => {
    const img = spriteImages.get(id);
    if (!img) return;
    const w = img.width * sx, h = img.height * sy;
    ctx.globalAlpha = alpha;
    blit(ctx, img, (centred ? x - w / 2 : x) * s, (centred ? y - h / 2 : y) * s, w * s, h * s);
    ctx.globalAlpha = 1;
  };
  const dim = spriteImages.get(0xe36);
  if (dim) at(0xe36, 0, 0, false, 0.5, 640 / dim.width, 480 / dim.height);
  at(0xbc6, 320, 240, true);
  at(0xbc7, 192, 237);
  if (e.mode === 0) {
    at(0xbc8, 192, 178);
    at(0xbbd + (e.panel & 2 ? 0xe : 0), 192, 277);
    at(((~e.panel & 8) | 0x2ef0) >> 2, 256, 254);
    at(0xbb2 + e.place, 357, 261);
  } else {
    at(0xbca, 192, 187);
    at(0xbcd, 289, 242);
    at(0xbc9, 288, 268);
    at(0xbcc, 258, e.mode === 1 ? 243 : 270);
  }
  const cell = (i: number, cv: HTMLCanvasElement | undefined, alpha: number) => {
    if (!cv) return;
    const x = 320 + ((0.116 * i - 0.22) * 640) / 3, y = 240 - (0.044 * 640) / 3;
    ctx.globalAlpha = alpha;
    blit(ctx, cv, (x - 16) * s, (y - 16) * s, 32 * s, 32 * s);
    ctx.globalAlpha = 1;
  };
  if (!nameFont) return;
  const pe = nameFont.pe;
  [...e.name].slice(0, 5).forEach((ch, i) => cell(i, glyphCanvas(asciiToSjis(pe, ch.charCodeAt(0)), [0.392, 0.471, 0.627]), 0.99));
  if (e.mode === 0 && e.cursor < 5) cell(e.cursor, glyphCanvas(0x8151, [0.204, 0.196, 0.353]), e.cursorAlpha); // "＿" (@005b9de8)
}

/** The 2D canvas over the 3D one, shown: the other screens (title, menus' start, how to play) draw their pictures on it. */
function titleCanvas(): HTMLCanvasElement {
  const cv = $<HTMLCanvasElement>('game-title');
  if (cv.style.display) cv.style.display = '';
  return cv;
}
/**
 * The game's 2D layer, on 640×480 points: the letterbox bars (`bars`: their height, and how far they are out), then the
 * pictures — into the WebGL canvas (gl/layer2d.ts), with the 2D canvas hidden: nothing for the browser to blend.
 */
function drawTitle(g: Game, rect: DOMRect, bars: { height: number; out: number } | undefined) {
  const cv = $('game-title');
  if (!cv.style.display) cv.style.display = 'none';
  const { width: w, height: h } = renderer!.canvas;
  renderer!.layer2D((layer) => {
    if (bars) {
      const bh = Math.round(((bars.height - bars.out) * h) / rect.height);
      layer.fillBlack(0, 0, w, bh);
      layer.fillBlack(0, h - bh, w, bh);
    }
    drawTitleLayer(g, layer, w, h);
  });
}
function drawTitleLayer(g: Game, ctx: Layer2D, w: number, h: number) {
  const s = centre2D(ctx, w, h), side = g.world.sideRoom ?? 0;
  if (g.world.results) drawResults(ctx, g.world.results, s);
  if (g.world.nameEntry) drawNameEntry(ctx, g.world.nameEntry, s); // Drill mode's records: "Is this name OK?"
  const se = g.scoreEntry?.view;
  if (se && nameFont) {
    // the score entry's letters (glyph models, 32-pixel cells) and its cursor "＿"
    const pe = nameFont.pe;
    const cell = (cv: HTMLCanvasElement | undefined, x: number, y: number, alpha: number) => {
      if (!cv) return;
      ctx.globalAlpha = alpha;
      blit(ctx, cv, (x - 16) * s, (y - 16) * s, 32 * s, 32 * s);
      ctx.globalAlpha = 1;
    };
    for (const gl of se.glyphs) cell(glyphCanvas(asciiToSjis(pe, gl.ch.charCodeAt(0)), [1, 1, 1]), gl.x, gl.y, gl.alpha);
    if (se.cursor) cell(glyphCanvas(0x8151, [1, 1, 1]), se.cursor.x, se.cursor.y, se.cursor.alpha);
  }
  const sel = g.world.arcade?.live;
  if (sel) drawSelect(ctx, sel, s);
  // objects' 2D sprites (Training mode's messages and clock), centred or top-left, with their alpha
  for (const o of g.world.sprites2d ?? []) {
    if (o.z !== undefined) continue; // drawn in the 3D pass (drawSprites3D)
    const img = spriteImages.get(o.id);
    if (!img) {
      if (img === undefined && assets) void loadSprite(assets.assets, o.id);
      continue;
    }
    if (o.alpha <= 0) continue;
    const { x, y, w, h } = spriteRect(o, img.width, img.height);
    ctx.globalAlpha = Math.min(1, o.alpha);
    blit(ctx, img, x * s, y * s, w * s, h * s);
    ctx.globalAlpha = 1;
  }
  // the continue countdown in typing mode (FUN_00451cc0; FUN_00493d60, anchor 0: top-left, scale 1): "CONTINUE?"
  // 0x242 at (128, 200) and the digit 0x5f + (countdown >> 12) at (482, 188). (FUN_00487620 / FUN_00487660's smaller
  // per-player pair at (48 / 368, 170) is the other modes'.) Game over with one player draws nothing for 0x78 frames.
  const pl = g.world.players?.[0];
  const players = g.world.players ?? [];
  // two players: while the other is still in play, a player's countdown is FUN_00487620 / FUN_00487660's small pair on
  // their side (x @005b99d8[p] = 48 / 368, y 170, the digit 212 further right at y 160; scale 0.6 × 0.8); with nobody
  // left in play the big one (FUN_00451cc0)
  const inPlay = players.some((q) => (q.state ?? 'playing') === 'playing');
  // (FUN_00483970 draws it only outside modes 1–4 — not in Original mode — and with a continue to pay for)
  const canPay = g.world.gameMode !== 1 && (g.world.credits?.left ?? 1) >= 1;
  const put = (id: number, x: number, y: number, sx = 1, sy = 1) => {
    const img = spriteImages.get(id);
    if (img) blit(ctx, img, x * s, y * s, img.width * sx * s, img.height * sy * s);
  };
  if (players.length > 1 && inPlay && canPay) {
    players.forEach((q, p) => {
      if (q.state !== 'continue') return;
      const x = p === 0 ? 48 : 368;
      put(0x242, x, 170, 0.6, 0.8);
      put(0x5f + Math.max(0, Math.min(9, (q.countdown ?? 0) >> 12)), x + 212, 160, 0.6, 0.8);
    });
  } else if (pl?.state === 'continue' && canPay) {
    put(0x242, 128, 200);
    put(0x5f + Math.max(0, Math.min(9, (pl.countdown ?? 0) >> 12)), 482, 188);
  }
  // the lives (FUN_00487d40, player 1) while the letterbox is gone (mode 2): "1P" at (30, 412), then a torch per life
  // at x = 60 + 32·i — sprite 0x736 + ((frame + 4i) / 3) % 7 — top-left anchored (anchor flags 0); not in the demo
  // (FUN_00483770 skips it on screens 5 / 9); not while DAT_00a14048 & 0x18 (barsHidden: a drill's briefing and end),
  // nor in Drill blocks 5 / 0xb / 0xf / 0x11 / 0x13 / 0x19
  const me = g.world.players?.[0];
  const noLives = !!g.world.drill && [5, 0xb, 0xf, 0x11, 0x13, 0x19].includes(g.world.block ?? -1);
  if (g.world.hud?.mode === 2 && me && me.state !== 'ending' && !g.world.barsHidden && !noLives && !g.world.titleUp && g.scene?.screen !== 5 && !g.world.arcade?.live && !g.world.lesson) {
    const topLeft = (id: number, x: number, y: number) => {
      const img = spriteImages.get(id);
      if (img) blit(ctx, img, x * s, y * s, img.width * s, img.height * s);
    };
    topLeft(0x62b, 30 - side, 412);
    for (let i = 0; i < me.lives; i++) topLeft(0x736 + (Math.trunc((g.world.frame + i * 4) / 3) % 7), 60 - side + 32 * i, 412);
    // player 2 (FUN_00487d40): "2P" 0x62c at (584, 412), the torches 0x73e … from x 548 leftwards
    const p2 = players[1];
    if (p2 && (p2.state === 'playing' || p2.state === 'continue')) {
      topLeft(0x62c, 584 + side, 412);
      for (let i = 0; i < p2.lives; i++) topLeft(0x73e + (Math.trunc((g.world.frame + i * 4) / 3) % 7), 548 + side - 32 * i, 412);
    }
    // a seat not in (state 9, FUN_00483cf0 → FUN_004113f0): the start prompt at @00598c58[p] (50 / 392, 412) — here
    // sprite 0x971 (@004ddfe8: x − 8, scale 1.4), blinking (two thirds of each 96 frames)
    players.forEach((q, p) => {
      if (q.state !== 'waiting' || Math.trunc(g.world.frame / 32) % 3 === 2) return;
      const img = spriteImages.get(0x971);
      if (img) blit(ctx, img, ((p === 0 ? 50 - side : 392 + side) - 8) * s, 412 * s, img.width * 1.4 * s, img.height * 1.4 * s);
    });
  }
  // sprite draw with the exe's anchor (FUN_004c0320: corners (1,3)…(3,1) half-sizes minus (flags & 3, flags >> 2 & 3);
  // flags 0 → (1, 1), the top-left)
  const sprite = (id: number, x: number, y: number, flags: number, alpha = 1) => {
    const img = spriteImages.get(id);
    if (!img || alpha <= 0) return;
    let ax = flags & 3, ay = (flags >> 2) & 3;
    if (flags === 0) [ax, ay] = [1, 1];
    const hw = (img.width * s) / 2, hh = (img.height * s) / 2;
    ctx.globalAlpha = Math.min(1, alpha);
    blit(ctx, img, x * s + (1 - ax) * hw, y * s + (1 - ay) * hh, img.width * s, img.height * s);
    ctx.globalAlpha = 1;
  };
  // the subtitle (FUN_004238c0 → FUN_00423ff0): a font sprite per character (@004decf0[c]; '~' 0x69f), ×0.7,
  // top-left at (320 − 5.6·n + x + 11.2·i, 392); characters without a sprite only advance
  const sub = g.player.subtitle, line = sub?.speech.lines[sub.line], fpe = assets?.assets.pe;
  if (line && fpe) {
    let x = 320 - line.text.length * 5.6 + line.x;
    for (const ch of line.text) {
      const c = ch.charCodeAt(0);
      const id = ch === '~' ? 0x69f : c < 0x80 ? fpe.i16(0x004decf0 + c * 2) : 0;
      const img = id ? spriteImages.get(id) : undefined;
      if (img) blit(ctx, img, x * s, 392 * s, img.width * 0.7 * s, img.height * 0.7 * s);
      x += 11.2;
    }
  }
  // the boss's life bar (objects/life-bar.ts, FUN_00423ae0): scaled pieces, anchor flags 0x29 (left edge, centred
  // vertically) from x − 86.4 (172.8 across); the frame centred, ×(0.72, 0.8)
  const lb = g.world.lifeBar;
  if (lb?.visible) {
    const piece = (id: number, x: number, sx: number, sy: number, centred = false) => {
      const img = spriteImages.get(id);
      if (!img || sx <= 0) return;
      const pw = img.width * sx, ph = img.height * sy;
      blit(ctx, img, (centred ? x - pw / 2 : x) * s, (lb.y - ph / 2) * s, pw * s, ph * s);
    };
    piece(0xcc, lb.x, 0.72, 0.8, true);
    const left = lb.x - 86.4;
    piece(0xc9, left, lb.shown * 10.8, 0.8);
    piece(0xcb, left + lb.shown * 172.8, (lb.trail - lb.shown) * 10.8, 0.8);
    piece(0xca, left + lb.trail * 172.8, (1 - lb.trail) * 10.8, 0.8);
  }
  // a civilian's gift caption (FUN_00467360): the item's sprite centred at (320, 378), 0x652 at (322, 410)
  const gift = g.world.giftCaption;
  if (gift) {
    sprite(gift.id, 320, 378, 10, gift.alpha);
    sprite(0x652, 322, 410, 10, gift.alpha);
  }
  // G's file's name plates (objects/boss-file.ts: FUN_00425420 → FUN_00493cb0, top-left, fading in)
  for (const sp of g.world.bossFile?.sprites ?? []) sprite(sp.id, sp.x, sp.y, 0, sp.alpha);
  // the boss card's scroll (FUN_004251d0, 30 ≤ t ≤ 150): four sprites from the base (0xb85 / 0xb89) centred at
  // ((i + 1) · 128, 334)
  const bc = g.world.bossCard, base = g.world.bossCardBase ?? 0xb85;
  if (bc !== undefined && bc >= 0x1e && bc <= 0x96) for (let i = 0; i < 4; i++) sprite(base + i, (i + 1) * 128, 334, 10);
  // the Stage 3 boss's last form: its scroll while it first swims (FUN_00493d60, no dimming)
  const bs = g.world.bossScroll;
  if (bs !== undefined) for (let i = 0; i < 4; i++) sprite(bs + i, (i + 1) * 128, 334, 10);
  // phase two's "3, 2, 1" and run sprite (FUN_004b54f0 → FUN_00493cb0): centred at (320, 180), fading
  const cnt = g.world.bossCount;
  if (cnt) sprite(cnt.id, 320, 180, 10, cnt.alpha);
  // the Stage 5 boss: a wrong key's warning (FUN_004b3e70)
  if (g.world.mistypeSign) sprite(0xb84, 320, 340, 10);
  const ch = g.world.challengeHud, pe = assets?.assets.pe;
  if (ch && pe) {
    const big = (n: number) => pe.i16(0x0058ce0c + n * 2), small = (n: number) => pe.i16(0x0058ce20 + n * 2);
    if (ch.time >= 0) {
      // FUN_00496a80: seconds (time + 60) / 60 — tens at (300, 65) when not 0, ones at (340, 65)
      const tens = Math.trunc((ch.time + 0x3c) / 600);
      if (tens !== 0) sprite(big(tens), 300, 65, 10);
      sprite(big(Math.trunc((ch.time + 0x3c) / 0x3c) % 10), 340, 65, 10);
    }
    if (ch.showRest) {
      const n = ch.remaining;
      sprite(0xe3f, 244, 120, 9);
      if (n < 10) sprite(small(n % 10), 332, 120, 10);
      else {
        sprite(small(Math.trunc(n / 10) % 10), 312, 120, 10);
        sprite(small(n % 10), 332, 120, 10);
      }
      sprite(0xe3b, 353, 120, 9);
      sprite(0xe3e, 380, 120, 9);
    }
    if (ch.result) {
      // FUN_00497210 / FUN_004973a0: "MISSION" at y 120, then after 60 frames "complete" / "failed" at (320, 146)
      for (let i = 0; i < 7; i++) sprite(pe.i16(0x0058cdc0 + pe.i16(0x0058cdcc + i * 2) * 2), pe.i16(0x0058cddc + i * 2), 120, 10);
      if ((ch.resultFrame ?? 0) > 0x3c) sprite(ch.result === 'clear' ? 0xbeb : 0xbec, 320, 146, 10);
    }
  }
  // the mission card: sprites centred on their 640×480 points
  const mc = g.world.missionCard;
  if (mc) {
    const put = (id: number, x: number, y: number, alpha: number) => {
      const img = spriteImages.get(id);
      if (!img || alpha <= 0) return;
      ctx.globalAlpha = Math.min(1, alpha);
      blit(ctx, img, x * s - (img.width * s) / 2, y * s - (img.height * s) / 2, img.width * s, img.height * s);
    };
    for (const l of mc.letters) put(l.sprite, l.x, l.y, mc.letterAlpha);
    for (const l of mc.image) put(l.sprite, l.x, l.y, mc.imageAlpha);
    ctx.globalAlpha = 1;
  }
  // the opening's card: a full-screen picture of 75 tiles, top-left (FUN_00493d60)
  const oc = g.objects.find((o): o is OpeningCard => o instanceof OpeningCard);
  const pic = oc?.picture();
  if (pic !== undefined) {
    for (const t of openingCardTiles(pic)) {
      const img = spriteImages.get(t.id);
      if (img) blit(ctx, img, t.x * s, t.y * s, img.width * s, img.height * s);
    }
  }
  // FUN_00410ee0: "PRESS ENTER KEY" 0x974 top-left at (160, 334) after frame 3, 32 frames on / 32 off (its own
  // counter from the screen's set-up, FUN_00410eb0)
  // — only on the screens flagged @004de038 (3, 5, 9, 0xa, 0xb: not the ending's 6)
  if (g.scene && [3, 5, 9, 0xa, 0xb].includes(g.scene.screen) && g.world.frame > 3 && (g.world.frame & 0x20) === 0) {
    const img = spriteImages.get(0x974);
    if (img) blit(ctx, img, 160 * s, 334 * s, img.width * s, img.height * s);
  }
  const card = g.objects.find((o): o is TitleCard => o instanceof TitleCard);
  if (!card) return;
  for (const l of card.layers) {
    const img = spriteImages.get(l.id);
    if (!img || l.alpha <= 0) continue;
    const lw = img.width * l.sx * s, lh = img.height * l.sy * s;
    ctx.globalAlpha = Math.min(1, l.alpha);
    blit(ctx, img, l.x * s - lw / 2, l.y * s - lh / 2, lw, lh);
  }
  ctx.globalAlpha = 1;
}

/** `loading`: at the bottom on a dark strip, clear of the menu's logo. */
function setStatus(text: string, loading = false) {
  const el = $('game-status');
  if (el.classList.contains('loading') !== loading) el.classList.toggle('loading', loading);
  if (el.textContent !== text) el.textContent = text;
}

// the browser lets sound play only after a key press or click on the page
window.addEventListener('pointerdown', unlockAudio);
/** Left / Right held down on a real keyboard (Drill mode's strip goes on by itself; the touch keys have no key-up). */
const heldKeys = { left: false, right: false, up: false };
const holdKey = (e: KeyboardEvent, down: boolean) => {
  if (e.isTrusted && e.key === 'ArrowLeft') heldKeys.left = down;
  else if (e.isTrusted && e.key === 'ArrowRight') heldKeys.right = down;
  // (the phone's key row cannot be held: a tap on ↑ holds it until the next)
  else if (e.key === 'ArrowUp') heldKeys.up = e.isTrusted ? down : down ? !heldKeys.up : heldKeys.up;
};
window.addEventListener('blur', () => {
  heldKeys.left = heldKeys.right = heldKeys.up = false;
  if (lessons) {
    lessons.shiftL = lessons.shiftR = false;
    lessons.held.clear();
  }
});
// Tutorial mode: keys let go
window.addEventListener('keyup', (e) => {
  holdKey(e, false);
  const les = lessons;
  if (!les) return;
  // (macOS sends no key-up for keys let go while Cmd is down)
  if (e.key === 'Meta') les.held.clear();
  else les.held.delete(e.code);
  if (e.code === 'ShiftLeft') les.shiftL = false;
  else if (e.code === 'ShiftRight') les.shiftR = false;
});
/**
 * Touch devices held in portrait (an iPhone has no physical keyboard): raise the device's OWN keyboard from a hidden
 * field and fit the game above it, so typing (including every punctuation mark) uses the familiar native keyboard. The
 * field's text is intercepted (`beforeinput`) and turned into the same synthetic `keydown` the physical keys use, then
 * cleared, so nothing is shown or kept. The native keyboard has no arrows / Esc, so a thin nav strip supplies those.
 */
/**
 * `?res=<lines>`: draw the game at that many pixel rows (480 = the original 640×480, 720, 1080…) and let the browser
 * stretch it to fit, instead of at the screen's full pixel density. A phone at 3× density draws ~9× the pixels per CSS
 * pixel, which its GPU pays for every frame. Only ever lowers the resolution; absent (or `native`) = device pixels.
 */
const RES_LINES = (() => {
  const n = Number(new URLSearchParams(location.search).get('res'));
  return n >= 120 ? n : undefined;
})();
/** Canvas pixels per CSS pixel for a view `cssH` CSS pixels tall. */
function renderDpr(cssH: number): number {
  const dpr = window.devicePixelRatio || 1;
  return RES_LINES && cssH > 0 ? Math.min(dpr, RES_LINES / cssH) : dpr;
}
const VK_NAV_H = 52; // px, the nav strip's height (matches style.css)
/**
 * Widescreen (port only): the 3D scenes fill the window's shape up to WIDEST — the camera's vertical angle stays, so more
 * shows at the sides; the full-screen 2D pages stay 4:3. On unless the device is a phone / tablet; the button by the
 * volume (kept in this browser) or `?wide=0|1` sets it.
 */
const WIDEST = 2.4; // covers the usual ultrawides: 2560×1080 (2.37), 3440×1440 (2.39)
let wideOn = (() => {
  const q = new URLSearchParams(location.search).get('wide') ?? localStorage.getItem('ttotd.wide');
  return q === null ? !window.matchMedia('(pointer: coarse)').matches : q !== '0';
})();
function setUpWideButton() {
  const b = $<HTMLButtonElement>('game-wide');
  const label = () => (b.textContent = wideOn ? 'Wide' : '4:3');
  label();
  b.addEventListener('click', () => {
    wideOn = !wideOn;
    localStorage.setItem('ttotd.wide', wideOn ? '1' : '0');
    label();
    b.blur();
  });
}
setUpWideButton();
setUpFullscreen($<HTMLButtonElement>('game-full'));
/** The game's frame can be shown wide: a 3D scene, not a full-screen 640×480 page. */
function wideFrame(g: Game): boolean {
  const w = g.world;
  if (w.sceneOff || w.resultsUp || w.lesson || !g.view || w.hud?.mode === 8) return false;
  if ((w.sprites2d ?? []).some((o) => o.id === 0xe83)) return false; // the tiled backdrop (FUN_004a8f30)
  return !g.objects.some((o) => o instanceof OpeningCard && o.picture() !== undefined);
}
/** What shows beyond each side of the 4:3 picture, in its 640ths. */
const sideRoomOf = (w: number, h: number) => Math.max(0, ((w / h) * 480 - 640) / 2);
/** The 2D layer drawn on 640×480 points in the middle of a `w` × `h` canvas: the scale. */
function centre2D(ctx: Layer2D, w: number, h: number): number {
  const side = sideRoomOf(w, h), s = side > 0.5 ? h / 480 : w / 640;
  ctx.setTransform(1, 0, 0, 1, side > 0.5 ? Math.round((w - 640 * s) / 2) : 0, 0);
  return s;
}

/** Canvas size (4:3, or `wide`) fitting the window, or the area above the device keyboard on mobile (visualViewport − nav strip). */
function gameCanvasSize(wide = false): { cw: number; ch: number } {
  const mob = document.body.classList.contains('mobile-kbd');
  const vv = window.visualViewport;
  const availW = mob && vv ? vv.width : window.innerWidth;
  const availH = (mob ? (vv ? vv.height : window.innerHeight) - VK_NAV_H : window.innerHeight);
  const aspect = wide && wideOn ? Math.min(WIDEST, Math.max(4 / 3, availW / Math.max(1, availH))) : 4 / 3;
  const cw = Math.min(availW, availH * aspect);
  return { cw, ch: cw / aspect };
}
let vkInput: HTMLElement | undefined;
const vkPress = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

function buildMobileInput() {
  if (vkInput) return;

  // a contenteditable element, not a textarea/input: iOS raises the keyboard for it the same way but does NOT add the
  // form accessory bar (the ‹ › / Done strip, useless with one field) above the keyboard
  const input = document.createElement('div');
  input.id = 'vkinput';
  input.contentEditable = 'true';
  input.autocapitalize = 'none';
  input.spellcheck = false;
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('enterkeyhint', 'enter');
  input.setAttribute('aria-hidden', 'true');
  // letters / digits / punctuation arrive here; turn each into a keydown and keep it empty
  input.addEventListener('beforeinput', (e) => {
    const ie = e as InputEvent;
    if (ie.inputType === 'insertText' && ie.data) for (const ch of ie.data) vkPress(ch);
    else if (ie.inputType === 'insertLineBreak' || ie.inputType === 'insertParagraph') vkPress('Enter');
    else if (ie.inputType.startsWith('deleteContent')) vkPress('Backspace');
    ie.preventDefault();
  });
  // iOS sends Enter / Backspace reliably as keydown even when letters only come through beforeinput
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') (vkPress('Enter'), e.preventDefault());
    else if (e.key === 'Backspace') (vkPress('Backspace'), e.preventDefault());
  });
  input.addEventListener('input', () => input.textContent && (input.textContent = ''));
  input.addEventListener('blur', () => { if (document.body.classList.contains('mobile-kbd')) vkHint(true); });
  input.addEventListener('focus', () => vkHint(false));
  document.body.append(input);
  vkInput = input;

  const nav = document.createElement('div');
  nav.id = 'vk-nav';
  for (const [label, key] of [['Esc', 'Escape'], ['←', 'ArrowLeft'], ['↑', 'ArrowUp'], ['↓', 'ArrowDown'], ['→', 'ArrowRight'], ['⏎', 'Enter'], ['Quit', 'Quit']] as const) {
    const b = document.createElement('button');
    b.textContent = label;
    b.tabIndex = -1;
    b.addEventListener('pointerdown', (e) => (e.preventDefault(), vkPress(key)));
    nav.append(b);
  }
  document.body.append(nav);

  // a tap in the game area raises the keyboard (iOS only shows it from a gesture); the nav strip keeps its own taps
  document.getElementById('game')!.addEventListener('pointerdown', (e) => {
    if ((e.target as HTMLElement).closest('#vk-nav')) return;
    if (window.matchMedia('(pointer: coarse)').matches) vkInput?.focus({ preventScroll: true });
  });
  window.visualViewport?.addEventListener('resize', layoutMobile);
  window.visualViewport?.addEventListener('scroll', layoutMobile);
}

/** Pin the nav strip just above the device keyboard (the visible area's bottom, from visualViewport). */
function layoutMobile() {
  const nav = document.getElementById('vk-nav');
  if (!nav) return;
  const vv = window.visualViewport;
  const bottom = (vv ? vv.offsetTop + vv.height : window.innerHeight) - VK_NAV_H;
  nav.style.top = `${bottom}px`;
  // the game fills the visible area above the nav strip (which shrinks when the keyboard opens), centred in it
  $('game').style.height = `${bottom}px`;
  const hint = document.querySelector<HTMLElement>('.vk-hint');
  if (hint) hint.style.top = `${bottom - 44}px`;
}

/** The "tap to type" hint, shown when the keyboard is dismissed (its text can't be re-raised without a tap). */
function vkHint(show: boolean) {
  let hint = document.querySelector<HTMLElement>('.vk-hint');
  if (show && !hint && document.body.classList.contains('mobile-kbd')) {
    hint = document.createElement('div');
    hint.className = 'vk-hint';
    hint.textContent = '⌨ tap to type';
    hint.addEventListener('pointerdown', (e) => (e.preventDefault(), vkInput?.focus({ preventScroll: true })));
    document.body.append(hint);
    layoutMobile();
  } else if (!show && hint) hint.remove();
}

/** Show the native-keyboard setup only while playing on a touch device held in portrait. */
export function updateMobileKeyboard() {
  const touch = window.matchMedia('(pointer: coarse)').matches;
  const portrait = window.innerHeight >= window.innerWidth;
  const force = new URLSearchParams(location.search).has('kbd'); // ?kbd: force it on (desktop testing)
  const on = document.body.classList.contains('play') && (force || (touch && portrait));
  if (on) buildMobileInput();
  document.body.classList.toggle('mobile-kbd', on);
  if (on) layoutMobile();
  else {
    vkInput?.blur();
    vkHint(false);
    $('game').style.height = '';
  }
}
window.addEventListener('resize', () => (updateMobileKeyboard(), layoutMobile()));
window.addEventListener('orientationchange', () => setTimeout(() => (updateMobileKeyboard(), layoutMobile()), 150));

window.addEventListener('keydown', (e) => {
  unlockAudio();
  holdKey(e, true);
  if ($('game').hidden) return;
  // Tab must not move the focus out of the game (to Chrome's address bar: the keys typed next would go there)
  if (e.key === 'Tab' && !(e.target as Partial<Element>).closest?.('input, select, textarea')) e.preventDefault();
  // Network play: once the other side has stopped responding, Esc leaves the session — the lockstep would otherwise
  // wait for inputs that never arrive and the game would sit frozen (a silent drop sends no 'bye').
  if (net && e.key === 'Escape' && !e.repeat && net.lock.stalled() > NET_LOST) {
    e.preventDefault();
    net.session.onClose?.('The other player disconnected.');
    return;
  }
  // the game-over screen: Enter (or Start) skips it once it has been up a while (GameOverScreen)
  if (gameOver) {
    if (e.key === 'Enter' && !e.repeat) gameOver.enter = true;
    else return;
    e.preventDefault();
    return;
  }
  // the mode select: Up / Down, Enter; Esc back to the title (a port convenience)
  if (menu) {
    if (e.key === 'ArrowUp') menu.up = true;
    else if (e.key === 'ArrowDown') menu.down = true;
    else if (e.key === 'Enter' && !e.repeat) menu.enter = true;
    else if (e.key === 'Escape') void startTitle(menu.fs);
    else return;
    e.preventDefault();
    return;
  }
  // the Options screen: the arrows, Enter, Esc
  if (options) {
    const k = options.input;
    if (e.key === 'ArrowUp') k.up = true;
    else if (e.key === 'ArrowDown') k.down = true;
    else if (e.key === 'ArrowLeft') k.left = true;
    else if (e.key === 'ArrowRight') k.right = true;
    else if (e.key === 'Enter' && !e.repeat) k.enter = true;
    else if (e.key === 'Escape' && !e.repeat) k.esc = true;
    else return;
    e.preventDefault();
    return;
  }
  // the Rankings screen: the arrows, Enter, Esc
  if (rankings) {
    const k = rankings.input;
    if (e.key === 'ArrowUp') k.up = true;
    else if (e.key === 'ArrowDown') k.down = true;
    else if (e.key === 'ArrowLeft') k.left = true;
    else if (e.key === 'ArrowRight') k.right = true;
    else if (e.key === 'Enter' && !e.repeat) k.enter = true;
    else if (e.key === 'Escape' && !e.repeat) k.esc = true;
    else return;
    e.preventDefault();
    return;
  }
  // the how-to-play scene: Enter to the title (FUN_0040eae0); on the tool page Esc to the tools
  if (tutorial) {
    if (e.key === 'Enter' && !e.repeat) tutorial.enter = true;
    else if (e.key === 'Escape' && !document.body.classList.contains('play')) quitGame();
    else return;
    e.preventDefault();
    return;
  }
  // the start-up logos read no key; on the tool page Esc goes back to the tools
  if (boot) {
    if (e.key === 'Escape' && !document.body.classList.contains('play')) quitGame();
    else return;
    e.preventDefault();
    return;
  }
  // the title screen: Enter (DAT_005f2c88)
  if (title) {
    if (e.key === 'Enter' && !e.repeat) title.enter = true;
    // the tool page's Game Menu: Esc back to the tools (the play page has nowhere to go back to)
    else if (e.key === 'Escape' && !document.body.classList.contains('play')) quitGame();
    else return;
    e.preventDefault();
    return;
  }
  // Boss mode's select: the arrows, Enter and Esc as the frame's keys
  if (game?.world.bossMode?.selecting && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape'].includes(e.key)) {
    if (e.key === 'Enter') {
      if (!e.repeat) game.enter = true;
    } else if (!e.repeat) game.stepper.keys.push(e.key);
    e.preventDefault();
    return;
  }
  // the final evaluation (objects/final-evaluation.ts): Enter / Esc end its wait; in its name entry keys as typed
  if (game?.evaluation || game?.scoreEntry || game?.scoreShow || game?.bossResult) {
    if (e.key === 'Tab') game.stepper.keys.push(e.shiftKey ? 'BackTab' : 'Tab');
    else if (e.key === 'Enter') {
      if (!e.repeat) game.enter = true;
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) game.stepper.keys.push(e.key);
    else if (['Backspace', 'Delete', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape'].includes(e.key)) game.stepper.keys.push(e.key);
    else return;
    e.preventDefault();
    return;
  }
  // the high-score name entry (objects/name-entry.ts): keys as typed (case kept) and the editing keys; Esc steps back
  if (game?.world.results?.entry) {
    if (e.key === 'Enter') {
      if (!e.repeat) game.enter = true;
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) game.stepper.keys.push(e.key);
    else if (['Backspace', 'Delete', 'Home', 'End', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Escape'].includes(e.key)) game.stepper.keys.push(e.key);
    else return;
    e.preventDefault();
    return;
  }
  // Arcade's chapter select: left / right / Enter / Esc as keys for the frame (SelectTask)
  if (game?.world.arcade?.live && ['ArrowLeft', 'ArrowRight', 'Enter', 'Escape'].includes(e.key)) {
    if (!e.repeat) game.stepper.keys.push(e.key);
    e.preventDefault();
    return;
  }
  // In play Esc only cancels the word begun (the exe's key ')'); 'Quit' is the phone's button (inPlay)
  if (game && inPlay(game) && (e.key === 'Quit' || e.key === 'Escape')) {
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === 'Quit') quitKey(game);
    // (keys still waiting — always so with the network's delay — may be about to begin a word)
    else if (net || game.stepper.keys.length || game.world.targets[localPlayer()] !== -1) game.stepper.keys.push(CANCEL_KEY);
    return;
  }
  // Drill mode: on the select, the briefing and the retry question the arrows and Esc are the frame's keys
  const dr = game?.world.drill;
  if (dr && game) {
    if (e.key === 'Enter') {
      if (!e.repeat) game.enter = true;
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape', 'Backspace', 'Delete', 'Home', 'End'].includes(e.key)) game.stepper.keys.push(e.key);
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) game.stepper.keys.push(e.key.toUpperCase());
    else return;
    e.preventDefault();
    return;
  }
  // Tutorial mode: arrows, Esc and keys go to the lesson as the frame's key; Shift is tracked held
  const les = game?.world.lesson;
  if (les) {
    // held keys: a real keyboard's only (a phone's gives no code, and its touch keys no key-up)
    if (e.isTrusted && e.code && !['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Unidentified'].includes(e.key) && !e.metaKey && !e.repeat) les.held.set(e.code, e.key.length === 1 ? lessonKey(e.key) : '');
    if (e.code === 'ShiftLeft') les.shiftL = true;
    else if (e.code === 'ShiftRight') les.shiftR = true;
    else if (e.key === 'Enter') {
      if (!e.repeat) game!.enter = true;
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Escape', 'Backspace'].includes(e.key) || (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey)) {
      if (!e.repeat) game!.stepper.keys.push(e.key.length === 1 ? lessonKey(e.key) : e.key);
    } else return;
    e.preventDefault();
    return;
  }
  // not in play (the demo, a finished stage, still loading): Esc leaves
  if (e.key === 'Escape') {
    // (a mode chosen on the menu and still loading: back to the menu)
    if (!game && playMode && (bossRun || (arcade && !arcade.cleared.includes(1)))) backToModes();
    else endGame();
  }
  // Original mode's item slots (objects/item-slots.ts)
  else if (game?.world.gameMode === 1 && ITEM_KEYS.includes(e.key)) {
    if (!e.repeat) game.stepper.keys.push(e.key);
  }
  else if (e.key === 'Enter' && game && !e.repeat) game.enter = true;
  // Typing: printable keys, one per game frame (the exe reads one key per frame, DAT_00818015)
  else if (game && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) game.stepper.keys.push(e.key.toUpperCase());
  else return;
  e.preventDefault();
});

/** Arcade's chapter select (objects/chapter-select.ts): its sprites, back to front (FUN_00493cb0 / FUN_00493d60). */
function drawSelect(ctx: Layer2D, sel: ChapterSelect, s: number) {
  for (const o of sel.sprites()) {
    const img = spriteImages.get(o.id);
    if (!img || o.alpha <= 0) continue;
    const w = img.width * o.scale, h = img.height * o.scale;
    const x = o.anchor === 10 ? o.x - w / 2 : o.x, y = o.anchor === 10 ? o.y - h / 2 : o.y;
    ctx.globalAlpha = Math.min(1, o.alpha);
    blit(ctx, img, x * s, y * s, w * s, h * s);
  }
  ctx.globalAlpha = 1;
}
