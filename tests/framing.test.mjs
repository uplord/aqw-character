import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
test('the viewer uses a fixed idle rig camera and half-width outlines, not outfit bounds',async()=>{
 const context=vm.createContext({window:null,document:{getElementById:()=>({})}});context.window=context;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),context);
 const result=vm.runInContext(`(()=>{
 state.flip=true;
 const first=rigTransform(),pet=petTransform();
 visibility.pet=false;visibility.misc=false;visibility.weapon=false;visibility.armor=false;
 const second=rigTransform();
 state.dx=99;state.dy=-100;state.zoom=.5;state.rotation=90;state.flip=false;const moved=rigTransform();
 const previous=swfStrokeWidth({width:36},{strokeScale:1.65,outlineWeight:1});
 const next=swfStrokeWidth({width:36},{strokeScale:1.65,outlineWeight:state.outlineWeight});
 return {first,pet,second,moved,previous,next,outline:CHARACTER_OUTLINE_WEIGHT};
 })()`,context);
 assert.equal(result.first,'translate(5850 6040) scale(-1.65 1.65)');assert.equal(result.first,result.second);assert.equal(result.pet,'translate(5300 5900) scale(-1.65 1.65)');assert.match(result.moved,/translate\(5949 5940\) rotate\(90 0 .*\) scale\(0.825 0.825\)/);
 assert.equal(result.next,result.previous*.5);assert.equal(result.outline,.5);
 const html=await fs.readFile(new URL('../public/index.html',import.meta.url),'utf8');
 assert.ok(html.includes('animation-select'));assert.ok(html.includes('show-head'));assert.ok(html.includes('move-target'));
});

test('both transforms preserve relative size, rotate and mirror spacing; pet-only transforms preserve the player',async()=>{
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})}});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 const result=vm.runInContext(`(()=>{
  resetPlacement();const before=rigTransform();
  changePlacement('pet','zoom',1.25);changePlacement('pet','rotation',30);changePlacement('pet','flip');const petOnly=petTransform(),unchanged=rigTransform()===before;
  const centers=()=>{const [px,py]=petPivot();return [CHARACTER_ORIGIN_X+state.dx,CHARACTER_BASELINE_Y+state.dy-1450*CHARACTER_SCALE*state.zoom,PET_ORIGIN_X+state.petDx+px,PET_BASELINE_Y+state.petDy+py]};
  const a=centers(),gap=x=>Math.hypot(x[2]-x[0],x[3]-x[1]);
  changePlacement('both','zoom',1.2);const b=centers(),size=[state.zoom,state.petZoom];
  changePlacement('both','rotation',90);const c=centers(),angles=[state.rotation,state.petRotation];
  changePlacement('both','flip');const d=centers(),flips=[state.flip,state.petFlip];
  const middle=x=>[(x[0]+x[2])/2,(x[1]+x[3])/2];
  resetPlacement('pet');const stateAfterReset=placementValues('pet');
  return {unchanged,petOnly,size,scaleRatio:gap(b)/gap(a),rotatedGap:gap(c)/gap(b),mirroredX:d[2]-d[0]+c[2]-c[0],centerMovement:Math.hypot(...middle(a).map((v,i)=>v-middle(c)[i])),angles,flips,stateAfterReset,shadow:shadowOffset([100,450])};
 })()`,ctx);
 assert.equal(result.unchanged,true);assert.match(result.petOnly,/rotate\(30\).*scale\(-1.25 1.25\)/);
 assert.deepEqual(Array.from(result.size),[1.2,1.5]);assert.ok(Math.abs(result.scaleRatio-1.2)<1e-9);
 assert.ok(Math.abs(result.rotatedGap-1)<1e-9);assert.ok(Math.abs(result.mirroredX)<1e-9);assert.ok(result.centerMovement<1e-9);
 assert.deepEqual(Array.from(result.angles),[90,120]);assert.deepEqual(Array.from(result.flips),[false,true]);
 assert.equal(result.stateAfterReset.zoom,1);assert.equal(result.stateAfterReset.rotation,0);assert.equal(result.stateAfterReset.flip,true);
 assert.equal(result.shadow,55);assert.ok(result.shadow<Math.max(100,450)-55);
});
