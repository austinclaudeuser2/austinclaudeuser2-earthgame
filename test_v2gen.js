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

// 3. Evaluate V2GEN with WRAP helpers and run Step 28 tests
const mWrap = html.match(/\/\/ ==WRAP==([\s\S]*?)\/\/ ==ENDWRAP==/);
const fn = new Function((mWrap ? mWrap[1] : '') + '\n' + v2Code + '\nreturn { DMATH_MODE, FP_ONE, fpMul64, fpFade, fpLerp, dSin, dCos, dAtan2, dExp, dLog, dPow };');
const D = fn();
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
console.log('DMATH_MODE:', D.DMATH_MODE);
console.log('Max errors: sin=' + maxSinErr.toExponential(2), 'cos=' + maxCosErr.toExponential(2), 'atan2=' + maxAtanErr.toExponential(2), 'exp(rel)=' + maxExpErr.toExponential(2), 'log=' + maxLogErr.toExponential(2));
console.log('fpFade(0/half/1):', D.fpFade(0), D.fpFade(D.FP_ONE >> 1), D.fpFade(D.FP_ONE));
if (maxSinErr > 1e-6 || maxCosErr > 1e-6 || maxAtanErr > 1e-4 || maxExpErr > 1e-5 || maxLogErr > 1e-5) {
  throw new Error('Deterministic math accuracy exceeded tolerance');
}
console.log('ALL STEP 28 CHECKS PASSED');
