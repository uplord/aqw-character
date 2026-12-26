import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {File} from 'node:buffer';
test('snapshot sharing sends a prepared PNG file, with download fallback',async()=>{
 const nodes=new Map(),events=new Map(),downloads=[];
 const makeNode=id=>({id,textContent:'',hidden:false,disabled:false,value:'asset',options:[{}],classList:{toggle(){},remove(){},add(){}},replaceChildren(){},append(){},remove(){},setAttribute(){},removeAttribute(){},addEventListener(event,fn){events.set(id+':'+event,fn)},click(){if(id==='a')downloads.push(this.download)},querySelector(){return {xml:'<svg xmlns="http://www.w3.org/2000/svg" width="2200" height="1400"/>',cloneNode(){return {xml:this.xml,setAttribute(){}}}}},parentElement:{classList:{toggle(){},remove(){},add(){}}}});
 const $=id=>{if(!nodes.has(id))nodes.set(id,makeNode(id));return nodes.get(id)};
 let snapshot='<svg data-pose="paused" data-transform="custom"/>';
 const calls=[];
 const palette={skin:'#ffcc99',hair:'#522700',eyes:'#00ff00',base:'#009900',trim:'#660000',accessory:'#ff6600'};
 const context=vm.createContext({clip:null,COLOR_KEYS:Object.keys(palette),COLOR_DEFAULTS:palette,$,stage:$('stage'),state:{zoom:1,dx:0,dy:0,petDx:0,petDy:0,petZoom:1,petRotation:0,petFlip:true,bothZoom:1,bothRotation:0,bothFlip:true,rotation:0,flip:true},rigTransform:()=> 'test transform',petTransform:()=> 'pet transform',clamp:(v,l,h)=>Math.max(l,Math.min(h,v)),CHARACTER_ORIGIN_X:5850,CHARACTER_BASELINE_Y:6040,PET_ORIGIN_X:5300,PET_BASELINE_Y:5900,document:{createElement(tag){if(tag==='canvas')return {getContext(){return {drawImage(){}}},toBlob(cb){cb(new Blob(['test png bytes'],{type:'image/png'}))}};return makeNode(tag)},body:{append(){}}},Image:class{set src(value){queueMicrotask(()=>this.onload())}},XMLSerializer:class{serializeToString(){throw Error('A live SVG must never be serialized')}},Blob,File,URL,URLSearchParams,location:{href:'http://localhost/',search:''},navigator:{canShare:()=>true,share:async data=>{context.shared=data}},setTimeout:(fn,ms)=>{if(ms===0)queueMicrotask(fn);return 0},clearTimeout:()=>{},queueMicrotask});
 $('stage').getBoundingClientRect=()=>({width:550,height:350});$('stage').setPointerCapture=()=>{};
 $('stage').querySelector=()=>{throw Error('A live SVG must never be queried')};
 // Execute actual placement helpers in the same UI fixture, without loading the
 // rest of the renderer (the sharing test provides independently mocked DOM).
 const renderer=await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8');
 vm.runInContext('const CHARACTER_SCALE=1.65;function petPivot(){return [1320,330]};'+renderer.slice(renderer.indexOf('const PLACEMENT_DEFAULTS='),renderer.indexOf('function shadowOffset(')),context);
 $('move-target').value='both';
 vm.runInContext(await fs.readFile(new URL('../public/app.js',import.meta.url),'utf8'),context);
 context.createAnimatedScene=()=>{calls.push(snapshot);return snapshot};
 context.geometryBank=null;context.resetItemCache=()=>{};
 await vm.runInContext("current={name:'Example Hero'};canvasPreview={committed:{frame:0},pause(){},dispose(){},async whenIdle(){}};prepareImage()",context);
 assert.equal($('share').disabled,false);assert.deepEqual(calls,[snapshot]);
 await events.get('share:click')();
 assert.equal(context.shared.files[0].name,'Example-Hero.png');assert.equal(context.shared.files[0].type,'image/png');
 vm.runInContext('navigator.canShare=()=>false',context);await events.get('share:click')();
 assert.deepEqual(downloads,['Example-Hero.png']);assert.match($('image-status').textContent,/download opened instead/);
 snapshot='<svg data-pose="other-frame" data-transform="custom"/>';
 vm.runInContext('invalidateImage();playing=true',context);
 await events.get('download:click')();
 assert.equal(calls.at(-1),snapshot);assert.equal(downloads.at(-1),'Example-Hero.png');assert.equal(vm.runInContext('playing',context),false);
 vm.runInContext('invalidateImage()',context);assert.equal($('share').disabled,false);assert.equal($('download').disabled,false);assert.equal($('prepared-download').hidden,true);
 // The only renderer is fixed 2x Canvas, even if construction fails.
 // Old choices cannot switch the renderer or mount SVG markup.
 assert.equal(nodes.has('preview-renderer'),false);
 const stageNode=$('stage');let mountedSVG=0;
 Object.defineProperty(stageNode,'innerHTML',{set(){mountedSVG++}});
 context.resetItemCache=()=>{};context.geometryBank=null;context.sceneEpoch=0;context.relativeFrame=0;context.itemTime=0;context.prepareItems=()=>{};
 vm.runInContext('renderPreview()',context);
 assert.equal(mountedSVG,0);assert.match($('renderer-status').textContent,/Canvas 2D · error/);
 context.CanvasCharacterPreview=class{constructor(){throw Error('no Canvas context')}};
 vm.runInContext('renderPreview()',context);
 assert.equal(mountedSVG,0);assert.match($('error').textContent,/no Canvas context/);
 let instance;context.CanvasCharacterPreview=class{constructor(stage,callbacks){this.callbacks=callbacks;this.surface={width:2640,height:1680};instance=this}request(){}dispose(){}pause(){}};
 vm.runInContext('renderPreview()',context);
 instance.callbacks.onCommit(0,0);assert.match($('renderer-status').textContent,/Canvas 2D · 2640 × 1680/);
 instance.callbacks.onError(Error('decode failure'));
 assert.equal(mountedSVG,0);assert.match($('error').textContent,/decode failure/);
 vm.runInContext('disposeCanvasPreview()',context);
  const changes=[];context.assets={pet:{},misc:{},weapon:{},cape:{},hair:{},armor:{}};context.visibility={pet:true,misc:true,weapon:true,cape:true,hair:true,armor:true,head:true};context.changes=changes;
 vm.runInContext('renderPreview=()=>changes.push({backgroundVisible,...visibility});refreshExport=()=>changes.push("export");syncVisibilityControls()',context);
 for(const slot of ['pet','misc','weapon','cape','hair','armor','head']){events.get('show-'+slot+':change')({target:{checked:false}});assert.equal(context.visibility[slot],false);assert.equal($('show-'+slot).checked,false);}
 events.get('show-background:change')({target:{checked:false}});assert.equal($('backgroundMode').disabled,true);
 assert.deepEqual({...changes.at(-2)},{backgroundVisible:false,pet:false,misc:false,weapon:false,cape:false,hair:false,armor:false,head:false});assert.equal(changes.at(-1),'export');
 events.get('show-background:change')({target:{checked:true}});assert.equal($('backgroundMode').disabled,false);
 vm.runInContext("current.headKind='Helm';syncVisibilityControls()",context);assert.equal($('head-visibility-label').textContent,'Helm');
 for(const slot of ['cape','hair']){events.get('show-'+slot+':change')({target:{checked:true}});assert.equal(context.visibility[slot],true);}
 vm.runInContext("current.headKind='Hair';syncVisibilityControls()",context);assert.equal($('head-visibility-label').textContent,'Hair');
 $('player-scale').value='150';events.get('player-scale:input')();assert.equal(context.state.zoom,1.5);
 $('player-rotation').value='25';events.get('player-rotation:input')();assert.equal(context.state.rotation,25);
 events.get('player-flip:click')();assert.equal(context.state.flip,false);
 events.get('stage:pointerdown')({pointerId:1,button:0,clientX:100,clientY:100,preventDefault(){}});
 events.get('stage:pointermove')({pointerId:1,clientX:120,clientY:80});
 events.get('stage:pointerup')({pointerId:1});assert.equal(context.state.dx,400);assert.equal(context.state.dy,-400);
 events.get('show-pet:change')({target:{checked:true}});assert.equal($('move-target').value,'both');$('move-target').value='pet';events.get('move-target:change')();
 events.get('stage:pointerdown')({pointerId:2,button:0,clientX:100,clientY:100,preventDefault(){}});
 events.get('stage:pointermove')({pointerId:2,clientX:90,clientY:110});
 events.get('stage:pointerup')({pointerId:2});assert.equal(context.state.petDx,-200);assert.equal(context.state.petDy,200);assert.equal(context.state.dx,400);
 $('player-scale').value='125';events.get('player-scale:input')();assert.equal(context.state.petZoom,1.25);assert.equal(context.state.zoom,1.5);
 $('player-rotation').value='30';events.get('player-rotation:input')();assert.equal(context.state.petRotation,30);assert.equal(context.state.rotation,25);
 events.get('player-flip:click')();assert.equal(context.state.petFlip,false);assert.equal(context.state.flip,false);
 $('move-target').value='both';events.get('move-target:change')();
 events.get('stage:pointerdown')({pointerId:3,button:0,clientX:100,clientY:100,preventDefault(){}});
 events.get('stage:pointermove')({pointerId:3,clientX:110,clientY:105});
 events.get('stage:pointerup')({pointerId:3});assert.equal(context.state.dx,600);assert.equal(context.state.dy,-300);assert.equal(context.state.petDx,0);assert.equal(context.state.petDy,300);
 $('player-scale').value='120';events.get('player-scale:input')();assert.ok(Math.abs(context.state.zoom-1.8)<1e-9);assert.ok(Math.abs(context.state.petZoom-1.5)<1e-9);
 $('player-rotation').value='20';events.get('player-rotation:input')();assert.equal(context.state.rotation,45);assert.equal(context.state.petRotation,50);
 events.get('player-flip:click')();assert.equal(context.state.flip,true);assert.equal(context.state.petFlip,true);
 vm.runInContext('profileColors={...COLOR_DEFAULTS};Object.assign(state,profileColors);syncColourControls()',context);
 $('color-base').value='#123456';events.get('color-base:change')();assert.equal(context.state.base,'#123456');assert.equal(changes.at(-1),'export');
 $('color-eyes').value='#abcdef';events.get('color-eyes:change')();assert.equal(context.state.eyes,'#abcdef');
 events.get('color-reset:click')();assert.equal(context.state.base,palette.base);assert.equal(context.state.eyes,palette.eyes);
 events.get('player-reset:click')();assert.equal(context.state.petDx,0);assert.equal(context.state.petDy,0);assert.equal(context.state.dx,0);assert.equal(context.state.dy,0);assert.equal(context.state.zoom,1);assert.equal(context.state.rotation,0);assert.equal(context.state.flip,true);

 for(const target of ['player','pet','both']){
  $('move-target').value=target;
  for(const sign of [-1,1]){
   events.get('stage:pointerdown')({pointerId:9,button:0,clientX:100,clientY:100,preventDefault(){}});
   events.get('stage:pointermove')({pointerId:9,clientX:100+sign*800,clientY:100+sign*500});
   events.get('stage:pointerup')({pointerId:9});
   assert.equal(context.state.dx,target==='pet'?0:sign*16000);
   assert.equal(context.state.petDy,target==='player'?0:sign*10000);
   events.get('player-reset:click')();
   assert.equal(context.state.dx,0);assert.equal(context.state.petDy,0);
  }
 }
 // Only the requested source animations appear, in the requested order.
 const options=[];$('animation-select').append=option=>options.push({name:option.textContent,value:option.value});
 context.rig={clips:['Dance','Fight','Jump','mountWalk','Idle','Walk','PolearmFight'].map(name=>({name}))};
 context.clip=context.rig.clips[4];context.resetItemCache=()=>{};context.clickStates=new Map();context.itemStates={};context.relativeFrame=0;context.itemTime=0;
 vm.runInContext('syncAnimations()',context);
 assert.deepEqual(options,[{name:'Idle',value:'4'},{name:'Walk',value:'5'},{name:'Jump',value:'2'},{name:'Fight',value:'1'}]);
 assert.equal($('animation-select').value,'4');
 $('animation-select').value='0';events.get('animation-select:change')();assert.equal(context.clip.name,'Idle');
 $('animation-select').value='1';events.get('animation-select:change')();assert.equal(context.clip.name,'Fight');

 // Resolve the same Fight menu item using each equipped weapon category.
 const poses=JSON.parse(await fs.readFile(new URL('../public/poses.json',import.meta.url),'utf8'));
 context.rig=poses;
 for(const [type,expected] of [['Sword','Fight'],['Dagger','DuelWield/DaggerFight'],['Shield','Sword/ShieldFight'],['Gauntlets','FistweaponFight'],['Staff','PolearmFight'],['Bow','RangedFight'],['Rifle','RifleFight'],[null,'UnarmedFight']]){
  context.assets.weapon=type?{weaponType:type}:null;
  const index=vm.runInContext("availableAnimations(rig).find(x=>x.name==='Fight').index",context);
  assert.equal(poses.clips[index].name,expected);
 }
 context.clip=poses.clips.find(c=>c.name==='Jump');
 context.clipDuration=()=>context.clip.end-context.clip.start;
 const seeks=[];context.seeks=seeks;
 vm.runInContext('canvasPreview={pause(){},request(...args){seeks.push(args)}};syncAnimations()',context);
 assert.equal($('frame-slider').max,'33');
 $('frame-slider').value='19';events.get('frame-slider:input')();
 assert.deepEqual(Array.from(seeks[0]),[18,18/24,'seek']);
 assert.equal($('frame-count').textContent,'19 / 33');
 assert.equal(vm.runInContext('playing',context),false);

 // Canvas mode exports an original vector snapshot, not preview-resolution pixels.
 const canvasExports=[];context.canvasExports=canvasExports;
 vm.runInContext(`canvasPreview={committed:{frame:1},pause(){},async whenIdle(){}};
 createAnimatedScene=()=>'<svg width="2200" height="1400" data-source="vectors"/>';
 svgToPNG=async svg=>{canvasExports.push(svg);return new Blob(['full-resolution png'],{type:'image/png'})};
 geometryBank=null;resetItemCache=()=>{};
 `,context);
 await vm.runInContext('prepareImage()',context);
 assert.deepEqual(canvasExports,['<svg width="2200" height="1400" data-source="vectors"/>']);
 assert.match($('image-status').textContent,/2200 × 1400/);

 vm.runInContext("stage.parentElement.style={};refreshVisibleScene=()=>{};createAnimatedScene=(w,h)=>w+'x'+h",context);
 $('canvas-size').value='1080x1920';events.get('canvas-size:change')();
 await vm.runInContext('prepareImage()',context);
 assert.equal(canvasExports.at(-1),'1080x1920');
 assert.equal($('stage').parentElement.style.aspectRatio,'1080 / 1920');
 vm.runInContext('applySize(4096,4096)',context);
 assert.match($('size-info').textContent,/8,388,608/);
 assert.equal(vm.runInContext('SHARE_W',context),1080);
 $('canvas-width').value='731';$('canvas-height').value='863';
 events.get('custom-size:submit')({preventDefault(){}});
 await vm.runInContext('prepareImage()',context);
 assert.equal(canvasExports.at(-1),'731x863');
});
