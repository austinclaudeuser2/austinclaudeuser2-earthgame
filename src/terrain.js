import {CONFIG} from "./config.js";
// Integer hash and fixed-point value noise: output depends only on seed and wrapped grid coordinates.
const W=CONFIG.worldWidth;
export function wrap(n){return ((n%W)+W)%W}
function hash(x,z,seed){let h=Math.imul((x|0)^seed,0x45d9f3b);h=Math.imul(h^(h>>>16),0x45d9f3b);h=Math.imul(h^(h>>>16),0x45d9f3b);return (h^(h>>>16))>>>0}
const smooth=t=>Math.imul(t,t)/65536*(3-2*t/65536);
function noise(x,z,scale,seed){const gx=Math.floor(x/scale),gz=Math.floor(z/scale),fx=Math.floor((x-gx*scale)*65536/scale),fz=Math.floor((z-gz*scale)*65536/scale);const sx=smooth(fx),sz=smooth(fz);const a=hash(wrap(gx*scale),wrap(gz*scale),seed)>>>16,b=hash(wrap((gx+1)*scale),wrap(gz*scale),seed)>>>16,c=hash(wrap(gx*scale),wrap((gz+1)*scale),seed)>>>16,d=hash(wrap((gx+1)*scale),wrap((gz+1)*scale),seed)>>>16;const top=a+(b-a)*sx/65536,bot=c+(d-c)*sx/65536;return (top+(bot-top)*sz/65536)/65535}
export function terrainHeight(x,z,seed=CONFIG.seed){x=wrap(x);z=wrap(z);const broad=noise(x,z,128,seed),mid=noise(x,z,32,seed^0x6d2b79f5),fine=noise(x,z,8,seed^0x1b873593);return Math.max(5,Math.min(112,Math.round(25+broad*54+mid*21+fine*7)))}
export function generateHeightTile(cx,cz,seed=CONFIG.seed){const n=CONFIG.sectionSize,out=new Uint8Array(n*n),ox=wrap(cx*n),oz=wrap(cz*n);for(let z=0;z<n;z++)for(let x=0;x<n;x++)out[z*n+x]=terrainHeight(ox+x,oz+z,seed);return out}
export function colorForHeight(h){if(h<31)return [0.76,0.68,0.43];if(h<64)return [0.34,0.58,0.31];if(h<90)return [0.43,0.48,0.34];return [0.82,0.85,0.78]}