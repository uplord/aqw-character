import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {character,asset,validAssetPath,sameOriginRequest,backgroundByIndex} from '../server.mjs';
const common={'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff'};
const fail=(status,error)=>Response.json({error},{status,headers:common});
const pending=new Map();
const sign=(key,origin,id,data)=>createHmac('sha256',key).update([origin,id,data].join('|')).digest('hex');
export async function handle(req,key,kind,loadProfile=character,loadAsset=asset){
 const u=new URL(req.url),headers=Object.fromEntries(req.headers);
 if(req.method!=='GET')return fail(405,'GET only.');
 if(!sameOriginRequest({headers},u.origin))return fail(403,'Open the viewer on this site.');
 const token=headers['x-viewer-token']||'';
 const cookie=headers.cookie?.match(/(?:^|;\s*)__Host-aqw-viewer=([a-f0-9]{64})(?:;|$)/)?.[1];
 try{
  if(kind==='profile'){
   if(u.pathname!=='/api/v3/character'||token!=='netlify-viewer')return fail(403,'Reload the viewer.');
   const name=u.searchParams.get('name')?.trim();
   if(!name||name.length>60||/[\x00-\x1f\x7f]/.test(name))return fail(400,'Enter a valid player name.');
   const slug=name.toLowerCase();
   if(!pending.has(slug)){
    if(pending.size>=8)return fail(429,'Please try again shortly.');
    pending.set(slug,Promise.resolve().then(()=>loadProfile(name)).finally(()=>pending.delete(slug)));
   }
   const profile=await pending.get(slug);
   const paths=[...Object.values(profile.items).map(item=>item?.path),profile.background?.path].filter(validAssetPath);
   const id=cookie||randomBytes(32).toString('hex');
   const data=Buffer.from(JSON.stringify({expires:Date.now()+7200000,paths})).toString('base64url');
   return Response.json(profile,{headers:{...common,'Set-Cookie':'__Host-aqw-viewer='+id+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200','X-Asset-Grant':data+'.'+sign(key,u.origin,id,data)}});
  }
  const file=u.pathname==='/api/asset'?u.searchParams.get('path'):u.pathname==='/api/background'?backgroundByIndex(u.searchParams.get('index'))?.path:null;
  if(!validAssetPath(file))return fail(400,'Invalid asset path.');
  if(!cookie||!/^[-_a-zA-Z0-9]{1,7000}\.[a-f0-9]{64}$/.test(token))return fail(403,'Load a player first.');
  const [data,mac]=token.split('.');
  if(!timingSafeEqual(Buffer.from(mac),Buffer.from(sign(key,u.origin,cookie,data))))return fail(403,'Reload the player.');
  const grant=JSON.parse(Buffer.from(data,'base64url'));
  if(grant.expires<=Date.now()||!grant.paths.includes(file))return fail(403,'Asset unavailable for this profile.');
  const bytes=await loadAsset(file);
  if(bytes.length>20000000)return fail(413,'Item exceeds the Netlify response limit.');
  const stream=new ReadableStream({start(controller){controller.enqueue(bytes);controller.close()}});
  return new Response(stream,{headers:{...common,'Content-Type':'application/octet-stream'}});
 }catch(e){
  const network=e.cause?.code||e.code;
  const timeout=e.name==='TimeoutError'||['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT'].includes(network);
  const code=e.aqwCode||(timeout?'AQW_TIMEOUT':network?'AQW_CONNECTION':'VIEWER_ERROR');
  const status=e.aqwCode?e.status:timeout?504:502;
  const message=e.aqwCode?e.message:timeout?'The connection to AQW timed out.':network?'The viewer could not connect to AQW.':'The viewer could not process the response.';
  console.error('Viewer lookup failed',JSON.stringify({kind,code,status,upstream:e.upstreamStatus,network,name:e.name,at:e.stack?.split('\n').find(line=>line.trim().startsWith('at '))?.trim().slice(0,180)}));
  return Response.json({error:message+' ('+code+')',code},{status,headers:common});
 }
}
