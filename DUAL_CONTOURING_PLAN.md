# Foundry Open World Plan — Dual Contouring Pivot

Last updated: 2026-12-23  
Status: **Approved architectural pivot at Step 41** (before replacing the live `Foundry.html` voxel pipeline)

---

## 1. Design Decisions

| Decision | Choice | Rationale |
|---|---|---|
| **Scope** | **Hybrid** | Natural terrain and caves use Dual Contouring (DC). Player-built blocks, machines, structures, and trees use the discrete blocky voxel grid (bitmask greedy mesher) so builds have exact straight 90° corners. |
| **Vertex Placement** | **Mass-Point DC (Surface Nets) — Flat Shaded** | Playtest showed `QEF = 0` with flat shading looked best (smooth normals felt blurry). Mathematically `QEF = 0` is identical to Mass-Point, so skipping the QEF solver avoids per-edge normal sampling and 3×3 matrix inversion (~2× faster on mobile/iPhone). QEF remains an optional toggle only if sharp corners are ever needed inside sculpted natural terrain. |
| **Editing Model** | **Discrete cell mining/placing + Voxel Building** | Left-click mines/alters natural terrain cells and re-contours the local `2×2×2` neighborhood. Placing player-built blocks/machines writes to the crisp discrete voxel grid with straight 90° corners. |
| **Rollout Strategy** | **Spec + Prototype first** | Prototype verified in `Foundry_DC_Prototype.html`; next step is integrating the fast Mass-Point DC mesher alongside the blocky grid mesher in `Foundry.html`. |

---

## 2. How Hybrid Dual Contouring Fits the Existing Architecture

### 2.1 Existing Systems Kept As-Is
- **Steps 12–16 (Section storage & world wrap)**: `32×32×32` sections, toroidal `X/Z` wrapping, uniform collapse, solid bitmasks, save diffs.
- **Steps 24–26 (Materials, Sun, Near Shadows)**: `TEXTURE_2D_ARRAY`, `SUN_CLOCK` / `SUN_UNIFORMS`, single-cascade texel-snapped PCF shadow map.
- **Steps 27–38 (Deterministic V2 world gen)**: `i32` Q16 fixed-point maths, tiling 2D/3D noise, domain-warped terrain shape, smooth biome blending, level rivers, surface material blending.
- **Steps 39–41 (Columns, Cells, Open Caves)**: `H = 384`, `ZB = 32`, macro-cell (`128`) & structure-cell (`512`) grids, depth-banded spaghetti tunnels and cheese caverns.

### 2.2 What Changes (New Hybrid DC Layer)
1. **Continuous Signed Density Field (`density(x, y, z)`)**:
   - Positive = solid terrain, negative = air (or vice versa, consistently documented).
   - Combines `getTerrainHeight(x, z)` (with slope-aware SDF distance), Step 41 open cave density fields (`v2CarveOpenCaves`), and discrete player edits stored per cell.
   - Surface normal `N(x, y, z)` computed via central differences of `density` (or analytic gradient where cheap) and normalized.
2. **Hermite Data Extraction per `32×32×32` Section**:
   - Scan `33×33×33` grid corners (including `+1` neighbor border wrapped across `X/Z` world seams) for sign changes along X, Y, Z edges.
   - For each sign-changing edge: compute zero-crossing point `p` (linear interpolation of densities at the two endpoints, optionally 1–2 bisection steps for curved caves) and normal `n = grad(density(p))`.
3. **QEF Vertex Placement (Sharp Features)**:
   - For each cell `(x, y, z)` with at least one sign-changing edge among its 12 edges:
     - Solve `min_v Σ (n_i · (v - p_i))²` using a bounded SVD / Givens / normal-equation solver with mass-point regularization (toward the average crossing point `massPoint`) so flat planes and degenerate edges never explode.
     - Clamp or fall back to `massPoint` if the solved vertex escapes `[0, 1]³` cell bounds (preventing self-intersections and spikes).
   - Deterministic `i32`/fixed-point or strictly ordered floating-point accumulation inside worker builds.
4. **Quad Emission (Watertight Across Seams)**:
   - For each interior sign-changing edge shared by 4 cells, emit 1 quad (2 triangles) connecting the 4 dual vertices in consistent winding order facing from solid to air.
   - Never skip section border edges incorrectly: sample the `+1` border cleanly using wrapped world coordinates so adjacent `32×32×32` sections stitch watertight with **0 cracks and 0 seam diffs**.
5. **Hybrid Grid Pass**:
   - Trees, player-placed machines, and structures continue to use the Step 19–22 bitmask greedy mesher (`MAT.solidSlab` / `CUT`) in the same world coordinate space.
   - Discrete block edits targeting natural terrain clear/fill the voxel cell's density override and trigger immediate synchronous re-contouring of only the touched section (and border neighbors), preserving Step 17's instant edit-to-visible priority.

### 2.3 Texturing & Shading for DC Terrain
- **Triplanar material projection** in the terrain shader using the existing `TEXTURE_2D_ARRAY` tiles (grass/moss on upward normals, rock/cliff on steep slopes, sand near water, snow at high altitude), eliminating UV stretching on steep cliffs and cave walls.
- **Vertex-interpolated biome tint** and **flat/sharp normal blending** (blending between face normal for crisp cliff facets and smooth vertex normal on gentle slopes).

---

## 3. Impact on Remaining Plan Steps (42–102)

| Plan Phase / Steps | Original Plan | Updated Plan (Hybrid Dual Contouring) |
|---|---|---|
| **Step 42–43 (New DC Core)** | Cave variants & section skipping | Keep cave generation & section skipping; add **Step 42-DC: Hermite density + QEF Dual Contouring mesher** wired to `v2` columns and edits. |
| **Steps 44–47 (Ores & Oil)** | Ores written as blocks, x-ray reads pure func | **Unchanged** logic; exposed ore veins appear either as material-blended patches on DC rock walls or embedded discrete ore blocks when mined. |
| **Steps 48–51 (Oceans, Rivers, Lakes, Aquifers)** | Block water | **Unchanged** water levels (`WL = 128`, Step 36 level river rule); water remains a flat horizontal mesh intersecting smoothly contoured riverbeds and shorelines. |
| **Steps 52 (Trees)** | Block trees | **Hybrid**: trees remain discrete blocky trunks + cut-out leaves anchored cleanly to the DC terrain height. |
| **Steps 53–60 (Cave Biomes, Danger, Parity)** | Unstable caves, parity | Adapt unstable cave floor/ceiling drop zones so collapsing terrain writes density edits and re-contours the cavity. |
| **Steps 61–69 (Workers & Streaming)** | Worker `generateColumn` + bitmask mesh | Worker runs `generateColumn` + **QEF DC mesher** for terrain sections + bitmask greedy mesher for blocky overlay sections; skip empty/uniform-solid sections via corner sign early-out (`all >= 0` or `all < 0`). |
| **Steps 70–75 (Scale Up & Far Terrain)** | 20,480×20,480 + height-field far mesh | **Improved fit**: distant LOD pyramid can use coarse-stride DC or height-field mesh with matching skirts and triplanar shader. |
| **Steps 76–80 (Saves)** | Per-section block diffs | Store discrete terrain density/material edits alongside blocky machine/structure diffs. |
| **Steps 81–87 (Phone Hardening)** | Allocation & GPU audit | Preallocate typed-array QEF scratch buffers (`Float32Array` for `A^T A`, `A^T b`, edge tables, corner densities `33³`) so DC meshing causes **zero GC pressure** per chunk. |
| **Steps 88–92 (Vehicles)** | Car, boat, plane | **Improved fit**: cars drive smoothly over contoured slopes and hills instead of hopping 1-block stairs! |
| **Steps 93–102 (Look & Later)** | Sky, sun, bloom, structures, impostors | Structures remain blocky on flattened pads (`V2_HEIGHT_HOOKS.structures`) surrounded seamlessly by DC terrain. |

---

## 4. Prototype Milestone (`Foundry_DC_Prototype.html`)

Before replacing the live mesher in `Foundry.html`, the vertical-slice prototype verifies:
1. Sharp-feature **QEF Dual Contouring** on real-time terrain with hills, flat plateaus, steep cliffs, and an open cave tunnel/arch.
2. **Triplanar material blending** (grass, rock, sand, snow) with directional sunlight + fog.
3. **Hybrid blocky overlay**: procedural block trees and a small blocky structure sitting directly on the contoured ground.
4. **Discrete cell editing**: left-click mines a `1×1×1` cell, right-click places a cell, instantly re-contouring the surrounding DC surface.
5. **Performance stats HUD**: vertex/triangle count, DC mesh build time (ms), and QEF clamp count.
