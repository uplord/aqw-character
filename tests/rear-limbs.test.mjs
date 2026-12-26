import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

test('black silhouette affects the far limbs only, retaining the original alpha',async()=>{
 const context=vm.createContext({window:null,document:{getElementById:()=>({})}});context.window=context;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),context);
 const result=vm.runInContext(`(()=>{
  const names=['backshoulder','backhand','backthigh','backshin','backfoot','frontshoulder','fronthand','frontthigh','frontshin','frontfoot','head','chest','hip','weapon','cape','backrobe'];
  const frame=names.map((name,depth)=>({name,depth,matrix:[1,0,0,1,depth,0],opacity:name==='backhand'?.5:1}));
  rig={frames:[frame]};clip={start:0,end:1};state.rearArmLayer='original';
  return {markup:poseMarkup(0),filter:REAR_LIMB_FILTER};
 })()`,context);
 const uses=[...result.markup.matchAll(/<use[^>]*>/g)].map(x=>x[0]);
 assert.equal(uses.filter(x=>x.includes('filter="url(#rear-limb-silhouette)"')).length,5);
 for(const slot of ['backshoulder','backhand','backthigh','backshin','backfoot'])assert.match(uses.find(x=>x.includes('#rig-'+slot+'-')),/filter="url\(#rear-limb-silhouette\)"/);
 assert.match(uses.find(x=>x.includes('#rig-backhand-')),/opacity="0.5"/);
 for(const slot of ['frontshoulder','fronthand','frontthigh','frontshin','frontfoot','head','chest','hip','weapon','cape','backrobe'])assert.doesNotMatch(uses.find(x=>x.includes('#rig-'+slot+'-')),/filter=/);
 assert.match(result.filter,/values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/);
});
