# TTOTD web

A browser reimplementation of *The Typing of the Dead* (English PC v1.0, `Tod_e.exe`) in TypeScript and WebGL 2.
It is not a remake or a look-alike: the game's logic is ported routine by routine from the original executable, and
everything it shows or plays — models, motions, textures, stage scripts, camera paths, word lists, sounds — is
decoded at run time from **your own copy** of the game. No game data is in this repository.

This is an unofficial fan project, not affiliated with or endorsed by SEGA or Smilebit.

- [How the rewrite works](#how-the-rewrite-works)
- [Network play](#network-play)
- [Development](#development)
- [Project layout](#project-layout)
- [Status](#status)

Further reading: [goal.md](goal.md) (the plan), [docs/progress.md](docs/progress.md) (what has been done),
[re/notes/overview.md](re/notes/overview.md) (the reverse-engineering findings), `docs/*-doubts.md` (what is uncertain).

---

## How the rewrite works

### Bring your own data

The page asks for the game folder (the one holding `Tod_e.exe`) through the File System Access API, or a plain file
picker where that is missing; Chrome / Edge remember it between visits. Files are read in the browser and never
uploaded. Nothing derived from the game is committed — `.gitignore` blocks the data formats, the Ghidra project and
the decompiler output — and the code reads every table it needs from the exe *while running* (`pe.u32(0x005a2a4c)`)
instead of copying values into the source.

### Reverse engineering

The exe is analysed with Ghidra (headless, scripts in `re/scripts/`): `ExportAll.java` writes the whole decompilation
to `re/out/decompiled.c` (git-ignored), `DecompileAt.java` / `DisasmAt.java` give single functions and raw
disassembly where the decompiler hides values (`__ftol`, byte writes through registers), and `peek.py` reads typed
values at virtual addresses. Findings go into `re/notes/`.

The PC version is a port of the Dreamcast game, and it shows: the stage scripts in `evt/*.bin` still hold Dreamcast
RAM pointers, rebased at load (`formats/events.ts`), and many structures keep their console layouts.

Every ported routine names the exe function and data it comes from (`FUN_00444e90`, `DAT_00a39540`, `@004dd5e4`), so
any behaviour can be checked against the original. Doubts and deliberate gaps are written next to the code and in the
`docs/*-doubts.md` lists.

### Faithful, not approximate

The aim is the same game given the same inputs:

- **Numbers.** The exe works in 32-bit floats; the port rounds with `Math.fround` where the exe stores a float, and
  keeps its conventions — 16-bit angles (0 – 0xFFFF), the matrix stack's pre-multiplication, its `atan2` / Euler order
  (`anglesXZY` is ported from the disassembly).
- **Randomness.** The C runtime's `rand()` (`core/rand.ts`: `seed · 214013 + 2531011`), called in the same order as
  the exe calls it.
- **Time.** A fixed 60 steps a second; every timer, ease and countdown counts frames as the original does.
- **Tables.** Speeds, word lists, rank tables, attack timers, layouts and so on come straight from the exe.

### The frame

The exe runs a list of *tasks* each frame; the port keeps that shape. `engine/core/frame.ts` (`FrameStepper.step`)
is one game frame:

1. the **event script** advances (`formats/evtplayer.ts`) — the stage's own program: camera paths and cuts, spawns,
   waits for enemies, lights and fog, dialogue, routes, word set-ups (117 opcodes, decoded from the exe's handler
   table);
2. the **camera** follows its path or the fight's rules (`core/fightcam.ts`);
3. every **object** updates (`GameObject.update`) — zombies, bosses, civilians, props, effects, HUD pieces;
4. last frame's **shots** are resolved against what registered this frame (`core/shot.ts`);
5. the **word boxes** take the keys (`objects/wordbox.ts`);
6. the **players** tick: rank, grace time, continues (`core/player.ts`).

`World` (`core/object.ts`) gathers what the exe keeps in globals. Spawned objects are created by record type through
`engine/registry.ts`; the object files are named after that type (`t30-zombie.ts` is type 0x30, `t2d-boss6.ts` 0x2d).

### Characters, typing, two players

- **Characters**: skeletons from the exe's tables, motions from `mot/`, skinned models from `pol/`, posed by
  `core/rig.ts` with the exe's blending, node hooks and model overrides.
- **Typing**: `core/words.ts` picks words by the game's rank and the stage's word files (`word/`); a `WordBox` per
  enemy follows its anchor, takes targets and keys with the English matcher, and scores the finished word (the A–E
  rank, PERFECT, the gauge).
- **Two players**: each has their own key slot, target, typing buffer, lives and HUD side; enemies and bosses choose
  their victims as the exe does (`core/two-players.ts`, `re/notes/two-players.md`).

### Drawing

- **3D**: a WebGL 2 renderer (`web/src/gl/renderer.ts`) reproducing the exe's Direct3D 7 fixed-function setup —
  per-vertex lighting from its light sets, linear fog, render groups, alpha states. The word boxes, letters and HUD are
  3D models too, drawn in view space after the scene.
- **2D**: a canvas layer for the exe's sprites and screen layouts (`formats/layout.ts`): title, menus, lives, results,
  books, the network screen.

### Sound

The exe's sound requests (`FUN_00495660`: an id encoding bank, channel and flags) are resolved against its sound
tables (`formats/sound.ts`) and played on Web Audio from the WAVs in `sound/`.

---

## Network play

The exe's network mode (DirectPlay 6) is a host and a joiner playing Arcade together, each PC running the whole game
and the two exchanging only their inputs every frame. The port keeps that design and carries it over WebRTC
(`web/src/net.ts`, `web/src/net-lobby.ts`):

- **Connecting**: [PeerJS](https://peerjs.com)'s public broker introduces the two browsers ("Create session" shows a
  code and an invitation link, "Join session" takes it); after that, data goes between the browsers directly — or
  through PeerJS's TURN relay when the networks block a direct path. There is no server of our own.
- **Lockstep**: each frame a side sends its key and Enter for a frame a few steps ahead and plays a frame only once it
  has both players' inputs for it. Both copies start each game from the same state and the same random seed, so the
  same inputs give the same game; nothing else crosses.
- **Adaptive delay**: pings measure the round trip; at each new game the host picks the smallest delay that covers it
  (2 frames on a LAN, 3–5 over the internet) and announces it. `?netdelay=N` fixes it for testing.
- **Instant feedback**: your own keys are replayed on the word boxes at once (letters, target, gunshot) while the game
  itself waits out the delay — drawing and sound only, never the shared state.
- **Keeping in step**: the host's settings replace the joiner's for the session; the records that decide play (the
  stages' histories and top 10s) are a fresh, shared set per session; a checksum every 2 seconds reports a drift.
  Simulation is deterministic within one browser engine; across engines (Safari vs Chrome) `Math.sin` & co. may
  differ in the last bit — rarely, but possibly enough to part the two games.

---

## Development

```sh
npm install
npm run dev                              # Vite dev server: open the URL, "Open game folder…", pick the folder
npm test                                 # unit tests (synthetic data only)
TTOTD_DIR=~/Downloads/TTOTD npm test     # also the tests that run on your own install
npm run typecheck
npm run build                            # a static build in packages/web/dist
```

`TTOTD_DIR=… npm run dev` serves your game folder to the dev server, so `?dev` pages load without the picker (dev
server only — never part of a build).

### Test harness

`packages/engine/test/scene.ts` (`loadScene`) runs a real stage headless — the event script, camera, objects, word
boxes — on your install, frame by frame, with keys typed by the test. Most behaviour tests use it. `tools/cdp.mjs`
drives a headless Chrome for screenshots and probes (`node tools/cdp.mjs "<url>" wait:ms key:X shot:file eval:js`;
`CDP_PORT` lets two run side by side, e.g. for network tests).

### Address options

| Option | |
|---|---|
| `?dev` | developer mode (the tools pages, debug line, the `?play=` shortcuts below) |
| `?dev&play=game&stage=S&block=B` | a stage, from a block |
| `?dev&play=arcade` / `modes` / `options` / `rankings` / `tutorial` / `lessons` / `drill` / `boss` / `ending` / `demo` | a mode or screen directly |
| `?dev&play=net` | the network screen |
| `?join=CODE` | join a network session straight away |
| `?data_url=URL` | load the game from a zip at URL (your own copy) into OPFS so the folder need not be picked; cached after the first visit |
| `?kbd=on` | force the mobile keyboard mode (automatic on a touch device in portrait, e.g. iPhone): the device's own keyboard for typing, plus a nav strip for arrows / Esc / Enter |
| `?p2=bot` | player 2 typed by a bot (two-player play on one machine) |
| `?fps=on` | pictures and game steps a second; in network play the delay and round trip |
| `?hq=on` | smoother textures: mipmaps + anisotropic filtering (off by default keeps the exact original look) |
| `?netdelay=N` | (host) a fixed network input delay of N frames |

---

## Project layout

```
packages/
  formats/   the original files: the exe (pe.ts), models (pol.ts), textures (pvr.ts, texsets.ts), skeletons and
             motions (character.ts), event scripts and their interpreter (events.ts, evtplayer.ts), cameras,
             collision, sound tables, word lists, screen layouts …
  engine/    the game: core/ (frame, world, players, words, rigs, shots, camera), objects/ (every ported task:
             enemies, bosses, props, effects, HUD, screens), registry.ts; test/ (harness and tests)
  web/       the browser: game.ts (screens and flow), gl/ (WebGL 2 renderer), sound.ts, net.ts / net-lobby.ts,
             tools pages (models, textures, characters, props, words, stages, events)
re/
  notes/     reverse-engineering findings
  scripts/   Ghidra headless scripts, peek.py
docs/        progress, per-stage doubts and checks
tools/       cdp.mjs (headless Chrome), scenery-check.mjs (holes at the sides of a wide picture), audits, unpack
```

---

## Status

All six chapters, the bosses and the ending play; Arcade, Original, Tutorial, Drill, Boss, Rankings, Options and the
two-player network mode are ported. Known gaps include the final evaluation for player 2, the Options' display
adjustment, the game-over screen (screen 7) and a few presentation details — see the `docs/*-doubts.md` lists and
[docs/progress.md](docs/progress.md).
