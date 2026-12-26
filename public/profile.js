// Background indexes and filenames come from the supplied character viewer's
// public profile format. Restrict background requests to this known directory/list.
const BACKGROUND_FILES=['default','cp-doomwood.swf','cp-ledgermayne.swf','cp-lightguard.swf','cp-northernlights.swf','cp-sandsea.swf','cp-shadowfall.swf','cp-skyguard.swf','cp-void.swf','cp-yulgar.swf','cp-mogloween.swf','CP-Frostvale.swf','CP-Love.swf','cp-battleon2.swf','cp-chaos.swf','cp-river.swf','cp-whitemap.swf','CP-Underworld2r1.swf',...Array.from({length:18},(_,i)=>'cp-bg'+(18+i)+'.swf')];
const BACKGROUND_DIR='etc/chardetail/bgs/';
const BACKGROUND_PATHS=new Map(BACKGROUND_FILES.slice(1).map(f=>[(BACKGROUND_DIR+f).toLowerCase(),BACKGROUND_DIR+f]));
export function backgroundByIndex(value){
 const str=String(value??'');if(!/^(?:0|[1-9][0-9]?)$/.test(str))return null;
 return profileBackground(Number(str).toString(36)).index===null?null:profileBackground(Number(str).toString(36));
}
export function profileBackground(code){
 const value=String(code??'0').trim();
 const index=/^[0-9a-z]$/i.test(value)?parseInt(value,36):-1;
 if(index===0)return {index:0,name:'Default background',path:null};
 const file=BACKGROUND_FILES[index];
 if(!file)return {index:null,name:'Default background',path:null,warning:'Unrecognised profile backdrop: '+value.slice(0,12)};
 return {index,name:file.replace(/\.swf$/i,''),path:BACKGROUND_DIR+file};
}
function decodeEntity(s){return s.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi,(m,x)=>{let lower=x.toLowerCase();if(lower.startsWith('#')){let n=lower.startsWith('#x')?parseInt(lower.slice(2),16):parseInt(lower.slice(1),10);return Number.isFinite(n)&&n>=0&&n<=0x10ffff?String.fromCodePoint(n):m}return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>',nbsp:' '}[lower]||m})}
function parseAttrs(tag){let attrs={};for(const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))attrs[match[1].toLowerCase()]=decodeEntity(match[2]??match[3]);return attrs}
export function parseCharPage(html){for(const match of html.matchAll(/<(?:param|embed)\b[^>]*>/gi)){let a=parseAttrs(match[0]);let raw=a.name?.toLowerCase()==='flashvars'?a.value:a.flashvars;if(raw){let vars=Object.fromEntries(new URLSearchParams(raw));if(vars.strName&&vars.strGender)return vars}}throw Object.assign(new Error('No public character data was found. Check the player name.'),{status:404})}
function validAssetPath(s){if(typeof s!=='string'||s.length>350||!s.toLowerCase().endsWith('.swf')||s.includes('\\')||s.includes('%')||s.includes('?')||s.includes('#')||s.startsWith('/')||s.includes(':'))return false;if(BACKGROUND_PATHS.has(s.toLowerCase()))return true;let seg=s.split('/');return seg.length>=2&&['classes','hair','items'].includes(seg[0].toLowerCase())&&seg.every(x=>x.length&&x!=='.'&&x!=='..'&&!/[\x00-\x1f\x7f]/.test(x))}
const SLOT_FIELDS={
 armor:{custom:['strCustArmor'],normal:['strClass','strArmor'],title:'strArmorName'},
 weapon:{custom:['strCustWeapon'],normal:['strWeapon'],title:'strWeaponName'},
 cape:{custom:['strCustCape'],normal:['strCape'],title:'strCapeName'},
 helm:{custom:['strCustHelm'],normal:['strHelm'],title:'strHelmName'},
 hair:{custom:[],normal:['strHair'],title:'strHairName'},
 pet:{custom:['strCustPet'],normal:['strPet'],title:'strPetName'},
 misc:{custom:['strCustMisc','strCustGround'],normal:['strMisc','strGround','strGroundItem'],title:'strMiscName'}
};
function present(value){return typeof value==='string'&&value.trim()&&!/^(none|null|undefined)$/i.test(value.trim())}
function item(v,kind,gender){
 const config=SLOT_FIELDS[kind],prefix=[...config.custom,...config.normal].find(k=>present(v[k+'File']));
 if(!prefix)return null;
 let file=v[prefix+'File'].trim().replace(/^https:\/\/game\.aq\.com\/game\/gamefiles\//i,'').replace(/^\/?game\/gamefiles\//i,'');
 file=file.replace(/^\/(classes|hair|items)\//i,'$1/');
 const directories={armor:'classes/'+gender+'/',hair:'hair/'+gender+'/',pet:'items/pets/',misc:'items/grounds/',cape:'items/capes/',helm:'items/helms/'};
 if(!file.includes('/')&&directories[kind])file=directories[kind]+file;
 if(!validAssetPath(file))throw Error('Unsupported '+kind+' asset path.');
 return {path:file,name:(config.custom.includes(prefix)?v[prefix+'Name']:v[config.title]||v[prefix+'Name'])||file.split('/').pop(),link:v[prefix+'Link']||'',type:kind==='weapon'?v[prefix+'Type']||v.strWeaponType||'':''};
}
function colorHex(v,fallback){if(v==null||String(v).trim()==='')return fallback;const raw=String(v).trim();let n=/^#[a-f0-9]{6}$/i.test(raw)?parseInt(raw.slice(1),16):Number(raw);return Number.isInteger(n)&&n>=0&&n<=0xffffff?'#'+n.toString(16).padStart(6,'0'):fallback}
export function profileFromVars(v){
 let gender=v.strGender.toUpperCase()==='F'?'F':'M';const warnings=[];
 const optional=kind=>{try{return item(v,kind,gender)}catch(e){warnings.push(e.message);return null}};
 const armor=item(v,'armor',gender);if(!armor)throw new Error('No compatible armour was listed on this profile.');
 const helm=optional('helm');
 const hair=optional('hair');
 const fields={skin:['intColorSkin','#c7b583'],hair:['intColorHair','#e8c028'],eyes:['intColorEye','#d0ff30'],base:['intColorBase','#495363'],trim:['intColorTrim','#0566c7'],accessory:['intColorAccessory','#d4a84a']};
 const colors={},missing=[];for(const [key,[field,fallback]] of Object.entries(fields)){let color=colorHex(v[field],null);if(color===null)missing.push(key);colors[key]=color??fallback}
 if(missing.length)warnings.push('Profile did not expose valid colours for '+missing.join(', ')+'; defaults used.');
 return {apiVersion:3,name:v.strName,gender,level:Number(v.intLevel)||null,characterClass:v.strClassName||'',items:{armor,weapon:optional('weapon'),cape:optional('cape'),head:helm||hair,pet:optional('pet'),misc:optional('misc')},headKind:helm?'Helm':'Hair',background:profileBackground(v.bgindex),colors,warnings};
}
export {validAssetPath,BACKGROUND_PATHS};

export function profileURL(name){
 const url=new URL('https://account.aq.com/CharPage');
 if(name)url.searchParams.set('id',name);
 return url.href;
}
export function artworkURL(path){
 if(!validAssetPath(path))throw Error('Unsupported equipment path.');
 return 'https://game.aq.com/game/gamefiles/'+path.split('/').map(encodeURIComponent).join('/');
}
async function publicBytes(url,limit,label){
 let response;
 try{
  response=await fetch(url,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(16000)});
 }catch(e){
  throw Error(e.name==='TimeoutError'?label+' timed out.':label+' could not be read. The network or AQW’s cross-origin policy may prevent access. Try a saved page and equipment files.');
 }
 if(!response.ok)throw Error(label+' returned HTTP '+response.status+'.');
 if(!response.body||Number(response.headers.get('content-length'))>limit)throw Error(label+' is empty or too large.');
 const reader=response.body.getReader(),parts=[];let size=0;
 for(;;){
  const {done,value}=await reader.read();if(done)break;
  size+=value.byteLength;
  if(size>limit){await reader.cancel();throw Error(label+' is too large.')}
  parts.push(value);
 }
 return new Blob(parts);
}
export async function readProfile(name,file){
 if(file&&file.size>2000000)throw Error('Choose an HTML page smaller than 2 MB.');
 const page=file||await publicBytes(profileURL(name),2000000,'AQW profile');
 const info=profileFromVars(parseCharPage(await page.text()));
 if(!file&&info.name.trim().toLowerCase().replace(/_/g,' ')!==name.trim().toLowerCase().replace(/_/g,' '))throw Error('AQW returned a different character.');
 return info;
}
export function profilePaths(info){
 return [...new Set([...Object.values(info.items),info.background].map(item=>item?.path).filter(validAssetPath))];
}
export function artworkReader(info,files=[]){
 const allowed=new Set(profilePaths(info));
 const local=new Map(Array.from(files,f=>[f.name.toLowerCase(),f]));
 return async path=>{
  if(!allowed.has(path))throw Error('This file is not in the selected profile.');
  const name=path.split('/').pop();
  let file=local.get(name.toLowerCase());
  if(!file&&local.size)throw Error('Choose '+name+' with your equipment files.');
  if(!file)file=await publicBytes(artworkURL(path),20000000,name);
  if(file.size>20000000||!['FWS','CWS'].includes(await file.slice(0,3).text()))throw Error('Invalid or unsupported SWF for '+name+'.');
  return new Response(file);
 };
}
