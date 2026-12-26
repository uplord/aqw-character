import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';
import {deflateSync,inflateSync} from 'node:zlib';

test('lossless mixed vector/bitmap fill preserves decoded RGB and alpha, clipping and placement',async()=>{
 const ctx=vm.createContext({window:null,document:{getElementById:()=>({})},Blob,Response,CompressionStream,DecompressionStream,Uint8Array,DataView});ctx.window=ctx;
 vm.runInContext(await fs.readFile(new URL('../public/renderer.js',import.meta.url),'utf8'),ctx);
 // Original lossless format: ARGB, premultiplied. Synthetic red half-alpha pixel, transparent pixel.
 ctx.data=Uint8Array.from(deflateSync(Buffer.from([128,128,0,0,0,0,0,0])));
 const result=await vm.runInContext(`(async()=>{
  const b=await decodeLosslessBitmap({width:2,height:1,format:5,alpha:true,data});
  const doc={bitmaps:new Map([[4,b]]),defs:new Map([[1,{type:'shape',fills:[{style:{t:65,id:4,mat:[20,0,0,20,0,0]},path:{d:'M0 0 L40 0 L40 20 Z'}}],lines:[]}]])};
  const r=new SVGRenderer('bitmap-'),art=r.symbol(doc,1,0,CX,{});
  return {url:b.url,art,defs:r.defs.join('')};
 })()`,ctx);
 const png=Buffer.from(result.url.split(',')[1],'base64');assert.equal(png.readUInt32BE(16),2);assert.equal(png.readUInt32BE(20),1);
 let p=8;const chunks=[];while(p<png.length){const len=png.readUInt32BE(p),kind=png.toString('ascii',p+4,p+8);if(kind==='IDAT')chunks.push(png.subarray(p+8,p+8+len));p+=12+len}
 assert.deepEqual([...inflateSync(Buffer.concat(chunks))],[0,255,0,0,128,0,0,0,0]);
 assert.match(result.defs,/<image id="bitmap-bitmap1" width="2" height="1" href="data:image\/png;base64,/);
 assert.match(result.art,/clip-path="url\(#bitmap-bmpclip2\)"/);assert.match(result.art,/matrix\(20 0 0 20 0 0\)/);
});
