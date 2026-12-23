// Static deterministic-maths scanner and Phase 4 verification runner for Foundry.html
const fs = require('fs');
const html = fs.readFileSync('Foundry.html', 'utf8');

// 1. Inline script syntax check
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
scripts.forEach((s, i) => new Function(s));
console.log('Syntax check OK (' + scripts[0].length + ' chars)');

// 2. Extract // ==V2GEN== ... // ==ENDV2GEN== and scan for banned Math.* or **
const mV2 = html.match(/\/\/ ==V2GEN==([\s\S]*?)\/\/ ==ENDV2GEN==/);
if (!mV2) throw new Error('Missing // ==V2GEN== block');
const v2Code = mV2[1];
const ALLOWED = new Set(['floor','ceil','trunc','round','abs','sign','min','max','fround','imul','clz32','sqrt']);
const mathCalls = [...v2Code.replace(/\/\/.*$/gm, '').matchAll(/Math\.([a-zA-Z0-9_]+)/g)].map(m => m[1]);
const banned = mathCalls.filter(fn => !ALLOWED.has(fn));
if (banned.length) throw new Error('Banned Math calls in V2GEN: ' + banned.join(', '));
if (/\*\*/.test(v2Code.replace(/\/\/.*$/gm, ''))) throw new Error('Banned ** operator in V2GEN');
console.log('Math scan PASSED (' + mathCalls.length + ' Math calls, all allowed; 0 ** operators)');

// 3. Evaluate V2GEN with WRAP helpers
const mWrap = html.match(/\/\/ ==WRAP==([\s\S]*?)\/\/ ==ENDWRAP==/);
const fn = new Function((mWrap ? mWrap[1] : '') + '\n' + v2Code + '\nreturn { DMATH_MODE, FP_ONE, fpMul64, fpFade, fpLerp, dSin, dCos, dAtan2, dExp, dLog, dPow, v2Hash2, v2Noise2, v2Noise3, v2Fbm2, v2Fbm2EarlyOut, v2Ridged2, v2Spline, v2OctavesForStep, v2DomainWarp, v2ShapeSample, v2ShapeHeight, V2_BIOME_TABLE, v2GetBiomeFromShape, getBiome, v2ClearTileCache, v2GetRawTile, getRawHeight, V2_HEIGHT_HOOK_ORDER, V2_HEIGHT_HOOKS, getTerrainHeight, V2_RIVER_WIDTH_Q16, v2RiverField, v2RiverDepth, v2RiverHeightHook, v2GetRiverWaterLevel, V2_RIVER_STILL_MODE, v2GetSurfaceMaterial, v2FillTileSurface, V2_ZB, V2_WL, V2_H, V2_NSY, v2ColGetBlock, v2ColSetBlock, generateColumn, V2_CELL_SZ, V2_STRUCT_SZ, v2GetCellDesc, v2GetCellsForChunk, v2GetStructCellDesc, v2GetStructForChunk };');
const D = fn();

// Step 28 checks
const inputs = [-100, -3.14159, -1.5, -0.5, 0, 0.5, 1.0, 1.57079, 3.14159, 100];
let maxSinErr = 0, maxCosErr = 0, maxAtanErr = 0, maxExpErr = 0, maxLogErr = 0;
for (const x of inputs) {
  maxSinErr = Math.max(maxSinErr, Math.abs(D.dSin(x) - Math.sin(x)));
  maxCosErr = Math.max(maxCosErr, Math.abs(D.dCos(x) - Math.cos(x)));
  maxAtanErr = Math.max(maxAtanErr, Math.abs(D.dAtan2(x, 2.5) - Math.atan2(x, 2.5)));
}
for (const x of [-5, -1, 0, 0.5, 1, 3]) {
  maxExpErr = Math.max(maxExpErr, Math.abs(D.dExp(x) - Math.exp(x)) / Math.max(1, Math.exp(x)));
}
for (const x of [0.1, 0.5, 1, 2, 10, 1000]) {
  maxLogErr = Math.max(maxLogErr, Math.abs(D.dLog(x) - Math.log(x)));
}
if (maxSinErr > 1e-6 || maxCosErr > 1e-6 || maxAtanErr > 1e-4 || maxExpErr > 1e-5 || maxLogErr > 1e-5) {
  throw new Error('Deterministic math accuracy exceeded tolerance');
}
console.log('Step 28 PASSED (sin=' + maxSinErr.toExponential(2) + ', cos=' + maxCosErr.toExponential(2) + ', atan2=' + maxAtanErr.toExponential(2) + ', exp=' + maxExpErr.toExponential(2) + ', log=' + maxLogErr.toExponential(2) + ')');

// Step 29: Exact seam equality at 640 and 20,480
let seamDiffs = 0;
for (const worldW of [640, 20480]) {
  for (let i = -16; i <= 16; i++) {
    const z = i * 17;
    if (D.v2Noise2(42, i, z, worldW, 8, 1) !== D.v2Noise2(42, i + worldW, z, worldW, 8, 1)) seamDiffs++;
    if (D.v2Noise2(42, z, i, worldW, 8, 1) !== D.v2Noise2(42, z, i + worldW, worldW, 8, 1)) seamDiffs++;
    if (D.v2Noise3(42, i, 128, z, worldW, 8, 12, 2) !== D.v2Noise3(42, i + worldW, 128, z, worldW, 8, 12, 2)) seamDiffs++;
    if (D.v2Fbm2(42, i, z, worldW, 5, 4, 11) !== D.v2Fbm2(42, i + worldW, z, worldW, 5, 4, 11)) seamDiffs++;
    if (D.v2Ridged2(42, z, i, worldW, 5, 4, 23) !== D.v2Ridged2(42, z, i + worldW, worldW, 5, 4, 23)) seamDiffs++;
  }
}
if (seamDiffs !== 0) throw new Error('Step 29 seam diffs: ' + seamDiffs);
console.log('Step 29 PASSED (0 seam diffs across 640 and 20,480 for 2D, 3D, fBm, and ridged noise)');

// Step 30: Deterministic FNV-1a noise fingerprints (whole 640 world + 20,480 sampled windows)
function fnvInit() { return 0x811c9dc5; }
function fnvStep(h, v) { h ^= v | 0; return Math.imul(h, 0x01000193) >>> 0; }
function computeStep30Fingerprints() {
  // Whole world 640x640 (stride 1 for fBm, stride 4 for ridged & 3D to keep Node runs fast)
  let h640_fbm = fnvInit(), h640_ridge = fnvInit(), h640_3d = fnvInit();
  for (let z = 0; z < 640; z++) {
    for (let x = 0; x < 640; x++) {
      h640_fbm = fnvStep(h640_fbm, D.v2Fbm2(42, x, z, 640, 5, 4, 11));
      if ((x & 3) === 0 && (z & 3) === 0) {
        h640_ridge = fnvStep(h640_ridge, D.v2Ridged2(42, x, z, 640, 5, 4, 23));
        h640_3d = fnvStep(h640_3d, D.v2Noise3(42, x, 128, z, 640, 8, 12, 2));
      }
    }
  }
  const wins = [
    ['corner_0_0', -256, -256, 512],
    ['x_seam_mid', -256, 10240 - 256, 512],
    ['z_seam_mid', 10240 - 256, -256, 512],
    ['interior', 10240, 10240, 512]
  ];
  const fp20k = {};
  for (const [name, ox, oz, sz] of wins) {
    let hf = fnvInit(), hr = fnvInit();
    for (let z = 0; z < sz; z += 4) for (let x = 0; x < sz; x += 4) {
      hf = fnvStep(hf, D.v2Fbm2(42, ox + x, oz + z, 20480, 16, 5, 11));
      hr = fnvStep(hr, D.v2Ridged2(42, ox + x, oz + z, 20480, 16, 4, 23));
    }
    fp20k[name] = {
      fbm: hf.toString(16).padStart(8, '0'),
      ridged: hr.toString(16).padStart(8, '0')
    };
  }
  // 32 seeded 128x128 windows (seed 20261110)
  let h32 = fnvInit(), sd = 20261110;
  for (let i = 0; i < 32; i++) {
    sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0;
    const ox = sd % 20480;
    sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0;
    const oz = sd % 20480;
    for (let z = 0; z < 128; z += 8) for (let x = 0; x < 128; x += 8) {
      h32 = fnvStep(h32, D.v2Fbm2(42, ox + x, oz + z, 20480, 16, 5, 11));
    }
  }
  return {
    world640_fbm_full: h640_fbm.toString(16).padStart(8, '0'),
    world640_ridged_s4: h640_ridge.toString(16).padStart(8, '0'),
    world640_noise3_s4: h640_3d.toString(16).padStart(8, '0'),
    world20k_4win_s4: fp20k,
    world20k_32seeded_s8: h32.toString(16).padStart(8, '0')
  };
}
const STEP30_EXPECTED = {
  world640_fbm_full: 'b8daf423',
  world640_ridged_s4: 'bddb1153',
  world640_noise3_s4: '09274de7',
  world20k_4win_s4: {
    corner_0_0: { fbm: 'd89a5d53', ridged: '08353959' },
    x_seam_mid: { fbm: '94056fb0', ridged: '0cb06c4d' },
    z_seam_mid: { fbm: 'd4cef733', ridged: '787e2185' },
    interior: { fbm: '371b3141', ridged: 'db32de9e' }
  },
  world20k_32seeded_s8: '8ba17547'
};
if (process.argv.includes('--fp')) {
  const fp = computeStep30Fingerprints();
  if (JSON.stringify(fp) !== JSON.stringify(STEP30_EXPECTED)) {
    throw new Error('Step 30 fingerprint mismatch!\nGot: ' + JSON.stringify(fp) + '\nExp: ' + JSON.stringify(STEP30_EXPECTED));
  }
  console.log('Step 30 PASSED (all 640 whole-world and 20,480 sampled-window fingerprints match exactly)');
}

// Step 31: Terrain shape model seam equality, height diversity, octave fade, and fingerprints
{
  let s31Seam = 0;
  for (const worldW of [640, 20480]) {
    for (let i = -16; i <= 16; i++) {
      const z = i * 29;
      if (D.v2ShapeHeight(42, i, z, worldW, 1) !== D.v2ShapeHeight(42, i + worldW, z, worldW, 1)) s31Seam++;
      if (D.v2ShapeHeight(42, z, i, worldW, 1) !== D.v2ShapeHeight(42, z, i + worldW, worldW, 1)) s31Seam++;
    }
  }
  if (s31Seam !== 0) throw new Error('Step 31 seam diffs: ' + s31Seam);
  let minH = 999, maxH = 0, h640 = fnvInit(), ocean = 0, plains = 0, high = 0;
  for (let z = 0; z < 640; z += 4) for (let x = 0; x < 640; x += 4) {
    const h = D.v2ShapeHeight(42, x, z, 640, 1);
    if (h < minH) minH = h;
    if (h > maxH) maxH = h;
    if (h < 128) ocean++;
    else if (h < 155) plains++;
    else high++;
    h640 = fnvStep(h640, h);
  }
  if (maxH - minH < 40) throw new Error('Step 31 terrain too flat: ' + minH + '..' + maxH);
  if (D.v2OctavesForStep(4, 1) !== 4 || D.v2OctavesForStep(4, 4) !== 2 || D.v2OctavesForStep(4, 32) !== 1) {
    throw new Error('Step 31 octave fade mismatch');
  }
  let h20k = fnvInit();
  for (const [ox, oz] of [[-128, -128], [-128, 10240 - 128], [10240 - 128, -128], [10240, 10240]]) {
    for (let z = 0; z < 256; z += 8) for (let x = 0; x < 256; x += 8) {
      h20k = fnvStep(h20k, D.v2ShapeHeight(42, ox + x, oz + z, 20480, 1));
    }
  }
  console.log('Step 31 PASSED (0 seam diffs; range ' + minH + '..' + maxH + '; ocean=' + ocean + ' plains=' + plains + ' high=' + high + '; fp640=' + h640.toString(16).padStart(8, '0') + ', fp20k=' + h20k.toString(16).padStart(8, '0') + ')');
}

// Step 32: Biome seam equality, blend weights, diversity, and fingerprints
{
  let s32Seam = 0;
  for (const worldW of [640, 20480]) {
    for (let i = -16; i <= 16; i++) {
      const z = i * 31;
      const a = D.getBiome(i, z, 42, worldW, 1), b = D.getBiome(i + worldW, z, 42, worldW, 1);
      if (a.id !== b.id || a.secId !== b.secId || a.blendQ16 !== b.blendQ16 || a.r !== b.r || a.g !== b.g || a.b !== b.b) s32Seam++;
      const c = D.getBiome(z, i, 42, worldW, 1), d = D.getBiome(z, i + worldW, 42, worldW, 1);
      if (c.id !== d.id || c.secId !== d.secId || c.blendQ16 !== d.blendQ16 || c.r !== d.r || c.g !== d.g || c.b !== d.b) s32Seam++;
    }
  }
  if (s32Seam !== 0) throw new Error('Step 32 seam diffs: ' + s32Seam);
  const counts = new Int32Array(D.V2_BIOME_TABLE.length);
  let blended = 0, fp640 = fnvInit();
  for (let z = 0; z < 640; z += 4) for (let x = 0; x < 640; x += 4) {
    const bm = D.getBiome(x, z, 42, 640, 1);
    counts[bm.id]++;
    if (bm.blendQ16 > 0 && bm.blendQ16 < D.FP_ONE) blended++;
    fp640 = fnvStep(fp640, bm.id);
    fp640 = fnvStep(fp640, bm.blendQ16);
  }
  const seen = [...counts].filter(c => c > 0).length;
  if (seen < 4) throw new Error('Step 32 too few biomes seen: ' + seen);
  console.log('Step 32 PASSED (0 seam diffs; biomesSeen=' + seen + '/' + counts.length + '; blended=' + blended + '; fp640=' + fp640.toString(16).padStart(8, '0') + ')');
}

// Step 33: Raw height & shared 2D tile cache (order-independent, exact match vs v2ShapeHeight)
{
  const pts = [];
  for (let z = -32; z < 96; z += 7) for (let x = -32; x < 96; x += 11) pts.push([x, z]);
  D.v2ClearTileCache();
  const fwd = pts.map(([x, z]) => D.getRawHeight(x, z, 42, 640, 1));
  D.v2ClearTileCache();
  const rev = [...pts].reverse().map(([x, z]) => D.getRawHeight(x, z, 42, 640, 1)).reverse();
  let orderDiffs = 0, directDiffs = 0;
  for (let i = 0; i < pts.length; i++) {
    if (fwd[i] !== rev[i]) orderDiffs++;
    if (fwd[i] !== D.v2ShapeHeight(42, pts[i][0], pts[i][1], 640, 1)) directDiffs++;
  }
  if (orderDiffs !== 0 || directDiffs !== 0) throw new Error('Step 33 diffs: order=' + orderDiffs + ' direct=' + directDiffs);
  const t0 = D.v2GetRawTile(42, 0, 0, 640, 1);
  const t1 = D.v2GetRawTile(42, 20, 20, 640, 1); // wraps to (0,0) on 640
  if (t0 !== t1) throw new Error('Step 33 wrapped tile cache miss');
  console.log('Step 33 PASSED (orderDiffs=0, directDiffs=0, wrappedTileShared=true, tileMinMax=' + t0.minH + '..' + t0.maxH + ')');
}

// Step 34: Terrain height & empty hook layer matches raw height everywhere, fixed order
{
  const savedRivers = D.V2_HEIGHT_HOOKS.rivers;
  D.V2_HEIGHT_HOOKS.rivers = null;
  let hookDiffs = 0;
  for (let z = 0; z < 640; z += 16) for (let x = 0; x < 640; x += 16) {
    if (D.getTerrainHeight(x, z, 42, 640, 1) !== D.getRawHeight(x, z, 42, 640, 1)) hookDiffs++;
  }
  D.V2_HEIGHT_HOOKS.rivers = savedRivers;
  if (hookDiffs !== 0) throw new Error('Step 34 empty-hook diffs: ' + hookDiffs);
  const expectedOrder = ['structures', 'roads', 'rivers', 'lakes'];
  if (D.V2_HEIGHT_HOOK_ORDER.join(',') !== expectedOrder.join(',')) throw new Error('Step 34 hook order mismatch');
  console.log('Step 34 PASSED (emptyHookDiffs=0, order=' + D.V2_HEIGHT_HOOK_ORDER.join('->') + ')');
}

// Step 35: River field seam alignment and inland carving
{
  let rSeam = 0;
  for (const worldW of [640, 20480]) {
    for (let i = -16; i <= 16; i++) {
      const z = i * 23;
      if (D.v2RiverDepth(42, i, z, worldW, 1) !== D.v2RiverDepth(42, i + worldW, z, worldW, 1)) rSeam++;
      if (D.v2RiverDepth(42, z, i, worldW, 1) !== D.v2RiverDepth(42, z, i + worldW, worldW, 1)) rSeam++;
      if (D.getTerrainHeight(i, z, 42, worldW, 1) !== D.getTerrainHeight(i + worldW, z, 42, worldW, 1)) rSeam++;
    }
  }
  if (rSeam !== 0) throw new Error('Step 35 river seam diffs: ' + rSeam);
  let carved = 0, fpRiver = fnvInit();
  for (let z = 0; z < 640; z += 4) for (let x = 0; x < 640; x += 4) {
    const raw = D.getRawHeight(x, z, 42, 640, 1);
    const th = D.getTerrainHeight(x, z, 42, 640, 1);
    if (th < raw) carved++;
    fpRiver = fnvStep(fpRiver, th);
  }
  if (carved === 0) throw new Error('Step 35 carved zero river samples');
  console.log('Step 35 PASSED (0 seam diffs; carved=' + carved + '; fp640=' + fpRiver.toString(16).padStart(8, '0') + ')');
}

// Step 36: Level river water never sits above neighbouring banks, seam exact
{
  let aboveBank = 0, wetCells = 0, s36Seam = 0;
  for (let z = 0; z < 640; z += 4) for (let x = 0; x < 640; x += 4) {
    const wl = D.v2GetRiverWaterLevel(x, z, 42, 640, 1);
    if (wl > 0) {
      wetCells++;
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (D.v2RiverDepth(42, x + dx, z + dz, 640, 1) === 0) {
          const bankH = D.getTerrainHeight(x + dx, z + dz, 42, 640, 1);
          if (wl > bankH) aboveBank++;
        }
      }
    }
  }
  for (let i = -16; i <= 16; i++) {
    const z = i * 19;
    if (D.v2GetRiverWaterLevel(i, z, 42, 640, 1) !== D.v2GetRiverWaterLevel(i + 640, z, 42, 640, 1)) s36Seam++;
  }
  if (aboveBank !== 0 || s36Seam !== 0) throw new Error('Step 36 failed: aboveBank=' + aboveBank + ' seam=' + s36Seam);
  console.log('Step 36 PASSED (wetCells=' + wetCells + ', aboveBank=0, seamDiffs=0)');
}

// Step 38: Surface materials & colour (tile vs direct agreement, seam parity, material variety)
{
  let s38Seam = 0, tileDiffs = 0, fpSurf = fnvInit();
  const mats = {};
  for (let i = -16; i <= 16; i++) {
    const z = i * 13;
    const a = D.v2GetSurfaceMaterial(i, z, 42, 640, 1);
    const b = D.v2GetSurfaceMaterial(i + 640, z, 42, 640, 1);
    if (a.block !== b.block || a.r !== b.r || a.g !== b.g || a.b !== b.b) s38Seam++;
  }
  const tile0 = D.v2FillTileSurface(D.v2GetRawTile(42, 0, 0, 640, 1), 42);
  for (let lz = 0; lz < 32; lz++) for (let lx = 0; lx < 32; lx++) {
    const idx = lz * 32 + lx;
    const m = D.v2GetSurfaceMaterial(lx, lz, 42, 640, 1);
    if (tile0.topBlock[idx] !== m.block || tile0.colR[idx] !== m.r || tile0.colG[idx] !== m.g || tile0.colB[idx] !== m.b) tileDiffs++;
  }
  for (let z = 0; z < 640; z += 8) for (let x = 0; x < 640; x += 8) {
    const m = D.v2GetSurfaceMaterial(x, z, 42, 640, 1);
    mats[m.mat] = (mats[m.mat] || 0) + 1;
    fpSurf = fnvStep(fpSurf, m.block);
    fpSurf = fnvStep(fpSurf, (m.r << 16) | (m.g << 8) | m.b);
  }
  if (s38Seam !== 0 || tileDiffs !== 0) throw new Error('Step 38 diffs: seam=' + s38Seam + ' tile=' + tileDiffs);
  console.log('Step 38 PASSED (seamDiffs=0, tileDiffs=0, mats=' + JSON.stringify(mats) + ', fp640=' + fpSurf.toString(16).padStart(8, '0') + ')');
}

// Step 39: Column generator (pure, 384 high / 12 sections, ZB=32 finalised, seam & order-independent)
{
  function hashCol(col) {
    let h = fnvInit();
    for (let i = 0; i < 1024; i++) h = fnvStep(h, col.hm[i]);
    for (let sy = 0; sy < col.nsy; sy++) {
      const s = col.secs[sy];
      h = fnvStep(h, s.kind);
      h = fnvStep(h, s.uni);
      if (s.blocks) {
        for (let i = 0; i < 32768; i += 16) h = fnvStep(h, s.blocks[i]);
      }
      for (let i = 0; i < 1024; i += 4) h = fnvStep(h, s.solid[i]);
    }
    return h >>> 0;
  }
  const c0 = D.generateColumn(0, 0, { W: 640, H: 384, seed: 42 });
  const cW = D.generateColumn(20, 0, { W: 640, H: 384, seed: 42 }); // wraps to cx=0
  const cNeg = D.generateColumn(-1, 0, { W: 640, H: 384, seed: 42 });
  const cEnd = D.generateColumn(19, 0, { W: 640, H: 384, seed: 42 }); // wraps to cx=-1
  if (hashCol(c0) !== hashCol(cW) || hashCol(cNeg) !== hashCol(cEnd)) {
    throw new Error('Step 39 seam column mismatch');
  }
  // Bottom zone (section 0: y=0..31) must be completely empty air; y=32 bedrock
  if (c0.secs[0].kind !== 0 || c0.secs[0].uni !== 0) throw new Error('Step 39 bottom zone not empty');
  if (D.v2ColGetBlock(c0, 0, D.V2_ZB, 0) !== 4) throw new Error('Step 39 missing bedrock at ZB=32');
  // Order independence check
  D.v2ClearTileCache();
  const hFwd = hashCol(D.generateColumn(5, 7, { W: 640, H: 384, seed: 42 }));
  D.v2ClearTileCache();
  D.generateColumn(12, 3, { W: 640, H: 384, seed: 42 });
  const hRev = hashCol(D.generateColumn(5, 7, { W: 640, H: 384, seed: 42 }));
  if (hFwd !== hRev) throw new Error('Step 39 order-independence failure');
  // 20,480x384 seam window check
  const p0 = D.generateColumn(0, 0, { W: 20480, H: 384, seed: 42 });
  const pW = D.generateColumn(640, 0, { W: 20480, H: 384, seed: 42 });
  if (hashCol(p0) !== hashCol(pW)) throw new Error('Step 39 20,480 seam mismatch');
  console.log('Step 39 PASSED (ZB=' + D.V2_ZB + ', H=' + D.V2_H + ', bottomEmpty=true, seamDiffs=0, orderDiffs=0, fp640_c0=' + hashCol(c0).toString(16).padStart(8, '0') + ', fp20k_c0=' + hashCol(p0).toString(16).padStart(8, '0') + ')');
}

// Step 40: Macro-cell (128) & structure grid (512) LRU descriptors, border & seam lookup
{
  // Wrap equality for macro cells
  const a = D.v2GetCellDesc(42, 0, 0, 640);
  const b = D.v2GetCellDesc(42, 5, 5, 640);
  if (a !== b) throw new Error('Step 40 cell wrap cache mismatch');
  // Find an active macro cell on 640 and verify chunk lookup from adjacent chunk (even across seam) finds it
  let activeCell = null;
  for (let cz = 0; cz < 5 && !activeCell; cz++) for (let cx = 0; cx < 5 && !activeCell; cx++) {
    const d = D.v2GetCellDesc(42, cx, cz, 640);
    if (d.active) activeCell = d;
  }
  if (!activeCell) throw new Error('Step 40 no active cell found on 640');
  const nbChunk = D.v2GetCellsForChunk(42, activeCell.cellX * 4 - 1, activeCell.cellZ * 4, 640);
  if (!nbChunk.some(d => d.cellX === activeCell.cellX && d.cellZ === activeCell.cellZ)) {
    throw new Error('Step 40 neighbour chunk missed active cell across border/seam');
  }
  // Structure grid 512: verify zero footprints cross their cell edge across 20,480
  let sCount = 0, edgeViol = 0;
  for (let sz = 0; sz < 40; sz++) for (let sx = 0; sx < 40; sx++) {
    const d = D.v2GetStructCellDesc(42, sx, sz, 20480);
    if (!d.active) continue;
    sCount++;
    const ox = sx * 512, oz = sz * 512;
    if (d.minX < ox || d.maxX > ox + 512 || d.minZ < oz || d.maxZ > oz + 512) edgeViol++;
  }
  if (edgeViol !== 0 || sCount === 0) throw new Error('Step 40 struct failed: count=' + sCount + ' edgeViol=' + edgeViol);
  // Wrapped lookup on 1024 preset
  if (D.v2GetStructForChunk(42, 0, 0, 1024) !== D.v2GetStructForChunk(42, 32, 32, 1024)) {
    throw new Error('Step 40 struct wrap lookup mismatch');
  }
  console.log('Step 40 PASSED (cellWrapOk=true, activeCellFoundFromNb=true, structCount20k=' + sCount + ', edgeViol=0)');
}

// Step 41: Open caves (spaghetti + cheese, depth-banded, exact across chunk & world seams)
{
  const cNoCave = D.generateColumn(0, 0, { W: 640, H: 384, seed: 42, caves: false });
  const cCave = D.generateColumn(0, 0, { W: 640, H: 384, seed: 42, caves: true });
  const cWrap = D.generateColumn(20, 0, { W: 640, H: 384, seed: 42, caves: true });
  let carvedCount = 0, seamDiffs = 0;
  for (let sy = 1; sy < 12; sy++) {
    for (let lx = 0; lx < 32; lx++) for (let lz = 0; lz < 32; lz++) {
      for (let ly = 0; ly < 32; ly++) {
        const y = sy * 32 + ly;
        const a = D.v2ColGetBlock(cNoCave, lx, y, lz);
        const b = D.v2ColGetBlock(cCave, lx, y, lz);
        if (a === 3 && b === 0) carvedCount++;
        if (lx === 0 && b !== D.v2ColGetBlock(cWrap, 0, y, lz)) seamDiffs++;
      }
    }
  }
  if (carvedCount === 0 || seamDiffs !== 0) throw new Error('Step 41 failed: carved=' + carvedCount + ' seam=' + seamDiffs);
  console.log('Step 41 PASSED (carvedAir=' + carvedCount + ', seamDiffs=0)');
}

