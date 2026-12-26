import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createServer,parseCharPage,profileFromVars,profileBackground} from '../server.mjs';
test('profile normalization preserves visible slots and all six colours',()=>{
 const vars={strName:'Example Hero',strGender:'M',intLevel:'100',strClassName:'Example',strClassFile:'classes/M/example.swf',strClassLink:'Example',strCustWeaponFile:'items/swords/example.swf',strCustWeaponName:'Example sword',strPetFile:'examplePet.swf',strGroundFile:'exampleGround.swf',intColorSkin:'16764057',intColorHair:'5383936',intColorEye:'65280',intColorBase:'255',intColorTrim:'16711680',intColorAccessory:'16737792',bgindex:'h'};
 const html='<param name="flashvars" value="'+new URLSearchParams(vars).toString().replaceAll('&','&amp;')+'">';
 const p=profileFromVars(parseCharPage(html));assert.equal(p.name,'Example Hero');assert.equal(p.colors.base,'#0000ff');assert.equal(p.colors.trim,'#ff0000');assert.equal(p.items.pet.path,'items/pets/examplePet.swf');assert.equal(p.items.misc.path,'items/grounds/exampleGround.swf');assert.equal(p.items.weapon.name,'Example sword');assert.equal(profileBackground('h').index,17);
});
test('viewer routes require a same-origin session and restrict assets to the selected profile',async()=>{
 const served=[],characterCalls=[];
 const s=createServer({siteOrigin:null,loadCharacter:async name=>{characterCalls.push(name);return {name,items:{armor:{path:'classes/M/example.swf'},weapon:{path:'items/swords/example.swf'}},background:profileBackground('w')}},loadAsset:async file=>{served.push(file);return Buffer.from('FWS test')}});await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));const url='http://127.0.0.1:'+s.address().port;
 try{
  const page=await fetch(url+'/'),cookie=page.headers.get('set-cookie'),html=await page.text(),token=html.match(/name="viewer-token" content="([a-f0-9]{64})"/)?.[1];
  assert.ok(token);assert.doesNotMatch(html,/id="preview-renderer"/);assert.match(cookie,/HttpOnly; SameSite=Strict/);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  assert.equal(page.headers.get('access-control-allow-origin'),null);assert.equal(page.headers.get('cross-origin-resource-policy'),'same-origin');
  for(const p of ['/style.css','/renderer.js','/canvas-preview.js','/app.js','/poses.json'])assert.equal((await fetch(url+p)).status,200,p);
  assert.equal((await fetch(url+'/map-viewer')).status,404);assert.equal((await fetch(url+'/gif-worker.js')).status,404);
  assert.equal((await fetch(url+'/api/v3/character?name=Example')).status,403);
  const headers={Cookie:cookie.split(';')[0],'X-Viewer-Token':token,'Sec-Fetch-Site':'same-origin',Referer:url+'/'};
  const request=(path,h={})=>fetch(url+path,{headers:{...headers,...h}});
  assert.equal((await request('/api/v3/character?name=Example',{'Sec-Fetch-Site':'cross-site',Origin:'https://evil.example'})).status,403);
  assert.equal((await request('/api/v3/character?name=Example',{'Sec-Fetch-Site':'same-site'})).status,403);
  assert.equal((await request('/api/v3/character?name=Example',{Origin:'https://evil.example'})).status,403);
  assert.equal((await request('/api/v3/character?name=Example',{'X-Viewer-Token':'0'.repeat(64)})).status,403);
  assert.equal((await fetch(url+'/api/v3/character?name=Example',{method:'OPTIONS',headers:{Origin:'https://evil.example','Access-Control-Request-Headers':'x-viewer-token'}})).status,405);
  assert.equal((await request('/api/asset?path='+encodeURIComponent('https://elsewhere.com/a.swf'))).status,400);
  assert.equal((await request('/api/v3/character?name=')).status,400);
  assert.equal((await request('/api/asset?path=classes/M/example.swf')).status,403);
  assert.equal((await request('/api/v3/character?name=Example')).status,200);
  assert.deepEqual(characterCalls,['Example']);
  assert.equal((await request('/api/asset?path=classes/M/example.swf')).status,200);
  assert.equal((await request('/api/background?index=32')).status,200);
  assert.equal((await request('/api/asset?path=items/swords/other.swf')).status,403);
  assert.equal((await request('/api/background?index=31')).status,403);
  assert.deepEqual(served,['classes/M/example.swf','etc/chardetail/bgs/cp-bg32.swf']);
  const second=await fetch(url+'/'),secondCookie=second.headers.get('set-cookie');
  assert.equal((await request('/api/v3/character?name=Example',{Cookie:secondCookie.split(';')[0]})).status,403);
  for(let i=1;i<19;i++)assert.equal((await request('/api/v3/character?name=Example')).status,200);
  assert.equal((await request('/api/v3/character?name=Example')).status,429);
 }finally{await new Promise(resolve=>s.close(resolve))}
});
test('deployment enforces the configured host and HTTPS session cookie',async()=>{
 const s=createServer({siteOrigin:'https://viewer.example.test'});
 await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+s.address().port;
 try{
  assert.equal((await fetch(url+'/')).status,403);
  const getHost=host=>new Promise((resolve,reject)=>http.get(url+'/',{headers:{Host:host}},res=>{res.resume();res.on('end',()=>resolve({status:res.statusCode,cookie:res.headers['set-cookie']?.[0]}))}).on('error',reject));
  const page=await getHost('viewer.example.test');
  assert.equal(page.status,200);assert.match(page.cookie,/^__Host-aqw-viewer=.*; Secure$/);
  assert.equal((await getHost('different.example.test')).status,403);
 }finally{await new Promise(resolve=>s.close(resolve))}
});

