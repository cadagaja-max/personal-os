'use strict';
// Append-only cloud settings. No tokens or GitHub history in cloud snapshots.
const DC=(()=>{
 const META='personal-os:sync:v1', SAFE='personal-os:safety:v1:', LIMIT=8*1024*1024;
 let pendingMerge=null;
 let meta={}, generations=[], backups=[], msg='初回は同期先を確認してください', delayed=0, running=false, blocked=false;
 try{meta=JSON.parse(localStorage.getItem(META)||'{}')||{}}catch{blocked=true;msg='同期情報を読み込めません。JSONを退避してください。'}
 const saved=()=>localStorage.getItem(KEY);
 let observed=null;try{observed=saved()}catch{blocked=true;msg='端末保存を読み込めません。同期停止'}
 const same=(a,b)=>JSON.stringify(validate(a))===JSON.stringify(validate(b));

 // Three-way merge against the last confirmed common cloud revision. Never infer from timestamps alone.
 const content=x=>{const {revision,updated,...v}=validate(x);return v};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const sameContent=(a,b)=>eq(content(a),content(b));
 function mergeSettings(base,local,remote,choices={}){
   const b=content(base),l=content(local),r=content(remote), conflicts=[];const schema=Math.max(b.formatVersion,l.formatVersion,r.formatVersion);if(schema>=3)for(const v of [b,l,r])v.actions=v.actions.map(a=>({...a,icon:a.icon||''}));
   function conflict(path,label,b,l,r){const key=JSON.stringify(path);const choice=choices[key];conflicts.push({key,label,base:b,local:l,remote:r,choice:choice==='local'||choice==='remote'?choice:''});return choice==='remote'?r:l}
   function pick(path,label,b,l,r){if(eq(l,r))return l;if(eq(l,b))return r;if(eq(r,b))return l;return conflict(path,label,b,l,r)}
   const labels={favorite:'お気に入り',name:'名称',category:'カテゴリー',version:'版番号',url:'起動URL',repo:'GitHub',symbol:'アイコン文字',color:'カラー',status:'状態',memo:'メモ',history:'変更履歴',icon:'画像アイコン',priority:'優先度',folder:'フォルダ',appId:'対象アプリ'};
   function latest(a,b){if(!a)return b;if(!b)return a;const x=Date.parse(a),y=Date.parse(b);return Number.isFinite(x)&&Number.isFinite(y)?(x>=y?a:b):null}
   function records(group,title){
     const maps=[b[group],l[group],r[group]].map(rows=>{const m=new Map();for(const a of rows){if(!a.id||m.has(a.id))throw Error(title+'のID重複。自動統合を停止しました');m.set(a.id,a)}return m});
     const [bm,lm,rm]=maps, ids=[...new Set([...bm.keys(),...lm.keys(),...rm.keys()])], result=new Map();
     for(const id of ids){const a=bm.get(id),x=lm.get(id),y=rm.get(id),label=title+' / '+(x?.name||y?.name||a?.name||id);let v;
       if(!a||!x||!y){v=pick([group,id],label+'（登録・削除）',a,x,y)}
       else{v={id};for(const k of Object.keys(a)){if(k==='id')continue;let chosen;if(group==='apps'&&['updated','lastUsed'].includes(k)&&!eq(x[k],a[k])&&!eq(y[k],a[k])){const newest=latest(x[k],y[k]);chosen=newest===null?pick([group,id,k],label+' / '+k,a[k],x[k],y[k]):newest}else chosen=pick([group,id,k],label+' / '+(labels[k]||k),a[k],x[k],y[k]);v[k]=chosen}}
       if(v!==undefined)result.set(id,v)
     }
     // Existing common rows: only conflicting reorder needs a choice. Independent new rows are retained.
     const common=new Set([...bm.keys()].filter(id=>lm.has(id)&&rm.has(id)&&result.has(id)));
     const order=m=>[...m.keys()].filter(id=>common.has(id));
     const bo=order(bm),lo=order(lm),ro=order(rm);
     const chosen=pick(['order',group],title+' / 表示順',bo,lo,ro);
     // Preserve order from the side whose relative ordering won; append other newly registered rows.
     const preferred=eq(chosen,ro)&&!eq(chosen,lo)?rm:lm, other=preferred===lm?rm:lm;
     let ordered=[...preferred.keys(),...other.keys(),...bm.keys()].filter((id,i,arr)=>result.has(id)&&arr.indexOf(id)===i);
     let j=0;ordered=ordered.map(id=>common.has(id)?chosen[j++]:id);
     return ordered.map(id=>result.get(id));
   }
   const merged={formatVersion:schema,revision:local.revision,updated:local.updated,apps:records('apps','アプリ'),categories:pick(['categories'],'カテゴリー一覧',b.categories,l.categories,r.categories),ideas:records('ideas','アイディア'),theme:pick(['theme'],'テーマ',b.theme,l.theme,r.theme),files:records('files','ファイル参照'),actions:records('actions','ACTION'),plans:records('plans','企画')};
   // A category deleted concurrently with assignment must not silently orphan the app.
   const allowed=new Set(merged.categories);if(merged.apps.some(a=>!allowed.has(a.category)&& (b.categories.includes(a.category)||l.categories.includes(a.category)||r.categories.includes(a.category)))){
     if(!conflicts.some(c=>!c.choice))throw Error('カテゴリー削除とアプリ分類が競合しています。両方のJSONを保存して手動確認してください');
   }
   const normalized=validate(merged);const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;if(!eq(canonical(normalized),canonical(merged)))throw Error('統合後の設定形式に異常があります');
   return {merged:normalized,conflicts};
 }
 const aligned=()=>meta.system===system;
 const rev=f=>f?.appProperties?.rev||'';
 const status=t=>{msg=t;driveStatus=t};
 function saveMeta(next){localStorage.setItem(META,JSON.stringify(next));meta=next}
 function anchor(r){guard();if(saved()===null){localStorage.setItem(KEY,JSON.stringify(state));noteSaved()}saveMeta({...meta,enabled:aligned()&&!!meta.enabled,system,rev:r,last:now()});baseHead=r}
 function guard(){if(storageWarning||blocked)throw Error('端末保存に問題があります。JSON退避後に再起動してください');if(saved()!==observed){blocked=true;throw Error('別タブで端末設定が変更されました。JSON退避後に再起動してください')}}
 function noteSaved(){observed=saved()}
 function beforeWrite(){guard()}
 function storageFailure(){blocked=true;status('端末保存不可・同期停止')}
 function safety(s){const raw=JSON.stringify(s);if(new Blob([raw]).size>LIMIT)throw Error('設定が8MBを超えています');const k=SAFE+s.revision;if(localStorage.getItem(k)===null)localStorage.setItem(k,raw);else if(!same(JSON.parse(localStorage.getItem(k)),s))throw Error('退避先の世代IDが重複しています');return k}
 function stable(){return !document.hidden&&!$('dialog').open&&!['UPDATE','RELEASE'].includes(page)&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)}
 // Append-only DAG: old snapshots have parentRev only; merge snapshots add mergeParentRev.
 // Each property contains one revision ID (within Drive's per-property size limit).
 const idOK=r=>typeof r==='string'&&/^[\w-]{1,100}$/.test(r)&&r!=='initial';
 const headIDs=g=>g.heads.map(rev).sort();
 function buildGraph(rows){
   const ids=new Map(),parents=new Map(),children=new Map();
   for(const f of rows){const r=rev(f),p=f.appProperties?.parentRev,m=f.appProperties?.mergeParentRev;
     if(!idOK(r)||ids.has(r)||!(p==='initial'||idOK(p))||(m!==undefined&&(!idOK(m)||p==='initial'||p===m)))throw Error('設定世代の識別情報に異常があります。上書きしません');
     ids.set(r,f);parents.set(r,p==='initial'?[]:m===undefined?[p]:[p,m]);children.set(r,[]);
   }
   const degree=new Map();for(const [r,ps] of parents){degree.set(r,ps.length);for(const p of ps){if(!ids.has(p))throw Error('設定の親世代が見つかりません。同期を停止します');children.get(p).push(r)}}
   const q=[...ids.keys()].filter(r=>degree.get(r)===0);for(let i=0;i<q.length;i++)for(const c of children.get(q[i])){degree.set(c,degree.get(c)-1);if(degree.get(c)===0)q.push(c)}
   if(q.length!==ids.size)throw Error('設定世代に循環があります');
   return {ids,parents,children,heads:[...ids.keys()].filter(r=>!children.get(r).length).sort().map(r=>ids.get(r))};
 }
 function ancestors(g,r){const seen=new Set(),q=[r];while(q.length){const x=q.pop();if(seen.has(x))continue;seen.add(x);q.push(...g.parents.get(x))}return seen}
 function commonBase(g,a,b){const x=ancestors(g,a),y=ancestors(g,b),common=new Set([...x].filter(r=>y.has(r)));const maximal=[...common].filter(r=>!g.children.get(r).some(c=>common.has(c)));return maximal.length===1?maximal[0]:null}
 async function graphInfo(){generations=await snapshots();return buildGraph(generations)}
 async function graph(){const g=await graphInfo();if(g.heads.length>1)throw Error('同期競合：複数の世代があります。「同期する」で統合してください。元の世代は保持します');return g.heads[0]||null}
 async function read(f){const x=await getSnap(f);if(x.revision!==rev(f))throw Error('クラウド設定の版情報が不一致');return x}
 function session(){return {token,system,revision:state.revision,raw:JSON.stringify(state)}}
 function unchanged(s,auto=false){guard();if(s.token!==token||s.system!==system||s.revision!==state.revision||s.raw!==JSON.stringify(state)||!connected()||(auto&&!stable()))throw Error('処理中に設定・認証・画面が変化しました。再確認してください')}
 function apply(x,s,auto=false){legacyGuard();unchanged(s,auto);safety(state);const raw=JSON.stringify(x);localStorage.setItem(KEY,raw);observed=raw;state=x;backups=[];anchor(x.revision);applyTheme()}
 async function append(x,parent,s,auto=false,expectedHeads=null){legacyGuard();
   unchanged(s,auto);if(new Blob([JSON.stringify(x)]).size>LIMIT)throw Error('設定が8MBを超えています');
   const ps=Array.isArray(parent)?parent:parent?[parent]:[], expected=expectedHeads||ps.slice().sort();
   if(ps.length>2||new Set(ps).size!==ps.length)throw Error('親世代が不正です');
   const g=await graphInfo();unchanged(s,auto);if(!eq(headIDs(g),expected)||ps.some(p=>!expected.includes(p))||g.ids.has(x.revision))throw Error('他端末の更新を検出。再確認してください');
   const props={posKind:'snapshot',rev:x.revision,parentRev:ps[0]||'initial'};if(ps.length===2)props.mergeParentRev=ps[1];
   const r=await upload(system,'settings-'+x.revision+'.json',new Blob([JSON.stringify(x)],{type:'application/json'}),props);
   const back=await read({id:r.id,appProperties:{rev:x.revision}});if(!same(back,x))throw Error('保存内容が一致しません');
   const latest=await graphInfo();unchanged(s,auto);
   const want=[...expected.filter(p=>!ps.includes(p)),x.revision].sort(),f=latest.ids.get(x.revision);
   if(!f||f.id!==r.id||!eq(latest.parents.get(x.revision),ps)||!eq(headIDs(latest),want))throw Error('保存中に別端末の更新を検出。元の世代を保持し、再確認します');
   return latest;
 }
 async function forkPlan(g,s,auto=false,choices={}){
   const [a,b]=g.heads.map(rev),l=await read(g.ids.get(a)),r=await read(g.ids.get(b));unchanged(s,auto);
   if(sameContent(l,r))return {parents:[a,b],baseRev:'',merged:l,conflicts:[]};
   const baseRev=commonBase(g,a,b);if(!baseRev)throw Error('共通の親世代を一意に特定できません。世代JSONを退避し手動確認してください');
   const base=await read(g.ids.get(baseRev));unchanged(s,auto);return {...mergeSettings(base,l,r,choices),parents:[a,b],baseRev};
 }
 async function finishFork(g,plan,s,auto=false){
   unchanged(s,auto);safety(state);
   const localFile=g.ids.get(state.revision);let localSaved=false;
   if(localFile){localSaved=same(state,await read(localFile));unchanged(s,auto);if(!localSaved)throw Error('同じ版IDで内容が異なります。同期停止')}
   const next={...plan.merged,revision:uid(),updated:now()};
   const latest=await append(next,plan.parents,s,auto,headIDs(g));pendingMerge=null;
   if(latest.heads.length===1&&localSaved){apply(next,s,auto);status('同期済み（複数世代を統合）');return}
   status(latest.heads.length>1?'一部の世代を統合済み。残りは「同期する」または次の自動同期で処理します':'Driveの競合世代を統合済み。端末の未同期設定は保持しました。「同期する」で確認してください');
 }
 async function syncFork(g,s,auto=false){
   const plan=await forkPlan(g,s,auto);if(plan.conflicts.length){
     const ids=headIDs(g);if(!pendingMerge||pendingMerge.kind!=='fork'||pendingMerge.localRaw!==s.raw||!eq(pendingMerge.heads,ids)||pendingMerge.system!==system)pendingMerge={kind:'fork',localRaw:s.raw,heads:ids,parents:plan.parents,baseRev:plan.baseRev,system,conflicts:plan.conflicts,choices:{}};
     status('要確認：Driveの複数世代で'+plan.conflicts.length+'項目が競合しています。下の「競合の解決」で選択してください');return;
   }
   await finishFork(g,plan,s,auto);
 }
 async function sync(auto=false,choice=''){legacyGuard();guard();if(!connected()||!driveReady)throw Error('Google認証・フォルダ確認が必要です');if(auto&&(!meta.enabled||!aligned()))throw Error('この同期先で自動同期を有効にしてください');const s=session(),g=await graphInfo();unchanged(s,auto);
 if(g.heads.length>1){if(choice)throw Error('複数世代が競合しています。保存・復元の前に「同期する」を実行してください');await syncFork(g,s,auto);return}
 const h=g.heads[0]||null,r=rev(h);if(!h){if(aligned()&&meta.rev)throw Error('同期済みの世代が見つかりません。再確認してください');if(auto||choice==='pull')throw Error('Driveに設定がありません。初回は手動保存してください');if(!confirm('この端末の設定を最初の世代として保存しますか？'))return;await append(validate(state),'',s);anchor(state.revision);status('同期済み');return}
 const remote=await read(h);unchanged(s,auto);if(state.revision===r){pendingMerge=null;if(!same(state,remote))throw Error('同じ版IDで内容が異なります。同期停止');anchor(r);status('同期済み');return}
 if(choice==='pull'){if(!confirm('Driveの設定でこの端末の設定を置き換えます。現在の設定は端末内の安全退避に保存しますか？'))return;apply(remote,s);pendingMerge=null;status('Driveから復元済み');return}
 if(!aligned()||!meta.rev)throw Error('初回同期先に既存設定があります。別端末は「Drive設定を復元」を選択してください');
 if(g.ids.has(state.revision)&&ancestors(g,r).has(state.revision)){const prior=await read(g.ids.get(state.revision));unchanged(s,auto);if(!same(state,prior))throw Error('同じ版IDで内容が異なります。同期停止');if(choice==='push')throw Error('Driveに新しい設定があります。「同期する」または「Drive設定を復元」を利用してください');apply(remote,s,auto);pendingMerge=null;status('Driveから同期済み');return}
 if(!g.ids.has(meta.rev)||!ancestors(g,r).has(meta.rev))throw Error('同期基準の世代が見つからないか、現在の世代の祖先ではありません。自動同期を停止します');const localDirty=state.revision!==meta.rev, remoteDirty=r!==meta.rev;
 if(localDirty&&remoteDirty){
   const baseFile=generations.find(f=>rev(f)===meta.rev),base=await read(baseFile);unchanged(s,auto);
   const plan=mergeSettings(base,state,remote);if(plan.conflicts.length){
     if(!pendingMerge||pendingMerge.kind==='fork'||pendingMerge.localRaw!==s.raw||pendingMerge.remoteRev!==r||pendingMerge.baseRev!==meta.rev){pendingMerge={localRaw:s.raw,remoteRev:r,baseRev:meta.rev,system,conflicts:plan.conflicts,choices:{}}}
     status('要確認：'+plan.conflicts.length+'項目で変更が競合しています。下の「競合の解決」で選択してください');return
   }
   await finishMerge(plan.merged,remote,s,auto);return
 }
 pendingMerge=null;
 if(remoteDirty){if(choice==='push')throw Error('Driveに新しい設定があります。「同期する」または「Drive設定を復元」を利用してください');apply(remote,s,auto);status('Driveから同期済み');return}
 if(localDirty){if(sameContent(state,remote)){apply(remote,s,auto);status('同期済み（内容一致）');return}if(choice==='push'&&!confirm('新しい設定世代をDriveに保存しますか？'))return;const next=generations.some(f=>rev(f)===state.revision)?{...state,revision:uid(),updated:now()}:validate(state);await append(next,r,s,auto);if(next.revision!==state.revision)apply(next,s,auto);else anchor(state.revision);status('Driveへ同期済み')}
 }
 async function finishMerge(merged,remote,s,auto=false){
   unchanged(s,auto);safety(state);
   if(sameContent(merged,remote)){apply(remote,s,auto)}else{const next={...merged,revision:uid(),updated:now()};await append(next,remote.revision,s,auto);apply(next,s,auto)}
   pendingMerge=null;status('同期済み（変更項目を統合）');
 }
 async function resolveMerge(){legacyGuard();
   const p=pendingMerge;if(!p||p.conflicts.some(c=>!p.choices[c.key]))throw Error('すべての競合項目を選択してください');
   if(p.kind==='fork'){
     const s=session(),g=await graphInfo();unchanged(s);if(p.system!==system||p.localRaw!==s.raw||!eq(p.heads,headIDs(g))){pendingMerge=null;throw Error('設定が変わりました。「同期する」で差分を再確認してください')}
     const plan=await forkPlan(g,s,false,p.choices);if(!eq(plan.parents,p.parents)||plan.baseRev!==p.baseRev||plan.conflicts.some(c=>!c.choice))throw Error('未選択の競合があります');
     if(!confirm('選択した項目を統合します。端末・Driveの旧設定は保持します。実行しますか？'))return;await finishFork(g,plan,s);return;
   }
   const s=session(),h=await graph();unchanged(s);if(p.system!==system||p.localRaw!==s.raw||p.remoteRev!==rev(h)||p.baseRev!==meta.rev){pendingMerge=null;throw Error('設定が変わりました。「同期する」で差分を再確認してください')}
   const remote=await read(h),base=await read(generations.find(f=>rev(f)===p.baseRev));unchanged(s);
   const plan=mergeSettings(base,state,remote,p.choices);if(plan.conflicts.some(c=>!c.choice))throw Error('未選択の競合があります');
   if(!confirm('選択した項目を統合します。端末・Driveの旧設定は保持します。実行しますか？'))return;
   await finishMerge(plan.merged,remote,s)
 }
 function displayValue(v){if(v===undefined)return '（登録なし）';if(typeof v==='boolean')return v?'登録あり':'登録なし';if(typeof v==='string'&&v.startsWith('data:image/'))return '画像アイコン（JSON書き出しで確認可）';const t=typeof v==='string'?v:JSON.stringify(v);return t.length>400?t.slice(0,400)+'…（全文はJSONで確認）':t||'（空欄）'}
 function mergePanel(){const p=pendingMerge;if(!p)return null;const fork=p.kind==='fork',left=fork?'世代 A（'+p.parents[0].slice(0,8)+'）':'この端末',right=fork?'世代 B（'+p.parents[1].slice(0,8)+'）':'Drive';const section=panel(el('h3','競合の解決'),el('p','同じ項目だけ選択してください。競合していない変更は自動で統合します。','muted'));
   const execute=button('選択した内容で同期',()=>withDrive(resolveMerge),'primary');const check=()=>execute.disabled=driveBusy||!connected()||!driveReady||p.conflicts.some(c=>!p.choices[c.key]);
   for(const c of p.conflicts){const row=el('div',undefined,'record'),sel=el('select');for(const [v,t] of [['','選択してください'],['local',left+'を採用'],['remote',right+'を採用']]){const o=el('option',t);o.value=v;sel.append(o)}sel.value=p.choices[c.key]||'';sel.onchange=()=>{p.choices[c.key]=sel.value;check()};row.append(el('strong',c.label),el('p',left+'：'+displayValue(c.local)),el('p',right+'：'+displayValue(c.remote)),sel);section.append(row)}check();section.append(actions(execute,button('端末JSON書き出し',()=>fileDownload(state,'PERSONAL_OS_local_'+state.revision+'.json'))));return section
 }
 async function prepare(){await initDrive();if(Sync28.vault.active()){status('接続先確認済み・従来の設定同期は休止中');return}status('フォルダ確認済・未同期');try{const s=session(),g=await graphInfo();unchanged(s);if(g.heads.length>1){status('競合世代あり・「同期する」で統合。旧世代は保持します');return}const h=g.heads[0]||null;if(h&&rev(h)===state.revision&&same(state,await read(h))){unchanged(s);anchor(state.revision);status('同期済み')}else if(aligned()&&meta.rev){baseHead=meta.rev;status('同期先確認済・同期待ち')}else if(h)status('既存設定あり・初回は復元を選択');else status('初回：端末設定をDriveに保存してください')}catch(e){status(e.message);throw e}}
 async function manual(choice=''){try{await sync(false,choice)}catch(e){status(e.message);throw e}}
 function queue(){Sync28.vault.schedule(5000);clearTimeout(delayed);if(meta.enabled&&!blocked)delayed=setTimeout(tick,3500)}
 async function tick(){if(Sync28.vault.active()||Sync28.vault.running()||running||blocked||pendingMerge||!meta.enabled||!stable()||driveBusy||UC.isBusy())return;if(!connected()){if((driveReady||token)&&msg!=='認証期限切れ・再認証が必要'){status('認証期限切れ・再認証が必要');render()}return}if(!driveReady||!aligned())return;running=true;driveBusy=true;const before=state.revision,old=msg;try{await sync(true)}catch(e){status(e.message)}finally{driveBusy=false;running=false;if(stable()&&(before!==state.revision||old!==msg)&&!UC.isBusy())render()}}
 async function resume(){if(Sync28.vault.active()||Sync28.vault.running()||!meta.system||blocked||driveBusy||UC.isBusy()||!connected())return;driveBusy=true;try{const roots=await list("'root' in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='posKey' and value='root-v1' }");if(roots.length!==1)throw Error('登録した同期先が見つかりません。フォルダ確認を実行してください');const systems=await list(qstr(roots[0].id)+" in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='posKey' and value='system' }");if(systems.length!==1||systems[0].id!==meta.system)throw Error('以前と異なるGoogleアカウント／同期先です。自動同期を停止しました');await prepare()}catch(e){status(e.message)}finally{driveBusy=false;render();queue()}}
 function toggle(){try{guard();if(!meta.enabled)legacyGuard();if(meta.enabled){saveMeta({...meta,enabled:false});status('自動同期OFF');render();return}if(!connected()||!driveReady||!aligned()||!meta.rev)throw Error('まず初回保存または復元を実行してください');if(!confirm('認証中・画面表示中に設定を自動同期します。異なる項目は自動統合し、同じ項目の競合だけ確認します。'))return;saveMeta({...meta,enabled:true});status('自動同期ON');render();queue()}catch(e){toast(e.message)}}
 function fileDownload(x,name){const a=el('a'),u=URL.createObjectURL(new Blob([JSON.stringify(x,null,2)],{type:'application/json'}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
 async function restore(f){legacyGuard();guard();const s=session(),h=await graph();if(!h)throw Error('現在のクラウド世代がありません');const x=await read(f);unchanged(s);if(!confirm('選んだ過去世代を新しい設定世代として復元します。現在の端末・Drive設定は保持します。'))return;safety(state);const next={...x,revision:uid(),updated:now()};await append(next,rev(h),s);apply(next,s);pendingMerge=null;status('過去世代を新しい世代として復元済み')}
 function localCopies(){const rows=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(SAFE))try{rows.push({k,x:validate(JSON.parse(localStorage.getItem(k)))})}catch{}}return rows.sort((a,b)=>b.x.updated.localeCompare(a.x.updated))}
 let selected='';async function loadBackups(){if(!selected)throw Error('アプリを選択してください');const a=state.apps.find(a=>a.id===selected);if(!a)throw Error('アプリが見つかりません');const dir=await folder(await appFolder(a),'Backups','dir:Backups');const found=await list(qstr(dir)+' in parents');if(selected===a.id)backups=found;}
 function screen(m){m.append(...head('DATA CENTER','端末間同期・設定の世代管理・バックアップ'),Sync28.vault.panel29(),driveControls(),Sync28.vault.panel296(),Sync28.deviceScreen(()=>{guard();if(pendingMerge||running||driveBusy||UC.isBusy())throw Error()}),Sync28.panelView(()=>{guard();if(pendingMerge||running||driveBusy||UC.isBusy())throw Error()}));const p=panel(el('h3','従来の自動同期'),el('p',msg,'muted'),el('p','最終照合：'+(meta.last?new Date(meta.last).toLocaleString('ja-JP'):'未実施'),'muted'),el('p',meta.enabled?(aligned()?'ON：認証中の画面表示時に同期':'ON設定済：同期先の再確認待ち'):'OFF：初回は保存／復元で同期先を確定','muted'));const ac=actions(button(meta.enabled?'自動同期をOFF':'自動同期をON',toggle,'primary'),button('同期する',()=>withDrive(()=>manual())));ac.children[0].disabled=driveBusy||UC.isBusy();ac.children[1].disabled=!connected()||!driveReady||driveBusy||UC.isBusy();p.append(ac,el('p','変更後約4秒・画面表示中約45秒ごとに確認。異なる項目は自動統合。同一項目の競合・通信断では端末データを保持。バックグラウンド同期はしません。','muted'));m.append(p,panel(el('h3','端末間同期の開始手順'),el('p','全端末をv2.1に更新し、自動同期をOFFにした状態で各端末の設定JSONを書き出してください。Driveの最新世代も保存し、どの設定を基準にするか比較して決めてから手動同期します。初めて接続する端末で、既存設定を無条件に復元しないでください。'),button('この端末の設定JSONを書き出す',download,'primary'),el('small','iPhone・iPad・PCすべてで設定が一致することを確認してから自動同期をON。各アプリ内の売上・試合等は対象外。')));const mp=mergePanel();if(mp)m.append(mp);
 const g=panel(el('h3','設定の世代別バックアップ'),el('p','過去の設定は削除しません。競合時はJSONを退避し、全端末をv2.1に更新してから「同期する」で統合。複数の共通親がある場合は安全停止します。','muted'));const refresh=button('世代一覧を取得',()=>withDrive(async()=>{try{await graph()}catch(e){status(e.message);toast(e.message)}}));refresh.disabled=!connected()||!driveReady||driveBusy;g.append(refresh);for(const f of generations){const row=el('div',undefined,'record');row.append(el('strong',f.createdTime?new Date(f.createdTime).toLocaleString('ja-JP'):f.name),el('p',rev(f),'muted'),actions(button('JSON書き出し',()=>withDrive(async()=>fileDownload(await read(f),f.name))),button('この世代を復元',()=>withDrive(()=>restore(f)))));for(const b of row.querySelectorAll('button'))b.disabled=!connected()||!driveReady||driveBusy;g.append(row)}m.append(g);
 const l=panel(el('h3','端末内の安全退避'),el('p','設定を置換する前のコピー。必要なJSONを書き出し、SETTINGSのJSON復元で使用できます。','muted'));for(const {k,x} of localCopies()){l.append(panel(el('p',x.updated+' ／ '+x.apps.length+'アプリ'),actions(button('JSON書き出し',()=>fileDownload(x,'PERSONAL_OS_safety_'+x.revision+'.json')),button('退避を削除',()=>{if(confirm('この端末内の退避コピーだけ削除しますか？')){localStorage.removeItem(k);render()}},'danger'))))}m.append(l);
 const b=panel(el('h3','アプリ別バックアップ'),el('p','各アプリで書き出したバックアップを保管します。既存アプリの内部データの自動取得・復元は行いません。','muted'));const sel=el('select');for(const a of state.apps){const o=el('option',a.name);o.value=a.id;sel.append(o)}if(!state.apps.some(a=>a.id===selected))selected=state.apps[0]?.id||'';sel.value=selected;sel.onchange=()=>{selected=sel.value;backups=[];render()};const listBtn=button('バックアップ一覧',()=>withDrive(loadBackups)),uploadBtn=button('バックアップを追加',()=>{fileApp=selected;fileDir='Backups';filesView=[];if(mode==='home'){mode='dev'}go('LIBRARY')});listBtn.disabled=!connected()||!driveReady||driveBusy||!selected;uploadBtn.disabled=!selected;b.append(sel,actions(listBtn,uploadBtn));for(const f of backups)b.append(panel(el('strong',f.name),el('p',f.createdTime?new Date(f.createdTime).toLocaleString('ja-JP'):'','muted'),link('Driveで開く',f.webViewLink||'https://drive.google.com/open?id='+encodeURIComponent(f.id))));m.append(b,button('APP LIBRARYを開く',()=>{mode='dev';go('LIBRARY')}))}
 function legacyGuard(){if(Sync28.vault.active()||Sync28.vault.running())throw Error('暗号化同期を休止してから従来の同期を操作してください。')}
 function ready29(){guard();if(running||pendingMerge||meta.enabled)throw Error('従来の同期処理または競合を確認してください。')}
 function install29(x){ready29();const next=validate(x),raw=JSON.stringify(next);safety(state);guard();localStorage.setItem(KEY,raw);observed=raw;state=next;applyTheme()}
 return {ready29,install29,screen,prepare,manual,queue,tick,resume,beforeWrite,noteSaved,storageFailure,reset:()=>{pendingMerge=null;generations=[];backups=[];msg='未接続'},safety,graph,read,restore,inspect:()=>({meta,msg,blocked}),mergeSettings,buildGraph,commonBase};
})();

startApp();
