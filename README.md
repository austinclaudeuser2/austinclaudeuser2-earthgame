# Foundry: Open World

A dependency-free browser voxel-terrain prototype deployed with GitHub Pages.

## Current playable slice

- 20,480 × 20,480 meter toroidal world, split into 32 meter sections.
- Deterministic integer-hash terrain varies across both horizontal axes and streams through up to two Web Workers.
- Greedy-merged exposed 1 meter surface voxel faces rendered with WebGL 2, with basic sunlight shading and distance haze. Procedural block trees add scale and landmarks. Tile height data is reused during meshing and collision checks, and worker tile bursts are batched before rebuilding the nearby mesh.
- WASD movement with gravity, jumping, one-block steps, and world wraparound. Player height resolves against solid voxel columns so the player can descend into carved terrain.
- Pointer-lock mouse look where the browser permits it, with drag-look fallback. The controls update when pointer lock is rejected. Mouse wheel adjusts field of view.
- Seeded cave systems add a broad, gradual voxel ramp and a gently bending, 56 meter passage in eligible 256 meter regions. The ramp descends into the passage without a sudden drop. Cave blocks are removed from the 3D section cache, the passage walls are meshed, and player movement and ray targeting work inside them.
- Left click mines the voxel under the crosshair; right click places one block into the previous air cell. Sparse 3D overrides persist edits per seed in local storage.
- The HUD displays world coordinates and player height, plus visible sections and triangles.

Open the GitHub Pages URL in a browser. WebGL 2 is required. Each world starts just outside its nearest eligible cave ramp so you can walk into the voxel passage. Click the world once to request pointer lock. In embedded previews that reject pointer lock, drag to look instead.

## Current limits

This remains an early playable slice, not completion of the supplied 102-step plan. The broad terrain shape still comes from a height map; caves provide localized 3D openings rather than making every terrain column fully voxel-authored. Block reads materialize typed 32³ sections on demand in a 384-section LRU cache (12 MiB maximum). Sparse 3D overrides persist edits in local storage, but the generated base world is not fully stored as voxels. Cave passages do not yet branch into rooms. Water, inventory, collision with leaves or other vegetation, cross-device saves, and propagated cave lighting are also missing. Performance and memory gates in the plan have not been measured.

Next engineering milestones: cave lighting and rooms, full voxel terrain storage, richer block materials, then device performance measurements.
