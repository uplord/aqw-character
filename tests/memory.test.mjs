import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {createAssetCache} from '../server.mjs';

async function renderer(){
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})},Blob,Response,DecompressionStream,CompressionStream,TextDecoder,Uint8Array,Uint32Array,ArrayBuffer,DataView});
 ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 return ctx;
}

test('frame cache enforces one shared byte-equivalent and entry budget, and releases old scenes',async()=>{
 const ctx=await renderer();
 const result=vm.runInContext(`(()=>{
  const a='a'.repeat(900000),b='b'.repeat(900000),c='c'.repeat(900000);
  rememberArtwork('head','a',a);rememberArtwork('cape','b',b);cachedArtwork('head','a');rememberArtwork('pet','c',c);
  const lru=cachedArtwork('cape','b')===undefined&&cachedArtwork('head','a')===a&&cachedArtwork('pet','c')===c;
  rememberArtwork('misc','huge','x'.repeat(FRAME_CACHE_CHARS+1));
  const bounded=frameCacheChars<=FRAME_CACHE_CHARS&&cachedArtwork('misc','huge')===undefined;
  resetItemCache();for(let i=0;i<100;i++)rememberArtwork('cape','key'+i,'small');
  const entries=frameCacheOrder.size;
  assets={armor:{}};original={body:{}};rig={};clip={};geometryBank={};clickStates.set('pet',[]);releasePreview();
  return {lru,bounded,entries,released:!Object.keys(assets).length&&!Object.keys(original).length&&rig===null&&clip===null&&geometryBank===null&&frameCacheChars===0&&frameCacheOrder.size===0&&clickStates.size===0};
 })()`,ctx);
 assert.equal(result.lru,true);assert.equal(result.bounded,true);assert.equal(result.entries,48);assert.equal(result.released,true);
});

test('static fill-only artwork is reused at different placement scales without changing outline widths',async()=>{
 const ctx=await renderer();
 const result=vm.runInContext(`(()=>{
  const fillStyle={t:0,color:[30,50,100,255]},path={d:'M0 0 L100 0 L100 100 Z'};
  const doc={defs:new Map([[1,{type:'shape',id:1,fills:[{style:fillStyle,path}],lines:[]}],[2,{type:'shape',id:2,fills:[],lines:[{style:{width:0,color:[0,0,0,255]},path}]}]])};
  const bank={epoch:1,paths:new Map(),art:new WeakMap(),serial:0,pending:[],sharedPending:[],sharedBytes:0,staticCount:0};
  const r=new SVGRenderer('test-'),opt={geometryBank:bank,strokeScale:1};
  const a=r.symbol(doc,1,0,CX,opt),b=r.symbol(doc,1,0,CX,{...opt,strokeScale:2});
  const c=r.symbol(doc,2,0,CX,opt),d=r.symbol(doc,2,0,CX,{...opt,strokeScale:2});
  return {sameFill:a===b,differentHairlines:c!==d,markup:bank.sharedPending.join('')};
 })()`,ctx);
 assert.equal(result.sameFill,true);assert.equal(result.differentHairlines,true);
 assert.match(result.markup,/stroke-width="20"/);assert.match(result.markup,/stroke-width="10"/);
});

test('raw SWF cache enforces LRU, TTL, total bytes, and disabled cache',()=>{
 let now=0;
 const cache=createAssetCache(12,4,()=>now);
 cache.set('a',Buffer.alloc(5),100);cache.set('b',Buffer.alloc(5),100);
 cache.get('a');cache.set('c',Buffer.alloc(6),100);
 assert.equal(cache.get('b'),undefined);assert.equal(cache.bytes,11);assert.equal(cache.size,2);
 cache.set('big',Buffer.alloc(13),100);assert.equal(cache.get('big'),undefined);assert.equal(cache.bytes,11);
 cache.set('a',Buffer.alloc(1),100);assert.equal(cache.bytes,7);
 now=100;cache.prune();assert.equal(cache.size,0);assert.equal(cache.bytes,0);
 const off=createAssetCache(0);off.set('x',Buffer.alloc(1),100);assert.equal(off.get('x'),undefined);
});

