'use strict';
const Sync28=(()=>{
/** Portable PERSONAL SYNC laboratory model. No network, browser storage or credentials. */
const FORMAT='personal-sync-lab-1';
const ID=/^[A-Za-z0-9_-]{1,100}$/;
const HEX=/^[a-f0-9]{64}$/;
const MAX_BYTES=8*1024*1024, MAX_NODES=1000, MAX_PARENTS=2;
const MAX_GRAPH_BYTES=64*1024*1024, MAX_SAFETY_BYTES=16*1024*1024, MAX_SAFETY=100;
const utf8=new TextEncoder();
const clone=x=>structuredClone(x);
class SyncError extends Error {
  constructor(code, message=code){ super(message); this.name='SyncError'; this.code=code; }
}
function require(ok,code,message){if(!ok)throw new SyncError(code,message);}
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const badKey=new Set(['__proto__','prototype','constructor']);
function canonical(x, depth=0){
  require(depth<=64,'STOP_DATA','JSON階層が上限を超えています');
  if(x===null||typeof x==='boolean'||typeof x==='string')return JSON.stringify(x);
  if(typeof x==='number'){require(Number.isFinite(x),'STOP_DATA');return JSON.stringify(x);}
  if(Array.isArray(x)){require(Object.keys(x).length===x.length,'STOP_DATA');return '['+Array.from(x,y=>canonical(y,depth+1)).join(',')+']';}
  require(x&&typeof x==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(x)),'STOP_DATA');
  const keys=Object.keys(x).sort(cmp);
  require(keys.every(k=>!badKey.has(k)),'STOP_DATA');
  return '{'+keys.map(k=>JSON.stringify(k)+':'+canonical(x[k],depth+1)).join(',')+'}';
}

const subtle=crypto.subtle;
const aad=(ctx,epoch)=>utf8.encode(canonical(['personal-sync-sealed-lab-v1',ctx,epoch]));
function valid(ctx,epoch){
 require(ctx?.lab===true&&['account','app','vault','record'].every(k=>typeof ctx[k]==='string'&&ctx[k].length>0&&ctx[k].length<=100),'STOP_DATA');
 require(Number.isSafeInteger(epoch)&&epoch>0,'STOP_DATA');
}
const newSealingKey=()=>subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
async function sealRecord(key,ctx,epoch,raw){
 valid(ctx,epoch);require(typeof raw==='string'&&raw.length<=MAX_BYTES,'STOP_LIMIT');
 const bytes=utf8.encode(raw);require(bytes.length<=MAX_BYTES,'STOP_LIMIT');
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const sealed=await subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(ctx,epoch),tagLength:128},key,bytes);
 return {epoch,iv,ciphertext:new Uint8Array(sealed)};
}
async function openRecord(key,ctx,box){
 valid(ctx,box?.epoch);
 require(box.iv instanceof Uint8Array&&box.iv.length===12&&box.ciphertext instanceof Uint8Array&&box.ciphertext.length>=16&&box.ciphertext.length<=MAX_BYTES+16,'STOP_DATA');
 try{
  const plain=await subtle.decrypt({name:'AES-GCM',iv:box.iv,additionalData:aad(ctx,box.epoch),tagLength:128},key,box.ciphertext);
  return new TextDecoder('utf-8',{fatal:true}).decode(plain);
 }catch{require(false,'STOP_HASH','暗号化された記録の確認に失敗しました');}
}

const ctx={lab:true,account:'offline',app:'personal-os',vault:'temporary',record:'workspace-v1'};
function ensure(ok,msg='形式を確認できません。母艦から再度書き出してください。'){if(!ok)throw Error(msg)}
function contains(a,b){
 if(a===b)return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 if(Array.isArray(a)&&a.length!==b.length)return false;
 return Object.keys(a).every(k=>Object.hasOwn(b,k)&&contains(a[k],b[k]))
}
async function verify(raw){
 ensure(utf8.encode(raw).length<=MAX_BYTES,'容量が８MiBを超えています。移行は保留してください。');
 const x=JSON.parse(raw);
 ensure(raw===JSON.stringify(x,null,2)||raw===JSON.stringify(x),'書き出し時の形式と異なります。編集せずに選び直してください。');
 canonical(x);
 const base=validate(x);
 ensure(x.revision.trim()&&contains(x,base),'読み戻すと変わる項目があります。移行は保留してください。');
 for(const list of [base.apps,base.ideas,base.files,base.actions,base.plans]){
  ensure(list.every(a=>a.id.trim())&&new Set(list.map(a=>a.id)).size===list.length,'登録IDの不足・重複があります。移行は保留してください。')
 }
 const key=await newSealingKey(),sealed=await sealRecord(key,ctx,1,raw);
 const back=await openRecord(key,ctx,sealed);
 ensure(raw===back&&canonical(validate(JSON.parse(back)))===canonical(base),'復号後のデータに差があります。移行は保留してください。');
 return [base.formatVersion,...[base.apps,base.actions,base.ideas,base.plans,base.files].map(a=>a.length)]
}
async function selftest(){
 let count=0;
 const reject=async fn=>{let blocked=false;try{await fn()}catch{blocked=true}ensure(blocked);count++};
 for(let i=1;i<=4;i++){
  const x=initial();x.formatVersion=i;
  if(i>=2)x.actions.push({id:'A',name:'例',kind:'workflow',category:'例',body:'確認 | https://example.org/',favorite:true});
  if(i>=4)x.plans.push({id:'P',name:'企画',status:'構想'});
  ensure((await verify(JSON.stringify(x,null,2)))[0]===i);count++
 }
 const x=initial();
 for(const item of [{formatVersion:5},{apps:[x.apps[0],x.apps[0]]},{theme:'若葉'},{secret:'dummy'},{apps:[{...x.apps[0],url:'javascript:void(0)'}]},{ideas:[{name:'idなし'}]}])await reject(()=>verify(JSON.stringify({...x,...item})));
 const k=await newSealingKey(),box=await sealRecord(k,ctx,1,'trial');
 await reject(()=>openRecord(k,{...ctx,record:'other'},box));
 box.ciphertext[0]^=1;await reject(()=>openRecord(k,ctx,box));
 ensure(count===12);return count
}
const base='https://www.googleapis.com',scope=base+'/auth/drive.file',api='/drive/v3/files',folderType='application/vnd.google-apps.folder';
const assert=(ok,msg='照合失敗')=>{if(!ok)throw Error(msg)};
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{5,160}$/.test(id);
const roles=['PC','iPhone','iPad'],rand=()=>crypto.getRandomValues(new Uint8Array(16)),hex=a=>Array.from(a,n=>n.toString(16).padStart(2,'0')).join(''),b64=a=>btoa(String.fromCharCode(...a)),un=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const sha=async s=>hex(new Uint8Array(await subtle.digest('SHA-256',utf8.encode(s))));
function context(g,r){return {lab:true,account:g.owner,vault:g.folder,app:'sync272',record:r}}
async function unpack(key,g,r,x){return JSON.parse(await openRecord(key,context(g,r),{epoch:1,iv:un(x.iv),ciphertext:un(x.ct)}))}
const fName=id=>'PERSONAL-SYNC-272-'+id,fields='id,name,parents,shared,ownedByMe,trashed,mimeType,appProperties,version,md5Checksum';
function drive(call){
 const verify=(x,g,isFolder=false)=>{
  assert(validId(x.id)&&x.ownedByMe===true&&x.shared===false&&x.trashed===false&&x.appProperties?.sync272===g.site&&(isFolder?x.id===g.folder&&x.name===fName(g.site)&&x.mimeType===folderType:x.parents?.length===1&&x.parents[0]===g.folder&&x.mimeType==='application/json'),'保存先が不一致、または共有中です。操作を停止しました')
 };
 async function check(g){assert(validId(g.folder));verify(await call(api+'/'+g.folder+'?fields='+fields),g,true)}
 async function read(g,id,name,expected){
  assert(validId(id));const meta=await call(api+'/'+id+'?fields='+fields);verify(meta,g);assert(meta.id===id&&meta.name===name);
  if(expected)assert(stampOf(meta,g)===expected,'一覧と保存情報が不一致です。少し待って最新を確認してください');
  const body=await call(api+'/'+id+'?alt=media');
  if(expected){
   const end=await call(api+'/'+id+'?fields='+fields);verify(end,g);
   assert(end.id===id&&end.name===name&&stampOf(end,g)===expected,'照合中に記録が変わりました。再確認してください')
  }
  return body
 }
 async function list(site,parent){
  assert(/^[0-9a-f]{12}$/.test(site)&&(!parent||validId(parent)),'グループ番号を確認してください');
  let q="trashed=false and appProperties has { key='sync272' and value='"+site+"' } and "+(parent?"'"+parent+"' in parents":"name='"+fName(site)+"' and mimeType='"+folderType+"'");
  const x=await call(api+'?spaces=drive&pageSize=100&fields=nextPageToken,incompleteSearch,files('+fields+')&q='+encodeURIComponent(q));
  assert(!x.nextPageToken&&!x.incompleteSearch&&x.files.length<90,'一覧の確認不可または検証上限です。追加を停止してください');return x.files
 }
 return {check,read,list};
}
function stampOf(x,g){
 assert(x.ownedByMe===true&&x.shared===false&&x.trashed===false&&x.parents?.length===1&&x.parents[0]===g.folder&&x.appProperties?.sync272===g.site&&x.mimeType==='application/json','検証用ファイルの保存先や共有状態が変わりました');
 return x.version&&x.md5Checksum?[x.id,String(x.version),x.md5Checksum].join(':'):null
}
// Registration checks read only synthetic group data. No workspace argument is accepted.
async function simulate(){
 const a=validate(initial()),b=clone(a),c=clone(a),e=clone(a);
 b.apps.reverse();c.apps[0].favorite=!a.apps[0].favorite;e.theme='light';
 const k=await newSealingKey();
 const [pc,phone,pad]=await Promise.all([b,c,e].map(async(x,i)=>{
  const domain={...ctx,record:'demo-'+i};
  return JSON.parse(await openRecord(k,domain,await sealRecord(k,domain,1,JSON.stringify(x))))
 }));
 const m=DC.mergeSettings(a,pc,phone),n=DC.mergeSettings(a,m.merged,pad);
 assert(!m.conflicts.length&&!n.conflicts.length&&n.merged.theme==='light'&&n.merged.apps.at(-1).id===a.apps[0].id&&n.merged.apps.at(-1).favorite===c.apps[0].favorite);
 pc.theme='system';assert(DC.mergeSettings(a,pc,pad).conflicts.length===1)
}
const absent='登録が見つかりません。SYNC LINKを使った通常ブラウザとアカウントを確認してください。';
async function registrations(){
 const name='personal-sync-link-272';
 if(indexedDB.databases)assert((await indexedDB.databases()).some(x=>x.name===name),absent);
 return new Promise((resolve,reject)=>{
  const req=indexedDB.open(name);
  req.onupgradeneeded=()=>req.transaction.abort();
  req.onblocked=req.onerror=()=>reject(Error(absent));
  req.onsuccess=()=>{
   const db=req.result;
   try{
    const tx=db.transaction('keys','readonly'),r=tx.objectStore('keys').getAll();
    tx.oncomplete=()=>resolve(r.result.filter(g=>roles.includes(g?.role)&&g.key&&!g.waiting&&!g.closed));
    tx.onabort=()=>reject(Error(absent))
   }catch{reject(Error(absent))}finally{db.close()}
  }
 })
}
async function inspectGroup(guard,signal){
 const all=await registrations();assert(all.length,absent);
 assert(connected(),'下のGoogle認証を済ませてから、もう一度照合してください。');
 const auth=token;
 const check=()=>{guard();assert(!signal.aborted&&connected()&&auth===token,'接続が変わりました。再認証してください。')};
 async function get(path){
  check();
  assert(path.startsWith('/drive/v3/'));
  const res=await fetch(base+path,{method:'GET',redirect:'error',cache:'no-store',signal,headers:{Authorization:'Bearer '+auth}});
  assert(res.ok,res.status===401?'再認証が必要です。':'検証グループを読めません。通信とアカウントを確認してください。');
  const obj=await res.json();check();return obj
 }
 const user=(await get('/drive/v3/about?fields=user(permissionId)')).user;
 assert(user?.permissionId,absent);
 const owner=await sha('lab272-'+user.permissionId),found=all.filter(x=>x.owner===owner);
 assert(found.length===1,absent);
 const g=found[0];assert(!g.pending&&!g.prefPending,'検証版に未確定の送信があります。検証版で状態を確認してください。');
 const {folder,header,pub,slots,stop,site}=g;
 const h={owner,folder,header,pub,slots,stop};
 assert([folder,header,slots.iPhone,slots.iPad,stop].every(validId)&&site===(await sha(canonical(h))).slice(0,12));
 await navigator.locks.request('ps272-'+owner,{ifAvailable:true},async lock=>{
  assert(lock,'別タブで検証中です。終了後に再確認してください。');
  const d=drive(get);
  const snapshot=async()=>{
   await d.check(g);
   const rows=await d.list(site,folder);
   assert(!rows.some(x=>x.id===stop||x.name==='closed.json'),'終了したグループです。照合を停止しました。');
   const tags=[];
   for(const [id,name] of [[header,'start.json'],[slots.iPhone,'grant-iPhone.json'],[slots.iPad,'grant-iPad.json']]){
    const matches=rows.filter(x=>x.name===name);
    assert(matches.length===1&&matches[0].id===id,'３台分の登録記録が揃っていません。検証版を確認してください。');
    const stamp=stampOf(matches[0],g);assert(stamp);tags.push(stamp)
   }
   return tags
  };
  const first=await snapshot(),start=await d.read(g,header,'start.json',first[0]);
  assert(canonical(start.h)===canonical(h));
  const n=await unpack(g.key,g,'initial',start.baseCount);
  assert(Number.isSafeInteger(n)&&n>=0&&n===g.initial);
  assert(canonical(first)===canonical(await snapshot()));
  const again=(await registrations()).filter(x=>x.owner===owner);
  assert(again.length===1&&again[0].site===site&&again[0].version===g.version&&again[0].role===g.role);
  check()
 });
 return g.role
}
// Device enrolment only. No authority to read or send workspace contents.
const Enrol=(()=>{
 const mobile=['iPhone','iPad'],marker='personal-os-devices-281',name='PERSONAL-OS-Devices',mismatch='端末の記録が一致しません。登録を止め、PCで確認してください。';
 const algo={name:'ECDSA',namedCurve:'P-256'},sig={name:'ECDSA',hash:'SHA-256'};
 const bytes=x=>utf8.encode(canonical(x)),digest=x=>sha(canonical(x));
 async function keys(){
  const k=await subtle.generateKey(algo,false,['sign','verify']);
  return {priv:k.privateKey,pub:b64(new Uint8Array(await subtle.exportKey('raw',k.publicKey)))}
 }
 async function sign(k,data){return {data,proof:b64(new Uint8Array(await subtle.sign(sig,k.priv,bytes(data))))}}
 async function trusted(pub,x){
  const key=await subtle.importKey('raw',un(pub),algo,false,['verify']);
  assert(await subtle.verify(sig,key,un(x.proof),bytes(x.data)),mismatch);
  return x.data
 }
 const pin=async x=>(await digest(x)).slice(0,12);
 const pretty=x=>x.match(/.{1,4}/g).join('-');
 const clean=x=>x.toLowerCase().replace(/[\s-]/g,'');
 async function storage(){
  const db=await new Promise((yes,no)=>{
   const r=indexedDB.open(marker,1);
   r.onupgradeneeded=()=>r.result.createObjectStore('local');
   r.onsuccess=()=>yes(r.result);r.onblocked=r.onerror=()=>no(Error('端末保存を開けません。別タブを閉じて再試行してください。'))
  });
  function tx(mode,fn){return new Promise((yes,no)=>{
   const t=db.transaction('local',mode),r=fn(t.objectStore('local'));
   t.oncomplete=()=>yes(r.result);t.onabort=()=>no(Error('端末に保存できません。空き容量を確認してください。'))
  })}
  return {load:()=>tx('readonly',s=>s.get('this')),save:v=>tx('readwrite',s=>s.put(v,'this')),close:()=>db.close()}
 }
 const fileName=t=>t+'.json';
 class Temporary extends Error{constructor(kind){super('一時的な通信エラーです。設定を変更せず再照合してください。');this.kind=kind}}
 const transient=status=>[408,429,500,502,503,504].includes(status);
 function transport(guard,signal){
  const fields='id,name,mimeType,parents,ownedByMe,shared,trashed,appProperties,version,size';
  async function call(path,options={}){
   guard();
   let r;try{r=await fetch(base+path,{cache:'no-store',redirect:'error',...options,signal,headers:{...options.headers,Authorization:'Bearer '+token}})}catch(e){if(!signal.aborted&&e instanceof TypeError)throw new Temporary('network');throw e}
   guard();if(transient(r.status))throw new Temporary('network');
   if(r.status===404&&options.method!=='POST')return null;
   assert(r.ok,r.status===401?'認証切れです。再認証後に登録状況を確認してください。':'Driveの応答を確認できません。再送せず登録状況を確認してください。');
   let out;try{out=await r.json()}catch(e){if(!signal.aborted&&e instanceof TypeError)throw new Temporary('network');throw e}guard();return out
  }
  function check(x,parent,type){
   assert(x&&validId(x.id)&&x.ownedByMe===true&&x.shared===false&&x.trashed===false&&(type==='maint296'?x.appProperties?.posMaint==='pos-maint-296':type==="vault29"?x.appProperties?.posVault===marker:x.appProperties?.posDevice===marker)&&
    (parent?x.mimeType==='application/json'&&x.name===fileName(type)&&x.parents?.length===1&&x.parents[0]===parent&&Number(x.size)<=(type==="vault29"?4800000:16384):
     x.name===name&&x.mimeType===folderType),mismatch)
  }
  async function list(parent){
   const q="trashed=false and appProperties has { key='posDevice' and value='"+marker+"' } and "+(parent?"'"+parent+"' in parents":"mimeType='"+folderType+"'");
   const v=await call(api+'?spaces=drive&pageSize=100&fields=nextPageToken,incompleteSearch,files('+fields+')&q='+encodeURIComponent(q));
   assert(v&&!v.nextPageToken&&!v.incompleteSearch&&Array.isArray(v.files)&&v.files.length<99,'登録履歴の一覧が不完全です。操作を止めてください。');
   return v.files
  }
  async function read(id,parent,type,expected){
   assert(validId(id));
   const path=api+'/'+id,meta=()=>call(path+'?fields='+fields),first=await meta();
   if(!first)return null;
   check(first,parent,type);assert(first.id===id,mismatch);
   if(!parent)return true;
   const body=await call(path+'?alt=media'),end=await meta();
   check(end,parent,type);assert(body&&end.id===id&&first.version&&end.version,mismatch);
   if(first.version===end.version)return body;
   if(type==='maint296'){
    assert(BigInt(end.version)>BigInt(first.version)&&(!expected||canonical(body)===canonical(expected)),mismatch);
    throw new Temporary('version')
   }
   const stop='読込中に版が変わりました。再送せず「今すぐ照合・同期」で確認してください。';
   assert(type==='vault29'&&expected&&BigInt(end.version)>BigInt(first.version)&&canonical(body)===canonical(expected),stop);
   // Recheck only a locally retained signed envelope. Never repeat an upload here.
   await new Promise(resolve=>setTimeout(resolve,600));
   const second=await call(path+'?alt=media'),after=await meta();
   check(after,parent,type);
   assert(after.id===id&&after.version===end.version&&second&&canonical(second)===canonical(expected),'送信記録の再照合が完了しません。自動反映を停止しました。');
   return second
  }
  async function put({id,parent,type,body,beforePost}){
   const meta={id,name:parent?fileName(type):name,mimeType:parent?'application/json':folderType,appProperties:type==='maint296'?{posMaint:'pos-maint-296'}:type==='vault29'?{posVault:marker}:{posDevice:marker}};
   if(parent){
    assert(await read(parent),mismatch);meta.parents=[parent];
    const boundary='pos'+hex(rand());
    const part=(v)=>'--'+boundary+'\r\nContent-Type: application/json; charset=utf-8\r\n\r\n'+JSON.stringify(v)+'\r\n';
    guard();beforePost?.();await call('/upload'+api+'?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body:part(meta)+part(body)+'--'+boundary+'--\r\n'})
   }else await call(api+'?fields=id',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(meta)})
  }
  async function id(){const x=(await call(api+'/generateIds?count=1&space=drive&type=files')).ids[0];assert(validId(x));return x}
  async function owner(){const v=(await call('/drive/v3/about?fields=user(permissionId)')).user;assert(v?.permissionId);return sha(marker+'|'+v.permissionId)}
  async function vaultList(parent){
   assert(validId(parent));
   const q="trashed=false and appProperties has { key='posVault' and value='"+marker+"' } and '"+parent+"' in parents";
   const all=[];let pageToken='';
   do{
    const result=await call(api+'?spaces=drive&pageSize=1000&fields=nextPageToken,incompleteSearch,files('+fields+')&q='+encodeURIComponent(q)+(pageToken?'&pageToken='+encodeURIComponent(pageToken):''));
    assert(result&&!result.incompleteSearch&&Array.isArray(result.files)&&(!pageToken||result.files.length),'同期履歴の一覧が不完全です。');
    for(const x of result.files){check(x,parent,'vault29');assert(x.version,mismatch);all.push(x)}
    assert(all.length<=2000,'2000世代に達したため同期を停止しました。');
    pageToken=result.nextPageToken
   }while(pageToken);
   assert(new Set(all.map(x=>x.id)).size===all.length,mismatch);return all
  }
  return {owner,id,list,read,put,check,vaultList,viewCall:call}
 }
 async function ledger(d,owner,local){
  const roots=await d.list('');
  if(!roots.length){assert(!local,mismatch);return null}
  assert(roots.length===1,'登録先が複数あります。作成を止めてください。');
  d.check(roots[0],'');
  const folder=roots[0].id;
  assert(!local||local.folder===folder,mismatch);
  const rows=await d.list(folder);
  const starts=rows.filter(r=>r.name==='start.json');
  assert(starts.length===1,'PCで登録準備を完了してから再確認してください。');
  const start=await d.read(starts[0].id,folder,'start');
  const h=await trusted(start.data.pub,start);
  assert(h.kind===marker&&h.folder===folder&&h.owner===owner&&h.id===starts[0].id&&validId(h.next),mismatch);
  const anchor=await digest(start);
  assert(!local||local.anchor===anchor,mismatch);
  const events=rows.filter(x=>x.name==='approval.json'),slots={},history=[anchor],used=new Set();
  let next=h.next;
  for(let i=0;i<events.length;i++){
   assert(events.some(x=>x.id===next),mismatch);
   const entry=await d.read(next,folder,'approval'),a=await trusted(h.pub,entry);
   assert(a.anchor===anchor&&a.previous===history.at(-1)&&a.id===next&&mobile.includes(a.role)&&validId(a.next)&&!used.has(a.request)&&a.pub,mismatch);
   slots[a.role]=a;used.add(a.request);history.push(await digest(entry));next=a.next
  }
  assert(!await d.read(next,folder,'approval'),'登録一覧の反映待ちです。少し待って再確認してください。');
  assert(!local?.last||history.includes(local.last),'以前の承認履歴が不足しています。操作を停止しました。');
  return {anchor,folder,admin:h.pub,next,head:history.at(-1),slots,rows,used}
 }
 async function requestFor(d,g,id){
  const box=await d.read(id,g.folder,'request');
  assert(box,mismatch);
  const r=await trusted(box.data.pub,box);
  assert(r.anchor===g.anchor&&mobile.includes(r.role)&&r.id===id&&!g.used.has(id)&&r.prior===(g.slots[r.role]?.id||''),mismatch);
  return box
 }
 async function identity(local,g){
  if(!local)return '未登録';
  const challenge={anchor:g.anchor,n:hex(rand())};
  await trusted(local.pub,await sign(local,challenge));
  if(local.role==='PC'){assert(local.pub===g.admin,mismatch);return '管理PC'}
  const slot=g.slots[local.role];
  if(slot?.request===local.req&&slot.pub===local.pub)return '承認済み';
  if(g.used.has(local.req)||local.prior!==(slot?.id||''))return '入れ替え済み';
  return '承認待ち'
 }
 async function tests(){
  const pc=await keys(),phone=await keys(),a=await sign(pc,{role:'iPhone',n:1});
  assert(!pc.priv.extractable&&(await trusted(pc.pub,a)).n===1);
  let stopped=0;
  try{await trusted(phone.pub,a)}catch{stopped++}
  try{await trusted(pc.pub,{...a,data:{...a.data,n:2}})}catch{stopped++}
  assert(stopped===2);
  const local={...phone,role:'iPhone',req:'x'},g={anchor:'a',slots:{iPhone:{request:'x',pub:phone.pub}},used:new Set(['x'])};
  assert(await identity(local,g)==='承認済み');g.slots.iPhone.request='y';assert(await identity(local,g)==='入れ替え済み')
 }
 function screen(stable){
  const line=el('p','先にGoogle認証し、PCから登録を始めます。','muted'),area=el('div'),note=el('p','','muted');
  line.id='deviceStatus';line.setAttribute('role','status');
  const box=panel(el('small','PERSONAL SYNC　/　v3.3'),el('h3','ホーム画面版の端末登録'),el('p','PC・iPhone・iPad 各１台。非共有のDriveに登録記録だけを追加します。設定の暗号化同期はまだ始まりません。','muted'),line,area,note);
  const add=(id,label,fn)=>{const b=button(label,fn,'primary');b.id=id;area.append(actions(b));return b};
  const refresh=()=>add('devices281','登録状況を確認',()=>run('read'));
  const init=()=>add('pc281','このPCを管理端末にする',()=>run('create'));
  refresh();
  const manual=el('details');manual.append(el('summary','登録・機種変更の手順'),el('p','① 以前の検証に使ったPCでGoogle認証後、登録状況を確認し管理端末にします。② 同じアカウントでホーム画面の母艦を開き、登録状況を確認。グループ番号がPCと一致したら役割を選んで申請。③ PCで登録状況を確認し、手元の端末の照合番号を入力して承認。④ 端末で登録状況を確認します。照合番号は本人のPC以外に入力しないでください。'),el('p','機種変更は新しい端末で同じ役割を申請してPCで入れ替えます。旧端末のデータは消えません。PCの紛失・交換には未対応です。検証版の登録や従来の同期は変更されません。旧同期の制限には使えません。'));
  box.append(manual);
  function draw(g,local,status,number){
   area.replaceChildren();refresh();
   if(!g){line.textContent='管理端末の準備前です。';init();return}
   line.textContent=(local&&local.role!=='PC'?local.role+' · ':'')+status;
   const group=el('strong','グループ '+pretty(g.anchor.slice(0,12)));group.id='groupCode281';area.prepend(group);
   if(!local||status==='入れ替え済み'){
    area.append(el('p','管理PCとグループ番号が同じことを確認し、この端末を選んでください。'));
    for(const role of mobile)if(!local||local.role===role)add('join'+role,role+(g.slots[role]?' の入れ替えを申請':' として申請'),()=>run('join',role,g.head))
   }else if(status==='管理PC'){
    for(const role of mobile){
     const exists=!!g.slots[role];
     area.append(el('h3',role+'　'+(exists?'承認済み':'未登録')));
     const input=el('input');input.id='code'+role;input.placeholder='端末に表示された照合番号';input.setAttribute('aria-label',role+'の照合番号');input.autocomplete='off';input.maxLength=20;input.spellcheck=false;
     area.append(input);
     add('approve'+role,exists?role+' を入れ替える':role+' を承認',()=>run('approve',role,g.head,clean(input.value)))
    }
   }else if(status==='承認待ち'){
    const code=el('h3','照合番号 '+pretty(number));code.id='pair281';area.append(code,el('p','管理PCで承認し、この画面で「登録状況を確認」を押してください。'))
   }
  }
  async function run(op,role='',expected='',number=''){
   if(busy){toast('処理中です。完了までお待ちください。');return}
   if(location.origin!=='https://cadagaja-max.github.io'||!location.pathname.startsWith('/personal-os/')||top!==self){line.textContent='登録は公開後の母艦で行ってください。';return}
   if(!connected()){line.textContent='下のGoogle認証を行い、登録状況を確認してください。';return}
   if(op==='approve'&&!/^[a-f0-9]{12}$/.test(number)){line.textContent='照合番号12桁を入力してください。';return}
   busy=true;area.inert=true;
   const progress=area.querySelector('button:focus');if(progress){progress.textContent='処理中…'}area.querySelectorAll('button').forEach(b=>b.disabled=true);line.textContent='登録記録を確認中… 画面を開いたままお待ちください。';line.scrollIntoView({block:'nearest'});note.textContent='';
   const auth=token,controller=new AbortController(),cancel=()=>controller.abort(),timer=setTimeout(cancel,60000);
   document.addEventListener('visibilitychange',cancel);window.addEventListener('pagehide',cancel);
   function guard(){
    stable();
    assert(!controller.signal.aborted&&box.isConnected&&!document.hidden&&connected()&&token===auth,'中断しました。再接続し、登録状況を確認してください。')
   }
   try{
    guard();assert(navigator.locks&&subtle,'通常ブラウザで開き直してください。');
    await navigator.locks.request(marker,{ifAvailable:true},async lock=>{
     assert(lock,'別タブで操作中です。完了後に確認してください。');
     const db=await storage(),d=transport(guard,controller.signal);
     try{
      let local=await db.load();
      const owner=await d.owner();assert(!local||local.owner===owner,'登録時と同じアカウントを選んでください。');
      async function save(v){guard();await db.save(v);local=await db.load();assert(local?.pub===v.pub&&local?.anchor===v.anchor&&local?.pending?.length===v.pending?.length,'端末の登録保存を確認できません。操作を止めてください。')}
      async function flush(fresh){
       while(local.pending?.length){
        const job=local.pending[0],{id,parent,type,body}=job;
        let got=await d.read(id,parent,type);
        if(!got){
         if(!fresh){
          if(op!=='retry'){
           area.replaceChildren();refresh();add('retry281','同じ登録を再確認して続ける',()=>run('retry'));
           line.textContent='未確定の登録があります。少し待って再確認してください。';return false
          }
          if(type==='approval'||type==='request'){
           const latest=await ledger(d,owner,local);
           assert(type==='request'?job.body.data.prior===(latest.slots[local.role]?.id||''):latest.head===job.head,'承認状態が変わりました。操作を中止してください。')
          }
          guard();
          if(!confirm((job.label||'端末登録')+' を同じ記録番号で再試行しますか？'))throw Error('中止しました。登録状況を再確認してください。')
         }
         if(!parent)assert((await d.list('')).length===0,mismatch);
         if(type==='start'){
          const roots=await d.list('');
          assert(roots.length===1&&roots[0].id===parent&&(await d.list(parent)).length===0,'登録先の反映待ちです。少し待ってから登録状況を確認してください。')
         }
         guard();await d.put(job);got=await d.read(id,parent,type)
        }
        assert(got&&canonical(got)===canonical(body),mismatch);
        await save({...local,last:type==='approval'?await digest(body):local.last,pending:local.pending.slice(1)})
       }
       return true
      }
      if(local?.pending?.length){if(!await flush(false))return;op='read'}
      if(op==='approve'&&local?.transfer&&!confirm('入れ替えると現在の暗号化同期は停止し、この版では再開できません。３台分の設定を退避済みですか？'))throw Error('入れ替えを中止しました。')
      let g=await ledger(d,owner,local);
      if(op==='create'){
       assert(!g&&!local,mismatch);
       assert(await inspectGroup(guard,controller.signal)==='PC','以前の検証に使用した管理PCで操作してください。');
       guard();assert(confirm('このブラウザを管理PCにしますか？ 非共有のDriveに端末登録用フォルダと署名済みの開始記録を作成します。'),'中止しました。');
       const k=await keys(),folder=await d.id(),id=await d.id(),start=await sign(k,{kind:marker,owner,folder,id,next:await d.id(),pub:k.pub});
       const anchor=await digest(start);
       await save({...k,role:'PC',owner,folder,anchor,pending:[{id:folder,body:true},{id,parent:folder,type:'start',body:start}]})
      }else if(op==='join'||op==='approve'){
       assert(g&&g.head===expected&&mobile.includes(role),'登録状況が変わりました。もう一度確認してください。');
       const {folder,anchor,head,slots}=g,prior=slots[role]?.id||'';
       if(op==='join'){
        assert(!local||(local.role===role&&await identity(local,g)==='入れ替え済み'),mismatch);
        guard();assert(confirm('管理PCとグループ番号が一致していますか？ '+role+' として公開鍵を送って申請します。'),'中止しました。');
        const k=await keys(),id=await d.id(),body=await sign(k,{anchor,role,id,pub:k.pub,prior});
        await save({...k,owner,folder,anchor,role,req:id,prior,last:head,pending:[{id,parent:folder,type:'request',body,head,label:role+' の申請'}]})
       }else{
        assert(await identity(local,g)==='管理PC',mismatch);
        const matches=[];
        for(const x of g.rows.filter(x=>x.name==='request.json'&&!g.used.has(x.id))){
         const item=await d.read(x.id,folder,'request');
         if(item&&await pin(item)===number)matches.push(x.id)
        }
        assert(matches.length===1,'照合番号が一致しません。申請した端末を確認してください。');
        const req=await requestFor(d,g,matches[0]);
        assert(await pin(req)===number&&req.data.role===role,'端末の種類または照合番号が違います。');
        const label=role+' '+pretty(number)+(prior?' に入れ替え、以前の端末を登録から外す':' を承認する');
        guard();assert(confirm(label+' 操作です。本人の端末と番号が一致していますか？'),'中止しました。');
        const id=g.next,body=await sign(local,{id,anchor,previous:head,next:await d.id(),role,request:req.data.id,pub:req.data.pub});
        await save({...local,pending:[{id,parent:folder,type:'approval',body,head,label}]})
       }
      }
      if(local?.pending?.length){
       await flush(true);
       g=await ledger(d,owner,local)
      }
      let stateName='未登録',code='';
      if(local){
       stateName=await identity(local,g);
       if(stateName==='承認待ち'){
        const req=await requestFor(d,g,local.req);assert(req.data.pub===local.pub&&req.data.role===local.role,mismatch);code=await pin(req)
       }
       await save({...local,last:g.head,checked:Date.now()})
      }
      guard();draw(g,local,stateName,code);note.textContent='照合完了　'+new Date().toLocaleString('ja-JP')+'　設定の送信なし'
     }finally{db.close()}
    })
   }catch(e){
    area.replaceChildren();refresh();
    line.textContent='確認停止 · '+(controller.signal.aborted?'中断しました。':e.constructor===Error&&/[ぁ-龠]/.test(e.message)?e.message:'通信または保存を確認できません。');
    note.textContent='登録状況を再確認してください。サイトデータは削除しないでください。'
   }finally{
    clearTimeout(timer);document.removeEventListener('visibilitychange',cancel);window.removeEventListener('pagehide',cancel);
    busy=false;area.inert=false;area.querySelectorAll('button').forEach(b=>b.disabled=false)
   }
  }
  return box
 }
 // PERSONAL OS v3.3. Dedicated signing identities authenticate separate ECDH keys.
// The only exported key bytes are the public points. A fresh data key is wrapped for every recipient.
const vault=(()=>{
 const channel='personal-os-29',pref='personal-os:secure29',pause='競合を検出しました。自動反映を停止し、双方を保持しました。';
 const fail='履歴が一致しません。送信・復元を止めて設定JSONを保管してください。';
 const domain={name:'ECDH',namedCurve:'P-256'};
 const rawkey=async()=>{const k=await subtle.generateKey(domain,false,['deriveKey']);return {priv:k.privateKey,point:b64(new Uint8Array(await subtle.exportKey('raw',k.publicKey)))}};
 async function derive(priv,point){
  const pub=await subtle.importKey('raw',un(point),domain,false,[]);
  return subtle.deriveKey({name:'ECDH',public:pub},priv,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 }
 function encode(a){let s='';for(let i=0;i<a.length;i+=24576)s+=b64(a.subarray(i,i+24576));return s}
 async function crypt(k,meta,plain){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ct=await subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes(meta)},k,plain);
  return {iv:b64(iv),ct:encode(new Uint8Array(ct))}
 }
 async function decrypt(k,meta,box){
  return new Uint8Array(await subtle.decrypt({name:'AES-GCM',iv:un(box.iv),additionalData:bytes(meta)},k,un(box.ct)))
 }
 const aes=raw=>subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']);
 async function seal(local,receivers,header,x){
  const raw=bytes(x);assert(raw.length<=3200000,'設定が暗号化同期の上限3.2MBを超えています。端末の内容は保持しています。');
  const tmp=await rawkey(),data=crypto.getRandomValues(new Uint8Array(32)),wrapped={};
  try{
   for(const role of roles)wrapped[role]=await crypt(await derive(tmp.priv,receivers[role]),[header,role],data);
   return await sign(local,{header,ephemeral:tmp.point,wrapped,payload:await crypt(await aes(data),header,raw)})
  }finally{data.fill(0)}
 }
 async function open(local,senders,group,box){
  const h=box.data.header;
  assert(roles.includes(h.role)&&h.channel===channel&&h.group===group,fail);
  const data=await trusted(senders[h.role],box);
  const secret=await decrypt(await derive(local.transfer.priv,data.ephemeral),[h,local.role],data.wrapped[local.role]);
  try{
   const x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await decrypt(await aes(secret),h,data.payload)));
   return checked(x)
  }finally{secret.fill(0)}
 }
 function checked(x){
  const clean=validate(x);
  assert(contains(x,clean)&&x.revision.trim()&&canonical(clean)===canonical(validate(x)),fail);
  for(const rows of [clean.apps,clean.files,clean.ideas,clean.actions,clean.plans])assert(rows.every(a=>a.id.trim())&&new Set(rows.map(r=>r.id)).size===rows.length,fail);
  return clean
 }
 const content=x=>{const {revision,updated,...v}=validate(x);return canonical(v)};
 const equal=(a,b)=>content(a)===content(b);
 function merge(b,l,r){
  if(equal(l,r)||equal(b,l))return r;
  if(equal(b,r))return l;
  const m=DC.mergeSettings(b,l,r);
  if(m.conflicts.length)throw Error(pause+' 対象 '+m.conflicts.length+'件（'+m.conflicts.slice(0,3).map(c=>c.label.slice(0,60)).join('、')+'）。両方の設定を退避し、同じ内容に調整後に再照合してください。');
  return {...m.merged,revision:uid(),updated:now()}
 }
 const old=()=>JSON.parse(localStorage.getItem('personal-os:sync:v1')||'{}').enabled;
 function prefs(){try{return JSON.parse(localStorage.getItem(pref)||'{}')}catch{return {active:true,broken:true}}}
 const active=()=>Boolean(prefs().active);
 const auto=()=>active()&&prefs().auto===true;
 function set(v){const raw=JSON.stringify({...prefs(),...v});localStorage.setItem(pref,raw);assert(localStorage.getItem(pref)===raw)}
 const delays=[5000,15000,45000];
 function retryDelay(bg,kind,count){
  return bg&&Number.isInteger(count)&&count>=0&&count<delays.length&&['network','timeout','hidden','offline','index'].includes(kind)?delays[count]:0
 }
 let running=false,stopped=!!prefs().hold,message='',pendingTimer,activeController,pendingCause='',phase='',foreign=false;
 const idle=()=>!$('view05')&&!document.hidden&&!$('dialog').open&&!['UPDATE','AUTOMATION','RELEASE'].includes(page)&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName);
 const pinState=()=>[token,localStorage.getItem(KEY),JSON.stringify(state),localStorage.getItem(pref)];
 function paint(){
  draw296();const p=$('state29');if(!p)return;
  const s=prefs(),waiting=s.retryAt&&auto()&&!stopped&&!running;
  const stage=paused296()?'一括停止中':running?'処理中':waiting?'再照合待ち':stopped?'要確認':!navigator.onLine?'通信待ち':!connected()?'Google認証待ち':waiting?'再照合待ち':s.last?'待機中':'準備';
  const gen=s.generation&&s.last?' · 第'+s.generation+'世代':'';
  p.textContent=(active()?(auto()?'自動 ON':'自動 OFF'):'未開始')+' · '+stage+gen+(s.last?'　最終一致 '+new Date(s.last).toLocaleString('ja-JP'):'');
  const info=$('info29');
  const guidance=stopped?'前回の処理が未完了です。設定を保持しています。「今すぐ照合・同期」を１回押してください。':!navigator.onLine?'通信が戻るまで設定を保持します。':!connected()?'下のGoogle認証で接続してください。':waiting?'接続を確認して再照合します。':s.last?'前回の照合は完了しました。':'最初は３台それぞれで「鍵を準備・確認」。設定はまだ送信されません。';
  info.textContent=paused296()&&!running?'一括停止中。自動同期の設定を保持しています。':running?message:stopped?(message||guidance):!navigator.onLine||!connected()?guidance:waiting?'自動再照合 '+s.retries+' / 3 · '+new Date(s.retryAt).toLocaleTimeString('ja-JP')+' 以降に確認します。':message||guidance;
  info.className='progress29 '+(running||waiting?'check29':stopped?'warn29':s.last&&connected()&&navigator.onLine?'ok29':'');
  $('auto29').textContent=auto()?'暗号化の自動同期をOFF':'暗号化の自動同期をON';
  $('auto29').disabled=!active()||running||(!auto()&&(!s.last||stopped));
  $('off29').hidden=!active();
  for(const id of ['key29','run29','off29'])$(id).disabled=running;
  $('run29').textContent=running?phase+'…':active()?'今すぐ照合・同期':'初回の内容を確認'
 }
 function step(label,description){phase=label;message=description;paint()}
 function schedule(ms=90000){
  clearTimeout(pendingTimer);
  const s=prefs();
  if(!auto()||stopped||s.hold||document.hidden||foreign||running||!navigator.onLine)return;
  const delay=s.retryAt?Math.max(500,s.retryAt-Date.now()):ms;
  pendingTimer=setTimeout(async()=>{
   if(!auto()||stopped||prefs().hold||document.hidden||foreign||running||!navigator.onLine)return;
   if(idle()&&connected()&&!driveBusy&&!busy&&!UC.isBusy()&&!PT.isBusy())await run('auto');
   else{paint();pendingTimer=setTimeout(()=>schedule(500),5000)}
  },delay)
 }
 function interrupt(reason='manual'){
  if(activeController&&!activeController.signal.aborted){pendingCause=reason;activeController.abort()}
  clearTimeout(pendingTimer)
 }
 function resume(){if(page==='DATA'){fastEnd31=Date.now()+120000;fastNext31=Date.now()+6000}monitor297();paint();schedule(3500)}
 document.addEventListener('visibilitychange',()=>document.hidden?interrupt('hidden'):resume());
 window.addEventListener('pagehide',()=>interrupt('hidden'));window.addEventListener('pageshow',resume);
 window.addEventListener('offline',()=>{interrupt('offline');paint()});window.addEventListener('online',resume);
 window.addEventListener('storage',e=>{if(!e.key||e.key===pref||e.key===KEY){foreign=true;interrupt('foreign');stopped=true;message='別タブの変更を検出。開き直してください。';paint()}});
 function retryTests(){
  assert(delays.every((n,i)=>retryDelay(true,'network',i)===n)&&retryDelay(true,'network',3)===0);
  assert(retryDelay(true,'hidden',0)>0&&retryDelay(true,'timeout',0)>0&&retryDelay(true,'offline',0)>0)
 }
 function stopTests(){
  for(const cause of ['manual','foreign','conflict','signature','pending','401','403'])assert(!retryDelay(true,cause,0));
  assert(!retryDelay(false,'network',0)&&!retryDelay(false,'hidden',0));
  assert(transient(503)&&transient(429)&&!transient(401)&&!transient(403)&&!transient(404))
 }
 // Independent signed control records. Never toggle the user's auto preference.
 const tag296='pos-maint-296',issue296='停止記録を照合できません。同期と公開を保留し、通信・登録・共有状態を確認してください。';
 let report296=null,notice296='';
 const cache296=new Map();
 function summary296(rows){
  const roots=rows.filter(x=>x.kind==='pause'),slots=new Map(),by=new Map();
  for(const x of roots){
   assert(Array.isArray(x.slots)&&x.slots.length===4&&!by.has(x.id),issue296);
   by.set(x.id,{id:x.id,role:x.role,slots:x.slots,acks:[],closed:false});
   x.slots.forEach((id,i)=>{assert(validId(id)&&!slots.has(id),issue296);slots.set(id,[x.id,i])})
  }
  const used=new Set();
  for(const x of rows){
   assert(!used.has(x.id)&&roles.includes(x.role),issue296);used.add(x.id);
   if(x.kind==='pause'){assert(!slots.has(x.id),issue296);continue}
   const [id,i]=slots.get(x.id)||[];assert(id&&x.parent===id,issue296);
   if(i===3){assert(x.kind==='resume',issue296);by.get(id).closed=true}
   else{assert(x.kind==='ack'&&x.role===roles[i],issue296);by.get(id).acks.push(x.role)}
  }
  const open=[...by.values()].filter(x=>!x.closed);
  const ack=roles.filter(r=>open.length&&open.every(x=>x.acks.includes(r)));
  return {open,ack,all:ack.length===3}
 }
 async function test296(){
  const root={id:'root1',kind:'pause',role:'iPad',slots:['ack01','ack02','ack03','end01']};
  const list=[root,...roles.map((role,i)=>({id:root.slots[i],kind:'ack',parent:root.id,role}))];
  assert(!summary296(list.slice(0,3)).all&&summary296(list).all);
  assert(!summary296([...list,{id:'end01',kind:'resume',parent:'root1',role:'PC'}]).open.length);
  for(const bad of [{role:'iPhone'},{parent:'root2'},{id:'ack02'}]){
   let denied=false;try{summary296([root,{...list[1],...bad}])}catch{denied=true}assert(denied)
  }
 }
 const waits297=[650,1600,3200];
 async function retryRead297(get,guard,wait=ms=>new Promise(ok=>setTimeout(ok,ms))){
  for(let i=0;;i++){
   guard();
   try{return await get()}catch(e){
    if(!(e instanceof Temporary)||!['network','index','version'].includes(e.kind)||i>=waits297.length)throw e;
    guard();
    if(waiting297)waiting297(e.kind,i+1);
    await wait(waits297[i])
   }
  }
 }
 async function test297(){
  let attempts=0;
  const noop=()=>{};
  const ok=await retryRead297(()=>{if(++attempts<4)throw new Temporary('version');return 1},noop,noop);
  assert(ok===1&&attempts===4);
  for(const err of [new Error('verification'),new Temporary('network')]){
   let n=0;try{await retryRead297(()=>{n++;throw err},noop,noop)}catch(e){assert(e===err)}
   assert(n===(err instanceof Temporary?4:1))
  }
 }
 // The fast check is a hint only. It cannot grant a maintenance gate.
 const cadence31=n=>n>10?4000:n>5?8000:12000;
 const index31=items=>JSON.stringify(items.map(x=>[x.id,x.version]).sort((a,b)=>a[0].localeCompare(b[0])));
 function test31(){
  assert(cadence31(15)===4000&&cadence31(10)===8000&&cadence31(5)===12000);
  const a=[{id:'a',version:'1'},{id:'b',version:'2'}];
  assert(index31(a)===index31([...a].reverse())&&index31(a)!==index31(a.slice(1))&&index31(a)!==index31([...a,{id:'c',version:'1'}])&&index31(a)!==index31([a[0],{id:'b',version:'3'}]))
 }
 let next31=0,start31=0,fastEnd31=0,fastNext31=0,probe31=null,clock31;
 function mayProbe31(r){
  return r&&r===current296()&&r.index&&page==='DATA'&&Date.now()<fastEnd31&&auto()&&!old()&&!stopped&&!prefs().hold&&!prefs().retryAt&&!foreign&&idle()&&navigator.onLine&&!busy&&!running&&!driveBusy&&!UC.isBusy()&&!PT.isBusy()&&(!paused296()||r.all)
 }
 async function peek31(r){
  const ac=new AbortController(),t=setTimeout(()=>ac.abort(),5000);
  probe31=ac;
  function guard(){assert(!ac.signal.aborted&&probe31===ac&&mayProbe31(r),issue296)}
  try{
   const d=transport(guard,ac.signal);
   const x=await d.viewCall(api+'?spaces=drive&pageSize=1000&fields=nextPageToken,incompleteSearch,files(id,version)&q='+encodeURIComponent(r.query));
   guard();
   if(!x||x.incompleteSearch||x.nextPageToken||!Array.isArray(x.files)){fastEnd31=0;return}
   if(index31(x.files)!==r.index){guard();await run('poll')}
  }catch{if(!ac.signal.aborted&&current296()===r)fastEnd31=0}
  finally{clearTimeout(t);if(probe31===ac)probe31=null}
 }
 function clockStart31(){
  clearInterval(clock31);
  if(page==='DATA'){fastEnd31=Date.now()+120000;fastNext31=Date.now()+6000}
  function tick(){
   const label=$('wait31'),now=Date.now(),r=current296();
   if(!label){clearInterval(clock31);return}
   if(document.hidden)return;
   const waiting=paused296()&&!r.all;
   const sec=t=>Math.max(0,Math.ceil((t-now)/1000));
   if(!connected())label.textContent='Google認証が必要です。';
   else if(!navigator.onLine)label.textContent='通信の復帰を待っています。';
   else if(waiting)label.textContent='停止確認 '+r.ack.length+' / 3 · '+roles.filter(k=>!r.ack.includes(k)).join('・')+' 待ち · '+Math.max(0,Math.floor((now-start31)/1000))+'秒経過'+(running?' · 照合中':next31&&remaining297?' · 次の確認まで約'+sec(next31)+'秒':' · 停止状況を確認してください');
   else if(r?.all)label.textContent=r.mismatch?'更新保留 · 各端末の版と同期を確認してください。':'３台の停止を確認しました。更新後、３台の版と登録内容を確認して解除してください。';
   else label.textContent=mayProbe31(r)?'停止指示を短い間隔で確認中 · 残り約'+sec(fastEnd31)+'秒':'';
   if(!probe31&&now>=fastNext31&&mayProbe31(r)){fastNext31=now+6000;peek31(r)}
  }
  clock31=setInterval(tick,1000);tick()
 }
 let watch297,waiting297=null,remaining297=0,prior297='';
 function monitor297(){
  clearTimeout(watch297);next31=0;
  const r=current296();
  if(!r?.open?.length||r.all){remaining297=0;prior297='';return}
  const key=r.open.map(x=>x.id).sort().join('.');
  if(prior297!==key){prior297=key;start31=Date.now();remaining297=15}
  if(!remaining297||!['DATA','AUTOMATION'].includes(page)||document.hidden||foreign)return;
  next31=Date.now()+cadence31(remaining297);
  watch297=setTimeout(()=>{
   if(!paused296()||!active()||!navigator.onLine||document.hidden||foreign||!['DATA','AUTOMATION'].includes(page))return;
   if(running||busy||driveBusy||UC.isBusy()||PT.isBusy()||$('dialog').open||$('view05')||['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName)){monitor297();return}
   remaining297--;run('watch')
  },cadence31(remaining297))
 }
 function explain297(e,signal){
  if(!navigator.onLine)return 'オフラインです。通信復帰後に停止状況を確認してください。';
  if(!connected()||e.message?.includes('認証切れ'))return 'Google認証の期限切れです。再認証後に停止状況を確認してください。';
  if(signal.aborted)return '確認を中断しました。画面に戻り「停止状況を確認」を押してください。';
  if(e instanceof Temporary)return (e.kind==='index'?'Driveの一覧と記録が一致しません。':e.kind==='version'?'記録の版が安定しません。':'通信が安定しません。')+' 再送せず「停止状況を確認」を押してください。';
  if(e.message===mismatch||e.message===issue296)return '登録・共有範囲・署名のいずれかを確認できません。更新せず、端末の登録状況を確認してください。';
  if(e.name==='QuotaExceededError')return '端末の空き容量を確認してください。';
  if(e instanceof Error&&/^[ぁ-龠３]/.test(e.message)&&e.message.length<125)return e.message;
  return '確認未完了。再送せず「停止状況を確認」を押してください。'
 }
 // The only new Drive field is a sealed, signed snapshot within an existing acknowledgement.
 const meta32='pos-maint-info-32';
 async function snapshot32(d,local,senders,group,folder,ack,guard){
  const here=checked(JSON.parse(localStorage.getItem(KEY)));
  assert(canonical(here)===canonical(checked(state))&&!storageWarning,'未保存の変更があります。設定を確認してください。');
  const base=local.base29,last=local.history?.at(-1);
  assert(base&&last&&await digest(base)===last.hash&&base.data.header.seq===local.history.length,issue296);
  const previous=await open(local,senders,group,base);
  const receivers={};let first='';
  for(const row of (await d.list(folder)).filter(x=>x.name==='key29.json')){
   const k=await d.read(row.id,folder,'key29'),a=k?.data;
   assert(a&&roles.includes(a.role)&&!receivers[a.role]&&a.id===row.id&&a.channel===channel&&a.group===group,issue296);
   await trusted(senders[a.role],k);receivers[a.role]=a.point;if(a.role==='PC')first=a.first
  }
  assert(validId(first)&&roles.every(k=>receivers[k])&&receivers[local.role]===local.transfer.point&&local.fingerprint===await digest([first,receivers]),issue296);
  guard();
  try{
   const key=DC.safety(here);
   assert(canonical(checked(JSON.parse(localStorage.getItem(key))))===canonical(here),issue296)
  }catch{throw Error('端末内の設定退避を確認できません。JSONを書き出し、空き容量を確認してください。')}
  guard();
  const header={channel:meta32,group,role:local.role,id:ack.id,parent:ack.parent};
  return seal(local,receivers,header,{version:VERSION,generation:local.history.length,apps:here.apps.length,saved:true,matched:equal(previous,here),base:last.hash})
 }
 function valid32(x){
  return x&&x.saved===true&&typeof x.matched==='boolean'&&typeof x.version==='string'&&/^\d{1,4}(\.\d{1,4}){1,2}$/.test(x.version)&&Number.isSafeInteger(x.generation)&&x.generation>0&&Number.isSafeInteger(x.apps)&&x.apps>=0&&typeof x.base==='string'&&x.base.length>0
 }
 async function decode32(local,senders,group,a){
  const data=await trusted(senders[a.role],a.info32),h=data.header;
  assert(h.channel===meta32&&h.group===group&&h.role===a.role&&h.id===a.id&&h.parent===a.parent,issue296);
  const secret=await decrypt(await derive(local.transfer.priv,data.ephemeral),[h,local.role],data.wrapped[local.role]);
  try{
   const x=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await decrypt(await aes(secret),h,data.payload)));
   assert(valid32(x),issue296);return x
  }finally{secret.fill(0)}
 }
 function mismatch32(info){
  const a=Object.values(info);
  return a.some(x=>!x.matched||x.base!==a[0].base||x.generation!==a[0].generation||x.apps!==a[0].apps||x.version!==a[0].version)
 }
 function test32(){
  const x={version:VERSION,generation:2,apps:8,matched:true,saved:true,base:'a'};
  assert(valid32(x)&&!valid32({...x,apps:-1})&&!valid32({...x,saved:false})&&!mismatch32({PC:x,iPhone:x,iPad:x}));
  for(const patch of [{version:'0.1'},{generation:1},{apps:0},{matched:false},{base:'b'}])assert(mismatch32({PC:x,iPad:{...x,...patch}}))
 }
 async function control296(d,local,senders,group,folder,guard,mode,allowAck){
  const ns='personal-os:maintenance:'+group,fields='id,name,mimeType,parents,ownedByMe,shared,trashed,appProperties,version,size';
  const role=local.role,call=d.viewCall;
  const q="trashed=false and appProperties has { key='posMaint' and value='"+tag296+"' } and '"+folder+"' in parents";
  const getPins=()=>JSON.parse(localStorage.getItem(ns)||'{}');
  function pinRow(x,hash){
   guard();const pins=getPins();
   if(Object.hasOwn(pins,x.id)){assert(pins[x.id]===hash,issue296);return}
   pins[x.id]=hash;const raw=JSON.stringify(pins);localStorage.setItem(ns,raw);assert(localStorage.getItem(ns)===raw,issue296)
  }
  const fresh=new Set();
  if(mode==='gate'||mode==='resume')for(const x of current296()?.open||[])for(const id of [x.id,...x.slots])fresh.add(id);
  async function inspectIndex(){
   let pageToken='',seen=new Set(),items=[];
   do{
    const v=await call(api+'?spaces=drive&pageSize=1000&fields=nextPageToken,incompleteSearch,files('+fields+')&q='+encodeURIComponent(q)+(pageToken?'&pageToken='+encodeURIComponent(pageToken):''));
    assert(v&&Array.isArray(v.files)&&!v.incompleteSearch&&!seen.has(pageToken)&&seen.size<16,issue296);
    seen.add(pageToken);items.push(...v.files);pageToken=v.nextPageToken
   }while(pageToken);
   const ids=new Set(items.map(x=>x.id)),rows=[];
   assert(ids.size===items.length,issue296);
   if(Object.keys(getPins()).some(id=>!ids.has(id)))throw new Temporary('index');
   for(const x of items){
    d.check(x,folder,'maint296');assert(x.version,issue296);
    const key=group+':'+x.id,hit=cache296.get(key);
    if(hit?.version===x.version&&!fresh.has(x.id)){pinRow(hit.data,hit.hash);rows.push(hit.data);continue}
    const box=await d.read(x.id,folder,'maint296'),v=box?.data;
    assert(v&&v.id===x.id&&v.group===group&&v.channel===tag296&&roles.includes(v.role),issue296);
    await trusted(senders[v.role],box);const hash=await digest(box);pinRow(v,hash);
    cache296.set(key,{version:x.version,data:v,hash});rows.push(v)
   }
   if(rows.some(v=>v.parent&&!ids.has(v.parent)))throw new Temporary('index');
   const summary=summary296(rows),info={};
   if(summary.open.length===1)for(const a of rows)if(a.kind==='ack'&&a.parent===summary.open[0].id&&a.info32)info[a.role]=await decode32(local,senders,group,a);
   guard();return {info,mismatch:mismatch32(info),count:items.length,query:q,index:items.length<=1000?index31(items):null,...summary}
  }
  const scan=()=>retryRead297(inspectIndex,guard);
  const pendingKey=ns+':pending';
  async function recover(job){
   assert(job&&validId(job.id)&&roles.includes(job.role)&&job.role===role,issue296);
   const box=await retryRead297(async()=>{
    const found=await d.read(job.id,folder,'maint296');
    if(!found)throw new Temporary('index');
    return found
   },guard);
   const data=await trusted(senders[role],box);
   assert(data.id===job.id&&data.group===group&&data.role===role&&data.channel===tag296&&await digest(box)===job.hash,issue296);
   pinRow(data,job.hash);guard();localStorage.removeItem(pendingKey)
  }
  const pending=localStorage.getItem(pendingKey);
  if(pending){
   const job=JSON.parse(pending);
   try{await recover(job)}
   catch(e){
    if(!(e instanceof Temporary)||e.kind!=='index'||mode!=='poll')throw e;
    // No implicit write. Only allow an explicit user decision after a repeated direct 404 and index check.
    await scan();
    guard();
    if(Object.hasOwn(getPins(),job.id)||await d.read(job.id,folder,'maint296'))throw e;
    if(!confirm('前回の管理記録が同じ保存先にも一覧にも見つかりません。未確認のまま更新しないでください。送信せず確認待ちを解除しますか？ 次に３台の状態を確認してください。'))throw e;
    guard();localStorage.removeItem(pendingKey);
    throw Error('確認待ちを解除しました。更新前に３台の停止状況を確認してください。')
   }
  }
  async function post(v){
   const data={channel:tag296,group,role,...v},body=await sign(local,data);
   guard();
   const existing=await retryRead297(()=>d.read(v.id,folder,'maint296'),guard);
   if(existing){
    const rec=await trusted(senders[role],existing);
    assert(canonical(rec)===canonical(data),issue296);pinRow(v,await digest(existing));return
   }
   const job={id:v.id,role,hash:await digest(body)};
   const beforePost=()=>{guard();const raw=JSON.stringify(job);localStorage.setItem(pendingKey,raw);assert(localStorage.getItem(pendingKey)===raw,issue296)};
   try{await d.put({id:v.id,parent:folder,type:'maint296',body,beforePost})}
   catch(e){if(!(e instanceof Temporary))throw e}
   await recover(job)
  }
  let s=await scan();
  if(mode==='gate'||mode==='resume'){
   // Never base a release decision on a cached acknowledgement alone.
   const first=s.open.map(x=>x.id).sort();
   for(const x of s.open)for(const id of [x.id,...x.slots])fresh.add(id);
   if(first.length){s=await scan();assert(canonical(first)===canonical(s.open.map(x=>x.id).sort()),issue296)}
  }
  if(mode==='pause'){
   assert(!s.open.length&&s.count<4000&&allowAck,'すでに停止中、履歴上限、または未確定の同期があります。状態を確認してください。');
   const ids=await Promise.all(Array.from({length:5},()=>d.id()));
   assert(new Set(ids).size===5,issue296);
   await post({kind:'pause',id:ids[0],slots:ids.slice(1)});s=await scan()
  }
  if(mode==='resume'){
   assert(s.open.length&&report296&&canonical(s.open.map(x=>x.id).sort())===canonical(report296.open.map(x=>x.id).sort()),'停止指示が変わりました。状態を確認してください。');
   for(const x of s.open)await post({kind:'resume',parent:x.id,id:x.slots[3]});
   s=await scan()
  }
  if(mode!=='gate'&&mode!=='watch'&&allowAck&&s.open.length){
   let wrote=false;
   for(const x of s.open)if(!x.acks.includes(role)){
    const ack={kind:'ack',parent:x.id,id:x.slots[roles.indexOf(role)]};
    ack.info32=await snapshot32(d,local,senders,group,folder,ack,guard);
    guard();await post(ack);wrote=true
   }
   if(wrote)s=await scan()
  }
  guard();report296={...s,role,at:Date.now(),session:expires};notice296='';
  return s
 }
 const current296=()=>connected()&&report296?.session===expires&&report296;
 const paused296=()=>!!current296()?.open?.length;
 const safe296=()=>!!current296()?.all&&!report296.mismatch&&!foreign&&!prefs().hold&&!stopped;
 function draw296(){
  const n=$('status296');if(!n)return;
  const r=current296(),held=paused296();
  n.textContent=notice296||(!r?'停止状況は未確認です。':(held?(r.all?'全３台の停止を確認':'停止確認 '+r.ack.length+' / 3'):'停止指示なし')+' · '+new Date(r.at).toLocaleTimeString('ja-JP'));
  if(held&&!r.all&&!notice296)n.textContent+=remaining297?' · 自動確認中':' · 「停止状況を確認」で再開';
  $('peers296').textContent=held?roles.map(k=>k+(k===r.role?'（この端末）':'')+' '+(r.ack.includes(k)?'停止済み':'確認待ち')).join('　／　'):'';
  const table=$('snap32');
  if(table){
   table.hidden=!held;table.replaceChildren();
   if(held){
    table.append(el('small','停止時の記録 · 現在の状態は各端末で確認','ui-hint'));
    for(const k of roles){
     const x=r.info[k];
     table.append(el('div',k+'　'+(x?'v'+x.version+' · 第'+x.generation+'世代 · '+x.apps+'アプリ · 端末内退避済み'+(x.matched?'':' · 未同期の変更あり'):r.ack.includes(k)?'詳細なし・端末で確認':'確認待ち'),'record'))
    }
    if(r.mismatch)table.append(el('p','停止時の内容に差があります。更新を保留し、３台の状態を確認してください。','pt-fail'))
   }
  }
  const lock=running||driveBusy||UC.isBusy()||!connected()||!active()||foreign;
  $('poll296').disabled=lock;
  $('pause296').disabled=lock||held||stopped||!!prefs().hold;
  $('resume296').disabled=lock||!held;
  $('resume296').hidden=!held;$('pause296').hidden=held; if($('workGuide')&&$('peers296').dataset.last!==$('peers296').textContent){$('peers296').dataset.last=$('peers296').textContent;$('workGuide').refreshGuide?.()}
 }
 function panel296(){
  const line=el('p','','muted'),peers=el('p');line.id='status296';line.setAttribute('role','status');peers.id='peers296';
  const controls=actions(button('停止状況を確認',()=>run('poll')),button('３台の同期を一時停止',()=>{if(confirm('本人の３台に署名付き停止指示を送ります。v3.2では停止時に母艦設定を各端末内に退避し、版・世代・件数と退避結果を暗号化して共有します。開いていない端末は起動・認証後に確認します。'))run('pause')},'primary'),button('一括停止を解除',()=>{if(confirm('更新処理が終わり、ほかの端末も公開・復旧中でないことを確認しましたか？ 元の設定がONの端末のみ、次回の照合から自動同期します。'))run('resume')},'primary'));
  [...controls.children].forEach((b,i)=>b.id=['poll296','pause296','resume296'][i]);
  const snapshots=el('div');snapshots.id='snap32';snapshots.hidden=true;const timing=el('small','','ui-hint');timing.id='wait31';
  queueMicrotask(()=>{monitor297();draw296();clockStart31()});
  return panel(el('small','MAINTENANCE'),el('h3','３台の一括メンテナンス'),line,peers,timing,snapshots,controls,el('small','停止待ちは約４・８・12秒間隔で各５回まで確認。待機端末はDATAを開き認証。自動ONで照合後はDATA表示から２分間、約６秒ごとに停止記録の変化を確認。自動OFFなら「停止状況を確認」。３台の停止後に更新してください。','ui-hint'))
 }

 function panel29(){
  const controls=actions(button('鍵を準備・確認',()=>run('key'),'primary'),button('',()=>run('manual'),'primary'),button('',()=>{
   if(auto()){set({auto:false,retryAt:0,retries:0});interrupt();message='自動同期を停止しました。'}
   else if(connected()&&!old()&&confirm('この端末で、認証中かつ画面表示中に設定を暗号化して自動同期しますか？')){set({auto:true});schedule(3500);message='自動同期を有効にしました。'}
   else message='自動同期はOFFです。認証と旧同期OFFを確認してください。';
   paint()
  }),button('暗号化同期を休止',()=>{
   if(confirm('この端末の暗号化同期を休止します。旧同期は自動で再開しません。')){interrupt();set({active:false,auto:false,last:null,retries:0,retryAt:0,generation:null});message='休止中。ほかの端末でも休止を確認してから旧方式へ戻してください。';paint();render()}
  }));
  [...controls.children].forEach((b,i)=>b.id=['key29','run29','auto29','off29'][i]);
  const status=el('p','','muted'),info=el('p');status.id='state29';info.id='info29';info.setAttribute('role','status');
  const guide=el('details');guide.append(el('summary','初回の手順・止まったとき'),el('p','３台の設定JSONを非公開で退避し、旧自動同期をすべてOFFにします。各端末でGoogle認証後に鍵を準備。最初はPCから確認し、承認後に１回送信。iPhone・iPadは内容を比較してから参加。自動同期は各端末で選択します。'),el('p','設定が異なる場合、初回はPC側の内容を採用するかキャンセル。２回目以降の競合は双方を残して停止します。自動同期中の画面中断や一時的な通信断は、復帰後に最大３回再照合します。結果不明の記録は再送せず読み直します。要確認の表示が残る場合は「今すぐ照合・同期」で確認。端末入れ替え時は安全のため同期を止めます。旧Driveファイルと更新時の別途バックアップは暗号化の対象外です。'));
  queueMicrotask(paint);
  return panel(el('small','PERSONAL SYNC　/　v3.3'),el('h3','３台の暗号化同期'),status,info,controls,guide)
 }
 async function run(mode){
  const gate=mode==='gate',control=gate||['poll','pause','resume','watch'].includes(mode);
  if(gate)assert(!running&&!busy,'同期の終了を待ってください。');
  if(control&&!gate&&(!active()||foreign||document.hidden||driveBusy||UC.isBusy()))return;
  const view=page;
  if(mode==='poll')remaining297=15;
  if(control)notice296='停止状況を確認中…';
  if(busy||running){toast('処理中です。少しお待ちください。');return}
  const bg=mode==='auto',checking=control||mode==='key';
  clearTimeout(pendingTimer);
  const startPrefs=prefs(),tries=Number(startPrefs.retries||0);
  if(bg&&(!auto()||stopped||startPrefs.hold||foreign||document.hidden))return;
  running=true;busy=true;stopped=!!startPrefs.hold;pendingCause='';step('登録確認中','端末登録と承認履歴を確認しています…');
  const ac=new AbortController();activeController=ac;
  const timer=setTimeout(()=>interrupt('timeout'),90000);
  let changed=false,snapshot;
  try{
   assert(location.origin==='https://cadagaja-max.github.io'&&location.pathname.startsWith('/personal-os/')&&top===self,'公開版の母艦で操作してください。');
   assert(connected(),'下のGoogle認証を済ませてください。');
   assert(!old()&&!DC.inspect().meta.enabled&&!prefs().broken,'先に旧自動同期をOFFにしてください。');
   assert(!bg||auto());
   snapshot=pinState();
   function guard(){
    if(bg&&!ac.signal.aborted&&!idle()&&connected()&&auto()&&!foreign&&pinState().every((v,i)=>v===snapshot[i]))throw new Temporary('hidden');
    if(control){assert(!ac.signal.aborted&&!foreign&&page===view&&!document.hidden&&connected()&&!driveBusy&&(gate||!UC.isBusy())&&!old()&&active()&&pinState().every((v,i)=>v===snapshot[i]),issue296);DC.ready29();return}
    assert(!ac.signal.aborted&&idle()&&connected()&&(!bg?page==='DATA':auto())&&!driveBusy&&!UC.isBusy()&&!PT.isBusy()&&!old()&&pinState().every((v,i)=>v===snapshot[i]),'中断しました。画面・設定・認証を確認後、再度照合してください。');
    DC.ready29()
   }
   function changePref(v){guard();set(v);snapshot=pinState()}
   // Background reads are restartable. Persist a hold before any setting/key change.
   function protect(){guard();if(!checking&&active()&&!prefs().hold)changePref({hold:true,retryAt:0})}
   guard();if(!bg)protect();assert(navigator.locks,'ブラウザが排他処理に対応していません。');
   await navigator.locks.request(marker,{ifAvailable:true},async lock=>{
    assert(lock,'別タブの処理が完了してから確認してください。');
    const db=await storage(),d=transport(guard,ac.signal);
    try{
     let local=await db.load();
     assert(local&&!local.pending?.length&&roles.includes(local.role),'端末の登録状況を確認してください。');
     const owner=await d.owner();assert(owner===local.owner,'登録したGoogleアカウントを選んでください。');
     const g=await ledger(d,owner,local);
     assert(['管理PC','承認済み'].includes(await identity(local,g))&&mobile.every(r=>g.slots[r]),'承認済み３台の登録が必要です。');
     const senders={PC:g.admin,iPhone:g.slots.iPhone.pub,iPad:g.slots.iPad.pub};
     const role=local.role,group=g.head,folder=g.folder;
     assert(!local.transfer||local.transfer.group===group,'端末の入れ替えを検出しました。旧鍵での同期を停止しました。');
     waiting297=(kind,n)=>{notice296=(kind==='network'?'通信を再確認中':kind==='version'?'版の変化を再確認中':'Driveの反映を確認中')+' · '+n+' / 3';draw296()};
     const stat=await control296(d,local,senders,group,folder,guard,mode,!local.out&&!startPrefs.hold&&!stopped&&!!local.fingerprint&&active());
     if(gate){assert(!stat.mismatch,'停止時の版・世代・登録内容が揃っていません。更新を保留してください。');assert(!local.out&&!startPrefs.hold&&(stat.open.length?stat.all:!auto()),'全端末の停止を再確認してください。');return true}
     if(control||stat.open.length){
      if(!checking&&active())changePref({hold:!!startPrefs.hold,retryAt:0});
      stopped=!!startPrefs.hold;message=stat.open.length?'一括停止中。設定は保持されています。':'停止指示なし。個別設定に従います。';
      return
     }
     async function save(patch){protect();const v={...local,...patch,last:group};await db.save(v);local=await db.load();assert(local?.pub===v.pub&&local?.transfer?.point===v.transfer?.point&&local?.out?.id===v.out?.id,fail);guard()}
     const verifyGroup=async()=>{const again=await ledger(d,owner,local);assert(again.head===group,fail);guard()};
     async function write(job,retry){
      const {id,type,body}=job;
      let found=await d.read(id,folder,type,body);
      if(!found){
       if(retry){
        assert(!bg,'送信結果の確認待ちです。手動で照合してください。');
        guard();assert(confirm('前回の送信を確認できません。同じIDで同じ暗号化記録だけを再送しますか？'),'再送を保留しました。')
       }
       await verifyGroup();protect();await d.put({id,parent:folder,type,body});found=await d.read(id,folder,type,body)
      }
      assert(found,fail);
      if(canonical(found)!==canonical(body)){
       assert(type==='vault29'&&found.data?.header?.id===id,fail);
       await open(local,senders,group,found);
       await save({out:null});throw Error('他端末の変更が先に届きました。もう一度照合してください。')
      }
     }
     step('鍵の照合中','３台分の署名と暗号鍵を確認しています…');
     const pendingKey=!!local.transfer;
     if(!local.transfer){
      assert(!g.rows.some(x=>x.name==='key29.json'&&x.shared),fail);
      assert(checking,'最初に「鍵を準備・確認」を押してください。');
      const k=await rawkey(),id=await d.id(),data={group,id,role,point:k.point,channel};
      if(role==='PC')data.first=await d.id();
      guard();assert(confirm(role+' の暗号化用の公開鍵と署名を非共有Driveに登録します。設定はまだ送信しません。'),'準備を中止しました。');
      await save({transfer:{...k,group},out:{type:'key29',id,body:await sign(local,data)}})
     }
     if(local.out?.type==='key29'){assert(!bg,'端末の鍵の準備を手動で確認してください。');await write(local.out,pendingKey);await save({out:null})}
     const rows=(await d.list(folder)).filter(x=>x.name==='key29.json');
     const receivers={};let first='';
     for(const row of rows){
      const entry=await d.read(row.id,folder,'key29'),a=entry?.data;
      assert(a&&roles.includes(a.role)&&a.id===row.id&&a.channel===channel&&a.group===group&&!receivers[a.role],fail);
      await trusted(senders[a.role],entry);receivers[a.role]=a.point;
      if(a.role==='PC')first=a.first
     }
     assert(receivers[role]===local.transfer.point,fail);
     const ready=roles.filter(r=>receivers[r]);
     if(checking){message='鍵の登録 '+ready.length+' / 3　'+ready.join('・')+'。設定の送信なし。';return}
     assert(ready.length===3&&validId(first),'３台すべてで鍵を準備してください。');
     const fingerprint=await digest([first,receivers]);
     assert(!local.fingerprint||local.fingerprint===fingerprint,fail);
     if(!local.fingerprint)await save({fingerprint});
     assert(snapshot[1],'保存済みの設定がありません。復元せず、ホーム画面版で確認してください。');
     const here=checked(JSON.parse(snapshot[1]));
     assert(canonical(here)===canonical(checked(state)),fail);
     if(local.out){
      step('送信結果の確認中','前回の記録を同じIDで読み直しています…');
      assert(local.out.type==='vault29',fail);
      const localCopy=await open(local,senders,group,local.out.body);
      if(!equal(localCopy,here)&&!await d.read(local.out.id,folder,'vault29'))throw Error('送信待ちと端末の設定が異なります。再送せず設定を退避してください。');
      await write(local.out,true)
     }
     step('履歴の照合中','暗号化した履歴と端末設定を比較しています…');
     const index=await d.vaultList(folder),seen=local.history||[];
     const byId=new Map(index.map(x=>[x.id,x]));
     const verified=[];
     for(const past of seen){
      const current=byId.get(past.id);
      assert(current,fail);
      if(current.version!==past.version){
       assert(BigInt(current.version)>BigInt(past.version)&&await digest(await d.read(past.id,folder,'vault29'))===past.hash,fail)
      }
      verified.push({...past,version:current.version})
     }
     let history=verified,latest=local.base29||null,next=latest?.data.header.next||first,prev=history.at(-1)?.hash||group;
     const before=latest?await open(local,senders,group,latest):null;
     if(latest)assert(await digest(latest)===prev,fail);
     while(history.length<index.length){
      const item=byId.get(next);
      assert(item&&validId(next)&&!history.some(x=>x.id===next),fail);
      const entry=await d.read(next,folder,'vault29'),h=entry?.data?.header;
      assert(h&&h.id===next&&h.prev===prev&&validId(h.next)&&h.seq===history.length+1&&(history.length||h.role==='PC'),fail);
      await open(local,senders,group,entry);
      prev=await digest(entry);history.push({id:next,version:item.version,hash:prev});latest=entry;next=h.next
     }
     if(await d.read(next,folder,'vault29'))throw new Temporary('index');
     if(local.out){const expect=await digest(local.out.body);assert(history.some(x=>x.id===local.out.id&&x.hash===expect),fail)}
     const remote=latest?await open(local,senders,group,latest):null;
     let target=here;
     if(!remote){
      assert(role==='PC'&&!bg,'最初の送信は管理PCで行ってください。');
      guard();assert(confirm('３台の旧自動同期をOFFにし、各設定JSONを保管しましたか？ このPCの母艦設定を暗号化し、３台の初期設定として送信します。'),'初回送信を中止しました。')
     }else if(!before){
      assert(!bg,'初回は手動で内容を確認してください。');
      const titles={apps:'アプリ',actions:'アクション',ideas:'アイデア',files:'ファイル参照',categories:'分類',plans:'企画',theme:'テーマ',formatVersion:'形式'};
      const changes=Object.keys(titles).filter(k=>canonical(here[k])!==canonical(remote[k])).map(k=>titles[k]);
      guard();assert(confirm(changes.length?'設定に差があります（'+changes.join('、')+'）。端末アプリ '+here.apps.length+' 件 → 同期先 '+remote.apps.length+' 件。端末設定を安全退避し同期先の設定を採用しますか？ 迷ったらキャンセルしてください。':'同期先と設定が一致しました。この端末を暗号化同期に参加させますか？'),'初回反映を中止しました。');
      target=remote
     }else target=merge(before,here,remote);
     guard();
     if(!active()){
      assert(!bg,'手動で再開してください。');
      if(before)assert(confirm('この端末で暗号化同期を再開しますか？'),'再開を中止しました。');
      changePref({active:true,auto:false,hold:true})
     }
     if(!equal(target,here)){protect();DC.safety(state)}
     if(!remote||!equal(target,remote)){
      assert(history.length<2000,'2000世代の上限です。端末の設定を保持しました。');
      const h={channel,group,id:next,seq:history.length+1,prev,next:await d.id(),role};
      const body=await seal(local,receivers,h,target);
      assert(equal(await open(local,senders,group,body),target),fail);
      const out={id:next,type:'vault29',body};
      step('送信中','第'+h.seq+'世代を暗号化して送信します…');await save({out});await write(out,false);
      const list=await d.vaultList(folder),written=list.find(x=>x.id===next);
      if(!written)throw new Temporary('index');assert(list.length===history.length+1,'別の変更があります。手動で再照合してください。');
      history.push({id:next,version:written.version,hash:await digest(body)});latest=body
     }
     step('最終確認中','承認状況と第'+history.length+'世代の保存結果を確認しています…');await verifyGroup();guard();
     const finalList=await d.vaultList(folder);
     if(bg&&!local.out&&finalList.length>history.length&&history.every(x=>finalList.some(f=>f.id===x.id&&f.version===x.version))&&finalList.some(f=>f.id===next))throw new Temporary('index');
     assert(finalList.length===history.length&&history.every(x=>finalList.some(f=>f.id===x.id&&f.version===x.version)),'照合中に別の変更が届きました。端末を変えずに停止しました。再照合してください。');
     guard();
     if(!equal(target,here)){
      protect();DC.install29(target);snapshot=pinState();changed=true
     }
     await save({history,base29:latest,out:null});
     changePref({last:Date.now(),generation:history.length,hold:false,retries:0,retryAt:0});stopped=false;message='暗号化同期済み · 第'+history.length+'世代 · '+target.apps.length+'アプリ'
    }finally{db.close()}
   })
  }catch(e){
   report296=null;notice296=explain297(e,ac.signal);
   if(control){message=notice296;if(gate)throw Error(issue296);return}
   const kind=e instanceof Temporary?e.kind:(ac.signal.aborted&&e.constructor===Error&&e.message.startsWith('中断しました。画面')||e.name==='AbortError')?pendingCause:'';
   const delay=retryDelay(bg,kind,tries);
   stopped=true;
   if(delay&&!foreign&&snapshot&&startPrefs.last){
    try{
     const current=pinState();
     if(auto()&&!old()&&current.every((v,i)=>v===snapshot[i])){
      set({hold:false,retryAt:Date.now()+delay,retries:tries+1});
      stopped=false
     }
    }catch{stopped=true}
   }
   if(bg&&stopped&&!foreign&&snapshot&&active()&&!prefs().hold){
    try{if(pinState().every((v,i)=>v===snapshot[i]))set({hold:true,retryAt:0})}catch{}
   }
   message=!stopped?'再照合待ちです。':foreign?'別タブの変更を検出。開き直してください。':
    kind&&tries>=delays.length?'再照合の上限です。通信を確認し「今すぐ照合・同期」を押してください。':
    ac.signal.aborted?'中断しました。設定を保持しています。手動で再照合してください。':
    e instanceof Temporary?e.message:e.constructor===Error&&/[ぁ-龠]/.test(e.message)?e.message:'通信または署名を確認できません。再送せず手動で照合してください。'
  }finally{
   clearTimeout(timer);activeController=null;busy=false;running=false;
   waiting297=null;monitor297();
   if(changed||control&&!gate&&page==='AUTOMATION'&&(mode!=='watch'||!paused296()||report296.all))render();paint();schedule(mode==='resume'||['poll','watch'].includes(mode)&&!paused296()?3500:paused296()?30000:90000)
  }
 }
 async function test(){
  const pc=await keys(),peers=[],receivers={};
  for(const role of roles){const transfer=await rawkey();peers.push({role,transfer});receivers[role]=transfer.point}
  const a=initial(),box=await seal(pc,receivers,{channel,group:'demo',role:'PC'},a),senders={PC:pc.pub};
  for(const peer of peers)assert(equal(await open(peer,senders,'demo',box),a));
  let blocked=0;try{await open({role:'iPhone',transfer:await rawkey()},senders,'demo',box)}catch{blocked++}
  box.data.payload.ct+='AA';try{await open(peers[0],senders,'demo',box)}catch{blocked++}
  assert(blocked===2)
 }
 function testMerge(){
  const a=initial(),b=clone(a),c=clone(a);b.apps.reverse();c.apps[0].favorite=!c.apps[0].favorite;
  assert(merge(a,b,c).apps.at(-1).favorite===c.apps[0].favorite);
  b.theme='light';c.theme='system';let halt=false;try{merge(a,b,c)}catch(e){halt=e.message.startsWith(pause)}assert(halt)
 }
// Lab only. No network or storage. The host supplies the approved session and the current head.
const MeruReader=(()=>{
 const tag='meru-view-05',stop='照合できません。表示を停止しました。';
 function view(source){
  const {sales,total}=MG.summary(source);
  const rows=source.records.filter(r=>r.type==='sale').map(({date,name,amount})=>({date,name,amount})).sort((a,b)=>b.date.localeCompare(a.date));
  for(const r of rows){
   assert(r.name.length<=512&&new Date(r.date+'Z').toISOString().slice(0,16)===r.date,stop)
  }
  const compact={sales,total,rows};
  assert(bytes(compact).length<=3200000,stop);
  return compact
 }
 function check(x){
  assert(x?.rows?.length&&Array.isArray(x.rows),stop);
  const back=view({schema:'meru-stats-1',records:x.rows.map((r,i)=>({...r,id:'v'+i,type:'sale'})),trash:[],legacy:{},logs:[],balance:false,legacyUntil:''});
  assert(canonical(x)===canonical(back),stop);return back
 }
 function allowed(s){
  assert(s&&s.enabled&&roles.includes(s.local.role)&&s.local.owner===s.owner&&s.local.transfer.group===s.group&&s.group&&s.local.pub===s.senders[s.local.role]&&s.local.transfer.point===s.receivers[s.local.role],stop);
  for(const list of [s.senders,s.receivers])assert(roles.every(r=>list[r])&&new Set(roles.map(r=>list[r])).size===3&&Object.keys(list).length===3,stop)
 }
 async function issue(s,source,meta){
  allowed(s);assert(s.local.role==='PC',stop);
  const data=view(source);
  const h={role:'PC',channel:tag,group:s.group,seq:meta.seq??1,prev:meta.prev??'',id:meta.id,kind:meta.kind,created:meta.created};
  const box=await seal(s.local,s.receivers,h,data);
  allowed(s);return box
 }
 async function read(s,get,previous,guard){
  allowed(s);const role=s.local.role,group=s.group;
  const box=structuredClone(await get());
  const h=box.data.header;
  assert(h.channel===tag&&h.role==='PC'&&h.group===group&&Number.isSafeInteger(h.seq)&&h.seq>0,stop);
  const hash=await digest(box);
  const same=previous&&previous.seq===h.seq&&previous.hash===hash;
  assert(same||(h.seq===(previous?.seq||0)+1&&h.prev===(previous?.hash||'')),stop);
  const data=await trusted(s.senders.PC,box);
  const secret=await decrypt(await derive(s.local.transfer.priv,data.ephemeral),[h,role],data.wrapped[role]);
  try{
   const result=check(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await decrypt(await aes(secret),h,data.payload))));
   await guard();allowed(s);assert(s.local.role===role&&s.group===group,stop);
   return {result,head:{seq:h.seq,hash}}
  }finally{secret.fill(0)}
 }
 return {issue,read,view,allowed}
})();
function sample(extra=false){
 const records=[['紅茶缶',1250],['木製トレー',2160],['文庫本セット',790],...(extra?[['ガラスの花瓶',1800]]:[])].map(([name,amount],i)=>({name,amount,type:'sale',date:'2026-12-'+(14+i)+'T12:30',id:'sample_'+i}));
 records.push({id:'cost',name:'除外する購入',date:'2026-12-14T10:00',type:'purchase',amount:-200});
 return {schema:'meru-stats-1',records,legacy:{'2025-06':100},balance:false,legacyUntil:'',logs:[],trash:[],opening:4321}
}
// MERU VIEW 0.5. Separate signed snapshots. No access to MERU's local storage.
const viewError='照合停止。再送せず、アカウント・端末登録・共有状態を確認してください。';
async function viewSession(guard,signal,job){
 assert(navigator.locks&&location.origin==='https://cadagaja-max.github.io'&&location.pathname.startsWith('/personal-os/')&&top===self,viewError);
 await navigator.locks.request(marker,{ifAvailable:true},async lock=>{
  assert(lock,'別タブの処理が終わってからお試しください。');
  const db=await storage();
  try{
   const local=await db.load();guard();
   assert(local?.transfer&&local.fingerprint&&roles.includes(local.role)&&!local.out&&!local.pending?.length,'この環境の承認と暗号化同期を確認してください。');
   const d=transport(guard,signal),owner=await d.owner();
   assert(owner===local.owner,'登録時のGoogleアカウントを使用してください。');
   const g=await ledger(d,owner,local),group=g.head;
   assert(['管理PC','承認済み'].includes(await identity(local,g))&&local.transfer.group===group&&mobile.every(r=>g.slots[r]),viewError);
   const senders={PC:g.admin,iPhone:g.slots.iPhone.pub,iPad:g.slots.iPad.pub},receivers={};let first;
   for(const row of g.rows.filter(r=>r.name==='key29.json')){
    const k=await d.read(row.id,g.folder,'key29'),a=k.data;
    assert(roles.includes(a.role)&&!receivers[a.role]&&a.id===row.id&&a.channel===channel&&a.group===group,viewError);
    await trusted(senders[a.role],k);receivers[a.role]=a.point;if(a.role==='PC')first=a.first
   }
   assert(validId(first)&&local.fingerprint===await digest([first,receivers]),viewError);
   const s={enabled:true,owner,local,group,senders,receivers};
   MeruReader.allowed(s);
   async function confirmGroup(){
    const again=await ledger(d,owner,local),end=await db.load();
    assert(end?.pub===local.pub&&!end.out&&!end.pending?.length&&end.fingerprint===local.fingerprint&&end.transfer?.group===group&&again.head===group,viewError);guard()
   }
   await job(s,d,g.folder,confirmGroup)
  }finally{db.close()}
 })
}
// Read-only retries. Never retry creation, cancellation, identity or signature failures.
async function retry06(read,guard,notify){
 for(let i=0;;i++){
  guard();
  try{return await read()}
  catch(e){
   if(!(e instanceof Temporary)||i>=3)throw e;
   guard();notify('保存先の反映を待っています · 再照合 '+(i+1)+'/3（再送なし）');
   await new Promise(r=>setTimeout(r,[600,1500,3000][i]))
  }
 }
}
function chain06(nodes,prior){
 const chain=[...nodes].sort((a,b)=>a.seq-b.seq);
 let prev='';
 for(const [i,x] of chain.entries()){
  assert(x.seq===i+1&&x.prev===prev&&validId(x.id)&&/^[a-f0-9]{64}$/.test(x.hash),'共有履歴が分岐または欠落しています。更新を止めました。');
  prev=x.hash
 }
 if(prior)assert(chain.some(x=>x.id===prior.id&&x.hash===prior.hash&&x.seq===(prior.seq??1)),'前回の記録と一致しません。更新を止めました。');
 return chain
}
function diff06(a,b){
 const counts=new Map();let plus=0;
 for(const r of a.rows){const k=canonical(r);counts.set(k,(counts.get(k)||0)+1)}
 for(const r of b.rows){const k=canonical(r);if(counts.get(k))counts.set(k,counts.get(k)-1);else plus++}
 return {plus,minus:a.rows.length+plus-b.rows.length}
}
async function snapshot05(s,d,folder,verify,guard,kind,source,notify){
 const type=kind==='demo'?'mv05demo':'mv05sales',tag=await digest([type,s.group]),key='personal-os:meru-view05:'+tag;
 const limit=50,name=type+'.json',retry=fn=>retry06(fn,guard,notify);
 const pin=()=>JSON.parse(localStorage.getItem(key)||'null');
 const save=v=>{guard();localStorage.setItem(key,JSON.stringify(v));assert(canonical(pin())===canonical(v),viewError)};
 const prior=pin();
 if(prior)assert(validId(prior.id)&&/^[a-f0-9]{64}$/.test(prior.hash),viewError);
 const list=async()=>{
  const q="trashed=false and appProperties has { key='posMeru05' and value='"+tag+"' } and '"+folder+"' in parents";
  const x=await d.viewCall(api+'?spaces=drive&pageSize=100&fields=nextPageToken,incompleteSearch,files(id,version)&q='+encodeURIComponent(q));
  assert(x&&!x.nextPageToken&&!x.incompleteSearch&&Array.isArray(x.files)&&x.files.length<=limit&&x.files.every(r=>validId(r.id)&&r.version)&&new Set(x.files.map(r=>r.id)).size===x.files.length,viewError);
  return x.files
 };
 async function get(id){
  assert(validId(id),viewError);const path=api+'/'+id;
  async function meta(){
   const a=await d.viewCall(path+'?fields=id,name,parents,mimeType,trashed,shared,ownedByMe,appProperties,version,size');
   if(!a)throw new Temporary('index');
   assert(a.id===id&&a.name===name&&a.parents?.length===1&&a.parents[0]===folder&&a.mimeType==='application/json'&&a.appProperties?.posMeru05===tag&&a.shared===false&&a.ownedByMe===true&&a.trashed===false&&a.version&&Number(a.size)>0&&Number(a.size)<=4600000,viewError);
   return a.version
  }
  let observed;
  return retry(async()=>{
   const version=await meta(),box=await d.viewCall(path+'?alt=media');
   if(!box)throw new Temporary('index');
   const h=box.data?.header;
   assert(h?.id===id&&h.kind===kind&&Number.isSafeInteger(h.created)&&h.group===s.group&&h.role==='PC'&&h.channel==='meru-view-05',viewError);
   await trusted(s.senders.PC,box);
   const hash=await digest(box);
   assert(!observed||hash===observed,viewError);observed=hash;
   if(version!==await meta())throw new Temporary('index');
   return {box,item:{id,hash,seq:h.seq,prev:h.prev,version}}
  })
 }
 const index=await retry(list);
 const missing=prior&&!index.some(x=>x.id===prior.id);
 if(missing)index.push({id:prior.id});
 const nodes=[],cache=prior?.history||[];
 let newest=null;
 for(const x of index){
  const old=cache.find(a=>a.id===x.id&&a.version===x.version);
  if(old&&prior&&!prior.pending&&old.id!==prior.id){nodes.push(old);continue}
  const loaded=await get(x.id);nodes.push(loaded.item);
  if(!newest||newest.item.seq<loaded.item.seq)newest=loaded
 }
 const chain=chain06(nodes,prior);
 const ids=()=>chain.map(x=>x.id).sort().join(',');
 async function stable(){
  await retry(async()=>{
   const rows=await list();
   if(rows.length<chain.length)throw new Temporary('index');
   assert(rows.map(x=>x.id).sort().join(',')===ids(),'照合中に共有履歴が変わりました。「読む」で確認してください。');
   for(const x of rows){
    const node=chain.find(n=>n.id===x.id);
    if(node.version!==x.version){
     const {item}=await get(x.id);assert(item.hash===node.hash,viewError);
     node.version=item.version
    }
   }
  })
 }
 async function decode(loaded){
  const n=chain.length;
  assert(n&&loaded?.item.hash===chain[n-1].hash,viewError);
  const prev=n>1?chain[n-2]:null;
  const {result}=await MeruReader.read(s,()=>loaded.box,prev,verify);
  await stable();guard();
  return {...result,created:loaded.box.data.header.created,seq:n}
 }
 let current=newest?await decode(newest):null;
 if(source){
  assert(s.local.role==='PC','管理PCのみ保存できます。');
  assert(!prior?.pending,'前回の保存結果を先に「読む」で確認してください。');
  assert(kind!=='demo'||!current,'架空３件は保存済みです。「読む」で確認してください。');
  const v=MeruReader.view(source),diff=current?diff06(current,v):null;
  if(diff&&!diff.plus&&!diff.minus)return {...current,unchanged:true};
  assert(chain.length<limit,'共有履歴が50世代に達しました。元の明細は保持しています。');
  const comparison=current?'前回 '+current.sales+'件 ／ ¥'+current.total.toLocaleString('ja-JP')+' → 今回 '+v.sales+'件 ／ ¥'+v.total.toLocaleString('ja-JP')+'\n追加 '+diff.plus+'件・除外 '+diff.minus+'件（変更は追加と除外で計上）':'初回 '+v.sales+'件 ／ ¥'+v.total.toLocaleString('ja-JP');
  guard();
  assert(confirm((kind==='demo'?'架空の販売明細':'実際の販売明細 · 最新の通常JSONであることを確認してください。')+'\n'+comparison+'\n第'+(chain.length+1)+'世代を暗号化して非共有Driveに新規保存し、承認済みの３台で閲覧可能にします。過去の世代も残ります。続けますか？'),'保存を中止しました。');
  if(diff?.minus)assert(confirm('前回の明細のうち '+diff.minus+'件が最新表示から外れます。古いJSONでないことを確認しましたか？'),'保存を中止しました。');
  guard();const id=await d.id(),seq=chain.length+1;
  const box=await MeruReader.issue(s,source,{id,kind,seq,prev:chain.at(-1)?.hash||'',created:Date.now()});
  const hash=await digest(box);
  await verify();await stable();guard();
  assert(canonical(pin())===canonical(prior),viewError);
  const metadata={id,name,mimeType:'application/json',parents:[folder],appProperties:{posMeru05:tag}};
  const b='mv'+hex(rand()),part=x=>'--'+b+'\r\nContent-Type: application/json; charset=utf-8\r\n\r\n'+JSON.stringify(x)+'\r\n';
  const body=part(metadata)+part(box)+'--'+b+'--\r\n';
  save({id,seq,hash,pending:true});
  notify('第'+seq+'世代を保存中…');
  try{await d.viewCall('/upload'+api+'?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+b},body})}
  catch(e){guard();if(!(e instanceof Temporary)&&e?.name!=='SyntaxError')throw e}
  notify('同じIDを読み戻しています…');
  newest=await get(id);assert(newest.item.hash===hash,viewError);
  chain.push(newest.item);current=await decode(newest)
 }
 assert(current,'未保存です。先に管理PCで保存してください。');
 guard();save({id:newest.item.id,seq:chain.length,hash:newest.item.hash,pending:false,history:chain});return current
}
function check06(){
 const a={id:'first',seq:1,prev:'',hash:'a'.repeat(64)},b={id:'second',seq:2,prev:a.hash,hash:'b'.repeat(64)};
 assert(chain06([b,a],{id:a.id,hash:a.hash})[1]===b);
 let stopped=0;
 for(const rows of [[b],[a],[a,b,{...b,id:'third'}],[a,{...b,prev:''}]])try{chain06(rows,b)}catch{stopped++}
 const v=MeruReader.view(sample()),w=MeruReader.view(sample(true));
 assert(stopped===4&&diff06(v,w).plus===1&&diff06(w,v).minus===1)
}
let opening06=false;
 async function open05(){
 if(opening06)return;
 if(running){
  opening06=true;toast('設定の同期完了後にMERU VIEWを開きます。');
  try{
   for(let i=0;i<300&&running;i++){
    await new Promise(r=>setTimeout(r,200));
    if(document.hidden||page!=='APPS')return
   }
   if(running){toast('同期が続いています。DATAで状態を確認してください。');return}
  }finally{opening06=false}
 }
 
 if($('view05'))return;
 const dlg=el('dialog'),out=el('div'),status=el('p','','muted'),tools=el('div'),file=el('input');
 dlg.id='view05';dlg.setAttribute('aria-label','MERU VIEW');status.id='mvStatus';status.setAttribute('role','status');
 file.type='file';file.accept='.json';file.hidden=true;file.id='mvJSON';
 let ac,timer,attempt=0;
 const clear=()=>{attempt++;ac?.abort();clearTimeout(timer);out.replaceChildren();file.value='';tools.inert=false};
 const dismiss=()=>{clear();dlg.close();dlg.remove();document.removeEventListener('visibilitychange',away);window.removeEventListener('pagehide',dismiss)};
 const away=()=>{if(document.hidden)dismiss()};
 document.addEventListener('visibilitychange',away);window.addEventListener('pagehide',dismiss);
 dlg.oncancel=e=>{e.preventDefault();dismiss()};
 const btn=(id,label,fn)=>{const x=button(label,fn);x.id=id;return x};
 const close=btn('mvClose','閉じる',dismiss);
 dlg.append(el('small','MERU VIEW　/　LAB v0.6'),el('h2','販売明細の閲覧'),el('p','管理PCで共有した時点の明細です。元アプリの変更は自動反映されません。','muted'),tools,status,close,out,file);
 document.body.append(dlg);dlg.showModal();close.focus();
 if(stopped||foreign||prefs().hold||!active()){status.textContent=foreign?'別タブに更新があります。開き直してください。':'設定同期の確認が必要です。DATAで「今すぐ照合・同期」を実行してください。';tools.append(button('DATAへ',()=>{dismiss();go('DATA')}));return}
 if(!connected()){status.textContent='DATAでGoogle認証後、APPSに戻ってください。';tools.append(button('DATAへ',()=>{dismiss();go('DATA')}));return}
 const fixed=token;
 function show(v,kind){
  const rows=el('div'),more=button('次の50件',add);let index=0;
  function add(){
   for(let i=0;i<50&&index<v.rows.length;i++){
    const r=v.rows[index++],row=el('div',undefined,'mvRow');
    row.append(el('small',r.date.replace('T',' ')),el('div',r.name),el('b','¥'+r.amount.toLocaleString('ja-JP')));rows.append(row)
   }more.hidden=index>=v.rows.length
  }
  out.append(el('h3',(kind==='demo'?'架空':'販売')+' '+v.sales+'件 ／ ¥'+v.total.toLocaleString('ja-JP')),el('small','共有日時 '+new Date(v.created).toLocaleString('ja-JP')),rows,more);add();
  if(kind==='sales')out.prepend(MeruCheck.compare33(v,(before,source)=>diff06(before,MeruReader.view(source)),()=>dlg.open&&!document.hidden&&connected()&&token===fixed&&!foreign&&!stopped&&!prefs().hold));
  timer=setTimeout(dismiss,120000)
 }
 async function start(kind,f){
  clear();ac=new AbortController();const signal=ac.signal,n=attempt;
  tools.inert=true;status.textContent='登録・暗号鍵を確認中…';
  const guard=()=>assert(!signal.aborted&&dlg.open&&!document.hidden&&token===fixed&&connected()&&active()&&!prefs().hold&&!prefs().broken&&!old()&&!running&&!busy&&!foreign&&!driveBusy&&!stopped,'DATAで暗号化同期の状態を確認してください。');
  const timeout=setTimeout(()=>{if(n===attempt){clear();status.textContent='時間切れ。再送せず「読む」で確認してください。'}},90000);
  try{
   guard();
   await viewSession(guard,signal,async(s,d,folder,verify)=>{
    guard();
    if(kind==='init'){
     tools.append(el('h3','架空データ'),actions(btn('mvDemoRead','架空３件を読む',()=>start('demo'))));
     if(s.local.role==='PC')tools.lastChild.append(btn('mvDemoSave','架空３件を保存',()=>start('demo',true)));
     const extra=el('details');extra.append(el('summary','実際の販売明細'),el('p','閲覧専用。本人の３台で架空３件を確認後に使用。管理PCで最新の通常JSONを選ぶと、前回との差を確認して共有できます。'),btn('mvRead','販売明細を読む',()=>start('sales')));
     if(s.local.role==='PC')extra.append(btn('mvSelect','通常JSONを選ぶ',()=>file.click()));
     extra.open=true;tools.prepend(extra);status.textContent=s.local.role+' · 承認確認済み';return
    }
    status.textContent='暗号化した記録を照合中…';let source=null;
    if(f&&kind==='sales'){
     const demoKey='personal-os:meru-view05:'+await digest(['mv05demo',s.group]);
     const demo=JSON.parse(localStorage.getItem(demoKey)||'null');
     assert(demo&&demo.pending===false&&validId(demo.id),'先に架空３件をPCで保存・照合してください。');
     assert(s.local.role==='PC'&&/\.json$/i.test(f.name)&&f.size>0&&f.size<=8388608,'通常のJSONを選んでください。');
     const raw33=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());guard();
     try{source=MeruCheck.single33(raw33)}catch{throw Error('通常JSONを確認できません。空の控え・重複・形式を確認してください。')}
    }else if(f)source=sample();
    const v=await snapshot05(s,d,folder,verify,guard,kind,source,msg=>{guard();status.textContent=msg});
    guard();status.textContent=(v.unchanged?'内容は同一です。追加保存なし。':'')+'復号・照合済み · 明細 第'+v.seq+'世代。２分後または画面を離れると閉じます。';show(v,kind)
   })
  }catch(e){if(n===attempt)status.textContent=(e instanceof Temporary?'通信または反映の確認待ちです。再送せず少し待って「読む」で確認してください。':e.constructor===Error&&/[ぁ-龠]/.test(e.message)?e.message:viewError)+(f&&e.message!=='保存を中止しました。'?' 送信後は再送せず「読む」で確認してください。':'')}
  finally{clearTimeout(timeout);if(n===attempt)tools.inert=false}
 }
 file.onchange=()=>{const f=file.files[0];if(f)start('sales',f)};
 start('init')
}

async function check05(){
 const group=hex(rand()),owner='selftest',senders={},receivers={},peers={};
 for(const role of roles){
  const local={...await keys(),role,owner,transfer:{...await rawkey(),group}};
  senders[role]=local.pub;receivers[role]=local.transfer.point;peers[role]={local,owner,group,senders,receivers,enabled:true}
 }
 const box=await MeruReader.issue(peers.PC,sample(),{id:'selftest',kind:'demo',created:1});
 for(const r of roles){
  const v=await MeruReader.read(peers[r],()=>box,null,()=>{});
  assert(v.result.total===4200&&v.result.rows.length===3)
 }
 let hits=0,blocked=0;
 try{await MeruReader.read({...peers.iPad,enabled:false},()=>{hits++;return box},null,()=>{})}catch{blocked++}
 try{await MeruReader.issue(peers.iPhone,sample(),{})}catch{blocked++}
 const bad=structuredClone(box);bad.data.header.kind='sales';
 try{await MeruReader.read(peers.iPad,()=>bad,null,()=>{})}catch{blocked++}
 assert(!hits&&blocked===3);return true
}

 return {test32,test31,mismatch32:()=>!!current296()?.mismatch,waitingRoles30:()=>paused296()?roles.filter(k=>!current296().ack.includes(k)):[],test297,panel296,test296,reset296:()=>{report296=null;notice296=""},safe296,paused296,gate296:async()=>{if(active())await run("gate")},open05,check06,check05,active,auto,panel29,schedule,test,testMerge,retryTests,stopTests,running:()=>running}
})();

 async function matchesAccount(candidate){
  const db=await storage();let local;
  try{local=await db.load()}finally{db.close()}
  assert(local?.owner,mismatch);
  const ctrl=new AbortController(),limit=setTimeout(()=>ctrl.abort(),15000);
  try{
   const res=await fetch('https://www.googleapis.com/drive/v3/about?fields=user(permissionId)',{headers:{Authorization:'Bearer '+candidate},signal:ctrl.signal,cache:'no-store',redirect:'error'});
   assert(res.ok);const id=(await res.json()).user?.permissionId;assert(id);
   return local.owner===await sha(marker+'|'+id)
  }finally{clearTimeout(limit)}
 }
 return {screen,tests,vault,matchesAccount}
})();

let busy=false;
function panelView(stable){
 const result=el('p','未確認 · 新しい同期は停止中','muted');result.setAttribute('role','status');result.id='proof28';
 const local=button('この端末の設定を検査',()=>run(false),'primary'),group=button('旧検証グループを照合',()=>run(true));
 local.id='check28';group.id='group28';group.disabled=true;
 const box=panel(el('small','PERSONAL SYNC　/　v3.3'),el('h3','暗号化同期の準備（旧検証版）'),el('p','従来の同期設定はそのままです。新しい同期先には送信しません。','muted'),actions(local,group),result);
 let passed='';
 const stop=()=>{passed='';group.disabled=true;result.textContent='中断しました。画面を開いたまま再検査してください。'};
 async function run(remote){
  if(busy){toast('処理中です。完了までお待ちください。');return}
  busy=true;local.disabled=group.disabled=true;
  result.textContent=remote?'登録記録を読み取り中…':'端末内で暗号化・復号中…';
  const controller=new AbortController(),cancel=()=>{controller.abort();stop()};
  const timer=setTimeout(cancel,30000);
  document.addEventListener('visibilitychange',cancel);
  window.addEventListener('pagehide',cancel);
  try{
   const raw=JSON.stringify(state),stored=localStorage.getItem(KEY);
   const guard=()=>{
    stable();
    assert(!controller.signal.aborted&&box.isConnected&&!document.hidden&&JSON.stringify(state)===raw&&stored===localStorage.getItem(KEY),'確認中に画面または設定が変わりました。再検査してください。')
   };
   guard();
   assert(stored,'保存済みの設定がありません。母艦の登録内容を確認してください。');
   const stamp=await sha(stored)+'-'+await sha(raw);guard();
   if(remote){
    assert(stamp===passed,'設定が変わりました。端末の検査からやり直してください。');
    const role=await inspectGroup(guard,controller.signal);guard();
    result.textContent=role+' の検証鍵で復号成功 · ３台分の登録記録あり。本番設定は未送信です。'
   }else{
    passed='';
    const [v,count]=await verify(stored);
    assert(canonical(validate(JSON.parse(stored)))===canonical(validate(state)),'保存内容と画面が異なります。再起動後に再検査してください。');
    await simulate();guard();passed=stamp;
    result.textContent='形式'+v+' · アプリ'+count+'件 · 復号後の全文一致。登録済みブラウザでは検証グループも照合できます。'
   }
  }catch(e){
   if(controller.signal.aborted)stop();
   else result.textContent='確認停止 · '+(e.constructor===Error&&/[ぁ-龠]/.test(e.message)?e.message:'通信・保存状態を確認し、再検査してください。')
  }finally{
   clearTimeout(timer);document.removeEventListener('visibilitychange',cancel);window.removeEventListener('pagehide',cancel);
   local.disabled=false;group.disabled=!passed;busy=false
  }
 }
 return box
}
return {matchesAccount:Enrol.matchesAccount,vault:Enrol.vault,deviceScreen:Enrol.screen,deviceTests:Enrol.tests,version:'3.3',panelView,selftest,simulate}
})();
