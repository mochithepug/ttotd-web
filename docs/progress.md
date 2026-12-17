# Progress log

What was built in each milestone, how it was verified, and what we learned on the way.
Plan and checklist: [goal.md](../goal.md). Reverse-engineering findings: [re/notes/overview.md](../re/notes/overview.md).

## How to resume

```sh
npm install
npm run dev                                   # http://localhost:5173 → "Open game folder…" → ~/Downloads/TTOTD
TTOTD_DIR=~/Downloads/TTOTD npm run dev       # dev only: http://localhost:5173/?dev loads the folder without the picker
TTOTD_DIR=~/Downloads/TTOTD npm test          # unit tests + checks against your own install
npm run typecheck
node --experimental-strip-types tools/unpack.ts ~/Downloads/TTOTD [--out dumps]   # classify/unpack pol+tex
```

Reverse engineering (Ghidra 12.2 via `brew install ghidra`): see [re/README.md](../re/README.md).
`re/scripts/headless.sh` forces Ghidra's own JDK 25 because `jenv` (JENV_FORCEJAVAHOME) otherwise
forces Java 11 onto every Java process.

Not in git (gitignored, regenerable): `re/ghidra-project/`, `re/out/` (decompiled exe), `dumps/`
(unpacked game files), `node_modules/`. No game data is ever committed.

## Project layout

| Path | What |
|---|---|
| `packages/formats/src` | Pure decoders, runnable in browser and Node: `wav.ts`, `lz.ts`, `container.ts`, `pe.ts`, `pvr.ts`, `texsets.ts` |
| `packages/formats/test` | Unit tests (synthetic data) + real-data tests (skipped unless `TTOTD_DIR` is set) |
| `packages/web` | Browser app: folder ingest, Files tab, Textures tab |
| `tools/` | Node CLIs (`unpack.ts`) |
| `re/` | Notes, symbol map, Ghidra scripts (`ExportAll.java`, `ApplySymbols.java`), `peek.py` |

Conventions: TypeScript with `erasableSyntaxOnly` (no enums / parameter properties) so every file runs
directly under `node --experimental-strip-types`; imports use `.ts` extensions.

---

## M0 — Skeleton + asset ingest ✅ (2026-11-22)

**Delivered:** npm workspace (Vite 8, TypeScript 7, Vitest 5); page with folder picker, install check
(exe SHA-256 + expected file counts per folder), file browser with WAV playback and hex peek.

**Files:** `packages/web/src/ingest/gamefs.ts` (case-insensitive read-only view of the picked folder),
`ingest/inventory.ts` (expected counts, exe hash `15a333df…3fbdf`), `audio.ts`, `main.ts`;
`packages/formats/src/wav.ts`.

**Verified:** all 1314 WAVs are 16-bit PCM (test); install check passes on the real copy (test);
user confirmed picker, report, playback in Chrome.

**Issues fixed:**
- Root `npm run dev -- --port …` passed the port as Vite's root → scripts now call `vite packages/web` directly.
- "Reopen folder" did nothing after reload: Chrome only shows the permission prompt while the click is
  fresh, and the handler awaited `queryPermission` first. Now `requestPermission` is called immediately
  in the click; auto-reopens when permission is already held; errors are shown. User confirmed.

## M1 — Exe reconnaissance ✅ (2026-11-22)

**Delivered:** Ghidra project + export (2331 functions, all decompiled), `re/notes/overview.md`,
`re/symbols.tsv`, `re/scripts/*`.

**Key findings:** fixed 60 Hz (16.667 ms, ≤ 4 frame skip); MSVC `rand()`; per-folder loaders; evt pointer
rebasing (`0x0CE8xxxx + 0xF3B30C00`); word lists XOR 0x41; save data hidden in 4 data files with
timestamps copied from `pol/zstin.bin`; the PC build is a port of the Dreamcast/NAOMI code.

**Verified:** every checkable claim is a test in `packages/formats/test/notes.test.ts` (exe constants and
code bytes, path and save tables, word XOR, size limits, evt pointer targets). The evt check first failed
for `comevtbl` — investigation showed its pointers target itself or exactly the stage-table base
0x009E6600, which strengthened the finding; notes corrected. User confirmed the Windows install is the
same file set as `~/Downloads/TTOTD`.

**Still open:** loader for raw stage pol/tex; what enables the fixed RNG seed; `myth.acm`; collision load
address (marked unverified); settings INI.

## M2 — Decompressor ✅ (2026-11-22)

**Delivered:** `packages/formats/src/lz.ts` (port of `lz_decompress` @0044fe20), `container.ts`
(storage classification), `tools/unpack.ts`.

**Verified:** all 695 LZ files decompress to exactly their declared size with zero trailing bytes;
all 911 pol/tex files classified: pol 257 lz / 98 raw / 3 save; tex 438 lz / 87 raw / 1 save / 3 bmp /
24 stub. First run "failed" 216 files → they were raw sector-aligned stage files, save files, BMPs and
empty stubs, not decompressor bugs.

## M3 — Texture viewer ✅ (2026-11-22)

**Delivered:** `packages/formats/src/pvr.ts` (PVR decoding as `tex_upload` @004bf400 does it),
`texsets.ts` (texture-set descriptors and palettes read from the exe, palette-bank jump-table port),
`pe.ts` additions; Textures tab in the web app (set list with filter, ↑/↓ navigation, zoom,
transparency, upright toggle).

**Verified:** 548 sets / 11 913 textures, all decode (test); unit tests for twiddle, rect-twiddle, VQ,
4-bit palette and colour expansion; visual check of `common`, `scr_common`, `st1_01`, `scr_jimaku`
contact sheets; user confirmed textures look good.

**Findings:**
- Texture files contain only texel data; descriptors and the 59 palettes are in the exe.
- Layouts used: twiddled, VQ, 4-bit palette, linear, rectangular twiddled; no mipmaps.
- The palette-bank switch was partly garbled by the decompiler (case 0x1FD); ported from the
  disassembly instead, and driven by the exe's own jump table.
- Quirk: tall 4-bit textures (h > 2w) are read past their data by the exe — 252 textures, nearly all
  `scr_jimaku*` (Japanese subtitle images). Replicated and flagged ⚠ in the viewer.
- All textures are stored bottom-up; the game's UVs count from the bottom. The renderer must upload
  rows unchanged and use the original UVs; the viewer flips for display only.

**Issue fixed:** Node's type stripping rejected `const enum` and constructor parameter properties →
removed and `erasableSyntaxOnly` turned on.

## M4 — Static model viewer ✅ (2026-11-22)

**Delivered:** `packages/formats/src/pol.ts` (model table + model/mesh/primitive parser with reference
resolution), `renderstate.ts` (PVR words → D3D render state, tables from the exe);
`packages/web/src/gl/mat.ts` (D3D-style matrices), `gl/renderer.ts` (WebGL2 emulation of the D3D7
fixed-function setup: modulate, alpha test, blend factors, depth funcs, culling, wrap/mirror/clamp,
opaque-then-translucent passes); Models tab (file list, model list, orbit camera, texture-set picker,
all-models / lighting / culling toggles). Dev-only data endpoint in `packages/web/vite.config.ts`.

**Verified:** all 355 model files / 10 022 models parse with every mesh's size field matching exactly
(test); texture indices of all 43 563 textured meshes fall inside their same-named set; render-state
tables match the exe (test); unit tests for the parser and state mapping; headless-Chrome screenshots
of Stage 1 (`st1_01`, upright tower, arched windows, solid walls), a zombie (`zsass`) and James's head
(`player1` #1) look correct. User confirmed the viewer renders models well.

**Findings:** see re/notes/overview.md "Models". Notably: the texture index is local to the same-named
tex set; 23 pol files have empty tex sets and borrow another set (viewer guesses by name prefix).

**Q&A worth keeping:** heads "missing" in the all-models view are expected — every part is stored
around its own joint, so without the skeleton the head sits inside the torso (player1 head y −0.79..1.65,
torso y 0..5.03). Culling = skip triangles seen from their back side (decided per triangle per frame by
on-screen winding); a street seen from below disappears because only its top was modelled.

**Known limits (by design, later milestones):** lighting is an approximation (exact lights/fog later);
character parts are unassembled until the skeleton (M5); flat shading drawn smooth.

## M5 — Skeletons & animation ✅ (2026-11-22)

**Delivered:** `re/scripts/FindFunctions.java` + `DecompileAt.java`; `packages/formats/src/character.ts`
(86 character skeletons from the exe, global model-id → file/model lookup, motion table, `Motion`
sampling with the exe's half-frame rules, `poseCharacter`), `d3dmath.ts` (moved from web + the exe's
matrix-stack ops); web: shared `assets.ts` cache, `gl/orbit.ts`, **Characters** tab (character list,
motions that fit its joint count, play/pause, frame slider, speed, step with ←/→, in-place toggle).

**Verified:** all 1 116 motion headers equal `floor((F−1)/2)+2` (test); every drawable node of all 86
skeletons resolves to an existing model (test); every frame of James's 14 motions poses with finite
matrices (test); rotation/translate ops checked line-by-line against the decompiled exe; screenshots:
James (front/back, keyboard, backpack), zombie `zsass` with `assb.bin` (twin blades, seamless).
User confirmed the characters look good.

**Q&A worth keeping:** the box on James's back is identified as a Dreamcast from the game's own
textures (player1 tex #33 round disc lid, #38 four controller ports); the yellow cylinder beside it
(#28–30) looks like a battery. Lesson: keep "the data shows" separate from "I recognise".

**Findings:** function coverage fix (56 % → 92 %); motion/skeleton formats; prop skeletons are separate
(M7). See re/notes/overview.md "Characters & motions".

**Known limits:** the viewer can't know which motions belong to which character (game logic decides);
wrong pairings may show gaps. Head/face variants and motion cross-fades not applied yet.

## M6 — Font & word lists ✅ (2026-11-22)

**Delivered:** `packages/formats/src/words.ts` (word-list decoder, charset ↔ SJIS, exe letter metrics,
letter model lookup, exact `layoutWordLine`), `font.ts` (font.bin glyphs + the exe's character
textures), `d3dmath.orthoOffCenterLH`; renderer colour override; palette-bank rule fix
(`paletteBankFor(..., loadedForModels)`); **Words** tab (488 lists, search across all words, preview with
the game's letter models: yellow word line, white player line with a "typed" slider, size; Japanese font
browser). `gameplay/` (user's reference screenshots) added to .gitignore.

**Verified:** 488 lists / 14 061 words decode; every word's codes equal its text in the game charset;
every character has a letter model (space excepted, by design); font has 7 807 reachable glyphs; width
tables spot-checked (tests). Pixel comparison with the user's 640×480 boss screenshot: IoU 0.80 / 0.85 at
one consistent size (23.75 px). Words tab renders "Ping-pong" (8 typed) and "Sweet pea" (7 typed) like
the user's screenshots. User confirmed all four checks (word previews, other lists, Japanese font, letter atlas).

**Findings:** on-screen letters are textured quad models, not font.bin; font.bin is the Japanese system
font; palette bank 0 for model textures (M3 correction). User keyboard: US.

**Known limits:** box frame is a placeholder; line spacing (34 px) is measured, not yet from code — both
come with the typing milestone (M8).

## M7 — Stage 1 fly-through ✅

### 7a — Stage geometry ✅ (2026-11-22)
**Delivered:** renderer batches each mesh's primitives per cull mode into one triangle list (same strip
winding; render identical to within scattered single pixels); `gl/fly.ts` free-fly camera; **Stage** tab
(stage selector, per-file checkboxes + select-all toggle, `?off=` URL option).
**Findings:** load request queue (`load_request_model` raw per-model reads for stage files vs
`load_request_file` LZ whole files); Stage 1 = 11 world-space files meeting seamlessly + backdrop
(`st1_1/1b`, several concentric wall rings — likely variants chosen at runtime).
**Verified:** screenshots of the assembled town; user checked the Stage tab and the select-all toggle.

### 7b — Camera path ✅ (2026-11-22)
**Delivered:** `packages/formats/src/camera.ts` (camera slots, `CameraFile` with the exe's curve
evaluator, `lookAngles`, `cameraView`, `cameraProjection`, `D3D_VIEW_FLIP`, `gameLookAt`); Stage tab
**camera: game path** mode (path list, play/pause, time slider, speed, chain to next path, 4:3 letterbox,
exact game projection).
**Verified:** every camera curve passes through its keys; for all 23 Stage 1 paths the target is dead
ahead after the z-flip (tests); screenshots of path 0 (aerial start) and path 2 (street level).
**Findings / fixes:** fixed z-flip view matrix; corrected cull mapping and un-mirrored all viewers
(M4–M6 views were mirror images); control directions adjusted to the un-mirrored view.
**Route structure:** paths form a graph — `pathContinuations` links each path to those starting where it
ends. Stage 1: branches at 7, 10, 13; Stage 2: 66 paths, branches at 6, 8, 9, 19, 38 and 30 standalone
event shots. Playback "follow route" continues along continuity (first option at a branch) and stops at
the end of a run; the real sequence comes from the event script (M9). User: camera looks good.
**Assumption to confirm:** 1 path time unit = 1/60 s.

### 7c — Lighting & fog (2026-11-22) ✅ verified by user 2026-11-23
**Delivered:** `scenelight.ts` (scene inputs → D3D7 state exactly as `light_setup_single` / `fog_set`);
renderer: D3D7 fixed-function lighting equation, flat shading with D3D's first vertex, linear table fog;
Stage tab "Scene light & fog" panel (game inputs, exe reset values); viewers light from the camera using the
same formula.
**Verified:** constants match the exe; light direction equals the exe's matrix-stack sequence; fog range
doubling/ordering (tests). Screenshot of path 2 with the game's lighting.
**Open:** each scene's actual light/fog values are set by event commands → M9 (the panel lets you explore
until then).

### 7d — Moving objects (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** `prop.ts` (30 prop skeletons, prop motion layout, playback modes 0/1/2 as
`prop_joint_transform`, the game's type→motion pairings); Props tab (list of props, fitting motions with
★ game pairing, 60 Hz playback, frame slider).
**Verified:** a test checks that every game pairing fits the decoded layout exactly; frame-0 contact sheet of
all 30 props shows intact objects (barrels, gates, panes, chairs, pots, door); glass and door debris
animate apart.
**Traced:** cars are code-built (body + spinning wheels) and event-driven, so placing them is M9.
**Open:** mode-2 big-turn matrix blend (approximated); #16 frame range; #29 has no motion; four
pairings not yet seen in code. Props and cars appear in the Stage view with M9 (their owners place them).

## M9 — Event scripts (in progress)

### 9a — Decode the event script (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** `events.ts` (block table, scripts, command lengths for all 117 opcodes, the exe's next-block
rules); Events tab (stage select, blocks with their next-block rule, every script's commands with names
and notes: dialogue text, skippable scenes, waits in seconds, mode branches).
**Verified:** all 458 scripts in the six stage files decode cleanly (tests); stage n ↔ rule table n − 1
(block counts match); Stage 1: five skippable scenes, the first spoken line after the opening scene is
dialogue 1, as in the user's video notes.
**Next (9b):** name the remaining commands (camera path changes, title card, light/fog, spawns, sounds).

### 9a+ — Event script player (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** `evtplayer.ts` (runs a block frame by frame as the exe: camera queue and camera time, the
three wait kinds with the exe's yield rule, say(), skippable, light & fog set/fade/direction, block order);
Stage tab camera mode **event script**: camera follows the script's paths, subtitles, blinking skip sign
(scr_common texture 23 at (384, 18)), the script's light & fog, and a live log of every triggered action.
**Verified:** test — block 0 plays path 48 → path 49 (line 1 at camera time 6) → lines 2–3 → path 50 ×3 with
lines 4–6 → first fight; matches the user's video notes. Screenshots of the fly-over (skip sign), line 1 and
line 2.
**Not yet:** title card; fights (held for a chosen time); characters, enemies and props in scenes; sounds;
camera modes 0x10/0x11/0x12/0x14/0x60 details.
**Follow-ups (user):** skip sign blinks and shows only in cut scenes; cut-scene letterbox bars (60 px,
provisional); block dropdown follows playback; `[hidden]` always hides (toolbars' display rules overrode it).

### 9b — Spawn records as markers (2026-11-23) ✅ committed ecff3b0
**Delivered:** spawn records for ops 0x09 / 0x03 (one player) / 0x07 (two players) / 0x0A; record +0x22 =
hit points (characters) and +0x24 = skeleton index (both traced in the exe); markers + labels
(`t30 znsam2 hp100`) in the Stage view's event playback.
**Tried and reverted (user):** drawing the characters at their spawn points — without the game logic they
float (some spawn in mid-air and leap down: behaviour 26) or face the wrong way (the unanimated pose), so
markers only until the logic is ported. Findings (start motion 0x3f5, facing, behaviours, placed-object
kinds) are in re/notes/overview.md.

## M10 — Stage 1 playable (in progress)

### 10a — Game screen (2026-11-23)
**Delivered:** ▶ PLAY button (header, once the game folder is open) → full-window game screen
(`packages/web/src/game.ts`): Stage 1 from block 0 at a fixed 60 Hz, 640×480 picture scaled to the window,
event-script camera, subtitles, light & fog, blinking skip sign, letterbox; **Enter skips a scene** as the exe
does (`EventPlayer.skip()`); Esc quits back to the tools. Fights are held 3 s ("Fight — not ported yet").
`?dev&play=game` starts it directly.
**Verified:** test — Enter during the opening fly-over reaches the scene's end within 2 frames, no subtitle;
headless Chrome screenshots: fly-over with the skip sign, Enter → next scene ("We're meeting G over there."),
Esc → back to the tools.
**Next:** 10b enemies in the fights.

### 10a+ — The opening car (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** event op 0x0B decoded as a spawn (it creates the car, the players, more zombies); object
paths (`cam/op_stN.bin`, same format as camera paths, 6 channels) with `CameraFile.objectSample` and the
exe's path lengths; new **`packages/engine`** (ported game logic) with the players' car (type 0x26, variant 1:
follows object paths 0x11f/0x120 by the camera path, parks and opens its doors on path 50, wheels, steering
wheel, dust) and the chapter title card's timing (type 0x60 — corrected: it is the title card, not "HUD on");
the PLAY screen draws the car (models by global id).
**Verified:** tests — every object-path curve passes through its keys; the car drives on paths 48–49, hides
for the title card's 0xB4 frames, parks at (−64, 0, 137.5) with the door open on path 50; headless screenshots
of path 49 (car driving away from the camera) and path 50 (parked, left door open).
**Not yet:** the daemon on the rooftop and flying over the car (type 0x22, traced — see notes; first
misnamed "James and Gary"); title card graphics.
**Fix (user: the car only appeared near the end of path 1):** the script holds path 49 with event op 0x45 248
(`FUN_0044f7f0`: wait until flag byte DAT_00a396c0[N] is set); 248 = DAT_00a397b8, which the title card sets
when it ends. The player now implements 0x45 and the title card sets the flag (game screen and Stage view), so
the scene fades to black for the 3 s card and path 49 starts afterwards with the car beside the camera
(test + screenshots).

### 10b (part 1) — Character rig, the daemon, the first zombies (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** `packages/engine` reorganised (core/, objects/tNN-*.ts, registry.ts); the **character rig** = the
exe's object motion system (motion state, half frames, blended switches with the swing/twist rotation blend,
root motion, per-node draw); the **daemon** (type 0x22: rooftop, motion cues, wings on the body's joint 1,
talking mouth, eyes, flies off, removed at path 50 time 400); the **zombie** type 0x30 with behaviours 18 (wait
with an idle motion) and 26 (leap down); spawn records carry their parameter bytes (`tail`); the PLAY screen runs
every ported object from the registry and loads models and motions on demand; one-/two-player spawn lists fixed.
**Verified:** tests (scene runner on real data) — the daemon's timeline (rooftop, 0x448, 1092, path 49 with
1103, 1099, gone), the first wave = three znsam2 with motions 1052/1053/1064, feet on the ground; the blend
starts at A and ends at B; screenshots: daemon on the rooftop, landing on the car ("What!?"), at the fence
("You're next."), on the church roof; the first fight with its three zombies.
**Open:** zombie behaviour 1 (attack) and others; head turning to the player; the jump leap lands too low until
stage collision is ported; voices.

### 10f (title card part) — Chapter title graphics (2026-11-23) ✅ verified by user 2026-11-23 (title card and bellies)
**Delivered:** the title card's animation (`FUN_004241b0`) ported into `TitleCard.layers`; the PLAY screen draws
the layers (scr_chapter_st1 textures, centred sprites) on a 2D overlay. **Verified:** screenshots during the
card ("The First Chapter" / "A Prelude", zoom and drip phases). **Fixed (user: zombie belly see-through):** characters' **skin pieces** were not drawn — ported (exe tables
@0055ac90 / @0051916c / @00519a78, vertices moved by joint · reference⁻¹ each frame) in PLAY and the Characters
tab; tests: znsam2's belly piece, all 2 238 slot offsets land on model vertices; screenshots: bellies closed.

### 10f (sky part) — Sky and stage areas (2026-11-23) ✅ verified by user 2026-11-23
**Delivered (user: skydome missing):** the stage is drawn by area from the exe's tables (event op 0x29) instead of
drawing every st file — st1_1/st1_1b are libraries whose fogged sky variants had covered the sky; the sky task
(ops 0x1b/0x1c) draws the dome and cloud layer around the camera, turning, upside down for the fly-over;
nothing is drawn behind the title card. Debug `?dev&play=game&at=N` freezes PLAY at frame N for exact screenshots.
**Verified:** tests (13 areas, area 1 = st1_01 + st1_01b, sky rows 4/5, the player's area/sky after block 0);
screenshots: dusk sky over the first fight; the fly-over's wet road reflecting the upside-down sky (ray-cast
confirmed the patch is st1_01's translucent mesh 284, not a hole).
**Follow-up (user: street reflection differs from the original):** the game screen now draws like the exe —
every opaque mesh first, then all translucent meshes, models sorted far to near. The mirrored street (st1_01b)
now shows through the puddles: upside-down bridge, railing and lamp, as in the user's screenshot (frame 40).
**Follow-up (user: title card background not black; letterbox should slide out):** the frame is cleared to
black like the exe (found the D3DX clear colour, set once to 0,0,0) instead of the fog colour — the title card is
now on black; the letterbox bars slide out (and in) over 20 frames — provisional, the exe's bar code is still not
found (searched paths listed in the notes). Screenshots: frames 225 (bars in), 240 (sliding out), 330 (title card).

### 10b (part 2) — Zombies walk up to the player (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** zombie behaviour 1 (walk towards the player — the camera eye — turning at the exe's rate, using
the skeleton's walk motion from the exe's motion sets; stops at the near band, 25) and behaviour 2 (idle motion,
keeps facing the player); approach bands (exe defaults + event op 0x0E), the game's rand (MSVC LCG). PLAY holds a
fight for 10 s (was 3) so the approach can be seen.
**Verified:** tests — turning steps the short way; the first wave walks with 0x437 and ends in behaviour 2 at
24–27 from the player, facing them; real-time screenshots: walking towards the camera, then standing close.
**Not yet:** the attack (3), backing off (4), damage, sounds; `at=N` can show characters missing (motions that
load after the freeze are never posed).
**Fix (user: zskamere missing its belly in the Characters tab):** its belly piece's draw function (0x490290) is
a second copy of the standard one and was skipped; now recognised (test: skeleton 0x17 → model 0x2378, group A0).

### 10b (part 3) — Zombies attack (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** zombie behaviours 3 (attack: pick a row from the exe's attack tables, walk in, swing, hit on the
row's frame) and 4 (back off, give the attack slot back); behaviour 2 now asks for the player's attack slot —
one attacker at a time, so the first wave takes turns. A hit calls `World.hitPlayer(player, hit, damage)` (no
effect yet: damage is 10d).
**Verified:** test — never more than one attacker; all three swing (0x42e); every hit = player 0, 9 damage;
real-time screenshots: a zombie lunging at the camera, backing off, the next one coming in.
**Not yet:** off-screen attacker lock, lost arms, cool-down, two-player rules, sounds, damage.

### 10c (part 1) — Word boxes (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** enemies with word flags (zombies) get a word box, as `spawn_record` does: the word comes from the
exe's word state — event op 0x61 (group, time budget) → word level by rank (FUN_004b16b0) → the built-in
two-letter list (category 1) or a `word/Z000Lnnn.bin` file; random picks avoiding the last 16 and any first letter
already on screen. The box follows the zombie's torso (joint 1) with the exe's smoothing, stays on screen, and is
drawn from the game's own models (tod_boxetc frame pieces, letter models): black box, danger-coloured frame, the
word in yellow and the line to type in white; shown only during fights. Rank starts at 1, +1 every 30 s.
**Verified:** tests — category 1 = 41 words incl. Me / U2 (the user's library screenshot), word levels for Stage 1
budgets, word flags per type, the first wave's three boxes (different first letters, 13 items each); real-time
screenshots of the first fight (boxes follow the zombies; a lunging zombie's box is clamped to the screen).
**Not yet:** typing (targeting, letters, shooting), red target brackets, fight end; rank changes from play;
category 0's special picks; the frame colour saturates to yellow when lit (open: same in the original?).
**Stand-in (user request): when a fight's hold runs out, its zombies end as if shot** (`GameObject.fightOver`,
`EventPlayer.fightsOver`): no leftover zombies — fixes the stray word boxes and the library fight's attack order
(a leftover first-wave zombie held the attack slot). Removed again once typing ends fights (10c step 3).
Verified: test (after fight 1: no zombies, slot free, no boxes); screenshot of the library fight: two boxes only,
the jeans zombie in front as in the user's original screenshot.

### 10c (part 2) — Typing kills zombies (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** typing in PLAY: the first key picks the box whose word starts with it (spinning red brackets) and
types its first letter; letters vanish from the white line as they are typed (case-insensitive; a space can be
skipped by typing the next character); each letter hits a body part with the impact effect; the last letter kills —
the zombie plays a death motion chosen by direction, its attack slot and word slot are freed, it sinks for 2 s
and is removed; the live-enemy count (DAT_00a39546) drops when the death motion ends.
**Verified:** test — typing the first wave: target + first letter on one key, all three die with death motions
0x412–0x419, enemies 3 → 0, no boxes or zombies left; PLAY screenshots: brackets on "D2" with "2" left, the three
falling, then gone.
**Not yet:** the fight ending on zero enemies (still the 10 s hold — step 3), player 2, misses' effects, hit
flinches and part loss, blood, score, voices; the impact effect's part radius (taken as 0) and size flag (×0.3
assumed).
**Fix (user: Esc should cancel the current word, not quit):** the exe maps Esc to key ')' which drops the target
— ported: Esc with a target cancels it (the word starts again, another zombie can be picked); Esc with nothing to
cancel still leaves PLAY. Test: cancel resets the word and the next key picks another box.

### 10c (part 3) — Fights end when their enemies are dead (2026-11-23) ✅ verified by user 2026-11-23
**Delivered:** the 10 s hold is gone from PLAY: a fight lasts until its enemies are dead, by the exe's rule
(FUN_0040cda0: no enemy left that is not dying and none registered this frame — the last first-wave zombie keeps
the fight going until its body has sunk). Then the camera returns to the script's path. The stand-in that removed
leftover zombies is removed. Viewers without gameplay (Stage view) still hold fights for a few seconds.
**Verified:** tests — no hold ends a fight (20 s without typing), typing the first wave ends it right after the last
body is gone, counts back to 0; a typing bot through blocks 0–2; PLAY: type the first wave → the street empties and
the camera moves on to the library fight.
**Notes:** fights whose enemies are not ported yet (types 0x20, 0x31, 0x44, …) end at once; op 0x43 (wait for at
most N enemies) not ported; the player cannot be hurt yet (10d).

### 10c (part 4) — The script's fight flow (2026-11-23) ✅ verified by user 2026-11-23
**Delivered (user: third wave showed 3 boxes for 1 zombie; after the first kill it stopped):** the event player now
runs fights like the exe: a fight holds the camera queue; event op 0x44/0x43 wait until the enemies are dead and the
fight camera is done; op 0x31 ends the fight; op 0x33 releases the queue; fights 6 and 7 move the camera along the
stored path (camera time advances), fight 4 holds it. Zombie behaviours 13 (lie hidden without a word box until a
camera time, get up) and 15 (walk a set distance). Result: the third wave shows one zombie; after it dies the camera
moves on and the two others get up and come at you, as in the original.
**Verified:** tests — the third-wave sequence (spawn after the first fight, no boxes while lying, rise at camera
times 265 / 304 during moving fight 6, the stage moves on); a typing bot through blocks 0–2; PLAY with an in-page
bot: one zombie + one box, then the two risen zombies with their boxes, then path 53.
**Not yet:** the fight camera turning towards the enemies, the camera's return blend, mode 0x60 camera lists.

### 10b (part 4) — Survey of Stage 1's objects; zombie behaviour 14 (2026-11-23)
Event op names fixed where the exe confirms them (wait_camera_time, wait_enemies_alive / _fighting, fight_over,
camera_release, attack_counts, stage_area_load, stop_voice_if_skipping). Survey of every spawn in Stage 1: typed
enemies are zombies (0x30), single-letter objects 0x10 / 0x11 (spawned by op 0x0C) and one 0x31; type 0x20 has no
words. Zombie behaviour 14 (walk N frames, then approach) ported — checked in block 3. Next: the thrower (behaviour
33 + projectiles), op 0x0C objects, placed props in PLAY.

### 10b (part 5) — Civilians (2026-11-24)
**Delivered:** op 0x0C spawns; type 0x10 civilians run their exe scripts (motions with loops, segments with
their wait conditions, movement to points, "if hit" scripts) and spawn their attackers; zombie behaviour 35 (the
scripted attack: step list with a kill frame). The library's first civilian runs, her zombie lunges and kills her
on frame 64, she falls; then the zombie comes for the player. The second civilian walks while her zombie is alive
and reaches her rescued segment when it is typed.
**Verified:** test (kill after 40–90 frames; the second reaches "rescued"); traces of both scenes.
**Not yet:** behaviour 34 (the second civilian's chasing zombie) and 40; her voice line and the first one's line;
rescue reward (+400, count) and −100 penalties as hooks; the third civilian (a man) not checked.
**Follow-up (user report: still after the kill / too far away):** segment condition 0x80 (camera at the path /
time set by op 0xD) ported — after the fight, at path 55 time 60, the dying motion 416 plays while the stage script
says "I don't wanna die." (dialogue 16). The snap far away was a PLAY loading race (motion not yet loaded at the
kill → stale blend root); every mot/ file is now loaded before play. Checked against the user's original
screenshot of the last-words shot. Still differs: at the kill the zombie is ~10 units from the man (original:
grabbing him); no green blood pool.

### 10b (part 6) — Fight camera aim (2026-11-24)
**Delivered:** in fights the camera turns towards the enemies (the one attacking you first, else the nearest one or
two taking part — civilians included), quickly for big angles and slowly near the end; when the fight is over it
glides back to the path, and the fight ends once it is back (~1 s). Shared by PLAY and the test runner.
**Verified:** tests (fight end now 1–120 frames after the last body; civilian scene run longer); PLAY screenshots
of the first fight and of the first civilian (matches the user's original screenshot of him being caught).
**Not yet:** the exact aim point on the body (object +0x100 not found — hips + 4 used); the mode-0x60 camera list.

### 10b (part 7) — Second civilian's zombie (2026-11-24)
**Delivered:** zombie behaviours 34 (chase the civilian, then the scripted grab) and 40 (walk to a point); the
"zombie reached her" signal (segment bit 0x800). User report: her zombie never appeared (it stood still off-screen,
behaviour 34 unported). Now it chases her through the arch and lunges.
**Verified:** trace; PLAY screenshots; tests.
**Follow-up (user: saved → "Please, help him!" and the man comes; not in time → she dies, no man):** ported the
segment pass-over (FUN_00480860 / FUN_00480de0) — the segment that cleared her "if hit" script is skipped, so the
grab kills her; civilian op 0x19 (route → block 9 when saved) and op 0x1D (her line). Verified: tests for both
outcomes; PLAY screenshot of "Please, help him!" in block 9. The man in block 9 is not checked yet.

### Dev tool — start PLAY part-way (2026-11-24)
**Delivered (user request):** "from stage _ block _" fields next to ▶ PLAY, and `?play=game&stage=S&block=B` in the
URL. The blocks on the way are not played: `EventPlayer.prime(block)` finds a route from block 0 through the block
rules and applies only their lasting state (stage area, sky, light with fades finished, word set-up, approach
bands) and the branch taken (e.g. block 9 = route 1, after the second civilian is saved). An unreachable block
falls back to the start with a note.
**Verified:** test (routes / choice / state); PLAY at block 1 (library) and block 9 (the well, the man).
**Limits:** nothing alive carries over (e.g. the saved woman is not there at block 9's start); score, rescue count
and life are fresh; only Stage 1 has been played.

### 10d (part 1) — Lives and the word rank (2026-11-24)
**Delivered (user: words harder than the original):** lives (3 by default) and hits from zombies — one life each,
90 frames of grace, and the word rank −2 per hit (it was only ever going up); +2 instead of +1 every 30 s with 4+
lives; the rank timer restarts when it drops. A debug line in PLAY: lives · rank · word level.
**Verified:** tests (3 hits → 0 lives, ≥ 0x5A frames apart, grace, rank); PLAY screenshot after the first hit
(lives 2, rank 0).
**Not yet:** game over / continue at 0 lives (play goes on), score, the hit screen effect, the real HUD.

**Fix (user: words jump between two-letter and too hard):** the word level is trunc((p + 5) × 0.1), not trunc(p) —
the last step hidden in the decompiler's `__ftol()`, read from the machine code. Stage 1 words are now mostly
level 1–3 (was 5–15); the first civilian's scene gets level 1, where the original's "Foul" comes from.

### 10b (part 8) — The man at the well (2026-11-24)
**Delivered:** zombie behaviour 39 (hidden until released), civilian op 0x1A (release them as a behaviour; 0x31
removes them), behaviour 45 (pause; zombies stay over a body when their step list ends in −1). Block 9: the man's
two zombies appear as he does and chase him; typed in time → rescued (route 1, flag 35); not typed → killed, his
zombies stay over him until typed.
**Verified:** tests for both outcomes; PLAY screenshots from block 9 (chase, and the zombies over his body).

**Follow-up (user: killed man → his zombies don't attack; saved → stuck after his thanks):** behaviour 35's
dead-victim branch was misread — the zombie switches to its next behaviour first, pauses briefly, then comes for the
player; FUN_0044c080 ported in full (start states per behaviour). Event op 0x46 (wait for civilians in play, the
count DAT_00a3e7a8 with segment flag 0x80000) ported — block 7 was releasing its fight before it started. The fight
camera now counts as done outside fights. Verified: tests (both outcomes, the zombies reach behaviour 3); PLAY from
block 9, saved: 9 → 7 → 8 → 4.

### Shared frame step + zombie queue (2026-11-24)
**Delivered:** `engine/core/frame.ts` (FrameStepper): one frame step for PLAY and the simulation tests (they had
drifted: no Enter in tests, dead objects kept, PLAY stepped the fight camera again in every draw). Event op 0x0F
and the zombie queue: zombies allowed per distance band, behaviour 5 (wait), the attack-slot conditions of
behaviour 2. In the first fight only the nearest zombie comes in; the others wait further out until it is typed.
**Verified:** tests (rewritten first-wave tests, fight end following the last one killed); PLAY screenshot of the
first fight (one attacking, two waiting at ~38).
**To check against the original (user):** that the first fight's zombies come in one at a time.

### Attack timer (2026-11-24)
**User:** in the original the first zombie waits a while before attacking. **Found:** the global attack timer
DAT_005ea728 — no attack may start until it runs out; it restarts at 390 frames (rank 0–1, down to 150) whenever a
word box gets its word, a word is completed or a hit counts. Ported. **Verified:** test (first attack ≥ 360 frames
after the last word appears; hits ≥ 150 frames apart); PLAY: 392 frames from the last word to the first swing.
Also: the zombie's +0x1370 starts from the record (word 8 | 0x60000000).

### Thrower and thrown axes (2026-11-25)
**Delivered:** zombie behaviour 33 (blocks 3, 4, 8): idles, clears the attack timer, takes the slot, throws one
axe at a time from its hands (the hand shows empty); each axe flies at the camera with a one-letter word box — typed
it breaks off, untyped it hits for 4 and sticks for a moment; after both, the thrower backs off and leaves.
**Verified:** tests (two axes, one at a time, letters, hits, leaving; typed axes break off); PLAY screenshots
from block 3 (axe with its letter box, the thrower at the window).
**Not yet:** behaviour 9 (the balcony thrower's death — it freezes when typed), behaviour 37 (block 6's item
thrower), other item types.

### Knocked off a ledge, default floors (2026-11-25)
**Delivered:** zombie behaviour 9 (the balcony thrower typed: a small pop, falls to the floor, bounces, sinks — it
used to freeze); event op 0x1A (default floor height); `World.floorAt` (the default floor; the collision meshes of
op 0x10 are not ported yet). Behaviour 6's death start / motion / end shared with 9.
**Verified:** test (pop < 6 up, lands on the default floor); trace.
**+ Collision meshes:** event op 0x10 and the coli files (Dreamcast addresses decoded), the exe's segment test;
`World.floorAt` now uses them (default floor as the exe's fallback). Test: block 1's floor found; block 3's window has
no floor (only a wall). Zombies do not yet follow the floor while walking (FUN_00445a40).
**+ Falling off the bridge (user screenshots, block 4):** behaviour 12 and death motion 0x432 for zombies flagged
0x1000000; the motion swaps of FUN_00445320. A bridge thrower typed tips over the railing and falls into the canal.
The test runner now primes like PLAY when it starts part-way. Test: motion 0x432, lands on the canal level.

**+ Frogs (type 0x11, block 3):** t11-frog.ts ports the frog's command list (`FUN_00428080`) and its behaviours:
wait for the camera, hop (wander / approach / turn), turn in place, croak, the leap at the camera (sticks on the
screen, hit 9, then drops off) and the typed knock-back and sink. Single-letter words (flags 0x14). Test: three frogs,
one leaps and hits for 9, a typed one goes, the fight ends when all are gone.

**+ Block 6, the barrel on the ledge (behaviours 36, 37, 38):** the zombie on the ledge holds a barrel overhead
(the item task `FUN_0042fcd0`, objects/held-item.ts: gripped between its joints 4 and 7), plays its hold steps and
drops it at frame 15 of motion 295 — straight down at 1.5 a frame — on the man climbing the wall; a hit sets his
dead flag. It then walks off (38) and leaves once off the screen. Typed in time it falls off the ledge and drops
the barrel harmlessly; the man lives and the route goes to block 11. Behaviour 36 (5-short steps that set a global
flag at a frame — block 6's released zombie sets flag 34) was wrongly treated like 35 before; fixed. Break-apart
props (prop type / prop motion) now have a lookup in the motion library (PLAY and the test runner). Tests: both
outcomes.

**+ The agile zombie (type 0x31, block 4):** t31-agile.ts ports its own AI (behaviour table @005a1fd4): an entrance,
standing and deciding by distance (tables @005a20d4), jumps onto a wall or the ceiling (a collision segment test,
now `World.segment`), walking along it, leaping into the camera to strike (attack rows @005a2084: jump phases and the
hit frame), jumping back 50, falling, flinching, being knocked down and back. Its words (word flag 4) are hits of 35
hp each: three words kill it. The word box now waits out the 90-frame finish popup and then takes a new word (only
matters for owners that live on). Tests: three words kill it and the fight ends; left alone it leaps and hits.

**+ Camera mode 0x60 (blocks 1, 3, 11):** not a look-at: it stores one (time, path) per route; while set, a held
fight and the glide back after a fight take the camera from the route's pair, and the camera path / time become it
(objects waiting on them see it). Cleared by fight over (op 0x31) and segment start. Block 3: the second fight rests
at path 57 t 270 (the shot stopped at 265); block 1: after its moving fight the camera glides to the start of the
chosen route's path (62, or 61 at t 70). Test: block 3.

**+ Civilian motion start (`FUN_00481970`):** a civilian's new motion now follows the exe: root motion only with
segment flag 0x100000; the blend is the segment's (10 by default, op 3 sets it; none with 0x200000); flags 0x8000 /
0x10000 turn the body so the new motion's facing matches the old one (joints 1 and 9 compensated for the blend);
0x20000 moves the body so joint 1 stays put (block 6: the man's fall off the wall is continuous — checked in PLAY).
Blocks 1 and 4 are unchanged (same positions frame by frame); 9 and 13 differ only by the longer blend.

**+ Civilians:** the off-screen exit (segment flag 0x2000000: gone once off the screen, outside a fight, with no
attacker left — block 13's woman runs off to the left) and op 0x18 (jump to a point — block 6's man). The other
remaining civilian ops turned out to be voice / wall-push settings (see the unported list).

**+ Continue / game over:** out of lives, the player goes into the exe's continue countdown (9 → 0, 1.5 s a digit;
a typed key jumps to the next digit below 8); Enter continues with full lives (rank − 1); at 0 it is game over (PLAY
returns to the menu after 3 s). While nobody plays, the event script's waits hold (DAT_00816f7c) and hits are
ignored. The screens themselves are a plain overlay for now. Test: both endings.

**+ The boss (block 14):** two objects (t22-boss.ts). The body (type 0x23, the armoured axe-man) walks at the player
and swings (4 a hit); the daemon (type 0x22 kind 1) flies paths around it, swooping while the body swings, and
carries the words — each completed word takes 35 of its 300 hp and makes both flinch. At 90 the body collapses and
the daemon flies alone: a pause, then runs along camera-relative paths at rank speed, typeable only during a run,
striking for 7 at the run's end. At 0 it falls (the camera circles it) and sets flag 3, which the event script
waits for. A plain life bar shows its hp. Event op 0x32 (fight over) handled. Tests: typing kills it in 9 words and
sets flag 3; left alone the body hits and the daemon swoops. Checked in PLAY screenshots.

**+ Event ops 0x48, 0x60, 0x63:** 0x48 n sets flag byte n (block 4, 6, 14 set flags the scripts may wait for; it
was only logged). 0x60 starts a timed challenge — block 4's horde: zombies from three records (weights 3 / 3 / 4)
one every 90 frames (sooner at higher rank) while fewer than 2 attack, 10 in all within 30 s; all killed → CLEAR,
time up → TIME OVER; it counts as an enemy until its end screen is over, and 0x63 waits for its flag. PLAY shows a
plain readout (time / remaining, then the result). The other unidentified ops turned out to be display / word
settings (0x14 / 0x15 / 0x1D / 0x1F globals, 0x3D / 0x3E / 0x3F no-ops, 0x62 a sign, 0x66 scenery words on, 0x68 word
timings, 0x58 / 0x5F sound, 0x2B score, 0x2F a boss flag for other stages).

**Fix (user playtest): block 10 stuck after the woman dies.** The camera queue only released a held command for
`camera_release 2`; the exe (`FUN_0040ca70`) pops one for 1 as well (1 also runs it in the same frame). Block 10's
`camera_release 1 −1` therefore never started its second moving fight; that fight ran only after op 0x31, empty,
and the next script waited for the camera forever, while the next two zombies (waiting for a camera time that never
came) showed only their word boxes. Test: block 10 goes on to block 3.

**Fix (user playtest): the first civilian jumped aside and slid back before "I don't wanna die".** Two mistakes in
the civilian motion start: (1) its "root reset" writes rig +0x6c / +0x74 — the current root, where a blend starts —
not the root-motion reference (+0x1160), which is what the port had set; (2) the segment advance (`FUN_00480860`)
tests the next segment's flags in a local, so the run that starts the motion still has the old flags — the port left
the tested flags in place, so the reset (old flags with 0x100000) never applied. Starting motion 416 with root motion
off then blended the drawn root from the fall's end (9 units away) back to the body. Test: no frame-to-frame jump.

**Fix (user playtest): the camera turned left and back before the saved woman's "Please, help him!".** At camera
time 360 block 1 releases the camera queue (op 0x33 2) and queues: store path 55 366–433, mode 0x60, fight 6. The
exe's queue (`FUN_0040ca70`) pops the store, whose handler (like 0x60's) goes straight on to the next command, so
fight 7 becomes fight 6 following path 55 on, framed on her. The port only accepted a fight command at the release,
so fight 7 stayed parked at t 366 and, when she stopped registering, the camera glided to that stale view (left)
and cut back with block 9. Now the release runs stored paths and 0x60 up to the fight: the camera follows her, then
eases to mode 0x60's route view (path 61 @ 70), which block 9's first shot continues. Test: no sudden turn.

## Placed props: breakables, items, scenery (2026-11-26)

- **Breakable boxes / urns (type 0x41 kind 4)** and the **oil drum (kind 34)**: drawn intact (fixed model or the
  prop skeleton), and the ones holding an item get a word box while event op 0x66 allows it (the box shows outside
  fights, on screen). Typed → the break motion (debris stays for empty ones), the drum splits into two pieces that
  fly, land and rock; the item comes out once all boxes of its group are broken.
- **Items**: a life (item 1, up to 5), rank down / up for two fights (7–10), big heads (5: zombies' head node ×2),
  bonus word lists for the next word set-up (6: ZE05 once; 11: ZE03), random items (16) weighted by lives; the pickup
  sparkle and the item model. Score items (3, 4) give no score yet (score not ported).
- **Scenery** without words: the church's books and stacks, the church window the zombies smash through (block 1's
  flag 31), the fountain splash, signs, shutters, banners, model sets (kinds 6, 7, 9, 31, 38, 39, 41, 44, 45, 50, 52,
  57, 66, 77). Lifetime = record hp script changes (DAT_00a11850, now `EventPlayer.sceneCount`).
- Event player: op 0x66 (`sceneryWords`), the script counter, enemy waits cleared at 0 (`fightEnds`: targets dropped,
  item timer). PLAY dev option `autotype` types every shown word during the `at` fast-forward.
- Not ported: kind 0 (block 3's stacked barrels, item 3 = score), kind 40, kind 3 (car vertex patch), the player's
  shot hit test (letters knock scenery about), the break bursts / sounds, the item fade.

## The player's shot (2026-11-26)

- Every correct letter fires a shot at the target's screen point (FUN_004b31f0 cursor, DAT_00839c70 trigger); the
  next frame the hit test (FUN_0040ed70, core/shot.ts) gives it to the nearest object on the ray — registered props
  (radius +0x124), characters by body part (each joint model's bounding sphere), walls (area collision meshes).
  Word owners (zombies, civilians, item boxes) absorb it unless already hit; anything else gets flag 8.
- So typing at a zombie behind scenery knocks the scenery: church books jump and fall (kind 38), book stacks slide
  off the desk (39), kind-44 props break, shutters swing open (41), kind 57 shakes, urns / drums without an item
  break, the held barrel breaks once let go. Signs (66) take shots but their swing is not ported.
- **Barrel stack (kind 0, block 3)** and **hanging signs (kind 66)**: the stack stands two-under-one; shots through it
  burst barrels into 15 staves (the bottom row plays its break motion), a barrel losing its support topples, falls and
  rolls onto its side on its hull points. Signs swing about x when shot (and, in the exe, when a screen shake starts —
  the shake is not ported). Block 3 has no op 0x66, so the stack's item barrel (+100 score) never shows a word.
- **Window panes (kind 40)**: the church windows (block 1), the pane rows of blocks 0, 5 and 11; a shot swaps in the
  broken pane and throws 40 glass shards for 100 frames. With this every placed-prop kind Stage 1 uses is ported
  except kind 3 (the opening car's vertex patch, cosmetic).

## The player in the opening (2026-11-26)

- The player's body (objects/player-body.ts): the character the exe makes for each player at the stage start
  (skeleton 57 "player1"). After the title card camera mode 0x12 0 seats it in the driver's seat (sitting motion
  0x34b, following the car's object path 0x120); on path 0x32 it gets out (motion 0x342) and stays; camera mode 0x10 0
  hides it before the first fight. Ops 0x31 / 0x32 / 0x4D and fight starts hide it too. Player 2 (two-player games)
  and the standing routine (mode 0x12 1, not used in Stage 1) are not ported.

## Doors, chairs, mice (2026-11-26)

- Type 0x44 doors and gates (objects/t44-doors.ts): block 0's library doors, block 1's church doors (prop motion,
  open at flag 18, gone at 19), hinged doors opening by their flag along the exe's angle tables (blocks 1, 3, 4), block
  4's gate (prop motion) and a fixed model.
- Type 0x33 chairs (block 1) and fixed models (blocks 5, 11, 14); type 0x52 mice running about the church
  (objects/t33-small.ts).
- Not ported: the doors' collision meshes, characters pushing chairs, types 0x20 / 0x24 / 0x25 / 0x28 / 0x29 / 0x40 /
  0x12 (not identified yet).

## Pushing (2026-11-26)

- core/push.ts (FUN_00410230): zombies keep apart and push what they walk into — the church chairs slide when a zombie
  walks into them (once the script's flag 32 frees them). The agile zombie takes part. Not ported: the frog's push,
  the mesh push-out FUN_0040ff10 (a pushed chair is kept on its floor instead).

## Audit pass 1: zombies (2026-11-26)

- tools/audit-functions.ts now reads re/audit-triage.tsv (verdicts: unreachable in Stage 1 / presentation / covered /
  todo) and stops its walk at unreachable or presentation code. Zombie group: behaviours 8, 0xb, 0x19, 0x29, 0x2a,
  0x32, 0x33, 0x34 checked — none can happen in Stage 1 (kinds, skeletons, record fields).
- Ported from it: the zombie floor follow (FUN_00443b60), the mesh push-out FUN_0040ff10 with the sphere–mesh test
  FUN_004c3bd0 (zombies, the agile zombie, chairs), and **body-part damage** (FUN_00436890): each letter damages the
  hit part along the skeleton's table — damaged models, limbs coming off (and the lost-arm bits the attacks read).
- Still todo from the group: the hit flinch (FUN_004435b0, a second motion channel in the rig), props' meshes.

## Audit pass 2: civilians, boss, player, word boxes; type 0x40 (2026-11-26)

- Triaged the civilian, boss, player-task and word-box groups (re/audit-triage.tsv): mostly presentation (HUD, gun
  effects, statistics, the box finish popup) or covered by existing ports; the civilian "hit by the player" penalty
  cannot happen in typing mode (a civilian always absorbs the shot). Corrected: civilian ops 0x13–0x15 attach
  effects to joints, not voice lists.
- Ported from it: the boss's taunt repeats the last word set-up (`FUN_004b1990`, a fresh list).
- Found missing: **type 0x40** (blocks 3 and 8) — a pack of eel-like creatures with one-letter words, in the water.
  Ported whole (objects/t40-eels.ts): surfacing in turn, swimming a B-spline path, wandering a grid, taking turns to
  leap at the player (−1 life), dying and sinking; their own chain rig (core/chain-rig.ts: half-rate motions,
  seams between segments); the block 3 reflection; the shadow. Kind 2 is the panel in the doorway that falls flat
  when they surface and can be knocked about by shots. Test: block 3 untyped (they leap, hit for 10) and typed.
- Dev: `autotype=N` types only for the first N fast-forward frames (to look at enemies alive).
- Also from the audit: **type 0x20** — the background zombies of the opening street (and one in block 1), turning on
  the spot, knocked down by a stray shot; **type 0x24** — bodies on the ground (blocks 1, 2, 10) with their looping
  motions until a camera cue (objects/t20-t24-figures.ts). Type 0x61 = the stage results screen (presentation).
- **Type 0x25**: the cut-scene actors — block 1's wounded agent ("James… I tried…") and the ending's two other
  agents walking up after the boss (objects/t25-actor.ts): their command lists, talking / blinking heads, props.
- **Types 0x28 / 0x29**: the two burning cars on paths in the boss intro (block 14, spawned in blocks 5 / 11) and the
  model sets in the canal (blocks 3, 8) (objects/t28-t29.ts).
- **Type 0x12**: block 6's door opening as a model flipbook on flag 34 (objects/t12-flipbook.ts).
- **Zombie hit flinch**: letters on a living zombie now make it flinch — the upper body plays a short reaction on the
  rig's second motion channel (legs: the whole body staggers), as the exe does (core/rig.ts channel 1,
  `FUN_004435b0`). Also fixed: each such hit draws one random number (the hit voice), which the port skipped — the
  random sequence after a hit now matches the exe. The agile zombie's flinch uses the same channel now.
- **Words**: event op 0x68 (blocks 3, 4) clamps the word level — block 3's words are now level 1–2, never the
  two-letter ones (it was ignored as "timing"); every word set-up first clears the live boxes' words so they take new
  ones at the new level (FUN_004b3d00).
- **Event op 0x0D** (block 1): spawns James (and, with two players, Gary) for the library scene with the wounded agent
  — the op was not handled. Event op handlers for sound, loading and lighting triaged (190 functions left).
- **The player's position** (DAT_00a396a0) is now separate from the camera eye: 15 units lower (along the camera's up
  on paths), and in fights the fight path's eye rather than the turning fight camera. Zombies, frogs, the agile zombie,
  civilians, the boss and the player body use it, as in the exe (the boss's daemon targets were 15 too high).
- **Challenge clear bonus**: clearing block 4's 30-second challenge now gives the exe's bonus item (a life, rank −6
  or points, weighted towards a life when lives are low). **Zombie kind after arm hits** (FUN_004432f0): damaged /
  lost arms change a zombie's kind — its motion and attack set — as in the exe.
- Audit state: every exe function reached from Stage 1 is now either cited by the port or triaged (re/audit-triage.tsv)
  — except the props' own collision meshes (doors, gates, block 6's door: FUN_0040fc70 / FUN_0040f200 /
  FUN_0040fd40 / FUN_0040f0a0), still to do.

## Branch check (2026-11-26)

Every cited function in the gameplay groups was read branch by branch against the port (docs/stage1-branch-check.md
lists each verdict). Fixed:
- **Challenge (block 4)**: a hit on the player now fails it at once ("TIME OVER") — the exe clears the challenge flag
  on every hit; its zombies now walk 16 units and then come at the player (the record's float was read as an integer,
  so they walked forever and never attacked); from "TIME OVER" / "CLEAR" the player can't type, and at the end the
  zombies still up are finished off automatically, one a frame.
- **Zombies**: head turn towards the player and animated heads; the aim point (hips + 4); the off-screen attack lock;
  arm kind per frame; the corpse twitch (and its random numbers); the leap's in-air kill and landing; kill / flag /
  throw frames only when not blending; legs picked only beyond 28.
- **Civilians**: a skipped scene makes them leave; attackers let go when she dies; segment flag 0x1000 waits for the
  fight camera to settle.
- **Words**: one-letter enemies get "F" / "J" half the time (digits at high rank).
- **Agile zombie**: head turn; it stays on walls and the ceiling (stops at a wall's end instead of walking into the air).
- **Frog**: the hop direction keeps it in view as in the exe; no pose jump after a turning hop; it pushes against others.
- **Boss**: a half-typed word is dropped while the daemon waits after a swoop; the "3, 2, 1" sets the words up again;
  the eases end one frame later.
- **Player**: hits during the continue countdown count (rank −2).

## Since 2026-11-26 (catch-up, written 2026-12-18)

This log stopped at the Stage 1 branch check; the work went on in the commits, `re/notes/` and the
`docs/*-doubts.md` lists. A summary by area (commits in brackets), with what was learned on the way.

**Stage 1 finished (12-02 … 12-03).** Cut scenes with the real letterbox and the subtitles in the game's font; the
boss intro (the scroll, G's file `ef2521e`), its life bar from the exe's sprites, phase two's countdown; the results
screen (`a97325c`), continue / game over (`444d838`), the high-score name entry (`244ac43`); sound in seven passes
(`215f0ae` … `b87b510`) — the exe's sound tables resolve every request id to a WAV, the scripts' voices to subtitles.

**Front end (12-03).** Play mode and the title (`26bf4d8`), the mode select (`61a7994`), the start-up logos, the
opening's title card and script, the attract demo (`705164f`). The demo is the stage's script with an automatic typist
— the same flags the challenge uses.

**Stages 2–6 (12-04 … 12-13).** Each stage: its event blocks audited, the new spawn types ported, the boss decoded in
`re/notes/` before porting. Stage 2's chase and canal boss (`92777cd`, `b2b9b05`); Stage 3's boats, riders, creatures
and the quiz boss with its serpent (`96beef0` … `eda9ee7`); Stage 4's lift-riding boss (`47a1dfa`); Stage 5's circling
boss (`ce8792b`); Stage 6's final boss with its parts and projectiles (`8fb2324`), then the ending (`a4dba54`).
Learned: the decompiler hides values behind `__ftol` and byte writes through registers — `re/scripts/DisasmAt.java`
reads the disassembly when a value or a writer seems missing.

**Arcade and the other modes (12-04 … 12-17).** Arcade's chapter select (`5547cd3`), Training (`41effe8`), Tutorial
(`48ec3c4` … `bb29375`), the 13 drills of Drill mode (`06661a5` … `8612f83`), the final evaluation (`464f587`), the
chapter title cards per stage (`069317b`), Rankings (`439e452`), the score entry (`d97cbe4`), Original mode with its
puzzle pieces (`59690dd`), Options (`a8091db`), continues as credits (`3c210ca`), Boss mode (`8bc32a7`).

**Doubts passes (12-16 / 17).** The per-stage doubts lists worked through against the disassembly (`e34a5a2` …
`9cec277`); `FUN_0040c140` (the Euler angles read back) ported exactly from the disassembly.

**Two players (12-17).** The exe has no local second player — player 2's keys come over the network — but the whole
game supports two: per-player keys, targets, typing buffers (each player types their own copy of a word; the first to
finish completes it), lives, HUD sides, the join with Start, the player counts DAT_00a3b840 / DAT_00a3b844 /
DAT_00a39540 that the objects test (`c3679a8`); victims and hits by the exe's rules for every enemy and boss, items to
the player whose hit broke the box, the results for two (`4147126` … `711c7bc`). `?p2=bot` plays player 2 locally.
Notes: `re/notes/two-players.md`.

**The network mode (12-17 / 18).** The exe's DirectPlay lockstep carried over WebRTC with PeerJS's public broker
(`ecb86a3`): only the inputs cross, both browsers run the game. Learned on the way:
- anything outside the inputs that feeds the game parts the two copies — the voice wait read from the audio
  (`5fd8e85`), each browser's own records deciding lives and the name entry (`af2bd44`);
- a hidden tab gets no animation frames: a worker's timer steps the game there (`71ef6b4`), the animation frames
  while shown (`da8433d`, smooth);
- the exe's own network screen drawn from its bitmaps (`726479c`); one's own keys previewed at once (`37e6344`); the
  input delay adapted to the measured round trip (`108e2fa`); `?fps=on` shows the pictures, steps, delay and round
  trip (`4b04535`).

**Also.** Stage 3's boat talk: the actors' extra model sets and the stage draw's special cases (`66bd666`); the README
rewritten for developers (`1122cf6`); the repository published on GitHub (`mochithepug/ttotd-web`).

**State.** Milestones M0–M14 and M16 done (goal.md); left: M15 (verification: input replays against the original,
branch checks beyond Stage 1) and M17 (the remaining gaps — the final evaluation for player 2, the game-over screen,
the display adjustment, network play across browser engines).
