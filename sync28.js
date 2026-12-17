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
let busy=false;
function panelView(stable){
 const result=el('p','未確認 · 新しい同期は停止中','muted');result.setAttribute('role','status');result.id='proof28';
 const local=button('この端末の設定を検査',()=>run(false),'primary'),group=button('検証グループを照合',()=>run(true));
 local.id='check28';group.id='group28';group.disabled=true;
 const box=panel(el('small','PERSONAL SYNC　/　v2.8'),el('h3','暗号化同期の準備'),el('p','従来の同期設定はそのままです。新しい同期先には送信しません。','muted'),actions(local,group),result);
 let passed='';
 const stop=()=>{passed='';group.disabled=true;result.textContent='中断しました。画面を開いたまま再検査してください。'};
 async function run(remote){
  if(busy)return;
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
return {version:'2.8',panelView,selftest,simulate}
})();
