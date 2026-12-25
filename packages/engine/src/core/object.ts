/**
 * What every ported game object looks like to the game loop. In the exe each object is a block of memory
 * plus a task function called once per frame that updates and draws it; here `update` does the work and
 * `draw` hands back what to render (global model id + world matrix).
 */
import type { AimEntry } from './fightcam.ts';
import type { StaffRollState } from '../objects/staff-roll.ts';
import type { PlayerStatus } from './player.ts';
import type { WordDeck } from './words.ts';
import type { LifeBarView } from '../objects/life-bar.ts';
import type { Ripple } from '../objects/eel-rug.ts';
import type { GiftCaptionView } from '../objects/civilian-gift.ts';
import type { PeImage, AttackTable, CharacterType, Mat4, Motion, ObjectPathSample, PropMotion, SkinPiece, SpawnRecord } from '@ttotd/formats';

/** New position and normal for some vertex records of a skin model (FUN_00490870 / FUN_004908c0). */
export interface VertexPatch {
  /** Byte offsets of the vertex records from the model start. */
  offsets: number[];
  pos: [number, number, number];
  nrm: [number, number, number];
}

export interface DrawItem {
  /** Global model id. */
  model: number;
  world: Mat4;
  /** Skin models: vertices moved this frame. */
  patch?: VertexPatch[];
  /** The model takes a shape between two others, t of the way (FUN_0047a6f0: positions, normals and materials). */
  morph?: { from: number; to: number; t: number };
  /** The rug over the crawling creatures: its vertices this frame come from ripplePatch (objects/eel-rug.ts). */
  ripple?: Ripple;
  /** Material colour for every mesh (FUN_00489140). */
  color?: [number, number, number];
  /** 2D-like overlay (word boxes): drawn after the scene. */
  overlay?: boolean;
  /** Drawn with this alpha (FUN_00488360 → FUN_004c2de0: every mesh blended, e.g. the fading blood pool). */
  alpha?: number;
  /** A translucent model drawn this many times as strong (its own alpha × this) and not shaded: the shot's glow. */
  strength?: number;
  /** Render group (FUN_004c0260, default 8): later groups are drawn after the scene — 0xd shadows, 0xe rain. */
  group?: number;
  /** Lit by light set 1, the characters' light (FUN_004af880 around a rig's draw); else the scene's set 0. */
  lightSet?: 1 | 2;
  /** FUN_004af820(intensity, pitch, yaw, r, g, b): its own light for this draw (e.g. a boss's hit flush) — set 0's
   * direction unless `dir` (pitch, yaw) is given; without an intensity only the colour changes (FUN_004c2b30).
   * `set` 1: over the characters' light (after FUN_004af880); without a colour the set's own (FUN_004c2b70 alone). */
  lightTint?: { intensity?: number; color?: [number, number, number]; dir?: [number, number]; set?: 1 };
  /** FUN_004a38b0: the radar model's vertices pushed out by these five grades (0 best … 4) — the web layer rewrites them. */
  radar?: number[];
  /**
   * Vertices moved in the model itself — the web layer rebuilds them. `heights` (FUN_0045cac0): the water sheet's
   * ripples, this phase. `drift` (also FUN_00460950): the texture moved by k · the sum over the frames so far of
   * sin / cos(frame · 0x180 + trunc(x / z) · 600), given as the sums of sin and cos(frame · 0x180); only vertices with
   * z ≤ `maxZ`. `banner` (FUN_004600b0): z = −0.1 · y · sin((row − trunc(y)) · 0x200 + phase) — [row, phase].
   */
  sheet?: { heights?: number; drift?: { sin: number; cos: number; k: number; maxZ?: number }; banner?: [number, number] };
  /** The port's own: how worn the Stage 1 boss's armour is (0 new … 1 wrecked). */
  wear?: number;
  /** The port's own: how hot it glows in that armour's cracks (0 out … 1, more in a flare). */
  glow?: number;
  /** Meshes not drawn (a mesh's alpha set to −1, e.g. the title torso's letters — FUN_00497d80). */
  hiddenMeshes?: number[];
}

/** FUN_0040af60's arguments: the item, its frame t (0…0x78), the y offset (0, or −160 for the challenge bonus). */
export interface ItemMessage {
  item: number;
  t: number;
  y: number;
  /** FUN_0040b110's extra sprite for a life (0xbe9 at (176, 362) for player 1), if any. */
  extra?: number;
}

/** Motions by global id: frame counts from the exe table, data once loaded. */
/** A zombie in the queue: its distance key and where its places go (+0x1321 all, +0x1322 not backing off). */
export interface QueueEntry {
  key: number;
  backingOff: boolean;
  setPlaces(all: number, ready: number): void;
}

export interface MotionLib {
  /** Length in 60 Hz frames (@00503510). */
  frames(id: number): number;
  /** Motion data for a skeleton with `joints` joints, or undefined while loading / missing. */
  get(id: number, joints: number): Motion | undefined;
  /** A prop skeleton's motion (prop type @004f7f0c[type], motion id), or undefined while loading / missing. */
  prop?(id: number, type: number): PropMotion | undefined;
}

/** Shared game state the objects read (exe globals). */
export interface World {
  /** Current camera path, global id (DAT_00a11a18); −1 for none. */
  camPath: number;
  /** Camera time (DAT_00a14a30). */
  camTime: number;
  /** Global frame counter (g_rng_counter). */
  frame: number;
  /** DAT_00a143b0: frames since the segment started (+1 a frame in FUN_00472030; models' animation phase). */
  animFrame?: number;
  /** Enter pressed this frame (input bits 0x80008). */
  enter: boolean;
  /** DAT_00a14048 bit 0x20: set while the chapter title card is up (written by the title card). */
  titleUp: boolean;
  /** Flag bytes DAT_00a396c0[N] (248 = DAT_00a397b8, title card over). */
  flags: Uint8Array;
  /** Object path by global id at time t (FUN_0040e9a0). */
  path(id: number, t: number): ObjectPathSample | undefined;
  /** Path length by global id (@00598508). */
  pathLength(id: number): number;
  skeletons: CharacterType[];
  /** Skin pieces by skeleton (readSkins). */
  skins: SkinPiece[][];
  motions: MotionLib;
  /** The game camera's eye (DAT_00a149e0). */
  eye: [number, number, number];
  /**
   * The player's position (DAT_00a396a0..a8) — what characters walk to, aim at and measure from: on paths the camera
   * matrix · (0, −15, 0) (FUN_00452640), in fights the fight's path eye 15 lower (FUN_004526f0 / FUN_00452a30 /
   * FUN_00452b60; event op 0x36 → the default floor instead, not in Stage 1). Falls back to the eye.
   */
  player?: [number, number, number];
  /** Approach bands (DAT_00a11880): per row near / mid / far distance from the player. */
  bands: number[][];
  /** Motion set of a skeleton's kind (@005a2330): [0] idle, [2] walk, [3] fast walk, [4] back off. */
  motionSet(skeleton: number, kind: number): number[] | undefined;
  /** crt_rand. */
  rand(): number;
  /** Attack table of a skeleton's set (@005a2434 / @005a258c). */
  attackTable(skeleton: number, set: number): AttackTable | undefined;
  /** Attack slot per player (DAT_00a11840): 1 while an enemy is attacking that player — one attacker each. */
  attackSlots: number[];
  /** FUN_004846d0: an attack reaches player `player` (hit = 1, or 0 when the attacker is flagged 0x2000000). */
  hitPlayer(player: number, hit: number, damage: number): void;
  /** Game camera view (the exe's view space: z negative ahead), world → view. */
  view: Mat4;
  /** Projection scale DAT_00a11a10 = 240 / tan(fov / 2). */
  projScale: number;
  /** Port only (widescreen): 640ths of the picture shown beyond each side of the 4:3 one. Placement of the HUD and the word
   * boxes only — nothing of the game may depend on it (the other side of a network game can have another shape). */
  sideRoom?: number;
  /** Camera mode DAT_00a39448 = 2: a fight. */
  inFight: boolean;
  /** Word state (DAT_00839cc0 …). */
  words?: WordDeck;
  /** Frame a word was last picked (DAT_00839d24). */
  wordPickedFrame: number;
  /** Key typed this frame by player 1 (DAT_00818015, upper-cased as the English matcher does), if any. */
  key?: string;
  /** Left / Right / Up as they are held down (DAT_00a3ba20's 0x40 / 0x80 / 0x10), kept by the page. */
  heldKeys?: { left: boolean; right: boolean; up?: boolean };
  /** Key typed this frame by player 2 (DAT_00818015 + 0x14: the other PC's, over the network). */
  key2?: string;
  /** Player 2 pressed Enter (Start) this frame. */
  enter2?: boolean;
  /** Each player's target: the owner id (+0x3c) of the word being typed, −1 none (DAT_0083911c). */
  targets: number[];
  /**
   * DAT_00839cac[player 1]: typing flags set by the challenge (objects/challenge.ts) — 0x20 no new target and keys
   * ignored (FUN_004b2700), 4 the next target is taken without a key, 8 the target's next letter is typed without
   * a key, 0x40 … and that finishes the word (FUN_004b27e0); cleared by FUN_004b27c0 / FUN_004b2700(p, 1).
   */
  typingFlags?: number;
  /** DAT_00839cac[player 2]. */
  typingFlags2?: number;
  /** DAT_005fa664: Stage 2's water (objects/water.ts). */
  water?: import('../objects/water.ts').Water;
  /** DAT_00a11a80 … (4 × {weight, x, y, z}): where the Stage 2 boss's feet press on the floating boards. */
  footWeights?: { weight: number; at: [number, number, number] }[];
  /** Arcade's chapter select state (DAT_00a11a20, the choice): kept by the game across stages. */
  arcade?: import('../objects/chapter-select.ts').ArcadeSelect;
  /** 2D sprites (640 × 480) an object puts up this frame (Training mode's messages and clock). */
  sprites2d?: import('../objects/training.ts').Sprite2D[];
  /** Tutorial mode's state (objects/lesson.ts), while it runs. */
  lesson?: import('../objects/lesson.ts').LessonState;
  /** Drill mode's state (objects/drill.ts), while it runs. */
  drill?: import('../objects/drill.ts').DrillState;
  /** DAT_00a14048 & 0x30: the steady letterbox (mode 4) is not drawn (Drill mode's screens set 0x10). */
  barsHidden?: boolean;
  /** A name entry's question shown over the screen (FUN_00498fb0 in mode 0x20 — Drill mode's records). */
  nameEntry?: import('../objects/name-entry.ts').NameEntryView;
  /** DAT_008395fc: word boxes shown so far this frame. */
  boxesShown?: number;
  /** Real time in ms (GetTickCount — FUN_0040c5c0's clock); the frames' time where not given. */
  nowMs?: () => number;
  /**
   * DAT_00a14048 | 0x20 with the stage's models unloaded (FUN_004884b0 — Drill mode's results): the scene is not
   * drawn; the objects' view-space items (`viewItems`) and the depth sprites are.
   */
  sceneOff?: boolean;
  /** Models placed in view space (the results book, FUN_00498530) and their light colour (FUN_004c2b30). */
  viewItems?: { items: DrawItem[]; light: number };
  /** DAT_00a397b4: a drill is over (its end or Esc) — the axes' sounds stop. */
  drillOver?: boolean;
  /** Player lives are kept at least this (Drill mode: DAT_00a143c6 = 1 while playing). */
  minLives?: number;
  /** The event script as a task sees it: the command it stands at, and moving its pointer on (DAT_00a39668). */
  script?: {
    current(): number[] | undefined;
    skip(bytes: number): void;
    resetCamera(): void;
    /** Op 0x42's countdown (DAT_00a3b2c4) while it waits, and setting it. */
    waitLeft(): number | undefined;
    setWaitLeft(n: number): void;
  };
  /** Every live object (the task list), for tasks that walk it (FUN_004ab5e0). */
  eachObject?: (fn: (o: GameObject) => void) => void;
  /** A voice is still to come or playing (sound channel 1, DAT_00a3bab4). */
  voiceBusy?: () => boolean;
  /** DAT_00a11a38: the scene may be skipped now (op 0x2c). */
  skippable?: boolean;
  /** DAT_00a3baa4: a hit on the player counted this frame (Training mode takes 5 seconds for it). */
  trainingHit?: boolean;
  /** DAT_00a3b1a8: Training mode is over. */
  trainingOver?: boolean;
  /** DAT_005fa5c8: the water level of the flying creatures (type 0x51 kind 6). */
  creatureWater?: number;
  /** DAT_00a14394: the boat (type 0x33 hp 1) the zombies of behaviour 29 ride; its +0x34 flags. */
  boat?: { pos: [number, number, number]; angles: [number, number, number]; flags: number };
  /** DAT_00839d14: the gameplay demo's aims without a target (core/player.ts demoTypist). */
  demoAims?: number;
  /**
   * The letterbox (FUN_0047f4a0): `bars` 1 = the cinematic bars in, 0 = gone (gameplay: the lives are shown, mode 2);
   * `setHudMode` writes DAT_00a3e7b4 (civilian op 0x1B).
   */
  hud?: { mode: number; bars: number; wordsOn?: boolean };
  setHudMode?: (mode: number) => void;
  /** The mission card on screen (objects/mission-card.ts), for the screen layer. */
  missionCard?: import('../objects/mission-card.ts').MissionCardView;
  /** Clears the challenge flag DAT_0087b95c (a player was hit: the challenge fails). */
  clearChallenge?: () => void;
  /** The item message on screen this frame (objects/items.ts ItemMessages: FUN_0040af60's item, frame, y offset). */
  itemMessage?: ItemMessage;
  /** The item message queue (set by the stepper). */
  itemMessages?: { push(item: number, y?: number, extra?: number): void };
  /** DAT_00a3b804 (event op 0x1D): 1 = it rains (objects/rain.ts). */
  rain?: number;
  /** DAT_00a14430[player]: an attack hit a player this frame (FUN_004846d0) — the screen shake starts (core/frame.ts). */
  hitEffect?: boolean;
  /** DAT_00a14432[player]: that attack's damage (which mark the screen shows, objects/hit-overlay.ts). */
  hitDamage?: (number | undefined)[];
  /** Player camera yaw (DAT_00a149f0), Sega units. */
  camYaw: number;
  /** DAT_00a1112c: a scene was skipped this frame (scene objects finish). */
  sceneSkipped?: boolean;
  /** DAT_00a39540: which player's part one player plays (0 = player 1). */
  playerSide?: number;
  /** Player camera pitch (DAT_00a149ec), Sega units. */
  camPitch?: number;
  /** DAT_00a3e760: the mode select's game mode — 0 Arcade, 1 Original (the port plays these two as game modes). */
  gameMode?: number;
  /** DAT_00a3b820: the continues left (the Options' Continue; Infinity with Free Play, DAT_00a3b830 = 1) — kept across
   * a run's chapters. */
  credits?: { left: number };
  /** Boss mode's run (objects/boss-mode.ts), with gameMode 4. */
  bossMode?: import('../objects/boss-mode.ts').BossModeState;
  /** The save's settings (the Options screen: DAT_00a3c1e0 …). */
  settings?: import('../objects/options.ts').GameSettings;
  /** The scene light (set 0) set this frame (the title card: FUN_0046d810 / FUN_00451410) — applied after the updates. */
  sceneLightSet?: { pitch: number; yaw: number; intensity?: number };
  /** The same for light set 1 (DAT_00a14158 / 5c). */
  charLightSet?: { pitch: number; yaw: number };
  /** FUN_004a4130: both sets' light colours fade to this value in 30 frames (taken by the frame loop). */
  lightFadeTo?: number;
  /** Live enemies (DAT_00a39546): +1 at set-up, −1 when the death motion ends. */
  enemies: number;
  /** Enemies not yet dying (DAT_00a3ba4a): +1 at set-up, −1 when the death starts (FUN_00445660). */
  attackers: number;
  /** Enemies that registered this frame (FUN_004205d0 → the table DAT_00a147e0): those without flag 0x10000. */
  active: number;
  /** This frame's registrations with their aim points (FUN_004205d0, for the fight camera — core/fightcam.ts). */
  aims?: AimEntry[];
  /** DAT_00a11a78: an attack began off screen — no other may start until it is released (FUN_00444e90). */
  attackLock?: boolean;
  /** DAT_00a3b434: zombies whose weapon hums (the chainsaw, the laser sword): one looping sound for all. */
  weaponHum?: number;
  /** DAT_005ea728: frames before any zombie may start an attack (core/player.ts restartAttackTimer). */
  attackTimer?: number;
  /** Zombies allowed per distance band (event op 0x0F, DAT_00a3b7f0..). */
  attackCounts?: number[];
  /** This frame's zombie queue (FUN_00420720): ranked nearest first at the start of the next frame (FUN_004207c0). */
  queue?: QueueEntry[];
  /**
   * FUN_00437100: the floor height under (x, y, z) — the collision meshes' hit (event op 0x10; core/frame.ts floorAt), else
   * the default floor (event op 0x1A).
   */
  floorAt?(x: number, y: number, z: number): number;
  /** A sound request (FUN_00495660(id) — formats/sound.ts; the web plays it). */
  sound?(id: number): void;
  /** The stage (1-based; the results screen's history and defaults). */
  stage?: number;
  /** The top-level screen (DAT_00a3b858) when not a stage's play (0xb / 0xa: the opening scenes). */
  screen?: number;
  /** The results screen (objects/results.ts) for the screen layer; resultsUp while it runs. */
  results?: import('../objects/results.ts').ResultsView;
  resultsUp?: boolean;
  /** The stored results per stage (the save's history; web: local storage). */
  /** Each stage's top 10 (objects/name-entry.ts). */
  highScores?: import('../objects/name-entry.ts').HighScoreStore;
  resultHistory?: { load(stage: number): import('../objects/results.ts').ResultHistory | undefined; save(stage: number, h: import('../objects/results.ts').ResultHistory): void };
  /** The players' play statistics (core/stats.ts; DAT_00a143c0 + p · 0x208). */
  stats?: import('./stats.ts').PlayerStats[];
  /** Civilians rescued this stage (DAT_00a3b380[stage]; ×150 in the result). */
  rescues?: number;
  /** DAT_00a110b8: civilians that appeared (FUN_0047fa70, unless segment flag 0x8000000) — type 0x64's route. */
  civiliansSeen?: number;
  /** DAT_00a3e7ac: civilians saved (segment flag 0x10000000, FUN_00481060) — type 0x64's route. */
  civiliansSaved?: number;
  /** DAT_00a143a8: the last event op 0x2f's value (Stage 6's arena piece reads it). */
  op2f?: number;
  /** DAT_00839ca0: the low bytes of finished words' values (FUN_004b3b30) — type 0x65's route. */
  wordValueSum?: number;
  /** Start the screen shake for this many frames (DAT_00a3b84c = n — e.g. the boss body landing, 0x30). */
  shakeStart?: number;
  /** Start the shake only if none is running ("if (DAT_00a3b84c == 0) DAT_00a3b84c = n" — the boss body's steps). */
  shakeIfIdle?: number;
  /**
   * The second light set (event ops 0x14 / 0x15 / 0x16; FUN_004724a0 → light_setup_multi): on (DAT_00a11852), the
   * players' spot lights on (DAT_00a3b70e), its ambient (DAT_00a39694…, default 0.5), and the 16 light slots
   * (@00a10c24; 1 / 2 the players', 3… type 0x2b's).
   */
  /**
   * Models whose vertex UVs the exe rewrites in place (FUN_00458af0 / FUN_00458ce0: the opening car's glass): uv × (su,
   * sv) + (ou, ov), for every draw of the model.
   */
  modelUV?: Map<number, [number, number, number, number]>;
  /**
   * FUN_004084e0's wake: the water model's vertices within 10 of (x, z) raised to sin((10 − d) · 1638.4 Sega units) ·
   * 5.5 − 13.475 (kept: the exe writes the model data) while `on`.
   */
  waterWake?: { model: number; at: [number, number]; on: boolean };
  /** The run's statistics (core/stats.ts RunStats; Arcade keeps one across its chapters). */
  run?: import('./stats.ts').RunStats;
  /** The object being updated (the exe's current task, DAT_00a115a0 — FUN_004846d0 reads the attacker's flags). */
  updating?: unknown;
  light2On?: boolean;
  spotLightsOn?: boolean;
  light2Ambient?: [number, number, number];
  pointLights?: (import('@ttotd/formats').PointLight | undefined)[];
  /** The players' cursors at their last shot (DAT_00a143d0 / d4: x right, y up from the centre, 640×480 units). */
  cursors?: { x: number; y: number }[];
  /** FUN_00437100 with its material (DAT_00a3f320; 5 / 0x37 water) — core/frame.ts floorHitAt. */
  floorHit?(x: number, y: number, z: number): { y: number; material: number; normal?: [number, number, number] };
  /** FUN_0040fad0: the collision meshes' hit of segment a → b nearest b (point DAT_00a3f334/338/330, material DAT_00a3f320). */
  /** The hit nearest b; `owner` = the prop whose own mesh was hit (FUN_0040fc70: doors, gates). */
  segment?(a: [number, number, number], b: [number, number, number]): { point: [number, number, number]; material: number; normal?: [number, number, number]; owner?: { flags: number } } | undefined;
  /** A running challenge's readout (FUN_00496a80: time and remaining; then CLEAR / TIME OVER). */
  /**
   * The challenge's screen (FUN_00496a80 in states 0 / 1: the time left in frames, −1 none; "Rest" with the count when
   * the challenge has one; FUN_00497210 / FUN_004973a0 in 2 / 3: the result and its frame).
   */
  challengeHud?: { time: number; remaining: number; showRest?: boolean; result?: 'clear' | 'time over'; resultFrame?: number };
  /** The boss's life bar, 0–1 (DAT_00a3b7d0; FUN_00423ca0 shows it), undefined when there is none. */
  bossBar?: number;
  /** The life bar task's state for the HUD (objects/life-bar.ts, FUN_00423ae0). */
  lifeBar?: LifeBarView;
  /** A civilian's gift caption (objects/civilian-gift.ts, FUN_00467360). */
  giftCaption?: GiftCaptionView;
  /**
   * The boss's card (FUN_004b48d0 state 3 → FUN_004251d0(t, 0xb85, 0)), its frame 1…0xb3: the scene light fades
   * towards 0.4 for t < 30 and back for t > 150; the instruction scroll (four sprites from bossCardBase) shows in
   * between. Phase two's first run shows the second card (FUN_004b54f0 state 3: base 0xb89, "Zeal will attack…").
   */
  bossCard?: number;
  /** The scroll's first sprite: 0xb85 (phase one), 0xb89 (phase two). */
  bossCardBase?: number;
  /**
   * Phase two's sprite at (320, 180), centred (FUN_004b54f0): the "3, 2, 1" before each run (0xb90 − i / 60, alpha
   * 1 − (i % 60) / 60) and 0xb8d for the run's first 30 steps (alpha 1 − (i % 30) / 30).
   */
  bossCount?: { id: number; alpha: number };
  /**
   * DAT_005ea72c (undefined = −1): the player who typed a wrong key at the Stage 5 boss (word flag 0x200000,
   * FUN_004b3e50) — it goes for them at once; `mistypeSign`: its sprite 0xb84 at (320, 340) this frame (FUN_004b3e70).
   */
  mistyped?: number;
  mistypeSign?: boolean;
  /** Camera path `id` at time `t` (FUN_0040e8b0), for objects that drive the camera themselves (G's file). */
  sampleCamera?(id: number, t: number): { eye: number[]; target: number[] } | undefined;
  /** G's file's name plates (objects/boss-file.ts), for the screen layer. */
  bossFile?: import('../objects/boss-file.ts').BossFileView;
  /** The Stage 3 boss's shared state (objects/t45-boss3.ts: DAT_005f1a00 …). */
  boss3?: import('../objects/t45-boss3.ts').Boss3Shared;
  /** The Stage 3 boss's question line (FUN_004b1b60): its text and slide (−960 … 0, 8 a frame), drawn with panel 0x97b. */
  bossQuestion?: { text: string; slide: number };
  /** The Stage 3 boss's last form shows its scroll (four sprites from this base at ((i + 1) · 128, 334), FUN_00493d60). */
  bossScroll?: number;
  /** The staff roll after Stage 6 (objects/staff-roll.ts), while it runs. */
  staffRoll?: StaffRollState;
  /** A camera an object sets for itself (the boss's death: FUN_004b5f60 writes the eye / target directly). */
  cameraOverride?: { eye: [number, number, number]; target: [number, number, number]; player?: [number, number, number] };
  /** Sets the moving fight's path times (DAT_00a3960c / DAT_00a39610). */
  setFightTimes?: (from: number, to: number) => void;
  /** The default floor (event op 0x1A, DAT_00a3b80c). */
  defaultFloor?: number;
  /** DAT_00a3946f: this frame the fight camera rests on its default view with nothing registered, or is back. */
  fightCamAimed?: boolean;
  /** The fight camera is back on the path (DAT_00a3946d). */
  fightCamDone?: boolean;
  /** Add an object made by another object (a thrown item); it gets a word box if it is a word owner. */
  addObject?(obj: GameObject): void;
  /** Civilians still in play (DAT_00a3e7a8): +1 at set-up, −1 once at a 0x80000 segment or when removed. */
  civilians?: number;
  /** Player states (lives, grace — core/player.ts); index = player. */
  players?: PlayerStatus[];
  /** A civilian's line (op 0x1D → FUN_004239a0): the owner shows the dialogue. */
  say?(id: number): void;
  /** A civilian's route choice (op 0x19 → DAT_00a3b264): which block follows a branching one. */
  route?(n: number): void;
  /** The exe, for objects that read their scripts from it (civilians). */
  pe?: PeImage;
  /** spawn_record for objects that create others (a civilian's attackers): created, listed, given a word box. */
  spawn?(rec: SpawnRecord, parent?: GameObject): GameObject | undefined;
  /** Start loading these models now (a character's, when it appears) so none pops in a frame late (web: loadModel). */
  prefetchModels?(ids: number[]): void;
  /** DAT_00839c90 (event op 0x66): word boxes on scenery owners (breakable boxes) may show. */
  sceneryWords?: number;
  /** The event block (DAT_00a11874). */
  block?: number;
  /** DAT_00a11850: the script-change counter (placed props' lifetime). */
  scene?: number;
  /** FUN_0040ff10: a sphere pushed out of the area's collision meshes (direction, depth), or undefined. */
  pushOut?(c: [number, number, number], r: number): { dir: [number, number, number]; depth: number } | undefined;
  /** A model's bounding sphere (model space), for the shot's body-part test; undefined while not loaded. */
  modelBounds?(id: number): { center: [number, number, number]; radius: number } | undefined;
  /** A model's data (vertex records — the chain rig's seams, core/chain-rig.ts); undefined while not loaded. */
  polModel?(id: number): import('@ttotd/formats').PolModel | undefined;
  /** Word box slots free (DAT_00a3b280's empty entries, FUN_0041ac10; 14 in all). */
  freeBoxSlots?(): number;
  /** DAT_00a3b280's owners (FUN_004ab710 walks them). */
  boxOwners?(): object[];
  /** FUN_00496850(0): the owner of player 1's targeted box, undefined with none. */
  targetOwner?(): object | undefined;
  /** DAT_00a1450e (player 1): a wrong key on the target since it was last read (FUN_004b32f0 sets it). */
  missFlag?: boolean;
  /** DAT_00a1450e + 0x208: player 2's. */
  missFlag2?: boolean;
  /** DAT_009e63a0: both players have played (FUN_004842d0 with DAT_00a3b840 = 2) — the two-player results. */
  bothPlayed?: boolean;
  /** DAT_00a1441c (player 1, +0x5c): zeroed at a drill's start; Accuracy 2 counts its riders in it. */
  drillCount?: number;
  /** DAT_00839558: the riders killed (Drill mode, FUN_004416a0). */
  drillKills?: number;
  /** FUN_004adaa0: the bonus gauge's next threshold set to this (DAT_00839580), taken by the typing HUD. */
  gaugeThreshold?: number;
  /** DAT_00a11920: the last type-0x13 sub-8 model (a raft / Stage 3's boat) — the frame type-0x18 zombies ride in. */
  rideFrame?: { dead?: boolean; flags?: number; frame: { pos: [number, number, number]; angles: [number, number, number] } };
  /** Reflex 3's coin: its frames in the air (FUN_004a9880 puts them on the drill's clock). */
  coinAir?: number;
  /** DAT_00a11130: a drill failed — 1 (a hit, a zombie left, the coin down), 2 (Peek-a-boo: a citizen typed). */
  drillFail?: number;
  /** The spawn record at an event-data address (FUN_00420050's argument). */
  recordAt?(ptr: number): SpawnRecord | undefined;
  /** A 32-bit word of the event data at an address. */
  eventWord?(ptr: number): number | undefined;
  /** Last frame's push registrations (core/push.ts, FUN_0040f8c0's list for FUN_00410230). */
  pushList?: import('./push.ts').PushEntry[];
  /** Shots fired by correct letters this frame (core/shot.ts), resolved after the next frame's objects. */
  shots?: { player: number; x: number; y: number }[];
  /** DAT_00a3b84c: the frames of screen shake left (core/frame.ts stepShake), as objects read it. */
  shake?: number;
  /** Item state (objects/items.ts): DAT_00a3bac0 flags, DAT_00a3bac4 timer, DAT_00a3bac8 saved rank, counters. */
  items?: ItemState;
  /** DAT_00a3e5c8 in Original mode: the coins' unlocks (objects/item-slots.ts). */
  itemUnlocks?: number;
  /** FUN_004ae560: both light sets' colour is k · color + (1 − k) · their own while a slot item shows. */
  itemLight?: { color: [number, number, number]; k: number };
}

/** What released items left behind (FUN_00454b50) and the per-item counters (DAT_00a39560). */
export interface ItemState {
  /** DAT_00a3bac0: 2 big heads, 4 / 8 special word lists, 0x10 / 0x20 / 0x40 / 0x80 other effects, 0x100 list used. */
  flags: number;
  /** DAT_00a3bac4: fights left before a temporary rank change ends (FUN_0040b2d0). */
  timer: number;
  /** DAT_00a3bac8: the rank before the last item. */
  savedRank: number;
  /** DAT_00a39560[item]: boxes left to break before the item comes out. */
  counts: Int8Array;
  /** DAT_00a145b4 (+ p·0x208): the four slots of collected pieces (items 0x11–0x15; 0 empty) — objects/item-slots.ts. */
  collected: number[];
  /** DAT_00a3bad0: the slot items running (0x400 any key, 0x800 all words, 0x2000 no hits); DAT_00a3bad8 frames left. */
  used: number;
  usedLeft: number;
}

export interface GameObject {
  /** One frame of the object's task. */
  update(w: World): void;
  /**
   * Drawn under the second light set while it is on (DAT_00a11852): objects with +0x38 & 8 (zombies with record flag
   * 0x20, civilians spawned while it was on) and draws that pick FUN_004883c0 (props 4 / 12 / 34 / 51 / 73, doors).
   */
  secondLight?: boolean;
  /** What to draw this frame. */
  draw(w: World): DrawItem[];
  /** Set when the task ends (FUN_004bec90). */
  dead?: boolean;
}

/** Builds an object from its spawn record (the exe's task table entry for the record's type). */
export type ObjectFactory = (spawn: SpawnRecord, w: World) => GameObject;
