export const CONFIG=Object.freeze({worldWidth:20480,worldHeight:384,sectionSize:32,ringRadius:7,seed:0x51f15e,workerCount:2,blockScale:1});
if(CONFIG.worldWidth%CONFIG.sectionSize!==0)throw new Error("World width must divide into whole sections");
export const WORLD_SECTIONS=CONFIG.worldWidth/CONFIG.sectionSize;