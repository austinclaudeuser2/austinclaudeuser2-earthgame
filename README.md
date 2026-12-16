# Foundry: Open World

A dependency free WebGL2 terrain prototype based on the supplied Foundry Open World plan. Open `index.html` through any static web server (ES modules and workers do not run reliably from `file://`).

## Current slice

- Deterministic, seed-based integer-hash value terrain over a 640 × 640 torus.
- 32 × 32 terrain tiles streamed to up to two module workers, with a synchronous fallback.
- Compact height tiles and exposed top/side terrain faces rendered in WebGL 2.
- Toroidal player movement, drag camera, zoom, seed regeneration, and live counters.
- No runtime framework or build step.

## Controls

WASD or arrow keys move. Drag to orbit. Mouse wheel changes zoom. R regenerates with a new seed.

## Plan status

This is an initial playable foundation, not completion of the 102-step plan. It implements an early vertical slice of deterministic terrain, section-sized tiles, worker generation, exposed-face rendering, and wraparound movement. The plan's stated iPhone-only performance gates have not been run here, so no frame-rate or memory target is claimed.

Next in order: establish automated deterministic fingerprints; replace the height-only surface mesh with section voxel data and bitmask/greedy meshing; persistent chunk streaming and edit operations; lighting; iPhone 17 Pro measurement gates. Later milestones include biomes, caves, water, structures, saves, vehicles, and quality tiers.

## Design constraints retained

- World width and tile width are asserted to align.
- Terrain generation is a pure function of seed and wrapped coordinates.
- Tile data uses typed arrays and transfers to the main thread.
- World coordinates wrap with helpers instead of unbounded subtraction.
- Device-dependent performance claims remain measurements, not assumptions.
