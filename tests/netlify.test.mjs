import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../netlify/api.mjs';
import {randomBytes} from 'node:crypto';
const key=randomBytes(32).toString('hex');
const profile={items:{armor:{path:'classes/M/Example.swf'}},background:null};
const request=(path,token,cookie='',site='same-origin')=>new Request('https://viewer.example'+path,{headers:{'X-Viewer-Token':token,'Sec-Fetch-Site':site,cookie}});
test('Netlify grant is bound to the profile, cookie and deployment',async()=>{
 const load=async()=>profile;
 const lookup='/api/v3/character?name=Example';
 assert.equal((await handle(request(lookup,'netlify-viewer','','cross-site'),key,'profile',load)).status,403);
 const response=await handle(request(lookup,'netlify-viewer'),key,'profile',load);
 assert.deepEqual(await response.json(),profile);
 const cookie=response.headers.get('set-cookie').split(';')[0],token=response.headers.get('x-asset-grant');
 const path='/api/asset?path=classes%2FM%2FExample.swf';
 const {handle:other}=await import('../netlify/api.mjs?other');
 const get=(url,auth,c,k=key)=>other(request(url,auth,c),k,'assets',load,async()=>Buffer.from('FWS test'));
 assert.equal(await (await get(path,token,cookie)).text(),'FWS test');
 assert.equal((await get(path,token,'')).status,403);
 assert.equal((await get(path,token,cookie,key+'x')).status,403);
 assert.equal((await get(path.replace('Example','Other'),token,cookie)).status,403);
 assert.equal((await get('/api/background?index=1',token,cookie)).status,403);
});

test('Netlify lookup follows only AQW profile redirects and distinguishes upstream errors',async t=>{
 const lookup=name=>handle(request('/api/v3/character?name='+name,'netlify-viewer'),key,'profile');
 const calls=[];
 const stub=t.mock.method(globalThis,'fetch',async url=>{
  calls.push(url.toString());
  if(calls.length===1)return new Response(null,{status:302,headers:{location:'/CharPage/?id=Uplord'}});
  return new Response('<param name="flashvars" value="strName=Uplord&strGender=M&strClassFile=Example.swf">');
 });
 const result=await lookup('Uplord');
 assert.equal(result.status,200);assert.equal((await result.json()).name,'Uplord');
 assert.deepEqual(calls,['https://account.aq.com/CharPage?id=Uplord','https://account.aq.com/CharPage/?id=Uplord']);
 stub.mock.mockImplementation(async()=>new Response(null,{status:302,headers:{location:'https://example.org/CharPage'}}));
 assert.equal((await (await lookup('Other')).json()).code,'AQW_REDIRECT');
 stub.mock.mockImplementation(async()=>new Response('private response body',{status:403}));
 const denial=await (await lookup('Denied')).json();
 assert.equal(denial.code,'AQW_HTTP_403');assert.doesNotMatch(denial.error,/private/);
 stub.mock.mockImplementation(async()=>{throw new DOMException('Timed out','TimeoutError')});
 assert.equal((await lookup('Timeout')).status,504);
 stub.mock.mockImplementation(async()=>new Response('<html></html>'));
 assert.equal((await (await lookup('Unknown')).json()).code,'AQW_PAGE_FORMAT');
});
