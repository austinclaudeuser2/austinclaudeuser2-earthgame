# Foundry Open World Plan — Progress Log

Last updated: 2026-12-23

> **Architectural Pivot (Live at Step 41-DC):** Natural terrain and caves now use flat-shaded **Hybrid Mass-Point Dual Contouring (Surface Nets)** with discrete `1×1×1` cell mining/placing (keeping crisp 90° voxel grids for trees, structures, and player-placed `_placedBlocky` blocks). See the rebuilt master plan [DUAL_CONTOURING_PLAN.md](DUAL_CONTOURING_PLAN.md) (Phase 4.5 `DC-1`–`DC-5` stabilization gate + adapted Steps `42`–`102`).

## Completed Steps (Verified in Headless Edge)

### Step 12: Chunk storage (DONE)
- Raised `CHK` to `32` in `WORLD_PRESETS` (`full` 288x80x288 -> 9x3x9 sections; `tiny` 96x80x96 -> 3x3x3 sections).
- Replaced flat `B`/`LV`/`HM`/`BASE`/`BASEL` live storage with column/section storage (`COLS`/`SECS`, `BASE_COLS`/`BASE_SECS`) behind the block access layer (`getBlock`, `setBlock`, `getBlockK`, `setBlockK`, `getLevel`, `setLevel`, `getLevelK`, `setLevelK`, `getHM`, `setHM`, `storageStats`).
- Uniform collapse (`kind 0` air, `kind 1` single block), 1/2/4-bit palette packing (`kind 2`, promoted on demand), and 8-bit direct (`kind 3`), with `getBlockK` fast paths for uniform and 8-bit sections.
- Per-section `Uint32Array(1024)` solid-block bitmask (shared `ZERO_MASK`/`FULL_MASK` for uniform sections) updated on every write.
- Compact liquid levels (`lvKind 0/1` uniform collapse, `lvKind 2` nibble-packed `Uint8Array(16384)` allocated only when non-zero levels exist).
- Reserved per-section light slots (`skyKind`, `skyUni`, `sky`, `blkKind`, `blkUni`, `blk`) for Step 18.
- Updated save format to v4 (`FN\x04`): diffs keyed by `(sec, loc)` + liquid levels + heightmap diffs, while preserving v3 (`FN\x03`) decoding so old saves still load.
- Added exact storage breakdown to `DBG` HUD and `dbgReport()`.
- **Headless Edge Test Results**:
  - `Foundry Wrap Check.html`: 126/126 passed.
  - `Foundry Baseline Check.html`: 5/5 seeds match GV 10 (6.0 s), repeat seed 42 identical.
  - Storage parity: 0 cell, 0 liquid-level, 0 bitmask, 0 heightmap, 0 top-padding mismatches across all 6,635,520 cells.
  - Palette promotion (1->2->4->8 bit) and v4 save round-trip (blocks, liquid levels, heightmap): passed.
  - Memory (seed 42, 288x80x288): `57.6 KB/col` (`4.56 MB` total) vs `206.0 KB/col` plain layout (3.57x reduction; `levelsB = 0`).
  - `getBlockK` speed: `9.11 ns/call`; initial `buildWorld` mesh time: `1120.7 ms`.

### Steps 13–16: World Wrap (DONE)
- **Step 13 (Wrap in storage)**: `secOf`, `locOf`, `nbSec`, `getBlock`, `setBlock`, `getLevel`, `setLevel`, `getHM`, `setHM` wrap across both X and Z seams; `WRAP_OPEN` debug flag (`?wrapopen`) keeps world-edge walls on by default until Step 17. Verified 6-direction stepping across section edges & seams and seam read/write (`stepErrs: 0`, `rwOk: true`).
- **Step 14 (Wrap in movement & aiming)**: Wrapped player `pos.x`/`pos.z` in `update()` and `exitFly()`, wrapped `castBlock` hit coordinates, and wrapped collision in `solid`/`hit` across both seams (`colX/Z`, `rayX/Z`, `moveWrapOk: true`).
- **Step 15 (Wrap in simulation & x-ray)**: Wrapped `markChunks`/`mk`, `newLiquid`, `scanSchedule`, `fallTick`, `shock`, `inZone`, `predictDir`, `showDrop`, and `getWrappedVeins` (`waterAcrossOk: true`, `oilAcrossOk: true`, `crumbleAndGravelOk: true`, `shockAcrossOk: true`, `xrayAcrossOk: true`).
- **Step 16 (Camera-relative drawing)**: Baked chunk-local `[0..CHK]` vertices in `buildSolid`/`buildLiquid`, kept camera at `(0, pos.y + 1.62, 0)`, and positioned chunk meshes, `hiBox`, and `outGroup` at `wrapDelta(..., pos, W)` (`camLocalOk: true`, `seamContinuityOk: true`, `hiBoxAcrossOk: true`, `pixelDiff: 0` across X seam).
- **Regression Checks**: `Foundry Wrap Check.html` (126/126) and `Foundry Baseline Check.html` (5/5 GV 10 seeds, 6.2 s) pass.

### Step 17: Section Meshing and Lifecycle (DONE)
- Switched meshing from per-column (`NC*NC`) to per-section (`NSEC`, 32x32x32) with section-local `[0..32]` vertices and `chunkOffset` / `updateRenderOffsets` positioning by `(sx*32, sy*32, sz*32)` wrapped around the player.
- Removed world-edge walls by default (`WRAP_OPEN = true`, opt-out via `?nowrap`).
- Added `secVer` (`Uint32Array(NSEC)`) incremented on every block/liquid write so stale worker results can be dropped later.
- Implemented `markSec` / `markEdit` (marks own section + shared-face neighbours across section and seam borders) and synchronous main-thread edit priority in `flushInner()` (Speed Trick 35) with edit-to-visible latency tracking in `DBG` (`editLatLast`, `editLatSum`, `editLatMax`).
- **Headless Edge Test Results**:
  - `wrapOpenDefault: true`, `secMeshLenOk: true`, `seamFaceCulled: true`, `editPriorityOk: true` (edit latency `1.80 ms`), `waterRanAcross: true`.
  - `Foundry Baseline Check.html`: 5/5 GV 10 seeds match (6.6 s).

### Step 18: Light Storage and Propagation (DONE)
- Implemented 4-bit sky light and 4-bit block light per section (`skyKind`/`skyUni`/`sky`, `blkKind`/`blkUni`/`blk`) with uniform collapse (`0` and `15` sections take 0 bytes; columns with no emitters allocate no block-light arrays).
- Added two-pass sky light initialization (`lightColSkyPass1` straight down using `LIGHT_ATTEN`, followed by bounded BFS `_runSkyAddBFS` across section and seam borders) and block light emitter BFS using preallocated typed-array queues (`_lqS/_lqL`, `_rqS/_rqL/_rqV`).
- Added `updateLightAt(x, y, z, markSet)` for incremental removal + add BFS on block break/place (`breakAt`, `placeAt`) in the same frame as the Step 17 edit re-mesh.
- **Headless Edge Test Results**:
  - `initWorldLight`: `181 ms` for full 288x80x288 map; `34.37 KB/col` (well under Step 4's `92 KB/col` budget); `topSkyCollapsed: true`, `noBlkAlloc: true`.
  - Seam roof break/place: `darkBefore: true`, `litAfterBreak: true`, `darkAfterPlace: true`.
  - Column load-order independence: `orderDiffs: 0` across all 6,635,520 cells.
  - `Foundry Baseline Check.html`: 5/5 GV 10 seeds match (5.2 s).

### Step 19: Bitmask Mesher (DONE)
- Implemented `bitmaskMeshFaces(sec, cave)` using per-section 32-bit `solid` bitmasks (`m & ~nbM` across all 6 directions, wrapped across section and world seams) and 2D greedy merging with row bitmasks + `Math.clz32` into preallocated scratch arrays (`_qF`, `_qX`, `_qY`, `_qZ`, `_qW`, `_qH`, `_qT`).
- Routed `buildSolid(sec, cave)` through `bitmaskMeshFaces`.
- **Headless Edge Test Results**:
  - `faceMismatches: 0` across sampled sections vs naive per-block mesher.
  - Greedy merging reduced `844,778` 1x1 faces to `388,462` merged quads (`2.17x` reduction) in `75.4 ms` total across all 243 sections.
  - Full `buildWorld()` improved from `1120.7 ms` (Step 12) to `283.4 ms` (~4.0x faster).
  - `Foundry Baseline Check.html`: 5/5 GV 10 seeds match (6.1 s).

### Step 20: Packed Quads (DONE)
- Packed each merged quad into 8 bytes (`aP0`: `u8x4` for `(qx, qy, qz, f | ((w-1)<<3))`; `aP1`: `u8x4` for `(tile, h-1, (sky<<4)|blk, ao)`), reserving 8 bits in `aP1.z` for Step 25 light.
- Implemented `makePackedSolidMaterial(tex, instanced)` (GLSL3 `ShaderMaterial` with `gl_VertexID` corner expansion, atlas tiling via `fract(vLocalUV)`, directional shade, and linear fog) and compared Instanced (`InstancedBufferGeometry`, 8 bytes/quad) vs Shared Index Buffer (`buildSolidSharedIdx`, 36 bytes/quad).
- **Headless Edge Test Results**:
  - Instanced (`gl_VertexID`): `3,040,080 bytes` (`8 B/quad`, `2.90 MB` total) and `23.3 ms` build time across all 243 sections.
  - Shared Index Buffer: `13,680,360 bytes` (`36 B/quad`, 4.5x larger) and `33.6 ms` build time.
  - Render parity: `renderMaxPixelDiff: 0` between instanced and shared-index paths.
  - `Foundry Baseline Check.html`: 5/5 GV 10 seeds match (5.9 s).

### Step 21: Buffer Slabs (DONE)
- Implemented `SLAB_CAP = 32768`-quad instanced buffer slabs (`SLABS`, `SEC_SLOT`) with 16-quad-aligned free-list allocation (`_allocSecSlot`, `_freeSecSlot`) sized to real quad counts (no fixed 128 KB per slot), contiguous `bufferSubData` range merging (`flushSlabUploads`), and a `SLAB_UPLOAD_CAP = 16384` quads/frame cap.
- Added per-section frustum culling via `uSecOff` `RGBA32F` DataTexture (`_secOffData`, `_secOffTex`) so culled sections are skipped in the vertex shader (`sInfo.w < 0.0`).
- Added 150 ms 4x4 Bayer screen-space dither fade-in for newly built/updated sections (`_secBirth`).
- Probed `WEBGL_multi_draw` extension (`_hasMultiDraw: true`).
- **Headless Edge Test Results**:
  - `slabCount: 12` (solid draw calls stay flat at 12 as you move; total draw calls 28–47 including per-section liquid meshes), `usedSlots: 240`, `avgSlotBytes: 15,504 B` (~15.1 KB/slot vs 128 KB fixed).
  - Frustum culling: `115` drawn / `125` culled (`frustumOk: true`).
  - Fade-in: `fadeStart: 0` -> `fadeEnd: 1` after 180 ms (`fadeOk: true`).
  - `Foundry Baseline Check.html`: 5/5 GV 10 seeds match (6.1 s).

### Step 22: Meshing Extras (DONE)
- Added empty-layer early skip for `+y`/`-y` (`any2`/`any3`) and per-direction quad offsets `_qDirOff[0..6]` in `bitmaskMeshFaces()`.
- Added camera-facing direction culling in `solidSlab` vertex shader using `secOff` and `uCamY` so faces pointing away from the camera are skipped before rasterization.
- **Headless Edge Test Results**:
  - `dirOffOk: true`, `bmMs: 21.3 ms` across all 243 sections (`~87 µs/section`, down from `75.4 ms` in Step 19).
  - `Foundry Baseline Check.html`: 5/5 GV 10 seeds match (7.1 s).

### Step 23: See-through blocks and cut-out leaves (DONE, partial scope noted)
- Leaf tile (7) now has real alpha holes (156 transparent / 868 opaque texels); new tile 19 = the average leaf colour, fully opaque.
- Mesher splits blocks into opaque (greedy-merged as before) and cut-out (leaves). Cut-out faces are culled only against opaque neighbours, including across section and world seams (`nbOpq`). They go into a separate per-section instanced mesh (`CUT`, via `writeCut`) with `discard` for alpha < 0.5.
- Shader swaps tile 7 for opaque tile 19 beyond 48 blocks (`vDist`), so distant trees need no alpha test.
- Headless Edge results: `cutMismatch: 0` across all 243 sections (178 have leaves, 375,349 cut-out quads), `faceMismatches: 0` for the opaque mesher (Step 19 test updated for leaf rules), no console errors, Baseline 5/5 (4.8 s).
- NOT done: the second "distant opaque leaves with interior faces culled" list is collected (`_ol*` arrays) but not yet drawn, so distant leaves still draw every face (just opaque). Cut-out quads are not greedy-merged. Water/oil are still the old per-section meshes (their move to the new pass is deferred to the later liquid step).

### Step 24: Block texture array (DONE)
- Replaced the 2D atlas sampling in `makePackedSolidMaterial()` (used by `MAT.solid`, `MAT.solidSlab`, and `MAT.solidShared`) with a WebGL2 `TEXTURE_2D_ARRAY` (`THREE.DataTexture2DArray` with `precision highp sampler2DArray`).
- Added `buildTileArrayMips()` and `createBlockTextureArray()` with immutable `gl.texStorage3D` / `gl.texSubImage3D` upload across 20 tile layers and 6 custom mip levels (`32x32` down to `1x1`, `109,200 B` total), `NEAREST` magnification, `LINEAR_MIPMAP_LINEAR` trilinear minification, `REPEAT` wrapping (eliminating `fract()` derivative spikes and tile-border bleed/shimmer), and `EXT_texture_filter_anisotropic` up to 4x (Trick 44).
- Added coverage-preserving alpha-weighted mip generation for cut-out leaf tile 7 (Trick 43) so leaves do not thin out or vanish at distance, and exported `TILE_AVG_COLOR` (matching mip 5 / opaque leaf tile 19) for Step 72 (h).
- Legacy `MAT.water` and `MAT.oil` meshes continue using the 2D `CanvasTexture` until the liquid pass step.
- **Verification Results (Node)**:
  - Inline script syntax check: passed (`161,640 chars`).
  - `Layers: 20`, `Mip count: 6` (`32x32` `81,920 B`, `16x16` `20,480 B`, `8x8` `5,120 B`, `4x4` `1,280 B`, `2x2` `320 B`, `1x1` `80 B`).
  - Leaf (tile 7) alpha coverage per mip: `0.848, 0.848, 0.969, 1, 1, 1`.
  - `TILE_AVG_COLOR[7]` = `[33, 108, 29]` matches opaque `TILE_AVG_COLOR[19]` = `[33, 108, 29]` (max RGB diff: `0`).

### Step 25: Sun and time of day (DONE)
- Added one shared `SUN_CLOCK` / `SUN_UNIFORMS` block (`uSunDir`, `uSunColor`, `uSkyColor`, `uMoonColor`, `uBlkColor`, `uFogColor`, `uSunVis`) referenced by `MAT.solid`, `MAT.solidSlab`, and `MAT.solidShared`, plus `setTimeOfDay(t)` frozen at midday (`0.5`) until Step 97 and `sunVis = 1.0` until Step 26.
- Updated `render()` to drive sky/fog from `SUN_CLOCK.fogColor` while preserving cave and underwater/oil fog overrides.
- Switched `makePackedSolidMaterial()` to linear-space lighting: `albedo * (sunColor * N·L * sunVis * sky + (skyColor * sky + moonColor * night * sky + blkColor * blk) * AO)`, unpacking sky light (high nibble) and block light (low nibble) from `aP1.z`.
- Sampled face light from the air cell in front of each face (`sampleFaceLight()`, wrapped across section/world seams) into `_qL`/`_cL`, added it to the greedy-merge key (`USE_LIGHT_KEY = true`), and packed it into `aP1.z` in `writeSectionToSlab()`, `_packQuadsInstanced()`, `writeCut()`, and `buildSolidSharedIdx()`.
- Added `sun` time, `rebuilds`, and `uploads` counters to the `DBG` HUD and `dbgReport()`.
- **Verification Results (Node, seed 42, 288x80x288 / 243 sections)**:
  - Syntax check: passed (`166,766 chars`).
  - Greedy-merge key comparison: `335,303` quads without light (`306 ms`) vs `367,968` quads with light (`310 ms`) — `+9.74%` quad overhead, keeping greedy merging.
  - Light distribution: `258,721` dark cave/underground quads (`sky = 0`), `29,631` full-daylight quads (`sky = 15`).
  - Clock sweep (`t = 0, 0.25, 0.5, 0.75`): `sunDir.y` moves `-0.963 -> 0 -> 0.963 -> 0`, `sunColor.r` `0 -> 0.11 -> 0.99 -> 0.11`, `fogColor.b` `0.14 -> 0.36 -> 0.92 -> 0.36`, with `meshRebuilds: 0` and `slabUploads: 0`.

### Step 26: Near shadows (DONE)
- Added single-cascade WebGL2 depth shadow map (`SHADOW_SIZE = 1024`, `SHADOW_RANGE = 64`, `SHADOW_TEXEL = 0.125`) with `THREE.DepthTexture` and tier-gatable `SHADOW_STATE.enabled`.
- Implemented texel-snapped `computeShadowMatrix()` so shadow edges do not crawl as the player moves, and gated re-renders via `needsShadowUpdate()` (only when sun moves `>= 2/SHADOW_SIZE` or player crosses a snap step).
- Added depth-only `makeShadowMaterial()` drawing opaque slabs and cut-out leaves (discarding leaf holes in the shadow pass only).
- Updated `makePackedSolidMaterial()` with 2x2 PCF comparison sampling, slope-scaled bias (`max(0.0018, 0.0045*(1-ndl))`), horizon fade (`smoothstep(0.02, 0.14, uSunDir.y)`), direct sun gated by `vSky`, and a dithered handover band into `uFarSunVis` (Step 72j) over the outer 10 blocks.
- **Verification Results (Node)**:
  - Syntax check: passed (`174,721 chars`).
  - Texel snapping verified: `SHADOW_TEXEL = 0.125`, exact integer texel alignment (`remX: 0, remY: 0`).
  - Note: on-device iPhone ms/frame timing and handover screenshot are deferred to the next iPhone check.

### Step 27: Presets and config assert (DONE)
- Added new-generator presets to `WORLD_PRESETS`: `test640` (`640x384`, 5 cells of 128), `struct1024` (`1024x384`, big structures enabled), and `open20k` (`20480x384`, 160 cells / 40 structure cells). Legacy `full` (`288x80`) and `tiny` (`96x80`) remain exempt (`gen: 'legacy'`).
- Added `CELL_SIZE = 128`, `STRUCT_GRID_SIZE = 512`, sample window constants (`SAMPLE_WIN_SEED = 20261110`, `SAMPLE_WIN_COUNT = 32`, `SAMPLE_WIN_SIZE = 128`, `MAIN_WIN_SIZE = 512`), and `assertWorldConfig(cfg)` validating multiples of cell size, section size, height, and structure grid size for `v2` presets.
- **Verification Results (Node)**:
  - All 5 presets pass `assertWorldConfig()`.
  - Bad cell width (`300`), bad structure width (`640` with `bigStructures: true`), and bad height (`300`) all correctly threw errors.

### Step 28: Deterministic maths (DONE)
- Added `// ==V2GEN== ... // ==ENDV2GEN==` block containing `DMATH_MODE = 'i32_q16'` (Trick 24: i32 Q16 fixed-point, `FP_ONE = 65536`, exact across JS/Node/Safari/WASM SIMD/WebGPU), `fpMul`, `fpMul64`, `fpFade`, `fpLerp`, and deterministic `+ - * /` implementations of `dSin`, `dCos`, `dAtan2` (range-reduced), `dExp`, `dLog`, and `dPow`.
- Added `test_v2gen.js` static scanner verifying zero banned `Math.*` calls and zero `**` operators inside `// ==V2GEN==`.
- **Verification Results (Node)**:
  - Syntax check passed (`179,413 chars`).
  - Math scan PASSED (`9` allowed `Math.*` calls, `0` banned, `0` `**`).
  - Max errors: `sin = 5.63e-8`, `cos = 5.63e-8`, `atan2 = 6.27e-8`, `exp(rel) = 1.54e-12`, `log = 1.01e-9`.
  - `fpFade(0 / half / 1)` = `0 / 32768 / 65536`.
  - Note: Safari iPhone timing comparison (fixed-point vs doubles) will be recorded on the next iPhone check.

### Step 29: Tiling 2D and 3D noise (DONE)
- Added exact tiling `i32` Q16 fixed-point noise functions inside `// ==V2GEN==`: `v2Hash2`, `v2Hash3`, `v2Mod`, `v2Noise2`, `v2Noise3`, `v2Fbm2`, `v2Fbm2EarlyOut` (Trick 37), and `v2Ridged2` (derivative-damped ridged noise).
- All octave periods are integers dividing `worldW`, guaranteeing bit-exact wrap across both X and Z seams at both `640` and `20,480`.
- **Verification Results (Node, `test_v2gen.js`)**:
  - Math scan PASSED (`33` allowed `Math.*` calls, `0` banned, `0` `**`).
  - `0` seam diffs across `640` and `20,480` for 2D, 3D, fBm, and ridged noise.

### Step 30: Noise fingerprints (DONE)
- Recorded deterministic FNV-1a noise fingerprints in `test_v2gen.js` (`--fp`) covering the whole `640x640` world (fBm stride 1, ridged & 3D stride 4) and `20,480x20,480` sampled windows (four `512x512` seam/interior windows at stride 4 plus 32 seeded `128x128` windows from `SAMPLE_WIN_SEED = 20261110` at stride 8).
- **Recorded Fingerprints (seed 42)**:
  - `world640_fbm_full`: `b8daf423`
  - `world640_ridged_s4`: `bddb1153`
  - `world640_noise3_s4`: `09274de7`
  - `world20k_4win_s4`: `corner_0_0` (`fbm: d89a5d53`, `ridged: 08353959`), `x_seam_mid` (`fbm: 94056fb0`, `ridged: 0cb06c4d`), `z_seam_mid` (`fbm: d4cef733`, `ridged: 787e2185`), `interior` (`fbm: 371b3141`, `ridged: db32de9e`)
  - `world20k_32seeded_s8`: `8ba17547`
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`33` allowed `Math.*`, `0` banned, `0` `**`).
  - Step 30 PASSED (exact match across all fingerprints). Safari iPhone parity check deferred to next iPhone run.

### Step 31: Terrain shape model (DONE)
- Added pure block-free `i32` Q16 terrain shape model inside `// ==V2GEN==`: `V2_CONT_SPLINE`, `V2_EROS_SPLINE`, `V2_PV_SPLINE`, `v2Spline`, `v2OctavesForStep` (Trick 1 octave fade), `v2ShapeBasePeriod`, `v2DomainWarp`, `v2ShapeSample`, and `v2ShapeHeight`.
- Uses derivative-damped `v2Ridged2` for peaks & valleys, domain warp so coastlines/ridges don't follow the grid, and spline-mapped continentalness/erosion/peaks-valleys centered around `TERRAIN_BASE = 140` and `WL = 128`.
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`49` allowed `Math.*`, `0` banned, `0` `**`).
  - `0` seam diffs across `640` and `20,480`.
  - Height range `106..231` (seed 42, `640x640` stride 4): `ocean=4,986`, `plains=13,834`, `high=6,780`.
  - Fingerprints: `fp640=062dc582`, `fp20k=28094d65`. Safari iPhone parity & large-sample visual check deferred to next iPhone run.

### Step 32: Biome function (DONE)
- Added pure block-free biome table (`V2_BIOME_TABLE`, 11 biomes: ocean, beach, tundra, taiga, plains, forest, desert, savanna, jungle, alpine, snowpeak), `v2BiomeBlendBand`, `v2GetBiomeFromShape`, and `getBiome(x, z, seed, worldW, stepSize)` inside `// ==V2GEN==`.
- Computes smooth `fpFade`-based Q16 blend weights (`blendQ16`) and secondary biome (`secId`) so biome borders are curved and blended, never straight lines or hard dithering.
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`53` allowed `Math.*`, `0` banned, `0` `**`).
  - `0` seam diffs across `640` and `20,480`.
  - `biomesSeen=10/11`, `blended=17,137`, `fp640=b5c745f2`. Safari iPhone parity deferred to next iPhone run.

### Step 33: Raw height (DONE)
- Added pure shared 32x32 2D tile cache (`v2GetRawTile`, `v2ClearTileCache`, LRU max 128 tiles) storing `rawH`, `minH`, `maxH`, `biomeId`, `biomeSec`, `biomeBlend`, and `biomeR/G/B`, plus `getRawHeight(x, z, seed, worldW, stepSize)` inside `// ==V2GEN==`.
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`61` allowed `Math.*`, `0` banned, `0` `**`).
  - `orderDiffs=0`, `directDiffs=0`, `wrappedTileShared=true`, `tileMinMax=140..142`.

### Step 34: Terrain height and hook layer (DONE)
- Added `V2_HEIGHT_HOOK_ORDER = ['structures', 'roads', 'rivers', 'lakes']`, `V2_HEIGHT_HOOKS` (empty/null by default), and `getTerrainHeight(x, z, seed, worldW, stepSize)` inside `// ==V2GEN==`.
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`61` allowed `Math.*`, `0` banned, `0` `**`).
  - `emptyHookDiffs=0`, `order=structures->roads->rivers->lakes`.

### Step 35: River field (DONE)
- Added continuous tiling zero-crossing river field (`V2_RIVER_WIDTH_Q16 = 3600`, `V2_RIVER_MAX_DEPTH = 7`, `v2RiverField`, `v2RiverDepth`, `v2RiverHeightHook`) inside `// ==V2GEN==` and registered it on `V2_HEIGHT_HOOKS.rivers`.
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`66` allowed `Math.*`, `0` banned, `0` `**`).
  - `0` seam diffs across `640` and `20,480`; `carved=1,478`, `fp640=3a0a7fad`.

### Step 36: Level river water (DONE)
- Added `v2GetRiverWaterLevel(x, z, seed, worldW, stepSize)` inside `// ==V2GEN==` with `V2_RIVER_MAX_ALT = 188` and `V2_RIVER_MAX_SLOPE = 10`.
- Samples a coarse 4-block neighbourhood plus adjacent non-river banks so river water is never above its banks, and skips steep or high terrain.
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`74` allowed `Math.*`, `0` banned, `0` `**`).
  - `wetCells=833`, `aboveBank=0`, `seamDiffs=0`.

### Step 37: Still-water rule (DONE — decision recorded)
- Recorded `V2_RIVER_STILL_MODE = 'static_until_edit'` inside `// ==V2GEN==`: generated river water starts settled/static and wakes only when a neighbouring block is edited (aligning with Step 59 stable spawn).
- Note: the multi-hundred-tick awake river simulation test requires river blocks and is scheduled for Step 49.

### Step 38: Surface materials and colour (DONE)
- Added standalone deterministic `v2GetSurfaceMaterial(x, z, seed, worldW, stepSize)` and `v2FillTileSurface(tile, seed)` inside `// ==V2GEN==` using existing `BLOCK_DEFS` ids (no renumbering; dedicated sand/snow ids deferred to Step 102).
- Computes slope from wrapped neighbours, distance to water / riverbeds, 5-block biome tint blend, per-block hash brightness jitter (`+/-4%`), and low-frequency macro colour noise (`+/-6%`).
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`90` allowed `Math.*`, `0` banned, `0` `**`).
  - `seamDiffs=0`, `tileDiffs=0`, `mats={"moss":1283,"riverbed":445,"grass":2518,"sand":1590,"rock":335,"snow":229}`, `fp640=5ad5690c`.
  - Note: Safari iPhone parity & visual screenshot check deferred to next iPhone run.

### Step 39: Column generator (DONE)
- Added pure `generateColumn(cx, cz, cfg)` with separate `v2SurfacePass` and `v2UndergroundPass`, 12 sections of `32x32x32` (`H = 384`), vertical stone runs, Step 38 surface layers, sea level ocean water (`WL = 128`), solid bitmask maintenance, uniform section collapse, and finalised bottom-zone offset **`ZB = 32`** (section 0 empty air, bedrock at `y = 32`; legacy generator stays at `H = 80`).
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`99` allowed `Math.*`, `0` banned, `0` `**`).
  - `ZB=32`, `H=384`, `bottomEmpty=true`, `seamDiffs=0`, `orderDiffs=0`.
  - Fingerprints: `fp640_c0=ba3a31eb`, `fp20k_c0=3f1d16f5`.

### Step 40: Cell system and structure grid (DONE)
- Added macro-cell (`V2_CELL_SZ = 128`, `V2_CELL_REACH = 128`, LRU max 128) and structure-cell (`V2_STRUCT_SZ = 512`, `V2_STRUCT_MARGIN = 150`, LRU max 64) pure descriptor caches inside `// ==V2GEN==`: `v2GetCellDesc`, `v2GetCellsForChunk` (3x3 wrapped lookup), `v2GetStructCellDesc`, and `v2GetStructForChunk`.
- Both roll chance first so most cells build nothing; structure centres stay at least 150 blocks from every cell edge so footprints up to `300x300` never leave their cell.
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`107` allowed `Math.*`, `0` banned, `0` `**`).
  - `cellWrapOk=true`, `activeCellFoundFromNb=true`, `structCount20k=572`, `edgeViol=0`.

### Step 41: Open caves (DONE)
- Added depth-banded coarse `9x9x9` 3D density grid (`V2_CAVE_GRID_STRIDE = 4`, precomputed Q16 blend weights, exact sign-crossing early-out) with spaghetti tunnels (two 3D noise fields) and cheese caverns in `v2CarveOpenCaves()`, wired into `v2UndergroundPass()`.
- **Verification Results (Node, `node test_v2gen.js --fp`)**:
  - Math scan PASSED (`111` allowed `Math.*`, `0` banned, `0` `**`).
  - `carvedAir=2,043` in column `(0,0)`, `seamDiffs=0`; updated `fp640_c0=d8ef9167`, `fp20k_c0=8f644bdf`.

### Step 41-DC: Hybrid Mass-Point Dual Contouring in Foundry.html (DONE)
- Integrated flat-shaded **Mass-Point Dual Contouring (Surface Nets)** (`buildDCSection`) for natural terrain and caves (`IS_DC_TERRAIN`: grass, dirt, stone, bedrock, ores, dripstone, moss, gravel, cracked rock), using preallocated typed scratch buffers (`_dcBlk`, `_dcDen`, `_dcIdx`, `_dcPos`), wrapped border padding (`[-2..32]` blocks, `[-1..31]` cells) for watertight stitching across section borders and X/Z world seams, and uniform air/solid early-out skipping.
- Kept trees (`LOG`, `LEAVES`) and **every player-placed block** (`_placedBlocky`, updated in `placeAt`/`breakAt`) on the existing bitmask greedy mesher (`MAT.solidSlab` / `CUT`) so player builds always have exact straight 90° corners.
- Added `USE_DC_TERRAIN` (`?nodc` fallback to pure blocky), directional + hemisphere lights for `MAT.dc`, Cave X-ray visibility toggle, and camera-relative world-wrap offset updates in `updateRenderOffsets()`.
- **Verification Results**:
  - `node test_v2gen.js --fp`: PASSED (Steps 28–41 untouched, `221,086 chars`, `111` allowed `Math.*`, `0` banned, `0` `**`).
  - Headless Chrome (`Foundry.html`, click **NEW**): **0 console/page errors**, `playing`, `dcCount=218`, `dcTris=1,088,440`, `cutCount=178`, `slabCount=1`, `solidBuilds=243`.

### DC-1: Smooth Slope Physics, Auto-Step & Hybrid Collision (DONE)
- Added continuous DC density field helpers matching `buildDCSection()` (`_dcCornerDen`, `dcDensityAt`, `_dcFootMaxDen`, `dcHeadHit`, `dcBodyHit`, `dcSurfaceY`, `_dcStepHoriz`) and hybrid discrete collision (`solidBlocky`, `hitBlocky`) in `Foundry.html`.
- Updated `update()` when `USE_DC_TERRAIN` is enabled to climb smooth DC slopes effortlessly (`DC_MAX_STEP_UP = 0.72`, per-substep bump tolerance `0.22m`), snap downhill (`DC_MAX_STEP_DOWN = 0.65`) to eliminate jitter/hops, and keep exact 1×1×1 AABB collision against `LOG` and `_placedBlocky` player builds. `?nodc` retains the original discrete collision loop unchanged.
- Adjusted `crumbleNow`/`dropNow` ground-cell check offset (`0.25` for DC terrain vs `0.1` legacy) so falling/cracked rock underfoot triggers accurately on contoured surfaces.
- Fixed an edge-case in `dcSurfaceY()` where search ranges smaller than `0.25m` skipped `yMin` and returned `null`.
- **Verification Results (Node)**:
  - Syntax check: PASSED (`226,498 chars`).
  - `node test_v2gen.js --fp`: PASSED (Steps 28–41 untouched, `111` allowed `Math.*`, `0` banned, `0` `**`).
  - DC-1 physics suite (6/6 PASSED): gentle hill climb (`6.125 -> 11.931`, no jump), 45° 1-by-1 DC hill climb (`14.6 -> 19.109`, no jump), sheer 3-block cliff stop (`x < 30`), `_placedBlocky` 1-block wall stop (`x < 22`), downhill grounded snap (`maxStepDrop: 0.044`), low cave ceiling block (`x < 22.5`).

### DC-2: DC Lighting, Shadows & Cave Darkness (DONE)
- Replaced untuned `MeshStandardMaterial` on `MAT.dc` with custom GLSL3 `makeDCMaterial()` sharing `SUN_UNIFORMS`, `SHADOW_STATE` 2×2 PCF shadows (dithered handover + horizon fade), linear-space lighting, and flat-shaded facet normals via `dFdx`/`dFdy`.
- Added `_dcSampleLight()` to sample max Step 18 sky/block light from surrounding air cells into per-vertex `aLight` (`sky/15`, `blk/15`) so enclosed caves are dark inside while surface hills receive full daylight.
- Synced `MAT.dc` fog uniforms (`uFogColor`, `uFogNear`, `uFogFar`) in both `caveMode` and normal/underwater paths inside `update()`, synced `dc` shadow uniforms in `renderShadowMap()`, and synced fallback `_dcSun`/`_dcHemi` lights inside `setTimeOfDay()`.
- **Verification Results (Node)**: Syntax OK (`231,064 chars`), all 7 DC-2 invariant checks passed.

### DC-3: Triplanar Textures & Material Blending (DONE)
- Upgraded `makeDCMaterial(tex)` in `Foundry.html` to a WebGL2 triplanar GLSL3 shader sampling Step 24's `TEXTURE_2D_ARRAY` (`texArr`) across `X`, `Y`, `Z` projections weighted by `pow(abs(n), 4.0)` using seamless section-local `position` coordinates (`REPEAT` wrapping).
- Added per-vertex `aTile` (`vec2`: `topTile`, `sideTile`, passed as `flat in vec2 vTile`) selecting grass/top tiles on upward facets (`n.y > 0.55`) and slope/cliff tiles elsewhere (`GRASS` uses `DIRT` side texture for smooth natural slopes without grass-stripe stretching).
- Kept flat-shaded facet lighting (`dFdx`/`dFdy`) and subtle per-vertex brightness jitter blending.
- **Verification Results (Node)**: Syntax OK (`232,255 chars`), all 5 DC-3 invariant checks passed.

### DC-4: Contoured Aiming, Mining & Border Padding (DONE)
- Updated `raycast(maxD)` in `Foundry.html` to ray-march the continuous DC density surface (`dcDensityAt`, 5-step binary refinement) alongside exact discrete cube hits (`solidBlocky`) for trees and `_placedBlocky` player builds, preserving `castBlock()` under `?nodc`.
- Updated `markSec()` to mark diagonal edge/corner neighbor sections (wrapped across `X/Z` world seams) when editing within `pad = 1` of multiple section borders under `USE_DC_TERRAIN`, preventing corner cracks during border mining.
- **Verification Results (Node)**: Syntax OK (`234,544 chars`), all 4 DC-4 invariant checks passed.

### DC-5: DC Mesher Zero-GC Optimization & Early-Out Fix (DONE — Phase 4.5 Complete)
- Replaced dynamic JS arrays (`vPos`, `vCol`, `vLight`, `vTile`, `idxArr`) in `buildDCSection()` with preallocated typed scratch buffers (`_dcVPos`, `_dcVCol`, `_dcVLight`, `_dcVTile`, `_dcIdxArr`) plus automatic grow helpers (`_dcGrowV`, `_dcGrowI`) and `Uint16Array` index packing when `vCount <= 65535`.
- Dropped redundant `g.computeVertexNormals()` (since `MAT.dc` computes crisp flat-shaded facet normals via `dFdx`/`dFdy`).
- Fixed the global `_placedBlocky.size === 0` early-out bug by tracking per-section counts in `_placedBlockySec` (`_pbInc`/`_pbDec` in `placeAt`/`breakAt`, cleared in `buildWorld`/`clearWorld`) so uniform-solid skipping remains active across all sections that contain no player-placed blocky voxels.
- **Verification Results (Node)**:
  - Syntax OK (`236,312 chars`), all 6 DC-5 invariant checks passed.
  - `node test_v2gen.js --fp`: PASSED (Steps 28–41 untouched, `111` allowed `Math.*`, `0` banned, `0` `**`).
  - Note: on-device iPhone Safari FPS/build ms/draw calls/GPU MB baseline remains to be recorded on the next real-device check.

