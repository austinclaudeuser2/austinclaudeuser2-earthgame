import {CONFIG} from "./config.js?v=20";
const W=CONFIG.worldWidth;
export function wrap(n){return ((n%W)+W)%W}
function hash(x,z,seed){let h=Math.imul((x|0)^seed,0x45d9f3b);h=Math.imul(h^Math.imul((z|0)^seed,0x27d4eb2d),0x27d4eb2d);h=Math.imul(h^(h>>>16),0x45d9f3b);h=Math.imul(h^(h>>>16),0x45d9f3b);return (h^(h>>>16))>>>0}
function smooth(t){const t2=Math.floor(t*t/65536);return Math.floor(t2*(196608-2*t)/65536)}
function lerp(a,b,t){return a+Math.floor((b-a)*t/65536)}
function noise(x,z,scale,seed){const gx=Math.floor(x/scale),gz=Math.floor(z/scale),fx=Math.floor((x-gx*scale)*65536/scale),fz=Math.floor((z-gz*scale)*65536/scale),sx=smooth(fx),sz=smooth(fz);const a=hash(wrap(gx*scale),wrap(gz*scale),seed)>>>16,b=hash(wrap((gx+1)*scale),wrap(gz*scale),seed)>>>16,c=hash(wrap(gx*scale),wrap((gz+1)*scale),seed)>>>16,d=hash(wrap((gx+1)*scale),wrap((gz+1)*scale),seed)>>>16;return lerp(lerp(a,b,sx),lerp(c,d,sx),sz)}
export function terrainHeight(x,z,seed=CONFIG.seed){x=wrap(x);z=wrap(z);const broad=noise(x,z,512,seed),mid=noise(x,z,128,seed^0x6d2b79f5),fine=noise(x,z,32,seed^0x1b873593);return Math.max(5,Math.min(CONFIG.worldHeight-1,Math.round(16+broad*80/65535+mid*24/65535+fine*8/65535)))}
export function generateHeightTile(cx,cz,seed=CONFIG.seed){const n=CONFIG.sectionSize,out=new Uint8Array(n*n),ox=wrap(cx*n),oz=wrap(cz*n);for(let z=0;z<n;z++)for(let x=0;x<n;x++)out[z*n+x]=terrainHeight(ox+x,oz+z,seed);return out}
export class VoxelSectionCache{
 constructor(surfaceHeight,maxSections=384){this.surfaceHeight=surfaceHeight;this.maxSections=maxSections;this.sections=new Map()}
 get(x,y,z){const n=CONFIG.sectionSize;x=wrap(Math.floor(x));z=wrap(Math.floor(z));y=Math.floor(y);if(y<0||y>=CONFIG.worldHeight)return 0;const cx=Math.floor(x/n),cz=Math.floor(z/n),cy=Math.floor(y/n),key=cx+","+cy+","+cz;let data=this.sections.get(key);if(data){this.sections.delete(key);this.sections.set(key,data)}else{data=new Uint8Array(n*n*n);for(let lz=0;lz<n;lz++)for(let lx=0;lx<n;lx++){const wx=cx*n+lx,wz=cz*n+lz,surface=this.surfaceHeight(wx,wz),localTop=Math.min(n,surface-cy*n);for(let ly=0;ly<localTop;ly++){const wy=cy*n+ly;data[(ly*n+lz)*n+lx]=wy===surface-1?3:wy>=surface-5?2:1}}this.sections.set(key,data);if(this.sections.size>this.maxSections)this.sections.delete(this.sections.keys().next().value)}return data[((y-cy*n)*n+(z-cz*n))*n+(x-cx*n)]}
 invalidateColumn(x,z){const n=CONFIG.sectionSize,cx=Math.floor(wrap(x)/n),cz=Math.floor(wrap(z)/n),vertical=Math.ceil(CONFIG.worldHeight/n);for(let cy=0;cy<vertical;cy++)this.sections.delete(cx+","+cy+","+cz)}
 clear(){this.sections.clear()}
}
export function colorForHeight(h){if(h<31)return [0.76,0.68,0.43];if(h<64)return [0.34,0.58,0.31];if(h<90)return [0.43,0.48,0.34];return [0.82,0.85,0.78]}