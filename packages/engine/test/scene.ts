/** Test helper: runs a stage's event script with the ported objects, like the game loop, on the user's data. */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { wordFileName,
  classifyBin,
  modelRef,
  parsePolFile,
  type PolModel,
  CameraFile,
  CollisionFiles,
  coliFileName,
  cameraFromSample,
  cameraProjection,
  cameraView,
  decodeWordList,
  identity,
  invert,
  mul,
  EventFile,
  EventPlayer,
  EVT_COM_BASE,
  Motion,
  motionFits,
  PropMotion,
  propMotionFits,
  readPropTypes,
  pathLength,
  PeImage,
  readBlockRules,
  readApproachBands,
  readCameraSlots,
  readMotionSet,
  readAttackTable,
  readCharacterTypes,
  readSkins,
  readDialogue,
  readMotionTable,
  STAGE_EVENT_FILES,
} from '@ttotd/formats';
import { CrtRand, FrameStepper, hurtPlayer, startLives, stageWordGroups, WordBoxes, WordDeck, type MotionLib, type World } from '../src/index.ts';

const polCache = new Map<string, PolModel[]>();

/** A model's bounding sphere from `pol/` (the shot's body-part test). */
function modelBounds(dir: string, pe: PeImage, id: number) {
  const ref = modelRef(pe, id);
  if (!ref) return undefined;
  let ms = polCache.get(ref.file);
  if (!ms) {
    const p = join(dir, 'pol', ref.file);
    const c = existsSync(p) ? classifyBin(`pol/${ref.file}`.toLowerCase(), new Uint8Array(readFileSync(p))) : undefined;
    ms = c && (c.kind === 'lz' || c.kind === 'raw') ? parsePolFile(c.data) : [];
    polCache.set(ref.file, ms);
  }
  const m = ms[ref.index];
  return m ? { center: m.center, radius: m.radius } : undefined;
}

/** The model's data (for the chain rig's seams). */
function polModel(dir: string, pe: PeImage, id: number) {
  const ref = modelRef(pe, id);
  if (!ref) return undefined;
  modelBounds(dir, pe, id); // fills the cache
  return polCache.get(ref.file)?.[ref.index];
}

/** Drill mode's files for a block, as the game loads them (web game.ts; its stage is 8). */
export const drillFiles = (block: number) => ({
  evt: 'trnevtbl.bin', cam: 'cp_train.bin', op: 'op_train.bin', cams: ['cp_st1.bin', 'cp_st2.bin', 'cp_st6.bin', 'cp_test.bin'], prime: false,
  coli: block === 0xb || block === 0xd ? 1 : block === 3 || block === 0x17 ? 2 : 8,
});

export function loadScene(dir: string, stage = 1, block = 0, holdFrames = 60, followBlocks = false, files?: { evt: string; cam: string; op?: string; cams?: string[]; coli?: number; prime?: boolean }, entry0 = false) {
  const pe = new PeImage(new Uint8Array(readFileSync(join(dir, 'Tod_e.exe'))));
  // `files`: another table on other cameras (the ending: stage 12, endevtbl.bin, cp_end.bin; a drill: drillFiles)
  const ef = new EventFile(new Uint8Array(readFileSync(join(dir, 'evt', files?.evt ?? STAGE_EVENT_FILES[stage - 1]!))));
  const common = new EventFile(new Uint8Array(readFileSync(join(dir, 'evt', 'comevtbl.bin'))), EVT_COM_BASE);
  const slot = readCameraSlots(pe).find((s) => s.file === (files?.op ?? `op_st${stage}.bin`))!;
  const op = new CameraFile(new Uint8Array(readFileSync(join(dir, 'cam', slot.file))), slot.ids.length);
  // FUN_0040e9a0 takes global ids: every stage's object paths (Stage 5's daemon flies op_st1's)
  const allOp = readCameraSlots(pe)
    .filter((s) => s.file.startsWith('op_') && existsSync(join(dir, 'cam', s.file)))
    .map((s) => ({ ids: s.ids, file: new CameraFile(new Uint8Array(readFileSync(join(dir, 'cam', s.file))), s.ids.length) }));
  const opFind = (id: number) => {
    const k = slot.ids.indexOf(id);
    if (k >= 0) return { file: op, k };
    for (const o of allOp) {
      const j = o.ids.indexOf(id);
      if (j >= 0) return { file: o.file, k: j };
    }
    return undefined;
  };
  const camSlot = readCameraSlots(pe).find((s) => s.file === (files?.cam ?? `cp_st${stage}.bin`))!;
  const cam = new CameraFile(new Uint8Array(readFileSync(join(dir, 'cam', camSlot.file))), camSlot.ids.length);
  const moreCams = (files?.cams ?? []).map((n) => {
    const sl = readCameraSlots(pe).find((s) => s.file === n)!;
    return { ids: sl.ids, file: new CameraFile(new Uint8Array(readFileSync(join(dir, 'cam', n))), sl.ids.length) };
  });
  const infos = readMotionTable(pe);
  const byId = new Map(infos.map((m) => [m.id, m]));
  const cache = new Map<string, Motion | null>();
  const propCache = new Map<string, PropMotion | null>();
  const propTypes = readPropTypes(pe);
  const motions: MotionLib = {
    frames: (id) => byId.get(id)?.frames ?? 1,
    get(id, joints) {
      const key = `${id}/${joints}`;
      if (!cache.has(key)) {
        const info = byId.get(id), p = info && join(dir, 'mot', info.file);
        const file = p && existsSync(p) ? new Uint8Array(readFileSync(p)) : undefined;
        cache.set(key, info && file && motionFits(file, info, joints) ? new Motion(file, info, joints) : null);
      }
      return cache.get(key) ?? undefined;
    },
    prop(id, type) {
      const key = `p${id}/${type}`;
      if (!cache.has(key)) {
        const info = byId.get(id), t = propTypes[type], p = info && join(dir, 'mot', info.file);
        const file = p && t && existsSync(p) ? new Uint8Array(readFileSync(p)) : undefined;
        let m: PropMotion | null = null;
        try {
          if (info && t && file && propMotionFits(file, info, t.n)) m = new PropMotion(file, info, t);
        } catch {
          /* no block */
        }
        propCache.set(key, m);
        cache.set(key, null);
      }
      return propCache.get(key) ?? undefined;
    },
  };
  const player = new EventPlayer(ef, { rules: readBlockRules(pe, stage - 1, 64, ef.blocks().length), dialogue: (id) => readDialogue(pe, id, 0), common, followBlocks, holdFrames, enemyCounts: () => ({ enemies: world.enemies, attackers: world.attackers, civilians: world.civilians ?? 0, aims: world.aims?.length ?? 0, camAimed: world.fightCamAimed ?? false }) });
  player.bands = readApproachBands(pe);
  const rng = new CrtRand();
  const hits: { frame: number; player: number; hit: number; damage: number }[] = [];
  const world: World = {
    stage,
    camPath: -1,
    camTime: 0,
    frame: 0,
    enter: false,
    titleUp: false,
    flags: player.flags,
    path: (id, t) => {
      const f = opFind(id);
      return f ? f.file.objectSample(f.k, t) : undefined;
    },
    pathLength: (id) => pathLength(pe, id),
    skeletons: readCharacterTypes(pe),
    skins: readSkins(pe),
    motions,
    eye: [0, 0, 0],
    bands: player.bands,
    motionSet: (sk, kind) => readMotionSet(pe, sk, kind),
    rand: () => rng.next(),
    modelBounds: (id) => modelBounds(dir, pe, id),
    polModel: (id) => polModel(dir, pe, id),
    attackTable: (sk, set) => readAttackTable(pe, sk, set),
    attackSlots: [0, 0],
    hitPlayer: (player, hit, damage) => {
      hits.push({ frame: world.frame, player, hit, damage });
      hurtPlayer(world, player, hit, damage);
    },
    players: [{ lives: startLives(pe), grace: 0, hits: 0, startLives: startLives(pe) }],
    civilians: 0,
    view: identity(),
    projScale: 240 * cameraProjection(0x1d3b, 4 / 3)[5]!,
    inFight: false,
    wordPickedFrame: -1,
    targets: [-1, -1],
    camYaw: 0,
    enemies: 0,
    attackers: 0,
    active: 0,
    pe,
    say: (id) => player.say(id, 'civilian: '),
    route: (n) => player.setRoute(n),
  };
  // (only what the web game loads for the stage)
  const loaded = new Set(stageWordGroups(stage).flatMap((g) => Array.from({ length: 200 }, (_, i) => wordFileName(pe, g, i + 1)).filter((n) => n)));
  const deck = new WordDeck(pe, (name) => {
    if (!loaded.has(name)) throw new Error(`word file ${name}: not among stage ${stage}'s`);
    const f = join(dir, 'word', name);
    return existsSync(f) ? decodeWordList(new Uint8Array(readFileSync(f))) : undefined;
  }, rng, stage - 1);
  world.words = deck;
  const boxes = new WordBoxes(pe, deck);
  // the same frame step as PLAY (core/frame.ts)
  const stepper = new FrameStepper(player, world, boxes, (id, t) => {
    // FUN_0040e8b0 takes any path id: the camera paths (cp_st) or, failing that, the object paths (op_st — e.g. 0x169)
    const k = camSlot.ids.indexOf(id);
    if (k >= 0) return cam.sample(k, t);
    for (const c of moreCams) if (c.ids.includes(id)) return c.file.sample(c.ids.indexOf(id), t);
    const f = opFind(id);
    return f ? f.file.sample(f.k, t) : undefined;
  }, pe, (() => {
    const read = (n: string) => (existsSync(join(dir, 'coli', n)) ? new Uint8Array(readFileSync(join(dir, 'coli', n))) : undefined);
    return new CollisionFiles(read(coliFileName(pe, 0)), read(coliFileName(pe, files?.coli ?? stage)));
  })());
  // as PLAY does when starting part-way: the lasting state of the blocks on the way (EventPlayer.prime)
  if (block > 0 && files?.prime !== false) player.prime(block);
  player.start(block, entry0);
  return {
    pe,
    player,
    world,
    /** Live objects in spawn order (finished ones are dropped each frame, as in PLAY). */
    get objects() {
      return stepper.objects;
    },
    /** Attacks that reached a player (World.hitPlayer). */
    hits,
    boxes,
    /** Queue keys to type, one per frame (upper-cased like the game). */
    type: (text: string) => stepper.keys.push(...[...text].map((c) => c.toUpperCase())),
    /** Queue one named frame key as it is (e.g. CANCEL_KEY). */
    key: (k: string) => stepper.keys.push(k),
    /** Queue keys for player 2 (upper-cased), one per frame. */
    type2: (text: string) => stepper.keys2.push(...[...text].map((c) => c.toUpperCase())),
    /** One frame with player 2's Enter. */
    step2: (enter2 = false) => stepper.step(false, enter2),
    /** Word box draw items (world matrices). */
    boxItems: () => boxes.draw(world, (m) => mul(m, invert(world.view))),
    /** One 60 Hz frame — FrameStepper.step, exactly as PLAY runs it. */
    step: (enter = false) => stepper.step(enter),
    stepper,
  };
}
