/* Native SWF vector and embedded lossless bitmap reader. No ActionScript is executed. */
class Reader {
 constructor(a){this.a=a;this.p=0;this.bit=0;this.dv=new DataView(a.buffer,a.byteOffset,a.byteLength)}
 align(){if(this.bit){this.p++;this.bit=0}}
 u8(){this.align();if(this.p>=this.a.length)throw Error('Unexpected end of data');return this.a[this.p++]}
 u16(){this.align();let n=this.dv.getUint16(this.p,true);this.p+=2;return n}
 u32(){this.align();let n=this.dv.getUint32(this.p,true);this.p+=4;return n}
 bits(n){if(n>32)throw Error('Invalid bit length');let v=0;while(n--){if(this.p>=this.a.length)throw Error('Unexpected end of bits');v=v*2+((this.a[this.p]>>(7-this.bit))&1);if(++this.bit===8){this.bit=0;this.p++}}return v}
 signed(n){if(!n)return 0;let v=this.bits(n);return v>=2**(n-1)?v-2**n:v}
 bytes(n){this.align();if(n<0||this.p+n>this.a.length)throw Error('Invalid byte length');let v=this.a.subarray(this.p,this.p+n);this.p+=n;return v}
 str(){this.align();let start=this.p;while(this.p<this.a.length&&this.a[this.p])this.p++;let s=new TextDecoder().decode(this.a.subarray(start,this.p));this.p++;return s}
 rect(){this.align();let n=this.bits(5),v=[this.signed(n),this.signed(n),this.signed(n),this.signed(n)];this.align();return v}
 matrix(){this.align();let a=1,b=0,c=0,d=1;if(this.bits(1)){let n=this.bits(5);a=this.signed(n)/65536;d=this.signed(n)/65536}if(this.bits(1)){let n=this.bits(5);b=this.signed(n)/65536;c=this.signed(n)/65536}let n=this.bits(5),tx=this.signed(n),ty=this.signed(n);this.align();return [a,b,c,d,tx,ty]}
 color(alpha){return [this.u8(),this.u8(),this.u8(),alpha?this.u8():255]}
 cx(alpha){this.align();let add=this.bits(1),mult=this.bits(1),n=this.bits(4),m=[1,1,1,1],a=[0,0,0,0];if(mult)for(let i=0;i<(alpha?4:3);i++)m[i]=this.signed(n)/256;if(add)for(let i=0;i<(alpha?4:3);i++)a[i]=this.signed(n);this.align();return {m,a}}
}
const ID=[1,0,0,1,0,0], CX={m:[1,1,1,1],a:[0,0,0,0]};
const clamp=(x,l=0,h=255)=>Math.max(l,Math.min(h,x));
const combine=(a,b)=>({m:a.m.map((v,i)=>v*b.m[i]),a:a.a.map((v,i)=>v+a.m[i]*b.a[i])});
const rgba=(x,c=CX)=>'rgba('+x.slice(0,3).map((v,i)=>Math.round(clamp(v*c.m[i]+c.a[i]))).join(',')+','+(clamp(x[3]*c.m[3]+c.a[3])/255)+')';
function fill(r,v){let t=r.u8();if(t===0)return {t,color:r.color(v>=3)};if(t===16||t===18||t===19){let mat=r.matrix(),flags=r.u8(),stops=[];for(let i=0;i<(flags&15);i++)stops.push([r.u8()/255,r.color(v>=3)]);let focus=t===19?((r.u16()<<16)>>16)/256:0;return {t,mat,stops,focus,spread:(flags>>6)&3,interpolation:(flags>>4)&3}}if(t>=64&&t<=67)return {t,id:r.u16(),mat:r.matrix()};throw Error('Unsupported fill '+t)}
function count(r,v){let n=r.u8();return n===255&&v>=2?r.u16():n}
function fills(r,v){return Array.from({length:count(r,v)},()=>fill(r,v))}
function lines(r,v){return Array.from({length:count(r,v)},()=>{let width=r.u16();if(v<4)return {width,color:r.color(v>=3),join:1,cap:0};let cap=r.bits(2),join=r.bits(2),hasFill=r.bits(1),noHScale=!!r.bits(1),noVScale=!!r.bits(1);r.bits(1);r.bits(5);r.bits(1);let endCap=r.bits(2);r.align();let miter=join===2?r.u16()/256:4;return {width,cap,join,endCap,miter,noHScale,noVScale,...(hasFill?{fill:fill(r,v)}:{color:r.color(true)})}})}
function stitch(edges,closed){let starts=new Map();for(let i=0;i<edges.length;i++){let e=edges[i],k=e[0]+','+e[1];if(!starts.has(k))starts.set(k,[]);starts.get(k).push(i)}let used=new Uint8Array(edges.length),path={d:'',moveTo(x,y){this.d+='M'+x+' '+y+' '},lineTo(x,y){this.d+='L'+x+' '+y+' '},quadraticCurveTo(x,y,a,b){this.d+='Q'+x+' '+y+' '+a+' '+b+' '},closePath(){this.d+='Z '}};for(let i=0;i<edges.length;i++){if(used[i])continue;let e=edges[i],sx=e[0],sy=e[1];path.moveTo(sx,sy);let j=i;while(j!==undefined&&!used[j]){used[j]=1;e=edges[j];if(e.length===6)path.quadraticCurveTo(e[4],e[5],e[2],e[3]);else path.lineTo(e[2],e[3]);if(e[2]===sx&&e[3]===sy){if(closed)path.closePath();break}let candidates=starts.get(e[2]+','+e[3]);j=candidates?.find(k=>!used[k])}if(closed)path.closePath()}return {d:path.d}}
function shape(r,v){let id=r.u16(),bounds=r.rect();if(v===4){r.rect();r.u8()}let fs=fills(r,v),ls=lines(r,v),nf=r.bits(4),nl=r.bits(4),x=0,y=0,f0=0,f1=0,l=0,fb=0,lb=0;let fEdges=new Map(),lEdges=new Map();function add(map,i,e){if(!i)return;if(!map.has(i))map.set(i,[]);map.get(i).push(e)}let safety=0;while(++safety<1000000){if(!r.bits(1)){let flags=r.bits(5);if(!flags)break;if(flags&1){let n=r.bits(5);x=r.signed(n);y=r.signed(n)}if(flags&2){f0=r.bits(nf);if(f0)f0+=fb}if(flags&4){f1=r.bits(nf);if(f1)f1+=fb}if(flags&8){l=r.bits(nl);if(l)l+=lb}if(flags&16){r.align();fb=fs.length;lb=ls.length;fs.push(...fills(r,v));ls.push(...lines(r,v));nf=r.bits(4);nl=r.bits(4)}continue}let straight=r.bits(1),n=r.bits(4)+2,px=x,py=y,e;if(straight){if(r.bits(1)){x+=r.signed(n);y+=r.signed(n)}else if(r.bits(1))y+=r.signed(n);else x+=r.signed(n);e=[px,py,x,y]}else{let cx=x+r.signed(n),cy=y+r.signed(n);x=cx+r.signed(n);y=cy+r.signed(n);e=[px,py,x,y,cx,cy]}add(fEdges,f1,e);add(fEdges,f0,[e[2],e[3],e[0],e[1],...e.slice(4)]);add(lEdges,l,e)}return {id,type:'shape',bounds,fills:[...fEdges].sort((a,b)=>a[0]-b[0]).map(([i,e])=>({style:fs[i-1],path:stitch(e,true)})).filter(x=>x.style),lines:[...lEdges].sort((a,b)=>a[0]-b[0]).map(([i,e])=>({style:ls[i-1],path:stitch(e,false)})).filter(x=>x.style)}}
// SWF morphs are interpolated from their supplied start/end vector paths.
function morphFill(r,v){
 let t=r.u8();if(t===0)return {start:{t,color:r.color(true)},end:{t,color:r.color(true)}};
 if(t===16||t===18||t===19){let start={t,mat:r.matrix(),stops:[]},end={t,mat:r.matrix(),stops:[]},count=r.u8();if(count>15)count&=15;for(let i=0;i<count;i++){start.stops.push([r.u8()/255,r.color(true)]);end.stops.push([r.u8()/255,r.color(true)])}if(t===19){start.focus=((r.u16()<<16)>>16)/256;end.focus=((r.u16()<<16)>>16)/256}return {start,end}}
 if(t>=64&&t<=67){let id=r.u16();return {start:{t,id,mat:r.matrix()},end:{t,id,mat:r.matrix()}}}
 throw Error('Unsupported morph fill '+t)
}
function morphStyles(r,v){
 let fs=Array.from({length:count(r,2)},()=>morphFill(r,v)),ls=Array.from({length:count(r,2)},()=>{let start={width:r.u16(),join:1,cap:0},end={width:r.u16(),join:1,cap:0};
 if(v===1){start.color=r.color(true);end.color=r.color(true)}
 else{let cap=r.bits(2),join=r.bits(2),hasFill=r.bits(1),noHScale=!!r.bits(1),noVScale=!!r.bits(1);r.bits(1);r.bits(5);r.bits(1);let endCap=r.bits(2);r.align();let miter=join===2?r.u16()/256:4;Object.assign(start,{cap,join,endCap,miter,noHScale,noVScale});Object.assign(end,{cap,join,endCap,miter,noHScale,noVScale});if(hasFill){let f=morphFill(r,v);start.fill=f.start;end.fill=f.end}else{start.color=r.color(true);end.color=r.color(true)}}
 return {start,end}});return {fs,ls}
}
function morphEdges(r){
 r.align();let nf=r.bits(4),nl=r.bits(4),x=0,y=0,f0=0,f1=0,l=0,edges=[],safety=0;
 while(++safety<1000000){if(!r.bits(1)){let flags=r.bits(5);if(!flags)break;if(flags&1){let n=r.bits(5);x=r.signed(n);y=r.signed(n)}if(flags&2)f0=r.bits(nf);if(flags&4)f1=r.bits(nf);if(flags&8)l=r.bits(nl);if(flags&16)throw Error('Unexpected styles in morph edge stream');continue}
 let straight=r.bits(1),n=r.bits(4)+2,px=x,py=y,e;if(straight){if(r.bits(1)){x+=r.signed(n);y+=r.signed(n)}else if(r.bits(1))y+=r.signed(n);else x+=r.signed(n);e=[px,py,x,y]}else{let cx=x+r.signed(n),cy=y+r.signed(n);x=cx+r.signed(n);y=cy+r.signed(n);e=[px,py,x,y,cx,cy]}edges.push({e,f0,f1,l})
 }
 r.align();return edges
}
function morphShape(r,v){
 let id=r.u16(),a=r.rect(),b=r.rect();if(v===2){r.rect();r.rect();r.u8()}let offset=r.u32(),endPos=r.p+offset;let {fs,ls}=morphStyles(r,v),start=morphEdges(r);if(endPos>r.a.length)throw Error('Invalid morph edge offset');r.p=endPos;r.bit=0;let end=morphEdges(r);if(start.length!==end.length)throw Error('Mismatched morph edge count: '+start.length+' / '+end.length);
 return {id,type:'morph',bounds:[Math.min(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.max(a[3],b[3])],fs,ls,start,end}
}
function interpolateMorph(def,ratio=0){
 let t=clamp((ratio||0)/65535,0,1),lerp=(a,b)=>a+(b-a)*t,vec=(a,b)=>a.map((x,i)=>lerp(x,b[i])),style=(a,b)=>{let s={...a};if(a.color&&b.color)s.color=vec(a.color,b.color);if(a.width!==undefined)s.width=lerp(a.width,b.width);if(a.mat&&b.mat)s.mat=vec(a.mat,b.mat);if(a.stops&&b.stops)s.stops=a.stops.map((p,i)=>[lerp(p[0],b.stops[i][0]),vec(p[1],b.stops[i][1])]);if(a.fill&&b.fill)s.fill=style(a.fill,b.fill);if(a.focus!==undefined)s.focus=lerp(a.focus,b.focus);return s};
 let fills=new Map(),lines=new Map();function add(map,i,e){if(!i)return;if(!map.has(i))map.set(i,[]);map.get(i).push(e)}
 function curve(e){return e.length===6?e:[...e,(e[0]+e[2])/2,(e[1]+e[3])/2]}
 def.start.forEach((a,i)=>{let b=def.end[i],ae=a.e,be=b.e;if(ae.length!==be.length){ae=curve(ae);be=curve(be)}let e=vec(ae,be);add(fills,a.f1,e);add(fills,a.f0,[e[2],e[3],e[0],e[1],...e.slice(4)]);add(lines,a.l,e)});
 return {id:def.id,type:'shape',bounds:def.bounds,fills:[...fills].sort((a,b)=>a[0]-b[0]).map(([i,e])=>({style:def.fs[i-1]?style(def.fs[i-1].start,def.fs[i-1].end):null,path:stitch(e,true)})).filter(x=>x.style),lines:[...lines].sort((a,b)=>a[0]-b[0]).map(([i,e])=>({style:def.ls[i-1]?style(def.ls[i-1].start,def.ls[i-1].end):null,path:stitch(e,false)})).filter(x=>x.style)}
}

// PlaceObject3 display filters: safely read standard filter records.
function readFilters(r){
 const filters=[],fixed=()=>r.u32()/65536,sfixed=()=>r.dv.getInt32((r.p+=4)-4,true)/65536,flt=()=>r.dv.getFloat32((r.p+=4)-4,true),strength=()=>r.u16()/256;
 let n=r.u8();for(let i=0;i<n;i++){
  const type=r.u8();if(type===0||type===2){let color=r.color(true),x=fixed(),y=fixed(),angle=0,distance=0;if(type===0){angle=sfixed();distance=sfixed()}let power=strength(),flags=r.u8();filters.push({type:type===0?'shadow':'glow',color,x,y,angle,distance,power,inner:!!(flags&128),knockout:!!(flags&64),composite:!!(flags&32),passes:flags&31})}
  else if(type===1){let x=fixed(),y=fixed(),flags=r.u8();filters.push({type:'blur',x,y,passes:flags>>3})}
  else if(type===3){r.bytes(2*4+4*4+2+1)}
  else if(type===4||type===7){let c=r.u8();r.bytes(c*5+4*4+2+1)}
  else if(type===5){let x=r.u8(),y=r.u8();r.bytes(8+4*x*y+5)}
  else if(type===6){let matrix=Array.from({length:20},flt);if(matrix.every(Number.isFinite))filters.push({type:'matrix',matrix})}
  else throw Error('Unknown SWF filter '+type);
 }
 return filters;
}

function readPlace(r,t){if(t===4){let id=r.u16(),depth=r.u16(),matrix=r.matrix();return {id,depth,matrix,cx:r.p<r.a.length?r.cx(false):CX}}let f=r.u8(),g=t===70?r.u8():0,depth=r.u16(),o={depth,move:!!(f&1)};if(t===70&&((g&8)||((g&16)&&(f&2))))o.className=r.str();if(f&2)o.id=r.u16();if(f&4)o.matrix=r.matrix();if(f&8)o.cx=r.cx(true);if(f&16)o.ratio=r.u16();if(f&32)o.name=r.str();if(f&64)o.clip=r.u16();if(t===70){if(g&1)o.filters=readFilters(r);if(g&2)o.blend=r.u8();if(g&4)o.cache=r.u8();if(g&32)o.visible=!!r.u8();if(g&64)o.opaque=r.color(true)}return o}
function tags(r){let out=[];while(r.p+2<=r.a.length){let h=r.u16(),t=h>>6,n=h&63;if(n===63)n=r.u32();let bytes=r.bytes(n);out.push([t,bytes]);if(!t)break}return out}
// Buttons may contain visible equipment. Read their Up state only and skip actions.
function restingButton(r,modern){
 const id=r.u16(),items=[];
 if(modern){r.u8();r.u16()}
 for(let flags;(flags=r.u8());){
  const item={id:r.u16(),depth:r.u16(),matrix:r.matrix(),cx:modern?r.cx(true):CX,birth:0};
  if(modern&&flags&16)item.filters=readFilters(r);
  if(modern&&flags&32)item.blend=r.u8();
  if(flags&1)items.push(item);
 }
 return {id,type:'sprite',frames:[items.sort((a,b)=>a.depth-b.depth)],labels:{},count:1};
}
function parseTimeline(ts,doc,id=0,count=1){let display=new Map(),frames=[],labels={},dirty=true,lastFrame=[];for(let [t,b] of ts){let r=new Reader(b);try{if(doc.timelineOnly&&![39,76,56,4,26,70,28,5,43,1].includes(t))continue;if([2,22,32,83].includes(t)){let o=shape(r,[2,22,32,83].indexOf(t)+1);doc.defs.set(o.id,o)}else if(t===7||t===34){const o=restingButton(r,t===34);doc.defs.set(o.id,o)}else if(t===46||t===84){let o=morphShape(r,t===84?2:1);doc.defs.set(o.id,o)}else if(t===39){let key=r.u16(),n=r.u16();doc.defs.set(key,parseTimeline(tags(r),doc,key,n))}else if(t===76||t===56){let n=r.u16();while(n--){let key=r.u16(),name=r.str();doc.symbols.set(name,key)}}else if([4,26,70].includes(t)){dirty=true;let o=readPlace(r,t),prev=display.get(o.depth);if(o.move&&prev)display.set(o.depth,{...prev,...o,birth:o.id!==undefined&&o.id!==prev.id?frames.length:prev.birth??0});else if(o.id!==undefined)display.set(o.depth,{matrix:ID,cx:CX,birth:frames.length,...o})}else if(t===28){dirty=true;display.delete(r.u16())}else if(t===5){dirty=true;r.u16();display.delete(r.u16())}else if(t===43){labels[r.str()]=frames.length}else if(t===1){if(dirty){lastFrame=[...display.values()].filter(o=>!doc.timelineOnly||MOVE_SLOTS.has(o.name)).sort((a,b)=>a.depth-b.depth);dirty=false}frames.push(lastFrame)}else if(t===9){doc.background=r.color(false)}else if(t===20||t===36){const key=r.u16();doc.bitmapSources.set(key,{alpha:t===36,format:r.u8(),width:r.u16(),height:r.u16(),data:r.bytes(r.a.length-r.p)})}else if([6,21,35,90].includes(t)){doc.unsupported.add(t)}}catch(e){doc.warnings.push('Tag '+t+' in symbol '+id+': '+e.message)}}return {id,type:'sprite',frames:frames.length?frames:[[]],labels,count}}
// Read literal colour declarations in AVM2 symbol classes, without executing code.
// Only declarations of the form mcSetColor(this, "<channel>", "<shade>") are recognised.
// Some equipment uses a short timeline as a collection of alternative
// designs, not an animation. Recognise only the literal frame-one handler
// gotoAndStop(Math.round(Math.random() * (totalFrames - 1) + 1)).
// Use the first authored alternative for a deterministic read-only preview.
function firstFrameRandomVariant(code,multinames){
 const c=new Reader(code);
 const readVar=()=>{let n=0;for(let i=0;i<5;i++){const b=c.u8();n+=(b&127)*2**(i*7);if(!(b&128))return n}return -1};
 const prop=()=>((multinames[readVar()]||'').split('.').pop());
 try{
  return c.u8()===0xd0&&c.u8()===0x30&&c.u8()===0x5d&&prop()==='gotoAndStop'&&
   c.u8()===0x60&&prop()==='Math'&&c.u8()===0x60&&prop()==='Math'&&
   c.u8()===0x46&&prop()==='random'&&readVar()===0&&
   c.u8()===0xd0&&c.u8()===0x66&&prop()==='totalFrames'&&
   c.u8()===0x93&&c.u8()===0xa2&&c.u8()===0x24&&c.u8()===1&&c.u8()===0xa0&&
   c.u8()===0x46&&prop()==='round'&&readVar()===1&&
   c.u8()===0x4f&&prop()==='gotoAndStop'&&readVar()===1&&c.u8()===0x47&&c.p===code.length;
 }catch{return false}
}
function readColourDeclarations(bytes,symbols){
 const r=new Reader(bytes),names=new Map(),ambiguous=new Set(),stops=new Map(),buttons=new Set();
 const u=()=>{let n=0;for(let i=0;i<5;i++){let b=r.u8();n+=(b&127)*2**(i*7);if(!(b&128))return n}throw Error('Invalid ABC integer')};
 const count=()=>{let n=u();if(n>100000)throw Error('ABC table too large');return n};
 const repeat=(n,fn)=>{for(let i=0;i<n;i++)fn()};
 const pool=fn=>{let result=[''];repeat(Math.max(0,count()-1),()=>result.push(fn()));return result};
 const channels={skin:'skin',hair:'hair',eye:'eyes',eyes:'eyes',base:'base',trim:'trim',accessory:'accessory'};
 const shades=new Set(['none','light','dark','darker']);
 r.u32();r.str();r.u16();r.u16();
 repeat(Math.max(0,count()-1),u);repeat(Math.max(0,count()-1),u);
 repeat(Math.max(0,count()-1),()=>r.bytes(8));
 const decoder=new TextDecoder(),strings=pool(()=>decoder.decode(r.bytes(u())));
 if(!strings.includes('mcSetColor')&&!strings.includes('onButtonPress')&&!strings.includes('stop')&&!strings.includes('gotoAndStop'))return {names,stops,buttons};
 const ns=pool(()=>{r.u8();return strings[u()]||''});
 repeat(Math.max(0,count()-1),()=>repeat(count(),u));
 const mn=pool(()=>{let k=r.u8(),s;
  if(k===7||k===13){let n=ns[u()];s=strings[u()];return n?n+'.'+s:s}
  if(k===15||k===16)return strings[u()];
  if(k===17||k===18)return '';
  if(k===9||k===14){s=strings[u()];u();return s}
  if(k===27||k===28){u();return ''}
  if(k===29){u();repeat(count(),u);return ''}
  throw Error('Unknown ABC multiname '+k);
 });
 repeat(count(),()=>{let n=count();u();repeat(n,u);u();let f=r.u8();if(f&8)repeat(count(),()=>{u();r.u8()});if(f&128)repeat(n,u)});
 repeat(count(),()=>{u();repeat(count()*2,u)});
 const owners=new Map(),classes=[];
 function traits(owner){repeat(count(),()=>{let name=mn[u()],k=r.u8(),kind=k&15;
  if(kind===0||kind===6){u();u();if(u())r.u8()}
  else if(kind>=1&&kind<=5){u();let v=u();if(owner&&[1,2,3,5].includes(kind))owners.set(v,{owner,name})}
  else throw Error('Unknown ABC trait '+kind);
  if(k&64)repeat(count(),u);
 })}
 let n=count();repeat(n,()=>{let name=mn[u()];u();let flag=r.u8();if(flag&8)u();repeat(count(),u);owners.set(u(),{owner:name,name:'constructor'});traits(name);classes.push(name)});
 repeat(n,()=>{u();traits(null)});repeat(count(),()=>{u();traits(null)});
 function findCalls(code,id){
  // Match the verified literal argument sequence and 3-argument call. No guessing by RGB or symbol name.
  for(let i=0;i+7<code.length;i++){
   if(code[i]!==0xd0||code[i+1]!==0x2c)continue;
   let p=i+2;const get=()=>{let n=0;for(let k=0;k<5&&p<code.length;k++){let b=code[p++];n+=(b&127)*2**(k*7);if(!(b&128))return n}return -1};
   const channel=channels[(strings[get()]||'').toLowerCase()];
   if(!channel||code[p++]!==0x2c)continue;
   const shade=(strings[get()]||'').toLowerCase();
   if(!shades.has(shade)||![0x46,0x4f].includes(code[p++]))continue;
   if((mn[get()]||'').split('.').pop()!=='mcSetColor'||get()!==3)continue;
   const prev=names.get(id);if(prev&&(prev.channel!==channel||prev.shade!==shade)){names.delete(id);ambiguous.add(id)}
   else if(!ambiguous.has(id))names.set(id,{channel,shade});
  }
 }
 repeat(count(),()=>{let method=u();repeat(4,u);let code=r.bytes(u()),meta=owners.get(method),id=symbols.get(meta?.owner);if(id!==undefined){
  findCalls(code,id);
  const name=(meta.name||'').split('.').pop(),c=new Reader(code);
  if(name==='frame1'&&firstFrameRandomVariant(code,mn)){
   if(!stops.has(id))stops.set(id,new Set());stops.get(id).add(0);
  }
  const readVar=()=>{let n=0;for(let i=0;i<5;i++){let b=c.u8();n+=(b&127)*2**(i*7);if(!(b&128))return n}return -1};
  const prop=()=>((mn[readVar()]||'').split('.').pop());
  try{
   // The supplied item handlers are literal MovieClip(parent).play() and frame stop() calls.
   if(c.u8()===0xd0&&c.u8()===0x30&&c.u8()===0x5d){
    const target=prop();
    if(/^frame[0-9]+$/.test(name)&&target==='stop'&&c.u8()===0x4f&&prop()==='stop'&&readVar()===0&&c.u8()===0x47&&c.p===code.length){
     if(!stops.has(id))stops.set(id,new Set());stops.get(id).add(Number(name.slice(5))-1);
    }
    if(name==='onButtonPress'&&target==='MovieClip'&&c.u8()===0x60&&prop()==='parent'&&c.u8()===0x46&&prop()==='MovieClip'&&readVar()===1&&c.u8()===0x4f&&prop()==='play'&&readVar()===0&&c.u8()===0x47&&c.p===code.length)buttons.add(id);
   }
  }catch{}
 }repeat(count(),()=>repeat(5,u));traits(null)});
 return {names,stops,buttons};
}

// Decode the original lossless SWF bitmap pixels, including premultiplied
// alpha. PNG data URLs remain embedded in the self-contained SVG export.
const PNG_CRC_TABLE=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0});
function pngChunk(name,data){
 const chunk=new Uint8Array(12+data.length),v=new DataView(chunk.buffer);v.setUint32(0,data.length);
 for(let i=0;i<4;i++)chunk[i+4]=name.charCodeAt(i);chunk.set(data,8);
 let crc=0xffffffff;for(let i=4;i<chunk.length-4;i++)crc=PNG_CRC_TABLE[(crc^chunk[i])&255]^(crc>>>8);
 v.setUint32(chunk.length-4,(crc^0xffffffff)>>>0);return chunk;
}
function toBase64(bytes){const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';let text='';for(let i=0;i<bytes.length;i+=3){const a=bytes[i],b=bytes[i+1]||0,c=bytes[i+2]||0;const n=(a<<16)|(b<<8)|c;text+=chars[n>>>18]+chars[(n>>>12)&63]+(i+1<bytes.length?chars[(n>>>6)&63]:'=')+(i+2<bytes.length?chars[n&63]:'=')}return text}
async function decodeLosslessBitmap(source){
 const {width:w,height:h,format,alpha,data}=source;
 if(!w||!h||w*h>16_000_000||![3,4,5].includes(format)||format===4&&alpha)throw Error('Unsupported lossless bitmap format or dimensions');
 const paletteSize=format===3?data[0]+1:0,compressed=format===3?data.subarray(1):data;
 const paletteBytes=paletteSize*(alpha?4:3),stride=format===3?Math.ceil(w/4)*4:format===4?Math.ceil(w*2/4)*4:w*4,expected=paletteBytes+stride*h;
 const stream=new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
 const bytes=new Uint8Array(expected);let total=0;
 try{while(true){const {value,done}=await stream.read();if(done)break;if(total+value.length>expected)throw Error('Bitmap data exceeds declared dimensions');bytes.set(value,total);total+=value.length}}finally{await stream.cancel().catch(()=>{})}
 if(total!==expected)throw Error('Incomplete lossless bitmap');
 const rgba=new Uint8Array((w*4+1)*h),unpremultiply=(v,a)=>a?Math.min(255,Math.round(v*255/a)):0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const d=y*(w*4+1)+1+x*4;let r,g,b,a=255;
  if(format===3){const index=bytes[paletteBytes+y*stride+x];if(index>=paletteSize)throw Error('Invalid bitmap palette index');const p=index*(alpha?4:3);r=bytes[p];g=bytes[p+1];b=bytes[p+2];if(alpha)a=bytes[p+3]}
  else if(format===4){const p=y*stride+x*2,v=bytes[p]<<8|bytes[p+1];r=Math.round(((v>>10)&31)*255/31);g=Math.round(((v>>5)&31)*255/31);b=Math.round((v&31)*255/31)}
  else{const p=y*stride+x*4;if(alpha)a=bytes[p];r=bytes[p+1];g=bytes[p+2];b=bytes[p+3]}
  if(alpha){r=unpremultiply(r,a);g=unpremultiply(g,a);b=unpremultiply(b,a)}
  rgba.set([r,g,b,a],d);
 }
 const header=new Uint8Array(13),v=new DataView(header.buffer);v.setUint32(0,w);v.setUint32(4,h);header[8]=8;header[9]=6;
 const compressedPNG=new Uint8Array(await new Response(new Blob([rgba]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
 const chunks=[Uint8Array.of(137,80,78,71,13,10,26,10),pngChunk('IHDR',header),pngChunk('IDAT',compressedPNG),pngChunk('IEND',new Uint8Array())],png=new Uint8Array(chunks.reduce((n,x)=>n+x.length,0));let p=0;for(const chunk of chunks){png.set(chunk,p);p+=chunk.length}
 return {width:w,height:h,url:'data:image/png;base64,'+toBase64(png)};
}
async function parseSWF(buffer,name='SWF',options={}){let a=new Uint8Array(buffer),sig=String.fromCharCode(...a.slice(0,3));if(!['FWS','CWS'].includes(sig))throw Error('Expected an uncompressed or zlib-compressed SWF (FWS/CWS).');let body=sig==='CWS'?new Uint8Array(await new Response(new Blob([a.slice(8)]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()):a.slice(8);if(body.length>80*1024*1024)throw Error('File is too large.');let r=new Reader(body),rect=r.rect(),fps=r.u16()/256,n=r.u16(),doc={name,rect,fps,defs:new Map(),symbols:new Map(),bitmapSources:new Map(),bitmaps:new Map(),warnings:[],unsupported:new Set(),version:a[3],timelineOnly:!!options.timelineOnly};let ts=tags(r),root=parseTimeline(ts,doc,0,n);doc.defs.set(0,root);if(doc.timelineOnly)return doc;for(const [id,bitmap] of doc.bitmapSources){try{doc.bitmaps.set(id,await decodeLosslessBitmap(bitmap))}catch(e){doc.warnings.push("Bitmap "+id+": "+e.message)}}doc.bitmapSources.clear();doc.ccRegions=new Map();doc.ccWarnings=[];doc.clickTimelines=new Map();doc.clickButtons=new Set();doc.frameStops=new Map();let stopMap=new Map();for(let [t,b] of ts)if(t===82){try{const meta=readColourDeclarations(b,doc.symbols);for(let [id,region] of meta.names)doc.ccRegions.set(id,region);for(let [id,stops] of meta.stops)stopMap.set(id,new Set([...(stopMap.get(id)||[]),...stops]));for(let id of meta.buttons)doc.clickButtons.add(id)}catch(e){doc.ccWarnings.push(e.message)}}for(const [id,stops] of stopMap){const d=doc.defs.get(id);if(d?.type!=='sprite')continue;const valid=[...stops].filter(f=>f>=0&&f<d.frames.length).sort((a,b)=>a-b);if(!valid.length)continue;doc.frameStops.set(id,valid);if(valid[0]===0&&valid.length>=2&&d.frames.some(frame=>frame.some(x=>doc.clickButtons.has(x.id))))doc.clickTimelines.set(id,valid)}return doc}
function paint(ctx,style,cx){if(!style)return null;if(style.t===0||style.color)return rgba(style.color,cx);if([16,18,19].includes(style.t)){ctx.save();ctx.transform(...style.mat);let g=style.t===16?ctx.createLinearGradient(-16384,0,16384,0):ctx.createRadialGradient((style.focus||0)*16384,0,0,0,0,16384);for(let [p,color] of style.stops)g.addColorStop(clamp(p,0,1),rgba(color,cx));ctx.restore();return g}return null}
function drawShape(ctx,def,cx){for(let {style,path} of def.fills){let p=paint(ctx,style,cx);if(p){ctx.fillStyle=p;ctx.fill(new Path2D(path.d),'nonzero')}}for(let {style,path} of def.lines){let p=paint(ctx,style.fill||style,cx);if(p){ctx.strokeStyle=p;ctx.lineWidth=style.width||10;ctx.lineCap=['round','butt','square'][style.cap]||'round';ctx.lineJoin=['round','bevel','miter'][style.join]||'round';ctx.miterLimit=style.miter||4;ctx.stroke(new Path2D(path.d))}}}
function renderSymbol(ctx,doc,id,frame=0,cx=CX,options={},level=0,trail=[]){if(level>40)return;let def=doc.defs.get(id);if(!def)return;if(def.type==='shape'){drawShape(ctx,def,cx);return}let index=options.staticFrames&&level>0?0:((frame%def.frames.length)+def.frames.length)%def.frames.length;let list=def.frames[index]||[];for(let item of list){let name=item.name||'',next=[...trail,name];if(options.hide?.has(name))continue;let childDoc=doc,childId=item.id,replace=options.replace?.(item,doc,id,level,next);if(replace){childDoc=replace.doc;childId=replace.id}let color=combine(cx,item.cx||CX);if(options.color)color=options.color(color,item,doc,id,level,next)||color;ctx.save();ctx.transform(...(item.matrix||ID));renderSymbol(ctx,childDoc,childId,frame,color,options,level+1,next);ctx.restore()}}
function symbolBounds(doc,id,frame=0,opts={},level=0,trail=[]){if(level>40)return null;let def=doc.defs.get(id);if(!def)return null;if(def.type==='shape'||def.type==='morph')return def.bounds;let selected=opts.symbolFrame?.(doc,id,frame)??frame;const local=(selected%def.frames.length+def.frames.length)%def.frames.length;let list=def.frames[local]||[];list=opts.order?.(doc,id,list,trail)??list;let result=null;for(let item of list){let name=item.name||'',next=[...trail,name];if((opts.shouldHide?opts.shouldHide(item,doc,id):opts.hide?.has(name))||item.visible===false)continue;let rep=opts.replace?.(item,doc,id,level,next);const age=opts.localTime&&typeof childAge==="function"?childAge(def,item,local,frame,opts.timelineWindow?.(doc,id),opts.heldTimeline?.(doc,id)):frame;let b=symbolBounds(rep?.doc||doc,rep?.id??item.id,age,opts,level+1,next);if(!b)continue;let m=item.matrix||ID;let pts=[[b[0],b[2]],[b[0],b[3]],[b[1],b[2]],[b[1],b[3]]].map(([x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]);let q=[Math.min(...pts.map(p=>p[0])),Math.max(...pts.map(p=>p[0])),Math.min(...pts.map(p=>p[1])),Math.max(...pts.map(p=>p[1]))];result=result?[Math.min(result[0],q[0]),Math.max(result[1],q[1]),Math.min(result[2],q[2]),Math.max(result[3],q[3])]:q}return result}
window.SWF={parseSWF,renderSymbol,symbolBounds,combine,CX,ID};

const filterReachCache=new WeakMap();
function hasNestedFilters(doc,id,visiting=new Set()){
 let cache=filterReachCache.get(doc);if(!cache){cache=new Map();filterReachCache.set(doc,cache)}if(cache.has(id))return cache.get(id);
 if(visiting.has(id))return false;visiting.add(id);const d=doc.defs.get(id);let found=false;
 if(d?.type==='sprite')outer:for(const frame of d.frames)for(const item of frame)if(item.filters?.length||hasNestedFilters(doc,item.id,visiting)){found=true;break outer}
 visiting.delete(id);cache.set(id,found);return found;
}
// Minimum Flash hairline is one stage pixel, not one twip. Preserve thicker
// authored strokes and include attachment and nested matrix scaling.
function swfStrokeWidth(style,options){
 const scale=Math.max(.025,options.strokeScale||1),width=style.width||0;
 return Math.max(width/(style.noHScale||style.noVScale?scale:1),20/scale)*(options.outlineWeight||1);
}
function composeMatrix(a,b){return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]]}
const persistentCache=new WeakMap();
function childAge(def,item,local,elapsed,window,held=false){
 // A stopped parent holds its placements, not its child MovieClips. Age
 // still advances from each child's authored birth, including after stop().
 if(held==='once')return Math.max(0,elapsed-Math.max(0,(item.birth??0)-(window?.start??0)));
 if(held)return Math.max(0,local-(item.birth??0))+Math.max(0,elapsed);
 const start=window?.start??0,end=window?.end??def.frames.length,birth=item.birth??0;
 let cache=persistentCache.get(def);if(!cache){cache=new Map();persistentCache.set(def,cache)}
 const key=[start,end,item.depth,item.id,birth].join(':');
 if(!cache.has(key))cache.set(key,birth<=start&&def.frames.slice(start,end).every(f=>f.some(x=>x.depth===item.depth&&x.id===item.id&&(x.birth??0)===birth)));
 return Math.max(0,cache.get(key)?elapsed+(window?0:start-birth):local-birth);
}
const staticArtworkCache=new WeakMap();
function reusableArtwork(doc,id,visiting=new Set()){
 let cache=staticArtworkCache.get(doc);if(!cache){cache=new Map();staticArtworkCache.set(doc,cache)}if(cache.has(id))return cache.get(id);
 const def=doc.defs.get(id);if(!def||visiting.has(id))return false;
 if(def.type==='shape'){cache.set(id,true);return true}
 if(def.type!=='sprite'||def.frames.length!==1){cache.set(id,false);return false}
 visiting.add(id);const result=def.frames[0].every(x=>!x.clip&&!x.filters?.length&&(!x.blend||x.blend===1)&&reusableArtwork(doc,x.id,visiting));visiting.delete(id);cache.set(id,result);return result;
}
/* Render parsed vector shapes into a normal, self-contained SVG document. */
class SVGRenderer{
 filterMarkup(filters,postColor=null,placementScale=1,bounds=null){
  if(!filters?.length)return '';
  const key=this.prefix+'fx'+(++this.uid);let previous='SourceGraphic',elements='',n=0,padX=0,padY=0;
  const scale=Math.max(.025,placementScale||1);
  for(const f of filters){
   const result='f'+(++n),passes=Math.max(1,f.passes||1),sigma=v=>v?Math.min(12000,20*Math.sqrt(passes*Math.max(0,clamp(v,0,160)**2-1)/12)/scale):0;
   const bx=sigma(f.x||0),by=sigma(f.y||0);
   if(f.type==='blur'){padX+=bx*4;padY+=by*4;elements+='<feGaussianBlur in="'+previous+'" stdDeviation="'+bx+' '+by+'" result="'+result+'"/>';previous=result}
   else if(f.type==='matrix'){const values=f.matrix.map((v,i)=>i%5===4?v/255:v);elements+='<feColorMatrix in="'+previous+'" type="matrix" values="'+values.join(' ')+'" result="'+result+'"/>';previous=result}
   else if(f.type==='shadow'||f.type==='glow'){
    const col='rgb('+f.color.slice(0,3).join(',')+')',dx=f.type==='shadow'?Math.cos(f.angle)*f.distance*20/scale:0,dy=f.type==='shadow'?Math.sin(f.angle)*f.distance*20/scale:0;
    padX+=bx*4+Math.abs(dx);padY+=by*4+Math.abs(dy);
    elements+='<feGaussianBlur in="'+previous+'" stdDeviation="'+bx+' '+by+'" result="b'+n+'"/><feOffset in="b'+n+'" dx="'+dx+'" dy="'+dy+'" result="o'+n+'"/>';
    // Apply strength to the blurred alpha, not to a clamped flood opacity.
    // This preserves strong, extended glows and partially transparent effects.
    let mask='o'+n;
    if(f.inner){elements+='<feComposite in="'+previous+'" in2="'+mask+'" operator="out" result="inner'+n+'"/>';mask='inner'+n}
    elements+='<feComponentTransfer in="'+mask+'" result="a'+n+'"><feFuncA type="linear" slope="'+clamp(f.power??1,0,255)+'"/></feComponentTransfer><feFlood flood-color="'+col+'" flood-opacity="'+clamp(f.color[3]/255,0,1)+'" result="c'+n+'"/><feComposite in="c'+n+'" in2="a'+n+'" operator="in" result="s'+n+'"/>';
    if(f.knockout&&!f.inner)elements+='<feComposite in="s'+n+'" in2="'+previous+'" operator="out" result="'+result+'"/>';
    else if(f.knockout||f.composite===false)elements+='<feOffset in="s'+n+'" dx="0" dy="0" result="'+result+'"/>';
    else elements+='<feMerge result="'+result+'">'+(f.inner?'<feMergeNode in="'+previous+'"/><feMergeNode in="s'+n+'"/>':'<feMergeNode in="s'+n+'"/><feMergeNode in="'+previous+'"/>')+'</feMerge>';previous=result;
   }
  }
  if(postColor){
   const [r,g,b]=postColor.m,[ra,ga,ba]=postColor.a;
   const values=[r,0,0,0,ra/255,0,g,0,0,ga/255,0,0,b,0,ba/255,0,0,0,1,0];
   elements+='<feColorMatrix in="'+previous+'" type="matrix" values="'+values.join(' ')+'"/>';
  }
  if(!elements)return '';
  // SVG's object-bounding-box filter region crops thin and scaled artwork.
  // Use the authored local bounds expanded by every blur/offset instead.
  const valid=bounds?.length===4&&bounds.every(Number.isFinite);
  const ext=valid?'filterUnits="userSpaceOnUse" x="'+(bounds[0]-padX-20)+'" y="'+(bounds[2]-padY-20)+'" width="'+Math.max(1,bounds[1]-bounds[0]+2*padX+40)+'" height="'+Math.max(1,bounds[3]-bounds[2]+2*padY+40)+'"':'x="-150%" y="-150%" width="400%" height="400%"';
  this.defs.push('<filter id="'+key+'" '+ext+' color-interpolation-filters="sRGB">'+elements+'</filter>');return ' filter="url(#'+key+')"';
 }
 constructor(prefix=""){this.defs=[];this.uid=0;this.prefix=prefix}
 color(raw,cx,doc,id,trail,options){let newColor=options.recolor?.(raw,doc,id,trail)||raw;let v=newColor.map((n,i)=>Math.round(clamp(n*cx.m[i]+cx.a[i])));return {color:cx.binding&&options.paletteToken?options.paletteToken(cx.binding):'rgb('+v.slice(0,3).join(',')+')',opacity:v[3]/255}}
 paint(style,cx,doc,id,trail,options){if(!style)return null;let t=style.t;if(t===0||style.color)return this.color(style.color,cx,doc,id,trail,options);if(t===16||t===18||t===19){let key=this.prefix+'g'+(++this.uid),isLinear=t===16,tag=isLinear?'linearGradient':'radialGradient',attrs=isLinear?'x1="-16384" y1="0" x2="16384" y2="0"':'cx="0" cy="0" r="16384" fx="'+(clamp(style.focus||0,-.99,.99)*16384)+'" fy="0"';// Some legacy exports contain a run of invalid duplicate terminal
// records after a transparent endpoint; the extra records otherwise
// turn the entire gradient's pad area opaque. Keep legitimate hard
// edges (two stops) and only repair this malformed terminal case.
let records=style.stops;const terminal=records.filter(([p])=>p===1);
if(terminal.length>=3&&terminal[0][1][3]===0&&terminal.at(-1)[1][3]===255)records=records.filter(([p])=>p!==1).concat([terminal[0]]);
let stops=records.map(([p,c])=>{let v=this.color(c,cx,doc,id,trail,options);return '<stop offset="'+p+'" stop-color="'+v.color+'" stop-opacity="'+v.opacity+'"/>'}).join('');this.defs.push('<'+tag+' id="'+key+'" gradientUnits="userSpaceOnUse" spreadMethod="'+(['pad','reflect','repeat'][style.spread]||'pad')+'" color-interpolation="'+(style.interpolation===1?'linearRGB':'sRGB')+'" gradientTransform="matrix('+style.mat.join(' ')+')" '+attrs+'>'+stops+'</'+tag+'>');return {color:'url(#'+key+')',opacity:1}}return null}
 bitmapRef(doc,id,options){
  const bitmap=doc.bitmaps?.get(id);if(!bitmap)return null;
  const bank=options.geometryBank,refs=bank?(bank.bitmapRefs||=new WeakMap()):(this.bitmapRefs||=new WeakMap());
  let byDoc=refs.get(doc);if(!byDoc){byDoc=new Map();refs.set(doc,byDoc)}
  if(byDoc.has(id))return {key:byDoc.get(id),...bitmap};
  const key=bank?'source-bitmap-'+bank.epoch+'-'+(++bank.serial):this.prefix+'bitmap'+(++this.uid),markup='<image id="'+key+'" width="'+bitmap.width+'" height="'+bitmap.height+'" href="'+bitmap.url+'"/>';
  if(bank)bank.sharedPending.push(markup);else this.defs.push(markup);byDoc.set(id,key);return {key,...bitmap};
 }
 bitmapFill(style,path,cx,doc,options){
  const bitmap=this.bitmapRef(doc,style.id,options);if(!bitmap)return '';
  let color='';
  if(cx.m.some(v=>v!==1)||cx.a.some(v=>v!==0)){
   const key=this.prefix+'bmpcolor'+(++this.uid),values=[cx.m[0],0,0,0,cx.a[0]/255,0,cx.m[1],0,0,cx.a[1]/255,0,0,cx.m[2],0,cx.a[2]/255,0,0,0,cx.m[3],cx.a[3]/255];
   this.defs.push('<filter id="'+key+'" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="'+values.join(' ')+'"/></filter>');color=' filter="url(#'+key+')"';
  }
  const artwork='<use href="#'+bitmap.key+'"'+color+((style.t===66||style.t===67)?' style="image-rendering:pixelated"':'')+'/>';
  if(style.t===64||style.t===66){
   const key=this.prefix+'pattern'+(++this.uid);
   this.defs.push('<pattern id="'+key+'" patternUnits="userSpaceOnUse" width="'+bitmap.width+'" height="'+bitmap.height+'" patternTransform="matrix('+style.mat.join(' ')+')">'+artwork+'</pattern>');
   return '<path d="'+path.d+'" fill="url(#'+key+')" fill-rule="nonzero"/>';
  }
  // Non-repeating fills must be clipped to the original vector outline.
  const key=this.prefix+'bmpclip'+(++this.uid);
  this.defs.push('<clipPath id="'+key+'"><path d="'+path.d+'" clip-rule="nonzero"/></clipPath>');
  return '<g clip-path="url(#'+key+')"><g transform="matrix('+style.mat.join(' ')+')">'+artwork+'</g></g>';
 }
 shape(def,cx,doc,trail,options){
  let out='';
  function geometry(path,attrs){
   const bank=options.geometryBank;
   if(bank&&path.d.length>80){let key=bank.paths.get(path);if(!key){key='source-path-'+bank.epoch+'-'+(++bank.serial);bank.paths.set(path,key);const node={key,d:path.d};bank.pending.push(node)}
    return '<use href="#'+key+'" '+attrs+'/>';
   }
   return '<path d="'+path.d+'" '+attrs+'/>';
  }
  for(const {style,path} of def.fills){if(style.t>=64&&style.t<=67){out+=this.bitmapFill(style,path,cx,doc,options);continue}const p=this.paint(style,cx,doc,def.id,trail,options);if(p){const seam=options.smoothSeams?.(doc,trail,style)&&p.opacity>.98&&(style.t===0||style.color)?' stroke="'+p.color+'" stroke-width="5" stroke-linejoin="round"':'';out+=geometry(path,'fill="'+p.color+'" fill-opacity="'+p.opacity+'" fill-rule="nonzero"'+seam)}}
  for(const {style,path} of def.lines){const p=this.paint(style.fill||style,cx,doc,def.id,trail,options);if(p)out+=geometry(path,'fill="none" stroke="'+p.color+'" stroke-opacity="'+p.opacity+'" stroke-width="'+swfStrokeWidth(style,options)+'" stroke-linecap="'+(['round','butt','square'][style.cap]||'round')+'" stroke-linejoin="'+(['round','bevel','miter'][style.join]||'round')+'" stroke-miterlimit="'+(style.miter||4)+'"')}
  return out;
 }
 // A clipPath's children must be geometry, not MovieClip <g> containers.
 maskGeometry(doc,id,frame,matrix,options,ratio=0,level=0){
  if(level>40)return '';const def=doc.defs.get(id);if(!def)return '';
  if(def.type==='shape'||def.type==='morph'){
   const shape=def.type==='morph'?interpolateMorph(def,ratio):def;
   return shape.fills.map(({path})=>'<path d="'+path.d+'" transform="matrix('+matrix.join(' ')+')" fill-rule="nonzero" clip-rule="nonzero"/>').join('');
  }
  const selected=options.symbolFrame?.(doc,id,frame)??frame,local=((selected%def.frames.length)+def.frames.length)%def.frames.length;
  return (def.frames[local]||[]).filter(x=>x.visible!==false&&!x.clip&&!doc.clickButtons?.has(x.id)).map(x=>this.maskGeometry(doc,x.id,options.localTime?childAge(def,x,local,frame,options.timelineWindow?.(doc,id),options.heldTimeline?.(doc,id)):frame,composeMatrix(matrix,x.matrix||ID),options,x.ratio||0,level+1)).join('');
 }
 symbol(doc,id,frame=0,cx=CX,options={},level=0,trail=[],ratio=0){
  const bank=options.geometryBank;
  if(!doc||level>40)return '';
  if(!bank||options.paletteToken||!reusableArtwork(doc,id))return this.symbolUncached(doc,id,frame,cx,options,level,trail,ratio);
  let cache=bank.art.get(doc);if(!cache){cache=new Map();bank.art.set(doc,cache)}
  const def=doc.defs.get(id),strokeKey=def?.type==='shape'?def.lines.map(({style})=>swfStrokeWidth(style,options)).join(','):(options.strokeScale||1);
  const key=[id,...cx.m,...cx.a,strokeKey,options.outlineWeight||1,options.trailKey?options.trailKey(trail):trail.join('/')].join('|');
  const hit=cache.get(key);if(hit)return '<use href="#'+hit+'"/>';
  if(bank.sharedBytes>8_000_000||bank.staticCount>=8000)return this.symbolUncached(doc,id,frame,cx,options,level,trail,ratio);
  // Preserve the geometry, gradients and colour transform in one reusable
  // source-coordinate definition, with all actual placement matrices intact.
  const start=this.defs.length,art=this.symbolUncached(doc,id,0,cx,options,level,trail,ratio);
  const defs=this.defs.splice(start).join(''),ref='source-art-'+bank.epoch+'-'+(++bank.serial);
  const markup=defs+'<g id="'+ref+'">'+art+'</g>';bank.sharedPending.push(markup);bank.sharedBytes+=markup.length;bank.staticCount++;cache.set(key,ref);
  return '<use href="#'+ref+'"/>';
 }
 symbolUncached(doc,id,frame=0,cx=CX,options={},level=0,trail=[],ratio=0){if(!doc||level>40)return '';let def=doc.defs.get(id);if(!def)return '';const tint=options.regionColor?.(doc,id);let tintAfter=tint&&options.filters!==false&&hasNestedFilters(doc,id);
 if(tint&&!tintAfter){
  const region=options.paletteRegion?.(doc,id),prior=cx;
  cx=combine(cx,{m:[0,0,0,1],a:[...tint,0]});
  if(prior.binding)cx.binding=prior.binding;
  else if(region)cx.binding={channel:region.channel,offset:region.offset,mult:prior.m.slice(0,3),add:prior.a.slice(0,3)};
 }
 const finish=content=>{if(!tintAfter)return content;const key=this.prefix+'cc'+(++this.uid),result=tint.map((v,i)=>Math.round(clamp(v*cx.m[i]+cx.a[i])));this.defs.push('<filter id="'+key+'" x="-100%" y="-100%" width="300%" height="300%" color-interpolation-filters="sRGB"><feFlood flood-color="rgb('+result.join(',')+')" result="tint"/><feComposite in="tint" in2="SourceGraphic" operator="in"/></filter>');return '<g filter="url(#'+key+')">'+content+'</g>'};if(def.type==='shape')return finish(this.shape(def,cx,doc,trail,options));if(def.type==='morph')return finish(this.shape(interpolateMorph(def,ratio),cx,doc,trail,{...options,geometryBank:null}));let selected=options.symbolFrame?.(doc,id,frame)??frame;let local=((selected%def.frames.length)+def.frames.length)%def.frames.length;let list=def.frames[local]||[];list=options.order?.(doc,id,list,trail)??list;let out='',masks=[];for(let item of list){let name=item.name||'',next=[...trail,name];if((options.shouldHide?options.shouldHide(item,doc,id,trail):options.hide?.has(name))||item.visible===false||doc.clickButtons?.has(item.id))continue;let rep=options.replace?.(item,doc,id,level,next),childDoc=rep?.doc||doc,childId=rep?.id??item.id,m=rep?.matrix||item.matrix||ID;let placed=item.cx||CX;if(options.regionColor?.(childDoc,childId))placed={m:[1,1,1,placed.m[3]],a:[0,0,0,placed.a[3]]};let opacity=1;if(placed.a[3]===0&&placed.m[3]>=0&&placed.m[3]<1){opacity=placed.m[3];placed={m:[...placed.m.slice(0,3),1],a:placed.a}}let color=combine(cx,placed);if(cx.binding)color.binding=cx.binding;if(options.color)color=options.color(color,item,doc,id,level,next,rep)||color;let age=options.localTime?childAge(def,item,local,frame,options.timelineWindow?.(doc,id),options.heldTimeline?.(doc,id)):frame;let useFrame=options.frame?.(childDoc,childId,age,item,doc,id)??age;masks=masks.filter(mask=>item.depth<=mask.end);if(item.clip){let mid=this.prefix+"m"+(++this.uid);this.defs.push('<clipPath id="'+mid+'">'+this.maskGeometry(childDoc,childId,useFrame,m,options,item.ratio||0)+'</clipPath>');masks.push({id:mid,end:item.clip});continue}const strokeScale=(options.strokeScale||1)*Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2])||1);
 const filtered=item.filters?.length&&options.filters!==false;
 // These accessory regions apply an additive glow to the recoloured symbol.
 const accessory=filtered&&item.blend===8&&childDoc.ccRegions?.get(childId)?.channel==='accessory'&&
  (childDoc.symbols?.has('AlvaroTheFallenHelm2CM26')||childDoc.symbols?.has('AlvaroBalckCasterCapeBF26'))&&options.regionColor?.(childDoc,childId);
 const filters=accessory?item.filters.map(f=>f.type==='glow'?{...f,color:[...accessory,f.color[3]]}:f):item.filters;
 const postColor=filtered&&!(color.binding&&options.paletteToken)&&(color.m.slice(0,3).some(v=>v!==1)||color.a.slice(0,3).some(v=>v!==0))?color:null;
 // Defer RGB only; alpha remains in the existing shape/opacity path.
 const childColor=postColor?{m:[1,1,1,color.m[3]],a:[0,0,0,color.a[3]]}:color;
 let content=this.symbol(childDoc,childId,useFrame,childColor,{...options,strokeScale},level+1,next,item.ratio||0);
 let overlay=options.overlay?.(item,doc,id,level,next,rep);if(overlay)content+='<g transform="matrix('+ (overlay.matrix||ID).join(' ')+')">'+this.symbol(overlay.doc,overlay.id,useFrame,CX,options,level+1,next)+'</g>';
 const blends={3:'multiply',4:'screen',5:'lighten',6:'darken',7:'difference',8:'plus-lighter',13:'overlay',14:'hard-light'};
 const blend=options.liftBlend===item.blend?'':item.blend===2?' style="isolation:isolate"':blends[item.blend]?' style="mix-blend-mode:'+blends[item.blend]+'"':'';
 let g='<g transform="matrix('+m.join(' ')+')"'+(opacity<1?' opacity="'+opacity+'"':'')+(masks.length?'':blend)+'>'+(filtered?'<g'+this.filterMarkup(filters,postColor,strokeScale,SWF.symbolBounds(childDoc,childId,useFrame,options,0,next))+'>'+content+'</g>':content)+'</g>';
 for(let index=0;index<masks.length;index++)g='<g clip-path="url(#'+masks[index].id+')"'+(index===masks.length-1?blend:'')+'>'+g+'</g>';out+=g}return finish(out)}
 document(content,viewBox,width,height){return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="'+viewBox.join(' ')+'"><defs>'+this.defs.join('')+'</defs>'+content+'</svg>'}
}
window.SVGRenderer=SVGRenderer;

const $=id=>document.getElementById(id), stage=$('stage');
const PARTS={frontfoot:'foot',backshoulder:'shoulder',frontshoulder:'shoulder',backhand:'hand',fronthand:'hand',backrobe:'robeback',backfoot:'foot',backthigh:'thigh',frontthigh:'thigh',chest:'chest',hip:'hip',backshin:'shin',frontshin:'shin',head:'head',idlefoot:'footidle',robe:'robe'};
const SLOT_ICONS={armor:'<path d="m8 4-5 3 2 7 4-2v8h6v-8l4 2 2-7-5-3-4 3z"/>',hair:'<path d="M3 15v-4c0-4 4-8 9-8 6 0 9 4 9 8l-2 4-2-5-4 5-3-5-4 4v5"/>',cape:'<path d="m8 4-5 16 4-2 5 2 5-2 4 2-5-16z"/>',weapon:'<path d="m4 20 5-5m-4 0 4 4m1-4 10-10V3h-2L8 13m-2-1 6 6"/>'};
const COLOR_DEFAULTS={skin:'#c7b583',hair:'#e8c028',eyes:'#d0ff30',base:'#495363',trim:'#0566c7',accessory:'#d4a84a'};
const COLOR_KEYS=Object.keys(COLOR_DEFAULTS),API_VERSION=3;
let sceneEpoch=0,artSerial=0;
function paletteKey(){return COLOR_KEYS.map(k=>state[k]).join('|')+'|'+Number(state.inferCC)}

const EQUIP_SLOTS=['armor','hair','cape','weapon','pet','misc'];
const SLOT_LABELS={armor:'Armour',hair:'Helm / hair',cape:'Cape',weapon:'Weapon',pet:'Pet',misc:'Ground / misc'};
SLOT_ICONS.pet='<circle cx="12" cy="10" r="4"/><path d="M5 21v-5l4-3m10 8v-5l-4-3"/>';SLOT_ICONS.misc='<path d="M4 16 12 6l8 10-8 4z"/>';
const CHARACTER_SCALE=1.65, CHARACTER_ORIGIN_X=5850, CHARACTER_BASELINE_Y=6040, PET_ORIGIN_X=5300, PET_BASELINE_Y=5900, CHARACTER_OUTLINE_WEIGHT=0.5;
let original={},assets={},visibility={armor:true,head:true,hair:true,cape:true,weapon:true,pet:true,misc:true},state={zoom:1,dx:0,dy:0,petDx:0,petDy:0,petZoom:1,petRotation:0,petFlip:true,bothZoom:1,bothRotation:0,bothFlip:true,rotation:0,flip:false,rearArmLayer:'auto',rearShoulder:'auto',weaponMode:'auto',weaponAngle:0,weaponX:0,weaponY:0,outlineWeight:CHARACTER_OUTLINE_WEIGHT,inferCC:true,background:'asset',bgColor:'#4d5562',...COLOR_DEFAULTS};
function classes(doc){return doc?[...doc.symbols].filter(([n,id])=>!n.includes('.')&&id!==0):[]}
function armorSymbols(doc){if(!doc)return {};let groups=new Map();for(let [name,id] of classes(doc)){let m=name.match(/^(.*?)([MF])(Chest|FootIdle|Foot|Hand|Head|Hip|RobeBack|Robe|Shin|Shoulder|Thigh)$/i);if(!m)continue;let [,prefix,gender,suffix]=m;gender=gender.toUpperCase();if(doc.gender&&gender!==doc.gender)continue;let key=prefix+'|'+gender;if(!groups.has(key))groups.set(key,{prefix,gender,parts:{}});groups.get(key).parts[suffix.toLowerCase()]=id}let stem=doc.name.replace(/\.swf$/i,'').replace(/\s*\(\d+\)$/,'').replace(/[^a-z0-9]/gi,'').toLowerCase(),link=doc.symbolLink?.toLowerCase()||'';const rank=g=>Number(g.prefix.toLowerCase()===link)*100+Number(g.prefix.toLowerCase()===stem)*50+Number(g.gender==='M')+Object.keys(g.parts).length;return [...groups.values()].sort((a,b)=>rank(b)-rank(a))[0]?.parts||{}}
// Linkage names and filenames can differ (including numeric names and an
// added revision suffix). Prefer a usable matching exported root.
const entryCache=new WeakMap();
function entry(doc){if(!doc)return 0;if(doc.symbols?.has('Orc7MHair'))return doc.symbols.get('Orc7MHair');const cached=entryCache.get(doc);if(cached&&cached.link===doc.symbolLink&&cached.name===doc.name)return cached.id;const norm=n=>String(n||'').split('.').pop().replace(/[^a-z0-9]/gi,'').toLowerCase(),stem=norm(String(doc.name||'').replace(/\.swf$/i,'').replace(/\s*\(\d+\)$/,'')),link=String(doc.symbolLink||'').replace(/\.swf$/i,'');
 const usable=id=>id!==undefined&&doc.defs.has(id)&&hasVectorArtwork(doc,id);
 const exports=classes(doc).filter(([n])=>!/_?(?:back[_ ]?hair|hair[_ ]?back)(?:_\d+)?$/i.test(n));const candidates=[doc.symbols.get(link),...[...doc.symbols].filter(([n,id])=>id!==0&&norm(link)&&norm(n)===norm(link)&&!/_?(?:back[_ ]?hair|hair[_ ]?back)(?:_\d+)?$/i.test(n)).map(([,id])=>id),...exports.filter(([n])=>norm(n)===norm(link)||norm(n)===stem||norm(n)===stem.replace(/r\d+$/,'')).map(([,id])=>id),...exports.map(([,id])=>id),0];
 const id=candidates.find(usable)??candidates.find(id=>id!==undefined&&doc.defs.has(id))??0;entryCache.set(doc,{link:doc.symbolLink,name:doc.name,id});return id;
}
const backHairCache=new WeakMap();
function backHairID(doc=assets.hair){if(!doc)return undefined;const cached=backHairCache.get(doc);if(cached&&cached.link===doc.symbolLink)return cached.id;
 const root=entry(doc),primary=[...doc.symbols].find(([,id])=>id===root)?.[0]||doc.symbolLink||'',short=n=>String(n||'').split('.').pop().replace(/[^a-z0-9]/gi,'').toLowerCase();
 const names=[short(primary),short(doc.symbolLink)].filter(Boolean),matches=[...doc.symbols].filter(([n,id])=>id!==root&&id!==0&&/(?:back[_ ]?hair|hair[_ ]?back)(?:_?\d+)?$/i.test(n)&&hasVectorArtwork(doc,id));
 matches.sort(([a],[b])=>Number(names.some(n=>short(b).startsWith(n)))-Number(names.some(n=>short(a).startsWith(n)))+Number(!a.includes('.'))*-0.1+Number(!b.includes('.'))*.1);
 const id=matches[0]?.[1];backHairCache.set(doc,{link:doc.symbolLink,id});return id;
}
function weaponMode(){if(state.weaponMode!=='auto')return state.weaponMode;const d=assets.weapon,type=(d?.weaponType||d?.assetPath||d?.name||'').toLowerCase();if(/gauntlet|fist/.test(type)||(!d?.weaponType&&d?.symbols&&[...d.symbols.keys()].some(n=>/WeaponForehand_/i.test(n))&&[...d.symbols.keys()].some(n=>/WeaponBackhand_/i.test(n))))return 'gauntlet';if(/shield/.test(type))return 'shield';if(/dagger|dual/.test(type))return 'dagger';return 'standard'}
function weaponRoot(slot='weapon'){const d=assets.weapon;if(!d)return undefined;const mode=weaponMode();if(mode==='gauntlet'||mode==='shield'){
 const which=slot==='weaponBack'?'WeaponBackhand':'WeaponForehand';
 const id=[...d.symbols].find(([n])=>new RegExp('(?:^|\\.)'+which+'(?:_|$)','i').test(n))?.[1];if(id!==undefined)return id;
 }return entry(d)}
function weaponRegistration(slot){const d=assets.weapon,id=weaponRoot(slot);if(!d||id===entry(d))return ID;return d.defs.get(entry(d))?.frames?.[0]?.find(x=>x.id===id)?.matrix||ID}
function adjustedWeaponMatrix(matrix,mode=weaponMode(),slot='weapon'){
 if(mode==='gauntlet')matrix=composeMatrix(composeMatrix(matrix,[-.8,0,0,.8,0,0]),weaponRegistration(slot));
 else if(mode==='shield')matrix=composeMatrix(matrix,weaponRegistration(slot));
 const a=state.weaponAngle*Math.PI/180,c=Math.cos(a),s=Math.sin(a),[x,y,z,w,tx,ty]=matrix;return [x*c-y*s,x*s+y*c,z*c-w*s,z*s+w*c,tx+state.weaponX*20,ty+state.weaponY*20]}
// This morph stores the entire character in its head attachment.
function snowMorph(){return visibility.armor&&assets.armor?.symbols?.has('OGSnowGolemArmorMHead')}
function showHeadArt(){return snowMorph()||visibility.head&&!fullFaceOverlay()}
function visiblePart(slot){if((slot==='hair'||slot==='backhair')&&snowMorph())return false;if(slot==='backhair')return visibility.hair&&backHairID()!==undefined;if(slot==='weaponBack')return !!assets.weapon&&visibility.weapon&&['gauntlet','dagger'].includes(weaponMode());return visibility[slot]&&!!assets[slot]}
// CharacterB's public viewer places a pet at x=-40px, y=10px and
// attaches misc artwork at its character shadow origin. Coordinates in twips.
function accessoryMatrix(slot){return slot==='pet'?[1,0,0,1,-800,200]:[1,0,0,1,0,0]}
function hasVectorArtwork(doc,id){
 if(!doc)return false;const seen=new Set(),pending=[id];
 while(pending.length){const n=pending.pop();if(seen.has(n))continue;seen.add(n);const d=doc.defs.get(n);if(!d)continue;
  if((d.type==='shape'||d.type==='morph')&&(d.fills?.length||d.lines?.length||d.start?.fills?.length||d.type==='morph'))return true;
  if(d.type==='sprite')for(const f of d.frames)for(const x of f)if(!x.clip&&!doc.clickButtons?.has(x.id))pending.push(x.id);
 }return false;
}
function rgb(hex){return [parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16)]}
const skinPalette=new Set(['199,181,131','176,146,83','83,68,38','151,126,70']),hairPalette=new Set(['199,163,22','232,192,40','255,255,153','232,173,40','255,255,221']);
function shifted(raw,base,hex){let target=rgb(hex);return raw.map((v,i)=>i===3?v:clamp(target[i]+v-base[i]))}
function tintHair(raw,hex){let base=[232,192,40],target=rgb(hex);if(target.every((v,i)=>v===base[i]))return raw;let lum=c=>.2126*c[0]+.7152*c[1]+.0722*c[2],a=lum(base),b=lum(raw);let factor=b<a?b/a:Math.min(.30,(b-a)/(255-a)*.30);return raw.map((v,i)=>i===3?v:Math.round(clamp(b<a?target[i]*factor:target[i]+(255-target[i])*factor)))}

// The supplied viewer uses additive shade offsets on a flat colour transform.
const SHADE_OFFSETS={none:[0,0,0],light:[100,100,100],dark:[-25,-50,-50],darker:[-125,-125,-125]};
const inferredCache=new WeakMap();
function inferredRegions(doc){
 if(!doc)return new Map();if(inferredCache.has(doc))return inferredCache.get(doc);
 const inferred=new Map();inferredCache.set(doc,inferred);
 if(!doc.ccRegions?.size||!doc.clickTimelines?.size)return inferred;
 function solidLeaf(id){
  const seen=new Set();let d=doc.defs.get(id);
  while(d?.type==='sprite'&&d.frames.length===1&&d.frames[0].length===1&&!seen.has(d.id)){seen.add(d.id);d=doc.defs.get(d.frames[0][0].id)}
  if(d?.type!=='shape'||d.fills.length!==1)return null;
  const color=d.fills[0].style.color;if(!color||color[3]!==255)return null;
  return color.slice(0,3).join(',');
 }
 const candidates=new Map(),conflicts=new Set(),declaredDescendants=new Set();
 for(const [id,r] of doc.ccRegions){
  const pending=[id],seen=new Set();while(pending.length){const n=pending.pop();if(seen.has(n))continue;seen.add(n);declaredDescendants.add(n);const d=doc.defs.get(n);if(d?.type==='sprite')for(const f of d.frames)for(const x of f)pending.push(x.id)}
  const color=solidLeaf(id);if(!color)continue;
  const old=candidates.get(color);if(old&&(old.channel!==r.channel||old.shade!==r.shade))conflicts.add(color);else candidates.set(color,r);
 }
 // Never infer skin, eyes or hair or neutral highlight colors. Match only
 // unambiguous authored material placeholders inside a click-controlled timeline.
 for(const [color,r] of candidates){const a=color.split(',').map(Number);if(conflicts.has(color)||!['base','trim','accessory'].includes(r.channel)||Math.max(...a)-Math.min(...a)<24)candidates.delete(color)}
 const seen=new Set();
 function walk(id){
  if(seen.has(id)||declaredDescendants.has(id)||doc.clickButtons?.has(id))return;seen.add(id);
  const d=doc.defs.get(id);if(d?.type!=='sprite')return;
  const color=solidLeaf(id),region=candidates.get(color);
  if(region){inferred.set(id,region);return}
  for(const f of d.frames)for(const x of f)if(!x.clip)walk(x.id);
 }
 for(const id of doc.clickTimelines.keys())walk(id);
 return inferred;
}
function materialRegion(doc,id){return doc.ccRegions?.get(id)||(state.inferCC?inferredRegions(doc).get(id):null)}
function declaredRegionColor(doc,id){
 const region=materialRegion(doc,id);
 if(!region||!state[region.channel])return null;
 const offset=SHADE_OFFSETS[region.shade];
 return offset?rgb(state[region.channel]).map((v,i)=>clamp(v+offset[i])):null;
}
const ccRegionCache=new WeakMap();
function activeColorRegions(doc,roots){
 if(!doc?.ccRegions?.size)return [];
 const key=roots.slice().sort((a,b)=>a-b).join(",");let cache=ccRegionCache.get(doc);if(!cache){cache=new Map();ccRegionCache.set(doc,cache)}if(cache.has(key))return cache.get(key);
 const pending=[...new Set(roots)],seen=new Set(pending),regions=[];
 while(pending.length){
  const id=pending.pop();
  const region=doc.ccRegions.get(id);if(region)regions.push(region);
  const def=doc.defs.get(id);if(def?.type==='sprite')for(const frame of def.frames)for(const item of frame)if(!seen.has(item.id)){seen.add(item.id);pending.push(item.id)}
 }
 cache.set(key,regions);return regions;
}


// Some chest symbols contain a rear-facing pauldron in addition to an
// attachable shoulder. Keep the independent upper arm when its decorative
// plate can be separated from the vector timeline.
function rearShoulderPlan(doc,map=armorSymbols(doc)){
 if(!doc||map.shoulder===undefined)return {embedded:false,split:null};
 const shoulder=map.shoulder;
 const embedded=map.chest===doc.symbols.get('DarkPaladinGoldMChest')&&shoulder===doc.symbols.get('DarkPaladinGoldMShoulder');
 const named=new Set([...doc.symbols].filter(([name])=>/shouldercc|upperarm|bicep/i.test(name)).map(([,id])=>id));
 function isArm(id,seen=new Set()){
  if(seen.has(id))return false;seen.add(id);if(named.has(id))return true;
  const d=doc.defs.get(id);return d?.type==='sprite'&&d.frames[0].some(x=>isArm(x.id,seen));
 }
 let parent=shoulder,visited=new Set(),split=null;
 while(!visited.has(parent)){
  visited.add(parent);const d=doc.defs.get(parent);
  if(d?.type!=='sprite'||d.frames.length!==1)break;
  const list=d.frames[0];if(list.length===1){parent=list[0].id;continue}
  const arms=list.filter(x=>isArm(x.id));
  if(list.length>=2&&arms.length===1)split={parent,armDepth:arms[0].depth};
  else if(list.length===2&&map.shoulder===doc.symbols.get('MadSciMShoulder'))split={parent,armDepth:list[0].depth,ornament:true};
  break;
 }
 // Never guess a split for an unfamiliar or ambiguous symbol hierarchy.
 return {embedded:embedded&&!!split,split,shoulder};
}
function rearShoulderMode(plan){
 return state.rearShoulder==='auto'?plan.embedded?'arm-only':'full':state.rearShoulder==='arm-only'&&!plan.split?'full':state.rearShoulder;
}
function filterRearShoulder(doc,id,list,trail,plan){
 if(doc!==assets.armor||!trail.includes('backshoulder'))return list;
 const mode=rearShoulderMode(plan);
 if(mode==='hidden'&&id===plan.shoulder)return [];
 if(mode==='arm-only'&&plan.split&&id===plan.split.parent)return list.filter(x=>x.depth===plan.split.armDepth);
 return list;
}

function hideRearGlow(doc,child,trail){
 return trail.includes('backhand')&&doc.symbols?.get('DarkFrostBornDL_fla.Symbol95hand_57')===child.id&&child.id!==undefined;
}
function makeOptions(){let d=assets.body,armor=assets.armor,hair=assets.hair,cape=assets.cape,sword=assets.weapon,map=armorSymbols(armor),shoulderPlan=rearShoulderPlan(armor,map);let baseId=d.defs.get(d.symbols.get('AvatarMC'))?.frames[0].find(x=>x.name==='mcChar')?.id??126;let hide=new Set(['backhair','weaponOff','helm']);if(!visibility.cape)hide.add('cape');if(!visibility.weapon)hide.add('weapon');if(!visibility.hair)hide.add('hair');const armorChannels=new Set(activeColorRegions(armor,Object.values(map)).map(r=>r.channel)),hairChannels=new Set(activeColorRegions(hair,[entry(hair)]).map(r=>r.channel));const skinDeclared=armorChannels.has('skin'),hairSkinDeclared=hairChannels.has('skin'),eyeDeclared=armorChannels.has('eyes'),hairDeclared=hairChannels.has('hair');return {baseId,hide,trailKey:trail=>(trail.includes('head')?'h':'')+(trail.includes('backshoulder')?'s':''),shouldHide:(item,doc,id,trail=[])=>hideRearGlow(doc,item,trail)||doc===d&&id===baseId&&hide.has(item.name),regionColor:declaredRegionColor,outlineWeight:state.outlineWeight,symbolFrame:(doc,id,frame)=>doc.clickTimelines?.has(id)?0:frame,order:(doc,id,list,trail=[])=>{if(doc!==d||id!==baseId)return filterRearShoulder(doc,id,list,trail,shoulderPlan);const items=list.slice();const foot=items.findIndex(x=>x.name==='backfoot'),shin=items.findIndex(x=>x.name==='backshin');if(foot>=0&&shin>=0&&foot<shin){const [boot]=items.splice(foot,1);items.splice(shin,0,boot)}return orderRearArm(items)},replace:(item,doc,id)=>{if(doc===d&&id===baseId){if(PARTS[item.name]&&map[PARTS[item.name]]!==undefined)return {doc:armor,id:map[PARTS[item.name]]};if(item.name==='cape')return {doc:cape,id:entry(cape)};if(item.name==='weapon')return {doc:sword,id:entry(sword)}}},color:(cx,item,doc,id,level,trail,rep)=>doc===d&&id===baseId&&rep?CX:cx,overlay:(item,doc,id)=>doc===d&&id===baseId&&item.name==='head'&&visibility.hair?{doc:hair,id:entry(hair)}:null,smoothSeams:(doc,trail,style)=>doc===hair&&!!style.color&&hairPalette.has(style.color.slice(0,3).join(',')),frame:(childDoc,id,frame)=>childDoc===cape?0:frame,recolor:(raw,doc,id,trail)=>{let key=raw.slice(0,3).join(',');if((doc===armor&&!skinDeclared&&trail.includes('head')||doc===hair&&!hairSkinDeclared)&&skinPalette.has(key))return shifted(raw,[199,181,131],state.skin);if(doc===hair&&!hairDeclared&&hairPalette.has(key))return tintHair(raw,state.hair);if(doc===armor&&!eyeDeclared&&trail.includes('head')&&key==='208,255,48')return shifted(raw,[208,255,48],state.eyes);return raw}}}
async function backgroundAsset(index,name,reader,path){
 const res=reader?await reader(path):await viewerFetch('/api/background?index='+encodeURIComponent(index));
 if(!res.ok){let data=await res.json().catch(()=>({}));throw Error(res.status===404?'Background route not available; restart the server from this version.':data.error||'Background unavailable.')}
 const doc=await SWF.parseSWF(await res.arrayBuffer(),name||('Background '+index));
 doc.displayName=name||('Background '+index);return doc;
}
function defaultProfileBackground(){
 const doc=original.body,root=doc?.defs.get(0);
 const place=root?.frames[root.labels.Idle??0]?.find(x=>x.name==='bg');
 return place?{...doc,name:'Default character background',displayName:'Default character background',backgroundSymbol:place.id,backgroundMatrix:place.matrix}:null;
}
function backgroundArt(r,frame=0){
 const doc=assets.background;if(!doc)return '';
 const id=doc.backgroundSymbol??0,m=doc.backgroundMatrix||ID;
 const opts={geometryBank,trailKey:()=>'background',localTime:true,strokeScale:Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2]))||1,symbolFrame:(d,i,f)=>playbackFrame('background',d,i,f),heldTimeline:(d,i)=>timelineHoldMode('background',d,i)};
 const art=r.symbol(doc,id,frame,CX,opts);
 return doc.backgroundMatrix?'<g transform="matrix('+m.join(' ')+')">'+art+'</g>':art;
}
let rig=null,relativeFrame=0,clip=null,itemTime=0;
const MOVE_SLOTS=new Set([...Object.keys(PARTS),'cape','weapon','weaponOff','weaponFist','weaponFistOff','shield','backhair']);const SVG_NS='http://www.w3.org/2000/svg';
function getClipList(timeline){
 const labels=Object.entries(timeline.labels).filter(([name,frame])=>name.trim()&&frame>=0&&frame<timeline.frames.length).sort((a,b)=>a[1]-b[1]);
 return labels.map(([name,start],i)=>({name,start,end:labels[i+1]?.[1]??timeline.frames.length})).filter(c=>c.end>c.start)
}
function findAttachmentTimeline(doc){
 let best=null;
 for(const [id,def] of doc.defs){
  if(def.type!=='sprite'||def.frames.length<2)continue;
  const clips=getClipList(def);if(!clips.length)continue;
  const matched=new Set();
  for(const frame of def.frames){for(const item of frame){if(MOVE_SLOTS.has(item.name))matched.add(item.name)}if(matched.size>=MOVE_SLOTS.size)break}
  if(matched.size<6||!matched.has('head')||!matched.has('chest'))continue;
  const score=matched.size*100000+clips.length*100+Math.min(def.frames.length,5000);
  if(!best||score>best.score)best={id,def,clips,score,matched:matched.size}
 }
 if(!best)throw Error('No compatible attachment timeline with labelled states was found.');
 const name=[...doc.symbols].find(([n,id])=>id===best.id)?.[0]||('Symbol '+best.id);
 // The complete client and its unrelated artwork are discarded; keep an in-memory view of
 // named transforms only, preserving source depth order and opacity.
 const frames=best.def.frames.map(frame=>frame.filter(item=>MOVE_SLOTS.has(item.name)).map(item=>({name:item.name,depth:item.depth,matrix:item.matrix,opacity:clamp(item.cx?.m?.[3]??1,0,1)})));
 return {filename:doc.name,name,frames,clips:best.clips,fps:doc.fps||24,matched:best.matched}
}
function clipDuration(){return clip?clip.end-clip.start:1}
// Choose alternate front foot by its distance to the lower-leg anchor, rather than drawing
// the inactive alternate component from the source timeline on top of the character.
function selectFrontFoot(frame){
 const shin=frame.find(x=>x.name==='frontshin'),idle=frame.find(x=>x.name==='idlefoot'&&x.opacity>0),front=frame.find(x=>x.name==='frontfoot'&&x.opacity>0);
 if(!shin)return (idle||front)?.name;if(!idle)return front?.name;if(!front)return idle.name;
 const m=shin.matrix,x=m[0]*-430+m[2]*1915+m[4],y=m[1]*-430+m[3]*1915+m[5];
 const dist=o=>Math.hypot(o.matrix[4]-x,o.matrix[5]-y);
 return dist(front)+65<dist(idle)?front.name:idle.name;
}
// Evaluate the forearm in the torso's own coordinate system. This remains
// consistent when a clip rotates/flips the whole figure.
function chestLocal(m,x,y){
 const [a,b,c,d,tx,ty]=m,det=a*d-b*c;
 if(Math.abs(det)<1e-7)return null;
 x-=tx;y-=ty;
 return [(d*x-c*y)/det,(-b*x+a*y)/det];
}
function rearArmRaised(items){
 const torso=items.find(x=>x.name==='chest'),hand=items.find(x=>x.name==='backhand');
 if(!torso||!hand)return false;
 const m=hand.matrix,elbow=chestLocal(torso.matrix,m[4],m[5]),
 wrist=chestLocal(torso.matrix,m[4]-1000*m[2],m[5]-1000*m[3]);
 // Local hand artwork extends upwards from its elbow registration point.
 // The thresholds select bent forearms near the chest/face, not outstretched arms.
 return !!(elbow&&wrist&&wrist[1]<elbow[1]-350&&wrist[1]<250&&Math.abs(wrist[0])<1700);
}
function orderRearArm(items){
 const mode=state.rearArmLayer;
 if(mode==='original'||(mode!=='front'&&!rearArmRaised(items)))return items;
 const shoulder=items.find(x=>x.name==='backshoulder'),hand=items.find(x=>x.name==='backhand'),chest=items.find(x=>x.name==='chest');
 if(!shoulder||!hand||!chest)return items;
 // Keep the shoulder below its own forearm, and both below the head and near
 // arm, but bring the bent rear arm above the breastplate when it crosses it.
 const backWeapon=weaponMode()==='gauntlet'?items.find(x=>x.name==='weaponBack'):null;
 const ordered=items.filter(x=>x!==shoulder&&x!==hand&&x!==backWeapon);
 const j=ordered.indexOf(chest);
 ordered.splice(j+1,0,shoulder,hand,...(backWeapon?[backWeapon]:[]));
 return ordered;
}
function poseItems(frame,includeHidden=false){
 const chosen=selectFrontFoot(frame);
 const mode=weaponMode(),main=mode==='offhand'&&frame.some(x=>x.name==='weaponOff')?'weaponOff':mode==='shield'&&frame.some(x=>x.name==='shield')?'shield':mode==='gauntlet'?'fronthand':'weapon';
 const off=mode==='gauntlet'?'backhand':'weaponOff';
 const items=[];
 for(const item of frame){
  if(item.opacity<=0)continue;
  let name=item.name;
  if(['weapon','weaponOff','weaponFist','weaponFistOff','shield'].includes(name)){
   if(name===main&&(visibility.weapon||includeHidden))items.push({...item,name:'weapon',matrix:adjustedWeaponMatrix(item.matrix)});
   else if(name===off&&mode==='dagger'&&(visibility.weapon||includeHidden))items.push({...item,name:'weaponBack',matrix:adjustedWeaponMatrix(item.matrix,mode,'weaponBack')});
   continue;
  }
  if(name==='backhair'&&!visiblePart(name))continue;
  if((name==='frontfoot'||name==='idlefoot')&&name!==chosen)continue;
  if(name==='cape'&&!visibility.cape&&!includeHidden)continue;
  if(includeHidden||visibility.armor||!PARTS[name]||name==='head')items.push(item);
  if(mode==='gauntlet'&&(name===main||name===off)&&(visibility.weapon||includeHidden)){const slot=name===main?'weapon':'weaponBack';items.push({...item,name:slot,matrix:adjustedWeaponMatrix(item.matrix,mode,slot)})}
 }
 if(visiblePart('misc'))items.unshift({name:'misc',matrix:accessoryMatrix('misc'),opacity:1});
 // The original rig puts the rear foot behind its shin placeholder. Imported
 // armours can have an opaque open cuff there: render the foot on top of its
 // own shin, while leaving it behind the rest of the body and front leg.
 const foot=items.findIndex(item=>item.name==='backfoot'),shin=items.findIndex(item=>item.name==='backshin');
 if(foot>=0&&shin>=0&&foot<shin){const [boot]=items.splice(foot,1);items.splice(shin,0,boot)}
 return orderRearArm(items);
}
// Follow reachable nested movie clips (including single-frame wrapper symbols).
// A root with one frame can still contain independently playing child timelines.
const ITEM_SLOTS=['hair','backhair','cape','weapon','weaponBack','pet','misc'];
// One bounded frame cache for the whole scene (UTF-16 code units; <=4 MB of
// string payload), rather than a separate multi-megabyte cache for every limb.
const FRAME_CACHE_CHARS=2_000_000,FRAME_CACHE_ENTRIES=48;
let itemStates={},itemCache={},geometryBank=null,frameCacheOrder=new Map(),frameCacheChars=0,frameCacheOwner=itemCache;
function resetItemCache(){itemCache={};frameCacheOwner=itemCache;frameCacheOrder.clear();frameCacheChars=0}
function frameCacheSync(){if(frameCacheOwner!==itemCache){frameCacheOrder.clear();frameCacheChars=0;frameCacheOwner=itemCache}}
function cachedArtwork(slot,key){
 frameCacheSync();const cache=itemCache[slot];if(!cache?.has(key))return undefined;
 const token=slot+'|'+key,entry=frameCacheOrder.get(token);
 if(entry){frameCacheOrder.delete(token);frameCacheOrder.set(token,entry)}
 return cache.get(key)
}
function rememberArtwork(slot,key,value){
 frameCacheSync();if(value.length>FRAME_CACHE_CHARS)return;
 const token=slot+'|'+key,prior=frameCacheOrder.get(token);
 if(prior){frameCacheChars-=prior.length;frameCacheOrder.delete(token)}
 while(frameCacheOrder.size>=FRAME_CACHE_ENTRIES||frameCacheChars+value.length>FRAME_CACHE_CHARS){
  const [old,entry]=frameCacheOrder.entries().next().value;
  frameCacheOrder.delete(old);itemCache[entry.slot]?.delete(entry.key);frameCacheChars-=entry.length;
 }
 (itemCache[slot]||=new Map()).set(key,value);frameCacheOrder.set(token,{slot,key,length:value.length});frameCacheChars+=value.length;
}
function releasePreview(){original={};assets={};rig=null;clip=null;relativeFrame=0;itemTime=0;itemStates={};clickStates.clear();resetItemCache();geometryBank=null}

// Recognised click-to-play timelines are held at their authored stop frames.
// Per attachment state keeps both boots/hands independent, without running AS.
let clickStates=new Map();
function clickTargets(doc,id){
 if(!doc?.clickTimelines?.size)return [];
 const seen=new Set(),targets=[],pending=[id];
 while(pending.length){const n=pending.pop();if(seen.has(n))continue;seen.add(n);if(doc.clickTimelines.has(n))targets.push(n);
  const d=doc.defs.get(n);if(d?.type==='sprite')for(const frame of d.frames)for(const item of frame)if(!seen.has(item.id))pending.push(item.id);
 }
 return targets;
}
function prepareClicks(){
 const next=new Map();
 const roots=[...Object.keys(PARTS).filter(s=>visibility.armor||s==='head'),...ITEM_SLOTS.filter(visiblePart)].map(slot=>{const {doc,id}=partAsset(slot);return [slot,doc,id]});
 for(const [slot,doc,root] of roots){const targets=clickTargets(doc,root);if(!targets.length)continue;
  const previous=clickStates.get(slot);
  next.set(slot,previous?.doc===doc&&previous.root===root?previous:{doc,root,targets:new Map(targets.map(id=>[id,{frame:0,start:0,end:0,at:0,running:false}]))});
 }
 clickStates=next;
 }
function heldFrame(slot,doc,id,frame){
 if(!doc.clickTimelines?.has(id))return frame;
 return clickStates.get(slot)?.doc===doc?(clickStates.get(slot).targets.get(id)?.frame??0):0;
}
function clickKey(slot){return [...(clickStates.get(slot)?.targets.values()||[])].map(x=>x.frame).join(',')}
function fullFaceOverlay(){const d=assets.hair;if(!d||!visibility.hair)return false;if(d.symbols?.has('Orc7MHair'))return false;const names=[...d.symbols.keys()];return names.some(n=>/face[_ ]?base/i.test(n))&&names.some(n=>/iris/i.test(n))&&activeColorRegions(d,[entry(d)]).some(r=>r.channel==='skin')&&activeColorRegions(d,[entry(d)]).some(r=>r.channel==='eyes')}
function partAsset(slot){
 if(slot==='background')return {doc:assets.background,id:assets.background?.backgroundSymbol??0};
 if(slot==='backhair')return {doc:assets.hair,id:backHairID()};
 if(slot==='weapon'||slot==='weaponBack')return {doc:assets.weapon,id:weaponRoot(slot)};
 if(ITEM_SLOTS.includes(slot))return {doc:assets[slot],id:entry(assets[slot])};
 const armor=assets.armor,id=armorSymbols(armor)[PARTS[slot]];
 // Older armour sets may omit the head entirely. The supplied character
 // viewer provides separate male/female default heads, at the same local
 // registration as hair and helms. Keep that face behind the equipment
 // so authored cut-outs (such as the ghost's eyes) reveal it.
 if(slot==='head'&&(id===undefined||!visibility.armor||visibility.hair&&assets.hair?.symbols?.has('Orc7MHair'))){
  const body=assets.body,gender=(armor?.gender||assets.hair?.gender||'M').toUpperCase()==='F'?'F':'M';
  return {doc:body,id:body?.symbols.get('mcHead'+gender)};
 }
 return {doc:armor,id};
}

// Measure only the timelines reachable in the current preview state. The source
// file determines every frame and nested placement; interactive variants stay
// at their authored stop frame while any nested effects continue playing.
function itemTimelineStats(doc,id,slot){
 if(!doc||id===undefined)return null;
 const visited=new Set(),lengths=new Set();let oneShot=false;
 function visit(id){
  if(visited.has(id))return;visited.add(id);
  const def=doc.defs.get(id);if(def?.type!=='sprite'||!def.frames.length)return;
  const held=doc.clickTimelines?.has(id),win=playbackWindow(slot,doc,id);
  const stop=automaticStop(slot,doc,id);
  if(stop!==undefined)oneShot=true;
  const frames=held?[def.frames[heldFrame(slot,doc,id,0)]||[]]:def.frames.slice(win?.start??0,stop!==undefined?stop+1:win?.end??def.frames.length);
  if(!held&&frames.length>1)lengths.add(frames.length);
  for(const frame of frames)for(const el of frame)if(el.visible!==false&&!el.clip&&!doc.clickButtons?.has(el.id))visit(el.id);
 }
 visit(id);
 const gcd=(a,b)=>b?gcd(b,a%b):a;
 let period=1;for(const n of lengths){period=period/gcd(period,n)*n;if(period>2400){period=0;break}}
 // Modulo would restart a one-shot intro, even if the nested effects loop.
 return {animated:lengths.size>0,period:oneShot?0:period,fps:slot==='background'?(doc.fps||24):(rig?.fps||doc.fps||24),last:null};
}
function itemSourceFrame(slot,seconds=itemTime){
 const info=itemStates[slot];if(!info?.animated)return 0;
 const frame=Math.max(0,Math.floor(seconds*info.fps+1e-6));
 // The period includes labelled windows and nested loops, not unrelated frames.
 return info.period?frame%info.period:frame;
}
function equipmentAction(slot,clipName='Idle'){
 const name=clipName.toLowerCase();
 // The walking rig rotates the cape attachment roughly 90 degrees. A jump
 // uses the upright attachment (including during the crouch/landing), so the
 // walking artwork extends in the wrong direction. Prefer any authored Jump
 // section, otherwise use the cape's normal hanging artwork.
 if(slot==='cape'&&/^jump/.test(name))return ['jump','idle','ready'];
 if(/walk|run|mount|jump|move/.test(name))return ['walk','move','run'];
 if(slot==='pet'){
  if(/attack|slash/.test(name)){const n=name.match(/attack([0-9]+)/)?.[1];return [...new Set([n?'attack'+n:'attack1','attack1','idle','ready'])]}
  if(/cast|heal|buff/.test(name))return ['buff','idle','ready'];
 }
 return ['idle','ready'];
}
function labeledWindows(doc,id){
 const root=doc?.defs.get(id);if(root?.type!=='sprite')return [];
 return Object.entries(root.labels||{}).sort((a,b)=>a[1]-b[1]).map(([name,start],i,a)=>({name,start,end:a[i+1]?.[1]??root.frames.length})).filter(x=>x.end>x.start);
}
function chooseWindow(windows,slot,clipName){for(const name of equipmentAction(slot,clipName)){const w=windows.find(s=>s.name.toLowerCase()===name);if(w)return w}return windows.find(s=>/^idle$|^ready$/i.test(s.name))||null}
function capeSection(doc,id){return chooseWindow(labeledWindows(doc,id),'cape',clip?.name||'Idle')}
function petSection(doc,id){
 if(doc!==assets.pet)return null;const windows=labeledWindows(doc,id);
 if(!windows.some(w=>/^idle$|^ready$|^walk$|^move$/i.test(w.name)))return null;
 const selected=chooseWindow(windows,'pet',clip?.name||'Idle');
 if(doc.symbols?.has('ZorboPet')&&selected){
  // The last moving frame jumps to Walk. The following stop is for dismounting.
  if(id===entry(doc)&&selected.name==='Walk'&&selected.end===25)return {...selected,end:24};
  // Keep the four idle variants together, excluding the dance and feeding routines.
  if(selected.name==='Idle'&&windows[1]?.name==='Idle1'&&windows[3]?.name==='Idle3')return {...selected,end:windows[3].end};
 }
 return selected;
}
// Find the real nested animation cycle reachable in a selected held or
// labelled state. Deliberately do not fold outer controlled timelines into it.
function nestedLoopSpan(doc,root,windowFor,heldFor){
 const seen=new Set(),lengths=new Set();
 function visit(id){
  if(seen.has(id))return;seen.add(id);const d=doc.defs.get(id);if(d?.type!=='sprite')return;
  const held=heldFor?.(id),win=windowFor?.(id);
  let frames=d.frames;
  if(held!==undefined&&held!==null)frames=[d.frames[held%d.frames.length]||[]];
  else if(win)frames=d.frames.slice(win.start,win.end);
  else if(frames.length>1)lengths.add(frames.length);
  for(const f of frames)for(const x of f)if(!x.clip&&!doc.clickButtons?.has(x.id))visit(x.id);
 }
 visit(root);
 let period=1;const gcd=(a,b)=>b?gcd(b,a%b):a;
 for(const n of lengths){period=period/gcd(period,n)*n;if(period>192)return Math.max(...lengths)}
 return period;
}
function playbackWindow(slot,doc,id){
 if(!doc)return null;
 const labels=doc.defs.get(id)?.labels;
 if(doc===assets.armor&&labels?.Idleing!==undefined&&labels.Walking!==undefined){
  const action=clip?.name==='Walk'?'Walking':'Idleing';
  return labeledWindows(doc,id).find(w=>w.name===action);
 }
 if(slot==='cape'&&doc===assets.cape&&id===entry(doc))return capeSection(doc,id);
 if(slot==='pet')return petSection(doc,id);return null;
}
function automaticStop(slot,doc,id){
 if(doc.clickTimelines?.has(id))return undefined;
 const section=playbackWindow(slot,doc,id),start=section?.start??0,end=section?.end??doc.defs.get(id)?.frames?.length??0;
 return doc.frameStops?.get(id)?.find(f=>f>=start&&f<end);
}
function timelineHoldMode(slot,doc,id){
 if(doc.clickTimelines?.has(id))return !clickStates.get(slot)?.targets.get(id)?.running;
 return automaticStop(slot,doc,id)!==undefined?'once':false;
}
function playbackFrame(slot,doc,id,frame){const held=heldFrame(slot,doc,id,frame);if(doc.clickTimelines?.has(id))return held;
 const section=playbackWindow(slot,doc,id),stop=automaticStop(slot,doc,id);
 if(stop!==undefined)return Math.min(stop,(section?.start??0)+Math.max(0,frame));
 if(section&&section.end>section.start)return section.start+frame%(section.end-section.start);
 return held;
}
function playbackKey(slot){const {doc,id}=partAsset(slot);return playbackWindow(slot,doc,id)?.name||''}
function nominalStrokeScale(slot){
 if(!rig)return 1;
 const idle=rig.clips.find(c=>/^idle$/i.test(c.name))||rig.clips[0],frame=rig.frames[idle.start]||[];
 let item=poseItems(frame,true).find(x=>x.name===(slot==='hair'?'head':slot));
 if(!item&&slot==='idlefoot')item=frame.find(x=>x.name==='frontfoot');
 if(!item&&slot==='frontfoot')item=frame.find(x=>x.name==='idlefoot');
 const m=slot==='pet'?accessoryMatrix('pet'):item?.matrix;return CHARACTER_SCALE*(m?Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2]))||1:1);
}
function itemArtwork(slot,frame){
 const {doc,id}=partAsset(slot);if(!doc||id===undefined)return '';
 const key=paletteKey()+'|'+frame+'|'+clickKey(slot)+'|'+playbackKey(slot);const cached=cachedArtwork(slot,key);if(cached!==undefined)return cached;
 const r=new SVGRenderer('eq-'+sceneEpoch+'-'+slot+'-'+(++artSerial)+'-'),opts={...makeOptions(),geometryBank,frame:undefined,localTime:true,strokeScale:nominalStrokeScale(slot),timelineWindow:(d,i)=>playbackWindow(slot,d,i),heldTimeline:(d,i)=>timelineHoldMode(slot,d,i),symbolFrame:(d,i,f)=>playbackFrame(slot,d,i,f)};
 if(slot==='cape'&&capeBackdropBlend())opts.liftBlend=13;else if(slot==='cape'&&additiveCape())opts.liftBlend=8;
 let art=slot==='background'?backgroundArt(r,frame):slot==='head'&&!showHeadArt()?'':r.symbol(doc,id,frame,CX,opts,0,slot==='hair'?['head']:[slot]);
 if(slot==='head'&&visiblePart('hair'))art+='<use href="#'+rigUseID('hair')+'"/>';
 const result=(r.defs.length?'<defs>'+r.defs.join('')+'</defs>':'')+art;
 rememberArtwork(slot,key,result);return result;
}
function prepareItems(){
 itemStates={};resetItemCache();prepareClicks();
 for(const slot of [...Object.keys(PARTS).filter(s=>visibility.armor||s==='head'),...ITEM_SLOTS.filter(visiblePart),...(state.background==='asset'&&assets.background?['background']:[])]){
  const {doc,id}=partAsset(slot);
  if(doc&&id!==undefined)itemStates[slot]=itemTimelineStats(doc,id,slot);
 }
}
function rigUseID(name){return 'rig-'+name+'-'+sceneEpoch}
function itemFrameKey(slot,f){return paletteKey()+'|'+f+'|'+clickKey(slot)+'|'+playbackKey(slot)}
function rigParts(r){
 let options={...makeOptions(),geometryBank},pieces=[];
 prepareItems();
 for(const slot of Object.keys(PARTS)){
  if(!visibility.armor&&slot!=='head')continue;
  const {doc,id}=partAsset(slot);
  if(id===undefined&&slot!=='head')continue;
  const info=itemStates[slot],f=itemSourceFrame(slot),dynamic=!!info&&(info.animated||clickStates.has(slot));
  let art=dynamic?itemArtwork(slot,f):(slot==='head'&&!showHeadArt()?'':r.symbol(doc,id,0,CX,{...options,strokeScale:nominalStrokeScale(slot)},0,[slot]));
  if(!dynamic&&slot==='head'&&visiblePart('hair'))art+='<use href="#'+rigUseID('hair')+'"/>';
  if(info)info.last=itemFrameKey(slot,f);
  pieces.push('<g id="'+rigUseID(slot)+'">'+art+'</g>');
 }
 for(const slot of ITEM_SLOTS){
  if(!visiblePart(slot)||!itemStates[slot])continue;
  const f=itemSourceFrame(slot);itemStates[slot].last=itemFrameKey(slot,f);
  pieces.push('<g id="'+rigUseID(slot)+'"'+(slot==='pet'?' style="isolation:isolate"':'')+'>'+itemArtwork(slot,f)+'</g>');
 }
 return pieces.join('')
}
// The source idle rig uses black colour transforms for the far shoulder
// and leg. Keep the complete far arm/leg silhouette consistent in the share
// view, including the rear hand requested by the user. A single SVG filter
// preserves each piece's existing transparency and leaves weapons alone.
const REAR_LIMB_SLOTS=new Set(['backshoulder','backhand','backthigh','backshin','backfoot']);
const REAR_LIMB_FILTER='<filter id="rear-limb-silhouette" x="-100%" y="-100%" width="300%" height="300%" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/></filter>';
const backdropBlendCache=new WeakMap();
function additiveCape(){return !!assets.cape?.symbols?.has('AlvaroBalckCasterCapeBF26')}
function capeBackdropBlend(){
 const doc=assets.cape;if(!doc||!visiblePart('cape'))return false;
 if(backdropBlendCache.has(doc))return backdropBlendCache.get(doc);
 const seen=new Set();let leaves=0;
 function walk(id,inherited=0,depth=0){
  if(depth>40)return false;const k=id+':'+inherited;if(seen.has(k))return true;seen.add(k);
  const def=doc.defs.get(id);if(!def)return true;
  if(def.type==='shape'||def.type==='morph'){leaves++;return inherited===13}
  for(const frame of def.frames)for(const p of frame){
   if(p.visible===false||doc.clickButtons?.has(p.id))continue;
   if(p.clip||p.filters?.length||p.blend&&p.blend!==1&&p.blend!==13)return false;
   if(!walk(p.id,p.blend===13?13:inherited,depth+1))return false;
  }
  return true;
 }
 const result=walk(entry(doc))&&leaves>0;backdropBlendCache.set(doc,result);return result;
}
function capeEffectsPose(frame){const p=poseItems(rig.frames[clip.start+frame]||[]).find(x=>x.name==='cape');return p?'<use href="#'+rigUseID('cape')+'" transform="matrix('+p.matrix.join(' ')+')" opacity="'+p.opacity+'"/>':''}
function poseMarkup(frame){
 let actual=rig.frames[clip.start+frame]||[],out='';
 for(let item of poseItems(actual)){if(item.name==='cape'&&capeBackdropBlend())continue;if(assets.body&&item.name!=='head'&&!itemStates[item.name])continue;out+='<use href="#'+rigUseID(item.name,frame)+'" transform="matrix('+item.matrix.join(' ')+')" opacity="'+item.opacity+'"'+(item.name==='cape'&&additiveCape()?' style="mix-blend-mode:plus-lighter"':'')+(REAR_LIMB_SLOTS.has(item.name)?' filter="url(#rear-limb-silhouette)"':'')+'/>'}
 return out
}
function mergeBounds(a,b){if(!a)return b;if(!b)return a;return [Math.min(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.max(a[3],b[3])]}
function affineBounds(b,m){if(!b)return null;let p=[[b[0],b[2]],[b[0],b[3]],[b[1],b[2]],[b[1],b[3]]].map(([x,y])=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]);return [Math.min(...p.map(a=>a[0])),Math.max(...p.map(a=>a[0])),Math.min(...p.map(a=>a[1])),Math.max(...p.map(a=>a[1]))]}
// Frame the union of all source attachment placements in this clip. Measure
// first-frame artwork once per slot and combine with the actual pose matrices.
function sourceClipBounds(){
 if(!rig||!clip)return null;
 const options=makeOptions(),bounds={};
 for(const slot of [...Object.keys(PARTS).filter(s=>visibility.armor||s==='head'),...ITEM_SLOTS.filter(visiblePart)]){
  const {doc,id}=partAsset(slot);
  if(!doc||id===undefined)continue;
  try{bounds[slot]=SWF.symbolBounds(doc,id,0,{order:options.order,hide:options.hide,localTime:true,heldTimeline:(d,i)=>timelineHoldMode(slot,d,i),timelineWindow:(d,i)=>playbackWindow(slot,d,i),symbolFrame:(d,i,f)=>playbackFrame(slot,d,i,f)},0,[slot]);}catch{}
 }
 if(visiblePart('hair'))bounds.head=mergeBounds(bounds.head,bounds.hair);
 let total=null;
 for(let i=clip.start;i<clip.end;i++)for(const item of poseItems(rig.frames[i]||[]))if(bounds[item.name])total=mergeBounds(total,affineBounds(bounds[item.name],item.matrix));
 return total;
}
// All profiles share the same source rig, stage coordinates and floor anchor.
 // Never resize based on the bounds of armour, wings, weapon, cape or pet.
function rigTransform(){const s=CHARACTER_SCALE*state.zoom,rotation=state.rotation||0;return 'translate('+(CHARACTER_ORIGIN_X+state.dx)+' '+(CHARACTER_BASELINE_Y+state.dy)+')'+(rotation?' rotate('+rotation+' 0 '+(-1450*s)+')':'')+' scale('+(state.flip?-s:s)+' '+s+')'}
// Pet placement has its own pivot, measured from the original vector artwork.
// Rotate/resize/flip around the pet itself, not around the player registration.
const petPivotCache=new WeakMap();
function petPivot(){
 const doc=assets.pet;if(!doc)return [800*CHARACTER_SCALE,200*CHARACTER_SCALE];
 if(petPivotCache.has(doc))return petPivotCache.get(doc);
 let b=null;try{b=SWF.symbolBounds(doc,entry(doc),0)}catch{}
 let local=b?[(b[0]+b[1])/2,(b[2]+b[3])/2]:[0,0];
 const m=accessoryMatrix('pet'),x=m[0]*local[0]+m[2]*local[1]+m[4],y=m[1]*local[0]+m[3]*local[1]+m[5],pivot=[-x*CHARACTER_SCALE,y*CHARACTER_SCALE];
 petPivotCache.set(doc,pivot);return pivot;
}
function petTransform(){
 const zoom=state.petZoom??1,rotation=state.petRotation||0,flip=state.petFlip!==false;
 let transform='translate('+(PET_ORIGIN_X+state.petDx)+' '+(PET_BASELINE_Y+state.petDy)+')';
 if(zoom!==1||rotation||!flip){const [x,y]=petPivot();transform+=' translate('+x+' '+y+')'+(rotation?' rotate('+rotation+')':'')+' scale('+(flip?zoom:-zoom)+' '+zoom+') translate('+(-x)+' '+(-y)+')'}
 return transform+' scale('+(-CHARACTER_SCALE)+' '+CHARACTER_SCALE+')';
}
const PLACEMENT_DEFAULTS={dx:0,dy:0,zoom:1,rotation:0,flip:true,petDx:0,petDy:0,petZoom:1,petRotation:0,petFlip:true,bothZoom:1,bothRotation:0,bothFlip:true};
function resetPlacement(target='both'){
 if(target==='player')Object.assign(state,{dx:0,dy:0,zoom:1,rotation:0,flip:true});
 else if(target==='pet')Object.assign(state,{petDx:0,petDy:0,petZoom:1,petRotation:0,petFlip:true});
 else Object.assign(state,PLACEMENT_DEFAULTS);
}
function placementValues(target){
 if(target==='pet')return {zoom:state.petZoom??1,rotation:state.petRotation||0,flip:state.petFlip!==false};
 if(target==='both')return {zoom:state.bothZoom??1,rotation:state.bothRotation||0,flip:state.bothFlip!==false};
 return {zoom:state.zoom,rotation:state.rotation||0,flip:state.flip};
}
const wrapAngle=a=>((a+180)%360+360)%360-180;
function changePlacement(target,operation,value){
 if(target!=='both'){
  const key=target==='pet'?{zoom:'petZoom',rotation:'petRotation',flip:'petFlip'}[operation]:operation;
  state[key]=operation==='flip'?!placementValues(target).flip:value;return;
 }
 // Both is a true group operation. Preserve each member's individual
 // scale/angle offsets while transforming their spacing about the midpoint.
 const [px,py]=petPivot(),player=[CHARACTER_ORIGIN_X+state.dx,CHARACTER_BASELINE_Y+state.dy-1450*CHARACTER_SCALE*state.zoom],pet=[PET_ORIGIN_X+state.petDx+px,PET_BASELINE_Y+state.petDy+py];
 const center=[(player[0]+pet[0])/2,(player[1]+pet[1])/2],group=placementValues('both');
 let ratio=1,angle=0,reflect=false;
 if(operation==='zoom'){
  ratio=clamp(value/group.zoom,Math.max(.25/state.zoom,.25/state.petZoom),Math.min(2/state.zoom,2/state.petZoom));
  state.bothZoom=group.zoom*ratio;state.zoom*=ratio;state.petZoom*=ratio;
 }else if(operation==='rotation'){
  angle=value-group.rotation;state.bothRotation=value;state.rotation=wrapAngle(state.rotation+angle);state.petRotation=wrapAngle(state.petRotation+angle);
 }else if(operation==='flip'){
  reflect=true;state.bothFlip=!group.flip;state.flip=!state.flip;state.petFlip=!state.petFlip;
  state.rotation=wrapAngle(-state.rotation);state.petRotation=wrapAngle(-state.petRotation);state.bothRotation=wrapAngle(-group.rotation);
 }
 const rad=angle*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
 const apply=([x,y])=>{const u=(x-center[0])*ratio*(reflect?-1:1),v=(y-center[1])*ratio;return [center[0]+u*c-v*s,center[1]+u*s+v*c]};
 const a=apply(player),b=apply(pet);
 state.dx=a[0]-CHARACTER_ORIGIN_X;state.dy=a[1]-CHARACTER_BASELINE_Y+1450*CHARACTER_SCALE*state.zoom;
 state.petDx=b[0]-PET_ORIGIN_X-px;state.petDy=b[1]-PET_BASELINE_Y-py;
}
function shadowOffset(bottoms){
 // Use the midpoint of the foot contact depths, with the soft ellipse
 // centred behind the toes instead of directly below the lowest toe.
 return bottoms.length?clamp(bottoms.reduce((a,b)=>a+b,0)/bottoms.length-220,-300,180):-130;
}
function petMarkup(){if(!visiblePart('pet')||!itemStates.pet)return '';const matrix=accessoryMatrix('pet');return '<g id="pet-placement" transform="'+petTransform()+'"><use href="#'+rigUseID('pet')+'" transform="matrix('+matrix.join(' ')+')"/></g>'}
function groundShadow(r){
 if(state.background==='transparent'||visiblePart('misc')||!visibility.armor)return '';
 const body=assets.body,avatar=body?.defs.get(body.symbols.get('AvatarMC')),placement=avatar?.frames[0].find(x=>x.name==='shadow');if(!placement)return '';
 // The original soft black shadow sits under the boots, not at the rig's
 // registration point. Measure the feet in Idle, independent of current pose.
 const idle=rig?.clips.find(x=>/^idle$/i.test(x.name)),boots=poseItems(rig?.frames[idle?.start??0]||[],true).filter(x=>['backfoot','frontfoot','idlefoot'].includes(x.name));
 const bottoms=boots.map(x=>{const {doc,id}=partAsset(x.name);return doc&&id!==undefined?affineBounds(SWF.symbolBounds(doc,id,0),x.matrix)?.[3]:undefined}).filter(Number.isFinite);
 const y=shadowOffset(bottoms),
 m=placement.matrix||ID,scale=CHARACTER_SCALE*Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2]));
 const art=r.symbol(body,placement.id,0,CX),bounds=SWF.symbolBounds(body,placement.id);
 return '<g id="ground-shadow" transform="translate(0 '+y+')" opacity="'+(placement.cx?.m?.[3]??.75)+'"><g transform="matrix('+m.join(' ')+')"><g'+r.filterMarkup(placement.filters,null,scale,bounds)+'>'+art+'</g></g></g>';
}
function createAnimatedScene(width=2200,height=1400){
 geometryBank={epoch:sceneEpoch,paths:new Map(),art:new WeakMap(),serial:0,pending:[],sharedPending:[],sharedBytes:0,staticCount:0};
 let r=new SVGRenderer('scene-'+sceneEpoch+'-'),pieces=rigParts(r),bg='';
 if(state.background==='asset'&&itemStates.background){const f=itemSourceFrame('background');itemStates.background.last=itemFrameKey('background',f);bg='<g id="'+rigUseID('background')+'">'+itemArtwork('background',f)+'</g>'}
 else if(state.background==='studio'){r.defs.push('<radialGradient id="studio" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="#777e8a"/><stop offset="1" stop-color="#333942"/></radialGradient>');bg='<rect width="11000" height="7000" fill="url(#studio)"/>'}
 else if(state.background==='solid')bg='<rect width="11000" height="7000" fill="'+state.bgColor+'"/>';
 r.defs.push(REAR_LIMB_FILTER,pieces,'<defs id="source-geometry">'+geometryBank.pending.splice(0).map(({key,d})=>'<path id="'+key+'" d="'+d+'"/>').join('')+geometryBank.sharedPending.splice(0).join('')+'</defs>');
 let shadow=groundShadow(r);
 const capeEffects=capeBackdropBlend()?'<g id="cape-effects" style="mix-blend-mode:overlay" transform="'+rigTransform()+'">'+capeEffectsPose(relativeFrame)+'</g>':'';
 const fit=Math.min(width,height)/7000,cover=Math.max(width/11000,height/7000);
 const transform=scale=>'translate('+(width-11000*scale)/2+' '+(height-7000*scale)/2+') scale('+scale+')';
 const foreground=capeEffects+'<g id="avatar" transform="'+rigTransform()+'">'+shadow+'<g id="rig-pose">'+poseMarkup(relativeFrame)+'</g></g>'+petMarkup();
 return r.document('<g transform="'+transform(cover)+'">'+bg+'</g><g transform="'+transform(fit)+'">'+foreground+'</g>',[0,0,width,height],width,height)
}
let assetGrant='';
async function viewerFetch(url){
 const token=document.querySelector('meta[name="viewer-token"]')?.content;
 if(!token)throw Error('Viewer session unavailable. Reload the page.');
 const isAsset=/^\/api\/(asset|background)\?/.test(url);
 const headers=url.startsWith('/api/')?{'X-Viewer-Token':isAsset&&assetGrant?assetGrant:token}:{};
 const result=await fetch(url,{cache:'no-store',credentials:'same-origin',mode:'same-origin',headers});
 if(url.startsWith('/api/v3/character?'))assetGrant=result.headers.get('X-Asset-Grant')||'';
 return result;
}
async function fetchJSON(url){const res=await viewerFetch(url);let data;try{data=await res.json()}catch(e){if(res.status===429)throw Error('Too many requests. Please wait a minute.');throw Error('The lookup server is not responding. Check the API deployment.')}if(!res.ok)throw Error(data.error||'Could not load this character.');return data}
async function profileAsset(slot,item,gender,loadCache=new Map(),reader){if(!item)return null;let pending=loadCache.get(item.path);if(!pending){pending=(async()=>{const res=reader?await reader(item.path):await viewerFetch('/api/asset?path='+encodeURIComponent(item.path));if(!res.ok){let data=await res.json().catch(()=>({}));throw Error(data.error||'Could not load '+item.name)}return SWF.parseSWF(await res.arrayBuffer(),item.path.split('/').pop())})();loadCache.set(item.path,pending)}let doc=await pending;doc={...doc};doc.symbolLink=item.link;doc.displayName=item.name;doc.gender=gender;doc.assetPath=item.path;doc.weaponType=item.type||(/^items\/gauntlets\//i.test(item.path)?'Gauntlet':/^items\/daggers\//i.test(item.path)?'Dagger':'');
 if(slot==='armor'){let parts=armorSymbols(doc);if(parts.chest===undefined)throw Error('The equipped armour does not contain compatible character parts.')}
 else if(!hasVectorArtwork(doc,slot==='background'?0:entry(doc))&&slot!=='weapon')throw Error('No supported vector artwork in any frame of '+item.name+'.');
 return doc;
}
async function loadProfileBackground(info,reader){
 const bg=info.background;
 if(!bg?.path)return defaultProfileBackground();
 const filename=bg.path.split('/').pop();
 if(filename===original.background?.name)return {...original.background,displayName:bg.name};
 return backgroundAsset(bg.index,bg.name,reader,bg.path);
}