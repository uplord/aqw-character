import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

test('a one-shot item holds its own frame without freezing independently animated children',async()=>{
 const context=vm.createContext({window:null,document:{getElementById:()=>({})}});context.window=context;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),context);
 const result=vm.runInContext(`(()=>{
  const effect={id:2,depth:1,birth:2};
  const doc={fps:24,frameStops:new Map([[1,[3]]]),clickTimelines:new Map(),clickButtons:new Set(),defs:new Map([
   [1,{type:'sprite',frames:[[],[],[effect],[effect],[{id:3,depth:1,birth:4}]]}],
   [2,{type:'sprite',frames:[[],[],[]]}],
   [3,{type:'sprite',frames:[[],[]]}]
  ])};
  const info=itemTimelineStats(doc,1,'weapon');itemStates.weapon=info;
  const sourceFrames=[0,1,2,3,4,10,100].map(f=>itemSourceFrame('weapon',f/24));
  const parentFrames=sourceFrames.map(f=>playbackFrame('weapon',doc,1,f));
  const heldAge=childAge(doc.defs.get(1),effect,3,100,null,timelineHoldMode('weapon',doc,1));
  doc.frameStops.clear();
  const looping=itemTimelineStats(doc,1,'weapon');
  doc.clickTimelines.set(1,[0,3]);doc.frameStops.set(1,[0,3]);
  return {info,sourceFrames,parentFrames,heldAge,looping,clickFrame:playbackFrame('weapon',doc,1,100),clickMode:timelineHoldMode('weapon',doc,1)};
 })()`,context);
 assert.equal(result.info.animated,true);assert.equal(result.info.period,0);
 assert.deepEqual(Array.from(result.sourceFrames),[0,1,2,3,4,10,100]);
 assert.deepEqual(Array.from(result.parentFrames),[0,1,2,3,3,3,3]);
 assert.equal(result.heldAge,98);
 assert.equal(result.looping.period,30);
 assert.equal(result.clickFrame,0);assert.equal(result.clickMode,true);
});

test('random-select-and-stop handlers are held variants, not two-frame loops',async()=>{
 const context=vm.createContext({window:null,document:{getElementById:()=>({})},Uint8Array,DataView});context.window=context;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),context);
 const result=vm.runInContext(`(()=>{
  // Synthetic literal AVM2 instructions and names, not a game asset.
  const names=['','gotoAndStop','Math','random','totalFrames','round','gotoAndPlay'];
  const program=Uint8Array.from([0xd0,0x30,0x5d,1,0x60,2,0x60,2,0x46,3,0,0xd0,0x66,4,0x93,0xa2,0x24,1,0xa0,0x46,5,1,0x4f,1,1,0x47]);
  const changed=program.slice();changed[22]=6;
  const accepted=firstFrameRandomVariant(program,names);
  const rejected=!firstFrameRandomVariant(changed,names)&&!firstFrameRandomVariant(program.slice(0,-1),names);
  const variantDoc={fps:24,defs:new Map([[1,{type:'sprite',frames:[[],[]]}]]),frameStops:new Map([[1,[0]]])};
  const stopped=itemTimelineStats(variantDoc,1,'frontshoulder');
  const stable=[0,1,100].every(f=>playbackFrame('frontshoulder',variantDoc,1,f)===0);
  return {accepted,rejected,stable,animated:stopped.animated};
 })()`,context);
 assert.equal(result.accepted,true);assert.equal(result.rejected,true);
 assert.equal(result.stable,true);assert.equal(result.animated,false);
});

test('nested equipment runs on the host stage clock and chooses labelled movement',async()=>{
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})}});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 const result=vm.runInContext(`(()=>{
  const shape={type:'shape',fills:[{}],lines:[]};
  const sprite={type:'sprite',frames:Array.from({length:40},()=>[{id:2}]),labels:{Idle:0,Move:20}};
  const doc={fps:12,name:'Cape.swf',symbols:new Map([['Cape',1]]),defs:new Map([[1,sprite],[2,shape]])};
  assets.cape=doc;rig={fps:24};clip={name:'Idle'};const initial=itemTimelineStats(doc,1,'cape');itemStates.cape=initial;
  const atHalfSecond=itemSourceFrame('cape',.5);clip={name:'Walk'};
  return {fps:initial.fps,atHalfSecond,window:playbackWindow('cape',doc,1)?.name,moveFrame:playbackFrame('cape',doc,1,3)};
 })()`,ctx);
 assert.equal(result.fps,24);assert.equal(result.atHalfSecond,12);assert.equal(result.window,'Move');assert.equal(result.moveFrame,23);
});

test('a single-frame backdrop wrapper plays the nested timeline at its own frame rate',async()=>{
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})}});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 const result=vm.runInContext(`(()=>{
  const doc={fps:12,defs:new Map([[0,{type:'sprite',frames:[[{id:1,depth:1,birth:0}]]}],[1,{type:'sprite',frames:Array.from({length:197},()=>[])}]])};
  assets.background=doc;rig={fps:24};itemStates.background=itemTimelineStats(doc,0,'background');
  return {info:itemStates.background,frame:itemSourceFrame('background',.5)};
 })()`,ctx);
 assert.equal(result.info.animated,true);assert.equal(result.info.period,197);assert.equal(result.info.fps,12);assert.equal(result.frame,6);
});

test('jump uses the cape’s upright section, not the walking artwork',async()=>{
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})}});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 const result=vm.runInContext(`(()=>{
  const sprite={type:'sprite',frames:Array.from({length:37},()=>[{id:2}]),labels:{Idle:0,Move:8}};
  const doc={name:'ExampleCape.swf',symbols:new Map([['ExampleCape',1]]),fps:24,defs:new Map([[1,sprite],[2,{type:'shape',fills:[{}],lines:[]}]])};
  assets.cape=doc;rig={fps:24};clip={name:'Jump'};
  const jump=[capeSection(doc,1)?.name,playbackFrame('cape',doc,1,12)];
  clip={name:'Walk'};const walk=[capeSection(doc,1)?.name,playbackFrame('cape',doc,1,12)];
  clip={name:'Fight'};const fight=capeSection(doc,1)?.name;
  sprite.labels.Jump=24;clip={name:'Jump'};const explicit=[capeSection(doc,1)?.name,playbackFrame('cape',doc,1,12)];
  return {jump,walk,fight,explicit,petAction:equipmentAction('pet','Jump')[0]};
 })()`,ctx);
 assert.deepEqual(Array.from(result.jump),['Idle',4]);
 assert.deepEqual(Array.from(result.walk),['Move',20]);
 assert.equal(result.fight,'Idle');
 assert.deepEqual(Array.from(result.explicit),['Jump',36]);
 assert.equal(result.petAction,'walk');
});

test('armour locomotion and Zorbo idle and walk loops stay within their section',async()=>{
 const c=vm.createContext({document:{getElementById:()=>({})}});c.window=c;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),c);
 const values=vm.runInContext(`(()=>{
 const sprite=(n,labels)=>({type:'sprite',frames:Array.from({length:n},()=>[]),labels});
 const armor=assets.armor={defs:new Map([[1,sprite(40,{Idleing:2,Walking:27})]])};
 const pet=assets.pet={name:'ZorboPet.swf',symbols:new Map([['ZorboPet',52]]),defs:new Map([[52,sprite(25,{Ready:0,Idle:7,Walk:16})],[46,sprite(776,{Idle:0,Idle1:68,Idle2:111,Idle3:156,Dance1:200})]]),frameStops:new Map([[52,[7,24]]])};
 clip={name:'Idle'};const result=[playbackFrame('robe',armor,1,25),playbackFrame('pet',pet,46,199),playbackFrame('pet',pet,46,200)];
 clip={name:'Walk'};return [...result,playbackFrame('robe',armor,1,13),playbackFrame('pet',pet,52,8)];
 })()`,c);
 assert.deepEqual(Array.from(values),[2,199,0,27,16]);
});
