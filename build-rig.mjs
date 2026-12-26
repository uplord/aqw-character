import fs from 'node:fs/promises';
import vm from 'node:vm';
const read=file=>fs.readFile(new URL('public/'+file,import.meta.url));
const context=vm.createContext({document:{getElementById:()=>({})},Blob,Response,DecompressionStream,CompressionStream,TextDecoder});
context.window=context;
vm.runInContext((await read('renderer.js')).toString(),context);
const doc=await context.SWF.parseSWF(Uint8Array.from(await fs.readFile(process.argv[2]||'public/character-rig.swf')).buffer,'Game4000r10.swf',{timelineOnly:true});
const rig=context.findAttachmentTimeline(doc);
const frames=[],clips=[];
for(const name of ['Idle','Walk','Jump','Fight','Sword/ShieldFight','DuelWield/DaggerFight','FistweaponFight','PolearmFight','RangedFight','UnarmedFight','RifleFight']){
 const clip=rig.clips.find(c=>c.name.toLowerCase()===name.toLowerCase());
 if(!clip)throw Error('Missing '+name);
 const start=frames.length;
 frames.push(...rig.frames.slice(clip.start,clip.end));
 clips.push({...clip,start,end:frames.length});
}
await fs.writeFile(new URL('public/poses.json',import.meta.url),JSON.stringify({...rig,frames,clips}));
