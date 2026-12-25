# Foundry Open World Plan — Hybrid Mass-Point Dual Contouring (Master Plan)

Last updated: 2026-12-25  
Status: **Active master plan** — replaces the pure-voxel assumptions in `Foundry_Open_World_Plan.docx` while **preserving exact step numbers 42–102**.  
Live baseline: **Step 41-DC** in [`Foundry.html`](Foundry.html) (flat-shaded Mass-Point DC terrain + discrete 90° voxel overlay).

> **Why this rebuild exists:** The original 102-step plan (`Foundry_Open_World_Plan.docx`) assumed every block in the world is a 1×1×1 cube. With Step 41-DC, natural terrain and caves are now **smooth-sloped Mass-Point Dual Contouring**, while trees and player builds remain **crisp 90° voxels**. Because the rest of the engine (collision, lighting, raycasting, saves, far terrain, vehicles) was still built for cubes, the current DC build feels beta—most noticeably, you cannot walk smoothly up gentle hills.  
> This plan fixes those beta gaps first (**Phase 4.5: DC-1 to DC-5**) and then adapts every remaining original step (**42–102**) with zero step-number drift.

---

## 1. Core Hybrid Architecture (Locked In)

| System | Approach | Why |
|---|---|---|
| **Natural Terrain & Caves** | **Mass-Point Dual Contouring (Surface Nets), flat-shaded** | ~2× faster than QEF on mobile/iPhone (no per-edge normal sampling or 3×3 matrix inversion). Clean, faceted, readable slopes. |
| **Trees, Structures & Player Builds** | **Discrete 90° Voxel Grid (`_bmBlocky` + bitmask greedy mesher)** | Every tree (`LOG`, `LEAVES`) and every player-placed block (`_placedBlocky`) keeps exact straight 90° corners with zero rounding. |
| **Storage & World Wrap** | **`32×32×32` compressed sections, toroidal `X/Z` wrap** | Unchanged from Steps 12–16. `COLS`/`SECS` stays the single source of truth for edits, liquids, ores, light, and saves. |
| **Cut-out Leaves** | **Separate `_bmOpq` vs `_bmBlocky` masks** | `_bmOpq` holds *all* opaque solids (including terrain) so underground/adjacent leaf faces cull properly without overflowing `_cutMaxQ`. `_bmBlocky` holds only non-DC voxels (`LOG` + `_placedBlocky`). |
| **Editing & Fallback** | **Discrete `1×1×1` cell edits + `?nodc` toggle** | Breaking removes a cell and re-contours its padded border neighborhood (`markSec`). Placing writes to `_placedBlocky` so builds stay sharp cubes. |
| **Rules & Speed Tricks** | **Inherited from `Foundry_Open_World_Plan.docx`** | Deterministic `i32` Q16 maths inside `// ==V2GEN==`, zero per-frame GC allocations, toroidal wrapping everywhere, preallocated typed buffers. |

> **Note on QEF:** On a binary 1-meter block grid, QEF mostly snaps back toward staircases or spikes. The biggest realism and feel gains come from **smooth slope physics (DC-1)**, **lighting/cave darkness (DC-2)**, and **triplanar textures (DC-3)**. QEF stays strictly an optional future upgrade track (Section 6) if natural terrain ever switches to an analytical continuous SDF field.

---

## 2. Current Completed Baseline & Known Beta Gaps

### Completed
- **Steps 12–26**: Section storage, toroidal wrap, camera-relative rendering, sky/block lighting, bitmask greedy mesher, packed quads, buffer slabs, cut-out leaves, `TEXTURE_2D_ARRAY`, `SUN_CLOCK`, single-cascade PCF near shadows.
- **Steps 27–41**: Deterministic `i32` Q16 maths (`test_v2gen.js`), tiling 2D/3D noise, fingerprints, terrain shape model, biome blending, raw height cache, height hooks, continuous river field, level river water rule, surface material/colour, `generateColumn` (`H = 384`, `ZB = 32`), macro/structure cells, open caves.
- **Step 41-DC (Live in `Foundry.html`)**: `buildDCSection()` Mass-Point DC terrain + `_dcHemi`/`_dcSun` lights + `_bmOpq`/`_bmBlocky` split + `_placedBlocky` tracking.

### Known Beta Gaps Verified in `Foundry.html`
1. **Can't walk up smooth hills (`hit()` / `update()`, L3643–3704):** Visuals are smooth slopes, but collision still tests discrete `1×1×1` integer cubes with zero auto-step.
2. **Static DC lighting & bright caves (`_dcHemi` / `_dcSun`, L2490–2491; `MAT.dc`, L3621):** Lights are never synced to `SUN_CLOCK` or fog overrides, and DC vertices ignore Step 18 sky/block light and Step 26 shadows.
3. **Untextured flat vertex colors (`MAT.dc`, L3621):** Uses plain `MeshStandardMaterial({vertexColors:true})` instead of a triplanar shader sampling Step 24's `TEXTURE_2D_ARRAY`.
4. **Mismatched aiming highlight (`raycast()` / `hiBox`, L3650, L3727–3728):** Integer voxel raycast doesn't match the visible sloped DC mesh surface.
5. **Mesher GC & global early-out bug (`buildDCSection()`, L3315, L3360–3430):** Allocates JS arrays (`vPos`, `vCol`, `idxArr`) on every rebuild; line 3315 checks `_placedBlocky.size === 0` globally (placing **one** block anywhere disables the uniform-solid early-out for the entire world). Also verify `markSec` `pad` (L2239) against the `[-2..32]` DC density stencil so border edits never leave cracks.
6. **Saves lose `_placedBlocky` (`makeSave()` / `applyDiff()`, L3852–3920):** Save format v4 (`FN\x04`) doesn't persist which stone/dirt blocks are player-placed, so sharp walls would melt into smooth slopes on reload.

---

## 3. Phase 4.5 — DC Foundation & Feel Gate *(Do BEFORE Step 42)*

Fix the beta experience so walking, mining, looking, and performance are rock-solid on smooth terrain before scaling up generation or streaming.

### DC-1 — Smooth Slope Physics, Auto-Step & Hybrid Collision *(Immediate Next Step — fixes walking up hills!)*
**Problem:** Players see a smooth ramp and hit an invisible 1-meter cube wall.

**Requirements:**
1. **Continuous DC density & surface query** (`dcDensityAt(x, y, z)` and `dcSurfaceY(x, z, yRef)`):
   - Trilinearly interpolate the exact same corner density field used by `buildDCSection()` (`sum_of_8_solid_cells - 3.5`, treating only non-`_placedBlocky` `IS_DC_TERRAIN` cells as smooth terrain).
   - Works identically under overhangs, inside caves, and across toroidal `X/Z` world seams (unlike `getHM(x, z)`).
2. **Smooth ground/ramp walking in `update()`:**
   - Replace pure discrete-cube horizontal blocking against DC terrain with **continuous slope climbing / auto-step**: allow walking up natural DC slopes up to `MAX_STEP_HEIGHT = 0.65m` (or slope angle **≤ 48°**) without jumping.
   - Smoothly glide `pos.y` up ramps and stick to gentle downward slopes (step-down snap so running downhill doesn't stutter/hop into tiny micro-falls).
   - Keep steep cliffs (**> 48°**), low cave ceilings, and overhangs blocking cleanly (head clearance check against `dcDensityAt`).
3. **Hybrid collision (keep builds crisp):**
   - Keep **exact discrete AABB collision** against `LOG` and `_placedBlocky` voxels so player-built walls, stairs, doors, and machines stay crisp and never let players clip through a 1-block barrier.
   - Keep `peakY` fall-damage checks and falling/cracked-rock triggers (`crumbleNow`, `dropNow`) keyed to the actual ground cell under the player's feet.
4. **Done when:**
   - Headless + manual test walks smoothly over gentle and moderate DC hills without jumping or snagging.
   - Running downhill stays grounded (no bouncy stutter).
   - Steep cliffs (> 48°) and 1-block `_placedBlocky` walls stop the player cleanly.
   - Walking in/out of caves and across `X/Z` world seams works with zero snags or falls.

### DC-2 — DC Lighting, Shadows & Cave Darkness
**Requirements:**
1. Sync `_dcHemi` and `_dcSun` color, intensity, and direction with `SUN_CLOCK` every frame (including dusk/night and cave/underwater fog overrides in `update()`).
2. Pack Step 18 **sky light & block light** into DC vertex attributes (or switch `MAT.dc` to a custom GLSL3 shader sharing `SUN_UNIFORMS`) so deep caves and overhangs are genuinely dark inside instead of flatly lit by `_dcHemi`.
3. Receive Step 26 near-cascade shadows (`SHADOW_STATE`) on DC terrain, keeping the same horizon fade and dithered handover band as `MAT.solidSlab`.
4. **Done when:** Day/dusk/night sweep lights both DC terrain and blocky builds identically with zero mesh rebuilds; enclosed caves read as dark until lit; shadows cast cleanly across sloped hills.

### DC-3 — Triplanar Textures & Material Blending *(Biggest Visual Upgrade)*
**Requirements:**
1. Replace plain `MeshStandardMaterial` on `MAT.dc` with a lightweight WebGL2 **triplanar shader** sampling Step 24's existing `TEXTURE_2D_ARRAY`:
   - Blend `X`, `Y`, `Z` projections by `abs(normal)` so steep cliffs and cave walls never stretch.
   - Keep **flat-shaded facet lighting** as default (matching player preference — crisp, readable facets).
   - Store a material/tile ID per DC vertex/face so `GRASS`/`MOSS` appear on upward faces, `DIRT`/`STONE`/`DRIPSTONE`/`GRAVEL` on slopes/cliffs, and ore patches show directly on cave walls.
2. Reuse `SUN_UNIFORMS` (`uFogColor`, `uFogNear`, `uFogFar`, `uSunDir`) so DC terrain blends seamlessly into fog with `MAT.solidSlab` and `CUT`.
3. **Done when:** Sloped hills, cliffs, and cave walls show crisp non-stretched textures matching the blocky overlay palette, with zero visible fog mismatch.

### DC-4 — Contoured Aiming, Mining & Straight-Corner Placement
**Requirements:**
1. Update `raycast()` and `hiBox` so aiming at a sloped DC hill ray-marches/intersects the actual rendered DC surface (or nearest visible terrain cell) instead of floating an offset cube behind/inside the hill.
2. Keep **mining** fast on natural terrain (removes the cell, updates light, re-contours affected border sections synchronously on the main thread).
3. Verify `markSec` border padding (`pad = 2` if needed to match the `[-2..32]` DC density stencil) so breaking/placing near a section edge or world seam never leaves a temporary crack.
4. Keep **placing** crisp on the discrete `1×1×1` grid (`_placedBlocky`) with a clear ghost preview box before click/tap.
5. **Done when:** Aiming at any slope highlights accurately, mining at section borders and `X/Z` seams never leaves cracks, and placed blocks always render as exact 90° cubes.

### DC-5 — DC Mesher Zero-GC Optimization & iPhone Baseline Gate
**Requirements:**
1. Replace dynamic JS arrays (`vPos`, `vCol`, `idxArr`) in `buildDCSection()` with **preallocated typed arrays** (`Float32Array`, `Uint32Array`/`Uint16Array`) for zero GC allocations per rebuild.
2. Fix the line 3315 early-out bug: replace global `_placedBlocky.size === 0` with a **per-section placed-blocky count or `Set`** so placing blocks in one chunk doesn't disable uniform-solid skipping across the entire world.
3. Pack DC vertex attributes tightly (position + packed normal/color/tile + light byte) to cut GPU memory.
4. Record **iPhone Safari FPS, build ms/section, draw calls, and GPU MB** baseline before resuming Step 42.
5. **Done when:** Zero JS array allocations per `buildDCSection()`, early-out works with placed blocks in the world, and the iPhone baseline is logged in `PLAN_PROGRESS.md`.

---

## 4. Full Adapted Roadmap (Original Step Numbers 42–102 Preserved)

Every step keeps its exact original number from `Foundry_Open_World_Plan.docx` so references in code, commits, and `PLAN_PROGRESS.md` stay aligned.

### Phase 4 (Remaining): World Generation Adapted to Hybrid DC (Steps 42–60)

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **42** | Worm caves and ravines | Per-cell curved tunnels/ravines carve cells as spans; DC automatically contours them into smooth arched tunnels and sloped ravines. Verify DC-1 slope walking works through ravine entrances. | Seam checks pass, timing compared with Step 41, and ravines are walkable without snagging. |
| **43** | Section skipping | Height-bound + cave-box early-out skips pure-air and uniform-solid sections for **both** generation and `buildDCSection()`. Uses per-section `_placedBlocky` tracking (from DC-5). | Output identical with skipping on/off; gen + DC build faster. |
| **44** | Ore veins | Pure cell-hash function (`cell → veins`) reading `ZB = 32` and Step 40 reach limit. Unchanged conceptually. | Same veins in any order; veins crossing cell/world seams match from all neighbours. |
| **45** | Oil and pockets | Pure cell-hash function for oil & pockets. | Same seam & order-independence tests as Step 44 pass. |
| **46** | Chunk builder writes them | `generateColumn` writes veins/pockets into sections. Exposed ore cells tint DC cave walls via DC-3 tile IDs; mined ore cells yield discrete pickups. | Per-cell block counts match function exactly across seams. |
| **47** | X-ray reads them | X-ray queries pure vein function directly (no block scanning). Visual dots overlay cleanly over DC terrain. | Dots match actual blocks; zero block scanning. |
| **48** | Oceans | Flat sea-level water (`WL = 128`) intersects smoothly contoured DC coastlines and underwater slopes for natural beaches instead of voxel stairs. Fast path for open water. | Ocean crosses seams; water sits everywhere terrain < sea level with smooth shorelines. |
| **49** | Rivers | Uses Step 36 level water surface and Step 37 `static_until_edit` rule. Water planes meet contoured DC riverbeds smoothly. | River crosses seams/cells unbroken; stays unchanged after hundreds of awake ticks. |
| **50** | Lakes | Cell-based lakes carved through `V2_HEIGHT_HOOKS.lakes`; flat water surface intersects contoured basins. | Lakes cross seams cleanly with natural curved rims. |
| **51** | Aquifers | Underground water pools from cell data; smooth DC cavern walls hold water cleanly across chunk seams. | Aquifers cross chunk & world seams with no cut-off pools. |
| **52** | Trees | **Blocky overlay (`LOG`, `LEAVES`)** placed from cell hashes. Anchor trunk bottom **1 block sunk** into DC terrain so trunks never float on sloped hillsides! | Trees cross seams whole; zero floating trunks on slopes. |
| **53** | Cave biomes | Dripstone/lush zones from smooth position noise. **DC walls** take moss/dripstone triplanar textures; stalactites/vines attach as crisp blocky/cut-out accents. | Looks distinct and cohesive in both DC walls and blocky accents. |
| **54** | Danger field | Rare unstable zones per cell; single smooth danger value shared by gen & runtime. | Same value read across seams from either side. |
| **55** | Unstable caverns | Wider caverns, gravel & cracked rock inside zones. Unstable floor/gravel cells still participate in DC-1 ground-cell collapse checks. | Look and behave like legacy unstable caverns. |
| **56** | Pits and ceiling drop zones | Gravel fall pits and loose ceilings; when triggered, removed cells re-contour the pit instantly via DC-4. | Appear in danger zones; ceilings drop & shock properly. |
| **57** | Danger reward | Richest ores on floors of most dangerous spots using danger field. | Densest ores sit in highest-danger spots. |
| **58** | Runtime danger | Prediction drops, near misses, shockwave & collapses read danger field with wrapped distances; never drop in unloaded sections. | Works at seams and chunk edges without unloading bugs. |
| **59** | Stable spawn | Generated liquids & gravel start settled; simulation ring smaller than load ring (`scheduled-tick` queue keyed by `sec, loc`). | Flying past a cave leaves it unchanged with zero edits and zero distant sim cost. |
| **60** | Parity check | Compare new 384-high DC generator with legacy 80-high baseline per depth band + **full manual walk/mine/build test on smooth DC hills**. Record new fingerprints & GV number. | Player confirms hills walk naturally, caves look right, and per-band counts check out. |

### Phase 5: Workers & Streaming (Steps 61–69)

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **61** | Worker generation | Run `generateColumn` in Web Workers off the main thread. | Main thread stays smooth during generation. |
| **62** | Mesh in the same worker | Same worker runs **`buildDCSection()`** (terrain) **AND** `bitmaskMeshFaces()` (blocky overlay + leaves) in one pass, returning transferable typed arrays (`ArrayBuffer`) — zero main-thread meshing stalls. | Zero GC copies on return; stale results dropped via `secVer`. |
| **63** | Streaming ring | Load/unload sections around the player in a toroidal ring, properly disposing GPU buffers for `DC[k]`, `SLABS`, and `CUT[k]`. | Moving indefinitely never leaks memory or DC meshes. |
| **64** | Scheduling | Priority queue orders closest/in-view sections first; main-thread edit re-contouring keeps synchronous priority. | Edits remain instant while background streaming runs. |
| **65** | Surface first | Stream surface DC sections first so the horizon/hills appear immediately, then underground caves. | Horizon fills rapidly on spawn and fast travel. |
| **66** | Mesh less | Skip `buildDCSection()` and blocky meshing on empty/buried uniform sections (Step 43 + DC-5 per-section tracking). | Buried solid chunks produce 0 DC tris and 0 draw calls. |
| **67** | Height-field meshing *(Adapted)* | **Pivot from blocky columns to coarse smooth height-field/quad-strip fast path** for simple open-sky surface sections with no caves/overhangs (optional optimization if DC-5 timings warrant it). | Identical surface silhouette with measurable ms/section win. |
| **68** | Stress test (iPhone) | Measure FPS, frame spikes, GPU MB, and DC tri count on real iPhone Safari during fast movement & mining. | Stable target FPS and memory headroom documented. |
| **69** | Adaptive quality | Auto-tune streaming ring radius, DC detail/fog distance, and shadow toggle based on frame time. | Stays responsive under heavy load on mobile. |

### Phase 6: Scale Up (Steps 70–71)

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **70** | Full size | Switch config to `20,480 × 20,480 × 384` (keeping `test640` / `struct1024`). Confirm camera-relative float precision for DC meshes and DC-1 physics at large coords. | Seams, precision, memory, and chunk counts all pass at full size. |
| **71** | Depth and bottom zone | Confirm all depth rules use `ZB = 32` and keep section 0 empty. | Surface and caves sit at expected depths; bottom zone empty. |

### Phase 7: Far Terrain (Steps 72–75)

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **72** | Following mesh | Geometry clipmap (7–9 rings, toroidal scroll, octave fade, biome/material colors, dithered handover). **Crucial change from original (c):** use **smooth sloped heightfield triangles** matching DC terrain instead of blocky flat-top/vertical-wall columns! Read sun visibility & atmospheric fog identically to `MAT.dc`. | Approach test shows no visible snap/pop between clipmap and real DC chunks; seam error is 0 at the join. |
| **73** | Coarse world pyramid | 1/16 world height/color/biome pyramid cached in IndexedDB. | Coarse clipmap rings read it with zero per-frame generation. |
| **74** | Skirts and distant water | Skirts hide LOD cracks; distant flat water intersects smooth far shorelines; hidden underground. | Zero cracks anywhere between rings or near/far joins. |
| **75** | Curved horizon | Vertex-shader globe drop applied equally to `MAT.dc`, `MAT.solidSlab`, `CUT`, and clipmap. Visual only — DC-1 collision unaffected. | Toggles cleanly; collision unchanged. |

### Phase 8: Saves (Steps 76–80)

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **76** | Section differences (v5) | Upgrade `.fnd` from v4 to **v5 (`FN\x05`)**: store per-section block/liquid diffs **plus a compact `_placedBlocky` bitset/list** so player-built stone/dirt walls keep crisp 90° corners after reload. Keep v3/v4 decoder compatibility. | Round-trip across edits, liquids, and player builds matches 100% (visual shape included). |
| **77** | Generator versions | Record GV in save header and preserve old generator path for older saves. | Save from GV N loads cleanly after GV N+1 exists. |
| **78** | Export and import | `.fnd` download/upload flow (Safari-safe). | Fresh-session import restores blocks, liquids, and `_placedBlocky`. |
| **79** | Cross-device check | Verify deterministic world + save round-trip between desktop and iPhone Safari. | Fingerprints and saved builds match across devices. |
| **80** | Autosave | Throttled background autosave covering `_placedBlocky`. | Reload restores exact player position and builds. |

### Phase 9: Phone Hardening (Steps 81–87)

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **81** | Allocation audit | Zero per-frame JS allocations across `update()` (DC-1 queries), `buildDCSection()` (DC-5 typed buffers), and streaming. | Heap stays flat during sustained movement. |
| **82** | GPU resources | Audit disposal of `DC[k]` geometries, `SLABS`, `CUT[k]`, and shadow textures. | GPU MB stays bounded over long play. |
| **83** | Context loss | Handle `webglcontextlost`/`restored`: rebuild `TEXTURE_2D_ARRAY`, `MAT.dc` triplanar shader, slabs, and active DC meshes. | Simulated context loss recovers cleanly. |
| **84** | Compressed textures | Use compressed/compact textures where Safari supports them (fallback to existing mip array). | Visual parity with lower GPU memory. |
| **85** | Ring 20 re-run | Re-verify large streaming ring memory & FPS after DC optimizations. | Passes mobile budget. |
| **86** | Startup | Fast initial DC mesh warm-up around spawn so first frame is playable quickly. | Fast, hitch-free startup on phone. |
| **87** | Gate: speed pass | Formal performance gate before adding vehicles & post-FX. | All budgets met on target device. |

### Phase 10: Vehicles (Steps 88–92) — *Major Win from Smooth DC Terrain*

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **88** | Vehicle core | Shared suspension/physics core sampling **DC-1's continuous `dcSurfaceY` & surface normal**. | Smooth ground contact without 1-block bouncing. |
| **89** | Car | Rolls naturally up contoured DC hills, slopes, and ramps; still stops cleanly at steep cliffs and `_placedBlocky` walls. | Driving over hills feels smooth and predictable. |
| **90** | Boat | Floats on flat sea/river planes with smooth grounding on sloped DC shorelines. | Beaches cleanly without clipping or hard steps. |
| **91** | Plane | Takes off/lands smoothly on flat/gently sloped DC terrain or player-built `_placedBlocky` runways. | Smooth runway contact and distant DC clipmap visibility. |
| **92** | Vehicle streaming tune (iPhone) | Tune worker scheduling and surface-first priority for fast vehicle speed on mobile. | Terrain keeps up ahead of car/plane on iPhone. |

### Phase 11: Look & Quality Tiers (Steps 93–98)

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **93** | Quality tiers and frame budget | Unify tier toggles across `MAT.dc`, `MAT.solidSlab`, `CUT`, clipmap, and shadows. | Clean scaling from Low (mobile) to High (desktop). |
| **94** | Sky and fog | Atmospheric fog gradient matched identically across DC terrain, blocky overlay, and far clipmap. | Seamless horizon blend at all times of day. |
| **95** | Sun and lighting | Polish `SUN_CLOCK` transitions across `MAT.dc` triplanar lighting and `MAT.solidSlab`. | Smooth sunrise/noon/dusk/night sweep. |
| **96** | Bloom | Subtle bloom on bright sky/emissives without washing out DC terrain facets. | Clean balanced highlights. |
| **97** | Bliss-style look | Unfreeze time of day; harmonize color grading across both terrain systems. | Cohesive stylized-realistic aesthetic. |
| **98** | Ambient occlusion by tier | Screen-space or baked vertex AO for DC crevices and cave corners scaled by quality tier. | Crevices pop cleanly without hurting phone FPS. |

### Phase 12: Structures, Impostors & Content (Steps 99–102)

| Step | Original Title | Adaptation for Hybrid Mass-Point DC | Done When |
|---|---|---|---|
| **99** | Structures and roads | Structures sit on flattened pads (`V2_HEIGHT_HOOKS.structures`) built on the **crisp blocky voxel grid**, surrounded seamlessly by contoured DC terrain. Roads can use either flattened DC or blocky slabs. | No floating/buried structure corners; smooth transitions into terrain. |
| **100** | Impostors | Mid/far instanced trees and simplified structure pieces positioned accurately on the smooth far clipmap. | No floating trees or abrupt pop-in. |
| **101** | Bottom zone content | Content inside the reserved `ZB = 32` bottom zone (DC-contoured caverns + blocky structures). | Accessible and visually cohesive below `y = 32`. |
| **102** | More block types | Add dedicated sand/snow/etc. block IDs and corresponding `TEXTURE_2D_ARRAY` layers + DC triplanar material mappings. | New blocks work seamlessly in both DC terrain and `_placedBlocky` builds. |

---

## 5. Immediate Action Order
1. **DC-1** — Smooth slope physics & auto-step (`dcDensityAt` / `dcSurfaceY` in `Foundry.html`) *(fixes walking up hills)*
2. **DC-2** — Sync lighting, cave darkness & shadows on `MAT.dc`
3. **DC-3** — Triplanar shader sampling `TEXTURE_2D_ARRAY`
4. **DC-4** — Contoured aiming/highlight + border padding check
5. **DC-5** — Zero-GC typed buffers + fix per-section `_placedBlocky` early-out + iPhone baseline
6. Resume original plan at **Step 42** (worm caves & ravines) through **Step 102**.

---

## 6. Optional Future Upgrade Track (Deferred)
- **Analytical Continuous Density + QEF:** Only if we later want razor-sharp natural rock fracture planes and sub-meter cave contours directly inside natural terrain, evaluate Step 31–41 density functions continuously (skipping binary block rounding) and re-enable QEF alongside DC-3's triplanar shader. Player buildings already have exact 90° corners via `_placedBlocky`.
