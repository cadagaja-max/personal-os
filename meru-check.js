'use strict';
const MeruCheck=(()=>{
 const {validateBackup,legacyInfo,MeruSyncCore}=(()=>{
// Isolated pure snippets from the supplied reference ZIP (see verification recipe).
const EMPTY=()=>({records:[],legacy:{},legacyUntil:'',balance:false,logs:[],trash:[]})
;
function validateBackup(x){if(!x||typeof x!=='object'||Array.isArray(x)||!Array.isArray(x.records)||(x.schema!==undefined&&x.schema!=='meru-stats-1'))throw Error('MERU STATSのJSON形式ではありません');let ids=new Set();for(const r of x.records){if(!valid(r)||typeof r.id!=='string'||!/^[-\w]+$/.test(r.id)||ids.has(r.id))throw Error('明細の形式またはIDが不正です');ids.add(r.id)}if(x.legacy!==undefined&&(!x.legacy||typeof x.legacy!=='object'||Array.isArray(x.legacy)||Object.entries(x.legacy).some(([k,v])=>!/^\d{4}-\d{2}$/.test(k)||!Number.isSafeInteger(v)||v<0)))throw Error('過去集計が不正です');if(x.logs!==undefined&&(!Array.isArray(x.logs)||x.logs.some(l=>!l||typeof l.at!=='string'||!Array.isArray(l.ids))))throw Error('取込履歴が不正です');if(x.trash!==undefined&&(!Array.isArray(x.trash)||x.trash.some(r=>!valid(r)||typeof r.id!=='string'||!/^[-\w]+$/.test(r.id)||!Number.isFinite(r.deleted))))throw Error('削除済み明細が不正です');if(x.anchor!=null&&!validAnchor(x.anchor))throw Error('基準残高が不正です');if(x.opening!=null&&(!Number.isSafeInteger(x.opening)||x.opening<0))throw Error('繰越残高が不正です');return {...EMPTY(),...x}}
;
function valid(x){return x&&typeof x.name==='string'&&x.name.trim()&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(x.date)&&Number.isFinite(Date.parse(x.date))&&Number.isSafeInteger(x.amount)&&['sale','purchase','withdrawal','other'].includes(x.type)&&(x.type==='sale'?x.amount>0:x.amount!==0)}
;
function validAnchor(a){return a&&Number.isSafeInteger(a.amount)&&a.amount>=0&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(a.date)&&Number.isFinite(Date.parse(a.date))}
;
 function info(x){const a=x.records.filter(r=>r.type==='sale');return {count:x.records.length,sales:a.length,total:a.reduce((s,r)=>s+r.amount,0)}}
/* Immutable generations and conservative three-way reconciliation. No network or storage. */
const MeruSyncCore=(()=>{
 const stable=x=>x===undefined?'undefined':x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
 const eq=(a,b)=>stable(a)===stable(b);
 const clone=x=>JSON.parse(JSON.stringify(x));
 function pick(b,l,r,label){if(eq(l,r))return l;if(eq(l,b))return r;if(eq(r,b))return l;throw Error('同期競合：'+label+'。自動上書きしません')}
 function byId(s){let m=new Map();for(const [kind,rows] of [['record',s.records],['trash',s.trash]])for(const row of rows){if(m.has(row.id))throw Error('明細ID重複');m.set(row.id,{kind,row})}return m}
 function logs(b,l,r){if(eq(l,r)||eq(b,l)||eq(b,r))return pick(b,l,r,'取り込み履歴');const prefix=(a)=>a.length>=b.length&&b.every((x,i)=>eq(x,a[i]));if(!prefix(l)||!prefix(r))throw Error('同期競合：取り込み履歴');const added=new Map();for(const x of [...l.slice(b.length),...r.slice(b.length)])added.set(stable(x),x);return [...b,...[...added.values()].sort((a,b)=>(Date.parse(a.at)||0)-(Date.parse(b.at)||0)||stable(a).localeCompare(stable(b)))]}
 function merge(b,l,r){if(eq(l,r))return clone(l);if(eq(b,l))return clone(r);if(eq(b,r))return clone(l);const bm=byId(b),lm=byId(l),rm=byId(r),out={records:[],trash:[]};for(const id of new Set([...bm.keys(),...lm.keys(),...rm.keys()])){const x=pick(bm.get(id),lm.get(id),rm.get(id),'明細 '+id);if(x)out[x.kind==='record'?'records':'trash'].push(x.row)}for(const k of new Set([...Object.keys(b),...Object.keys(l),...Object.keys(r)])){if(['records','trash'].includes(k))continue;const x=k==='logs'?logs(b.logs,l.logs,r.logs):pick(b[k],l[k],r[k],k);if(x!==undefined)out[k]=x}return clone(out)}
 function graph(nodes){const map=new Map();for(const n of nodes){if(map.has(n.id))throw Error('同期世代IDが重複');map.set(n.id,n)}const visiting=new Set(),done=new Set();function visit(id){if(done.has(id))return;if(visiting.has(id)||!map.has(id))throw Error('同期履歴が不完全です');visiting.add(id);for(const p of map.get(id).parents)visit(p);visiting.delete(id);done.add(id)}for(const id of map.keys())visit(id);const parentIds=new Set(nodes.flatMap(n=>n.parents));const heads=nodes.filter(n=>!parentIds.has(n.id));function ancestors(id){const a=new Set(),todo=[id];while(todo.length){const x=todo.pop();if(a.has(x))continue;if(!map.has(x))throw Error('基準世代が見つかりません');a.add(x);todo.push(...map.get(x).parents)}return a}function common(ids){let a=ancestors(ids[0]);for(const id of ids.slice(1)){const other=ancestors(id);a=new Set([...a].filter(x=>other.has(x)))}const nonMax=new Set([...a].flatMap(x=>map.get(x).parents));const maximal=[...a].filter(x=>!nonMax.has(x));if(maximal.length!==1)throw Error('共通基準世代を一意に確定できません');return map.get(maximal[0])}return {map,heads,ancestors,common}}
 return {stable,eq,merge,graph};
})();


return {validateBackup,legacyInfo:info,MeruSyncCore};})();

const MAX_BYTES=8*1024*1024;
const TOTAL_BYTES=24*1024*1024, MAX_NODES=1000;
const schema='meru-stats-1', envelope='meru-migration-lab-1';
const ROLES=['PC','iPhone','iPad'];
const fields=['records','trash','logs','legacy','legacyUntil','opening','anchor','balance'];
const enc=new TextEncoder();
const own=(x,k)=>Object.hasOwn(x,k);
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const safe=n=>Number.isSafeInteger(n);
const id=x=>typeof x==='string'&&/^[-\w]+$/.test(x)&&x.length<=256;
const issue=code=>{throw new LabError(code)};
class LabError extends Error {constructor(code){super(code);this.code=code;}}
const check=(c,e)=>{if(!c)issue(e)};
const stable=MeruSyncCore.stable, eq=MeruSyncCore.eq;
const copy=x=>JSON.parse(JSON.stringify(x));
const abort=s=>check(!s?.aborted,'INTERRUPTED');
const tick=()=>new Promise(r=>setTimeout(r,0));
const bytes=(s,max=MAX_BYTES)=>{
 check(typeof s==='string','WRONG_INPUT');
 check(s.length<=max,'BYTE_LIMIT');
 const n=enc.encode(s).length;
 check(n<=max,'BYTE_LIMIT');return n;
};
function numericToken(s){
 const [digits,exp='0']=s.toLowerCase().split('e'), fraction=digits.split('.')[1]?.length||0;
 const full=digits.replace(/[.-]/g,'').replace(/^0+/,'');
 if(!full)return digits.startsWith('-')?'-0':'0';
 const body=full.replace(/0+$/,'');
 return (digits.startsWith('-')?'-':'')+body+'e'+(Number(exp)-fraction+full.length-body.length);
}
// First check structure and loss before JSON.parse overwrites duplicate keys or rounds numbers.
function strictJSON(raw,max=MAX_BYTES){
 bytes(raw,max);
 let i=0,tokens=0;
 const ws=()=>{while(i<raw.length&&' \n\r\t'.includes(raw[i]))i++};
 function str(){
  const start=i++;
  while(i<raw.length){const c=raw[i++];if(c==='\\')i++;else if(c==='"'){try{return JSON.parse(raw.slice(start,i))}catch{issue('BAD_JSON')}}}
  issue('BAD_JSON');
 }
 const token=/(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/y;
 function walk(depth){
  check(depth<=48&&++tokens<=900_000,'STRUCTURE_LIMIT');
  ws();const c=raw[i];
  if(c==='"'){str();return}
  if(c==='{'||c==='['){
   const obj=c==='{',end=obj?'}':']',ks=obj?new Set():null;i++;ws();
   if(raw[i]===end){i++;return}
   for(;;){
    if(obj){ws();check(raw[i]==='"','BAD_JSON');const k=str();check(!ks.has(k),'DUPLICATE_KEY');ks.add(k);ws();check(raw[i++]===':','BAD_JSON')}
    walk(depth+1);ws();if(raw[i]===end){i++;return}check(raw[i++]===',','BAD_JSON');
   }
  }
  token.lastIndex=i;const m=token.exec(raw);
  check(m,'BAD_JSON');i=token.lastIndex;
  if(/^[\d-]/.test(m[0])){
   const n=Number(m[0]);check(Number.isFinite(n)&&!Object.is(n,-0)&&(!Number.isInteger(n)||safe(n))&&
     numericToken(m[0])===numericToken(JSON.stringify(n)),'UNSAFE_NUMBER');
  }
 }
 walk(0);ws();check(i===raw.length,'BAD_JSON');
 try{return JSON.parse(raw)}catch{issue('BAD_JSON')}
}
const month=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s)&&s.slice(0,4)!=='0000';
const day=s=>{
 if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s)||!month(s.slice(0,7)))return false;
 const d=new Date(s+'T00:00:00.000Z');
 return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s;
};
const minute=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d$/.test(s)&&day(s.slice(0,10));
function logTime(s){
 if(typeof s!=='string')return false;
 const local=/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(s);
 if(local){const [,y,m,d,h,n]=local;return minute(y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0')+'T'+h.padStart(2,'0')+':'+n)}
 return minute(s)||(/^\d{4}-\d\d-\d\dT\d\d:\d\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.test(s)&&minute(s.slice(0,16)));
}
const boundedSum=(xs,initial=0)=>{
 let sum=initial;
 for(const n of xs){sum+=n;check(safe(sum),'SUM_OVERFLOW')}return sum;
};
const signature=r=>JSON.stringify([r.date,r.amount,r.type,r.name.normalize('NFKC').toLowerCase().replace(/\s/g,'')]);
function duplicates(s){
 const m=new Map();
 for(const r of [...s.records,...s.trash]){
  const k=signature(r);m.set(k,(m.get(k)||0)+1);
 }
 return new Set([...m].filter(([,n])=>n>1).map(([k])=>k));
}
function validate(obj,checkRoundtrip=true){
 check(object(obj)&&Array.isArray(obj.records)&&(!own(obj,'schema')||obj.schema===schema),'WRONG_FORMAT');
 let x;
 try{x=validateBackup(obj)}catch{issue('LEGACY_INVALID')}
 check(x.records.length+x.trash.length<=100_000&&x.logs.length<=100_000,'STRUCTURE_LIMIT');
 const known=new Set();
 for(const [group,rows] of [['ACTIVE',x.records],['TRASH',x.trash]])for(const r of rows){
  check(minute(r.date),'BAD_TRANSACTION_DATE');
  check(id(r.id),'BAD_ID');
  check(!known.has(r.id),'ID_OVERLAP');known.add(r.id);
  if(group==='TRASH')check(safe(r.deleted)&&r.deleted>=0&&r.deleted<=8.64e15,'BAD_DELETION_DATE');
 }
 check(Object.keys(x.legacy).every(month),'BAD_LEGACY_MONTH');
 check(typeof x.balance==='boolean','BAD_BALANCE_FLAG');
 check(typeof x.legacyUntil==='string'&&(x.legacyUntil===''||month(x.legacyUntil)||day(x.legacyUntil)||minute(x.legacyUntil)),'BAD_LEGACY_CUTOFF');
 check(x.anchor==null||minute(x.anchor.date),'BAD_ANCHOR_DATE');
 check(x.logs.every(l=>logTime(l.at)&&l.ids.every(id)&&new Set(l.ids).size===l.ids.length),'BAD_LOG');
 const totals=summary(x);
 if(checkRoundtrip){
  const restored=copy(obj);
  check(eq(obj,restored)&&eq(x,validateBackup(restored)),'ROUNDTRIP');
 }
 return {raw:obj,x,totals};
}
function summary(x){
 const total=boundedSum(x.records.filter(r=>r.type==='sale').map(r=>r.amount));
 const old=legacyInfo(x);check(old.total===total,'COUNTS_MISMATCH');
 const opening=x.opening??null;
 const after=x.anchor==null?null:boundedSum(x.records.filter(r=>r.date>x.anchor.date).map(r=>r.amount));
 const balance=after===null?null:boundedSum([after],x.anchor.amount);
 const legacyTotal=boundedSum(Object.values(x.legacy));
 // Bound the v1.9.2 cash-flow chart as well (gross signs cannot cancel unsafe intermediate sums).
 boundedSum(x.records.filter(r=>r.amount>0).map(r=>r.amount));
 boundedSum(x.records.filter(r=>r.amount<0).map(r=>r.amount),-legacyTotal);
 return {count:old.count,sales:old.sales,total,trash:x.trash.length,logs:x.logs.length,
  legacyMonths:Object.keys(x.legacy).length,legacyTotal,opening,anchorAmount:x.anchor?.amount??null,balance,nonSales:old.count-old.sales};
}
const read=s=>validate(strictJSON(s));
function empty(v){
 const x=v.x;
 return !x.records.length&&!x.trash.length&&!x.logs.length&&!Object.keys(x.legacy).length&&
  x.anchor==null&&x.opening==null&&!x.balance&&!x.legacyUntil&&!Object.keys(x).some(k=>k!=='schema'&&!fields.includes(k));
}
// Transport only, NOT a write API. These two functions intentionally carry full old data.
function toMigration(legacyJSON){
 const v=read(legacyJSON);
 const legacy=JSON.stringify(v.raw);bytes(legacy);
 return JSON.stringify({format:envelope,sourceSchema:schema,legacy:v.raw});
}
function toLegacy(migrationJSON){
 const wrap=strictJSON(migrationJSON,MAX_BYTES+2048);
 check(object(wrap)&&wrap.format===envelope&&wrap.sourceSchema===schema&&Object.keys(wrap).sort().join(',')==='format,legacy,sourceSchema','WRONG_ENVELOPE');
 const raw=JSON.stringify(wrap.legacy);return JSON.stringify(read(raw).raw);
}
const cleanSummary=(s,state,problem=null)=>({role:s,state,totals:null,issues:problem?[problem]:[]});
function roleSource(s,raw){
 if(raw===null)return {pub:cleanSummary(s,'MISSING')};
 try{
  const v=read(raw);
  const state=empty(v)?'EMPTY':v.totals.sales===0?'NO_SALES':'NONEMPTY';
  const issues=duplicates(v.x).size?['DISTINCT_IDS_SAME_CONTENT']:[];
  return {v,pub:{...cleanSummary(s,state),totals:v.totals,issues}};
 }catch(e){return {pub:cleanSummary(s,'INVALID',error(e))}}
}
const error=e=>e instanceof LabError?e.code:'CHECK_FAILED';
function indexed(x){return new Map([...x.records.map(r=>[r.id,['ACTIVE',r]]),...x.trash.map(r=>[r.id,['TRASH',r]])])}
function pair(a,b){
 const diff={}, count=(k,n=1)=>{diff[k]=(diff[k]||0)+n};
 const A=indexed(a.x),B=indexed(b.x);
 const content=new Map([...A].map(([k,[,r]])=>[signature(r),k]));
 const slots=new Set([...A.values()].map(([,r])=>JSON.stringify([r.date,r.amount,r.type])));
 for(const k of new Set([...A.keys(),...B.keys()])){
  const l=A.get(k),r=B.get(k);
  if(!l||!r){
   count('ID_ONLY_ONE_SIDE');
   if(!l&&content.has(signature(r[1])))count('DISTINCT_IDS_SAME_CONTENT');
   else if(!l&&slots.has(JSON.stringify([r[1].date,r[1].amount,r[1].type])))count('SAME_SLOT_DIFFERENT_CONTENT');
   continue;
  }
  if(eq(l,r))continue;
  if(l[0]!==r[0])count('ACTIVE_TRASH_DIFFERENCE');
  else {
   if(l[1].amount!==r[1].amount)count('SAME_ID_AMOUNT');
   if(!eq({...l[1],amount:0},{...r[1],amount:0}))count('SAME_ID_OTHER_FIELDS');
  }
 }
 for(const k of fields.filter(k=>!['records','trash'].includes(k)))if(!eq(a.x[k],b.x[k]))count({logs:'LOGS',legacy:'LEGACY',legacyUntil:'LEGACY_CUTOFF',balance:'BALANCE_FLAG',anchor:'ANCHOR',opening:'OPENING'}[k]);
 for(const k of new Set([...Object.keys(a.x),...Object.keys(b.x)]))if(k!=='schema'&&!fields.includes(k)&&!eq(a.x[k],b.x[k]))count('UNKNOWN_FIELDS');
 if(!eq(a.raw,b.raw)&&eq(a.x,b.x))count('OPTIONAL_PRESENCE');
 if(a.raw.schema!==b.raw.schema&&!diff.OPTIONAL_PRESENCE)count('OPTIONAL_PRESENCE');
 for(const k of ['records','trash'])if(a.x[k].length===b.x[k].length&&a.x[k].every(r=>B.has(r.id)&&eq(A.get(r.id),B.get(r.id)))&&!eq(a.x[k],b.x[k]))count('ROW_ORDER');
 return diff;
}
const risky=new Set(['SAME_ID_AMOUNT','SAME_ID_OTHER_FIELDS','ACTIVE_TRASH_DIFFERENCE','DISTINCT_IDS_SAME_CONTENT','SAME_SLOT_DIFFERENT_CONTENT','LOGS']);
const keys=(x,ks)=>object(x)&&Object.keys(x).sort().join(',')===ks;
async function verifiedHistory(h,sources,signal){
 check(keys(h,'manifest,pin')&&typeof h.pin==='string'&&/^[a-f0-9]{64}$/.test(h.pin),'HISTORY_NO_TRUST_PIN');
 const raw=h.manifest;bytes(raw,TOTAL_BYTES);
 check(globalThis.crypto?.subtle,'NO_LOCAL_HASH');
 abort(signal);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(raw))),b=>b.toString(16).padStart(2,'0')).join('');
 check(hash===h.pin,'HISTORY_HASH_MISMATCH');
 const m=strictJSON(raw,TOTAL_BYTES);
 check(keys(m,'format,heads,nodes')&&m.format==='meru-lab-history-1'&&keys(m.heads,'PC,iPad,iPhone')&&
  Array.isArray(m.nodes)&&m.nodes.length>0&&m.nodes.length<=MAX_NODES,'HISTORY_FORMAT');
 const nodes=[];
 for(const n of m.nodes){
  if(nodes.length%16===0){await tick();abort(signal)}
  check(keys(n,'backup,id,parents')&&id(n.id)&&Array.isArray(n.parents)&&n.parents.length<=3&&n.parents.every(id)&&new Set(n.parents).size===n.parents.length,'HISTORY_FORMAT');
  const v=read(n.backup);check(v.totals.sales>0,'HISTORY_NO_SALES');
  nodes.push({id:n.id,parents:n.parents,v});
 }
 let graph;
 try{graph=MeruSyncCore.graph(nodes)}catch{issue('HISTORY_GRAPH')}
 const hd=ROLES.map((r,i)=>{
  if(!sources[i].v||sources[i].pub.state==='EMPTY'){
   check(m.heads[r]===null,'HISTORY_SOURCE_MISMATCH');return null;
  }
  const n=graph.map.get(m.heads[r]);
  check(n&&eq(n.v.raw,sources[i].v.raw),'HISTORY_SOURCE_MISMATCH');return n.id;
 });
 check(hd.filter(Boolean).length>=2,'HISTORY_TOO_FEW_COPIES');
 const unique=[...new Set(hd.filter(Boolean))];
 // An unaccounted graph head can contain changes not in these three inputs.
 check(graph.heads.every(n=>unique.includes(n.id)),'HISTORY_UNBOUND_HEAD');
 const isOlder=n=>unique.some(x=>x!==n.id&&graph.ancestors(x).has(n.id));
 const maximal=unique.filter(n=>!isOlder(graph.map.get(n)));
 let base;
 try{
  // For one latest head use the deepest observed ancestor checkpoint (if any).
  // For true branches only compare the maximal heads, never treating an old as another edit.
  const commonSet=maximal.length===1?unique:maximal;
  base=graph.common(commonSet);
 }catch{issue('HISTORY_NO_UNIQUE_COMMON')}
 return {base,heads:hd.map(i=>i?graph.map.get(i):null),isOlder,isAncestor:(a,b)=>graph.ancestors(b.id).has(a.id)};
}
function orderRows(rows,branches){
 const by=new Map(rows.map(r=>[r.id,r])), graph=new Map(),degree=new Map();
 for(const k of by.keys()){graph.set(k,new Set());degree.set(k,0)}
 for(const branch of branches){
  let prev=null;
  for(const r of branch){
   if(!by.has(r.id))continue;
   if(prev!==null&&!graph.get(prev).has(r.id)){
    graph.get(prev).add(r.id);degree.set(r.id,degree.get(r.id)+1);
   }
   prev=r.id;
  }
 }
 const queue=[...degree.keys()].filter(k=>degree.get(k)===0);
 for(let i=0;i<queue.length;i++)for(const child of graph.get(queue[i])){
  degree.set(child,degree.get(child)-1);if(degree.get(child)===0)queue.push(child);
 }
 check(queue.length===rows.length,'MERGE_ORDER_CONFLICT');
 return queue.map(k=>by.get(k));
}
function planMerge(base,headNodes){
 const b=base.v.raw, heads=headNodes.map(n=>n.v.raw);
 const uniq=xs=>[...new Map(xs.map(x=>[stable(x),x])).values()];
 const branches=uniq(heads);
 const baseX=base.v.x,bm=indexed(baseX),maps=headNodes.map(n=>indexed(n.v.x));
 function choose(before,alternatives,reason){const a=uniq(alternatives.filter(x=>!eq(x,before)));check(a.length<=1,reason);return a.length===1?a[0]:before}
 for(const m of maps)for(const key of bm.keys())check(m.has(key),'MERGE_ROW_REMOVED');
 if(branches.length===1)return validate(branches[0]);
 const out=new Map(Object.entries(b));
 for(const k of new Set([...Object.keys(b),...heads.flatMap(Object.keys)])){
  if(k==='records'||k==='trash')continue;
  const get=(v)=>own(v,k)?v[k]:undefined;
  const v=choose(get(b),heads.map(get),k==='logs'?'MERGE_LOG_CONFLICT':'MERGE_FIELD_CONFLICT');
  if(v===undefined)out.delete(k);else out.set(k,v);
 }
 const rows={records:[],trash:[]};let hashChanged=false;
 for(const key of new Set([...bm.keys(),...maps.flatMap(v=>[...v.keys()])])){
  const prior=bm.get(key);
  const branch=maps.map(m=>m.get(key));
  const v=choose(prior,branch,'MERGE_ROW_CONFLICT');
  if(!v){check(!prior,'MERGE_ROW_REMOVED');continue;}
  if(!eq(v,prior))hashChanged=true;
  rows[v[0]==='ACTIVE'?'records':'trash'].push(v[1]);
 }
 for(const k of ['records','trash']){
  rows[k]=orderRows(rows[k],headNodes.map(n=>n.v.x[k]));
  // A missing optional trash key is preserved if there are no rows and it was absent from every input.
  if(k==='records'||rows[k].length||own(b,k)||heads.some(x=>own(x,k)))out.set(k,rows[k]);
 }
 // Do not silently substitute optional-field presence when branches disagreed.
 for(const k of ['trash'])if(!rows[k].length) {
  const modes=uniq([b,...heads].map(x=>own(x,k)));
  if(modes.length>1){const presence=choose(own(b,k),heads.map(x=>own(x,k)),'MERGE_FIELD_CONFLICT');if(!presence)out.delete(k)}
 }
 const v=read(JSON.stringify(Object.fromEntries(out)));
 check(v.totals.sales>0,'MERGE_NO_SALES');
 check(!duplicates(v.x).size,'MERGE_DUPLICATE_CONTENT');
 const slots=new Map();
 for(const r of [...v.x.records,...v.x.trash]){
  const key=JSON.stringify([r.date,r.amount,r.type]);
  if(hashChanged&&slots.has(key)&&(!eq(indexedBaseRow(bm,r),r)||!eq(indexedBaseRow(bm,slots.get(key)),slots.get(key))))issue('MERGE_AMBIGUOUS_SLOT');
  slots.set(key,r);
 }
 return v;
}
const indexedBaseRow=(bm,r)=>bm.get(r.id)?.[1];
const result=(status,sources=[],pairs=[],issues=[],history='NOT_CHECKED',proposal=null)=>({status,copies:sources.map(x=>x.pub),pairs,issues,history,proposal,writeAllowed:false});
async function run(copies,options={},draft=false){
 let sources=[], pairs=[];
 try{
  check(object(options),'BAD_OPTIONS');
  const {history=null,signal}=options;
  abort(signal);
  check(keys(copies,'PC,iPad,iPhone'),'REQUIRE_THREE_ROLES');
  const pinned=history===null?null:keys(history,'manifest,pin')?{manifest:history.manifest,pin:history.pin}:{};
  const snapshots=ROLES.map(r=>copies[r]);
  for(const [i,r] of ROLES.entries()){await tick();abort(signal);sources.push(roleSource(r,snapshots[i]))}
  const any=s=>sources.some(x=>x.pub.state===s);
  if(any('INVALID'))return result('HOLD_INVALID',sources);
  const ready=sources.map((x,i)=>({x,i})).filter(({x})=>x.pub.state==='NONEMPTY'||x.pub.state==='NO_SALES');
  for(let i=0;i<ready.length;i++)for(let j=i+1;j<ready.length;j++){
   const l=ready[i].x,r=ready[j].x;
   pairs.push({left:l.pub.role,right:r.pub.role,equal:eq(l.v.raw,r.v.raw),reasons:pair(l.v,r.v)});
  }
  if(!ready.length)return result('HOLD_NO_DATA',sources,pairs);
  if(any('NO_SALES'))return result('HOLD_NO_SALES',sources,pairs);
  if(sources.some(x=>x.pub.issues.length))return result('HOLD_CONFLICT',sources,pairs,['DISTINCT_IDS_SAME_CONTENT']);
  if(pairs.every(p=>p.equal))return result(ready.length===3?'MATCH':'HOLD_EMPTY_OR_MISSING',sources,pairs);
  const conflict=pairs.some(p=>Object.keys(p.reasons).some(k=>risky.has(k)));
  if(!pinned)return result(conflict?'HOLD_CONFLICT':'HOLD_DIFFERENT',sources,pairs,['NO_VERIFIED_COMMON_ANCESTOR']);
  let proof;
  try{proof=await verifiedHistory(pinned,sources,signal)}catch(e){
   if(error(e)==='INTERRUPTED')throw e;
   return result(conflict?'HOLD_CONFLICT':'HOLD_DIFFERENT',sources,pairs,[error(e)],'REJECTED');
  }
  await tick();abort(signal);
  const older=proof.heads.flatMap((n,i)=>n&&proof.isOlder(n)?[ROLES[i]]:[]);
  try{
   // A copy proven to be an ancestor of an input head is not a second concurrent edit.
   const current=proof.heads.filter(n=>n&&!proof.isOlder(n));
   for(const n of current){
    const latest=indexed(n.v.x);
    for(const old of proof.heads)if(old&&old.id!==n.id&&proof.isAncestor(old,n)){
     for(const oldId of indexed(old.v.x).keys())check(latest.has(oldId),'MERGE_ROW_REMOVED');
    }
   }
   const v=planMerge(proof.base,current);
   const exists=current.some(n=>eq(v.raw,n.v.raw));
   const migrationJSON=toMigration(JSON.stringify(v.raw));
   check(eq(JSON.parse(toLegacy(migrationJSON)),v.raw),'ROUNDTRIP');
   abort(signal);
   if(draft)return {reviewOnly:true,migrationJSON};
   const before=indexed(proof.base.v.x),after=indexed(v.x);
   let added=0,changed=0,movedToTrash=0,restored=0;
   for(const [key,value] of after){
    const old=before.get(key);
    if(!old)added++;
    else if(!eq(old,value)){changed++;if(old[0]!==value[0])value[0]==='TRASH'?movedToTrash++:restored++}
   }
   return result('REVIEW_PROPOSAL',sources,pairs,[],'VERIFIED',{
    kind:exists?'REVIEW_EXISTING_COPY':'REVIEW_MERGE',olderRoles:older,totals:v.totals,
    changes:{added,changed,movedToTrash,restored},differentSections:Object.keys(pair(proof.base.v,v))
   });
  }catch(e){if(error(e)==='INTERRUPTED')throw e;return result('HOLD_CONFLICT',sources,pairs,[error(e)],'VERIFIED')}
 }catch(e){
  if(error(e)==='INTERRUPTED')return result('INTERRUPTED');
  return result('HOLD_INVALID',sources,pairs,[error(e)]);
 }
}

// Safe report interface: counts, status and reason codes only.
function analyze(copies,options){return run(copies,options,false)}
// Explicit review-only materialization, separate from the report. Never log/display JSON.
async function createProposalDraft(copies,options){
 const out=await run(copies,options,true);
 if(!own(out,'migrationJSON'))issue(out.status);
 return out;
}

const states33={MISSING:'未選択',INVALID:'形式を確認',EMPTY:'空の控え',NO_SALES:'販売なし',NONEMPTY:'読込済み'};
const notes33={HOLD_INVALID:'読めない控えがあります。通常のバックアップJSONを確認してください。',HOLD_NO_DATA:'移行元を確認できません。データが見えるホーム画面版から書き出してください。',HOLD_NO_SALES:'販売０件の控えがあります。残高や支出を残して保留します。',HOLD_EMPTY_OR_MISSING:'３台分が揃っていません。空の控えでは上書きしません。',HOLD_DIFFERENT:'内容が異なります。合計や日時だけでは正本を決められません。',HOLD_CONFLICT:'明細・履歴の違い、または重複の可能性があります。各端末の原本を残してください。'};
const reasons33={ID_ONLY_ONE_SIDE:'片方だけのID',ACTIVE_TRASH_DIFFERENCE:'ごみ箱との違い',SAME_ID_AMOUNT:'金額',SAME_ID_OTHER_FIELDS:'商品名・日時など',DISTINCT_IDS_SAME_CONTENT:'別IDで同内容',SAME_SLOT_DIFFERENT_CONTENT:'同時刻の同額明細',LOGS:'取込履歴',LEGACY:'過去集計',LEGACY_CUTOFF:'集計区切り',BALANCE_FLAG:'残高表示',ANCHOR:'基準残高',OPENING:'期首',UNKNOWN_FIELDS:'追加項目',OPTIONAL_PRESENCE:'項目の有無',ROW_ORDER:'並び順'};
function fixture33(){
 const a=JSON.stringify({schema,records:[{id:'demo1',date:'2026-06-01T12:30',name:'架空の本',amount:2400,type:'sale'},{id:'demo2',date:'2026-06-02T12:30',name:'架空のトレー',amount:1800,type:'sale'}],trash:[],legacy:{},legacyUntil:'',balance:false,logs:[]});
 return {PC:a,iPhone:a.replace('架空の本','別の本'),iPad:a}
}
async function test33(){
 const a=fixture33(),same={...a,iPhone:a.PC},r=await analyze(a);
 if(r.status!=='HOLD_CONFLICT'||r.writeAllowed||JSON.stringify(r).includes('架空の本')||(await analyze(same)).status!=='MATCH'||(await analyze({...a,iPhone:'{"records":[]}'})).status!=='HOLD_EMPTY_OR_MISSING'||!eq(JSON.parse(toLegacy(toMigration(a.PC))),JSON.parse(a.PC)))throw Error()
}
async function text33(f){
 if(!f||!f.size||f.size>MAX_BYTES||!/[.]json$/i.test(f.name))throw Error();
 return new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
}
function single33(raw){
 const v=roleSource('PC',raw);
 if(v.pub.state!=='NONEMPTY'||v.pub.issues.length||!eq(JSON.parse(toLegacy(toMigration(raw))),v.v.raw))throw Error();
 return v.v.raw
}
function compare33(v,compare,valid){
 const pick=el('input'),note=el('p','','muted'),panel=el('details');
 pick.type='file';pick.accept='.json';pick.id='meruOne33';pick.hidden=true;note.setAttribute('role','status');
 const choose=button('通常JSONと照合',()=>pick.click());
 panel.append(el('summary','手元の控えと比較'),el('p','販売日時・商品名・金額と重複数だけを比較します。JSONは送信しません。','muted'),choose,pick,note);
 pick.onchange=async()=>{
  const f=pick.files[0];pick.value='';if(!f)return;
  choose.disabled=true;note.textContent='照合中…';
  try{
   const x=single33(await text33(f));if(!panel.isConnected||!valid())throw Error();
   const d=compare(v,x);note.textContent=d.plus||d.minus?'違いあり · 控えだけ '+d.plus+'件 ／ 共有側だけ '+d.minus+'件。変更は両側に数えます。':'販売３項目が全件一致 · '+v.sales+'件。残高・削除履歴は比較対象外です。'
  }catch{note.textContent='照合保留。通常JSONの形式、空の控え、重複、接続状態を確認してください。'}
  finally{choose.disabled=false}
 };
 return panel
}
function dialog33(){
 if(document.querySelector('dialog[open]'))return;
 const dlg=el('dialog'),fields=el('div'),out=el('div'),msg=el('p','手元にある控えを選んでください。１本でも集計を確認できます。','muted');
 dlg.id='meru33';dlg.setAttribute('aria-label','MERU STATS 控えの比較');msg.setAttribute('role','status');
 let epoch=0,ac,expiry;const files={},controls=[];
 function cancel(){epoch++;ac?.abort();clearTimeout(expiry);out.replaceChildren();controls.forEach(b=>b.disabled=false)}
 function reset(){cancel();for(const k of ROLES){delete files[k];$('role33'+k).textContent='未選択'}msg.textContent='選択を解除しました。'}
 function close(){cancel();for(const k of ROLES)delete files[k];document.removeEventListener('visibilitychange',hide);window.removeEventListener('pagehide',close);dlg.close();dlg.remove()}
 function hide(){if(document.hidden)close()}
 function arm(){clearTimeout(expiry);expiry=setTimeout(close,120000)}
 for(const k of ROLES){
  const f=el('input'),label=el('small','未選択','muted'),choose=button(k+' のJSON',()=>f.click());
  label.id='role33'+k;f.type='file';f.accept='.json';f.hidden=true;f.id='file33'+k;
  f.onchange=()=>{
   const chosen=f.files[0];f.value='';if(!chosen)return;
   cancel();arm();files[k]=chosen;label.textContent='選択済み';msg.textContent=Object.keys(files).length+'本を選択。各端末から別々に書き出した控えを使ってください。'
  };
  fields.append(actions(choose,label),f);controls.push(choose)
 }
 async function run33(demo){
  if(demo)reset();cancel();arm();
  const n=epoch;ac=new AbortController();const signal=ac.signal;
  controls.forEach(b=>b.disabled=true);msg.textContent='旧形式との互換性を確認中…';
  try{
   const raw=demo?fixture33():{};
   if(!demo)for(const k of ROLES){raw[k]=files[k]?await text33(files[k]):null;if(signal.aborted)return}
   const r=await analyze(raw,{signal});
   if(signal.aborted||n!==epoch||!dlg.open||document.hidden)return;
   if(r.writeAllowed!==false||r.status==='INTERRUPTED')throw Error();
   for(const c of r.copies)if(c.totals&&!eq(JSON.parse(toLegacy(toMigration(raw[c.role]))),JSON.parse(raw[c.role])))throw Error();
   const match=r.status==='MATCH';
   msg.className=match?'pt-ok':'muted';
   msg.textContent=(demo?'架空例 · 同額で商品名が違うため保留。':match?'３本の全項目が一致。端末の出所や最新性は未確認です。':notes33[r.status]||'比較保留。')+' 保存・移行はしていません。';
   for(const c of r.copies){
    const card=el('div',undefined,'record'),t=c.totals;
    card.append(el('strong',c.role+' · '+states33[c.state]));
    const yen=v=>v===null?'不明':'¥'+v.toLocaleString('ja-JP');
    if(t)card.append(el('p','販売 '+t.sales+'件 ／ 手取り '+yen(t.total)),el('small','全明細 '+t.count+'件 · ごみ箱 '+t.trash+'件 · 取込履歴 '+t.logs+'件 ／ 計算残高 '+yen(t.balance)));
    out.append(card)
   }
   for(const x of r.pairs)out.append(el('p',x.left+' ／ '+x.right+'　'+(x.equal?'一致':Object.entries(x.reasons).map(([k,v])=>(reasons33[k]||'その他')+' '+v).join('、')||'内容違い')));
   msg.scrollIntoView({block:'nearest'})
  }catch{if(n===epoch)msg.textContent='確認を保留しました。８MiB以内の通常JSONを選び直してください。'}
  finally{if(n===epoch)controls.forEach(b=>b.disabled=false)}
 }
 const run=button('選んだ控えを比較',()=>run33(false),'primary'),demo=button('架空データで試す',()=>run33(true));
 controls.push(run,demo);
 dlg.append(el('small','MERU STATS　／　v3.3'),el('h2','控えの比較'),el('p','元アプリの「管理」で書き出した通常JSON専用です。比較はこの端末内だけで行い、送信・復元しません。画面を離れるか操作から２分で閉じます。','muted'),actions(button('閉じる',close),demo),fields,actions(run,button('選択を解除',reset)),msg,out);
 document.body.append(dlg);dlg.oncancel=e=>{e.preventDefault();close()};document.addEventListener('visibilitychange',hide);window.addEventListener('pagehide',close);dlg.showModal();arm()
}
return {test33,dialog33,compare33,single33};
})();
