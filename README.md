# Foundry: Open World

A dependency-free browser voxel-terrain prototype deployed with GitHub Pages.

## Current playable slice

- 20,480 × 20,480 meter toroidal world, split into 32 meter sections.
- Deterministic integer-hash terrain varies across both horizontal axes and streams through up to two Web Workers.
- Greedy-merged exposed 1 meter surface voxel faces rendered with WebGL 2, with basic sunlight shading and distance haze. Procedural block trees add scale and landmarks. Tile height data is reused during meshing and collision checks, and worker tile bursts are batched before rebuilding the nearby mesh.
- WASD movement with gravity, jumping, one-block steps, and world wraparound.
- Pointer-lock mouse look where the browser permits it, with drag-look fallback. Mouse wheel adjusts field of view.
- Left click removes a surface block; right click places one. Edits persist in local storage per seed and generator version.
- The HUD displays the player's world coordinates and eye height, plus visible sections and triangles.

Open the GitHub Pages URL in a browser. WebGL 2 is required. Click the world once to request pointer lock. In embedded previews that reject pointer lock, drag to look instead.

## Current limits

This is an early playable slice, not completion of the supplied 102-step plan. Terrain is a solid column at each horizontal coordinate; surface edits change the column top. It does not yet support arbitrary underground voxel edits, caves, water, inventory, collision against trees, or cross-device saves. Performance and memory gates in the plan have not been measured.

Next engineering milestones: true 3D section storage, arbitrary voxel editing with collision and persistence, richer block materials, then device performance measurements.
