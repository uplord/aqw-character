import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

async function setup(){
 const created=[],ops=[];
 class Path2D{constructor(d){this.d=d}addPath(p,m){ops.push(['addPath',p.d,m])}}
 class DOMMatrix{constructor(m){this.m=m}inverse(){return this}}
 function createCanvas(){
  const ctx={globalAlpha:1,globalCompositeOperation:'source-over',setTransform(...m){ops.push(['setTransform',...m])},transform(...m){ops.push(['transform',...m])},
   save(){},restore(){},translate(){},rotate(){},scale(){},clearRect(){},fillRect(){},clip(){ops.push(['clip'])},fill(p){ops.push(['fill',p.d,this.fillStyle])},stroke(p){ops.push(['stroke',p.d,this.strokeStyle,this.lineWidth])},
   drawImage(...args){ops.push(['drawImage',args.length])},createLinearGradient(){return {addColorStop(){}}},createRadialGradient(){return {addColorStop(){}}}};
  const surface={width:1,height:1,getContext:()=>ctx,setAttribute(){}};created.push(surface);return surface;
 }
 const stage={replaceChildren(...children){this.children=children}};
 const ctx=vm.createContext({window:null,document:{getElementById:()=>stage,createElement:createCanvas},Path2D,DOMMatrix,createCanvas,stage,ops,created});
 ctx.window=ctx;
 for(const file of ['renderer.js','canvas-preview.js'])vm.runInContext(await fs.readFile(new URL('../public/'+file,import.meta.url),'utf8'),ctx);
 vm.runInContext(`(()=>{
  const shape={id:1,type:'shape',bounds:[-50,50,-100,100],fills:[{style:{t:0,color:[200,100,50,255]},path:{d:'M-50 -100 L50 -100 L50 100 Z'}}],lines:[{style:{color:[0,0,0,255],width:40},path:{d:'M-50 0 L50 0'}}]};
  const placement={id:1,depth:1,matrix:ID,cx:CX,birth:0},same=[placement],different=[{...placement,matrix:[1,0,0,1,50,0]}];
  const armor={name:'Example.swf',gender:'M',symbols:new Map([['ExampleMChest',2]]),defs:new Map([[1,shape],[2,{id:2,type:'sprite',frames:[same,same,different],labels:{}}]])};
  const body={name:'Body.swf',defs:new Map(),symbols:new Map()};
  original={body};assets={body,armor};visibility={armor:true,head:true,hair:false,weapon:false,cape:false,pet:false,misc:false};state.background='transparent';
  rig={fps:24,frames:Array.from({length:3},(_,i)=>[{name:'chest',matrix:[1,0,0,1,i*20,0],depth:1,opacity:1}]),clips:[{name:'Idle',start:0,end:3}]};clip=rig.clips[0];
  prepareItems();
 })()`,ctx);
 return ctx;
}

test('canvas composes native paths, skips identical visual frames, and keeps bitmap payload bounded',async()=>{
 const c=await setup();
 const result=await vm.runInContext(`(async()=>{
  const commits=[],errors=[];let decoded=0;
  const p=new CanvasCharacterPreview(stage,{createCanvas,width:440,height:280,decode:async()=>{decoded++},onCommit:(f,t)=>commits.push([f,t]),onError:e=>errors.push(e.message)});
  p.request(0,0,'initial');await p.whenIdle();const first=p.stats.built;
  p.request(1,1/24);await p.whenIdle();const second=p.stats.built;
  p.request(2,2/24);await p.whenIdle();const third=p.stats.built;
  p.request(0,3/24);await p.whenIdle();const fourth=p.stats.built;
  const size=[...p.layers.values()].reduce((n,l)=>n+l.bytes,0),total=Object.keys(PARTS).concat(ITEM_SLOTS,['background','$shadow']).reduce((n,s)=>n+canvasPixelBudget(s)*4,0);
  const native=p.stats.native;const released=p.surface;p.dispose();
  return {first,second,third,fourth,size,total,native,decoded,commits,errors,released:released.width===0&&p.layers.size===0&&p.history.size===0,hasStroke:ops.some(x=>x[0]==='stroke'),canvasCount:stage.children.length};
 })()`,c);
 assert.deepEqual([result.first,result.second,result.third,result.fourth],[1,1,2,2]);
 assert.equal(result.native,2);assert.equal(result.decoded,0);assert.equal(result.errors.length,0);
 assert.equal(result.released,true);assert.equal(result.hasStroke,true);assert.equal(result.canvasCount,1);
 assert.ok(result.size<=128*1024*1024);assert.ok(result.total<=128*1024*1024);
 assert.deepEqual(JSON.parse(JSON.stringify(result.commits.map(x=>x[0]))),[0,1,2,0]);
});

test('filtered layers use SVG raster fallback; slow decoding coalesces queued poses and pause keeps committed pose',async()=>{
 const c=await setup();
 const result=await vm.runInContext(`(async()=>{
  const root=assets.armor.defs.get(2);
  root.frames=root.frames.map((list,i)=>list.map(p=>({...p,matrix:[1,0,0,1,i*10,0],filters:[{type:'glow',x:10,y:8,passes:1,power:1,color:[255,0,0,255]}]})));
  const gates=[],commits=[],decoded=[];
  const p=new CanvasCharacterPreview(stage,{createCanvas,width:440,height:280,onCommit:f=>commits.push(f),decode:(svg,surface)=>{decoded.push(svg);return new Promise(resolve=>gates.push(resolve))}});
  p.request(0,0,'initial');await Promise.resolve();
  p.request(1,1/24);p.request(2,2/24);await Promise.resolve();
  const first=commits.length===0&&gates.length===1;
  gates.shift()();while(gates.length===0)await Promise.resolve();gates.shift()();await p.whenIdle();
  p.request(1,1/24);while(gates.length===0)await Promise.resolve();
  p.pause();gates.shift()();await p.whenIdle();
  const current=p.committed.frame;const fallback=decoded.every(svg=>svg.includes('<feGaussianBlur')&&svg.includes('viewBox='));
  p.dispose();return {first,commits,current,fallback,historyBytes:p.historyBytes,disposed:p.disposed};
 })()`,c);
 assert.equal(result.first,true);assert.deepEqual(Array.from(result.commits),[0,2]);assert.equal(result.current,2);
 assert.equal(result.fallback,true);assert.equal(result.historyBytes,0);assert.equal(result.disposed,true);
});

test('filter extent expands the layer raster; oversized effect rasters respect their pixel budget',async()=>{
 const c=await setup();
 const result=vm.runInContext(`(()=>{
  const b=canvasExpandFilters([-50,50,-20,20],[{type:'glow',x:100,y:40,passes:2}],.2);
  const [w,h]=canvasRasterSize(b,.5,200000);
  return {b,w,h};
 })()`,c);
 assert.ok(result.b[0]<-50&&result.b[1]>50&&result.b[2]<-20);
 assert.ok(result.w*result.h<=200000);assert.ok(result.w<=2048&&result.h<=2048);
});

test('failed native paths rasterize the affected layer without changing the stage element',async()=>{
 const c=await setup();
 const result=await vm.runInContext(`(async()=>{
  canvasDrawNative=()=>{throw Error('Path2D not supported by this browser')};
  const decoded=[],errors=[],commits=[];
  const p=new CanvasCharacterPreview(stage,{createCanvas,width:440,height:280,decode:async svg=>decoded.push(svg),onError:e=>errors.push(e.message),onCommit:f=>commits.push(f)});
  p.request(0,0,'initial');await p.whenIdle();
  const result={decoded:decoded.length,errors,commits,compatibility:p.compatibility,stageCanvas:stage.children[0]===p.surface,canvasId:p.surface.id};
  p.dispose();return result;
 })()`,c);
 assert.equal(result.decoded,1);assert.equal(result.errors.length,0);assert.equal(result.compatibility,false);
 assert.equal(result.stageCanvas,true);assert.equal(result.canvasId,'character-canvas');assert.deepEqual(Array.from(result.commits),[0]);
});

test('failed layer decoding switches to whole-frame canvas compatibility, never a live SVG',async()=>{
 const c=await setup();
 const result=await vm.runInContext(`(async()=>{
  canvasDrawNative=()=>{throw Error('unsupported path')};
  const decoded=[],errors=[],commits=[],fallback=[];
  createAnimatedScene=(w,h)=>'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 11000 7000"><g data-frame="'+relativeFrame+'"/></svg>';
  const p=new CanvasCharacterPreview(stage,{createCanvas,width:440,height:280,
   decode:async svg=>{decoded.push(svg);if(decoded.length===1)throw Error('bad layer')},
   onError:e=>errors.push(e.message),onCompatibility:e=>fallback.push(e.message),onCommit:f=>commits.push(f)});
  const surface=p.surface;p.request(1,1/24,'initial');await p.whenIdle();
  p.request(2,2/24);await p.whenIdle();
  const result={decoded,errors,commits,fallback,compatibility:p.compatibility,stageCanvas:stage.children.length===1&&stage.children[0]===surface,clock:p.committed.frame,cacheSize:p.layers.size,drawCalls:ops.filter(x=>x[0]==='drawImage').length};
  p.dispose();return result;
 })()`,c);
 assert.deepEqual(Array.from(result.fallback),['bad layer']);assert.equal(result.errors.length,0);
 assert.equal(result.compatibility,true);assert.equal(result.stageCanvas,true);assert.equal(result.cacheSize,0);
 assert.deepEqual(Array.from(result.commits),[1,2]);assert.equal(result.clock,2);assert.equal(result.drawCalls,2);
 assert.match(result.decoded[1],/width="440" height="280".*data-frame="1"/);assert.match(result.decoded[2],/data-frame="2"/);
});

test('the only production preview is the fixed high-resolution 2x canvas with native artwork rasters',async()=>{
 const c=await setup();
 const result=await vm.runInContext(`(async()=>{
  const p=new CanvasCharacterPreview(stage,{createCanvas,decode:async()=>{}});
  p.request(0,0,'initial');await p.whenIdle();
  const layer=p.layers.get('chest'),bounds=layer.bounds;
  const scale=p.surface.width/CANVAS_STAGE_W*canvasQualityScale('chest')*nominalStrokeScale('chest');
  const result={surface:[p.surface.width,p.surface.height],art:[layer.surface.width,layer.surface.height],expected:canvasRasterSize(bounds,scale,canvasPixelBudget('chest')),native:p.stats.native,
   budget:Object.keys(PARTS).concat(ITEM_SLOTS,['background','$shadow']).reduce((n,s)=>n+canvasPixelBudget(s)*4,0),
   backdrop:canvasRasterSize([0,11000,0,7000],p.surface.width/11000,canvasPixelBudget('background'))};
  p.dispose();return result;
 })()`,c);
 assert.deepEqual(Array.from(result.surface),[2640,1680]);
 assert.deepEqual(Array.from(result.art),Array.from(result.expected));assert.equal(result.native,1);
 assert.deepEqual(Array.from(result.backdrop),[2640,1680]);assert.ok(result.budget<=128*1024*1024);
});

test('Warlock cyan underpaint recedes while gold and black stay intact',async()=>{
 const c=await setup();
 const result=vm.runInContext(`(()=>{
 const pixels=new Uint8ClampedArray([0,58,71,255,255,207,92,255,0,0,0,255,68,217,226,255]);
 warlockHighlights(pixels,[255,205,90]);
 return [matrixWarlock({displayName:"Forsaken Warlock of the M4tr1x"}),...pixels];
 })()`,c);
 assert.deepEqual(Array.from(result).slice(0,13),[true,0,0,0,255,255,207,92,255,0,0,0,255]);
 assert.ok(result[13]>result[14]&&result[14]>result[15]);
});

test('working layer and history budgets stay bounded at double resolution',async()=>{
 const c=await setup();
 const result=vm.runInContext(`(()=>{
  const bytes=[...Object.keys(PARTS),...ITEM_SLOTS,'background','$shadow'].reduce((sum,s)=>sum+4*canvasPixelBudget(s),0);
  const normal=canvasQualityScale('chest'); state.zoom=1.8;
  return [bytes,CANVAS_HISTORY_BYTES,normal,canvasQualityScale('chest')];
 })()`,c);
 assert.ok(result[0]<=48*1024*1024);
 assert.deepEqual(Array.from(result).slice(1),[2*1024*1024,1,2]);
});
