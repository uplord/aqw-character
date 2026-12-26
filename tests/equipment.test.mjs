import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function context(){
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})}});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 return ctx;
}
test('revision-suffixed files resolve the exported root and namespaced back hair',async()=>{
 const ctx=await context();
 const result=vm.runInContext(`(()=>{
  const shape={type:'shape',fills:[{style:{t:0,color:[2,10,30,190]},path:{d:'M0 0 L20 0 L20 20 Z'}}],lines:[]};
  const doc={name:'PixelCaper1.swf',symbolLink:'PixelCaper1',symbols:new Map([['PixelCape',3],['assets.PixelCape_back_hair',4]]),defs:new Map([[1,shape],[3,{type:'sprite',frames:[[{id:1}]]}],[4,{type:'sprite',frames:[[{id:1}]]}]])};
  return {root:entry(doc),backHair:backHairID(doc)};
 })()`,ctx);
 assert.equal(result.root,3);assert.equal(result.backHair,4);
});
test('static source shapes are reused but blend-dependent parents remain dynamic',async()=>{
 const ctx=await context();
 const result=vm.runInContext(`(()=>{
  const shape={type:'shape',fills:[{style:{t:0,color:[5,102,199,191]},path:{d:'M0 0 L20 0 L20 20 Z'}}],lines:[]};
  const doc={defs:new Map([[1,shape],[2,{type:'sprite',frames:[[{id:1,depth:1,matrix:ID}]]}],[3,{type:'sprite',frames:[[{id:1,depth:1,matrix:ID,blend:8}]]}]])};
  const bank={epoch:9,paths:new Map(),art:new WeakMap(),serial:0,pending:[],sharedPending:[],sharedBytes:0,staticCount:0};
  const r=new SVGRenderer('test-'),options={geometryBank:bank};
  const first=r.symbol(doc,2,0,CX,options),second=r.symbol(doc,2,27,CX,options);
  return {first,second,baked:bank.sharedPending.join(''),count:bank.staticCount,blendReusable:reusableArtwork(doc,3)};
 })()`,ctx);
 assert.equal(result.first,result.second);assert.match(result.first,/<use href="#source-art-/);assert.match(result.baked,/rgb\(5,102,199\)/);assert.match(result.baked,/0\.749/);assert.equal(result.count,2);assert.equal(result.blendReusable,false);
});

test('overlay-only cape lifts blending to the scene backdrop, without modifying its source colour',async()=>{
 const ctx=await context();
 const result=vm.runInContext(`(()=>{
  const shape={type:'shape',fills:[{style:{t:0,color:[255,255,255,204]},path:{d:'M0 0 L20 0 L20 20 Z'}}],lines:[]};
  assets.cape={name:'ExampleCape.swf',symbols:new Map([['ExampleCape',2]]),defs:new Map([[1,shape],[2,{type:'sprite',frames:[[{id:1,depth:1,matrix:ID,blend:13}]]}]])};
  const r=new SVGRenderer('test-'),pure=capeBackdropBlend(),art=r.symbol(assets.cape,2,0,CX,{liftBlend:13});
  const ordinary={...assets.cape,defs:new Map([[1,shape],[2,{type:'sprite',frames:[[{id:1,depth:1,matrix:ID}]]}]])};assets.cape=ordinary;
  return {pure,art,ordinary:capeBackdropBlend()};
 })()`,ctx);
 assert.equal(result.pure,true);assert.equal(result.ordinary,false);assert.match(result.art,/fill="rgb\(255,255,255\)" fill-opacity="0.8"/);assert.doesNotMatch(result.art,/mix-blend-mode/);
});
