# Foundry Open World Plan — Hybrid Mass-Point Dual Contouring

Last updated: 2026-12-24  
Status: **Active master plan** (rebuilt around the live Hybrid Mass-Point DC terrain in `Foundry.html`)

---

## 1. Core Architecture (Locked In)

| System | Approach | Why |
|---|---|---|
| **Natural Terrain & Caves** | **Mass-Point Dual Contouring (Surface Nets), flat-shaded** | ~2× faster than QEF on mobile/iPhone (zero per-edge normal sampling or 3×3 matrix inversion). Gives clean, faceted, non-blurry terrain. |
| **Trees, Structures & Player Builds** | **Discrete 90° Voxel Grid (`_bmBlocky` + bitmask greedy mesher)** | Every tree (`LOG`, `LEAVES`) and every player-placed block (`_placedBlocky`) keeps exact straight 90° corners with zero rounding. |
| **Storage & World Wrap** | **`32×32×32` compressed sections, toroidal `X/Z` wrap** | Unchanged from Steps 12–16. `COLS`/`SECS` remains the single source of truth for edits, liquids, ores, light, and saves. |
| **Cut-out Leaves** | **Separate `_bmOpq` vs `_bmBlocky` masks** | `_bmOpq` contains *all* opaque solid blocks (including terrain) so underground/adjacent leaf faces cull properly without overflowing `_cutMaxQ`. `_bmBlocky` contains only non-DC voxels (`LOG` + `_placedBlocky`). |
| **Editing & Fallback** | **Discrete `1×1×1` cell edits + `?nodc` toggle** | Breaking removes a cell and re-contours the padded `2`-cell border neighborhood (`markSec`). Placing writes to `_placedBlocky` so builds stay sharp cubes. |

> **Why QEF isn't required right now:** On a binary 1-meter block grid, QEF mostly snaps back toward staircases or spikes. The biggest realism gains come from **smooth physics**, **triplanar textures**, and **proper lighting/shadows**. QEF remains an optional future upgrade *only* if natural terrain is later switched to a continuous analytical SDF field.

---

## 2. Current Completed Baseline

- **Steps 12–26**: Section storage, toroidal world wrap, camera-relative rendering, sky/block lighting, bitmask greedy mesher, packed quads, buffer slabs, cut-out leaves, `TEXTURE_2D_ARRAY`, `SUN_CLOCK`, single-cascade PCF near shadows.
- **Steps 27–41**: Deterministic `i32` Q16 maths, tiling 2D/3D noise, fingerprints, terrain shape model, biome blending, raw height cache, height hooks, continuous river field, level river water rule, surface material/colour, `generateColumn` (`H = 384`, `ZB = 32`), macro/structure cells, open caves.
- **Step 41-DC (Live in `Foundry.html`)**: Hybrid Mass-Point DC terrain (`buildDCSection`) + `_dcHemi`/`_dcSun` lights + `_bmOpq`/`_bmBlocky` mask split + `_placedBlocky` straight-corner voxel tracking. Verified in headless Chrome with **0 errors**, `216` active DC sections, `1.14M` DC tris, `744K` culled leaf tris.

---

## 3. Immediate Priority Steps (Fix Feel & Look Before Scaling Up)

### Step 42 — Smooth Slope Physics & Auto-Step Collision *(Next — fixes walking up hills!)*
**Problem today:** The visual terrain is smooth-sloped Mass-Point DC, but `update()` and `hit()` in `Foundry.html` still collide against **1×1×1 discrete integer cubes** with zero auto-step. Players visually walk into a smooth ramp and get blocked by an invisible 1-meter stair.

**Plan:**
1. **Continuous terrain surface helper** `dcSurfaceY(x, z, yRef)`:
   - Sample the DC corner density field (`sum_of_8_solid_cells - 3.5`) around `(x, z)` at `yRef` using trilinear interpolation to find the actual rendered ground height under the player's feet (works inside caves and under overhangs, unlike `getHM(x, z)`!).
2. **Smooth ground/ramp walking**:
   - During horizontal movement in `update()`, allow stepping/sliding up natural DC terrain up to **`MAX_STEP_HEIGHT = 0.65m`** (or a continuous slope angle limit, e.g., **≤ 48°**) without requiring a jump.
   - Smoothly interpolate vertical foot offset over short slopes so the camera glides up hills instead of popping.
   - Steep cliffs (> 48°) and overhanging cave walls still block horizontal movement cleanly.
3. **Hybrid solid collision**:
   - Keep **exact AABB collision** against `LOG` and `_placedBlocky` voxels so player-built walls, stairs, and machines feel crisp and never let players clip through a 1-block barrier.
   - Keep falling/cracked-rock/gravel triggers (`crumbleNow`, `dropNow`) keyed to the ground cell directly beneath the player's feet.
4. **Verification**:
   - Headless test walking straight across hills of varying slope without jumping (player climbs smoothly, no stuck edges).
   - Walking into a sheer cliff or a player-placed 1-block wall stops the player cleanly.
   - Cave tunnels allow walking in and out without snagging the player's head on ceiling lips.

### Step 43 — DC Terrain Lighting, Shadows & Cave Darkness
- Sync `_dcHemi` and `_dcSun` color, intensity, and direction directly with `SUN_CLOCK` every frame (including night/dusk and cave/underwater fog overrides in `update()`).
- Wire **sky light & block light** (from Step 18) into DC vertex attributes (`aLight` or darkened vertex colors) so deep caves and overhangs are genuinely dark inside instead of brightly lit by `_dcHemi`.
- Enable shadow receiving (and optional near-cascade shadow casting) on `MAT.dc` using Step 26's `SHADOW_STATE` matrix.

### Step 44 — Triplanar Textures & Material Blending *(Biggest visual upgrade)*
- Replace flat untextured vertex colors on `MAT.dc` with a lightweight **WebGL2 triplanar shader** sampling the existing Step 24 `TEXTURE_2D_ARRAY`:
  - Blend planar projections by `abs(normal)` (`X`, `Y`, `Z`) so steep cliffs and cave walls never stretch textures.
  - Keep **flat-shaded facet lighting** as default (matching player preference — crisp, not blurry).
  - Map `GRASS`/`MOSS` on upward faces, `DIRT`/`STONE`/`DRIPSTONE`/`GRAVEL` on slopes/cliffs, and subtle ore patches directly on cave walls.
- Reuse `SUN_UNIFORMS` (`uFogColor`, `uFogNear`, `uFogFar`, `uSunDir`) so DC terrain blends seamlessly into atmospheric fog with the blocky overlay.

### Step 45 — Contoured Aiming, Mining & Straight-Corner Placement
- Update `raycast()` and `hiBox` so aiming at a sloped DC hill reliably selects the visible terrain face under the crosshair (no floating/invisible highlight boxes).
- Keep **mining** responsive on natural terrain (removes the targeted cell and re-contours affected border sections synchronously on the main thread).
- Keep **placing** crisp on the discrete `1×1×1` grid (`_placedBlocky`) with a subtle ghost preview box before tapping/clicking.

### Step 46 — DC Mesher Optimization & Phone Hardening (iPhone Gate)
- Replace dynamic JS arrays (`vPos = []`, `vCol = []`, `idxArr = []`) in `buildDCSection()` with **preallocated typed arrays** (`Float32Array`, `Uint32Array`/`Uint16Array`) for zero GC allocations per chunk rebuild.
- Pack DC vertex attributes tightly (position + quantized color + packed light byte) to slash GPU memory.
- Skip `buildDCSection()` entirely on pure-air or buried uniform-solid sections inside the streaming ring.
- Record **iPhone Safari FPS, build ms/section, draw calls, and GPU MB** baseline before starting full 20,480×20,480 streaming.

---

## 4. Adapted Roadmap for Remaining Plan Steps (47–102)

| Phase / Steps | Adaptation for Hybrid Mass-Point DC |
|---|---|
| **47–50: Ores & Oil** | Pure cell-based ore/oil generators stay unchanged. Exposed veins tint the DC cave walls via material ID; mined ore blocks yield discrete pickups. X-ray dots stay unchanged. |
| **51–54: Oceans, Rivers, Lakes, Aquifers** | Flat horizontal water planes (`WL = 128`, Step 36 level river rule) intersect smoothly contoured shorelines and riverbeds for much more natural beaches and rivers than blocky stair shorelines. |
| **55: Trees** | Trees remain blocky (`LOG`, `LEAVES`) anchored slightly sunk (1 block) into the DC ground so trunks never float on sloped hillsides! |
| **56–60: Cave Biomes & Danger Caves** | Dripstone/lush caves tint DC walls and attach discrete blocky stalactites/moss/vines. Unstable cave floor collapses remove cells and re-contour the pit instantly. |
| **61–69: Workers & Streaming** | Web Workers run `generateColumn` → `buildDCSection` (terrain) + `bitmaskMeshFaces` (blocky overlay) in one pass, returning transferable typed arrays (`ArrayBuffer`) to the main thread. Streaming ring drops distant DC meshes cleanly. |
| **70–71: Full Scale (`20,480×20,480×384`)** | Reuse the Step 27 presets (`test640`, `struct1024`, `open20k`). `ZB = 32` keeps deep underground headroom. |
| **72–75: Far Terrain & Horizon** | Distant LOD pyramid uses coarse-stride height-field / Mass-Point DC mesh with matching triplanar texture colors and skirts, blending into curved horizon fog. |
| **76–80: Saves (v5)** | Save format stores per-section block diffs **plus** a compact bitset/list for `_placedBlocky` so player-built stone/dirt walls stay crisp 90° cubes across save/load! |
| **81–87: Phone Audit & Context Loss** | Zero-GC audit covering DC typed scratch buffers, slab disposal, WebGL context-loss rebuild, and startup warm-up. |
| **88–92: Vehicles (Car, Boat, Plane)** | **Huge win from DC terrain:** cars roll smoothly up contoured hills and ramps using Step 42's continuous `dcSurfaceY` & slope normal instead of bouncing off 1-block stairs. |
| **93–98: Look & Quality Tiers** | Sky/fog/bloom/shadows harmonized across both `MAT.dc` and `MAT.solidSlab`. |
| **99–102: Structures, Impostors, Bottom Zone, New Blocks** | Structures sit on flattened pads (`V2_HEIGHT_HOOKS.structures`) using the crisp blocky voxel grid surrounded seamlessly by contoured DC terrain. |

---

## 5. Optional Future Upgrade Track (Only If Needed Later)
- **Analytical Continuous Density + QEF**: If we later want razor-sharp fractured rock cliffs, flat-floored carved tunnels, and sub-meter detail *inside natural terrain itself*, we can evaluate the Step 31–41 density functions directly (no binary block rounding) and re-enable the QEF solver alongside Step 44's triplanar shader. This is kept strictly separate from player building, which already has exact 90° corners.
