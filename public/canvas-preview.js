/* Canvas 2D character compositor. Original vectors remain the source of truth.
   Flat-colour layers use Path2D; effects-heavy layers use self-contained SVG
   rasters. No SVG display tree or bank of animation frames is mounted. */
const CANVAS_PREVIEW_W=2640,CANVAS_PREVIEW_H=1680;
const CANVAS_LAYER_BYTES=48*1024*1024,CANVAS_HISTORY_BYTES=2*1024*1024,CANVAS_HISTORY_ENTRIES=10;
const CANVAS_STAGE_W=11000,CANVAS_STAGE_H=7000;

function canvasLayerOptions(slot){
 if(slot==='background'){
  const m=assets.background?.backgroundMatrix||ID;
  return {localTime:true,strokeScale:Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2]))||1,symbolFrame:(d,i,f)=>playbackFrame(slot,d,i,f),heldTimeline:(d,i)=>timelineHoldMode(slot,d,i)};
 }
 return {...makeOptions(),geometryBank:null,frame:undefined,localTime:true,strokeScale:nominalStrokeScale(slot),timelineWindow:(d,i)=>playbackWindow(slot,d,i),heldTimeline:(d,i)=>timelineHoldMode(slot,d,i),symbolFrame:(d,i,f)=>playbackFrame(slot,d,i,f),...(slot==='cape'&&capeBackdropBlend()?{liftBlend:13}:slot==='cape'&&additiveCape()?{liftBlend:8}:{})};
}
function canvasSlotHasArt(slot){
 if(slot==='head'&&!showHeadArt())return false;
 const {doc,id}=partAsset(slot);
 return !!doc&&id!==undefined;
}
function canvasNativeFill(style){
 if(Array.isArray(style.color))return true;
 // Gradients are evaluated in their own source coordinate system. Repeat,
 // reflection, linear-RGB interpolation and gradient strokes stay in SVG.
 return [16,18,19].includes(style.t)&&!style.spread&&!style.interpolation&&typeof DOMMatrix!=='undefined'&&typeof Path2D.prototype.addPath==='function'&&style.mat?.length===6&&Math.abs(style.mat[0]*style.mat[3]-style.mat[1]*style.mat[2])>1e-10;
}
// SVG masks made from a single filled outline translate exactly to a
// Canvas clip path. More complex union masks retain the SVG fallback.
function canvasMaskEligible(doc,id,seen=new Set()){
 if(typeof DOMMatrix==='undefined'||typeof Path2D.prototype.addPath!=='function')return false;
 const d=doc.defs.get(id);if(!d||seen.has(d))return false;
 if(d.type==='shape')return d.fills.length===1;
 if(d.type!=='sprite')return false;
 seen.add(d);
 const ok=d.frames.every(f=>{const items=f.filter(p=>p.visible!==false&&!p.clip&&!doc.clickButtons?.has(p.id));return items.length===1&&canvasMaskEligible(doc,items[0].id,seen)});
 seen.delete(d);return ok;
}
function matrixWarlock(doc){
 return /forsakenwarlockofthem(?:4|a)tr(?:1|i)x|alvaro(?:balck|black)caster(?:armor)?bf26/i.test(
  [doc?.displayName,doc?.symbolLink,doc?.name].join(' ').replace(/[^a-z0-9]/gi,''));
}
// This set leaves a teal underpaint beneath its recoloured highlights.
// Remove only the cyan component, preserving neutral lines and warm detail.
function warlockHighlights(data,accent){
 const [ar,ag,ab]=accent;
 if(Math.min(ag,ab)>ar)return;
 for(let i=0;i<data.length;i+=4){
  const r=data[i],g=data[i+1],b=data[i+2],cyan=Math.min(g,b)-r;
  if(!data[i+3]||cyan<5||Math.abs(g-b)>cyan*.8)continue;
  const light=Math.max(0,Math.min(1,(Math.max(g,b)-90)/150));
  const amount=cyan*light/255;
  data[i]=r+ar*amount;data[i+1]=r+ag*amount;data[i+2]=r+ab*amount;
 }
}
function frostFill(doc,style){
 // These zero-area gradients have no invertible coordinate space.
 if(frostArmor(doc)&&style.mat?.slice(0,4).every(v=>v===0)&&style.stops?.length)return {color:style.stops[0][1]};
 return style;
}
function frostArmor(doc){return !!doc?.symbols?.has('DarkFrostBornDLMChest')}
const frostBlends={3:'multiply',4:'screen',8:'lighter',13:'overlay'};
function canvasNativeEligible(doc,id,memo=new WeakMap(),visiting=new Set()){
 if(typeof Path2D==='undefined'||!doc)return false;
 let map=memo.get(doc);if(!map){map=new Map();memo.set(doc,map)}
 if(map.has(id))return map.get(id);
 const d=doc.defs.get(id);if(!d)return true;
 if(visiting.has(d))return false;
 visiting.add(d);let ok=false;
 if(d.type==='shape'){
  // A conservative fast path. Gradients, bitmap fills, masks and filters
  // retain their existing vector semantics through the layer SVG rasterizer.
  ok=d.fills.every(({style})=>canvasNativeFill(frostFill(doc,style)))&&d.lines.every(({style})=>Array.isArray((style.fill||style).color));
 }else if(d.type==='sprite'){
  ok=d.frames.every(frame=>frame.every(p=>p.visible===false||doc.clickButtons?.has(p.id)||(
   (p.clip?(frostArmor(doc)||canvasMaskEligible(doc,p.id)):!p.filters?.length&&(!p.blend||p.blend===1||frostArmor(doc)&&frostBlends[p.blend])&&
   (frostArmor(doc)||doc.symbols?.has('Orc7MHair')||!(p.cx?.a?.[3]===0&&p.cx?.m?.[3]>=0&&p.cx.m[3]<1))&&
   canvasNativeEligible(doc,p.id,memo,visiting)))));
 }
 visiting.delete(d);map.set(id,ok);return ok;
}
function canvasLocalFrame(def,doc,id,frame,opts){
 const selected=opts.symbolFrame?.(doc,id,frame)??frame;
 return (selected%def.frames.length+def.frames.length)%def.frames.length;
}
function canvasPlacementAge(def,p,doc,id,local,frame,opts){
 return opts.localTime?childAge(def,p,local,frame,opts.timelineWindow?.(doc,id),opts.heldTimeline?.(doc,id)):frame;
}
function canvasColor(raw,cx,doc,id,trail,opts){
 const source=opts.recolor?.(raw,doc,id,trail)||raw;
 const c=source.map((value,i)=>Math.round(clamp(value*cx.m[i]+cx.a[i])));
 return {css:'rgba('+c.slice(0,3).join(',')+','+c[3]/255+')',alpha:c[3]/255};
}
function canvasGradientFill(ctx,geometry,style,cx,doc,id,trail,opts){
 const mat=new DOMMatrix(style.mat),inverse=mat.inverse(),local=new Path2D();
 local.addPath(geometry,inverse);
 ctx.save();try{
  ctx.transform(...style.mat);
  const g=style.t===16?ctx.createLinearGradient(-16384,0,16384,0):ctx.createRadialGradient(clamp(style.focus||0,-.99,.99)*16384,0,0,0,0,16384);
  let records=style.stops;const terminal=records.filter(([p])=>p===1);
  if(terminal.length>=3&&terminal[0][1][3]===0&&terminal.at(-1)[1][3]===255)records=records.filter(([p])=>p!==1).concat([terminal[0]]);
  for(const [offset,color] of records)g.addColorStop(clamp(offset,0,1),canvasColor(color,cx,doc,id,trail,opts).css);
  ctx.fillStyle=g;ctx.fill(local,'nonzero');
 }finally{ctx.restore()}
}
function canvasMaskPath(doc,id,frame,matrix,opts,paths,level=0){
 if(level>40)return new Path2D();
 const d=doc.defs.get(id),result=new Path2D();if(!d)return result;
 if(d.type==='shape'){
  for(const {path} of d.fills){let p=paths.get(path);if(!p){p=new Path2D(path.d);paths.set(path,p)}result.addPath(p,new DOMMatrix(matrix))}
 }else{
  const local=canvasLocalFrame(d,doc,id,frame,opts);
  for(const p of d.frames[local]||[])if(p.visible!==false&&!p.clip&&!doc.clickButtons?.has(p.id)){
   const age=canvasPlacementAge(d,p,doc,id,local,frame,opts);
   result.addPath(canvasMaskPath(doc,p.id,age,composeMatrix(matrix,p.matrix||ID),opts,paths,level+1));
  }
 }
 return result;
}
function canvasDrawNative(ctx,doc,id,frame,cx,opts,paths,level=0,trail=[]){
 if(!doc||level>40)return;
 const d=doc.defs.get(id);if(!d)return;
 const tint=opts.regionColor?.(doc,id);
 if(tint)cx=combine(cx,{m:[0,0,0,1],a:[...tint,0]});
 if(d.type==='shape'){
  const pathFor=path=>{let p=paths.get(path);if(!p){p=new Path2D(path.d);paths.set(path,p)}return p};
  for(const fill of d.fills){
   const path=fill.path,style=frostFill(doc,fill.style);
   const geometry=pathFor(path);if(!style.color){canvasGradientFill(ctx,geometry,style,cx,doc,id,trail,opts);continue}
   const p=canvasColor(style.color,cx,doc,id,trail,opts);
   ctx.fillStyle=p.css;ctx.fill(geometry,'nonzero');
   if(opts.smoothSeams?.(doc,trail,style)&&p.alpha>.98){ctx.strokeStyle=p.css;ctx.lineWidth=5;ctx.lineJoin='round';ctx.stroke(geometry)}
  }
  for(const {style,path} of d.lines){
   const p=canvasColor((style.fill||style).color,cx,doc,id,trail,opts);
   ctx.strokeStyle=p.css;ctx.lineWidth=swfStrokeWidth(style,opts);
   ctx.lineCap=['round','butt','square'][style.cap]||'round';ctx.lineJoin=['round','bevel','miter'][style.join]||'round';ctx.miterLimit=style.miter||4;
   ctx.stroke(pathFor(path));
  }
  return;
 }
 const local=canvasLocalFrame(d,doc,id,frame,opts),list=opts.order?.(doc,id,d.frames[local],trail)??d.frames[local];let masks=[];
 for(const p of list||[]){
  if(p.visible===false||doc.clickButtons?.has(p.id)||(opts.shouldHide?opts.shouldHide(p,doc,id,trail):opts.hide?.has(p.name)))continue;
  const next=[...trail,p.name||''],rep=opts.replace?.(p,doc,id,level,next),childDoc=rep?.doc||doc,childId=rep?.id??p.id,m=rep?.matrix||p.matrix||ID;
  let placed=p.cx||CX;
  if(opts.regionColor?.(childDoc,childId))placed={m:[1,1,1,placed.m[3]],a:[0,0,0,placed.a[3]]};
  // Keep opacity-only containers transparent to nested overlay blending.
  const group=frostArmor(doc)&&!p.clip&&(frostBlends[p.blend]||masks.some(mask=>p.depth<=mask.end));
  const alpha=group&&placed.a[3]===0?placed.m[3]:1;
  if(alpha!==1)placed={m:[...placed.m.slice(0,3),1],a:placed.a};
  let color=combine(cx,placed);color=opts.color?.(color,p,doc,id,level,next,rep)||color;
  const age=canvasPlacementAge(d,p,doc,id,local,frame,opts),childFrame=opts.frame?.(childDoc,childId,age,p,doc,id)??age;
  masks=masks.filter(mask=>p.depth<=mask.end);
  if(p.clip&&frostArmor(doc)){masks.push({doc:childDoc,id:childId,frame:childFrame,m,end:p.clip});continue}
  if(p.clip){masks.push({path:canvasMaskPath(childDoc,childId,childFrame,m,opts,paths),end:p.clip});continue}
  const strokeScale=(opts.strokeScale||1)*Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2])||1);
  if(group){
   // Flatten each source group before applying its opacity and blend once.
   // Render masks separately so overlapping outlines form a union.
   const buffer=document.createElement('canvas');
   buffer.width=ctx.canvas.width;buffer.height=ctx.canvas.height;
   const base=ctx.getTransform();
   const setup=target=>target.setTransform(base.a,base.b,base.c,base.d,base.e,base.f);
   ctx.save();
   try{
    const g=buffer.getContext('2d');setup(g);g.transform(...m);
    canvasDrawNative(g,childDoc,childId,childFrame,color,{...opts,strokeScale},paths,level+1,next);
    g.setTransform(1,0,0,1,0,0);
    for(const mask of masks){
     const matte=document.createElement('canvas');matte.width=buffer.width;matte.height=buffer.height;
     try{
      const a=matte.getContext('2d');setup(a);
      const path=canvasMaskPath(mask.doc,mask.id,mask.frame,mask.m,opts,paths);
      a.fill(path,'nonzero');g.globalCompositeOperation='destination-in';g.drawImage(matte,0,0);
     }finally{matte.width=matte.height=0}
    }
    ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha*=alpha;
    ctx.globalCompositeOperation=frostBlends[p.blend]||'source-over';ctx.drawImage(buffer,0,0);
   }finally{ctx.restore();buffer.width=buffer.height=0}
   continue;
  }
  ctx.save();
  try{for(const mask of masks)ctx.clip(mask.path,'nonzero');ctx.transform(...m);canvasDrawNative(ctx,childDoc,childId,childFrame,color,{...opts,strokeScale},paths,level+1,next)}
  finally{ctx.restore()}
 }
}
// Measure the selected frame including the same blur/offset margins used by
// SVGRenderer. Cropping per-layer surfaces to these bounds saves substantial RAM.
function canvasExpandFilters(b,filters,strokeScale){
 if(!b||!filters?.length)return b;
 const scale=Math.max(.025,strokeScale||1);let x=0,y=0;
 for(const f of filters){
  if(!['blur','glow','shadow'].includes(f.type))continue;
  const sigma=v=>v?Math.min(12000,20*Math.sqrt(Math.max(1,f.passes||1)*Math.max(0,clamp(v,0,160)**2-1)/12)/scale):0;
  x+=4*sigma(f.x||0)+(f.type==='shadow'?Math.abs(Math.cos(f.angle)*f.distance*20/scale):0);
  y+=4*sigma(f.y||0)+(f.type==='shadow'?Math.abs(Math.sin(f.angle)*f.distance*20/scale):0);
 }
 return [b[0]-x-20,b[1]+x+20,b[2]-y-20,b[3]+y+20];
}
function canvasMeasureSymbol(doc,id,frame,opts,level=0,trail=[]){
 if(!doc||level>40)return null;
 const d=doc.defs.get(id);if(!d)return null;
 if(d.type==='shape'||d.type==='morph')return d.bounds;
 const local=canvasLocalFrame(d,doc,id,frame,opts),list=opts.order?.(doc,id,d.frames[local],trail)??d.frames[local];let result=null;
 for(const p of list||[]){
  if(p.visible===false||p.clip||doc.clickButtons?.has(p.id)||(opts.shouldHide?opts.shouldHide(p,doc,id,trail):opts.hide?.has(p.name)))continue;
  const next=[...trail,p.name||''],rep=opts.replace?.(p,doc,id,level,next),d2=rep?.doc||doc,i2=rep?.id??p.id,m=rep?.matrix||p.matrix||ID;
  const age=canvasPlacementAge(d,p,doc,id,local,frame,opts),f=opts.frame?.(d2,i2,age,p,doc,id)??age;
  const strokeScale=(opts.strokeScale||1)*Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2])||1);
  const b=canvasMeasureSymbol(d2,i2,f,{...opts,strokeScale},level+1,next);
  if(b)result=mergeBounds(result,affineBounds(canvasExpandFilters(b,p.filters,strokeScale),m));
 }
 return result;
}
function canvasPaddedBounds(b,scale=1){
 if(!b||!b.every(Number.isFinite))return null;
 const pad=Math.max(40,40/Math.max(.025,scale));
 return [b[0]-pad,b[1]+pad,b[2]-pad,b[3]+pad];
}
function canvasRasterSize(bounds,scale,maxPixels,maxSide=4096){
 const w=Math.max(1,bounds[1]-bounds[0]),h=Math.max(1,bounds[3]-bounds[2]);
 const s=Math.min(scale,Math.sqrt(maxPixels/(w*h)),maxSide/w,maxSide/h);
 return [Math.max(1,Math.floor(w*s)),Math.max(1,Math.floor(h*s))];
}
function canvasTransformPlayer(ctx){
 const s=CHARACTER_SCALE*state.zoom;ctx.translate(CHARACTER_ORIGIN_X+state.dx,CHARACTER_BASELINE_Y+state.dy);
 if(state.rotation){ctx.translate(0,-1450*s);ctx.rotate(state.rotation*Math.PI/180);ctx.translate(0,1450*s)}
 ctx.scale(state.flip?-s:s,s);
}
function canvasTransformPet(ctx){
 const zoom=state.petZoom??1,rotation=state.petRotation||0,flip=state.petFlip!==false;
 ctx.translate(PET_ORIGIN_X+state.petDx,PET_BASELINE_Y+state.petDy);
 if(zoom!==1||rotation||!flip){const [x,y]=petPivot();ctx.translate(x,y);ctx.rotate(rotation*Math.PI/180);ctx.scale(flip?zoom:-zoom,zoom);ctx.translate(-x,-y)}
 ctx.scale(-CHARACTER_SCALE,CHARACTER_SCALE);ctx.transform(...accessoryMatrix('pet'));
}
function canvasRequiredSlots(frame){
 const pose=poseItems(rig.frames[clip.start+frame]||[]);
 const slots=new Set();
 if(state.background==='asset'&&itemStates.background)slots.add('background');
 if(state.background!=='transparent'&&!visiblePart('misc')&&visibility.armor)slots.add('$shadow');
 for(const item of pose){
  if(itemStates[item.name]&&canvasSlotHasArt(item.name))slots.add(item.name);
  if(item.name==='head'&&itemStates.hair&&visibility.hair)slots.add('hair');
 }
 if(visiblePart('pet')&&itemStates.pet)slots.add('pet');
 return {pose,slots:[...slots]};
}
function canvasPixelBudget(slot){
 const backdrop=CANVAS_PREVIEW_W*CANVAS_PREVIEW_H;
 if(slot==='background')return backdrop;
 const weights={cape:4,pet:4,misc:4,weapon:3,weaponBack:2,hair:3,backhair:2,head:2,'$shadow':1.5};
 const all=[...Object.keys(PARTS),...ITEM_SLOTS,'$shadow'];
 const sum=all.reduce((n,s)=>n+(weights[s]||1),0);
 return Math.floor((CANVAS_LAYER_BYTES/4-backdrop)*(weights[slot]||1)/sum);
}
// The authored timeline often holds exactly the same display list over many
// frames. A frame number alone would unnecessarily rerasterize those layers.
// Use source display-list identity plus independently animated child states.
function canvasStableTree(doc,id,memo,visiting=new Set()){
 if(!doc)return true;
 let map=memo.get(doc);if(!map){map=new Map();memo.set(doc,map)}
 if(map.has(id))return map.get(id);
 const d=doc.defs.get(id);if(d?.type!=='sprite')return true;
 if(visiting.has(d))return false;visiting.add(d);
 const stable=d.frames.every(f=>f===d.frames[0])&&d.frames[0].every(p=>canvasStableTree(doc,p.id,memo,visiting));
 visiting.delete(d);map.set(id,stable);return stable;
}
function canvasVisualSignature(slot,seconds,tracker){
 const {doc,id}=partAsset(slot);
 if(!doc||id===undefined)return '';
 const tokens=[],opts=canvasLayerOptions(slot);
 function walk(doc,id,frame,level=0){
  if(level>40||canvasStableTree(doc,id,tracker.stable))return;
  const d=doc.defs.get(id);if(d?.type!=='sprite')return;
  const local=canvasLocalFrame(d,doc,id,frame,opts),list=d.frames[local]||[];
  let key=tracker.frames.get(list);if(key===undefined){key=++tracker.serial;tracker.frames.set(list,key)}
  tokens.push(key);
  for(const p of list){
   if(p.visible===false||doc.clickButtons?.has(p.id))continue;
   const age=canvasPlacementAge(d,p,doc,id,local,frame,opts);
   walk(doc,p.id,opts.frame?.(doc,p.id,age,p,doc,id)??age,level+1);
  }
 }
 walk(doc,id,itemSourceFrame(slot,seconds));return tokens.join(',');
}
function canvasQualityScale(slot){
 if(slot==='background')return 1;
 // The output already has two pixels per CSS pixel. Increase only for zoom.
 if(slot==='$shadow')return 1;
 return Math.max(1,Math.ceil((slot==='pet'?state.petZoom||1:state.zoom||1)*4)/4);
}
function canvasLayerKey(slot,seconds,tracker){
 if(slot==='$shadow')return 'shadow';
 return paletteKey()+'|'+clickKey(slot)+'|'+playbackKey(slot)+'|'+canvasQualityScale(slot)+'|'+(itemStates[slot]?.animated?canvasVisualSignature(slot,seconds,tracker):'static');
}
function canvasLayerBounds(slot,doc,id,frame,opts){
 if(slot==='background')return [0,CANVAS_STAGE_W,0,CANVAS_STAGE_H];
 if(slot==='$shadow')return [-2200,2200,-1500,1500];
 return canvasPaddedBounds(canvasMeasureSymbol(doc,id,frame,opts,0,slot==='hair'?['head']:[slot]),opts.strokeScale);
}
function canvasImageSVG(svg){
 return svg.replace('<svg xmlns="http://www.w3.org/2000/svg"','<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"')
  .replace(/<(use|image) href="([^"]+)"/g,'<$1 xlink:href="$2"');
}
function canvasLayerSVG(slot,doc,id,frame,opts,bounds,w,h){
 const r=new SVGRenderer('canvas-'+slot.replace(/[^a-z0-9]/gi,'')+'-');
 let art;
 if(slot==='$shadow')art=groundShadow(r);
 else{
  // Deduplicate source shapes inside this one raster only. Unlike the SVG
  // preview, these definitions are discarded as soon as decoding completes.
  const bank={epoch:0,paths:new Map(),art:new WeakMap(),serial:0,pending:[],sharedPending:[],sharedBytes:0,staticCount:0};
  art=r.symbol(doc,id,frame,CX,{...opts,geometryBank:bank},0,slot==='hair'?['head']:[slot]);
  r.defs.push(bank.pending.map(({key,d})=>'<path id="'+key+'" d="'+d+'"/>').join(''),bank.sharedPending.join(''));
  if(slot==='background'&&doc.backgroundMatrix)art='<g transform="matrix('+doc.backgroundMatrix.join(' ')+')">'+art+'</g>';
 }
 if(REAR_LIMB_SLOTS.has(slot)){r.defs.push(REAR_LIMB_FILTER);art='<g filter="url(#rear-limb-silhouette)">'+art+'</g>'}
 return canvasImageSVG(r.document(art,[bounds[0],bounds[2],bounds[1]-bounds[0],bounds[3]-bounds[2]],w,h));
}
async function canvasDecode(svg,surface){
 const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'})),image=new Image();
 try{
  await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(Error('Canvas layer timed out')),15000);
   image.onload=()=>{clearTimeout(timer);resolve()};image.onerror=()=>{clearTimeout(timer);reject(Error('Canvas layer could not be decoded'))};image.src=url;
  });
  const ctx=surface.getContext('2d');ctx.drawImage(image,0,0,surface.width,surface.height);
 }finally{image.onload=image.onerror=null;image.src='';URL.revokeObjectURL(url)}
}
function canvasReleaseLayer(layer){if(layer?.surface){layer.surface.width=0;layer.surface.height=0}}
class CanvasCharacterPreview{
 constructor(stage,{onCommit=()=>{},onError=()=>{},onCompatibility=()=>{},decode=canvasDecode,createCanvas=()=>document.createElement('canvas'),width=CANVAS_PREVIEW_W,height=CANVAS_PREVIEW_H}={}){
  this.stage=stage;this.onCommit=onCommit;this.onError=onError;this.onCompatibility=onCompatibility;this.decode=decode;this.createCanvas=createCanvas;
  this.surface=createCanvas();this.surface.width=width;this.surface.height=height;
  this.ctx=this.surface.getContext('2d',{alpha:true});if(!this.ctx)throw Error('Canvas 2D is not supported');
  this.surface.id='character-canvas';this.surface.setAttribute?.('data-resolution','2');this.surface.setAttribute?.('aria-hidden','true');this.surface.setAttribute?.('data-renderer','canvas-2d');stage.replaceChildren(this.surface);
  this.layers=new Map();this.history=new Map();this.historyBytes=0;this.paths=new WeakMap();this.eligible=new WeakMap();this.tracker={stable:new WeakMap(),frames:new WeakMap(),serial:0};this.pending=null;this.active=null;this.run=null;this.committed=null;this.disposed=false;this.compatibility=false;
  this.stats={built:0,reused:0,native:0,svg:0,peakBytes:0};this.requestedQuality=this.qualitySignature();
 }
 qualitySignature(){return canvasQualityScale('chest')+'|'+canvasQualityScale('pet')}
 refreshQuality(){
  if(this.committed&&this.qualitySignature()!==this.requestedQuality)this.request(this.committed.frame,this.committed.seconds,'placement');
 }
 request(frame,seconds,kind='animation'){
  if(this.disposed)return;this.requestedQuality=this.qualitySignature();
  this.pending={frame,seconds,kind,cancelled:false};
  if(!this.run)this.run=this.drain();
 }
 pause(){
  if(this.pending?.kind==='animation')this.pending=null;
  if(this.active?.kind==='animation'&&this.committed)this.active.cancelled=true;
 }
 async whenIdle(){while(this.run)await this.run}
 async drain(){
  // Defer so this.run is assigned even if every layer is already cached.
  await Promise.resolve();
  try{
   while(this.pending&&!this.disposed){
    const job=this.pending;this.pending=null;this.active=job;
    try{
     if(this.compatibility)await this.buildCompatibility(job);
     else{
      try{await this.build(job)}catch(err){
       if(this.disposed||job.cancelled)continue;
       this.enableCompatibility(err);await this.buildCompatibility(job);
      }
     }
    }catch(err){if(!this.disposed&&!job.cancelled){this.pending=null;this.onError(err);break}}
    finally{this.active=null}
   }
  }finally{this.run=null}
 }
 async makeLayer(slot,seconds,maxPixels,key){
  const frame=itemSourceFrame(slot,seconds),{doc,id}=slot==='$shadow'?{}:partAsset(slot),opts=slot==='$shadow'?{}:canvasLayerOptions(slot);
  const bounds=canvasLayerBounds(slot,doc,id,frame,opts);if(!bounds)return {key,bounds:null,surface:null,bytes:0};
  // Raster at a resolution suitable for up to 2x placement scale. Keep
  // aspect ratio, and cap each layer's contribution to the working set.
  const scale=(slot==='background'?Math.max(this.surface.width/CANVAS_STAGE_W,this.surface.height/CANVAS_STAGE_H):Math.min(this.surface.width,this.surface.height)/CANVAS_STAGE_H)*(slot==='background'?1:canvasQualityScale(slot)*(slot==='$shadow'?CHARACTER_SCALE:Math.max(.025,opts.strokeScale||1)));
  const [w,h]=canvasRasterSize(bounds,scale,maxPixels),surface=this.createCanvas();surface.width=w;surface.height=h;
  const layer={key,bounds,surface,bytes:w*h*4};
  try{
   const ctx=surface.getContext('2d',{alpha:true,willReadFrequently:true});if(!ctx)throw Error('Canvas layer unavailable');
   const native=slot!=='$shadow'&&canvasNativeEligible(doc,id,this.eligible);
   let painted=false;
   if(native)try{
    const sx=w/(bounds[1]-bounds[0]),sy=h/(bounds[3]-bounds[2]);
    ctx.setTransform(sx,0,0,sy,-bounds[0]*sx,-bounds[2]*sy);
    if(slot==='background'&&doc.backgroundMatrix)ctx.transform(...doc.backgroundMatrix);
    canvasDrawNative(ctx,doc,id,frame,CX,opts,this.paths,0,slot==='hair'?['head']:[slot]);
    if(REAR_LIMB_SLOTS.has(slot)){ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='source-in';ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);ctx.globalCompositeOperation='source-over'}
    this.stats.native++;painted=true;
   }catch{
    // A browser-specific Path2D/gradient issue should not switch the viewer
    // to SVG. Reset the failed bitmap and rasterize just this layer instead.
    surface.width=w;surface.height=h;
    this.eligible.get(doc)?.set(id,false);
   }
   if(!painted){await this.decode(canvasLayerSVG(slot,doc,id,frame,opts,bounds,w,h),surface);this.stats.svg++}
   if(doc===assets.armor&&matrixWarlock(doc)&&!REAR_LIMB_SLOTS.has(slot)){
    const pixels=ctx.getImageData(0,0,w,h);
    warlockHighlights(pixels.data,rgb(state.accessory));
    ctx.putImageData(pixels,0,0);
   }
   this.stats.built++;return layer;
  }catch(err){canvasReleaseLayer(layer);throw err}
 }
 historyGet(slot,key){
  const token=slot+'|'+key,layer=this.history.get(token);
  if(layer){this.history.delete(token);this.historyBytes-=layer.bytes}
  return layer;
 }
 historyPut(slot,layer){
  if(this.disposed||!layer?.surface||!itemStates[slot]?.animated||layer.bytes>CANVAS_HISTORY_BYTES/4){canvasReleaseLayer(layer);return}
  const token=slot+'|'+layer.key,prior=this.history.get(token);
  if(prior){this.history.delete(token);this.historyBytes-=prior.bytes;canvasReleaseLayer(prior)}
  while(this.history.size>=CANVAS_HISTORY_ENTRIES||this.historyBytes+layer.bytes>CANVAS_HISTORY_BYTES){
   const [k,old]=this.history.entries().next().value;this.history.delete(k);this.historyBytes-=old.bytes;canvasReleaseLayer(old)
  }
  this.history.set(token,layer);this.historyBytes+=layer.bytes;
 }
 async build(job){
  const {pose,slots}=canvasRequiredSlots(job.frame),candidate=new Map();
  // Divide one fixed high-resolution memory budget among requested layers. Retained current
  // and in-flight candidate are each bounded; only one candidate is built.
  // Allocate against all possible slots so changing which attachments are
  // visible in a pose cannot let cached layers exceed the budget.
  const existing=this.layers;
  try{
   let next=0,failure=null;
   const worker=async()=>{
    while(next<slots.length&&!this.disposed&&!job.cancelled&&!failure){
     const slot=slots[next++];try{
      const key=canvasLayerKey(slot,job.seconds,this.tracker),old=existing.get(slot);
      if(old?.key===key){candidate.set(slot,old);this.stats.reused++;continue}
      let layer=this.historyGet(slot,key);
      if(layer)this.stats.reused++;else layer=await this.makeLayer(slot,job.seconds,canvasPixelBudget(slot),key);
      candidate.set(slot,layer);
      this.stats.peakBytes=Math.max(this.stats.peakBytes,this.historyBytes+[...new Set([...existing.values(),...candidate.values()])].reduce((acc,x)=>acc+x.bytes,0));
     }catch(err){failure=err}
    }
   };
   // Keep only one decoded image in flight.
   await worker();
   if(failure)throw failure;
   if(this.disposed||job.cancelled)return;
   // Commit atomically: the visible pose and export clock advance only after
   // all changing layers are ready. Dragging always uses the committed layers.
   this.layers=candidate;this.committed={frame:job.frame,seconds:job.seconds,pose};
   this.repaint();this.onCommit(job.frame,job.seconds);
  }finally{
   if(this.layers===candidate){for(const [slot,old] of existing)if(candidate.get(slot)!==old)this.historyPut(slot,old)}
   else{for(const [slot,layer] of candidate)if(existing.get(slot)!==layer)canvasReleaseLayer(layer)}
  }
 }
 enableCompatibility(error){
  this.compatibility=true;
  for(const layer of this.layers.values())canvasReleaseLayer(layer);
  for(const layer of this.history.values())canvasReleaseLayer(layer);
  this.layers.clear();this.history.clear();this.historyBytes=0;this.paths=new WeakMap();this.eligible=new WeakMap();
  this.surface.setAttribute?.('data-renderer','canvas-compatibility');
  this.onCompatibility(error);
 }
 async buildCompatibility(job){
  // Keep a real Canvas element even when individual layer rendering fails.
  // Generate a detached vector snapshot at preview resolution and rasterize
  // into one temporary canvas; never insert its SVG into the live document.
  const buffer=this.createCanvas();buffer.width=this.surface.width;buffer.height=this.surface.height;
  try{
   const oldFrame=relativeFrame,oldTime=itemTime;
   let svg;
   try{
    relativeFrame=job.frame;itemTime=job.seconds;
    svg=canvasImageSVG(createAnimatedScene(buffer.width,buffer.height));
   }finally{relativeFrame=oldFrame;itemTime=oldTime;geometryBank=null;resetItemCache()}
   await this.decode(svg,buffer);
   if(this.disposed||job.cancelled)return;
   const c=this.ctx;c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.clearRect(0,0,this.surface.width,this.surface.height);c.drawImage(buffer,0,0);
   this.committed={frame:job.frame,seconds:job.seconds};
   this.onCommit(job.frame,job.seconds);
  }finally{buffer.width=buffer.height=0}
 }
 paintLayer(slot,ctx=this.ctx){
  const layer=this.layers.get(slot);if(!layer?.surface||!layer.bounds)return;
  const b=layer.bounds;ctx.drawImage(layer.surface,b[0],b[2],b[1]-b[0],b[3]-b[2]);
 }
 paintPose(item){
  const ctx=this.ctx;ctx.save();try{
   ctx.transform(...item.matrix);ctx.globalAlpha*=item.opacity;
   if(item.name==='cape'&&additiveCape())ctx.globalCompositeOperation='lighter';
   this.paintLayer(item.name,ctx);if(item.name==='head'&&visibility.hair)this.paintLayer('hair',ctx);
  }finally{ctx.restore()}
 }
 repaint(){
  if(this.disposed||!this.committed)return;
  if(this.compatibility){this.request(this.committed.frame,this.committed.seconds,'placement');return}
  const c=this.ctx;c.setTransform(1,0,0,1,0,0);c.globalAlpha=1;c.globalCompositeOperation='source-over';c.clearRect(0,0,this.surface.width,this.surface.height);
  const {width,height}=this.surface,sx=width/CANVAS_STAGE_W,sy=height/CANVAS_STAGE_H;
  const center=scale=>c.setTransform(scale,0,0,scale,(width-CANVAS_STAGE_W*scale)/2,(height-CANVAS_STAGE_H*scale)/2);
  center(Math.max(sx,sy));
  c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  if(state.background==='asset')this.paintLayer('background',c);
  else if(state.background==='studio'){
   c.save();c.scale(CANVAS_STAGE_W,CANVAS_STAGE_H);
   const gradient=c.createRadialGradient(.5,.4,0,.5,.4,.7);gradient.addColorStop(0,'#777e8a');gradient.addColorStop(1,'#333942');c.fillStyle=gradient;c.fillRect(0,0,1,1);c.restore();
  }else if(state.background==='solid'){c.fillStyle=state.bgColor;c.fillRect(0,0,CANVAS_STAGE_W,CANVAS_STAGE_H)}
  center(Math.min(width,height)/CANVAS_STAGE_H);
  const lifted=capeBackdropBlend();
  c.save();
  try{canvasTransformPlayer(c);
   if(lifted){const p=this.committed.pose.find(x=>x.name==='cape');if(p){c.save();c.globalCompositeOperation='overlay';this.paintPose(p);c.restore()}}
   this.paintLayer('$shadow',c);
   for(const item of this.committed.pose){if(item.name!=='cape'||!lifted)this.paintPose(item)}
  }finally{c.restore()}
  if(visiblePart('pet')){c.save();try{canvasTransformPet(c);this.paintLayer('pet',c)}finally{c.restore()}}
 }
 dispose(){
  this.disposed=true;this.pending=null;if(this.active)this.active.cancelled=true;
  for(const layer of this.layers.values())canvasReleaseLayer(layer);
  for(const layer of this.history.values())canvasReleaseLayer(layer);this.history.clear();this.historyBytes=0;
  this.layers=new Map();this.committed=null;this.paths=new WeakMap();this.eligible=new WeakMap();this.tracker={stable:new WeakMap(),frames:new WeakMap(),serial:0};
  this.surface.width=this.surface.height=0;
 }
}
