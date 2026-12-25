# Tod_e.exe — reconnaissance (M1)

Target: English PC v1.0, `Tod_e.exe` 2,048,000 bytes, SHA-256 `15a333df…3fbdf`.
Names below are ours (applied from `re/symbols.tsv`); addresses are virtual addresses in the exe.

## Binary

- 32-bit x86 PE, MSVC C++ (RTTI present), image base `0x00400000`.
- Sections: `.text` 0x401000–0x4dcfff (880 KB code), `.rdata`, `.data` 0x594000–0xa40fff (4.9 MB, mostly
  zero-initialised static buffers: the console code's fixed memory map lives here), `.rsrc`.
- Ghidra: 2331 functions, all decompile.
- APIs: DirectDraw 7 + D3DX/Direct3D 7 (fixed-function), DirectInput, DirectSound, GDI (fonts/BMP),
  IMM32, INI settings (`GetPrivateProfile*`).
- It is a straight port of the Dreamcast/NAOMI code (House of the Dead 2 engine): file names, sector-sized
  data files and console RAM pointers inside data files.

## Main loop & timing — **fixed 60 Hz**

- `win_main_loop` @004bdf40: `PeekMessage` pump; when idle runs a frame and calls `frame_pace`.
- `frame_pace` @004bd790: QueryPerformanceCounter-based wait until `g_frame_ms` = **16.6667 ms** has
  elapsed. If behind, skips up to `g_max_frameskip` = **4** frames. Every 333 ms it compares the frame
  count against 20 and nudges a ±0.2 ms tolerance (clamped ±10 ms).
- Game logic counts in frames (e.g. timers of `0x168` = 360 = 6 s). → The web port runs logic at a fixed
  60 Hz tick, decoupled from display refresh.

## Random numbers

- Standard MSVC CRT `rand()` @004c62cc: `s = s * 0x343FD + 0x269EC3; return (s >> 16) & 0x7FFF`
  (112 call sites). `srand` @004c62bf.
- `seed_rng` @00484b60: `srand(FUN_0047ed90() ? 0 : g_rng_counter)`. A fixed seed of 0 in some mode
  (likely attract/demo playback) makes it deterministic. `g_rng_counter` @00a11a48 is reset/incremented
  elsewhere — to trace.

## File loading

All paths are relative to the install folder, built with `wsprintfA` from per-folder formats
(`pol\%s`, `tex\%s`, `evt\%s`, `coli\%s`, `word\%s`) and name tables in `.rdata`.

| Data | Loader | Notes |
|---|---|---|
| `pol/` `tex/` (characters, common) | `load_common_pol_tex` @00487fd0, `load_tex_set` @00494160 | u32 size + LZ stream → `lz_decompress` |
| `evt/*.bin` | `load_comevtbl` @0047d620, `load_stage_evtbl` @0047d700 | Raw. Then `evt_rebase_pointers`: every u32 with `(v & 0xFFF80000) == 0x0CE80000` gets `+= 0xF3B30C00`, i.e. the 512 KB console window `0x0CE80000–0x0CEFFFFF` ↔ PC `0x009B0C00–0x00A30BFF` (inside `.data`). `comevtbl` loads at PC 0x009E6400; the current stage/mode table at 0x009E6600 (pointer @005b8ae8). Verified: every `comevtbl` pointer targets itself or exactly 0x009E6600; 93–100 % of each other table's pointers target itself or `comevtbl` (the rest point elsewhere in the window — to trace). |
| `coli/*.bin` | `load_coli` @0047d7b0 | Raw, into `DAT_009e6400 + 0x6000 (+0x600 if index ≠ 0)` — element size of that expression unverified; as bytes it would overlap large stage tables, so to re-check |
| `word/Z*.bin` | `load_word_list` @004b4100 | Raw, **XOR 0x41** on every byte, max 0xD000 bytes |
| `word/font.bin` | `load_font` @004539d0 | Raw, 0x138000-byte buffer |
| save data | `save_read` @004af060 / `save_write` @004af0e0 | One 0x2C00 block @00a3bb60 stored as 4 × 0xB00 *inside* `pol/bg_adv19.bin`, `tex/scr_tod_itm_itamidome2.bin`, `pol/komono_0.bin`, `pol/tv2.bin` (looks encrypted/scrambled). After writing, each file gets the timestamps of `pol/zstin.bin` so it looks untouched. |
| BGM | `sound_stream_thread` @004bc070 | DirectSound streaming from WAV |

### LZ format (`lz_decompress` @0044fe20)

Flag bits LSB-first from a byte refilled every 8 bits, payload bytes interleaved in stream order:

- `1` → literal byte
- `0 1` + u16 `w` → `w == 0`: end of stream; else distance `0x2000 - (w >> 3)` (1..8192),
  length `(w & 7) + 2`, or if `w & 7 == 0` length `next byte + 1`
- `0 0 b1 b0` + u8 → distance `0x100 - u8` (1..256), length `(b1 << 1 | b0) + 2`

Port: `packages/formats/src/lz.ts`. Verified on every LZ file: exact declared size, zero trailing bytes.

### Storage census (`tools/unpack.ts`)

| | lz | raw (sector-aligned) | save | bmp | stub |
|---|---|---|---|---|---|
| pol (358) | 257 | 98 | 3 | – | – |
| tex (553) | 438 | 87 | 1 | 3 | 24 |

`raw` = stage geometry/textures (`st1_01`, `etc_1`, …), sizes are multiples of the 2048-byte disc sector.
Their loader is not yet found — no direct callers to the generic reader; likely via a pointer table or
inlined. `stub` = empty/4-byte placeholders. `bmp` = `scr_etc000-002` (512×512 8-bit).

## Input

- `dinput_init` @004b81e0 (DirectInputCreateEx), `keyboard_map` @004b8050 maps key state through
  `MapVirtualKeyEx` + the active keyboard layout; shift/ctrl/alt bits mirrored into several key-state
  globals. Key-name tables in `.rdata` @0058d268 / @0058d284.

## Text

- All English subtitles/dialogue are plain strings in `.rdata` (@0059b294 onwards).

## Textures (M3)

- Texture files hold **only texel data**. Per-set descriptors are in the exe: names `g_tex_set_names`
  @004f3160, descriptor pointers @0058c0e0, counts @0058c974 (index 0 unused; 548 sets, 11 913
  textures). Descriptor (16 bytes): `i16 w, i16 h, u32 type, u32 offset, u32 id`. The offset is into the
  decompressed file (`lz`) or the file itself (`raw` stage sets use the same descriptors).
  Verified: every texture fits its file, no overlaps, descriptors cover a median 100 % of each file.
- Formats are Dreamcast PVR, decoded at upload by `tex_upload` @004bf400. `type & 7` = pixel format
  (0 ARGB1555, 1 RGB565, 2 ARGB4444), `type & 0xff00` = layout: `0x100` twiddled, `0x300` VQ
  (256-entry 2×2 codebook, 0x800 bytes, then twiddled indices; texel order TL, BL, TR, BR), `0x500`
  4-bit palette (twiddled), `0x900` linear, `0xD00` rectangular twiddled (square blocks side by side,
  or stacked when taller). No mipmaps are used. Twiddle = Morton order, x in odd bits, y in even bits.
- 16-bit texels are uploaded unchanged (D3D formats ARGB1555/RGB565/ARGB4444). 4-bit palette
  entries are ARGB1555 and converted per target format (565: `(c & 0xffe0) << 1 | c & 0x1f`;
  4444: A = bit15 ? 0xF : 0, RGB = top 4 bits of each channel).
- Palettes: 59 banks × 16 colours, records @005b9a80, uploaded once at start-up by `palette_upload`.
  Bank for texture *i* of set *s* = `tex_palette_bank(s, i) + 1` (default bank 0 if > 0x3f; sets loaded
  through `tex_register_model`, i.e. common.bin, use bank 0). `tex_palette_bank` is a jump-table
  switch: the port reads the byte/jump tables from the exe and implements its 29 handlers.
- **Quirk:** for 4-bit textures taller than 2× their width, the exe keeps interleaving instead of using
  square blocks and reads past the texture's data (252 textures, almost all `scr_jimaku*` — Japanese
  subtitle images, probably unused in the English version). The port replicates it.
- **Orientation:** all textures are stored bottom-up (signs, doors and UI text read upside down in
  memory order). The exe uploads row 0 first, so the game's UVs count from the bottom. The renderer
  must upload rows unchanged and use the original UVs; the viewer flips for display only.

Port: `packages/formats/src/pvr.ts`, `texsets.ts`; checks in `test/pvr.test.ts`, `test/textures.test.ts`
(all 11 913 textures decode).

## Models (M4)

- `pol` file: table of `(offset, offset)` u32 pairs (one per model), terminated by `(fileSize, 0)`,
  zero padding up to the first model. Raw stage files use the same format uncompressed.
  355 files, 10 022 models, 44 817 meshes, 2 080 932 vertices — all parse.
- Model: 0x18-byte header `{u32 ?, u32 flags, f32 centre xyz, f32 radius}`, then chunks until a word
  whose low 31 bits are 0 (`model_draw` compares it as a float with 0.0). Flags seen: 1, 3, 5, 7.
  Flag 0x10 would select a 14-float vertex format; unused.
- Mesh header (bit 31 set), 20 words: `[0..3]` PVR PCW/ISP/TSP/TCW · `[4..7]` bounding sphere (used
  for culling via ComputeSphereVisibility) · `[8]` texture index into the **same-named tex set's**
  descriptor list (-1 = none; `tex_register_model` patches it to `id | 0x40000000` in memory, and
  `model_draw` indexes the slot table with it ×4, which wraps back to `id`) · `[9]` specular exponent n
  (power `1 << n`) · `[10]` ambient scale · `[11]` alpha · `[12..14]` RGB · `[16..18]` specular RGB ·
  `[19]` byte size of the primitive chunks that follow (verified exact for every mesh).
- Primitive chunk: `u32 flags, u32 count`, vertices `x y z nx ny nz u v` (FVF 0x112).
  `flags & 8` list (count = triangles) else strip · `flags & 0x80` clear → set cull (`& 3` via
  `g_cull_table`: 0,1 none, 2 CCW, 3 CW) and shade mode (`& 0x40` Gouraud) · `flags & 0x20` → each
  vertex is inline (x has bit 0 set) or a reference `{marker, i32 byte offset from the end of the ref}`.
  With MIRROR addressing and a device-caps bit clear, the reference path folds UVs into [-1, 1]
  in software (`u' = ±1 − frac(u)`); assumed inactive on modern hardware — open question.
- Render state (`apply_pvr_state`): ISP 31-29 → ZFUNC (inverted, DC depth is 1/w), ISP 26 → no Z write,
  TSP 31-29/28-26 → SRC/DESTBLEND, TSP 23 → fog off, TSP 20-19 → alpha test (and opaque vs translucent
  pass), TSP 18/16 & 17/15 → ADDRESSU/V (flip → mirror, clamp → clamp), TSP 14-13 → point/linear,
  TSP 7-6 → alpha op (mode 1 SELECTARG1, else MODULATE); colour op always MODULATE.
  Global: ALPHAREF 1, ALPHAFUNC GREATEREQUAL, SPECULARENABLE, DITHERENABLE.
- Drawing: opaque meshes (`(TSP & 0x180000) == 0x80000`) are drawn immediately with blending off;
  others are deferred to `model_draw_deferred` (blending on). `model_draw_fade` (object flag
  0x20000000) multiplies alpha by the object's fade value and forces SRCALPHA/INVSRCALPHA.
- Texture orientation: with texel rows uploaded unchanged and the original UVs, everything renders
  upright (checked on Stage 1 buildings, a player face) — confirms the bottom-up storage finding.
- Character files hold body parts in local coordinates (assembled by the skeleton in M5); stage files
  are already in world space.

Port: `packages/formats/src/pol.ts`, `renderstate.ts`; WebGL2 renderer `packages/web/src/gl/`.

## Function discovery (M5)

Ghidra's auto-analysis covered only 56 % of `.text`: much of the game is reached only through
function-pointer tables (task/state callbacks). `re/scripts/FindFunctions.java` creates functions at
(1) data words pointing into uncovered code and (2) 16-byte-aligned starts after NOP/INT3/RET padding,
then re-analysis: **920 functions recovered, coverage 92 %** (3 261 functions decompiled).

## Characters & motions (M5)

- Global model ids: `g_model_file[id]` → pol file index → `g_pol_names[file]`; the model's index in
  the file is the position of `id` in `g_pol_id_lists[file]`. The texture set has the same index (hence
  "same name"). In the pol table, entry `(start|noTexFlag, modelOffset)`; a model's block runs to the next
  entry's start (the `(fileSize, 0)` terminator closes the last one).
- **86 character skeletons** `g_chr_skeletons` (joint counts `g_chr_joint_counts`, nearly all 16):
  node `{i32 model id, f32 rest offset xyz, ?, i16 joint, i16 nChildren, node*[]}`. Root (joint 0)
  has no model. Standard humanoid: j1 chest → j2 head, j3–5 / j6–8 arms; j9 hips → j10–12 / j13–15 legs.
  Every drawable node resolves to an existing model (test). Characters include players (57 = player1 /
  James), zombies `zn*`/`zs*`, townspeople `hito_*`, animals, all bosses.
- **Motions**: `mot/*.bin` starts with u32 offsets (one per listed motion id, `g_mot_id_lists[slot]`;
  order not necessarily sorted). Motion = u32 stored frame count + frames of `align4(12 + 6n)`:
  f32 root xyz, then i16 rx, ry, rz per joint (joint 0 = root). Stored count = `floor((F−1)/2) + 2`
  where F = 60 Hz frame count `g_motion_frames[id]` — verified for all 1 116 motions; blocks padded to 8.
- **Playback** (60 Hz frame f): root position = stored[f/2], halfway to stored[f/2+1] on odd f; root
  rotation = stored[f/2]; joint rotation = stored[f/2] on f = 0 or odd, and on even f the integer
  halfway point (shortest way round) from the angle shown at f−1 — i.e. joints lag positions by half a
  frame. Matrix order: root `Rx·Ry·Rz·T(rootPos)·object`; joint `Rx·Ry·Rz·T(restOffset)·parent`
  (Sega angle units, 65536 = 360°; rotations are D3DX-style).
- Which motions a character uses is chosen by game code (AI/scripts); the viewer offers every motion
  whose block size matches the joint count. Mismatched pairings can leave gaps (e.g. zsass with zom.bin);
  the right pairing (zsass with assb.bin) is seamless.
- **Prop skeletons** (30 types `g_prop_skeletons`: doors, glass, bridge, water…) use a different motion
  layout (per-joint positions + angles, `(18n − 15) & ~3` per frame) and interpolation modes 0/1/2 —
  needed for the stage scenery in M7.
- Matrix stack: `mtx_push/pop/translate/rotx/roty/rotz/identity` (@004c2100…), each premultiplying.

## Words & font (M6)

- **Word lists** `word/Z*.bin` (488, names @004f3bc8): XOR 0x41, then 12-byte records
  `{i32 value, u32 textOffset, u32 codeOffset}` until low 16 bits of value = 0xFFFF (offsets relocated
  by `word_list_relocate`). text = ASCII word; codes = same word in the game's 1-byte charset
  (0–9 → A2–AB, A–Z → AC–C5, a–z → C6–DF, punctuation E3–F8) — verified for all 14 061 words.
  `value` meaning unknown (Z000L040: all 40; Z000L010: 4…19).
- **Typing letters on screen are NOT from font.bin.** Each character is a textured quad model
  (`g_letter_models[ascii]` → `pol/tod_boxetc.bin` #14–#134; space has no model and only advances),
  texture #0 of `tex/tod_boxetc` = 256×256 4-bit atlas, **palette bank 0** (model-path textures — see
  below). Mesh: SRCALPHA/INVSRCALPHA, alpha = texture alpha only, point sampling.
- **Layout** (`word_draw_title` → `word_draw_line` → `word_draw_letter`): x0 = x + (adv(first)/2 −
  width/2)·size·0.75, y −= 0.4·size; per char x −= left·size·0.75, draw quad (x ±0.38·size, height
  1.0·size for word lines), x += adv·size·0.75; g/p/q/y −0.2·size, j −0.1·size. Metrics: Ａ–Ｚ 0.9, most
  lowercase 0.8, i/l 0.6, j 0.65, r 0.7, m/w 0.9; left 0.2 for I/i/j/l, −0.1 for m; space 0.4.
  Colours: word line (1,1,0) yellow, player lines (1,1,1) white; typed characters are skipped but keep
  their space (so the remainder stays right-aligned).
- **Verified against the user's 640×480 boss screenshot**: rendering with the exact letter quads and
  fitting only size/position gives pixel overlap 0.80 (Mercury) and 0.85 (Hydrogen) at the **same size,
  23.75 px**; Dogma's letters match too (its score is lowered by the box border in the crop).
- **font.bin** = Japanese system font (menus, name entry…): 7 807 glyphs, 24×24, 2 bpp, index table
  `g_font_glyph_index[sjis]` (glyph = font + 0x10 + idx·0x20, 160-byte slots). Character textures are
  32×32 ARGB1555 with the glyph at (2,2): shade v → grey `(0x55,0xAA,0xFF)[v−1] & 0x1F` (21,10,31 — the
  middle shade is darker, exe quirk) plus a 1-px black outline (8 neighbours).
- **Palette bank rule (correction to M3)**: textures registered for models (`tex_register_model`) use
  bank 0 — the per-set switch only applies to 2D sets loaded with `load_tex_set`. The M3 viewer had shown
  model sets' 4-bit textures with the 2D rule (e.g. the letter atlas looked hollow); fixed.

## Stage geometry & loading (M7a)

- Loads go through a 64-entry request queue `g_load_queue` (16-byte requests), dispatched by type
  (`g_load_dispatch` @005e98f0). `load_request_model(id)` (type 0/1) loads **one model** by global id with
  a raw read at its offset in the pol file (no decompression) — this is how the sector-aligned **raw stage
  files** are used; `load_request_file(fileIndex)` (type 3) loads a whole LZ pol file + its tex set.
- Stage 1 geometry: `st1_01/03/04/05` and their `b`/`c` parts each cover a different area of one world-space
  scene and meet seamlessly; `st1_02` is small and inside `st1_01`'s area (likely an interior);
  `st1_1`/`st1_1b` are a huge backdrop (sky dome + several concentric rings of city wall — probably
  variants shown one at a time); `etc_1_*` are small local-space objects placed at runtime.
- Open: which pieces / backdrop variants are loaded when (likely driven by the event tables).

## Camera paths & the game camera (M7b)

- `cam/*.bin` (slots: names @004f3abc; per slot path-id list @004ddc44, count @004ddca4): u32 offset per
  path, data area at `4 + count·4`. Path = 7 i32 channel indices (×4 bytes into the data area):
  0–2 eye xyz, 3–5 look-at xyz, 6 roll (int; only if flag @00a110b0).
- Curve: `u16 capacity (power of 2), u16 searchDepth`, keys `{f32 t, value, outTangent, inTangent}`;
  `cam_curve_eval` = padded binary search + cubic Hermite (tangents per time unit). **Verified: every
  curve of all 14 camera files passes exactly through its keys** (test).
- Paths form a **route graph**: each path continues into those starting where it ends; branch points
  (Stage 1: 7, 10, 13; Stage 2: 6, 8, 9, 19, 38) are alternative routes, and paths with no neighbours are
  standalone event shots (Stage 2 has 30). The event script chooses the actual sequence.
- The exe's only COM objects are DirectPlay + DirectPlayLobby (networking) — there is **no video
  playback**; story scenes are real-time (characters + camera shots + voices + subtitles).
- `cp_st1.bin`: 23 paths (ids 48–70), 140–800 time units each. Playback assumes 1 unit = one 60 Hz frame
  (consistent with the frame-based engine; to confirm against a recording). The real order/timing of
  paths is driven by the event script (M9); the viewer plays them in id order.
- Angles (`look_angles`): d = eye − target, yaw = int16(trunc(atan2(dx,dz)·K)), h by quadrant,
  pitch = −int16(trunc(atan2(dy,h)·K)). View (`camera_build_matrices`) = Rz(−roll)·Rx(−pitch)·
  Ry(−yaw)·T(−eye) — this looks along **−z**; the device's fixed **D3D VIEW matrix is diag(1,1,−1)**
  (`device_state_init`), so the full view = game view · z-flip (a reflection, det −1). The game folds
  its view into each object's WORLD matrix.
- Projection (`projection_setup`): T(shake) · perspective(fov 0x1D3B → half-angle trunc(×0.5) ≈ 20.55°,
  i.e. 41.1° vertical, aspect 4/3, near 0.5, far 8000), D3D LH.
- **Correction to M4–M6 viewers:** they used a plain LookAtLH (no z-flip) and a cull mapping that was
  inverted relative to the real pipeline; the two errors cancelled for culling but every viewer showed
  a **mirror image**. Fixed: renderer maps D3DCULL_CCW → GL front = CW (verified with the exact game
  pipeline: correct faces culled), and all viewer cameras use the game's convention (`gameLookAt`).
  A letter "R" model now reads correctly.
- Device defaults (`device_state_init`): ZENABLE, ALPHAREF 1 / GE, COLORVERTEX 0, COLORKEYBLEND 0,
  diffuse/specular/ambient/emissive material source = material, CULL none, Gouraud — relevant for 7c.

## Lighting & fog (M7c)

- Scene inputs (updated each frame by `scene_light_update` @0044fee0): light colour `g_scene_light_colour`,
  intensity `g_scene_light_intensity`, direction from two Sega angles (`g_scene_light_pitch/yaw` →
  `light_dir_from_angles`: (0,0,1)·Rx(pitch)·Ry(yaw), then into camera space = D3D world space, because the
  game folds its camera into WORLD), fog start/end `g_scene_fog_start/end`, fog colour. Set by game and
  event code (not found as direct pointers in the event tables → event commands; M9).
- `light_setup_single`: s = colour × intensity; AMBIENT = trunc(s·255) per channel; light 0 directional,
  diffuse = specular = s × 1.4, light ambient = colour × 0.3; lights 1–15 off.
- Device defaults (`device_state_init`): LIGHTING on, COLORVERTEX 0, material sources = material, local viewer
  (D3D7 default), NORMALIZENORMALS off, SPECULARENABLE on, Gouraud (per-primitive flat via prim flags).
- Fog: LINEAR; **table fog** if the device supports it (caps bit @00849104 & 0x100) else vertex fog;
  FOGSTART/FOGEND = min/max(2·start, 2·end); FOGCOLOR via `fog_set_colour`; per mesh FOGENABLE = !TSP bit 23.
  The 129-entry table `fog_set` also builds is a Dreamcast leftover (PowerVR fog table), not used by D3D.
- Known examples: one mode sets colour (1, 0.2, 0.1) and fog −600..1800; boss scenes aim the light from the
  boss with tint (1, 0.78, 0.57).
- Port: `packages/formats/src/scenelight.ts`; renderer implements the D3D7 lighting equation (ambient =
  Ma·(Ga + La), diffuse = Md·Ld·max(N·L,0), specular with half-vector and local viewer, clamped; normals by
  inverse-transpose without renormalising), flat shading (D3D first vertex), linear W-based table fog.

## Dialogue: voices & subtitles (found while answering a user question)

- `say(dialogueId)` @004239a0: variant by player character (@00a39540: James / Gary / two players) via
  `g_dialogue_variants` → speech record `g_speech` (duration in 60 Hz frames, voice sound id, Japanese
  subtitle image) → plays the voice and starts `subtitle_task`, which shows up to 4 lines from
  `g_speech_lines` → `g_subtitle_lines` (text + "next line when remaining < N").
- Example: dialogue 1 = "We're meeting G over there.", 120 frames, separate James/Gary voices (01_J / 01_GA);
  dialogue 3 = two lines, 420 frames, switching at 130 remaining. Port: `packages/formats/src/dialogue.ts`.
- Open: sound id (e.g. 0x20000182) → WAV file mapping; which dialogue plays when = event script (M9).

## Event scripts (M9)

Port: `packages/formats/src/events.ts`; viewer: Events tab.
- **Loading:** files are raw with DC pointers; `comevtbl` at DC 0x0CEB5800, the stage file at DC 0x0CEB5A00
  (see the file-loading table). `comevtbl` words 0–13 point each mode at the stage table (mode 9 at
  0x0CEB5994 inside comevtbl).
- **Layout:** u32 block pointers (−1-terminated) → block = −1-terminated list: entry 0 = set-up (Stage 1
  block 0 points into comevtbl), entries 1… = scripts run in order. Commands are u32 words: opcode, then
  arguments.
- **Block order:** `g_evt_block_rules` @005e98b8[mode] gives 8-byte rules {kind, a, b, c}: kind 0 → a,
  kind 1 → [a, b, c][choice DAT_00a3b264], kind 2 → this + 1 (Stage 1's last block 14 → 15 = end).
  The route DAT_00a3b264 is reset to 0 by `FUN_0044ec10` every time the next script is taken (after the branch has
  used it), so a civilian's op 0x19 only counts for the block it is set in. Stage 1: block 1 (woman saved → 1 →
  block 9, else 10), block 9 (her killed → 0 → block 2 "There was nothing we could do", saved → 1 → block 7).
  Stage n uses mode n − 1 (rule counts equal block counts for all six stages).
- **Interpreter:** `evt_run` @0044e8b0 loops `g_evt_ops[op]()` until the yield flag DAT_00a3b860 is set.
  `evt_next_script` (0x4F) moves to the block's next script, or the next block by rule.
- **Command lengths** (bytes, op word included):
  - Most commands are fixed; the table is in events.ts.
  - Lists ending in −1: 0x01–0x0D except 0x0E, 0x0F–0x13, 0x72.
  - 0x60: 5 words, then (count, value) pairs until −1.
  - 0x49–0x4B: words until −2 (one list per player count).
  - 0x30/0x6C/0x6D: 8 + trunc(arg/16)·4 (inline data).
  - 0x20/0x24: by subcommand (5 and 9 → 20; 0–10 → 12; else 8; case 5 falls through into 4 in the
    exe).
  - 0x21/0x23/0x25/0x27: 16. 0x69: 8 if arg ≠ 0, else 12.
  - 0x00/0x2A/0x34/0x3C/0x4C never advance (unused).
  - **Verified:** all 458 scripts of the six stage files decode into whole commands ending on a
    terminator before the next script.
- **Identified commands:**
  - 0x2D `say(dialogue)` (u16 id), 0x2C skippable on/off, 0x41/0x42 wait until segment frame N (0 =
    wait for the timer), 0x4D segment start (resets the timer and RNG), 0x4E halt, 0x4F next script,
    0x71 return, 0x73 branch on game mode (≥ 100 = not equal).
  - 0x09/0x0A/0x72 spawn lists (pointers to records: type, …, position, angles).
  - Positioned spawn record (ops 0x09, 0x03 one-player, 0x07 two-player; handler @0041fe50): +0x00 object
    type (task table @005a741c), +0x04 param → obj +0x34 (| 1), +0x08 f32 xyz → obj +0x40, +0x14 i32 angles
    → obj +0x64, **+0x22 i16 hit points** → obj +0x11c/+0x11e (current/max; health bar = cur/max, dead
    below 1), **+0x24 signed byte skeleton** → obj +0x1f8 (index into `g_chr_skeletons`), +0x25 byte kind
    → obj +0x1310. Stage 1's opening wave: type 0x30 (`FUN_00441d80`), skeleton 7 `znsam2`, 100 HP.
    Type 0x30 replaces +0x1f8 with byte 0 of the data at obj +0x1394 unless it is 9; who sets +0x1394 for
    these objects is still open. Type 0x30's draw (`FUN_00442bc0`) scales ×2 (×1.8 for skeleton 14) only
    when DAT_00a3bac0 & 2.
    Type 0x30 starts motion obj +0x1b8 = 0x3f5 (`zom.bin#13`; 0x457 only when obj +0x1310 is already 4 — not for fresh spawns): frame 0
    puts the feet at y ≈ 0. Model front is local −Z (the unanimated pose has the feet turned to +Z). The
    body keeps the record's yaw; only node 2 (head, `FUN_00442c60`) turns toward the camera eye
    (DAT_00a396a0 ← DAT_00a149e0, +15 y), within ±0x4000 of body yaw − 0x8000, when obj +0x34 & 0x40000
    is clear. Object matrix (`FUN_0044c630`): translate, rotX(+0x64), rotZ(+0x6c), rotY(+0x68).
  - Ops 0x03/0x07 re-dispatch through @0059901c[DAT_00a10c04]; entry 3 = `FUN_00420120` → `FUN_00420050`
    per record, which also sets obj +0x1394 = record + 0x24 and +0x131a = record word 8. Type 0x30 reads
    from it: [0] skeleton (kept if 9), [1] kind → +0x1310, [2] behaviour → +0x1314 (`PTR_FUN_005a215c`).
    Stage 1: behaviour 18 (`FUN_00446700`) for the opening wave; **behaviour 26** (`FUN_00447380`) waits
    record +0x28 frames, then moves along an arc (`FUN_00437460`) to the target at record +0x2c..+0x34
    over +0x38 frames, playing motion 999 (0x3c4 if obj +0x34 & 0x1000000) — the blk4 zombie spawned at
    y 61 over a floor at 35. The blk1 kind-2 zombies (y 11, floor 1.86) also start in the air; kind 2's
    movement is not decoded yet.
  - Placed objects (type 0x41, `FUN_00454d30`): a 0x380-byte sub-object with task `PTR_FUN_005b52d4`
    [kind], placed at the record's pos/angles. Record +0x22 → sub-object +0x11c (the object is removed
    once the scene counter DAT_00a11850 has changed more than that many times, `FUN_00454a20`) and +0x294
    (model id for some kinds). Per-kind setup switch covers kinds 6–0x4d only (byte table @00455b8c,
    jump table @00455ae8, index kind − 6). The allocator `FUN_004beb60` zeroes only the first 0x34 bytes.
    Breakable sub-types @005b5b10 (12 bytes: prop type, prop motion, ?, ?, radius, height; 12 entries)
    feed obj +0x32c/+0x330/+0x124 (set for kind 0x2b from angle z).
    Stage 1 kinds → fixed model ids found in their code: 0 → 0x110d (common #200, round shadow),
    7 → 0x17ea (komono_st1 #8), 9 → 0x1284/0x1285 (kyoukai_garasu #0/#1), 41 → 0x961 (komono_st1 #0),
    44 → 0x10a1 (komono_7 #0) + shadow, 45 → 0x17e9 (komono_st1b #11), 57 → 0xd7f/0xd80 (komono_st1b
    #3/#4). Kind 4 (21 placements, `FUN_004590c0`): breakable — intact draws model +0x294 (unless −1),
    broken plays the prop skeleton (+0x32c type, +0x330 motion); where kind 4 gets those fields is open.
  - **Op 0x0B** (`FUN_00420120`, also entry 3 of @0059901c) spawns every record of its list through
    `spawn_record` @00420050 — same 10-word positioned records; not decoded by the player yet. Stage 1 block 0
    uses it for types 0x26, 0x22, 0x44 ×2, 0x20 ×4; block 1 for 0x33 ×2, 0x24 and some 0x30 zombies.
  - **The opening car** (players driving) = type 0x26 (`FUN_00485140`): record +0x22 (obj +0x11c) picks the
    scene variant 0–7; Stage 1 uses 1 (`FUN_004854b0`). Each frame it places itself on an **object path**
    chosen by the current camera path DAT_00a11a18: 0x30 (48) → path 0x11f, 0x31 → 0x120 (until camera time
    0x15d), 0x32 → 0x121 (+ door angle from it); time = camera time clamped to the path length
    (@00598508[path]). `FUN_0040e9a0(path, t, out[6])` samples 6 channels (x, y, z, rx, ry, rz) via
    `FUN_0040e7c0` from @005f1cd8[path] (channel indices) into the data @005f2afc[@004ddcd4[path]] —
    not the cam/ slot ids, format not decoded yet. Draw (matrix: translate, rotZ, rotY, rotX): body
    0x1603 + 0x1608, the steering wheel 0x8c9 and a rod 0x8fd (wobbling with sin(frame·0x200)), doors 0x1606/0x1607 and
    0x1604/0x1605 (rotY by obj +0x1338), wheels 0x1609 spinning +0x2000 per frame — `char_adv00.bin`
    #49–55 and #0, car_pl #8 (0x8fd = a rod / antenna, char_adv00 #0: rotX(−0x1c00), rotZ(trunc(sin(frame·0x200)·10240)),
    rotX(0x1c00); 0x8c9 = the steering wheel (car_pl #8); the players are not drawn by the car — see "The players' bodies"; dust 0x8ff + frame % 12 at the four wheels, right side mirrored by scale
    (−1, 1, 1)). Object paths are in **cam/op_stN.bin** (cam slots 15–23, same format as the camera files,
    6 channels); Stage 1 paths 0x11f–0x121 = op_st1 local 0–2, lengths @00598508 = 280 / 350 / 150.
    Ported: `packages/engine/src/opencar.ts`. Type 0x33 (`FUN_004216f0` → `FUN_004218f0`) is another car type.
  - **The daemon in the opening** (corrected 2026-11-23 — first noted as "the players") = type 0x22
    (`FUN_004b4330`, op 0x0B): body = skeleton 0x45 (69, char_adv04: the red winged demon, boss1 motions)
    with motion = record +0x26, wings = a sub-object (obj +0x13b4) with skeleton 0x46 (70, 7 joints, bat
    motions), motion 0x10. It speaks the fly-over lines ("I've already taken care of G."). Kind
    (record +0x25) 0 → behaviours @005eb3b4[obj +0x1314]: **0** (`FUN_004b4510`, fly-over): placed at
    (−406, 152.5, 142.4) yaw 0x717f (on a rooftop); camera time 70 → motion 0x448 blend 5 (+voice 0x4317a9); motion end → 0x444 (1092, hard switch; corrected); not drawn while waiting for time 170;
    time 170 → voice 0x4517a9; then follows object path 0x122 at camera time until the title card ends
    (DAT_00a397b8) → behaviour **1** (`FUN_004b4680`): camera path 0x31 → path 0x123 (t 250 → motion 1098
    blend 8; t 280 → motion 1103 blend 3, then 1098 when it ends), 0x32 → path 0x124 (t 180 voice, t 240 →
    motion 1099, then 1098); ends when the camera reaches record+0x24 +6 (path) / +8 (time). Drawn by
    `FUN_004b6d70`: the body's skeleton, then the wings placed by the body's stored node matrix (+0x2c8)
    with angles from it (`FUN_0040c040`), the wings' motion from @0058f970[state +0x1354]. Motion change with blending:
    `FUN_00475900(motion state, id, start, blend)`; hard switch `FUN_00475890`. Not ported yet; not drawn
    while the title card is up.
  - 0x0E set slot xyz (a11880).
  - 0x20–0x27: two families of view/parameter commands with subcommands (camera/light? → 9b).
- **What the script controls (decoded while building the player, `evtplayer.ts`):**
  - **Camera** — 0x30 `camera` (0x6C/0x6D: one-/two-player only) queues a camera command: arg = mode, and
    its high nibble = parameter word count. `cam_queue_run` @0040ca70 copies the parameters to
    0xA14AA4… and runs the mode handler from table @005a2a30; the next command runs in the same frame.
    - Mode 0x40 [start, end, pathId, flags]: play camera path `pathId` (global id; Stage 1 = 48–70 =
      local 0–22). Camera time DAT_00a14a30 = start (−1 = keep) and +1 per frame up to end
      (FUN_0040dc20/0040dcd0); start = end jumps; flags & 2 stores the path to resume after the fight
      (FUN_0040dba0).
    - Mode 0x21 [n]: hand the camera to the fight (gameplay).
    - Modes 0x11 / 0x12 / 0x14 / 0x60: screen effect (FUN_0040e2c0), player state, view player, look-at.
      Corrected 2026-11-26: the mode table @005a2a30 is indexed by the high nibble (sub-tables: 0x1X @005a2a08,
      0x2X @005a2a20, 0x4X @005a2a28, 0x6X @005a2a2c). 0x10 `FUN_0040df20` player 1's body shown (bit 0),
      0x11 `FUN_0040dda0` screen effect, 0x12 `FUN_0040de70` the players' body routine @005b9900[n], 0x13
      `FUN_0040d9a0`, 0x14 `FUN_0040ded0` DAT_00a39440 = n, 0x15 `FUN_0040e020` eye glide, 0x20 `FUN_0040da30` path,
      0x21 `FUN_0040de00` fight.
  - **Waits:**
    - 0x41 N: continue once N < camera time.
    - 0x41 0: wait until the shot has < 1 frame left (DAT_00a39468).
    - 0x42 N: wait N frames.
    - 0x40: wait while camera commands are pending (DAT_00a11924).
    - A wait reached mid-frame always yields once first (yield flag DAT_00a3b860 persists across
      frames). 0x4F does not yield.
  - **Light & fog:**
    - 0x20 sets immediately. Subs 0/1 fog start/end (pointer to a float); 2/3/4/5 fog colour (0–255,
      packed into FOGCOLOR by FUN_00451470); 6/7/8/9 light colour (pointers); 10 intensity.
    - 0x23 fades the same values, using {active, current, target, step} records @00a3b3a0 stepped by
      FUN_00450240 (step per frame).
    - 0x18 sets the light direction (pitch, yaw). 0x24/0x27/0x19 do the same for a second set
      @00a14140.
  - **Sound:**
    - 0x38/0x3A play a sound (FUN_00495660); 0x39/0x3B repeat one.
    - 0x50–0x57 are sound/bank commands. 0x5D/0x5F: music/stream.
  - **Screen:** 0x61 screen mode (FUN_004b1510).
- **Stage 1 block 0 as played:**
  - Light fades in; path 48 fly-over (230 frames), skippable from camera time 21.
  - Fade to black (fog closes in, light → 0).
  - Path 49 with "We're meeting G over there." at camera time 6.
  - Lines 2–3 on path 49, then path 50 in three pieces with lines 4–6.
  - First fight (camera mode 0x21 [4]), then block 1.
  - Matches the user's video notes. Title card (≈3 s black card) not yet located: candidates are
    camera mode 0x11 [1] and `screen_mode 0 25`.
- **Stage 1 shape:**
  - Block 0 (opening): skippable scene → `say(1)` "We're meeting G over there." → skippable scene with
    lines 2–5 → line 6.
  - Block 1 has two skippable scenes. Block 14 is the final one (lines 24–40).
  - Branches: block 1 → 10 | 9, block 4 → 6 | 13, block 6 → 11 | 5, block 9 → 2 | 7 | 12 (by choice).

## Props (M7d)

Port: `packages/formats/src/prop.ts`; viewer: Props tab.
- **Skeletons:** `g_prop_skeletons` @004f7f0c (30 types). Root: +6 i16 child count, +8 PropNode*[].
  PropNode: +0 i32 global model id, +4 i16 joint (1-based; < 1 = no transform and not drawn, though its
  children are), +6 i16 child count, +8 PropNode*[]. **No rest offsets**: every joint's position comes
  from the motion, relative to its parent. `g_prop_joint_counts` @004f7f84 holds n (frames hold n − 1
  joints); `g_prop_interp_mode` @004f7fc0.
- **Motion:** u32 stored-frame count, then frames of `(18n − 15) & ~3` = align4(18·(n − 1)) bytes:
  (n − 1) × f32 xyz, then (n − 1) × i16 rx,ry,rz. Same `g_motion_frames` table and `mot/` files as
  characters (mostly `komono*.bin`; some stored raw rather than LZ).
- **Playback** (`prop_skel_draw` @00454680, `prop_joint_transform` @00454290): the object holds {type,
  motion, f, prev} (+0x32C… in game objects); f ≥ F − 1 wraps to 0, f < 0 to F − 2.
  - Mode 0: stored frame f.
  - Modes 1 and 2: even f uses stored frame f/2. Odd f uses halfway between f/2 and f/2 + 1 (or frame 0
    on the last frame when playing forward): position (b − a)·0.5 + a; angles a + trunc(wrap(b − a)/2).
  - Mode 2: when all three angle deltas exceed 0x3000 (and f > 1), the exe blends rotation matrices with
    FUN_00476550 (not ported yet; approximated by a quaternion slerp).
  - Joint matrix: T(pos), then rotZ, rotY, rotX (premultiplying), × parent.
  - Model 0x110B flickers (uniform scale (rand() % 11)·0.01 + 0.27).
  - Game objects advance f by 1 or 2 per tick, depending on the object.
- **Pairings** (`GAME_PROP_MOTIONS`): from object set-up code (literal type/motion stores) and
  {type, motion, …} 12-byte records @005b5b10. A test checks that every pairing fits the layout exactly.
- **Water #28** = 6 one-sided translucent cards (droplet rings, texture mostly transparent, mesh alpha 0.7,
  culled like everything else): invisible from behind. The Props tab shows them with culling off or
  after rotating the view; in the game the owner object presumably faces them towards the camera (M9).
- **Checked visually:** at frame 0 props are intact objects (barrels, gates, window panes, cell grate,
  cabinets, chairs, pots, the full door #15). Glass #8 shatters into shards; door types #12–14 are
  splinter debris.
- **Open:**
  - #16 `garasu` is mode 0 with its only fitting motion (506, 37 stored frames for F = 72): read
    directly, the frames run past the end, so its owner probably steps or limits f differently.
  - #29 (letter boxes + `komono_2`, n = 46): no motion fits.
  - #4, #18, #21, #24: pairing not yet seen in code (the viewer uses the size match).
  - The mode-2 matrix blend is not yet exact.
- **Placement:** prop positions are small and local, so the owning game object places each prop (its
  position, angles and when it starts). Those objects are spawned by the event script → M9.
- **Cars** are not props. `FUN_004218f0` assembles one from parts: the body at the object's position and
  angles, plus wheels at fixed offsets spinning +0x2000 per frame. Models: `car_pl` (0x8C1…, 0x8FC wheel),
  `car_2` (0x1E4F…). A script record (+0x1394) gives a trigger time; at that time the car spawns an
  explosion effect (FUN_00412010, effect 0x44/0x45) and sound, then animates a burning sequence of models
  (0x1D71–0x1D98). Spawning and route come from events → M9.

## Skippable scenes & the "skip" sign (found while answering a user question)

- The sign is not a string: it is **sprite 0x20F** → texture set `scr_common.bin` (set 0x164) texture 23,
  256×32, global texture id 0x752. Sprite tables: `g_sprite_set` @005c1258 (set index per sprite id,
  0xF74 ids) and `g_sprite_tex` @005c5028 (texture id per sprite id); drawn by `sprite_draw` @004940a0
  → FUN_00493cb0 → FUN_004c4e40.
- Drawn by `skip_task` @00423da0 (started by FUN_00423d80) at **x = 384, y = 18** (640×480 screen), depth
  0.99, scale 1; **blinks**: visible while `frame % 60 < 45` (45 on / 15 off); hidden when
  DAT_00a3e760 == 2 (mode not yet identified).
- The event script turns skipping on/off with **event opcode 0x2C** (`evt_op_skippable` @0044f900, one
  u32 argument; script pointer DAT_00a39668). Opcode table `g_evt_ops` @005a2a4c (117 entries).
  On: DAT_00a11a38 = 1. Enter (input bit 8 for P1, 0x80000 for P2, FUN_004840a0) sets DAT_00a10c18; the
  task then sets the skip flags DAT_00a11a14 / DAT_00a1112c (subtitles stop) and calls FUN_00496670.
- **What a skip does** (ported in `evtplayer.ts` `skip()`): `skip_task` sets DAT_00a14a68 (shot end) =
  DAT_00a14a64 (shot time), so the running path shot ends this frame (`FUN_0040dcd0`: done when end ≤ time).
  While DAT_00a11a14 is set: 0x30 camera commands are not queued (`FUN_0044f310`), the waits 0x40
  (`FUN_0044f5a0`), 0x41 (`FUN_0044f5e0`), 0x42 (`FUN_0044f650`) and 0x74 (`FUN_0044fdc0`) pass at once,
  sounds 0x3A/0x3B are not played and 0x2E stops the voice (`FUN_00495660(0x80000002)`), subtitles end
  (`FUN_004238c0`). The script therefore runs to the scene's 0x2C 0, which clears the flag. DAT_00a1112c
  lasts one frame (cleared by `FUN_00423e40`) and tells scene objects to finish (e.g. `FUN_00440990`).
- Cut-scene objects spawned from `comevtbl` records (event op 0x0A): type 0x63 = `skip_task_start` (every
  skippable scene starts with it), type 0x60 = FUN_00422c00 at the scene's end = the **chapter title card** (corrected
  2026-11-23; not "HUD on"): sets DAT_00a14048 |= 0x20 (the opening car and a few other objects hide), shows the
  stage's title sprites (Stage 1: 0x210–0x217, layout FUN_004241b0) for 0xB4 frames — Enter ends it once fewer
  than 0xA0 are left — then clears the bit, sets DAT_00a397b8 = 1 and ends. The script waits for that with
  **op 0x45 248** (`FUN_0044f7f0`: wait until flag byte DAT_00a396c0[N] != 0; 0xa396c0 + 248 = 0xa397b8), so camera
  path 49 starts only after the card. Object task table @00a11180 is filled from
  {type, fn} pairs @005a741c (FUN_0044e730).
- **Letterbox bars** in cut scenes (user: they slide out at a scene's end, not vanish): drawing code still not
  found. Ruled out (2026-11-23): event op 0x2C (`FUN_0044f900` only sets DAT_00a11a38 / DAT_00a1112c / DAT_00a11a14),
  `skip_task`, the subtitle tasks (FUN_004238c0 / 004239a0 / 00423cf0), D3D SetViewport (never called), any
  untextured 2D draw (every 2D quad is a textured sprite: FUN_00493c00 / 00493cb0 → FUN_004c4e40 → FUN_004c0320),
  sprite draws centred at x = 320 or stretched ≥ 8× (only 0xE36, a full-screen dim in FUN_00498fb0). Next
  candidates: sprites with computed y / scale, a 3D model in front of the camera. The PLAY screen slides the
  bars over 20 frames (provisional).
- **Frame clear = black**: the D3DX context (`DAT_008491e0`, ID3DXContext: +0x14 device, +0x44 RestoreSurfaces,
  +0x48 Resize, +0x4c UpdateFrame, +0x54 Clear, +0x58 SetClearColor) gets SetClearColor(FUN_004bdb00(@008491d0 =
  0, 0, 0, 1)) once at start-up (FUN_004bcec0); every frame `FUN_004bf3c0` = BeginScene + Clear(3) (target + Z).
  Never the fog colour — where nothing is drawn (title card, sky off) the screen is black. The Stage tab shows 60 px bars (640×360 picture) while the scene is
  skippable — **height provisional**, to measure from the user's video.
- `evt/*.bin` are **stored raw** (not LZ) and contain Dreamcast RAM pointers (0x0CEBxxxx), so they need
  relocation (M9). Stage 1 has **5 skippable scenes**: 0x2C on/off at offsets 0x24C/0x268, 0x468/0x530,
  0xF18/0x102C, 0x119C/0x1210, 0x64BC/0x6654. Each "on" follows the same command `… 0A 0CEB5854 FFFFFFFF`.

## Reference observations from the original game (user)

- **Stage 1 opening** (from a gameplay video of the original): camera path 0 (aerial fly-over) → **chapter
  title card** → camera path 1. Consistent with the data: path 0 has no geometric continuation (a cut).
- **Chapter title card** = 2D overlay from `tex/scr_chapter_st1` (9 textures, 4-bit palette, 2D-set palette
  rule): clean serif "The First Chapter" / "A Prelude", grainy copies, dripping scrawled versions and
  "序曲"; the game overlays and jitters these layers (doubled, shaky text — `gameplay/cutscene/1/1.png`).
  One set per stage (`scr_chapter_st1`…`st6`). Effect code to be traced in M9b. Stays ≈3 s (user).
- **Path 1** carries the first line, subtitle "We're meeting G over there." — the first subtitle string in
  the exe (@0059b294); voice `sound/voice/st1/01_J.wav` (James) / `01_GA.wav` (Gary), chosen by player
  character (the subtitle table has James/Gary variants too).
- **Cut scene between path 6 and path 7** (user). Path 6 ends exactly where path 7 starts, so the route is
  paused for the scene and resumes in place; Stage 1's standalone shots (paths 16–22) are candidates for
  that scene's camera cuts.
- **Cut scenes show "Press the Enter key to skip"** in the top-right corner (user) — found in the exe, see
  "Skippable scenes" above.

## How these claims are checked

`packages/formats/test/notes.test.ts` re-checks the notes against the user's own install
(`TTOTD_DIR=~/Downloads/TTOTD npm test`): exe constants and code bytes, path/save tables, word XOR,
size limits, evt pointer targets. LZ claims are covered by `real-data.test.ts`.

## Open questions

- Loader for `raw` stage pol/tex (sector streaming).
- What enables the fixed RNG seed (`FUN_0047ed90`) and where `g_rng_counter` advances.
- `myth.acm` / `mythxpak.exe` (installer unpacker; `myth.acm` not referenced by name in the exe).
- Settings INI name/keys (`read_ini` @004be890).
- Software UV mirror fold in `model_draw` — which device-caps bit (`DAT_00849128 & 2`) enables it.
- Lighting: `light_setup_single` @004c2bb0 sets D3DRS_AMBIENT (0x8B) from three floats and one
  D3DLIGHT7 @0087a6d0 (direction/colours from globals @0087a740.., scaled by constants @004f100c,
  @004dd4a8), enables light 0, disables 1–15. `light_setup_multi` @004c3490 (object flag 0x4000000)
  sets ambient from @0087ade0 and up to 16 D3DLIGHT7s from @0087a760 (stride 0x68), enabled per
  flag @0087ae6c. Open: who writes these values (per stage / event) — trace in M7. Fog render
  states (FOGCOLOR 0x22, FOGSTART/END 0x24/0x25) are set around @004c4xxx — also M7.

## Object motion system (ported 2026-11-23: `packages/engine/src/core/rig.ts`)

Game objects animate through a motion state at obj +0x198 (`FUN_004742a0` set-up, drawn by `FUN_00474ff0` →
`FUN_00475030`). Not the same code as the sequential playback of the Characters tab (`FUN_00472e10`, used via
`FUN_00473380`).
- State: [0] counter (the object adds 1 after drawing), [2] frame, [4] previous stored index, [6] stored index,
  [8] motion id, [10] blend start, byte +0x30 blend length (N + 1), byte +0x37 flags (1 blending, 0x20 half
  frame), +0x60 skeleton, +0x64 flags (1 draw, 2 root motion, 8, 0x10 root y too), +0x68 object rotation order
  (5: Z, Y, X; 1: X, Z, Y), +0x116c size (skeleton 0x1e 0.6, 0x1f 0.7, 0x20–0x38 0.9, else 1), +0x1158 per-node
  draw hook, +0x1160 last root position. Per joint a 0x90 block at +0x78: +0 model, +4 current angles,
  +0x10 from, +0x1c to, +0x28 world matrix.
- Step (`FUN_00475100`): f = counter % (F + 1); odd f (≠ F) shows halfway between stored frames f/2 and f/2 + 1
  (flag 0x20, t = 0.5); even f shows stored frame f/2. While blending (`FUN_00475900(state, id, start, N)`: from =
  current pose, to = target frame; start = counter − 1, length N + 1), t = (counter − start) / (N + 1) until
  counter − start = N + 2, then counter = start frame + 1.
- Root (`FUN_00474880`, `FUN_00474bb0`): position lerps; with root motion the root's x/z travel since the last
  frame (transformed by the object's rotation and size) moves the object (`obj +0x40`), and only root y is drawn.
  Joints (`FUN_00475660`): half frames lerp angles the short way (d = (b − a) & 0xffff; > 32768 → − 65536;
  trunc(d·t + a)); blends use `FUN_00476550`: rotation from→to split into a swing of the Y axis (angle θ
  around (vz, 0, −vx)) and a twist around Y (φ), applied as rotAxis(trunc(θ·t)) then rotY(trunc(φ·t)), turned
  back into angles by `FUN_0040c040`. Hard switch `FUN_00475890`: counter = frame = 0, no blend.
- Spawn lists: op 0x03 runs only with one player, 0x07 only with two (`FUN_0041fdd0` / `FUN_0041fe10`,
  DAT_00a3b844); Stage 1 lists each wave under both.
- Zombie behaviour 18 (`FUN_00446700`): play motion record +0x28 (the opening wave: 1053, 1052, 1064), wait
  until camera time = record +0x2c (469), then behaviour = record +0x27 (1, the attack — not ported).
  Leap (behaviour 26) as noted above; velocity is zeroed on landing (`FUN_0043cf20`). The landing height comes
  from the floor: after drawing, `FUN_00445a40` (via @005a2234) casts down into the stage collision
  (`FUN_00437100` → `FUN_0040fad0`) and puts the zombie on the floor (`FUN_00413410`) — collision is not ported,
  so the jump variant (motion 0x3c4, which drifts during its 26-frame crouch) lands too low for now.

## Chapter title card graphics (ported 2026-11-23: `objects/t60-titlecard.ts`)

- `FUN_00422c00` (type 0x60) draws, every frame of its 0xB4, `FUN_004241b0(190, 80, 400, 350)` for Stage 1
  (sprite ids @005fa5b0… = 0x210–0x217; other stages use other ids/points — `DAT_00a10c08` cases 1–5).
  Animation state @005fa4b0 (`FUN_00424110` resets it): counter @005fa4c0, phase @005fa4cc, scales/alphas.
  Phases: 0 (frames 0–14) two title halves zoom 1.5×→1 with doubled copies 4.5×/6×→1; 1 (15–45) copies grow
  and fade, sprites 7 and 4 fade in; 2 (46–85) flicker through 5/2/6/3/0/1 then fade; 3 (86–115) nothing;
  4 (116–170) 6/3 grow and fade while 7/4 fade in, then squash-and-stretch of 0/1.
- Sprite draw `FUN_004ac0e0(id, x, y, z, sx, sy, alpha)` → `FUN_00493cb0` → `FUN_004c4e40` (queues a quad;
  alpha → colour byte) → corners in `FUN_004c0320`: half-size = texture × scale / 2, corner table @005eb938
  {(1,3),(3,3),(1,1),(3,1)} minus the anchor (flags & 3, flags >> 2 & 3); flags 10 → anchor (2,2) = centred,
  flags 0 → (1,1) = top-left. Sprites 0x210–0x217 → scr_chapter_st1 textures 0–7 (global ids 0x774–0x77b).
- Extra sprite 0x498 (texture 8) when DAT_00a3bb40 high word = 1: not ported.

## Skin pieces (ported 2026-11-23: `formats/src/skin.ts`, `engine/src/core/rig.ts` skinItems)

Found from the user's report that znsam2's belly showed the background (the original: solid skin to the belt).
Characters have extra **skin models** whose vertices follow two joints, filling the joins between rigid parts;
84 pieces on 64 skeletons (znsam2: the belly, model 0x2298 = znsam2 #2; the daemon: its waist; the wings: two).
  zskamere (skeleton 0x17, user report): piece 0 = the belly (0x2378 = zskamere #2) uses draw function 0x490290,
  identical to 0x490280 (FUN_00490240(piece, 1) → group A0) — was skipped as "unknown". Piece 1 is a chain of 8
  models (FUN_004902a0 → FUN_00490410: each segment's vertices from the previous one's) set up only when
  DAT_00a39f80 == 4; not ported. Skeletons 0x1f / 0x46 / 0x4e list no draw function (never drawn).
- `FUN_004742a0` reads @0055ac90[skeleton] → {count, piece*[]}; `FUN_00475030` after the joints loops the pieces:
  `FUN_0048f910` (once) copies the piece and the joint numbers (@0051916c + piece·0x14: A0, A1, B0, B1, reference;
  other tables for skeletons 0x0e, 0x1f/0x46/0x4e, 0x41, 0x4c, 0x53) and relocates the skin data
  (`FUN_00490710`: slots of −1-terminated byte offsets of vertex records in the model); then the skeleton's draw
  function @00519a78: 0x490280 = group A0, 0x490230 = B0, 0x48fca0 = A0 A1 B0 B1 (`FUN_0048fd70` each), then
  `FUN_0048ff30` draws the model at the reference joint (most skeletons: plain draw).
- `FUN_0048fd70`: L = joint · reference⁻¹; for every slot whose byte in the group's list is ≥ 0, entry =
  position + normal (0x18 bytes) → position·L, normal·L written into the model's vertex records
  (`FUN_00490870` / `FUN_004908c0`, x and normal z with bit 0 set). znsam2: 16 slots, 8 follow the torso
  (joint 1), the rest stay as modelled in the waist's space (joint 9).
- Not ported: skeleton 0x17's own functions (0x490290 / 0x490410) and skeleton 0x4c's variant writers.

## Stage areas & sky (ported 2026-11-23: `formats/src/stagedraw.ts`, `engine/src/objects/sky.ts`)

- **Stage scenery** is drawn by the task `FUN_004031b0` (created by `FUN_004033c0`), not "all st files": per stage
  an area table @00597668[stage−1] (0x18-byte entries of i16 indexes, −1 ends) into a model list
  @005976a0[stage−1] (u32: model id | flags << 16; flag 2 = light group 7 via FUN_004c0260). The current area is
  DAT_00a11124, set by **event op 0x29** (`FUN_00403560`; also unloads the old area's models, `FUN_004034d0`);
  **op 0x28** preloads an area (`FUN_004035a0` → `FUN_00403440`). Each model is culled by a sphere test
  (FUN_00410a20). Nothing is drawn while DAT_00a14048 & 0x20 (the title card). Special cases: model 0x18dc
  (areas 2/3 also draw 0x1401, 0x13ff), 0x19cc, 0x1d1a. Stage 1: 13 areas (area 1 = st1_01 + st1_01b …);
  `st1_1.bin` / `st1_1b.bin` are libraries (skies, distant scenery, props) — never in the area lists.
- **Sky**: task `FUN_0047ede0` (created by `FUN_0047efe0`). Row = DAT_00a118d4 (**op 0x1b**), mode = DAT_00a3e764
  (**op 0x1c**: 0 off, 1 on and turning, 2 on and still). Table @005b93c0, 16 bytes: i16 sky model, i16 layer,
  f32 height, i32 spin, i32 start angle. Drawn at the camera eye + height, rotY(angle) (row 5: rotZ(0x8000)
  then rotY(−angle) — upside down), scale 1.2, then the layer at the eye. Stage 1: row 5 for the fly-over (the
  dome lies below the street and shows through the translucent wet-road meshes, e.g. st1_01 mesh 284), off
  before the title card, row 4 afterwards.
- **Wet-street reflections** are geometry: `st1_01b` (area 1's 0x18b2) is a mirrored copy of the street's
  buildings, bridge and lamps below y = 0 (y −147…4), seen through the translucent puddle meshes of st1_01.
  It only shows because translucent meshes of *all* models are deferred until every opaque mesh is drawn
  (`model_draw` pushes the model with priority DAT_0087a66c & 0xf and depth DAT_0087a6b4 = the largest
  view-space z of its translucent meshes' centres; `model_draw_deferred` qsorts by priority, then far to near,
  `FUN_004c12c0`). Drawing opaque + translucent model by model hides the reflection behind the puddles' depth.
  **Correction (machine code @004c07a9 / @004c0850):** the depth starts at +FLT_MAX and is only raised, so all keys are
  equal: within a priority the models are drawn as they came, not far to near.
  Port: `Renderer.draw({ pass })` + `hasTranslucent` in the game screen (priority not ported: all 8 so far). Rows 8/10/11 have their own placement (not ported).
- Ops 0x1d (DAT_00a3b804), 0x1e (DAT_00a3b438), 0x1f (DAT_00a3e7b4) set other display globals (not traced yet).

## Zombie behaviours (type 0x30; behaviour table @005a215c[obj +0x1314], state +0x1316)

- **1 `FUN_00444520` approach**: each frame two crt_rand; motion = set[2 + bit 27 of obj +0x34] (walk / fast
  walk; set = @005a2330[skeleton][kind = obj +0x1310]) blended in over 10 frames from a random frame (FUN_00443860);
  band = `FUN_00445750` (ground distance to the player DAT_00a396a0/a8 against row obj +0x1323 of DAT_00a11880:
  1 ≤ near < 2 ≤ mid < 3 ≤ far < 4; also sets +0x135c from DAT_00a3b7f0..f8). Band 1 → behaviour 2. Else turn
  (`FUN_004372a0`) towards the player + rotY(ftol(player y))·(0, 0, 1.5) at (1 + 1.5·bit27)·416 per frame
  (`FUN_004371d0` short-way step). Bands 2–4 with +0x135c ≤ (char)+0x1321 → behaviour 5; kind 8 → 0x21
  (FUN_00447ff0). Walking itself is the walk motion's root motion.
- **2 `FUN_00444770` stand**: if skeleton ≠ 0, no flag 0x40400 and closer than near − 1 → behaviour 4 (back off).
  Else, when allowed (no flag 0x400, +0x135c > +0x1321, +0x1322 < 3, timer +0x1340 < 1), `FUN_00444e90` asks for
  the player's attack slot (DAT_00a11840[player], one attacker each; obj +0x121 = target player) → behaviour 3
  (kind 4 → 0x34). Otherwise idle set[0] (random start 0–4, voice 0x1917a9) and turn to the player by 0x40
  (`FUN_00437250`). Skeleton 1 / 0x13 / 0x14 first pick a set by which arm parts remain (FUN_00444970).
- **3 `FUN_00444ac0` attack**: attack row from @005a2434 / @005a258c per skeleton & set (random of 10 by
  damage state +0x131c & 7); walks to the attack point (+0x13e8), plays the attack, hits at a frame
  (FUN_00445590), then → 4. **4 `FUN_00444ce0` back off**: set[4] motion, moves to the saved spot +0x13dc for up to
  0xF0 frames / until past near, → 2. Ported 2026-11-23 (one-player rules), details below.
- **Attack details**: `FUN_00444e90` (1P, DAT_00a3b844 = 1): nothing if DAT_00a11a78 (an off-screen attacker
  holds the lock); target = player DAT_00a39540 if its slot DAT_00a11840[p] is 0; `FUN_00437180` (player in the
  fight: DAT_00a39448 = 2 and player state DAT_00a143c2[p·0x104] = 5) else none; `FUN_00436fa0` (on screen: view
  x/z, y/z bounds) — if off screen sets +0x1370 0x20000 and the lock; slot = 1. Released by `FUN_00445620`
  (end of 4; also clears the lock). Attack counts DAT_00a3b7f0/f4/f8 = 2/3/4 (`FUN_00420480`; event "ZXAT2" sets
  them) are only compared with +0x1321 = −1.
  Behaviour 3: state 0 picks row = byte @005a2434[skel][set] + ((rand >> 4) % 10 + (+0x131c & 7)·10)·4; row @005a258c
  [skel][set] + row·16 = {i16 attack, i16 approach, f32 distance, i16 hit frame, i16 damage, u16 arms}. State 1:
  `FUN_00445000` (1P: heading straight at the player, attack point +0x13e8 = player) — farther than distance →
  approach motion (blend 10); else attack motion (blend 5), +0x1370 |= 0x80000, voice (one rand), save the spot
  +0x13dc once (flag 0x40000). State 2: on the hit frame `FUN_00445590` → `FUN_004846d0(player, obj +0x34 &
  0x2000000 ? 0 : 1, damage)` unless all needed arms are lost; motion end → 4. Hooks @005a2240/44 = effects for
  kind 6 only. znsam2 set 0: row 2 = attack 0x42e, approach 0x401, 26, hit frame 55, damage 9 (row 3, one arm
  lost: 0x410, 25, 62, 7). The swing's root motion lunges to ~10 from the camera.
  Behaviour 4: set[4] (znsam2 0x429) from a random frame 0–4; `FUN_00437360` turns towards the saved spot with
  step −0x40 (sign by +0x1370 0x400000) — i.e. keeps its back to it while the motion walks it backwards; ends when
  > 0xF0 frames or farther than near from the attack point (kind 4: 0.7·near), not mid-0x11d.
- Bands: defaults @004dec80 copied at stage start (`FUN_0044eab0`), row 0 = 25 / 38 / 51; event **op 0x0E**
  (`FUN_00420430`) sets a row (Stage 1 does not use it). Set-up `FUN_00441d80`: +0x1310 = record kind, +0x1323 = 2
  for skeleton 0 else 0, +0x1321 = −1, motion 0x3f5 (0x457 for kind 4).
- Player position DAT_00a396a0 ← DAT_00a149e0 = the camera eye (FUN_0040d5b0 samples the camera path, blended
  (1·new + 15·old)/16 only during camera transitions, FUN_0040c4c0).

## Typing: words, word boxes, targeting (M10c research, 2026-11-23)

- **Who gets a box**: `spawn_record` (FUN_00420050) creates a word-box task (`FUN_004b2a30`, 0x2ac bytes,
  box +0x20 = owner) when @005a2848[type] ≠ 0 and the game mode DAT_00a3b858 ∈ {5, 6, 9} (typing modes); owner
  +0x194 = that value | 0x30000000 (word flags). Zombie 0x30 → 1, 0x31 → 4, daemon 0x22 → 0x4000804; 0x20, 0x24,
  0x25, 0x33, 0x41, 0x44 → none. Owner +0x11c = record hp (1 → flags |= 0x14, 2 → |= 0x24: short-word categories).
  Props with words: FUN_00454d30 (@005b5410[kind]). Bosses create their own boxes.
- **Word for a box** (`FUN_004b1ef0` → `FUN_004b1f80`, first frame the box may show): category from
  `FUN_004b2400` (flags 0x10 → 0, 0x20 → 1, 0xc0/0x100 → 5, else the current default DAT_00839cc0); list by
  category (`FUN_004b3f80`, 12-byte records = word-file records): 0 @0058f0e8 (count @0058f928 & 0xff), 1
  PTR @005eaaa0 (count @005eaaa4), 2 the loaded word file (DAT_00846d30, count DAT_00846d2c), 3 @0058f410,
  4 @0058f510, 5 @0058f658. Index = `FUN_004b19f0(lo, n)`: rand % (n − lo) + lo, retried (16×) while in the last
  16 picks (DAT_00839cc4 ring). Accept only if the first character code differs from every other box slot's
  (`FUN_004b23a0`, 14 slots DAT_00839c80, slot = owner +0x3c); up to 16 random tries, then downwards from the end.
  Box +0x50 = word line, +0x9e = record i16, +0x9c = record flags (high half of `value`), +0xa4 = width.
- **Word level** — event **op 0x61 (group, time budget)** → `FUN_004b1510` (also called by bosses / code):
  `FUN_004b16b0(budget, 0)`: p = budget · DAT_005ea9e4 (0.1; modes 0/1: @0058e410[DAT_00a3c1e0] · K, set in
  FUN_004aea10) · (1.2 unless language DAT_005ea730 = 'A'); p ≤ 15 → p + @005ea6c8[rank]; 15 < p ≤ 30 → p +
  @005ea6d8[rank]; above → p · (1 + @005ea688[rank] · k) with k by band (45/65/85/120/150/180/210/240); clamp
  [DAT_00839ca8, 2000]; < 3 → 0; level = min(19, trunc((p + 5) × 0.1)) (corrected 2026-11-24, see "Lives and rank"). Level < 0 → category 0, 0 → category 1, > 0 →
  category 2 with `word/` file @005eaaac[group] + level − 1 (`load_word_list`). Budget −2 = random file of the
  group (FUN_004b4080 count). Stage 1 uses op 0x61 `0 25`, `0 50`, `0 100`, `0 150`, `2 −2`; op 0x0F sets the
  attack counts DAT_00a3b7f0.. (Stage 1: `1 2 3`, `2 3 4`, `3 3 4`).
- **Rank** DAT_00a3b856 (`FUN_00437c60`, capped 12 in Stage 1 (DAT_00a10c08 = 0), 14 in Stage 2): starts at
  @004f43cc[difficulty DAT_00a3b99c] (−3, −1, 1, 4, 8) + 4·players (FUN_00409f70; FUN_00451fc0 sets 1), +1 every
  0x708 frames (+2 with ≥ 4 lives), + DAT_00a11d14 (performance), clamped 0–15 (FUN_00451ff0).
- **Checked again 2026-12-25 (word selection, function by function)**, ported then: the difficulty's scale @0058e410
  (0.6 0.8 1 1 1: Hard / Very Hard only change the attack timer and the score); DAT_00a143a8 (op 0x2f's number, until
  the next op 0x4d or the script's end) makes FUN_004b16b0 set the clamp to budget · scale ± 20, which stays until op
  0x68; FUN_0044e980 puts the saved rank back at a stage's end; FUN_00437c60 writes its cap into the rank, not in
  Boss mode; FUN_004954e0: rank 7 when a game begins at another chapter than the first; word size (DAT_00a3c1e7) 1 =
  Large: FUN_004affd0's depths 28 / 32 → 23 / 27, centred over 23 characters instead of 25. Not ported: FUN_004affd0
  keeps no box on the screen in Stage 4 while DAT_00a143a8 is set (its boss's fight).
- **Box per frame** (`FUN_004b2a30`): follows the owner's view-space anchor +0x10c..+0x114 — stored in the rig
  draw (`FUN_00475420`) at **joint 1** (torso; 9 or 2 in special modes) as view position (+0x100..+0x108 = world)
  — with smoothing (0.? per frame, @004dec48) and depth +0x114 + @004dd6c4; per player: targeting
  (`FUN_004b3080`, input buffer DAT_0087b5e0 + p·0x150, matcher FUN_004b4260) and typing (`FUN_004b31f0` →
  FUN_004b32f0). Queued (DAT_008395c4, max 14) by `FUN_004ae960`; drawn by `FUN_004aec20`: clamps to the screen
  (x within ±@0058e434/430 · z/s, y @0058e42c/@00519138), pushes overlapping boxes apart vertically, then
  `FUN_004b0c90` (normal) / `FUN_004b1100` (flag 0x200) / dimmed (flag 0x100).
- Zombie task also calls `FUN_00436f00(4)`: +0x70 = player view · (+0x100) (used by the on-screen test) and the
  world anchor y += 4. The shadow blob (model 0x110d, `FUN_004379e0`) is drawn after the rig.
- **Box drawing details** (ported 2026-11-23, `engine/src/objects/wordbox.ts`): width +0xa4 = trunc(word width +
  2.3) (FUN_004b1b30). `FUN_004b0c90` (1P, DAT_00839cb4 = 0): word line (FUN_004b0890 line 1, yellow) at
  x + centre·s·0.75, y + 0.13·s; typing line (line 0, white, first +0x99 hidden) at y − 1.3·s; one-letter words
  one line ×1.2 at y − 0.65·s (FUN_004b0980). +0x98 = character count. Frame `FUN_004b01a0`: tod_boxetc #6–#13
  (0x129e/0x1373/0x170c, 0x12a3/0x19d/0x1738, 0x12c5/0x13dd/0x1769), placed by `FUN_004b0490` = translate(p·0.1),
  scale(sx·s·0.1, sy·s·0.1, s·0.1): left = x − (w−2)s/2, rows at y − s, y, y + s (heights 0.25, 1.25, 0.25),
  edges (w−1)/2 − 0.03 wide, centre ((w−0.5)/2 − 0.08w − 0.03)/2 × (1.25/2 + 0.025). Colour on all but the centre
  (FUN_00489140): danger d = clamp((ground dist − 20)·0.025, 0, 1) → d = 0 blink (1, 0/1, 0) every 4 frames, ≤ 0.5
  (1, 2d, 0), else (2(1−d), 1, 0). **The centre model is set black once** (`FUN_004afd90`). Letters
  (`FUN_004b2530`): model @0058efa8[c], translate((x, y + drop, z)·0.1), scale (s, h·s, s)·0.1, colour (1,1,0)
  word / (1,1,1) typing; drop −0.2·s for g/p/q/y, −0.1·s for j. Before drawing: `FUN_004afd50` (z > −10 → moved to
  z = −10 with x, y scaled), `FUN_004affd0` (size × ((−32 − z)/32 + 1) beyond 32, × (1 − (z + 28)/28) nearer than
  28; x within ±(270 − 8·w·s)·|z|/s_proj unless w > 25; y within ±150·|z|/s_proj). Boxes are **lit**: white light
  (FUN_004c2b30) along rotY(0x2000)·rotX(0x2000)·(0,0,1) in view space (FUN_0046d780 → FUN_004c2b70). Drawing at
  one tenth of the view-space anchor keeps the screen position and puts the box in front of the scene.
  DAT_00a11a10 = 240 / tan(fov/2) (FUN_00488260). Specular assumed off (the original's word line is yellow).

## Typing and killing (ported 2026-11-23, one player)

- **Keys**: per player DAT_00818014 + p·0x14 (byte +1 = this frame's key; FUN_00453ee0), one per frame; target per
  player DAT_0083911c[p] = owner id (+0x3c), −1 none (FUN_00496850 / 00496840).
- **Matcher** (`FUN_00401380` → `FUN_004013b0` for non-Japanese; DAT_00594070 = 'K' uses FUN_00401bc0): a generic
  kana-style engine — per character code a key-alternative table @005952f8[code] (low 4 bits = count, flags
  0x20/0x40/0x80 = kana combining rules, +4 → strings). For the English charset every code has exactly one key,
  the upper-case character (letters 'A'…, digits, punctuation, space " "), and none of the combining flags; typed
  keys are upper-cased (FUN_004b4260, language 'A'). Code 0xEA (space) has a skip rule: typing the next
  character's key accepts both. Result bits: 0x40 correct, 0x80 complete, 0x10 miss.
- **Targeting** (`FUN_004b3080`): with no target, the box loads its word into the player's buffer (DAT_0087b5e0 +
  p·0x150) and tries the key; on a match it becomes the target and the key is replayed as the first letter
  (DAT_00839cac flag 4 → 8). Box +0x4c |= 0x20 (p1) / 0x40 (p2) → brackets; centre alpha 0.85.
- **Typing** (`FUN_004b31f0` → `FUN_004b32f0`): owner word flag 1 (zombies): each correct letter → owner +0x34 |=
  1 << (p+1) | 0x1008, hit part +0x190+p = `FUN_004b3a60` (word flag 0x10000000: pair @005ea9fc[rand % 5] = head
  2/1, arms 3/4 6/7, legs 10/11 13/14; the second unless already hit); complete → target −1, part 2, hp
  (+0x11c) 0, +0x34 = (& ~0x1001) | 0x4000000, box finish (FUN_004b3b30), letter slot freed (FUN_004b23e0). Miss →
  sound, flash flag (box +0x4c | 2), stats.
- **Zombie hits** (`FUN_00442f30` + `FUN_00436750`): flag 8 → per player with a hit bit: shots = part; weapon 1
  (typing) → impact effect `FUN_00411bc0(obj, part, 0.75)` → task `FUN_00411ae0`: model 0x3a + frame (25 frames)
  at the part's view position (joint record +0x68, depth + radius +0x78), scale (z < −20 ? 1 : 0.25 − 0.0375z) ·
  (DAT_005fa150 ? 0.3 : 0.15) · 0.75. Dead flag → +0x1370 |= 0x80000000, blood/score (FUN_00411df0), voice,
  behaviour 6 (9 for kinds 5/6, behaviour 0x34, flag 0x100000).
- **Death** behaviour 6 `FUN_00443d70`: `FUN_00445320` by u = player yaw (DAT_00a149f0) − yaw: ±0x2000 around
  0x4000 → 0x419, 0xC000 → 0x418, 0 → @005a2710[rand & 3] (0x412/0x413/0x415/0x417), 0x8000 → @005a26f8[rand % 6];
  then flags 0x22000, attack slot freed (FUN_004456a0), DAT_00a3ba4a − 1 (FUN_00445660); at the motion's end
  `FUN_00445840`: counter − 1, flags | 0xc000 (frozen), **DAT_00a39546 − 1** (FUN_00445680), → 7 (8 for
  skeletons 0x12 / 3). Behaviour 7 `FUN_00443f70`: 0x78 frames, y −= 0.04 a frame, corpse twitch (FUN_00443e50:
  counter = random late frame), then the task ends (FUN_00437090).
- Brackets (`FUN_004b0530`): model 0x1ccb ×4 at (x ± (w + 0.2)·s/2, y ± 2.1·s), rotZ 0xA000 / 0xE000 / 0x6000 /
  0x2000, rotY = DAT_00a11a48 · 1092, scale 0.075·s, colour (1,0,0) player 1 / (0,0,1) player 2.
  As a box is taken (`FUN_0040aef0(box, 0)` → task `FUN_0040a760`, count i from 0): sets at s = 2 − k/15, k = i, i + 3 … < 15,
  the box's flag 0x80 hiding the standing one. The box list is drawn before that task runs, so its first frame has six
  sets (checked against a capture of the original), i = 15 none. Sideways they lie w·s/2 out and the clamp of
  FUN_004affd0 moves their middle too: far apart on a long phrase, overlapping on a two-letter word.
- **Cancel** (user report): at the top of `FUN_004b2a30`, a player with a target whose key this frame is ')' —
  the code the key table @008479f0 gives **Esc** (scan code 1; filled in FUN_004b7580) — or flag 2 in
  DAT_00839cb0[p] loses the target: buffer emptied (FUN_00401310), box line reset (FUN_00401ce0(line, 0)),
  FUN_00484d50(p), sound 0x3e16a9. Port: the targeted word starts again (typed = 0). Our PLAY screen also uses
  Esc to leave when there is nothing to cancel.

## Fight end (ported 2026-11-23)

- Camera mode 0x21 [n] = `FUN_0040de00`: attack slots cleared, DAT_00a39460 = 3, camera mode 2
  (`FUN_0040e2a0(2, n)` → per-player handlers @005983e4[n + 18]: fights 4–7 differ in DAT_00a395e0), per-frame
  camera DAT_00a14a2c = @005982f0[n]: 4 `FUN_0040cbb0` / 6 `FUN_0040ccd0` → `FUN_0040cda0` (the aimed fight camera);
  **7 `FUN_0040d500` → `FUN_0040d550`: DAT_00a39460 = 0, the camera is the path's eye / target (no aim, no end by the
  enemies), DAT_00a3946d = 1 while slots 0–3 are empty** (Drill mode's moving fights; Stage 1's 7 is replaced by 6 at once).
- Per frame `FUN_0040cda0`: active = any entry of DAT_00a147e0 (rebuilt each frame by the task `FUN_004204f0` from
  enemies that called `FUN_004205d0` — every enemy without flag 0x10000, via FUN_00436f00 for zombies); count =
  DAT_00a3ba4a when DAT_00a3946e < 2 (always: only ever set to 0, FUN_0040d930), DAT_00a39546 when 2. **count = 0
  and nothing active → DAT_00a39460 = 2: the fight is over** (state handler @0059848c[2] → @005984b0[kind] =
  FUN_0040ce90 blends the camera back to the stored path). DAT_00a3e768 = 1 → state 6, DAT_00a39470/72 → 7.
- DAT_00a3ba4a: +1 at zombie set-up (not behaviour 0x1f), −1 when the death starts (FUN_00445660). Flag 0x10000 is
  set when the death starts — except for the last enemy flagged 0x800000 (spawn param; the first wave has it),
  which keeps the fight going until its body has sunk (behaviour 7's end sets 0x10000).
- Event **op 0x43 N** (`FUN_0044f6e0`): the script waits until DAT_00a39546 ≤ N (with DAT_00816f7c and
  DAT_00a3946d set); at 0 also FUN_004b29d0. Not ported yet (our player logs it as op_43).

## Fight flow in the script (ported 2026-11-23)

- Camera queue `FUN_0040ca70`: each frame runs the current camera function (DAT_00a14a2c); pops the next command
  only while DAT_00a10c10 is 1 (keep going this frame) or 2 (this one only) — the popped mode handler becomes the
  camera function. A fight (mode 0x21, `FUN_0040de00`) sets it to 0: **the queue is held for the whole fight**.
- **Op 0x31 n** (`FUN_0044f390`): back to path mode (FUN_0040e2a0(1, n), DAT_00a39448 = 1), DAT_00a10c10 = 1,
  pending − 1 → the fight ends and the next camera command runs. **Op 0x33 a n** (`FUN_0044f510`): DAT_00a10c10 = a,
  pending += n (`2 −1` after a moving fight: take the next fight command now). **Correction (2026-11-25):** 1 releases one
  command too (block 10: `1 −1`) — `FUN_0040ca70` pops while DAT_00a10c10 is 1 or 2. A popped stored path (0x40 flag 2) or mode 0x60 hands on
  to the next command at once, so a release reaches the fight command behind them (block 1: fight 7 → fight 6). **Op 0x44 n** (`FUN_0044f760`) /
  **0x43 n** (`FUN_0044f6e0`): wait until DAT_00a3ba4a (0x44) / DAT_00a39546 (0x43) ≤ n, DAT_00816f7c ≠ 0 and the fight
  camera is finished (DAT_00a3946d, set when FUN_0040cda0's rule ended the fight and the camera is back); 0x44 also
  passes when DAT_00816f8c = 1.
- Fight kinds (FUN_0040e2a0(2, n) → @005983e4[n + 18]; per frame DAT_00a395e0): **4** `FUN_004526f0` holds the
  camera (DAT_00a39468 = −1, player position = eye − 15 in y); **6** `FUN_00452a30` / **7** `FUN_00452b60` follow
  the path stored by a flag-2 shot: time +1 a frame (in typing modes, FUN_0047ed90) until the end (6: < end,
  7: ≤ end), DAT_00a39468 = end − time — so the camera time advances during them and record cues are reached.
- Typical Stage 1 pattern: `camera path … flag 2` (store), `camera 0x21 [6|7]` (moving fight), `op 0x41 0` (wait
  for its end), `op 0x33 2 −1`, `camera 0x21 [4]` (held fight), `op 0x44 0`, `op 0x31 3`, next script (spawns for
  the next part, next camera path). Our player had skipped 0x44 / 0x31 and replayed the stored path after the
  fight: spawns came too early and moving fights never moved.
- Zombie behaviours 13 `FUN_00446080` (flags 0x4100: frozen, no word box, until camera time ≥ record +4; get-up
  0x411, 0xba for skeletons 0xf–0x11; then 15 with distance = (float)u32 record +8, or 1) and 15 `FUN_00446350`
  (walk — set[2|3], back-off set[4] with flag 0x20000000 — until that distance from the start, then 1).
- Fight camera aim and the return blend: ported 2026-11-24 ("Fight camera aim" below). Not ported: the camera list of mode 0x60
  (FUN_0040df90 / FUN_0040e4a0), DAT_00816f7c.

## Stage 1 object survey (2026-11-23)

Every spawn in st1evtbl.bin (ops 0x03 / 0x09 / 0x0A / 0x0B / 0x0C), by type — count, word flags @005a2848:
0x41 ×52 (placed props, no words) · **0x30 ×29 zombies (1)** — behaviours 18, 1, 13, 14, 33, 26 · 0x44 ×10 · 0x33 ×10 ·
**0x10 ×7 (0x414, via op 0x0C)** · 0x25 ×6 · 0x63 ×5 (skip task) · 0x20 ×5 (no words: not a typed enemy) · 0x52 ×4
(op 0x0C) · 0x40 ×4 · 0x28 ×4 · 0x24 ×3 · **0x11 ×3 (0x14, op 0x0C)** · 0x22 ×2 (daemon; block 14 too) · 0x29 ×2 ·
0x26 · 0x60 · **0x31 ×1 (4)** · 0x12 (op 0x0C) · 0x61.
- Zombie behaviour 14 `FUN_00446290`: walk (set[2|3], random start, blend 5) for record +4 frames (+0x1334), save the
  spot (+0x13dc), → 1. Ported.
- Zombie behaviour 33 `FUN_00448310` (skeleton 19, kind 7, flag 0x20000; blocks 3, 4, 8): the thrower — a delay from
  record +4 / +8 by which hand still holds an item (part model slots +0x4e0 / +0x690), idle, take the attack slot
  (FUN_00444e90), throw motion (attack row, blend 4), at the row's frame `FUN_00449980(obj, part)` launches the held
  item as a projectile object (task `FUN_00449d20`, which gets its own word box), `FUN_00448be0`; then 1 (kind ≠ 7) or
  again. Not ported yet.
- **Correction / decoded (2026-11-23):** op 0x0C (`FUN_00420300` → `FUN_00420240`) spawns with the spawn-record
  layout into a lighter object (0x1318 bytes; extra data at +0x1310; word flags | 0x20000000). Its types:
  - **0x10 = civilian in danger** (set-up `FUN_0047fa70`, task `FUN_0047ffc0`, state block 0xc4 at DAT_00818d98):
    extra data = skeleton (byte +0: hito_fem 37, hito_gal 38, hitoc 32, hito_gal2 39, hito_mario 49, hito_man 46,
    hito_baba 33), kind (+1, part table @00517ccc), i16 +2 / +4, pointer +8 (stored at rig +0x45c), **count +0xC and
    pointer(s) +0x10 to spawn records of the attacker(s)** — created with spawn_record, linked +0x1398 = civilian,
    hp scaled by rank (@00512a24). Stage 1's first: hito_fem + zombie znonoo (skeleton 19, kind 2, behaviour 35
    `FUN_0044a310` then 1, hp 140, flags 0x8040000). Word flags 0x414 include 0x400 → the civilian shows no box.
    7 rescues in Stage 1 (blocks 1, 4, 6, 8, 9, 13).
  - **0x11 = frog** (set-up `FUN_004279f0`, task FUN_00427b50; skeleton i16 +0 = 27, motion i16 +2), single-letter
    words (0x14, hp 1), counts in DAT_00a39546 / DAT_00a3ba4a, floor-snapped (FUN_00428320). 3 in block 3.
  - 0x52 (`FUN_0042d020`, 4 objects in the library, no words), 0x12 (`FUN_0042d260`, block 6) — not identified.

## Civilians (ported 2026-11-24: `engine/src/objects/t10-civilian.ts`, zombie behaviour 35)

- Script interpreter `FUN_00481060` (formats/civilian.ts): ~44 commands; a run starts at a segment (0x2C) and
  stops before the next (op > 0x2B). Segment flags = wait conditions, **any** one advances (`FUN_00480860`):
  0x1/0x2/0x8 counts ≤ a value, 0x4 attackers left ≤ op 0xB value, 0x100 loops done, 0x200 frame = op 4 value,
  0x400 timer, 0x2000 event flag op 0x20, 0x10 / 0x20 / 0x40 movement (within op 5 distance / facing / walked past
  the op 6 point), 0x80 camera path & time, plus the op 9 segment timer. Other segment bits: 0x40000 → she counts
  as active (clears obj 0x10000), 0x80000 civilian count − 1, 0x4000 frame limit off, **0x10000000 = rescued:
  stage rescue count + 1, +400 points** (to the rescuer, or both). Ops: 0/1 motion (loops, start), 2 frame limit,
  5/6/7/0x26 movement, 9 timer, 0xA/0xB/0xC thresholds, 0xE/0xF "if hit" scripts, 0x1C set event flag, 0x1D
  voice line (FUN_004239a0), 0x21/0x22 sounds, 0x29 obj flags.
- Per frame `FUN_0047ffc0`: drop attackers with the dead flag (FUN_004820c0), motion loops, segment check, movement
  (turn ≤ 0x100 towards the target, FUN_00481eb0 / FUN_00481ff0; walking = root motion), being shot by a player
  (her dead flag, that player −100 / life penalty, FUN_004848a0) or killed (dead flag set by the attacker → the
  [0x13] script, both players −100); leaving: countdown (record +6) after camera path +2 / time +4, once no
  attacker is left, or off screen (flag 0x2000000).
- Attacker behaviour 35 (0x23) `FUN_0044a310`: step list (record +4; +8 when re-entered) of {motion, start,
  repeats, kill frame}; kill frame → civilian dead flag + scream (FUN_0044c380); then the record's next behaviour
  (FUN_0044c080). Stage 1 block 1: hito_fem (kind 0, no rescue branch) + znonoo with one step: motion 0x33D from
  frame 7, kill frame 64 — she cannot be saved ("I don't wanna die"); hito_gal (kind 1, "Please, help him!",
  dialogue 18) + znsam2b with behaviour 34 (0x22: a chase with float data at +4/+8) then 40 (0x28) — not ported.
- Kind 0's death script (user: she should move after being killed): segment flags 0x100080 → **0x80 = continue
  when the camera is at path / time set by op 0xD** (55, 60): motion 417 (fall, 70 frames) then she lies still
  until the camera, after the fight, reaches path 55 time 60 → motion 416 (229 frames); the stage script says
  dialogue 16 "I don't wanna die." at path 55 time 100; her record removes her at path 55 time 280. Flag
  0x40000000 = continue at once (with any player). Now ported.
- PLAY motions must be in memory when first used: a motion still loading starts its blend (FUN_00475900) from
  stale root data, and when it arrives the root jumps — the first civilian snapped ~20 units back to where she
  started running (both at the fall 417 and at 416). The web game now reads every mot/ file before play (5.6 MB),
  as the exe has its motion banks loaded. Still not ported from FUN_00481970: root motion on only while the segment
  has 0x100000 (rig +0x64 bit 2), the previous segment's 0x100000 resetting the root x/z to the new motion's start,
  the 0x8000 / 0x10000 / 0x20000 alignments, the blend length from the segment (+0xe; 0 with 0x200000).

## Fight camera aim (ported 2026-11-24)

- Registration `FUN_004205d0` (from FUN_00436f00(4.0) — zombies FUN_00442460, civilians FUN_0047ffc0): objects
  without flag 0x10000, at most 14 a frame, key = ftol(distance(+0x40, player DAT_00a396a0 = eye) × @004dd5d4).
  The task `FUN_004204f0` radix-sorts them nearest first (`FUN_00420640`) into DAT_00a147e0 (16 × {flag, object}):
  an object holding a player's attack slot (+0x121 = 0/1, set in FUN_00444e90) takes the first free of slots 0–1;
  the k-th entry otherwise takes slot 2 + k.
- Aim `FUN_0040d7a0` → DAT_00a394e8: slot 0 (and 1: midpoint ×0.5 @004dd508); else slot 1; else slots 2/3 (one or the
  midpoint); none → the path target DAT_00a39638 and DAT_005f1c68 = 0 (set to 1 each frame by FUN_0040ca00).
  Aim point = object +0x100 with y + 4 (FUN_00436f00's argument). **Where +0x100 is written for zombies and
  civilians was not found** (not a direct store in their code or the rig); the port uses the root joint (hips).
- Fight state 3 `FUN_0040cfe0`: eye = DAT_00a39620 (the fight kind's eye; 1/16 glide only with DAT_00a39473);
  look target DAT_00a149f8 turned towards the aim by `FUN_0040e2f0(eye, aim, cur, out, 1, speed)`: in the plane of
  the two directions, the angle (Sega units, short) × 1 / (1 + speed), new target 100 units out. Next speed:
  no aim → (char)@00598354 = 12; aim → `FUN_0040e1f0`: angle left (FUN_0040c3d0, ≤ 0x1fff) >> 7 indexes
  @005983d4[DAT_00a39478 = 1] = @00598314: 64 ×26, 63 56 50 43 36 29 22, then 16.
- Fight over (state 2) `FUN_0040ce90`: eye += (path eye − eye) / 16 a frame (FUN_0040d5b0), target turned to the
  path target at speed 12 (FUN_0040d6d0); when signed cos² (FUN_0040c450) > 0.99999 (@004dd898) → DAT_00a3946d = 1
  (op 0x44 / 0x43 may go on) and the path is sampled directly. Ends ~1 s after the last enemy.
- Port: `packages/engine/src/core/fightcam.ts` (FightCamera, pickAim, turnLookTowards); objects push `w.aims`;
  PLAY and the test runner use last frame's registrations and call endFight() when the camera is back.

## Civilian attackers: behaviours 34 and 40 (ported 2026-11-24)

- **34 (0x22) `FUN_0044a100` — chase the civilian.** List (FUN_0044c1c0: +4, or +8 when it is the record's next):
  f32 reach, u16 signal, u16 motion, u16 start frame, then behaviour 35's steps (+10 → +0x139c). Steers at her
  (FUN_00437360 → FUN_004371d0, ≤ 0x1a0 a frame) on the motion's root motion; within reach → 35 state 1 (and,
  with the signal, her segment flags |= 0x800 = that condition met). Her dead flag → next behaviour (FUN_0044c050;
  then 0x2d unless 0x28 — not ported).
- **40 (0x28) `FUN_0044b460` — walk to a point.** List: f32 x y z, i16 motion, i16 start, steps (+0x10). Flags
  |= 0x2400. When the point is behind (FUN_0044b3c0: local z > 0): no steps → next behaviour, else → 35.
- Library second civilian (kind 1, script @513380): killable only during her first segment (op 0x0E @51333C =
  motion 409 while motion 425 plays ×3, ~117 frames); the next segment clears it (op 0x0E 0); then she waits for her
  attacker to be gone → "rescued" segment (0x10000000), runs off (op 6). Her zombie (skeleton 8, 34 → 40): reach 6,
  chase 1015 at 0.40/frame vs her 425/424 at 0.31/frame from 20 units → reaches her ~6 frames after the window.
  **Wrong — corrected:** the window does not close there. `FUN_00480860`, once a segment's wait is over, looks at
  the next segment: `FUN_00480de0` applies only the state parts of its commands (op 0/1 loop count + rig frame,
  4, 5, 6, 7, 9, 0xA–0xD, 0x20, callbacks) and its own conditions are tested; if met it is passed over **without
  running** (so not her op 0x0E 0) and the one after is tried; the saved counters ([3], [8], +0x22, [9], [4],
  +0x12, +0x16, +0x1a) are put back, then FUN_00481060 runs the segment reached. Her 0x140100 (wait: loops done) is
  passed over → she stays killable until the grab kills her (user: she dies if her zombie is not typed in time).
- Her outcomes (user-confirmed): saved → "rescued" segment, op 0x19 1 (DAT_00a3b264 = route 1 → block rule 1 picks
  block 9), op 0x1D 18 "Please, help him!" (FUN_004239a0); killed → motion 409, route stays 0 → block 10 (the man
  does not come). Op 0x1B (DAT_00a3e7b4) not ported.
- The record parser now keeps the raw lists (`SpawnRecord.lists`, `readSteps`); `steps` stays behaviour 35's view.
- Civilian ops 0x21 / 0x22 = voice clip sequence (id, delay → FUN_00495660), not ported (no sound).

## Lives and rank (ported 2026-11-24)

- Starting lives DAT_00a143c6 + p·0x208 = DAT_00a11a5c = @004f2ba0[DAT_00a3c1e1] (1 2 3 4 5; option default 2 →
  3, FUN_0044e5f0 / FUN_00483e50). +1 (FUN_00484aa0) up to DAT_00a11340, else +300 points.
- **Hit `FUN_004846d0(p, hit, damage)`** (zombie hit FUN_00445590; `FUN_004848a0` = the same for civilian
  penalties): skipped while DAT_00a3b7c8[p] (grace) > 0, in mode DAT_00a3b858 = 5, or when FUN_00484850 refuses
  (mode 6 player states); unless DAT_00a3c22d[p·0x78] (no-damage flag): lives −1, **DAT_00a11d14 −= 2**,
  FUN_00484b00(p, −100) (score). Then hit effect (DAT_00a14430 / a14432 = damage), statistics (+0x514, +0x534,
  +0x53a), grace = 0x5A, FUN_004b1410(2) (word pick delay); outside a fight (DAT_00a39448 / 4c ≠ 2) lives ≥ 1.
- **Rank `FUN_00451ff0`** (per frame from the task FUN_00451f20, which then counts the timer DAT_00a3b43c up while
  DAT_00a118d0 and the grace timers down): player-count change × 4; every 0x708 timer frames +1, **+2 with ≥ 4
  lives** (1P: DAT_00a143c6; 2P: sum ≥ 6); + DAT_00a11d14 (then 0); clamp 0–15; dropped → timer 0.
- Start (FUN_00409f70): rank = @004f43cc[DAT_00a3b99c] + 4 × DAT_00a3b840; timer 1. DAT_00a3b99c = the stage's clear
  … that is Boss mode only (its level, FUN_004090a0); a game (FUN_004515a0 → FUN_00451fc0) starts at @004f43cc[2] = 1, and the
  rank then stays from chapter to chapter (FUN_00451ac0 goes back to state 1, past the set-up).
  Fresh save, one player → 1 (the port's start).
- The rank only matters when words are set up (event op 0x61 → FUN_004b1510 → FUN_004b16b0), so a hit makes the
  words of the next set-up easier, not the ones on screen.
- **Correction:** FUN_004b16b0's last step is level = trunc((p + 5) × 0.1) (@004dd6c4 = 5, @004de3e0 = 0.1, machine
  code at 0x4b18ed — the decompiled C shows only `__ftol()`); the port had trunc(p), 4–5 levels too hard and
  jumping 0 → 5 → 10. Stage 1 at rank 1: budgets 25/50 → 0 (two-letter), 100/150/200 → 1, 600 → 3; the first
  civilian's scene → level 1 = Z000L010 ("Foul" in the user's original screenshot). Levels 1–2 are normal.
- Port: `packages/engine/src/core/player.ts` (startLives, hurtPlayer, tickPlayers), WordDeck.tick / adjustRank;
  PLAY shows a debug line (lives · rank · word level). Not ported: game over / continue, score, hit effect.

## Hidden civilian attackers and the pause over a body (ported 2026-11-24)

- **Behaviour 39 `FUN_0044b280`:** state 0 saves the flags (+0x1354), flags |= 0x18000, not drawn (+0x1fc bit 1,
  rig +0x1d8 byte 1 = 0). Each frame: if the civilian's release count (state +0x2e) ≠ 0 → count −1; release
  behaviour (state +0x2c) 0x31 → dead flag 0x4000000, FUN_00445660 / FUN_00445680 (counts −1), state 2 → task removed
  (FUN_00437090; slot DAT_00a3b280 cleared); else behaviour = it, state 0, flags restored, drawn, run at once.
- **Civilian op 0x1A (behaviour, count):** sets state +0x2c / +0x2e only while attackers are left (+0x1e ≠ 0).
  The man (kind 2, block 9): `0x1A 34 2` as he appears (both chase him); his "if hit" scripts `0x1A 49 2` (any still
  hidden are removed) and op 0x1C 35 (block 9 waits for flag 35).
- **Behaviour 45 (0x2D) `FUN_0044bf80`:** state 0: timer rand % 11 + 10, idle motion (motion set @005a2330 entry 0,
  blend 10); state 1: timer 0 → back to the saved behaviour / state (+0x1358 / +0x135c). Entered from 34 when the
  civilian is dead (after FUN_0044c080, unless the next is 0x28) and from 35 at the end of a step motion when the
  victim is dead: **correction** — FUN_0044c050 has already switched to the next behaviour, so the saved one is that
  next behaviour (no staying over the body): with a list ending in −1 a 10–20 frame pause first, unless the next is
  0x28. (User: after killing the man his zombies must come for the player.)
- **FUN_0044c080 (next behaviour)**: record next (+3), or 1 if already it; start state by the new behaviour — 0x22: 1
  unless the civilian is already dead (FUN_0044c050, recursive); 0x23 / 0x24: step list (FUN_0044c1c0) → +0x139c,
  state 1; 0x28: if the list's point is already behind (FUN_0044b3c0) → 1 (state 0), else state 1; 0x29: state 1
  (+ flag 0x10000 when record +0xC ≠ −1); else 0. Behaviour 1 with record +0xC ≠ −1 → 0x2A (42, not ported; −1 in
  Stage 1). Flags &= ~0x2500 unless 0x22.

## Civilians in play and event op 0x46 (ported 2026-11-24)

- DAT_00a3e7a8: +1 at civilian set-up (FUN_0047fa70); −1 once (state [1] bit 1) when a segment with 0x80000 starts
  (FUN_00481060 case 0x2C) or when the civilian is removed (FUN_0047ffc0). Segment condition 8 waits while
  [9] (op 0xC) < it.
- **Event op 0x46 N** (`FUN_0044f840`): yield, then wait until DAT_00a3e7a8 ≤ N, DAT_00816f7c ≠ 0 and the fight
  camera is done (DAT_00a3946d). Block 7: `camera 0x21 [4]`, `op 0x46 0`, `op 0x31 3` — without it the fight was
  released before it started and the camera stayed held (user: stuck after saving the man).
- DAT_00a3946d is 1 outside fights (the path camera sets it every frame, FUN_0040da30 / FUN_0040d550); a fight start
  (FUN_0040d930) clears it. The player's `fightDone` now starts true (starting part-way had it false: a wait at the
  start of block 9 never passed). Op 0x47 (`FUN_0044f890`): wait until the fight camera is done and nothing is
  registered (not used in Stage 1).

## Zombie queue and event op 0x0F (ported 2026-11-24)

- **Op 0x0F** (`FUN_00420340`; `FUN_004203c0` the same + 1 to the first with two players): DAT_00a3b7f0 / f4 / f8 from
  the list until −1 (defaults 2 3 4, `FUN_00420480`). Stage 1: `1 2 3`, `2 3 4`, `3 3 4`.
- **Allowance** +0x135c, set by the band check `FUN_00445750`: beyond far → f0 + f4 + f8 (band 4); mid–far → f0 + f4
  (3); near–mid and inside near → f0 (2, 1).
- **Queue:** every frame each zombie that is shown (+0x34 bit 1), not dead (0x4000000) and without +0x1370 bit
  0x8000000 registers (`FUN_00420720`, from FUN_00442460 after posing) with key trunc(distance to the player × 10)
  (@004dd5d4), at most 14. The task `FUN_004207c0` radix-sorts them nearest first (`FUN_004208a0`, stable) and sets
  **+0x1321 = place** (index) and **+0x1322 = place among those not backing off** (+0x34 bit 0x20000000; others 0xE).
- **Behaviour 1** (approach), bands 2–4, after turning: allowance ≤ place → **behaviour 5**, with +0x1370 bit 21 =
  @004f1334[(rand >> 4) % 10] (1 1 1 1 1 1 1 0 0 0). **Behaviour 5 `FUN_004446c0`:** motion set entry [bit 21]
  (blend 10, rand % 5 start), turn to the player 0x40 a frame, place < allowance → 1. **Behaviour 2** asks for the
  attack slot only with place < allowance and +0x1322 < 3 (and no cool-down +0x1340 — not ported).
- Effect: Stage 1's first fight (1 2 3) lets only the nearest zombie into the near band; the others wait at the
  middle band until it is typed. The port's tests had "every zombie takes a turn" — that was our own behaviour.
- The last enemy to die (flag 0x800000, attackers = 1 at its death) holds the fight until its body has sunk;
  bodies that started dying earlier may still be sinking when the fight ends.

## Attack timer DAT_005ea728 (ported 2026-11-24; user: the first attack comes later in the original)

- `FUN_004b14c0` = DAT_005ea728 == 0 — the first check of the attack-slot request `FUN_00444e90`: while the timer
  runs, no zombie may start an attack. `FUN_004b1410(case)`: 0 → 0; 1 → −1 (not below 0; every frame from the main
  update `FUN_00472030`); 2 → @005ea674[DAT_00a3c1e0 (setting, default 2)][rank] (setting 2: 390 390 360 330 300 270
  270 270 270 240 240 210 210 180 180 150 frames; mode 6 with game mode 3/4: @005ea67c); 3 → at least 0x78.
- Case 2 (restart): a word box takes its word (`FUN_004b1ef0`), a word is completed (`FUN_004b32f0`, result bit
  0x80, six places), a hit counts (`FUN_004846d0`), and others not in Stage 1's ported set (`FUN_00453e10`,
  `FUN_0048b230`, `FUN_00496d60`, `FUN_004971b0`, `FUN_00497210`, `FUN_004973a0`, `FUN_004a4330`, `FUN_004a83c0`).
  Case 0 (attack at once): `FUN_00439d70`, `FUN_00446cf0`, the thrower `FUN_00448310` / `FUN_00448400` — not yet.
- Earlier notes called it "word pick delay" — wrong. Port: `restartAttackTimer` / `tickPlayers` (core/player.ts).
- Also: zombies start +0x1370 = (short) record word 8 (+0x20, obj +0x131a) | 0x60000000 (FUN_00441d80); Stage 1's
  words are all 0. Behaviour 2's cool-down +0x1340 comes only from behaviour 19 (FUN_004467c0); +0x1370 bit 0x400
  (one idle cycle before asking) only for skeleton 2 (FUN_00441f90).

## Thrower (behaviour 33) and thrown items (ported 2026-11-25)

- Items in hand are joint models: joint 5 (+0x4e0 = +0x210 + 5·0x90) and joint 8 (+0x690). Skeleton 0x13 (znonoo):
  item ranges 0x221F–0x2223 / 0x2217–0x221B, empty hands 0x221C / 0x2214, item model = hand model − 0x1FAE / −0x1FA6
  (both axes → 0x271). Skeleton 1: −0x20 / −0x1D, empty 0x1EF9 / 0x1EF3. Skeleton 0x14: special (not ported).
- **Behaviour 33 `FUN_00448310`** (kind 7): state 0 — items in hand: 2 → wait record +4, 1 → +8, 0 → leave
  (FUN_004444e0); idle (motion set entry 0); then **FUN_004b1410(0)** (attack timer cleared) and the attack-slot request;
  hand by `FUN_00448110` (both full: rand bit — even: 5, odd: 8; row 0 for hand 5, else 1); throw motion = attack row
  (blend 4); at the row's frame `FUN_00449980` launches; motion end → items left: again; none: idle record +0xC, then
  record next 0 → flag 0x20000000, walk distance = record +0x10 (raw float) → behaviour 15 (backwards), whose end with
  0x20000000 is **FUN_004444e0: leave the fight**. Stage 1 throwers: waits 20 / 60 / 90, +0xC 60, distance 5 / 25.
- **Launch `FUN_00449980`**: a new object (task `FUN_00449d20`, word flags 0x38000A12: one letter, always shown),
  position = the hand joint, flags 0x80000001, +0x121 = the thrower's (it keeps the attack slot), type by model
  (0x271–0x278 → 1, spin 0xB00; else 2, spin 0x1600), speed @005ea6e8[rank] (0.15 … 0.50) × 1.5 for kind 7, target
  `FUN_004497a0` = view-space (0, −1.5, −4) for axes (0, 0, −4 others; two players: x ± @004de330), yaw to it, z 0x800.
- **Flight `FUN_00448cc0`**: frames = distance / speed; spin; on arrival FUN_004846d0(p, 1, 4); stuck in front of the
  camera 30 frames (box off: flags 0x4008000, word flags −0x200 +0x400), blinking 60, then the slot is freed and it
  ends. **Typed `FUN_004493f0`** (word complete → flag 8 → state table entry 3): slot freed, flies off at 1.5 a frame to
  a random view-space offset ±(10…100) until there or 180 frames.
- While flying it registers for the fight with aim y + 1.5 (the camera follows it).
- Word boxes: FUN_004b2a30 shows a box when word flag 0x200 is set, whatever else (thrown items).
- Rig: node models before the first pose come from the skeleton's node order (the thrower checks its hands at once).

## Floors and behaviour 9 (ported 2026-11-25)

- **Event op 0x1A** (`FUN_0044eeb0`): DAT_00a3b80c = the float it points at — the default floor height (Stage 1:
  block 0 152.5 → 1.0, 1 6.5 → 1.9, 3 −8.4 → −9.8 → −15.5, 4 −15.5 …). **Op 0x10** (`FUN_0044ed30`): DAT_00a10c14 =
  a list of collision-mesh pointers until −1; the task `FUN_00410720` copies it into DAT_00a395a0 (count area +0x60;
  a second list DAT_00a11a70 → DAT_00a3e780, +0x61).
- **Floor `FUN_00437100(x, y, z)`** = `FUN_0040fad0` on the segment (x, y − 1000, z) → (x, y, z): props flagged
  0x10 | 0x40 (FUN_0040fc70) and the area's meshes (ray vs mesh `FUN_004c3620`), nearest hit → DAT_00a3f338 (height),
  DAT_00a3f320 (material; 5 / 0x37 use the default); no hit → DAT_00a3b80c. Port: `World.floorAt` = the default floor
  (meshes not ported).
- **Behaviour 9 `FUN_00444130`** (from the death choice: behaviour 0x34, +0x1370 0x100000, kinds 5–6): flags | 0x20000,
  death start (FUN_004456a0); target in view space from the aim point: kind 4 (±tilt, z +1.5 if view z ≤ −25 else
  −5), 5 (z −7), 6 (y −7, z −7), others (z the same, everything ÷ 4); x ± 0.5, y − ((rand % 5 + 1)·0.5 + 3);
  `FUN_0043c950` frames = max(trunc(horizontal distance × m / 30), m), m = 10 (+0x1370 0x2000000 and not 0x44000000)
  else 15; `FUN_0043cbe0` each frame: v = (Δx / n, (c + 1)·−0.027222 + (n²·0.027222 + 2Δy) / 2n, Δz / n); then
  gravity −0.03675 (kinds 4–5: −0.027222) to the floor, bounce ×−0.25 while |v| > 0.15 (< 120 frames), then the death
  end (FUN_00445840) and sinking. The aim point is taken as the feet + 4 here (from the hips the pop would be ~13 up).
- **Collision meshes (ported 2026-11-25).** `load_coli(0)` and `load_coli(stage + 1)` (names @004f3ba4: coli0.bin,
  coli1.bin …) read into the DC-address buffer: the buffer offset counts 4-byte elements — index 0 at PC 0x9FE400 =
  DC 0x0CECD800, others at PC 0x9FFC00 = DC 0x0CECF000 (`evt_rebase_pointers`: DC 0x0CE80000–0x0CEFFFFF − 0x0C4CF400).
  Op 0x10's pointers are offsets into coli1.bin (Stage 1: 0x0, 0x140, 0x300, 0x700, 0x918, 0xDB0, 0x1368). Mesh: i32
  groups; group: i32 faces, f32 max xyz, min xyz; face 18 words: plane abcd, axis (0 y–z, 1 x–z, 2 x–y), 4 corners,
  material. `FUN_004c3620`: box overlap, back→front crossing (two-sided only with DAT_00a3f33c), inside by the edges'
  cross products × the plane component ≥ 0, nearest to the segment's end. Stage 1 block 3's mesh (0x1368) is only the
  two-sided wall across the thrower's window — there is no floor under it (so behaviour 9 drops it behind the wall).
- Objects with collision (`FUN_0040fc70`, flags 0x10 | 0x40, index +0x14C, the object's matrix) — not ported; no such
  object near the block 3 window.
- **Correction (user screenshots of block 4):** `FUN_00445a40` (@005a2234) is not floor following — it is the water
  splash (floor material 0x37 / 5 above the body → FUN_00413410, +0x136c | 2). Zombies do not follow the floor every
  frame; falls are per behaviour.
- **Behaviour 6 `FUN_00443d70`** in full: death motion (`FUN_00445170`), flags, FUN_00445700 (a voice counter),
  death start; each frame the effects hook @005a2238 (`FUN_00445ad0`: dust / blood at the frames listed per death
  motion, `FUN_004454f0` → +0x13a4); at the motion's end — or at once with flag **0x1000000** — +0x1370 −0x200, and
  0x1000000 → **behaviour 12**, else the death end. `FUN_00445170` for kinds other than 4–6: flag 0x1000000 → motion
  **0x432**; else (no +0x136c 8/0x10/0x40/0x80) FUN_00445320 by direction (+ FUN_004454f0). The remaps after it:
  +0x1370 bit 4 (side falls → back list), bit 1 (0x412/0x413/0x417 → 0x414/0x415/0x416), bit 2 (the reverse);
  measured: 0x412 / 0x413 / 0x417 fall forward (local z −9), 0x414–0x416 backward (+2.5 … +8).
- **Behaviour 12 `FUN_00445f20`**: +0x1370 −0x20000000, flags −0x4000, gravity −0.03675; waits for frame 60 of the
  motion (it has tipped over), then +0x1370 −0x10000 | 0x20000000; falls; on reaching the floor: y = floor, v ×−0.25,
  (not in water) landing effect @005a223c and motion 0x431 (blend 10, rand % 10); |v| ≤ 0.15 → the death end.
  Stage 1 block 4's bridge throwers (param 0x1020000): fall into the canal (default floor −15.5, carried from block 3).

## Frogs, type 0x11 (ported 2026-11-25)

Set-up `FUN_004279f0` (skeleton 27 "frog", 15 joints): a 0x38-byte state; record extra shorts: +0 skeleton, +2 motion,
+4 / +6 the camera path and time to wait for, +10 on the command list. y snapped to the default floor (`FUN_00428320`
just returns DAT_00a3b80c); gravity −0.0272 a frame. Counts as an enemy and an attacker; word flags 0x14 (one letter).

Per frame `FUN_00427b50`: distance to the player; typed (`FUN_00427c50`, flag 8) → behaviour 8; the command
interpreter `FUN_00428080` when the behaviour sets its done flag; behaviour @005a1c98[n]; move; pose (joint 2's model
is 0xBCB + the mouth frame while flag 2: the mouth opens over 30 frames, closes, a 59-frame cycle, flag 4 at its end);
registration (FUN_00436f00 → the fight camera's aim list).

Commands: `0 path time motion` (behaviour 0: play the motion until the camera reaches path / time), `3 angle`
(behaviour 3: hop to face the angle), other n (behaviour n); −1 ends. After the list: within 50 (@4de45c) → the leap
(6) if the attack timer is 0 and the attack slot is free, else croak (7). Otherwise after 0 / 4 / 7 a hop; after a hop
rand % 6: 0 croak, 1–2 turn, else hop. A wander hop (1) within 53 (@4dee7c) becomes a turn to the player (5), within
76 (@4dee78) an approach hop (2).

Hop `FUN_004283a0`: a turn over ±0x1556 first plays the 90° turning hop 0x166 (left) / 0x167 and adds ±0x2000 at its
end; then 0x164; at frame 18 the velocity along the heading: 1 (approach: slower, (d − 40)·(1/26), if the hop would end
within 40 of the player; wander: 0.6–1.0); the rest of the turn eased in by halves; stopped at frame 44; done at the
motion's end. Turn `FUN_00428a70`: 0x168, ≤ 0x40 a frame. Croak `FUN_00429250`: 0x165, 64–89 frames.

Leap `FUN_00428c00`: target = the camera matrix × (0, (rand%3 − 1)·3 − 3, −12.5), moved 3 along the frog's heading;
turning hops if over ±0x1000; motion 0x162; at frame 30 velocity (target − pos)/30 with y + 14.5 frames of gravity
lift, mouth on; at frame 60 it stops (stuck on the screen, no gravity), motion 0x165, hit `FUN_004846d0(p, 1, 9)`;
at the end of a mouth cycle 0x162 from frame 61 (it drops), and on reaching the floor it leaves (slot freed, counts −1).

Typed `FUN_00429360`: motion 0x163; flag 0x10000 (off the aim list) unless it is the last attacker of a fight that
keeps its camera on the last killed (0x800000); velocity = the camera's −z × 0.5 (knocked away); on the floor: bounce
×−0.3 (y), friction ×0.6 / ×0.8, below 0.05 → 0; at rest and the motion ended: sinks 0.035 a frame for 180 frames, gone.

Not ported: the hop direction's view clamp in `FUN_004283a0` case 0 (it keeps hops within the camera's view; here:
towards the player ± 0x1800, within ±0x2000 of the heading), the push between objects `FUN_00410230` (corrected 2026-11-26: object against object, not walls — see "Pushing"), sounds, score.

## Block 6: the barrel on the ledge — behaviours 36, 37, 38 and the held item (ported 2026-11-25)

Behaviour 37 `FUN_0044aaf0` (block 6's civilian attacker, the zombie on the ledge over the man climbing the wall):
its raw list (FUN_0044c1c0) starts with the item's data, i32 +8 the throw mode, then steps from +0x30 of
{i16 motion, start, repeats, value}. State 0 creates the item task `FUN_0042fcd0` (no word box or attack slot in
Stage 1: DAT_00a10c08 = 0; other stages in game modes 5 / 6 / 9 give it a word and a slot). A step's value ≥ 0 is the
frame at which the item's state +0x10 gets the throw mode (block 6: 3 at frame 15 of motion 295). The zombie turns to
the player (FUN_00437360, 0x34 a frame, 0xd0 on a throw step). Steps end at the motion's last frame when the repeats
run out: value < 0 → the next step; ≥ 0 → 35 with the steps that follow, or the next behaviour. The item broken
(hp +0x11c < 1) → the civilian's signal 0x800 and the next behaviour.

Item kinds @004e5170[kind] → {i16 prop type, i16 prop motion (its break-apart), f32 screen radius (+0x124), f32 hit
radius (+0x128), …, +0x20 i16 count then the models}: kind 0 = the barrel (models 0x1a9b / 0x1a9d, breaks into prop
type 4 with motion 0x201). From the list: +4 the first state (@005a1ce0[n]; 1 = held), +12 position in the grip,
+24 spin per frame (x y z), +36 throw velocity (block 6: (0, −1.5, 0): dropped straight down).
Held `FUN_0042fdc0`: the grip `FUN_004304b0(holder, −4)` takes the view-space matrices of the holder's joints 4 and 7
(object +0x478 / +0x628: node k is at +0x210 + k·0x90, matrix at +0x28), the points 4 below each, x along the line
between them (FUN_0040bd80 → angles a (y), b (z)), a roll from both joints' up vectors in that frame
(s16(−a1 − a2)/2 + 0x8000 + a2), the midpoint. Matrix: T(mid)·Ry(a)·Rz(b)·Rx(roll)·T(pos)·Rx·Rz·Ry(angles).
The holder dead → `FUN_0042ff30`: falls 0.15 a frame ahead (or back), spin ∓0x200 x / ∓0x100 z, harmless
(`FUN_00432390`). Its mode set → `FUN_00430180`: world position and angles (FUN_0040c040), mode 3: velocity turned by
the holder's angles (rotX·rotZ·rotY), 4: at the player (12.5 in front of the camera), 5: along. Flying
`FUN_004308d0`: pos += vel, vel.y −0.0272, angles += spin; `FUN_00430b40`: within the civilian's node-2 sphere (object
+0x330: +0x68 view centre, +0x78 radius) + the hit radius → her dead flag; the velocity ×0.8 along her surface, ×0.7
along the normal, a tumble about the contact. Off the screen (`FUN_00433140`) → gone. The collision pass's flag 8
(`FUN_0040f8c0` queues it) → `FUN_0042f970`: hp 0 (the first hit, held or let go: flag 0x100 would keep it whole, but nothing sets it) → break (`FUN_004324f0`: the prop at
its position, facing like the camera's x axis, until the prop motion ends).

Behaviour 38 `FUN_0044af70`: flag 0x10000; list: f32 point, then steps {motion, start, repeats, mode}; modes: 0 leave
once off the screen (`FUN_0044c210`, the anchor and @004e5460[skeleton]), 1 turn to the point (0x1a0) and the same,
2 turn only, 3 leave when the repeats run out. Leaving `FUN_0044b1f0`: flags |0x4008001, counts, slot, state 4.

Behaviour 36 `FUN_0044a900` (the zombie the civilian releases in block 6): steps of five shorts {motion, start,
repeats, frame, flag}: at the frame the global flag byte DAT_00a396c0[flag] = 1 (block 6: flag 34 at frame 63 of
motion 1024, the climb). At its last repeat: frame < 0 → the next step; else none follows → the next behaviour, or 35.

## The agile zombie, type 0x31 (ported 2026-11-25)

Set-up `FUN_004383c0` (block 4: one record, skeleton 25 "zstin", kind 0, behaviour 19 with record +4 = motion 325;
the second record is op 0x07's two-player copy). Also the global DAT_00a115a0 / DAT_00a3b800 ("the" agile zombie —
the helpers use it, not their argument). +0x1370 = record word 8 | 0x180000; bits 0x40 / 0x80 / 0x100 = on the left
/ right wall / ceiling (with 0x20: clinging, no turning). Task @004386f0: hits (`FUN_00438780`), behaviour
@005a1fd4[+0x1314], vel += accel (+0x58..), pos += vel, pose (hooks: FUN_00438d40 animated parts 0x23dd / 0x2410 →
+1 + frame % 50; FUN_00438b20 surface following in 7 / 8), FUN_00436f00(0).

Typing: word flag 4 → a completed word only sets the hit bits (FUN_004b32f0); the hit part +0x190 is never written
for this object and task memory (FUN_004beb60) clears only its first 0x34 bytes, so it is whatever the last object
there left — taken as 2. `FUN_00436890` then takes 35 hp (`FUN_00436c50(0x23)`, unless +0x34 & 0x1000) — hp 100:
three words. `FUN_00438780`: alive → (not flagged 0x2000) flinch 1 when standing in 7 on the ground, else knocked down
2; dead → +0x1370 |= 0x200000, 2.

Decisions (`FUN_00439b70`, in 7 every frame and after 1 / 2 / 17): ground distance d ≤ 30 → 8; else (not decided,
+0x1370 & 0x2000) pick @005a20d4[kind][d in (40, 50] ? 1 : 2][(rand >> 4) % 10] (kind 0: class 1 mostly 14 / 15 / 16
/ 12 / 7, class 2 mostly 7 / 13) and try it (`FUN_00439d70`: 7 always; 8 if the attack is refused; 9 / 12 / 13 if
granted — `FUN_0043b860`: attack timer 0 and the slot; 14 / 15 a wall 60 to the side, 16 a ceiling); success marks
it decided for that distance class.
Jumps: `FUN_0043c950` (frames = max(min, horizontal distance · min / 30), min 15), as velocity (`FUN_0043cbe0`) or
position (`FUN_0043cb00`), gravity 0.0272; animation phases (`FUN_0043c690`) from 12 values {take-off motion, start,
blend, frame; flight …; landing …, end frame} — leap rows @005a2084[kind][row + side·4] {phase table, hit frame,
damage, part mask} (kind 0 row 0: 332, hit at 62, 2 damage; row 1: 331, 64, 3; row 3: 313, 41, 7), jump back
@004efcf0 (row 3: @004efd20), wall jumps @004efc90 / @004efc60, ceiling @004efcc0; skeleton 0x19 stretches them to
the jump (`FUN_0043cf40`).
- 9 / 12 / 13 `FUN_0043a4a0`: face the camera (DAT_00a396b0 = camera yaw − 0x8000), jump to 15.5 in front of the
  camera and 7.75 (at 640 wide) below its centre (`FUN_0043b9d0`), strike at the row's frame, stay there to the
  motion's end → 10.
- 10 `FUN_0043a6b0`: jump (facing away from the point, −0x100 a frame) to 50 in front of the player ±5 on the floor
  found by a vertical segment, motion set[4]; after 90 frames or at 50 → 7.
- 14 / 15 / 16 `FUN_0043afa0` with `FUN_0043ad20` (while facing the camera ±0x2000: a segment from 60 to its side,
  at 9–28 above the floor, back to it; the target 4.5 off the wall) / `FUN_0043aee0` (from 1000 above down).
- 2 `FUN_00439210`: motion set[5] (977); knocked back away from the camera by 10·15/distance (×1.5 dead) — not after
  two knock-downs (then +0x34 0x2000: no more flinching); falls (−0.0545), bounces ×−0.5 until under 0.15, waits 3–30
  frames, gets up (0x138) → decide; dead (or landed on material 0x5a) → at the motion's end `FUN_0043bed0` → 4.
- 11 `FUN_0043aaa0` (no floor within reach, from `FUN_0043b460`): motion 0x3d0, falls; lands with 0x3d4 (over 10)
  or 0x3d0 (over 15); then 7 (10 if it was jumping back); material 0x5a → dead.

## Camera mode 0x60 (ported 2026-11-25)

`FUN_0040df90`: params [t0, p0, t1, p1, t2, p2] → one (time, path) per route (DAT_00a3b264), DAT_00a39518 = 1.
`FUN_0040e4a0` (called by the held-fight aim `FUN_0040cfe0` when DAT_00a39468 < 0, and by the glide back
`FUN_0040ce90`): camera path DAT_00a11a18 = the route's path, camera time = its time, and the fight's base eye /
target (DAT_00a39620 / 38) sampled there. Cleared by op 0x31 (`FUN_0044f390`), op 0x4D (`FUN_0044eab0`) and the
camera reset `FUN_0040c920`. Stage 1: block 1 [0, 62, 70, 61] (after the moving fight: path 62, or 61 from t 70 on
route 1), block 3 [270, 57] and [555, 57], block 11 [120, 63].

## Civilian motion start FUN_00481970 (ported 2026-11-25)

Ops 0 / 1 (`FUN_00481060`), when the motion changes: rig +0x64 bit 2 (root motion) = segment flag 0x100000, then
`FUN_00481970(task, flags at the start of the command run, start frame)`. The frame record of the new motion
(`FUN_00476d40`: root pos, then per joint i16 x y z angles). Segment flags (current):
- 0x8000 / 0x10000: d = yaw of (0,0,1) through the current root + joint 1 angles (rig +0x7c / +0x10c) − the same for
  the new frame; object yaw += d. 0x8000: joints 1 and 9 (rig +0x10c, +0x58c — node stride 0x90) are re-expressed
  as R_root⁻¹·Ry(−d)·R_root·R_j so the blend starts from the same pose; else 0x10000: root angles = the frame's.
- 0x20000: object pos += joint 1 now (world) − where the new frame puts it (obj T·rotX·rotZ·rotY, frame root pos ·
  scale, frame root angles, the root node's child offset · scale); rig root ref (+0x6c..) = the frame root.
- The run's starting flags with 0x100000: rig +0x6c / +0x74 (the current root — the blend's start, `FUN_00475b80` case
  0xC copies it; the root-motion reference is +0x1160) = the frame's x / z, so the blend does not slide the body. The
  run's starting flags are the previous segment's: `FUN_00480860` tests the next segment's flags in a local only.
- Blend: 0 with 0x200000, else state +0xe (10 at set-up `FUN_0047fa70`; op 3 sets it).

## Continue and game over (ported 2026-11-25)

Player state DAT_00a143c2 + p·0x208 (functions @005b9738[state·5]): 1 continue accepted (`FUN_00483690`: rank −1,
`FUN_00483e50(p, 1)` refills lives to DAT_00a11a5c), 4 continue countdown (`FUN_004838f0` → `FUN_00483970`), 5 playing,
6 game over (`FUN_00483b90`). The player task `FUN_00483770` sends a player with no lives to state 4 (players in
play DAT_00a3b840 −1). Countdown DAT_00a14428: 0x9fff − 0x2d a frame, the digit is the value >> 12 (≈ 91 frames
each); a key (FUN_00453ee0 / FUN_00454270) while below 0x8000 → (value & ~0xfff) + 1; `FUN_00484350`: Start with a
credit → continue; below 1 → state 6. The event interpreter `FUN_0044e8b0` sets DAT_00816f7c = 1 only while a player
is in state 5 with lives (or in another mode check); every wait op (`FUN_0044f5a0`…`FUN_0044fbc0`) passes only then.

## The Stage 1 boss (ported 2026-11-25)

Two objects. The daemon, type 0x22 kind 1 (`FUN_004b4330`; behaviours @005eb3bc: 0 `FUN_004b48d0` intro, 1
`FUN_004b4b90`, 2 `FUN_004b54f0`, 3 `FUN_004b5f60`), record: +2 motion 1092, +6 / +8 exit cue (path 65, t 400),
+0xA hp 300, +0xC 210, +0xE 90, +0x10 the body's record (type 0x23 kind 0, skeleton 0x44 — `FUN_00489e30`, behaviours
@005b9dec: 0 `FUN_00489f50`, 1 `FUN_0048a200`, 2 `FUN_0048ad20`, 3 `FUN_0048ae70`). Word flags 0x4000804 (0x4: a
completed word is a hit; 0x4000000: the box's danger comes from the owner — the body sets it, `FUN_004b3da0(70, 44,
its distance)`; 0x400 toggled to hide the box).
- Intro: the daemon follows object path 0x125 at camera time (motion 1098 at 310, talking 410–591), at t 830 it is
  placed at (−1054, 30, −479.1); 300 frames later hp, the life bar (`FUN_00423ca0`, DAT_00a3b7d0 = hp / max), counts
  +1, motion 1097, a 180-frame banner (sprites 0xb85…); then phase one. The body waits for camera 63 / 515, steps in
  at t 600 (945), stands (953) and is placed at t 830 (motion 952).
- Phase one: words set up FUN_004b1510(0, 500). The daemon flies path 0x126 + n relative to the body (rotated by its
  yaw + 0x8000), n by `FUN_004b72b0` (the body's distance ≤ 60, the aggression +0x1358 against @0058fad4), at 0.3 a
  frame; while the body swings (its state 2) it swoops (paths 0x141–0x143, motion 1100 / 1101 at 15 / 1 frames);
  after a body hit it taunts (1095, paths 0x144–0x146). The box shows only in states 1 / 5 / 7 while the body walks
  or swings. A word: 40 hp (35 with two players), flinch (1089 / 1090), the body flinches with it (947 / 948 then 950 / 951); at hp ≤ 210 the
  speed set 1, at ≤ 90 phase two. The body walks at the player (its walk's root motion, held back by
  (5 − rank)·0.005 + 0.1 a frame), swings within 50 (@00518ac0 rows {motion, hit frame, range, voice frame,
  damage}: 942 / 943 / 944, hit 164 / 132 / 150, 4 damage) and backs off to 70 (955 / 956, then 953 / 954).
- Phase two (the body collapses: 949, enemies −1): words FUN_004b1510(0, 400); it rises 0.15 a frame² to y 60, then
  eases (60 frames) to the start of a run; the first time a 180-frame banner; then "3, 2, 1" (180 frames, sprites
  0xb90 − n), a run along path 0x162 / 0x163 (n from @0058fb94 by @0058fb74[aggression]) 10 ahead of the camera at
  @005eb3dc[rank] (0.33–0.77) frames a frame, typeable only then; at @00598a90[n] (130 / 120) it strikes (7).
  A word: 40 hp (35 with two), flinch, back to path 0x166 and around again; hp < 1 → death.
- Death: once the fight camera is back (DAT_00a3946d), motion 1091 at (−1066.2, 40, −490.2); after 0x1b frames its
  line 0x1d; it falls to the floor; the camera circles it (eye = pos + Ry(yaw + 8·i)·(10, 0, −20), y 30); after 300
  frames the camera returns and DAT_00a396c3 = 1 (flag 3 — the script's wait_flag 3). Event op 0x32 (`FUN_0044f420`)
  ends the fight like 0x31.

## Breakable props, items and scenery, type 0x41 (ported 2026-11-26)

- **Placed props** `FUN_00454d10` → set-up @005b5198[kind] (most kinds: `FUN_00454d30`, a switch on the kind —
  case values are the kinds), task @005b52d4[kind]. Common set-up: 0x380-byte object, pos +0x1a4, angles +0x1d4..,
  +0x294 = record hp, lifetime +0x11c = record hp with +0x19c = DAT_00a11850 and +0x19d = 0 (kind 4: −1). A word box
  (`FUN_004bec00(FUN_004b2a30)`, flags @005b5410[kind]) only when that is non-zero **and** the record's skeleton
  byte (the item) is non-zero — Stage 1: kinds 0, 4, 34 (0x400018).
- **DAT_00a11850** = the script counter of the block (`FUN_0044ec10`, evt_next_script: +1, 1 at a new block): the
  props' lifetime counts its changes (`FUN_00454a20`: removed once the count passes +0x11c).
- **Scenery word boxes** (word flags 0x8000 / 0x400000): shown while DAT_00839c90 = 1 (**event op 0x66**,
  `FUN_0044fb10` → `FUN_004b2a20`) and the owner's view position projects inside ±320 × ±240 (`FUN_004b3c30`) — no
  fight needed. An enemy wait (ops 0x43 / 0x44) that passes with none left → `FUN_004b29d0`: targets dropped,
  DAT_00839c90 = 0, the item timer ticks (`FUN_0040b2d0`). A targeted scenery box loses the target when 0x66 is off.
  Completing the word (flags 0x18 path of `FUN_004b32f0`): +0x34 |= hit bit | 8, hp 0, dead flag.
- **Kind 4** (`FUN_00456070` / `FUN_004590c0`): sub-type = record angle z → @005b5b10 {i16 prop type, i16 break
  motion, u32 sound, i16 radius, i16 anchor height}; intact models 2 / 3 / 8 / 9 → 0x185d / 0x1a9c / 0x185e / 0x185f
  (+0.8 up unless 0x1a9c), else the prop skeleton at frame 0. Flag 8 → +0x334 = 1, the item counter, break motion;
  at frames − 2 a box with an item goes, one without stays as debris. Shadow 0x110d ×10 / 0x110e ×8 at the default
  floor + 0.2. Stage 1 removals: camera path 0x39 time 0x14a, path 0x3f time 0x96. Sub-type 11 is game mode 1's
  hidden item (its spawns are behind `branch_mode 101`).
- **Kind 34** oil drum (case 0x22 / `FUN_0045d3b0`): 0xa81, hp 2, lifetime +0x19f, floor +0x2e8 = y − 7.35; broken →
  two pieces 0xa86 (`FUN_0045d990`: vx / vz (rand % 11 · 0.01 + 0.1)·±1, vy i·0.5 + rand % 21 · 0.01 + 1.5, x angle
  ±0x4000 springing back ((a + v) / 32), z spin −0x40 − rand % 65; gravity 0.05444; hull @005b6608 (0x37 points ·
  0.001, `FUN_0045dcd0`) below floor − 0.1 while falling → state 2: rocks about its lowest hull point; blinks after
  0x96, gone after 0xb4) and the item at the floor.
- **Items** (`FUN_00458220`): counters DAT_00a39560[item] (1, or rand % angle x + 1); item 16 → `FUN_004674c0`:
  @005b80b4[stage][angle x] three items, weights by the lowest lives in play (0–1: 70/20/10, 2: 50/30/20, 3: 30/40/30,
  4: 20/30/50, 5: 10/20/70); Stage 1 tables [8 5 5], [9 8 14], [3 3 4]. `FUN_00454b50`: 5 → DAT_00a3bac0 | 2 (big
  heads: zombie node 2 drawn ×2, skeleton 14 ×1.8 / 1.8 / 1 — `FUN_00442bc0`, `FUN_004390b0`), 6 → | 4 (word set-up of
  group 0 → group 7 (ZE05, level @0058ed50[rand % 40]) once, | 0x100; cleared by the challenge's end), 7 / 8 / 9 / 10 →
  rank −2 / −4 / −6 / +2 and DAT_00a3bac4 += 2, 11 → +2 and | 8 (group 0 → group 5 −2), 12–15 → 0x10 / 0x20 / 0x40 /
  0x80, 0x11–0x15 → DAT_00a145b4 (last four). Saved rank DAT_00a3bac8; DAT_00a3bac4 at 0 → rank back, flags & 0xe6.
  Item 1 → `FUN_00463ad0` (life +1 up to DAT_00a11340 = 5, else +300); others `FUN_00463de0` (@005b6db8[item] {model,
  points, scale, y}, @005b6ec0 bonus: 3 → 50, 4 → 100). Both collected at once and shown 0x31 frames with the pickup
  sparkle 0x11b3 + frame (player 2: 0x11e5).
- **Scenery kinds** (no words): 6 fountain splash (0x106f… loop), 7 sign 0x17ea, 9 the church window (0x1284 at
  world z −5; flag 31 → 0x1285 + shards: prop types 8 / 9, motions 0x1f7 / 0x1f8, offset (−0.7741, −0.0591, −171.08)),
  31 animated loop, 38 / 39 church books (0x1280, tables @005b5bd0 / @005b5ca8 with angles in degrees ×182.044),
  41 shutters 0x961, 44 @005b6458, 45 banners at y 65, 50 model sets @005b6c68, 52 two models, 57 two models, 66 signs
  @005b6f68 / @005b71e8, 77 nothing; 3 patches the opening car's models (not ported); 0 (stacked barrels,
  `FUN_00455ca0` / `FUN_00457860`) and 40 (`FUN_00456a70` / `FUN_0045f100`) not ported.
- **The player's shot** in typing modes: every correct letter sets DAT_00839c70[p] (`FUN_004b32f0`) → the trigger
  (`FUN_004b14e0` in `FUN_00452e70`) → `FUN_004840a0` fires at the aim point DAT_00a143d0 / d4; `FUN_0040ed70` tests
  every object queued by `FUN_0040f8c0` (view position +0x70, radius +0x124; `FUN_004109b0`) and the nearest gets
  flag 8 (`FUN_0040f5b0`). That is how scenery (books, signs, shutters) gets knocked about — ported 2026-11-26
  (core/shot.ts): cursor = trunc(−P·anchor.xy / anchor.z) of the targeted owner (`FUN_004b31f0`); keys trunc(−z·10);
  walls = the area meshes from the eye along the ray over 1000 (`FUN_0040f380` / `FUN_0040f4b0`, impact effect
  `FUN_0040f980` not ported); word owners (+0x33 = 0xdc, `FUN_004ae920`) absorb unless flag 8 is already set.
  Book (kind 38, `FUN_0045e8e0`): hit → model 0x127f, vy 0.75, gravity 0.04083, spins ±(rand % 129 + 128) about y / z;
  a hull point (@005b5d68) below its rest height → lands on it (spins ×−2), spins ×1.05 a frame until yaw 0 / z
  0x4000, rest. Stack (kind 39, `FUN_0045ee20`): hit → books slide −z 0.3 a frame, book k turning 0x300 and falling
  0.4083 from frame 2k, down at the default floor + 0.463 (first) / + 1.6205 (1.2 apart, turned 0x17c0 − k); then
  blinks 0x3c frames and goes. Registration points: 38 (x, y − 1, z) r 3; 39 (x, y + 3, z) r 5 while intact; 41
  (x, y + 5, z) r 7; 44 (x, y + 5, z) r 5 while intact; 57 (−697.04, −9.861, −529.24) r 5; 66 (x, y − 3.5 / −5, z)
  r 4 / 6.5; held items their position, r = kind's screen radius.
- **Kind 0 barrel stack** (`FUN_00455ca0` / `FUN_00457860`): stack = record hp → @005b5a48 (10 bytes: i16 x, z ·0.1,
  item, ?, level, supports n, support indices; count @005b5a6c), lifetime = record skeleton byte; per barrel model
  0x1a9c, hp 2, r 5, y = floor − 0.1 + level · 7.54, random yaw (stack 0 barrel 3: yaw 0, spin −0x80 − rand % 129).
  Slots DAT_0081810c[stack · 9 + i]. A support gone / not standing → fall (y + 3.77, spin, slide 0.1–0.2 along the
  yaw or opposite, target ±0x4000), gravity 0.01361, hull @005b554c (96, y − 3.77) below floor − 0.1 → roll (spin +=
  (target − a − spin) / 16, a += spin / 8 while |spin| > 0x20). Hit → state 3: level 0 → `FUN_00458620` (prop 0,
  motion 0x200, 0x48 frames), others → `FUN_00458290` debris (15 pieces @005b57cc / @005b5828 / models @005b578c,
  v (sin, 1, cos)(i·0x1000)·(rand % 21 · 0.01 + 0.1), spins rand % 2049 − 0x400, gravity 0.06805, floor + 1 ×−0.8,
  0x48 frames). Registered at (x, y + 3.77 standing, z), r 5.
- **Kind 66 signs** (`FUN_004622d0`): only 0x1119 / 0x111a / 0x111b register; hit → spin x = rand % 513 + 0x600;
  DAT_00a3b84c (the screen-shake counter, `FUN_00484640`) at 0x17 / 0x2f → ±(rand % 513 + 0x20·counter); spin −=
  (a + spin) / 24, a += spin.
- **Kind 40 window panes** (`FUN_00456a70` / `FUN_0045f100`): set = record skeleton byte, n @005b6338[set]; set 0
  church (0x1287 / broken 0x1288), set 1 @005b5d98 (0x187a while DAT_008180f0[i], reset 0x01010101 per stage; else
  0x187b), sets ≥ 6 @005b634c / models @005b63a8[set − 6]; 40 shards 0xcdc + k (scale @005b63fc[set] · 0.01, gravity
  0.02722, floor + 1 ×−0.4, 100 frames); registered r 5.5 at y + 2.5 / 8 / 5 / 0; lifetime +0x11c counted at
  +0x1bb / +0x1bc; removed at path 0x74 time 0x50 and path 0x77 time 10.

## The players' bodies (ported 2026-11-26)

- `FUN_004872b0` (stage start): per player a 0x13f8 character DAT_00a14438[p] (stride 0x208), skeleton @005b99c0[p]
  (57 "player1", 58 "player2"), motion @005181c4[p] (853), node draw callback `FUN_004873d0` (the node models, plus
  extras for motions 0x353 / 0x37f), box slot 0xe + p.
- The player task `FUN_00483770` runs the body routine DAT_00a14440[p], then `FUN_004844b0` → DAT_00a1443c[p]:
  `FUN_004844d0` draws the rig (`FUN_00474ff0`) while DAT_00a145c4[p] bit 0, counter +1 always.
- Body routines: `FUN_00486ca0` (via 486c60–90: at the eye DAT_00a396a0 with the player's angles; set by the
  per-fight handlers FUN_0040e090–0040e180), `FUN_00486e60` → `FUN_00486ed0` seated (camera mode 0x12 0): shown,
  motion 0x34b (2P player 2: 0x373); path 0x30 → object path 0x11f, 0x31 → 0x120 up to time 0x104 (yaw + 0x8000),
  seat T(path) · rotY(yaw) · (@00518230[p + DAT_00a3b840·2], 0, 0.239) (1P: −4.6755), y 0; path 0x32 at time 0xc →
  motion 0x342 (2P p2: 0x35d) blend 5 → `FUN_00487100` (hold the last frame). `FUN_00487140` standing (mode 0x12 1):
  @00518248 position, yaw 0xee05 (2P p1 0xf8e3), motion @00518274 → `FUN_00487260` / `FUN_00487240`.
- Bit 0 cleared by ops 0x31 / 0x32 (`FUN_0044f390` / `FUN_0044f420`), 0x4D (`FUN_0044eab0`) and `FUN_0040d930`.
- Note: 0x8c9 (car_pl #8) is the car's steering wheel and 0x8fd (char_adv00 #0) a thin rod (antenna) — the earlier
  "soft top" / "steering wheel" reading was wrong.

## Doors (0x44), chairs (0x33), mice (0x52) (ported 2026-11-26)

- **0x44** `FUN_00464550` → @005b78b8[record hp]: 0 `FUN_00464570` / `FUN_004655c0` church doors (prop type 2 for
  0x1444 else 3, motion 0x1fe, drawn in world space, frame +1 while flag 18 up to frames − 2, flag 19 removes; node
  +0x2a8's matrix → the collision transform); 1 `FUN_00464610` / `FUN_00465710` hinged doors (tail: +0 kind, +4 model,
  +8 mesh, +0x10 direction, +0x14 swing phase, +0x20 open flag, +0x21 remove flag): opening 0x3c frames (kind 4:
  0x82) from @005b7eb4[kind] {x, yaw, z} (kinds 0 / 2 / 3) or @005b7ec8[kind] yaw; ±x / ±yaw by the direction's sign;
  drawn T · rotY(yaw) · rotZ · rotY · rotX · scale; hit after opening → swing (sin · ±1024 · direction);
  3 `FUN_00464840` / `FUN_00465b10` prop type 0xb, motion 0x1fd, every node as 0x18a2 (Stage 1); 17 `FUN_004654a0` /
  `FUN_00466950` a fixed model with tail scale.
- **0x33** `FUN_004216f0` → by hp: 4 `FUN_00422280` chair (tail model, mesh or radius, flags +0xc push on, +0xd
  remove; `FUN_004223e0` pushed by characters), 2 `FUN_00422120` fixed model (removed at camera time tail +0xc or
  flag tail +0x11); 1 `FUN_004218f0` and others are other stages'.
- **0x52** `FUN_0042d020` / `FUN_0042d100` mouse (mouse.bin, models 0x13d3–0x13dc).

## Pushing between objects (ported 2026-11-26)

- `FUN_00410230(sphere, r)`: against last frame's registrations (`FUN_0040f8c0`'s list, copied by `FUN_0040ec80`:
  object, flags, sphere centre +0x12c..+0x134), skipping the caller (DAT_00a115a0), flags 0x80008000 and 0x10; the
  other's radius +0x128 (0 → +0x124). Overlap |P − Q| ≤ r + R → A = P + r·dir(P→Q), B = Q + R·dir(Q→P), key
  trunc(|P − Q|·10); nearest (`FUN_0040fe80`): n = B − A, |P − B| (DAT_00a3f328), |A − B| (DAT_00a3f32c), other
  DAT_00a39684; depth = |A − B| ≤ R ? r − |P − B| : |P − B| + r; n normalised; the other's +0x138 = caller, +0x13c =
  depth, +0x140 = −n. Registration needs no flag 0x8000 and the view z ≤ 0 (or flag 0x10).
- Users: zombies `FUN_00443950` (the rig's +0x12f4 callback; +0x1370 bit 0x40000000 from the set-up): the push taken
  (+0x138: pos += −n·depth·0.1, ×1.8 when the pusher has flags 0x18000000, x y z), then its own test (x, z; ×1.8 with
  its own 0x18000000), bit 0x800000 marks a push, and every 0x3c frames while pushing bit 0x400000 flips (a turn
  direction); sphere `FUN_00443b10` (x, y + 3.5 + 1 (0.5 with 0x2000000), z), radius 3.5 (+0x124 = @004e5460[skeleton]).
  The agile zombie `FUN_00438b20` (bit 0x100000, radius ×2/3, centre `FUN_00438c30` y ± 1.4r), the chair
  `FUN_004223e0` (sphere `FUN_00422500` (x, y + r, z)), the frog `FUN_00427e70`. Bit 0x20000000 / 0x80000 then
  runs the mesh push-out `FUN_0040ff10` (not ported; the chair is kept on its floor instead).

## Type 0x40: the creatures in the water, the panel (ported 2026-11-26: `objects/t40-eels.ts`, `core/chain-rig.ts`)

- Set-up `FUN_00429700` by record kind (+0x1310): kind 2 → `FUN_0042b710` (the panel); kind 1 → n creatures (Stage 1:
  4; 5 in blocks 1 / 0xe / 0x12; +2 with two players; at most FUN_0041ac10's free DAT_00a3b280 entries), each a task
  `FUN_00429940` (then `FUN_00429ef0`) with a word box in game modes 5 / 6 / 9 (+0x33 |= 0xdc, word flags
  0x30000018, hp 1); n = +0x131f. Shared globals: DAT_005fa5e8 count alive, DAT_005fa5ec whose turn, DAT_005fa634
  frame of the last attack, DAT_005fa638[10] members, DAT_005fa660 surfaced (the panel waits for it).
- State block (0x504 bytes, +0x1394): [0..2] last position, [3] [4] record x / z, [6..8] leap start, [9] fall spin,
  byte +0x2c / +0x2d wander cell, [0xc] [0xd] wander target, [0x10] heading, [0x11] turn rate, [0x12] / [0x13] turn
  count / limit, [0x14] speed (1 / 2), [0x16] path segment, [0x17] path t, [0x18] path speed @004df1b8[variant],
  [0x1a] variant (Stage 1: block 3 → 0, 8 → 1; +0x1354 = the same: the model set), [0x1b] count, +0x70 the rig,
  +0xa4 the joint records. Object: +0x1334 timer, +0x1338 start wait (n·20), +0x1348 / +0x134c leap t / dt, +0x1350
  scale 0.75, +0x1358 avoid counter, +0x1360 dying (squash), +0x1364 nudged.
- Paths @004dee98 + (n + variant·10)·16: 8 signed byte (x, z) points from the record position; position =
  `FUN_00435a30` basis ((1−t)²/2, (1−t)t + ½, t²/2) over points seg, seg+1, seg+2. Wander target: x = (@004df200[v·2]
  + rec x − 4·r) + rand % (r + 1) + cell·r with r = @004df20c[v·2] (z: the next bytes).
- States (+0x1314): 0 wait (flag 0x8000, not drawn); 1 path (yaw += (heading − yaw)/4; its turn and segment > 3 →
  `FUN_0042afc0`; segment > 5 → 5); 2 turn to the player ±0x222 a frame, 0.1 forward; 3 leap (x/z = start + (eye −
  start)·1.6t, y = start + 0.9·((eye y − start y)·sin(t·0x8000) + 2·sin(camera pitch DAT_00a149ec)), pitch
  (1 − t)·0x2000, all while t < 0.55; dt 0.027 − 0.0005 a frame; dt ≤ 0.01 → `FUN_004846d0(p, 1, 10)`); 4 fall
  (vy −0.04, pitch spin −0x240 ×1.01, back at the water → new cell, turned round, speed 2); 5 wander (1/32 yaw
  easing; avoidance every 31+ frames 20 steps ahead within 6; new cell after 600 frames or within 5; speed 1 + its
  turn + 0x5a frames since the last attack → `FUN_0042afc0`, else pass the turn); 6 dead (task `FUN_0042b500`).
- `FUN_0042afc0`: in a fight, the attack timer at 0; from state 5 only on screen (`FUN_0042ca90` / `FUN_0042cab0` =
  trunc(P·view x / z), trunc(P·view y / z) within ±240 / ±180, else the turn passes); turn rate and limit
  (|angle| · 0.00183 frames); state 2.
- Hit (flag 8 from the completed word; any state but 0): motion 0x242 (blend 4), counts −1, +80 score, effects
  (`FUN_0041e0a0`, `FUN_0042bf90`), the turn passes in states 1–3 (DAT_005fa634 −= 0x5a); unless the last, flag
  0x10000. `FUN_0042b500`: 60 frames, sinking to the floor + 1 (vy −0.01633), then the task ends — its member entry is
  cleared and then written back (a dead one can keep the turn).
- Drawing: yaw + 0x8000 for the rig; block 3 (stage 0) a second pass with flag 0x1000000 at (start − (y − start)) −
  1.75 (−4 in state 3; pitch + 0x8000 in 2 / 3) — the reflection in the canal; shadow model 0x110d at the floor +
  0.1 with T · rotY · T(0, 0, −1) · S(4, 1, 8). Camera path 0x57: the task returns at once (nothing drawn).
- **Chain rig** (`FUN_00472910` / `FUN_00473380`): see core/chain-rig.ts's header (half-rate frames, the joints'
  halfway smoothing on even frames, tail joints 8 / 9 bent by the leap, models @00504d90[j + kind·10], seam tables
  @00504b50 + j·0x40 and @00504d10 / @00504d41 / @00504d54; state 6 draws joints 1–7 with joint 7 as 0x13bf / 0x13be).
- Panel `FUN_0042b7e0`: komono_st1b #12 (0x1880, a translucent quad 11.2 × 7.5) at (record x, −9.27, −538.8):
  0 wait for DAT_005fa660; 1 tip (+0x600 about x to 0x4000, y +0x40 past 0x1800), slide z by 0.8 − 0.025 a frame then
  +3; 4 rest, shot → 2 thrown (vy 0.6, tumbling ±0x200 slowing by 1/32) until a corner (@005a1cc0) is under the floor
  + 0.2 → 3 rolls about it until flat → 4. Drawn twice (second turned 0x8000, ×1.25 y). Gone after
  (+0x1f4·2 + 2) script changes (+0x1f4 = 0 in block 3, else 1).

## Types 0x20 and 0x24: figures without words (ported 2026-11-26: `objects/t20-t24-figures.ts`)

- 0x20 `FUN_00437cb0` → `FUN_00437de0`: background zombies (Stage 1: skeleton 7 znsam2 — the opening street ×4,
  block 1 ×1). Extra byte +0 skeleton, +1 kind, i16 +2 / +4 removing camera cue, +6 motion (0 → @004ef9cc[rand & 3]
  = 0x436 / 0x438 / 0x439 / 0x43a); kind 2: box f32 +8..+0x14. Rig order 5, root motion on, counter = rand, radius
  @004e5460[skel] (10). Kind 1 yaw ∓0x40 a frame (hp 0 → −). Node hook `FUN_004382d0`: joints 4 / 7 / 11 / 14 also
  draw their child's model at T(child offset); joint 2 ×2 with the big-heads item. A shot (flag 8): +80 score, part
  effects, flag 1 off, motion 0x415 (blend 5) → `FUN_00438130` until the last frame → `FUN_004381e0` 0x78 frames y −=
  0.04, gone (blood pool `FUN_00412a70`). Stage 3 block 0xd variants (`FUN_00438270`) not Stage 1.
- 0x24 `FUN_004782e0` (kind byte +5; Stage 1 kind 0): bodies — extra +0 → model overrides (FUN_00476360: codes <
  0x24 → @00518068[code] = {joint 2, model}), byte +4 skeleton, i16 +6 / +8 the removing camera cue (object flag
  0x2000000: flag +6), +0xa motion, +0xc frames before motion +0xe (blend +0x10; `FUN_00478610`). Rig order 1, rig
  flags | 4, counter = hp (−1 random). Not registered for shots. Draw `FUN_00478b60` (skeleton-specific extras for
  0x53–0x55, other stages).

## Type 0x25: cut-scene actors (ported 2026-11-26: `objects/t25-actor.ts`)

- `FUN_004796a0` → `FUN_004798b0` (a command list; end → `FUN_0047a360` idle). Stage 1: block 1's wounded agent
  (skeleton 62 "hou", two scripts) and block 14's ending (skeletons 57–60; 58's list ends at once for player side
  0 — command 10). Extra: byte +0 skeleton, i16 +2 / +4 the removing cue (flag 0x2000000: flag +2), +6 an extra model
  set (`FUN_0047aaf0`, 0 in Stage 1), +8 → model overrides, +0xc → {?, rig flag 4 mode, motion, counter (−1 rand %
  10)} then commands (see the file's header for the op list; waits 0 / 1 / 4 by frames, camera cue, motion frame,
  flag, passing a point; 0 / 1 also unfreeze / freeze the motion counter +0x1328).
- Rig: FUN_004742a0 leaves +0x64 = 3 — root motion on (true for types 0x24 / 0x25 too; 0x20 sets it again).
- Node hook `LAB_0047ad60` (joint table @0x47b4f0): joint 2 — head mode +0x1334 (command 14): 2 talking = talk heads
  (0x39 0x152f, 0x3a 0x153f, 0x3b 0x1556, 0x3c 0x155d, 0x3d 0xd64, 0x3e 0xc71; 0x36 / 0x3f others) +
  @005b8fbc[+0x1338++ % 13]; 1 blinking (skeletons 0x39–0x3b: 0x1537 / 0x1547 / 0x154f + @005b8fbc[n]) while n =
  (frame + 20·+0x131f) % 150 < 13; ×2 with big heads; +0x1368 head look (`FUN_0047b570`, command 12, not in Stage 1).
  Props by skeleton / motion: 0x3e motion 0x16f joint 8 frames 0–0x6b model 0x81e (T(−0.3, −1.4, 0.6) · rotY 0x4800 ·
  rotX 0x1000 · S 0.15); others (0x3b / 0x3c muzzle flashes 0xe61, 0x3f joint 1 0x12a8, motions 0x353 / 0x375 /
  0x386) are not in Stage 1's scripts.
- DAT_00a1112c (a scene skipped this frame) removes them.

## Types 0x28 and 0x29 (ported 2026-11-26: `objects/t28-t29.ts`)

- 0x28 `FUN_00420d10` / draw `FUN_00420f40` (blocks 5 and 11, hp 0 / 1): a burning car (char_adv04 #8 = model 0x33)
  on object path @00599070[hp] = {359, 671} / {360, 667}: placed at the start time, follows the path at the camera
  time once camera path 0x3f reaches it (block 14's boss intro), gone at the path length. Flames facing the player
  (eff_1 0x13ad + frame % 15 at +5, S(1.5, 2, 1); 0xb9e + (frame & 7) at +8, T(0, 0, 12), S(7)) while +0x1324 = 0.
- 0x29 `FUN_00421380` (blocks 3 and 8): model sets in the canal — @00599080 (hp 0, 9 models), @00599170 (hp 1, 6),
  @00599218 (hp 2): {model (common #127 / #128), x, y, z, yaw, scale}; gone at the cue extra +0 / +2.

## Type 0x12: model flipbooks (ported 2026-11-26: `objects/t12-flipbook.ts`)

- `FUN_0042d260` → `FUN_0042d2f0` (Stage 1: block 6's door, door_1.bin #41 → #42…#95). Data at record +0x24: i16 +0
  first model, +2 delay (−1 never), +4 → collision mesh (+0x14c; not ported), +8 per-frame function @005a1ce0[i]
  (0 = FUN_00403090, i.e. none; 1–9 other stages' effects), +0xa / +0xc removing camera cue (exact time), +0xe start
  model, +0x10 last model, +0x12 starting flag (−1 none), f32 +0x14 step, +0x18 scale. Drawn T · rotX · rotZ · rotY ·
  S; registered for shots; flag 0x8000 once it starts.

## Zombie hit flinch and the rig's second channel (ported 2026-11-26: `core/rig.ts`, `objects/t30-zombie.ts`)

- The rig state holds two channels interleaved: channel 0 at +0 (counter), +8 (frame), +0x18 (index), +0x20 (motion),
  +0x28 (blend start), +0x30 (length), +0x37 (flags); channel 1 at +4, +0xc, +0x1c, +0x24, +0x2c, +0x31, +0x38, with
  repeats +0x33 and roots +0x34 / +0x35; +0x36 = the active channel. Each joint record's +0x8e is its channel
  (`FUN_00476160(root, ch)`: joint root's subtree, 0 = all). The slot loads (`FUN_00475b80`: cur / A / B / A = cur)
  fill only that channel's joints (the root position with channel 0); `FUN_00475660` takes each joint's channel's
  flags and blend fraction (`FUN_00474b30` per channel).
- `FUN_00475950(rig, root, motion, ch)` starts a channel: +0x34 + ch = root, +0x36 = ch (a channel-0 start — any
  blendTo / play — ends channel 1), A = the current pose, B = the target (odd frames: halfway, FUN_00475e80).
  `FUN_00475ad0` channel 1 with repeats (back to the main motion via `FUN_00475b30` over that many frames, flags
  0x11); `FUN_00475a80` channel 1 held (flag 8); `FUN_00475a20` channel 0 on joint 9's subtree keeping channel 1.
  `FUN_00475240` steps channel 1 (as FUN_00475100) and ends it at its last frame or when the return blend has
  caught up with the main frame. Zombies (`FUN_004438b0`) and the agile zombie advance both counters.
- `FUN_00442f30` per player hit: +0x1368 = result, `FUN_004430d0`, then alive → `FUN_004434a0` (result 2 → 1 with
  a random part rand % 3; results 1 / 3 flinch, others only skeletons 0x12 / 3; 4 → groan) and, unless the result is
  5, the hit voice `FUN_00437ab0(obj, 0)` — one rand call (the port missed it before).
- `FUN_004435b0` flinch: motion @005a263c[skel][kind][@004e79f0[part]] (0x40f head, 0x40a, 0x40e arms, 0x40c, 0x407
  legs …); parts < 9: channel 1 on joint 1 (10 frames back, 20 after a lost limb), flags2 0x1000; legs: the whole
  body plays it, flags2 0x2000; object flag 0x40000000 meanwhile. `FUN_00443750` (each frame first) clears 0x1000 /
  0x2000 once channel 1 stopped / a quarter of the motion played (result 3: at the end) and then 0x40000000;
  `FUN_00443860` (behaviours' motion switch) does nothing during 0x2000 and only moves the legs during 0x1000.

## Word set-up details (2026-11-26)

- Event op 0x68 (`FUN_0044fb50` → `FUN_004b3d50(a, b)`): DAT_005ea734 = a / 10 (default 2000), DAT_00839ca8 = b / 10
  (default 0) — FUN_004b16b0 clamps the rank-adjusted value p to [min, max] before the < 3 test and the level.
  Stage 1: block 3 `190 100` (p in 10–19 → level 1–2), block 4 `2000 0` (max 200). Not reset between blocks.
- `FUN_004b1510` stores (group, budget) in DAT_00839cb8 / cb8 and calls `FUN_004b3d00` first: every owner in
  DAT_00a3b280 with a box → `FUN_004b3cb0`: targets on it dropped, its line cleared (FUN_00401260), its letter slot
  freed (FUN_004b23e0); both typing buffers emptied.
- Event op 0x2f (`FUN_004b3de0`): 1 saves the rank (DAT_005eaa14), 0 restores it; Stage 1 only saves in the ending.

## The player's position DAT_00a396a0 (ported 2026-11-26: `World.player`)

- Not the camera eye (DAT_00a149e0): a per-frame function DAT_00a395e0 chosen by `FUN_0040e2a0(mode, n)` →
  @005983e4[n + mode·9]. Paths (ops 0x31 / 0x32 / segment start 0x4d, Stage 1 n = 3 → `FUN_0040e0c0`):
  `FUN_00452640` = the camera matrix (DAT_00a14960) · (0, −15, 0), and the player angles (DAT_00a396ac..b4) from the
  camera. Fights (camera mode 0x21 n → mode 2): 4 `FUN_004526f0` → 0x452730 = the eye at the fight's start, 6 / 7
  `FUN_00452a30` / `FUN_00452b60` = the fight path's eye at its own time (DAT_00a3960c); y − 15 (DAT_004dd558), or
  the default floor when event op 0x36 set DAT_00a39654 = 1 (not in Stage 1).
- Readers: every character's targeting and distances (zombies, frogs, the agile zombie, civilians, the boss, the
  player body); the creatures in the water and the boss's death camera use the eye.

## Letterbox, lives, blood pools (2026-11-27)

- **Letterbox task** `FUN_0047f4a0` on DAT_00a3e7b4 (event op 0x1F `FUN_0044ef50`, civilian op 0x1B; 5 at the stage
  start `FUN_0044e9c0`): 1 — the bars (model 0x96F at view (0, ±0.35 ± c·0.0025, −1)) slide away over 40 frames →
  2 (play; DAT_00a3b7c0 = 1); 3 — slide in → 4 (DAT_00a3b7c0 = 0); 0 / 5 — in at once; 6 — gone at once; 7 — back
  to the previous mode (DAT_00a3b85c); 8 — a full-screen 0x96F. Port: engine core/frame.ts `stepHud`, `World.hud`.
  DAT_00a3b7c0 gates the box task in mode 6 (`FUN_004b2a30`, DAT_00a3baa8 = 0 in play): boxes only while it is set
  (`World.hud.wordsOn`).
- **Lives** `FUN_00487d40` (player 1, only in mode 2 and DAT_00a14048 & 0x18 = 0): sprite 0x62B "1P" at (30, 412 +
  DAT_00a3c1e9) and per life 0x736 + ((frame + 4i) / 3) % 7 (a burning torch) at x = 60 + 32i; anchor flags 0
  (top-left). Player 2: 0x62C at 584, torches 0x73E… leftwards from 548.
- **Blood pool** `FUN_00412a70` (gore DAT_00a3c1e3 < 1, typing mode) from the sinking zombie, the frog, the agile
  zombie and the background zombies: tasks `FUN_00412b10` → `FUN_00412de0` → `FUN_00412f00` (objects/blood-pool.ts).

## Typing HUD: word rank, PERFECT, gauge (ported 2026-12-02: `engine/src/objects/typing-hud.ts`)

- **Word rank** (the box's finish task `FUN_0040aa90`, 0x5A frames): frames the player was on the word (box +0xa0[p]:
  0 at the target's start FUN_004b3080, +1 every frame it is the target in FUN_004b32f0, max 0x708) / (word record
  i16 +0x9e · 0.01): < 200 A, < 260 B, < 320 C, < 380 D, else E; none for 1-character words, word flag 0x10 or the
  challenge (DAT_00839cac & 0x20). `FUN_0040aeb0`: rank points @00597a60 (bytes 40 30 20 20 20), at 100 the game rank
  DAT_00a3b856 + 1. Popup `FUN_004adda0`: "RANK" 0x1b80 (player 2: 0x1b82) ×0.75, then 0x1cc3 (red figure) and the
  letter 0x1cc4 + rank, at the box (x within ±(z/P)·220), fitted like a box of width 8 (FUN_004affd0), alpha
  1.5 − t/90, squashed over the last 15 frames.
- **PERFECT** DAT_00839c78[p] (`FUN_004b3b30`): +1 for a word finished with no wrong key (box +0x4c & 2/4), 0 on a
  wrong key (mode ≠ 5); max 999; reset by FUN_004b2990 (game start). Shown by `FUN_004ad520` at (−30/P)·(224, −132),
  depth 30: 0x1cab + digits 0x1cb6 + ones / 0x1cac + tens; a new count shines (FUN_004ad8a0 turns the light), 0 →
  "MISS!!" 0x1ca5 blinking 80 frames.
- **Gauge** `FUN_004adb50` at (−30/P)·(310, −154): every new count is added to a sum; past the threshold (400, +100
  each time) → a life (FUN_00484aa0) and the 1UP effect 0x11b3 + frame (FUN_004ad980). Bar 0x1c28, sum 0x1c27, shown
  sum 0x1c26 (render groups 8 / 9 / 10 = draw order).
- **Glass** (`FUN_0040a330`, the finish task's first frame; also FUN_004b32f0 on a wrong key for word flag 0x200000):
  the box breaks into 5 rows × width shards, models 0xd56 + rand % 5 (task `FUN_0040a550`, 60 frames, falling 0.01 a
  frame, spinning rotX·rotY·rotZ, alpha 1 − (t/60)², sized by depth like the box). 7 rand calls a shard.
- All from `FUN_004aeae0` (letterbox mode 2, player state 5 / 4). Game mode DAT_00a3e760 = 1 (Original) adds the
  item slots **F1–F4**: `FUN_004adf70` draws DAT_00a145b4 + p·0x208 (4 items 0x11–0x15, filled by FUN_00454b50),
  `FUN_004ae220` reads key codes 0x3a–0x3d (scan codes F1–F4 via @008479f0) → `FUN_004ae370` uses one: 0x11 rank −6
  (DAT_00a3bac4 += 2), 0x12 / 0x15 900-frame effects (DAT_00a3bad0 0x400 / 0x2000), 0x13 / 0x14 FUN_004b27e0 /
  FUN_004b2840 (all words / one word finish). Ported: engine objects/item-slots.ts.

## Item message window (ported 2026-12-02: engine objects/items.ts ItemMessages, web game.ts loadSpriteQuad)

- `FUN_00458220` (an item comes out) → `FUN_0040b0b0(prop)` (not for item 1, not in mode 5): task `FUN_0040b110`
  with item = prop +0x1a0, flags = prop +0x34, a ticket DAT_005f1bed++. Messages queue: a task draws only while its
  ticket = DAT_005f1bee, for t = 0…0x78, then DAT_005f1bee++. Life (item 1): `FUN_0040b270` from FUN_00463bf0, flags
  2 / 4 → also sprite 0xbe9 at (176, 362) / 0xbea at (464, 362). Challenge bonus: `FUN_0040b1d0` (y − 160).
- Draw `FUN_0040af60(item, x, y, t)`: the icon model @00597ad4[item] at view (−(x + bx)/P, −(y + by)/P, −1),
  rotY(364·t − 21840), scale s · 0.03, white light ({bx, by, s} @00597b30[item·3]); then the window sprite
  @00597a7c[item] at (x + 320, y + 362), FUN_00493d60 4th arg 2.0 (likely depth), flags 10 (centred). Sprites are
  256×64 (scr_tod_itm_*.bin: 6 "Genre Dictionary — Same genre words" 0xb93, 11 "Alien Dictionary" 0xbcf, 7–9 / 17
  "Tranquilizer" 0xe4f, 5 0xdde, 19 0xc1b, 20 0xe32…); the window leaves room on its left for the icon, so the icon
  is drawn over the sprite. The port draws the window as a textured quad in the 3D view (depth always, no depth write)
  so the model can go over it; the 2D overlay canvas would have covered it.

## Character parts lists: heads, hair, hats (ported 2026-12-02: CharacterRig.setParts)

- Rig +0x1170 = an i16 list of codes (−1 ends) into the {joint, model} pairs @00518068[code] (81 pairs @00517de0);
  rig +0x1174 = the draw hook, `FUN_004763d0` by default (`FUN_00476490`, translucent, with the point lights).
  `FUN_00476360` (at the set-up): codes < 0x24 replace the joint's model (the hito_kao_* heads); the hook, called by
  the rig draw `FUN_00475030`, draws codes ≥ 0x24 at their joint's matrix (etc_komono_* hair / hats), ×(1.5, 1, 1.5)
  on joint 2 with the big-heads item.
- Set by: civilians (`FUN_0047fa70`, record extra data +8), cut-scene actors (`FUN_004796a0`, extra +8), bodies
  (type 0x24, `FUN_004782e0`, extra +0). The civilians' own skeletons have only a face on the head — the women had
  no hair until this was ported.

## "G's file" — the boss intro (found and ported 2026-12-02: engine objects/boss-file.ts)

- Found through its models (etc_2.bin #2 / #3 = 0x81e cover / 0x81f page, after the user spotted the textures):
  task `FUN_00425420`, started by `FUN_004253d0(@0058fc38)` from the daemon's set-up `FUN_004b4330` (kind 1); it
  waits for flag 2 (DAT_00a396c2, the daemon at camera time 830) and drives the camera on path 64 itself. The earlier
  search below missed it because the audit had FUN_00425420 as an "effect task".

### The earlier search (kept for the record)

- The user's video shows, between "Suffer, like G did" + the car sweep and the scroll, ~5 s of Kuarl with a 3D folding
  book ("G's file" cover) — in our run that is block 14's `wait 300 frames` at frame ~958 (camera path 63 held at
  830; the daemon's intro state 2 waits DAT_00598608 = 300).
- The cover texture is tod_book.bin texture 0 (models 0x2a5 / 0x2a6). Those models are only drawn by the book code
  `FUN_00498610` / `FUN_00498530` / `FUN_00498570`, called from menus / results / name entry (FUN_00408d70,
  FUN_004a2590…, FUN_004a9de0) — all under the top-level mode dispatcher FUN_004520f0, none from play.
- Block 14 loads nothing book-like: event ops 0x51–0x58 queue resource loads (not sounds): 0x53 = pol files
  (77 car_1, 207 boss1q, 208 boss1z, …), 0x54 = texture sets (443 / 448 scr_tod_boss / scr_tod_boss1 — the scroll,
  496 / 497 scr_bosmater / _st1 — the boss name plate). Ruled out: types 0x33 (the van 0x1847), 0x41 kind 52 (its doors
  0x1848 / 0x1849), actors 57–60 (no parts), char_adv04 / boss1q models, eff_* files, no movie files in the data.

## The boss's life bar (`FUN_00423ca0` → task `FUN_00423ae0`, ported 2026-12-03)

- Started by the boss with (320, 35); y + 8. Follows DAT_00a3b7d0 (hp / max; −1 ends it). +0x40 blue starts 0, +0x44
  the yellow's end starts 1. Each frame: target ≤ blue → blue = target; else blue += 0.01 (f32: full on frame 101) and
  the yellow end = blue. Then the yellow end −= 0.001, not below blue. Target 0: a counter (from 1, checked after + 1)
  hides it while counter % 10 < 5; the task ends when it was 120.
- Sprites 16×16 (anchor 0x29: left edge, centred vertically), ×(10.8·width, 0.8) from x − 86.4 (172.8 across): 0xc9 blue
  0…blue, 0xcb yellow blue…end, 0xca red end…1; the frame 0xcc (256×32) centred, ×(0.72, 0.8).

## The boss's phase two: the second card and the countdown (FUN_004b54f0, ported 2026-12-03)

- State 2 → 3 the first time (DAT_00846d38, Stage 1): FUN_00425150, then 179 frames of FUN_004251d0(i, 0xb89, 0) —
  the light fade and the scroll 0xb89…0xb8c ("Zeal will attack you when the counter reaches zero!").
- State 8 (before each run, 180 frames): FUN_00493cb0 with sprite 0xb90 − i / 60 at (320, 180), anchor 10, alpha
  (struct field 11 → FUN_004c4e40's colour alpha) 1 − (i % 60) / 60. Sprites 0xb8d…0xb90 are the digits 0…3: "3, 2, 1".
- State 4 (the run), its first 30 steps (i < 0x1e): sprite 0xb8d "0", alpha 1 − (i % 30) / 30.

## Civilians' held items (ops 0x13 / 0x14 / 0x15) — ported 2026-12-03 (objects/civilian-gift.ts)

- Op 0x15 (`FUN_00482250`) picks a record from a weighted list {i32 weight, record}… −1; op 0x14 (`FUN_004821c0`)
  attaches the pick, op 0x13 (`FUN_00482140`) a fixed record, each with a flag mask. Record (31 words): joint, model,
  kind, rotX / rotY / rotZ, a callback, then six {x, y, z, scale} rows (by civilian +0x82). `FUN_00482370` (every
  frame from `FUN_0047ffc0`) draws them at the joint and runs the callback; when the civilian's segment flags hit
  the mask the callback hands it over:
  - `FUN_004832e0` (record @00512ac8, model 0x1100 common.bin, kind −1): a life (`FUN_00484aa0`) — used by five
    scripts (e.g. kind 33 @0051648c), none in Stage 1.
  - `FUN_00483380` (records @00512b48…, etc_1.bin models): a collectible — DAT_00a3bae0[kind] + 1 (save data,
    `FUN_0044e5f0`) and a 150-frame caption (`FUN_00467470` → `FUN_00467360`: sprite @00512a36[kind] at (320, 378) +
    0x652 under it; kind 0 is 0x62f, Japanese "got the shotgun").
- Stage 1: only the block 13 woman (kind 40 @00516eac) has one — op 0x15 on @00516e90 (kind 0 ×12, 2 ×3, 6 ×1),
  handed over at segment 0x940100 ("Thank you. Please take this."). Ported as the PC data has it (the user's
  choice): she shows the pick in her hand (joint 5, row 0 — no op sets +0x82) and the caption shows on the handover.
  The pick's FUN_004960d0 / FUN_004963d0 are load requests (as G's file's), so the model and caption set are loaded.
  A capture of another release shows her with the life box (record @00512ac8) and short hair instead — a data
  difference between releases, not followed here (docs/stage1-doubts.md).

## Effects pass (2026-12-03)

- **Hit blood never runs on PC**: `FUN_00411df0` / `00411da0` / `00411cc0` / `00411c00` / `00411eb0` / `00411fd0` are
  gated on DAT_005fa150 ≠ 0, and the only write is `FUN_004119c0` clearing it (7 raw refs: 1 write, 6 reads).
- **Ground effects** `FUN_00412080` (via 00412010 / 00412070) → task `FUN_00412740`: a flipbook of models first…last
  by a kind byte (also the collision materials 1/2/3/5/6/0x33…: shot impacts on walls, `FUN_0040f980`, not ported —
  typed shots always hit their target). Facing 1 / 2 (pitch 0) towards the eye; scale by view depth (> −15: z ·
  −0.0667, at least 0.25) unless given. objects/effects.ts GroundEffect.
- **Death effects** (behaviour 6 calls (*@005a2238) = `FUN_00445ad0` every frame; the table pointer +0x13a4 set by
  `FUN_004454f0` after every death-motion pick): frames @005a2720 + (motion − 0x412)·12 — 0x412 {30, 56}, 0x413 {40},
  0x414 {25}, 0x415 {37, 104}, 0x416 / 0x417 {48}, 0x418 {41}, 0x419 {39}. Dry: dust 0x46 at the floor (facing 2,
  scale 0.5 / 1.5 / 1.5); skeletons 0xf–0x11 a flat 0x61 at the body (1, 0.3, 1). Rain or water: 0x61 (facing 1);
  water (material 5 / 0x37, once: +0x1370 0x10000) two rings `FUN_004458e0` (1, 0.5). Landing (*@005a223c) =
  `FUN_00445ca0` once (same flag) on the knocked-off / ledge / leap landings. (*@005a2234) = `FUN_00445a40`, wading
  into water → `FUN_00413410` → two `FUN_004130c0` objects: not ported yet.
- **Flying head** `FUN_00437500(obj, +0x330 head model)` with the burst `FUN_00411ab0(obj, 2)` (= the impact flash at
  full size, `FUN_004119d0`), when a killing hit blows the head off: see effects.ts FlyingHead. Joint records: obj +
  0x210 + 0x90·k: +0 model, +0x68 view position, +0x78 radius.
- **Prop debris** `FUN_00458980(prop, player)` → `FUN_00458a80`: models 0x936…0x94a, a billboard (FUN_004c27f0 clears
  the rotation of the view-including matrix) at the player's cursor pushed to the prop's view depth (+0x78), world z
  then replaced by prop +0x1ac; from the barrel stack (FUN_00457860) and FUN_0045f970 / 00461ae0 / 00462830 /
  00462b60 when shot. Not ported yet.
- FUN_004c2100(0) starts the matrix from the view (then FUN_004c2690 = identity → view space, as G's file).

## Light set 1: the characters' light (ported 2026-12-03)

- Two light sets of the same layout: set 0 @00a11ac0 (the scene; ops 0x18 / 0x20 / 0x23, fades @00a3b3a0) and set 1
  @00a14140 (ops 0x19 / 0x24 / 0x27, fades @00a3b2e0): +0x18 / +0x1c pitch / yaw, +0x30 / +0x34 fog, +0x240 colour,
  +0x24c intensity. Both reset at a stage's start by FUN_004af7b0: white, intensity 0.7, direction (0, 0).
- `FUN_004af880` puts set 1 on (intensity, direction FUN_0046d780 → FUN_004c2b70, colour) and `FUN_004af8d0` set 0
  back, around every character's rig draw (FUN_00474ff0: zombies FUN_004438b0, civilians FUN_0047ffc0, the boss
  FUN_004b6d70, the water creatures FUN_00429ef0, background figures, actors…). Shadows / effects after it: set 0.
- Stage 1: set 1 stays white 0.7 except block 1 (direction 0xc000 / 0 — from above — then back to 0 / 0) and after the
  boss (flag 3): colour 0.8 / 0.6 / 0.4, then faded to 0 (0x27, 30). The boss card's dimming touches set 0 only.

## Kuarl's "missing head" — checked 2026-12-03: not a bug

- The boss body (skeleton 0x44) draws only its rig (`FUN_0048b890` → FUN_00474ff0; no parts list in FUN_00489e30).
  Joint 2 (the head, a child of the torso joint 1) is model 0x2cd — a short bandage-wrapped piece; the armour sits
  around it. Ids 0x2c0…0x2d0 are in both char_adv04.bin (file 38, the fixed table @0050e198's choice) and boss1q.bin
  (file 207) and are the same models in both, so the port draws what the exe draws.
- Resource requests (queue @00838d10, handlers @005e98f0 by type): event op 0x52 (FUN_0044f0d0 → FUN_00496150)
  **loads** a pol file, op 0x53 (FUN_0044f0f0 → FUN_00496280, type 4 → FUN_00488eb0) **unloads** one (clears the ids'
  loaded flag 0x8000, frees it) — not "loads" as noted earlier. FUN_004960d0(id) loads one model by id (FUN_00488640:
  the file from @0050e198). The port loads every model by id on demand, which gives the same pieces.
- FUN_0048b900: the boss body's intro effect — model 0x187c (boss1q) at the body, turning 8 a frame, scaled by camera
  path 0x169 at its time, alpha 1 − that path's first target value, 0x50 frames. Not ported yet.

## Play statistics and the stage result (step 1 ported 2026-12-03: engine core/stats.ts)

- Typing mode keeps no points score: FUN_00484b00(p, n) only counts when n is 1. The per-player block DAT_00a143c0 +
  p·0x208: +0x12a six category points (u16), +0x136 counts, +0x148 total; +0x142 keys / +0x144 correct keys
  (FUN_004b32f0 → FUN_00484d80 every key the target takes, FUN_00484da0 when the result has 0x40 / 0x80);
  +0x168 / +0x16c / +0x170 a timer, its sum and count (FUN_00484fb0 at a word's set-up, FUN_00484fe0 when it is
  targeted — not shown by the results screen's main figure; not ported).
- FUN_00484c40(p, points, category): category > 5 → 0; a negative amount at most down to 0; categories 1–5 also
  counts[c] + 1 and counts[0] + 1.
- Points in Stage 1: a finished word FUN_0040aa90 → FUN_00484d10(p, word +0x9e, rank + 1): FUN_00484cb0 (10 / 12 / 15
  / 17 / 20 / 25 / 30 / 35 by value thresholds 0x15 0x1f 0x33 0x47 0x65 0x79 0x96) in 0 and @005b98f7[rank + 1] (A 35,
  B 20, C 15, D 10, E 5, none 0) in rank + 1; word flag 0x10 → 10; 0x8000000 → nothing. Items @005b6ec0[item] (3 →
  50, 4 → 100; FUN_00463eb0, FUN_00454a90). A life at 5 lives → +150 (FUN_00484aa0). Zeal killed in phase two +500
  (FUN_004b6ae0). Rescues DAT_00a3b380[stage] + 1 (civilian segment flag 0x10000000). Not in Stage 1 / not ported:
  other stages' boss bonuses (+700 FUN_004042d0, +1500 FUN_00415140, +550 FUN_00467ad0, +1300 FUN_0046e000, +900
  FUN_0048c290), −150 for continuing (FUN_00483e50(p, 1) from the continue state FUN_00483690 — not a civilian hit:
  civilians register no shot target, typed shots cannot hit them), −100 per hit in mode 5 only.
- Accuracy FUN_00484dc0 = correct·100 / keys; bonus FUN_00484e00: < 81 → 0, 81–85 100, 86–90 200, 91–93 300, 94–95
  400, 96–97 600, 98–99 800, 100 → 1200.
- The result FUN_004929f0: Σ FUN_00484e70(p, 0…5) (category 0 × "<Pdnx"[DAT_00a3c1e0] / 100 — setting 2 default:
  100 %) + rescues · 150 + the accuracy bonus, ≤ 9999 → DAT_0087b96c[p].
- The results screen (type 0x61 → FUN_00492a60): history per stage @00a3c34e (100 u16 results, count @00a3c332,
  write index @00a3c340; seeded with 50 values by FUN_004909d0 when empty; best @00a3c324 from @005c1130 defaults);
  the rank = how many past results beat this one, as a percentage (FUN_00492880), and a deviation score from the
  history's mean / spread (FUN_00492450). Drawn with a layout (@005bbeb0: count +4, elements +8, 0x24 bytes each:
  i32 x, y, texture rect, +0x20 texture, +0x22 shown, +0x23 a digit table in use) toggled by FUN_00495e60 and fed by
  FUN_00495f00 / FUN_00495eb0; the task FUN_00493460 runs states 0–10.
- High-score name entry (results states 4–5, ported 2026-12-03 — engine objects/name-entry.ts): per stage a top 10
  @00a3d508 + stage · 0xa0 (16-byte entries {i32 score, name}; zeroed by FUN_004a1da0 — an empty table takes any
  score > 0). FUN_00492640: typing mode and no pause menu (DAT_009e63a0, set by the in-game menu FUN_00477e40) →
  FUN_004a1de0(5, stage, {u16 result}) = the first place below → set-up FUN_00498be0, state 5; else state 6.
  FUN_00492780 → FUN_00498c30 each frame until it returns 1, then the name (5 bytes, FUN_00498f80) into the table
  (FUN_004a1e50). Editing FUN_00402310 (game key codes: '(' / 'X' Enter, ')' Esc, '*' Backspace, 'L' Delete, 'J' /
  'M' start / end, 'O' / 'P' cursor ±1, 'Q' / 'R' NO / YES): insert at the cursor, 6 → cut to 5 (FUN_004029c0),
  0x836a9 letter / 0x936a9 deletion. Confirm DAT_0083931c: Enter → 2 (NO circled, silent); 'R' → 1, 'Q' → 2
  (0x3e16a9); Enter on 1 → done (0x3016a9); Enter on 2 / Esc → typing (0x500a9). Drawn by FUN_00498fb0 (sprites via
  FUN_00493df0: 0xe36 ×(80, 60) alpha 0.5 over the screen, the paper 0xbc6, 0xbc7, then 0xbc8 / 0xbbd / 0xbbc /
  0xbb2 + place, or 0xbca / 0xbcd / 0xbc9 / 0xbcc) and per letter a glyph model (FUN_004a1c40 → FUN_00453ab0: the
  font's 32×32 texture on the unit quad @005a7638) at view (0.116·i − 0.22, 0.044, −3) ×0.15 (FUN_00499370) —
  with the fixed projection (fov 0x1d3b: 640 at depth 1) 32-px cells centred at (273.07 + 24.75·i, 230.61); the
  cursor glyph "＿" (@005b9de8) at its column below 5, alpha |20 − frame % 40| · 0.04 + 0.19.

## Front end: screens and the title (ported 2026-12-03)

- Top-level screen DAT_00a3b858, run by FUN_004520f0 each frame (sub-state DAT_00a3baa8): 1/2 FUN_004afa10, 3 the
  title FUN_00497680, 4 the mode select FUN_00497f00 (a ring of 9 or 10 items, FUN_00498030; background picture
  FUN_00498430 = 75 tiles 0x757… of 128×32 at z 600 plus 0xb61… across the top), 5 FUN_00411820, 6 FUN_00451590,
  7 FUN_004521d0, 8 FUN_0047d860, 9 FUN_004ab840, 10 FUN_00401000, 11 FUN_00401160, 12 FUN_0047b910, 15 FUN_004afa30,
  16 FUN_004a1430 (password / name), 17 FUN_004a1d60, 18 FUN_00477210. FUN_00410ee0 after every screen: on screens
  flagged @004de038 (3, 5, 9, 10, 11) "PRESS ENTER KEY" 0x974 top-left at (160, 334) (screen 9: y 398), blinking on
  bit 0x20 of DAT_005fa13c (frames since FUN_00410eb0).
- Mode select (screen 4, engine objects/mode-select.ts, ported 2026-12-03): the voice 0x20000131 at set-up; a drum of
  9 modes (@005e99e0; 10 with VS CPU @005e99ec once DAT_00a3e5c8 & 0x40) — model 0x13a2 + code (komono_title.bin:
  0 Arcade, 1 Original, 2 Tutorial, 3 Drill, 4 Boss, 5 VS CPU, 6 Rankings, 7 Options, 8 Password Entry, 9 Network) at
  T(0, −19.7, −84.4)·rotX(i·0x10000/n + 0xf97c + ring) in game view space, the selected one ×1.6 under light 1, the
  others ×1 under 0.5; Up / Down turn it over 8 frames (0x3e16a9; scale ±0.075, light ±0.0625 a frame), Enter while
  still (0x121a9): 0…5 → DAT_00a3e760 = the place, FUN_00411690 (the game set-up); 6 → screen 0x11, 7 → 0xc,
  8 → 0x10, 9 → 0x12. Behind: 75 tiles 0x757… (a 640×480 picture) and the logo 0xb61… (FUN_00498430). Typing
  mode = Arcade (DAT_00a3e760 = 0).
- Title (engine objects/title.ts): stage number 10; the stage task on the title's own area table @005976d8 / model
  list @00596380 (FUN_004033c0 with screen 3); sky row 0 turning; camera path 0x12 of cp_demo.bin at time = frame
  (eye height 14.284 before 0x1e0); a zombie (skeleton 7, motion 0x3ea, joint 1 = torso 0x1cfa whose meshes 2…11 —
  "TYPE OR DIE!" — show at frames @005e995c with 0x836a9) and seven turning zombies @0058ce50; frame 800 the voice
  0x20000131 and the logo 0xb61… fading in over 60 frames while light set 0 dims; after 860 0x970 / 0xb15 / 0x247.
  Enter: before 800 → 800, after → screen 4 (FUN_00472240(4)); frame 1380 (@00598550) → the attract demo
  (FUN_00472210, not ported).

## Continue / game over screens (drawn 2026-12-03)

- Typing mode's countdown (FUN_00451cc0, by the user's capture of the original): "CONTINUE?" sprite 0x242 at (128,
  200) and the digit 0x5f + (DAT_00a11854 >> 12) at (482, 188), scale 1, anchor 0 (top-left; FUN_00493d60). The
  per-player pair FUN_00487620 / FUN_00487660 (0x242 at (@005b99d8[p] = 48 / 368, 170) ×(0.6, 0.8), the digit at
  +212, 160; FUN_004940a0 → the layer-2 queue FUN_00494000, its flags | 0x700 = a blend mode) is for the other
  modes (the state-4 task draws it only when FUN_00411600 allows, not in typing mode).
- Game over (state 6, FUN_00483b90 → FUN_00483c30): 0x78 frames, then FUN_00484430(9) (the title); FUN_004876a0's
  sprite 0x4ab (×(0.6, 0.7) at @005b99e0[p], 170) only while another player is still in play (DAT_00a3b840 ≠ 0) —
  with one player nothing is drawn.

## Zombie set-up, chrome, bare words (December 2026)

- Zombie record parameters (`FUN_00441d80`): 2 = a thrower that stays where it is, 4 = turns on the boat, 8 = placed on the
  boat; skeleton 2 / 3 carry a weapon hum (stopped at death), skeleton 0x12 fades in from unseen.
- Chrome: models flagged by id in the exe's table (0xce…0x124, 0x75c…0x817, 0x1fbe…0x1fcd) take texture coordinates from the
  view-space normal, ((1 − n.x) / 2, (1 + n.y) / 2), on primitives with flag 0x100 (`FUN_004c2e90`).
- Word flag 0x2000000 (only the staff roll's words, `FUN_0041f750`): letters without frame or brackets (`FUN_004b1100`).
- Original mode's select (`FUN_00494370`): Up held + Enter opens the front chapter's pieces (`FUN_004a0a20`).
- Placed barrel stacks 4 / 5 / 7 (`FUN_00455ca0`): flags 0x65, 0x28 and 0x77 of the script decide when they go.
- Type 0x22 kind 3 (`FUN_004b4840`): the winged demon beside the first boss in the opening's second part.
