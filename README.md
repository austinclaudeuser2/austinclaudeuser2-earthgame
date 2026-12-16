# Foundry: Open World

A dependency-free browser voxel-terrain prototype deployed with GitHub Pages.

## Current playable slice

- 20,480 × 20,480 meter toroidal world split into 32 meter sections.
- Deterministic terrain heights streamed through up to two Web Workers.
- Exposed 1 meter surface voxel faces rendered with WebGL 2.
- WASD movement with gravity, jumping, one-block steps, and wraparound.
- Pointer-lock mouse look where the browser permits it, with drag-look fallback.
- Left click removes a surface block; right click places one. Edits persist in local storage per seed.
- Procedural block trees, world seed reset (R), and live tile/triangle counters.

Open the GitHub Pages URL in a browser. WebGL 2 is required. Click the world once to request pointer lock. In embedded previews that reject pointer lock, drag to look instead.

## Current limits

This is still an early vertical slice, not the full 102-step plan. Terrain is generated from one solid column per horizontal coordinate; block edits change that column’s top. The renderer does not yet provide arbitrary underground voxel edits, caves, water, inventory, collision against trees, or persistent saves shared across devices. The full performance and memory gates in the plan have not been measured.

Next engineering milestones are true 3D section storage, exposed-face/greedy meshing, edit-aware collision and persistence, lighting/material variation, then device performance measurements.
