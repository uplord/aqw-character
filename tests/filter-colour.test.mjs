import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

test('fixed RGB placement tint applies to the complete glow after the filter, not to the player palette',async()=>{
 const context=vm.createContext({window:null,document:{getElementById:()=>({})}});context.window=context;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),context);
 const result=vm.runInContext(`(()=>{
  const shape={id:1,type:'shape',fills:[{style:{t:0,color:[255,255,255,255]},path:{d:'M0 0 L20 0 L20 20 L0 20 Z'}}],lines:[]};
  const glow={type:'glow',color:[255,0,0,255],x:5,y:5,power:2,inner:false,knockout:false};
  const doc={defs:new Map([[1,shape],[2,{id:2,type:'sprite',frames:[[{id:1,depth:1,matrix:ID,filters:[glow],cx:{m:[0,0,0,1],a:[0,219,254,0]}}]]}]]),ccRegions:new Map(),clickButtons:new Set()};
  function render(){const r=new SVGRenderer('test-');const art=r.symbol(doc,2,0,CX,{regionColor:declaredRegionColor});return {art,filters:r.defs.join('')}}
  state.accessory='#ff6600';const first=render();
  state.accessory='#ff00ff';state.eyes='#00ff00';const second=render();
  doc.defs.get(2).frames[0][0].cx=CX;const neutral=render();
  // Explicit CC still resolves independently, while a fixed colour does not.
  doc.ccRegions.set(1,{channel:'accessory',shade:'none'});
  const custom=render();
  return {first,second,neutral,custom};
 })()`,context);
 assert.equal(result.first.art,result.second.art);assert.equal(result.first.filters,result.second.filters);
 assert.match(result.first.art,/fill="rgb\(255,255,255\)"/);
 assert.match(result.first.filters,/<feFlood flood-color="rgb\(255,0,0\)"/);
 const values=result.first.filters.match(/<feColorMatrix in="f1" type="matrix" values="([^"]+)"/)[1].split(' ').map(Number);
 assert.deepEqual(values,[0,0,0,0,0,0,0,0,0,219/255,0,0,0,0,254/255,0,0,0,1,0]);
 assert.doesNotMatch(result.neutral.filters,/<feColorMatrix/);
 assert.match(result.custom.art,/fill="rgb\(255,0,255\)"/);
 const html=await fs.readFile(new URL('../public/index.html',import.meta.url),'utf8');
 assert.doesNotMatch(html,/misc-tint/);
});

test('additive effects use plus-lighter and nested blur compensates for placement scale and passes',async()=>{
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})}});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 const result=vm.runInContext(`(()=>{
  const d={defs:new Map([[1,{type:'shape',fills:[{style:{t:0,color:[255,200,0,255]},path:{d:'M0 0 L20 0 L20 20 Z'}}],lines:[]}],[2,{type:'sprite',frames:[[{id:1,depth:1,matrix:[.25,0,0,.25,0,0],blend:8,filters:[{type:'blur',x:0,y:12,passes:3}]}]]}]])};
  const r=new SVGRenderer('test-');const art=r.symbol(d,2,0);return {art,defs:r.defs.join('')};
 })()`,ctx);
 assert.match(result.art,/mix-blend-mode:plus-lighter/);
 assert.ok(Number(result.defs.match(/stdDeviation="0 ([^"]+)"/)[1])>450);
});

test('strong glow expands the filter region and preserves its RGB and strength',async()=>{
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})}});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 const result=vm.runInContext(`(()=>{const r=new SVGRenderer('test-');r.filterMarkup([{type:'glow',x:20,y:5,passes:2,color:[0,150,255,128],power:3}],null,.5,[0,4,0,100]);return r.defs.join('')})()`,ctx);
 assert.match(result,/filterUnits="userSpaceOnUse"/);
 assert.match(result,/feFuncA type="linear" slope="3"/);
 assert.match(result,/flood-color="rgb\(0,150,255\)"/);
 assert.ok(Number(result.match(/width="([^"]+)"/)[1])>100);
});

test('masked overlay composites with the underlying artwork rather than an isolated transparent group',async()=>{
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})}});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 const result=vm.runInContext(`(()=>{
  const shape={type:'shape',fills:[{style:{t:0,color:[255,255,255,255]},path:{d:'M0 0 L20 0 L20 20 Z'}}],lines:[]};
  const d={defs:new Map([[1,shape],[2,{type:'sprite',frames:[[{id:1,depth:1,clip:3,matrix:ID},{id:1,depth:2,matrix:ID,blend:13}]]}]])};
  const r=new SVGRenderer('test-');return r.symbol(d,2,0)
 })()`,ctx);
 assert.match(result,/<g clip-path="url\(#test-m1\)" style="mix-blend-mode:overlay"><g transform=/);
});
