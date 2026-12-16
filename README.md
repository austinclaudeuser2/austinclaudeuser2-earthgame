# Foundry: Open World

A dependency-free browser voxel-terrain prototype deployed with GitHub Pages.

## Current playable slice

- 20,480 × 20,480 meter toroidal world, split into 32 meter sections.
- Deterministic integer-hash terrain varies across both horizontal axes and streams through up to two Web Workers.
- Greedy-merged exposed 1 meter surface voxel faces rendered with WebGL 2, with basic sunlight shading and distance haze. Procedural block trees add scale and landmarks. Tile height data is reused during meshing and collision checks, and worker tile bursts are batched before rebuilding the nearby mesh.
- WASD movement with gravity, jumping, one-block steps, and world wraparound.
- Pointer-lock mouse look where the browser permits it, with drag-look fallback. Mouse wheel adjusts field of view.
- Left click mines the voxel under the crosshair; right click places into the previous air cell. A 3D grid ray steps through blocks, sparse interior overrides create mined cavities, and edits persist per seed in local storage.
- The HUD displays the player's world coordinates and eye height, plus visible sections and triangles.

Open the GitHub Pages URL in a browser. WebGL 2 is required. Click the world once to request pointer lock. In embedded previews that reject pointer lock, drag to look instead.

## Current limits

This remains an early playable slice, not completion of the supplied 102-step plan. Base terrain generation remains height based. Block reads materialize typed 32³ sections on demand in a 384-section LRU cache (12 MiB maximum), and sparse 3D overrides persist mining and placement. This is a compact hybrid rather than full-world voxel persistence; procedural caves are still missing. Water, inventory, collision with leaves or other vegetation, and cross-device saves are also missing. Performance and memory gates in the plan have not been measured.

Next engineering milestones: cave generation and light propagation, robust collision through mined cavities, full-world chunk persistence, richer block materials, then device performance measurements.
