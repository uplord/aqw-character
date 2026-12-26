import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const DIR=path.dirname(fileURLToPath(import.meta.url)),PORT=Number(process.env.PORT||4185),HOST=process.env.HOST||'127.0.0.1',VERSION='1.17.0';
const PROFILE_ORIGIN='https://account.aq.com',ASSET_ORIGIN='https://game.aq.com',ASSET_BASE='/game/gamefiles/';
import {backgroundByIndex,profileBackground,parseCharPage,profileFromVars,validAssetPath,BACKGROUND_PATHS} from './public/profile.js';
export {backgroundByIndex,profileBackground,parseCharPage,profileFromVars};
const profileCache=new Map();
// Bound actual Buffer bytes, not just item count. A large cache entry can
// otherwise occupy as much memory as dozens of small equipment files.
export function createAssetCache(maxBytes=24*1024*1024,maxEntries=32,clock=Date.now){
 const items=new Map();let bytes=0;
 function drop(key){const item=items.get(key);if(item){bytes-=item.value.length;items.delete(key)}}
 function prune(){const now=clock();for(const [key,item] of items)if(item.expires<=now)drop(key)}
 return {
  get(key){prune();const item=items.get(key);if(item){items.delete(key);items.set(key,item);return item.value}},
  set(key,value,ttl){prune();drop(key);if(!maxEntries||!maxBytes||value.length>maxBytes)return;
   while(items.size>=maxEntries||bytes+value.length>maxBytes)drop(items.keys().next().value);
   items.set(key,{value,expires:clock()+ttl});bytes+=value.length},
  get bytes(){return bytes},get size(){return items.size},prune
 }
}
const configuredCacheMB=Number(process.env.ASSET_CACHE_MB??24);
const assetCache=createAssetCache((Number.isFinite(configuredCacheMB)?Math.max(0,Math.min(128,configuredCacheMB)):24)*1024*1024);
const assetInFlight=new Map();
const cacheSweep=setInterval(()=>{assetCache.prune();for(const [key,item] of profileCache)if(item.expires<=Date.now())profileCache.delete(key)},60_000);cacheSweep.unref();

const MAX_PROFILE=2_000_000,MAX_ASSET=25_000_000;
function cachePut(cache,key,value,ttl,max){cache.set(key,{value,expires:Date.now()+ttl});while(cache.size>max)cache.delete(cache.keys().next().value)}
function cacheRead(cache,key){let x=cache.get(key);if(x&&x.expires>Date.now())return x.value;if(x)cache.delete(key)}
function aqwFailure(code,message,status=502,upstreamStatus){
 return Object.assign(new Error(message),{aqwCode:code,status,upstreamStatus});
}
async function fetchBuffer(url,maxBytes){
 const profile=url.origin===PROFILE_ORIGIN;
 const signal=AbortSignal.timeout(16000);
 let target=url;
 for(let hop=0;hop<=3;hop++){
  const response=await fetch(target,{signal,redirect:'manual',headers:{
   'User-Agent':'AQWCharacterShare/1.17.0 (public profile viewer)',
   Accept:profile?'text/html,application/xhtml+xml':'application/octet-stream, */*'
  }});
  if([301,302,303,307,308].includes(response.status)){
   await response.body?.cancel();
   const location=response.headers.get('location');
   const next=location?new URL(location,target):null;
   if(!next||next.origin!==url.origin||next.username||next.password||hop===3||
      (profile?!/^\/charpage\/?$/i.test(next.pathname):!next.pathname.startsWith(ASSET_BASE))){
    throw aqwFailure('AQW_REDIRECT','AQW returned an unexpected redirect.',502,response.status);
   }
   target=next;continue;
  }
  if(!response.ok){
   await response.body?.cancel();
   const n=response.status;
   throw aqwFailure('AQW_HTTP_'+n,n===404?'Player or item not found.':n===429?'AQW is limiting requests. Please wait before trying again.':'AQW returned HTTP '+n+'.',n===404||n===429?n:502,n);
  }
  const tooLarge=()=>aqwFailure('AQW_SIZE','AQW response exceeded the size limit.',413);
  if(Number(response.headers.get('content-length'))>maxBytes){await response.body?.cancel();throw tooLarge()}
  if(!response.body)throw aqwFailure('AQW_EMPTY','AQW returned an empty response.');
  const chunks=[];let total=0;
  for await(const chunk of response.body){
   total+=chunk.byteLength;if(total>maxBytes)throw tooLarge();
   chunks.push(chunk);
  }
  return Buffer.concat(chunks);
 }
}
function send(res,status,value,type='application/json; charset=utf-8'){let body=Buffer.isBuffer(value)?value:type.includes('json')?JSON.stringify(value):value;res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Length':Buffer.byteLength(body)});res.end(body)}
async function character(name,fresh=false){name=name?.trim();if(!name||name.length>60||/[\x00-\x1f\x7f]/.test(name))throw Object.assign(Error('Enter a valid player name.'),{status:400});const key=name.toLowerCase(),cached=fresh?null:cacheRead(profileCache,key);if(cached)return cached;const url=new URL('/CharPage',PROFILE_ORIGIN);url.searchParams.set('id',name);const html=(await fetchBuffer(url,MAX_PROFILE)).toString('utf8');let vars,profile;
 try{vars=parseCharPage(html)}catch{
  if(/player not found|character not found|no such character/i.test(html))throw aqwFailure('AQW_NOT_FOUND','Player not found.',404);
  throw aqwFailure('AQW_PAGE_FORMAT','AQW did not return readable character data.');
 }
 try{profile=profileFromVars(vars)}catch{
  throw aqwFailure('AQW_EQUIPMENT','AQW returned a profile without compatible armour data.');
 }
 cachePut(profileCache,key,profile,45_000,100);return profile}
async function asset(assetPath){if(!validAssetPath(assetPath))throw Object.assign(Error('Only public game SWF asset paths are allowed.'),{status:400});assetPath=BACKGROUND_PATHS.get(assetPath.toLowerCase())||assetPath;const cached=assetCache.get(assetPath);if(cached)return cached;
 if(assetInFlight.has(assetPath))return assetInFlight.get(assetPath);
 const pending=(async()=>{const url=new URL(ASSET_BASE+assetPath.split('/').map(encodeURIComponent).join('/'),ASSET_ORIGIN);const bytes=await fetchBuffer(url,MAX_ASSET);if(bytes.length<8||!['CWS','FWS','ZWS'].includes(bytes.subarray(0,3).toString('ascii')))throw Error('The server did not return a SWF for this asset.');assetCache.set(assetPath,bytes,300_000);return bytes})();
 assetInFlight.set(assetPath,pending);try{return await pending}finally{assetInFlight.delete(assetPath)}}

const STATIC=new Map([
 ['/', ['index.html','text/html; charset=utf-8']],
 ['/index.html',['index.html','text/html; charset=utf-8']],
 ['/style.css',['style.css','text/css; charset=utf-8']],
 ['/profile.js',['profile.js','text/javascript; charset=utf-8']],
 ['/renderer.js',['renderer.js','text/javascript; charset=utf-8']],
 ['/canvas-preview.js',['canvas-preview.js','text/javascript; charset=utf-8']],
 ['/app.js',['app.js','text/javascript; charset=utf-8']],
 ['/poses.json',['poses.json','application/json; charset=utf-8']],
 ['/character-body.swf',['character-body.swf','application/x-shockwave-flash']],
]);
// Public-browser isolation: origin checks alone are not authentication.
// A token is minted only for the served viewer page, tied to a Strict,
// HttpOnly session cookie, and every asset is scoped to a looked-up profile.
const SESSION_MS=2*60*60*1000,MAX_SESSIONS=4000,WINDOW_MS=60_000;
function canonicalSiteOrigin(value){
 if(!value)return null;
 const u=new URL(value);
 if(u.username||u.password||u.pathname!=='/'||u.search||u.hash||!['https:','http:'].includes(u.protocol))throw Error('SITE_ORIGIN must be a full origin, for example https://viewer.example.com');
 if(u.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(u.hostname))throw Error('SITE_ORIGIN must use HTTPS outside localhost.');
 return u.origin;
}
function getRequestOrigin(req,configured){
 const host=req.headers.host;
 if(!host||typeof host!=='string')return null;
 if(configured)return host.toLowerCase()===new URL(configured).host.toLowerCase()?configured:null;
 const port=req.socket.localPort;
 return ['localhost','127.0.0.1','[::1]'].some(h=>host.toLowerCase()===h+':'+port||port===80&&host.toLowerCase()===h)?'http://'+host:null;
}
function sameOriginRequest(req,origin){
 const h=req.headers,site=h['sec-fetch-site'],mode=h['sec-fetch-mode'],dest=h['sec-fetch-dest'],source=h.origin,referer=h.referer;
 if(site&&site!=='same-origin')return false;
 if(mode&&!['cors','same-origin'].includes(mode))return false;
 if(dest&&dest!=='empty')return false;
 if(source&&source!==origin)return false;
 if(referer){try{if(new URL(referer).origin!==origin)return false}catch{return false}}
 return site==='same-origin'||source===origin||!!referer;
}
function sessionCookie(req,name){
 const match=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='));
 const value=match?.slice(name.length+1);return value&&/^[a-f0-9]{64}$/.test(value)?value:null;
}
function tokenMatch(expected,value){
 return typeof value==='string'&&/^[a-f0-9]{64}$/.test(value)&&timingSafeEqual(Buffer.from(expected,'hex'),Buffer.from(value,'hex'));
}
function createRateLimiter(maxKeys=5000){
 const entries=new Map();
 return (key,limit)=>{
  const now=Date.now();let item=entries.get(key);
  if(!item||item.until<=now){
   if(entries.size>=maxKeys){for(const [k,v] of entries)if(v.until<=now)entries.delete(k);if(entries.size>=maxKeys)return false}
   item={count:0,until:now+WINDOW_MS};entries.set(key,item);
  }
  return ++item.count<=limit;
 };
}
function securityHeaders(res){
 res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 res.setHeader('X-Frame-Options','DENY');
 res.setHeader('Referrer-Policy','same-origin');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://account.aq.com https://game.aq.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
}
function rejectRate(res){res.setHeader('Retry-After','60');return send(res,429,{error:'Too many requests. Please try again in a minute.'})}
export function createServer({siteOrigin=process.env.SITE_ORIGIN,loadCharacter=character,loadAsset=asset}={}){
 const configured=canonicalSiteOrigin(siteOrigin),sessions=new Map(),ipLimit=createRateLimiter(),sessionLimit=createRateLimiter(MAX_SESSIONS*2),globalLimit=createRateLimiter(10);
 let active=0;
 function sessionFor(req,origin){
  const secure=origin.startsWith('https:'),name=secure?'__Host-aqw-viewer':'aqw-viewer',id=sessionCookie(req,name),session=id?sessions.get(id):null;
  return {name,secure,id,session:session&&session.expires>Date.now()&&session.origin===origin?session:null};
 }
 function issueSession(req,res,origin){
  let {name,secure,id,session}=sessionFor(req,origin);
  if(!session){
   if(!ipLimit('new:'+req.socket.remoteAddress,120)||!globalLimit('new',1000))return null;
   for(const [key,v] of sessions)if(v.expires<=Date.now())sessions.delete(key);
   if(sessions.size>=MAX_SESSIONS)return null;
   id=randomBytes(32).toString('hex');session={id,token:randomBytes(32).toString('hex'),origin,expires:Date.now()+SESSION_MS,allowed:new Map()};sessions.set(id,session);
  }
  res.setHeader('Set-Cookie',name+'='+id+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+Math.max(1,Math.ceil((session.expires-Date.now())/1000))+(secure?'; Secure':''));
  return session;
 }
 function rememberAssets(session,profile){
  const paths=[...Object.values(profile.items||{}).map(x=>x?.path),profile.background?.path].filter(validAssetPath);
  for(const file of paths){session.allowed.delete(file);session.allowed.set(file,Date.now()+SESSION_MS)}
  while(session.allowed.size>128)session.allowed.delete(session.allowed.keys().next().value);
 }
 function canReadAsset(session,file){return (session.allowed.get(file)||0)>Date.now()}
 return http.createServer(async(req,res)=>{
  securityHeaders(res);
  try{
   const origin=getRequestOrigin(req,configured);
   if(!origin||!req.url?.startsWith('/')||req.url.startsWith('//'))return send(res,403,{error:'This host is not configured for the viewer.'});
   if(req.method!=='GET')return send(res,405,{error:'Method not allowed.'});
   const u=new URL(req.url,origin);
   if(u.origin!==origin)return send(res,403,{error:'Invalid viewer request origin.'});
   if(u.pathname.startsWith('/api/')){
    // No CORS allowance is sent, even for errors or preflight requests.
    if(!ipLimit('api:'+req.socket.remoteAddress,1200)||!globalLimit('api',4000))return rejectRate(res);
    if(!sameOriginRequest(req,origin))return send(res,403,{error:'API requests are restricted to the viewer site.'});
    const {session}=sessionFor(req,origin);
    if(!session||!tokenMatch(session.token,req.headers['x-viewer-token']))return send(res,403,{error:'Viewer session expired or unavailable. Reload the viewer page.'});
    if(!sessionLimit('api:'+session.id,200))return rejectRate(res);
    if(active>=8)return rejectRate(res);
    if(u.pathname==='/api/v3/character'){
     if(!sessionLimit('profile:'+session.id,20))return rejectRate(res);
     const name=u.searchParams.get('name')?.trim();if(!name||name.length>60||/[\x00-\x1f\x7f]/.test(name))return send(res,400,{error:'Enter a valid player name.'});
     active++;try{const profile=await loadCharacter(name,u.searchParams.get('fresh')==='1');rememberAssets(session,profile);return send(res,200,profile)}finally{active--}
    }
    if(u.pathname==='/api/asset'||u.pathname==='/api/background'){
     const file=u.pathname==='/api/background'?backgroundByIndex(u.searchParams.get('index'))?.path:u.searchParams.get('path');
     if(!validAssetPath(file))return send(res,400,{error:'Invalid public game SWF asset path.'});
     if(!canReadAsset(session,file))return send(res,403,{error:'This asset is not part of a character loaded in this viewer session.'});
     active++;try{return send(res,200,await loadAsset(file),'application/x-shockwave-flash')}finally{active--}
    }
    return send(res,404,{error:'Not found.'});
   }
   if(u.pathname==='/'||u.pathname==='/index.html'){
    const session=issueSession(req,res,origin);if(!session)return rejectRate(res);
    const html=await fs.readFile(path.join(DIR,'public','index.html'),'utf8');
    return send(res,200,html.replace('__VIEWER_TOKEN__',session.token),'text/html; charset=utf-8');
   }
   if(STATIC.has(u.pathname)){const [file,type]=STATIC.get(u.pathname);return send(res,200,await fs.readFile(path.join(DIR,'public',file)),type)}
   if(u.pathname==='/favicon.ico'){res.writeHead(204);return res.end()}
   return send(res,404,{error:'Not found.'});
  }catch(e){console.error(e.message);return send(res,e.status||502,{error:e.message||'Could not load the public character.'})}
 });
}
if(process.argv?.[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(!process.env.SITE_ORIGIN&&!['127.0.0.1','localhost','::1'].includes(HOST)){console.error('Set SITE_ORIGIN to your exact HTTPS site origin before binding externally.');process.exit(1)}
 const server=createServer(),url=process.env.SITE_ORIGIN||'http://127.0.0.1:'+PORT;
 server.on('error',e=>{console.error(e.code==='EADDRINUSE'?'That port is in use. Try PORT=4186 npm start.':e.message);process.exitCode=1});
 server.listen(PORT,HOST,()=>{console.log('Character Share: '+url);if(process.argv.includes('--open')&&process.platform==='darwin'){const child=spawn('open',[url],{stdio:'ignore',detached:true});child.on('error',()=>{});child.unref()}});
}
export {character,asset,validAssetPath,sameOriginRequest};
