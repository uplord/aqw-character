import test from 'node:test';
import assert from 'node:assert/strict';
import {File} from 'node:buffer';
import {readProfile,artworkReader,artworkURL} from '../public/profile.js';
const page='<param name="FlashVars" value="strName=Example&amp;strGender=M&amp;strClassFile=Demo.swf&amp;strHairFile=Style.swf">';
test('direct profile requests are credential-free and limited to the listed equipment',async t=>{
 const calls=[];
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  assert.equal(options.credentials,'omit');assert.equal(options.mode,'cors');
  calls.push(url);return new Response(calls.length===1?page:'FWS test');
 });
 const info=await readProfile('Example');
 const read=artworkReader(info);
 await read(info.items.armor.path);
 await assert.rejects(read('items/other.swf'));
 assert.deepEqual(calls,['https://account.aq.com/CharPage?id=Example','https://game.aq.com/game/gamefiles/classes/M/Demo.swf']);
 assert.throws(()=>artworkURL('items/../private.swf'));
});
test('saved-page mode stays local even when optional equipment is missing',async t=>{
 const network=t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected request')});
 const info=await readProfile('',new File([page],'character.html'));
 const read=artworkReader(info,[new File(['CWS example'],'Demo.swf')]);
 assert.equal(await (await read(info.items.armor.path)).text(),'CWS example');
 await assert.rejects(read(info.items.head.path),/Style.swf/);
 assert.equal(network.mock.callCount(),0);
});
test('browser access failures offer the file fallback',async t=>{
 t.mock.method(globalThis,'fetch',async()=>{throw new TypeError('Failed to fetch')});
 await assert.rejects(readProfile('Example'),/saved page/);
});
