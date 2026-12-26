/* Animated character preview and high-resolution PNG sharing. */
let readyFile=null,readyURL=null,exportPending=false,generation=0,lookupId=0,busy=false,current=null,sourcePromise=null;
let SHARE_W=2200, SHARE_H=1400;
let playing=false,animationRequest=0,animationStart=0,animationBaseFrame=0,animationBaseTime=0,lastAnimationTick=-1;
const mode=$('backgroundMode'), share=$('share'), downloadButton=$('download'), form=$('player-form'), input=$('player-name');
const loadButton=$('player-load'), playbackToggle=$('playback-toggle'), preparedDownload=$('prepared-download');
const visibleSlots=['pet','misc','weapon','cape','hair','armor','head'], backgroundToggle=$('show-background');
let backgroundVisible=true;
const scaleControl=$('player-scale'),rotationControl=$('player-rotation'),flipControl=$('player-flip'),resetControl=$('player-reset'),moveTarget=$('move-target'),animationSelect=$('animation-select'),previewRate=$('preview-rate');
let drag=null,profileColors=null,colourUpdate=0,canvasPreview=null;
const rendererStatus=$('renderer-status');
function setRendererStatus(label,detail=''){if(rendererStatus.textContent!==label){rendererStatus.textContent=label;rendererStatus.title=detail;rendererStatus.hidden=!label}else if(detail)rendererStatus.title=detail}
function disposeCanvasPreview(){if(canvasPreview){canvasPreview.dispose();canvasPreview=null}}
const colorInputs=Object.fromEntries(COLOR_KEYS.map(k=>[k,$('color-'+k)])),resetColors=$('color-reset');
function availableSlot(slot){if((slot==='hair'||slot==='head')&&typeof snowMorph==='function'&&snowMorph())return false;return slot==='head'||!!assets[slot]}
function petMovable(){return !!current&&!!assets.pet&&!!visibility.pet}
function dragTarget(){return petMovable()&&['pet','both'].includes(moveTarget.value)?moveTarget.value:'player'}
function syncTransformControls(){
 for(const control of [scaleControl,rotationControl,flipControl,resetControl])control.disabled=!current;
 const values=placementValues(dragTarget());scaleControl.value=String(Math.round((current?values.zoom:1)*100));rotationControl.value=String(current?values.rotation:0);
 $('scale-value').textContent=scaleControl.value+'%';$('rotation-value').textContent=rotationControl.value+'°';
 flipControl.setAttribute('aria-pressed',String(!!current&&!values.flip));
 stage.classList.toggle('movable',!!current);
 moveTarget.disabled=!current||!petMovable();if(!petMovable()&&moveTarget.value==='pet')moveTarget.value='both';
}
function updatePlacement(){
 if(!current)return;
 if(canvasPreview){canvasPreview.repaint();if(!playing)canvasPreview.refreshQuality()}

 syncTransformControls();refreshExport();
}
scaleControl.addEventListener('input',()=>{if(!current)return;changePlacement(dragTarget(),'zoom',clamp(Number(scaleControl.value)/100,.25,2));updatePlacement()});
rotationControl.addEventListener('input',()=>{if(!current)return;changePlacement(dragTarget(),'rotation',clamp(Number(rotationControl.value),-180,180));updatePlacement()});
flipControl.addEventListener('click',()=>{if(!current)return;changePlacement(dragTarget(),'flip');updatePlacement()});
resetControl.addEventListener('click',()=>{if(!current)return;resetPlacement(moveTarget.value==='both'?'both':dragTarget());updatePlacement()});
function positionSnapshot(){return {dx:state.dx,dy:state.dy,petDx:state.petDx,petDy:state.petDy}}
function movePosition(deltaX,deltaY,target=dragTarget(),start=positionSnapshot()){
 const player=target!=='pet',pet=target!=='player';
 const dx=deltaX,dy=deltaY;
 if(player){state.dx=start.dx+dx;state.dy=start.dy+dy}
 if(pet){state.petDx=start.petDx+dx;state.petDy=start.petDy+dy}
 updatePlacement();
}
moveTarget.addEventListener('change',()=>{drag=null;syncTransformControls()});
const VIEWER_ANIMATIONS=['Idle','Walk','Jump','Fight'];
function fightStance(weapon){
 if(!weapon)return 'UnarmedFight';
 const type=String(weapon.weaponType||'').toLowerCase();
 const folder=(weapon.assetPath||'').split('/').at(-2)||'';
 const kind=type+' '+folder;
 if(/shield/i.test(kind))return 'Sword/ShieldFight';
 if(/dagger|du[ae]l/i.test(kind))return 'DuelWield/DaggerFight';
 if(/gauntlet|fist/i.test(kind))return 'FistweaponFight';
 if(/polearm|spear|staff|staves/i.test(kind))return 'PolearmFight';
 if(/rifle/i.test(kind))return 'RifleFight';
 if(/bow|gun|ranged/i.test(kind))return 'RangedFight';
 if(/unarmed/i.test(kind))return 'UnarmedFight';
 return 'Fight';
}
function availableAnimations(timeline){
 return VIEWER_ANIMATIONS.map(name=>{
  const target=name==='Fight'?fightStance(assets.weapon):name;
  let index=timeline.clips.findIndex(c=>c.name.toLowerCase()===target.toLowerCase());
  if(index<0&&name==='Fight')index=timeline.clips.findIndex(c=>c.name==='Fight');
  return {name,index};
 }).filter(c=>c.index>=0);
}
const slider=$('frame-slider'),frameCount=$('frame-count'),stance=$('fight-stance');
function syncFrame(frame){
 const length=current&&clip?clip.end-clip.start:0;
 slider.disabled=!(length>1);
 slider.max=String(length||1);slider.value=String(length?frame+1:1);
 frameCount.textContent=length?(frame+1)+' / '+length:'– / –';
}
function syncStance(){
 const names={'Sword/ShieldFight':'Sword & shield','DuelWield/DaggerFight':'Dual wield',FistweaponFight:'Fist weapons',PolearmFight:'Polearm',RangedFight:'Ranged',UnarmedFight:'Unarmed',RifleFight:'Rifle',Fight:'Standard'};
 const label=current&&names[clip?.name];
 stance.hidden=!label;stance.textContent=label?'Fight · '+label:'';
}
slider.addEventListener('input',()=>{
 if(!current||!canvasPreview||!clip)return;
 const frame=clamp(Number(slider.value)-1,0,clipDuration()-1);
 stopPlayback();refreshExport();syncFrame(frame);
 canvasPreview.request(frame,frame/rig.fps,'seek');
});
function syncAnimations(){syncFrame(0);syncStance();animationSelect.replaceChildren();if(!current||!rig){animationSelect.disabled=true;return}
 for(const {name,index} of availableAnimations(rig)){const opt=document.createElement('option');opt.value=String(index);opt.textContent=name;animationSelect.append(opt)}
 animationSelect.value=String(rig.clips.indexOf(clip));animationSelect.disabled=false;
}
animationSelect.addEventListener('change',()=>{
 if(!current||!rig)return;const index=Number(animationSelect.value);if(!availableAnimations(rig).some(c=>c.index===index))return;
 const selected=rig.clips[index];if(!selected||selected===clip)return;
 const resume=playing;stopPlayback();clip=selected;syncFrame(0);syncStance();relativeFrame=0;itemTime=0;clickStates=new Map();itemStates={};resetItemCache();
 try{renderPreview();refreshExport();if(resume)startPlayback()}catch(err){setError(err.message)}
});
stage.addEventListener('pointerdown',event=>{
 if(!current||drag||event.button!==0)return;
 const rect=stage.getBoundingClientRect();if(!rect.width||!rect.height)return;
 drag={id:event.pointerId,target:dragTarget(),start:positionSnapshot(),x:event.clientX,y:event.clientY,sx:Math.max(7000/rect.width,7000/rect.height),sy:Math.max(7000/rect.width,7000/rect.height)};
 stage.setPointerCapture(event.pointerId);stage.classList.add('dragging');event.preventDefault();
});
stage.addEventListener('pointermove',event=>{
 if(!drag||event.pointerId!==drag.id||!current)return;
 movePosition((event.clientX-drag.x)*drag.sx,(event.clientY-drag.y)*drag.sy,drag.target,drag.start);
});
function endDrag(event){if(drag&&event.pointerId===drag.id){drag=null;stage.classList.remove('dragging')}}
for(const event of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(event,endDrag);
stage.addEventListener('keydown',event=>{
 if(!current)return;const direction={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];if(!direction)return;
 event.preventDefault();const step=event.shiftKey?220:55;movePosition(direction[0]*step,direction[1]*step);
});
function syncVisibilityControls(){
 for(const slot of visibleSlots){const control=$('show-'+slot);control.disabled=!current||!availableSlot(slot);control.checked=current?!!(availableSlot(slot)&&visibility[slot]):true;}
 $('head-visibility-label').textContent=current?.headKind==='Helm'?'Helm':current?.headKind==='Hair'?'Hair':'Helm / hair';
 backgroundToggle.disabled=!current;backgroundToggle.checked=backgroundVisible;
 mode.disabled=!current||!backgroundVisible;syncTransformControls();
}
function syncColourControls(){
 for(const k of COLOR_KEYS){const control=colorInputs[k];control.disabled=!current;control.value=current?state[k]:COLOR_DEFAULTS[k];control.title=control.value.toUpperCase()}
 resetColors.disabled=!current;
}
function applyColourPreview(){colourUpdate=0;if(current)refreshVisibleScene()}
for(const k of COLOR_KEYS){
 const input=colorInputs[k];
 function changeColor(immediate){
  if(!current||!/^#[a-f0-9]{6}$/i.test(input.value))return;
  const changed=state[k]!==input.value;state[k]=input.value;input.title=input.value.toUpperCase();
  if(immediate){if(colourUpdate){clearTimeout(colourUpdate);colourUpdate=0;applyColourPreview()}else if(changed)applyColourPreview()}
  else if(changed&&!colourUpdate){invalidateImage();colourUpdate=setTimeout(applyColourPreview,100)}
 }
 input.addEventListener('input',()=>changeColor(false));input.addEventListener('change',()=>changeColor(true));
}
resetColors.addEventListener('click',()=>{if(!current||!profileColors)return;if(colourUpdate){clearTimeout(colourUpdate);colourUpdate=0}Object.assign(state,profileColors);syncColourControls();refreshVisibleScene()});
syncColourControls();
function setImageStatus(message){$('image-status').textContent=message;$('image-status').hidden=!message}
function setError(message){$('error').textContent=message;$('error').hidden=!message}
function showPlaceholder(title,note,waiting=false){$('empty-state').hidden=false;$('empty-state').classList.toggle('loading',waiting);$('empty-title').textContent=title;$('empty-note').textContent=note}
function syncExportActions(){
 $('download-label').textContent=exportPending?'Preparing…':'Download PNG';
 $('share-label').textContent='Share PNG';
 share.disabled=downloadButton.disabled=!current||exportPending;
}
function invalidateImage(){
 generation++;readyFile=null;exportPending=false;
 if(readyURL){URL.revokeObjectURL(readyURL);readyURL=null}
 preparedDownload.hidden=true;preparedDownload.removeAttribute('href');
 syncExportActions();
}
function showDownloadLink(file){
 if(readyURL)URL.revokeObjectURL(readyURL);
 readyURL=URL.createObjectURL(file);
 preparedDownload.href=readyURL;preparedDownload.download=file.name;
 preparedDownload.textContent='Save PNG';
 preparedDownload.hidden=false;
}
function syncPlaybackButton(){
 $('playback-label').textContent=playing?'Pause':'Play';
 $('playback-icon').setAttribute('d',playing?'M9 5v14M15 5v14':'M8 5v14l11-7z');
 playbackToggle.disabled=!current;
 playbackToggle.setAttribute('aria-label',playing?'Pause animation':'Play animation');
}
function stopPlayback(){if(animationRequest)cancelAnimationFrame(animationRequest);animationRequest=0;playing=false;canvasPreview?.pause();syncPlaybackButton()}
function animationTick(now){
 if(!playing||!current)return;
 if(document.hidden){animationRequest=0;return}
 const elapsed=Math.max(0,(now-animationStart)/1000),rate=previewRate.value==='full'?Math.max(24,rig.fps):12;
 const tick=Math.floor(elapsed*rate);
 if(tick===lastAnimationTick){animationRequest=requestAnimationFrame(animationTick);return}
 lastAnimationTick=tick;
 const frame=(animationBaseFrame+Math.floor(elapsed*rig.fps))%clipDuration();
 try{if(!canvasPreview){stopPlayback();return}canvasPreview.request(frame,animationBaseTime+elapsed);animationRequest=requestAnimationFrame(animationTick)}catch(err){stopPlayback();setError("Animation could not continue: "+err.message)}
}
function startPlayback(){
 if(!current||playing||!canvasPreview)return;
 invalidateImage();setImageStatus('');playing=true;animationStart=performance.now();animationBaseFrame=relativeFrame;animationBaseTime=itemTime;lastAnimationTick=-1;
 syncPlaybackButton();if(!document.hidden)animationRequest=requestAnimationFrame(animationTick);
}
// Hidden tabs freeze the preview clock and release scheduled animation work.
document.addEventListener?.('visibilitychange',()=>{
 if(!playing||!current)return;
 if(document.hidden){if(animationRequest)cancelAnimationFrame(animationRequest);animationRequest=0;canvasPreview?.pause();return}
 animationStart=performance.now();animationBaseFrame=relativeFrame;animationBaseTime=itemTime;lastAnimationTick=-1;
 if(!animationRequest)animationRequest=requestAnimationFrame(animationTick);
});
function showWarnings(warnings){const list=$('warnings');list.replaceChildren();for(const message of warnings){const li=document.createElement('li');li.textContent=message;list.append(li)}$('limitations').hidden=!warnings.length;$('limitations').open=false}
async function localDoc(url,name,options){const response=await fetch(url);if(!response.ok)throw Error('The viewer source file is unavailable. Restart the local server.');return SWF.parseSWF(await response.arrayBuffer(),name,options)}
function getSources(){
 if(!sourcePromise)sourcePromise=(async()=>{const timeline=await fetchJSON('/poses.json');const body=await localDoc('/character-body.swf','character-body.swf');return {body,timeline}})().catch(err=>{sourcePromise=null;throw err});
 return sourcePromise;
}
function safeFileName(name){return name.trim().replace(/[^a-z0-9_-]+/gi,'-').replace(/^-+|-+$/g,'').slice(0,60)||'character'}
function clearPreview(){
 current=null;drag=null;profileColors=null;if(colourUpdate){clearTimeout(colourUpdate);colourUpdate=0}syncColourControls();syncAnimations();moveTarget.value='both';stage.classList.remove('dragging');stopPlayback();disposeCanvasPreview();stage.replaceChildren();releasePreview();backgroundVisible=true;syncVisibilityControls();mode.disabled=true;syncTransformControls();mode.value='asset';stage.parentElement.classList.remove('transparent');
 $('profile-name').textContent='Character preview';$('profile-meta').hidden=true;$('profile-link').hidden=true;
 showWarnings([]);invalidateImage();setImageStatus('');setRendererStatus('');stage.removeAttribute('data-renderer');
}
function previewDimensions(stage){
 const ratio=SHARE_W/SHARE_H;
 const width=Math.min(2640,Math.ceil((stage.clientWidth||1320)*2),Math.round(2640*ratio),Math.floor(Math.sqrt(2640*1680*ratio)));
 return {width,height:Math.round(width/ratio)};
}
const sizeMenu=$('canvas-size'),customSize=$('custom-size');
function applySize(w,h){
 const info=$('size-info');
 if(![w,h].every(n=>Number.isInteger(n)&&n>=128&&n<=4096)||w*h>8388608){
  info.textContent='Use 128–4096 px per side, up to 8,388,608 pixels total.';return;
 }
 SHARE_W=w;SHARE_H=h;drag=null;
 $('canvas-width').value=w;$('canvas-height').value=h;
 const picture=stage.parentElement;
 picture.style.aspectRatio=w+' / '+h;
 picture.style.width=h>w?'min(100%, '+(76*w/h)+'vh)':'100%';
 info.textContent='PNG · '+w+' × '+h+' px';
 refreshVisibleScene();
}
sizeMenu.addEventListener('change',()=>{
 customSize.hidden=sizeMenu.value!=='custom';
 if(customSize.hidden)applySize(...sizeMenu.value.split('x').map(Number));
});
customSize.addEventListener('submit',event=>{
 event.preventDefault();applySize(Number($('canvas-width').value),Number($('canvas-height').value));
});
let resizeTimer;
if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{
 clearTimeout(resizeTimer);
 resizeTimer=setTimeout(()=>{
  if(current&&canvasPreview&&!exportPending&&previewDimensions(stage).width!==canvasPreview.surface.width)renderPreview();
 },180);
}).observe(stage);
function renderPreview(){
 if(!current)return;
 disposeCanvasPreview();sceneEpoch++;state.background=backgroundVisible?mode.value:'transparent';
 stage.parentElement.classList.toggle('transparent',state.background==='transparent');
 // Canvas is the only live character preview. Source vectors are used
 // offscreen for complex layer effects and still-image export.
 stage.replaceChildren();geometryBank=null;resetItemCache();
 stage.setAttribute('data-renderer','canvas');
 setRendererStatus('Canvas 2D · loading');
 try{
  if(typeof CanvasCharacterPreview==='undefined')throw Error('Canvas script did not load. Restart the server and reload this page.');
  prepareItems();
  const preview=new CanvasCharacterPreview(stage,{
   ...previewDimensions(stage),
   onCommit(frame,seconds){
    if(canvasPreview!==preview)return;
    relativeFrame=frame;itemTime=seconds;if(!preview.pending||preview.pending.kind!=='seek')syncFrame(frame);$('empty-state').hidden=true;
    setRendererStatus('Canvas 2D · '+preview.surface.width+' × '+preview.surface.height+(preview.compatibility?' · compatibility':''));
   },
   onCompatibility(err){
    if(canvasPreview!==preview)return;
    setRendererStatus('Canvas 2D · compatibility',err.message);
   },
   onError(err){
    if(canvasPreview!==preview||!current)return;
    stopPlayback();setRendererStatus('Canvas 2D · error',err.message);
    setError('Canvas rendering failed: '+err.message+'. Try loading the character again.');
    if(!preview.committed)showPlaceholder('Canvas preview unavailable','Try loading the character again.');
   }
  });
  canvasPreview=preview;preview.request(relativeFrame,itemTime,'initial');syncPlaybackButton();
 }catch(err){
  disposeCanvasPreview();stopPlayback();setRendererStatus('Canvas 2D · error',err.message);
  setError(err.message);showPlaceholder('Canvas preview unavailable','Reload the page and try again.');
 }
}

async function drawSVG(svg,canvas){
 const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml;charset=utf-8'})),image=new Image();
 try{
  await new Promise((resolve,reject)=>{
   const deadline=setTimeout(()=>{image.onload=image.onerror=null;reject(Error('The image renderer timed out. Try downloading again.'))},20000);
   image.onload=()=>{clearTimeout(deadline);resolve()};
   image.onerror=()=>{clearTimeout(deadline);reject(Error('The browser could not rasterize this frame. Try downloading again.'))};
   image.src=url;
  });
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Image export is not supported in this browser.');
  ctx.clearRect?.(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return ctx;
 }finally{URL.revokeObjectURL(url)}
}
async function svgToPNG(svg,source=null){
 const canvas=document.createElement('canvas');canvas.width=SHARE_W;canvas.height=SHARE_H;
 try{
  if(source){
   const ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';
   ctx.drawImage(source,0,0,SHARE_W,SHARE_H);
  }else await drawSVG(svg,canvas);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob)throw Error('Could not create the PNG image.');
  return blob;
 }finally{canvas.width=canvas.height=0}
}
// Capture the exact visible pose, including authored effects, placement and
// visibility. Freeze playback first so the PNG and screen remain consistent.
async function prepareImage(){
 if(!current||exportPending)return null;
 stopPlayback();if(colourUpdate){clearTimeout(colourUpdate);colourUpdate=0;applyColourPreview()}invalidateImage();const ticket=generation,name=current.name;
 exportPending=true;syncExportActions();setImageStatus('Preparing high-resolution PNG…');
 try{
  // Wait until the canvas has committed a complete frame. Export directly
  // from the original vector snapshot, not a scaled preview bitmap.
  const preview=canvasPreview;
  if(!preview)throw Error('Canvas preview unavailable.');
  await preview.whenIdle();
  if(ticket!==generation||!current)return null;
  if(canvasPreview!==preview||!preview.committed)throw Error('Canvas preview has not rendered a frame yet.');
  let svg;
  const source=(typeof frostArmor==='function'&&frostArmor(assets.armor)||typeof matrixWarlock==='function'&&matrixWarlock(assets.armor))?preview.surface:null;
  if(!source){try{svg=createAnimatedScene(SHARE_W,SHARE_H)}finally{geometryBank=null;resetItemCache()}}
  let snapshot,blob;
  try{
   if(source&&source.width<SHARE_W){
    snapshot=new CanvasCharacterPreview(document.createElement('div'),{width:SHARE_W,height:SHARE_H});
    snapshot.request(preview.committed.frame,preview.committed.seconds,'export');
    await snapshot.whenIdle();
    if(ticket!==generation)return null;
    if(!snapshot.committed)throw Error('PNG render failed.');
   }
   blob=await svgToPNG(svg,snapshot?.surface||source);
  }finally{snapshot?.dispose()}
  if(ticket!==generation||!current)return null;
  readyFile=new File([blob],safeFileName(name)+'.png',{type:'image/png'});
  showDownloadLink(readyFile);setImageStatus(SHARE_W+' × '+SHARE_H+' · PNG, current frame');
  return readyFile;
 }catch(err){if(generation===ticket)setImageStatus((err.message||'Export failed.')+' You can retry.');return null}
 finally{if(generation===ticket){exportPending=false;syncExportActions()}}
}
function refreshExport(){invalidateImage();setImageStatus('')}
async function settleLimited(tasks,limit=2){
 const results=new Array(tasks.length);let next=0;
 await Promise.all(Array.from({length:Math.min(limit,tasks.length)},async()=>{
  while(next<tasks.length){const i=next++;try{results[i]={status:'fulfilled',value:await tasks[i]()}}catch(reason){results[i]={status:'rejected',reason}}}
 }));return results;
}
const directAQW=$('direct-aqw'),savedPage=$('saved-page'),savedItems=$('saved-items');
function updateAQWLink(){
 $('aqw-page').href='https://account.aq.com/CharPage?id='+encodeURIComponent(input.value.trim());
}
input.addEventListener('input',updateAQWLink);
async function showArtworkList(module,info){
 const list=$('file-list');list.replaceChildren();
 const note=document.createElement('p');note.textContent='Choose matching SWFs you have, or leave the file picker empty to try AQW directly. The armour is required.';
 list.append(note);
 for(const path of module.profilePaths(info)){
  const link=document.createElement('a');
  link.textContent=path.split('/').pop();link.href=module.artworkURL(path);
  link.target='_blank';link.rel='noopener noreferrer';list.append(link);
 }
}
savedPage.addEventListener('change',async()=>{
 const page=savedPage.files[0];savedItems.value='';$('file-list').replaceChildren();setError('');
 if(!page)return;
 try{
  const module=await import('./profile.js'),info=await module.readProfile('',page);
  if(savedPage.files[0]!==page)return;
  input.value=info.name;updateAQWLink();await showArtworkList(module,info);
 }catch(e){setError(e.message)}
});
$('use-files').addEventListener('click',()=>{
 const page=savedPage.files[0];
 if(!page){setError('Choose a saved character page first.');return}
 lookup(page.name,page);
});
async function lookup(name,page=null){
 name=name.trim();if(!name||busy)return;
 const direct=!!page||directAQW.checked;
 updateAQWLink();
 busy=true;const id=++lookupId;clearPreview();setError('');loadButton.disabled=true;loadButton.textContent='Loading…';input.setAttribute('aria-busy','true');
 showPlaceholder('Finding '+name+'…','Loading public profile and character artwork.',true);
 try{
  let reader;
  const getProfile=async()=>{
   if(!direct)return fetchJSON('/api/v3/character?name='+encodeURIComponent(name));
   const module=await import('./profile.js');
   const profile=await module.readProfile(name,page);
   reader=module.artworkReader(profile,page?savedItems.files:[]);
   await showArtworkList(module,profile);
   return profile;
  };
  const [sources,info]=await Promise.all([getSources(),getProfile()]);
  if(id!==lookupId)return;
  if(!info?.items?.armor||!info.colors)throw Error('This profile does not contain compatible character data.');
  original={body:sources.body};assets={body:sources.body};rig=sources.timeline;clip=rig.clips.find(c=>/^idle$/i.test(c.name));if(!clip)throw Error('The supplied source does not contain an idle animation.');relativeFrame=0;itemTime=0;
  showPlaceholder('Loading '+info.name+'…','Equipped items, colours and backdrop.',true);
  const loadCache=new Map();
  const results=await settleLimited([...EQUIP_SLOTS.map(slot=>()=>profileAsset(slot,info.items[slot==='hair'?'head':slot],info.gender,loadCache,reader)),()=>loadProfileBackground(info,reader)]);loadCache.clear();
  if(id!==lookupId)return;
  if(results[0].status==='rejected')throw Error('The armour could not be loaded: '+results[0].reason.message);
  const warnings=[...(info.warnings||[])];
  EQUIP_SLOTS.forEach((slot,i)=>{
   const result=results[i];assets[slot]=result.status==='fulfilled'?result.value:null;visibility[slot]=!!assets[slot];
   if(result.status==='rejected')warnings.push(SLOT_LABELS[slot]+': '+result.reason.message);
  });
  const bg=results.at(-1);assets.background=bg.status==='fulfilled'?bg.value:defaultProfileBackground();
  if(bg.status==='rejected')warnings.push('Backdrop unavailable: '+bg.reason.message);
  if(info.background?.warning)warnings.push(info.background.warning);
  mode.options[0].disabled=!assets.background;mode.value=assets.background?'asset':'studio';
  Object.assign(state,{...COLOR_DEFAULTS,...PLACEMENT_DEFAULTS,background:mode.value,weaponMode:'auto',weaponAngle:0,weaponX:0,weaponY:0,outlineWeight:CHARACTER_OUTLINE_WEIGHT});
  for(const k of COLOR_KEYS)if(/^#[a-f0-9]{6}$/i.test(info.colors[k]||''))state[k]=info.colors[k];
  clickStates=new Map();itemStates={};resetItemCache();
  current=info;profileColors=Object.fromEntries(COLOR_KEYS.map(k=>[k,state[k]]));syncColourControls();backgroundVisible=true;visibility.head=true;moveTarget.value='both';syncAnimations();renderPreview();syncVisibilityControls();syncTransformControls();syncPlaybackButton();
  $('profile-name').textContent=info.name;$('profile-meta').textContent=[info.level?'Level '+info.level:'',info.characterClass].filter(Boolean).join(' · ');$('profile-meta').hidden=!$('profile-meta').textContent;
  const profileURL=new URL('https://account.aq.com/CharPage');profileURL.searchParams.set('id',info.name);$('profile-link').href=profileURL.href;$('profile-link').hidden=false;
  input.value=info.name;updateAQWLink();showWarnings(warnings);
  const url=new URL(location.href);if(page)url.searchParams.delete('player');else url.searchParams.set('player',info.name);history.replaceState(null,'',url);
  refreshExport();
  if(!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)startPlayback();
 }catch(err){
  if(id!==lookupId)return;
  if(direct)$('file-help').open=true;
  clearPreview();setError(err.message||'Could not load this player.');showPlaceholder('No character loaded','Check the name or try again.');
 }finally{if(id===lookupId){busy=false;loadButton.disabled=false;loadButton.innerHTML='View character <span aria-hidden="true">→</span>';input.removeAttribute('aria-busy')}}
}
function saveImage(file=readyFile){if(!file)return;const a=document.createElement('a'),url=file===readyFile&&readyURL?readyURL:URL.createObjectURL(file);a.href=url;a.download=file.name;document.body.append(a);a.click();a.remove();if(url!==readyURL)setTimeout(()=>URL.revokeObjectURL(url),10_000)}
form.addEventListener('submit',e=>{e.preventDefault();lookup(input.value)});
function refreshVisibleScene(){
 if(!current)return;
 invalidateImage();try{renderPreview();refreshExport()}catch(err){invalidateImage();setError(err.message)}
}
mode.addEventListener('change',refreshVisibleScene);
for(const slot of visibleSlots)$('show-'+slot).addEventListener('change',event=>{
 if(!current||!availableSlot(slot))return;visibility[slot]=event.target.checked;syncVisibilityControls();refreshVisibleScene();
});
backgroundToggle.addEventListener('change',event=>{
 if(!current)return;backgroundVisible=event.target.checked;syncVisibilityControls();refreshVisibleScene();
});
previewRate.addEventListener('change',()=>{lastAnimationTick=-1});
playbackToggle.addEventListener('click',()=>{if(playing)stopPlayback();else startPlayback()});
downloadButton.addEventListener('click',async()=>{
 if(!current||exportPending)return;
 const file=readyFile||await prepareImage();
 if(!file||readyFile!==file)return;
 saveImage(file);setImageStatus('Prepared '+file.name+' · use the Save link if your browser blocks automatic downloads.');
});
share.addEventListener('click',async()=>{
 if(!current||exportPending)return;
 // File sharing requires a fresh user gesture after asynchronous capture.
 if(!readyFile){const file=await prepareImage();if(file&&file===readyFile)setImageStatus('Ready — tap Share PNG again to share, or use Save.');return}
 const file=readyFile,data={files:[file]},kind='PNG';
 if(typeof navigator.share==='function'&&typeof navigator.canShare==='function'&&navigator.canShare(data)){
  try{await navigator.share(data);setImageStatus('Image shared.')}catch(err){if(err.name!=='AbortError'){saveImage(file);setImageStatus('Sharing unavailable. '+kind+' download opened instead.')}}
 }else{saveImage(file);setImageStatus('Image sharing is not available in this browser. '+kind+' download opened instead.')}
});
const initialName=new URLSearchParams(location.search).get('player')?.trim();if(initialName){input.value=initialName;lookup(initialName)}
