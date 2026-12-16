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
 async function graph(){generations=await snapshots();const ids=new Map();for(const f of generations){const r=rev(f),p=f.appProperties?.parentRev;if(!/^[\w-]{1,100}$/.test(r)||typeof p!=='string'||!p||ids.has(r))throw Error('設定世代の識別情報に異常があります。上書きしません');ids.set(r,f)}const parents=new Set();for(const f of generations){let p=f.appProperties.parentRev;if(p!=='initial'&&!ids.has(p))throw Error('設定の親世代が見つかりません。同期を停止します');if(p!=='initial')parents.add(p);const seen=new Set([rev(f)]);while(p!=='initial'){if(seen.has(p))throw Error('設定世代に循環があります');seen.add(p);p=ids.get(p).appProperties.parentRev}}const heads=generations.filter(f=>!parents.has(rev(f)));if(heads.length>1)throw Error('同期競合：複数の世代があります。どちらも保持しました。下の世代一覧からJSONを退避してください');return heads[0]||null}
 async function read(f){const x=await getSnap(f);if(x.revision!==rev(f))throw Error('クラウド設定の版情報が不一致');return x}
 function session(){return {token,system,revision:state.revision,raw:JSON.stringify(state)}}
 function unchanged(s,auto=false){guard();if(s.token!==token||s.system!==system||s.revision!==state.revision||s.raw!==JSON.stringify(state)||!connected()||(auto&&!stable()))throw Error('処理中に設定・認証・画面が変化しました。再確認してください')}
 function apply(x,s,auto=false){unchanged(s,auto);safety(state);const raw=JSON.stringify(x);localStorage.setItem(KEY,raw);observed=raw;state=x;backups=[];anchor(x.revision);applyTheme()}
 async function append(x,parent,s,auto=false){unchanged(s,auto);if(new Blob([JSON.stringify(x)]).size>LIMIT)throw Error('設定が8MBを超えています');const h=await graph();unchanged(s,auto);if(rev(h)!==parent)throw Error('他端末の更新を検出。再確認してください');const r=await upload(system,'settings-'+x.revision+'.json',new Blob([JSON.stringify(x)],{type:'application/json'}),{posKind:'snapshot',rev:x.revision,parentRev:parent||'initial'});const back=await read({id:r.id,appProperties:{rev:x.revision}});if(!same(back,x))throw Error('保存内容が一致しません');const latest=await graph();unchanged(s,auto);if(rev(latest)!==x.revision)throw Error('保存結果を確定できません。状態確認してください');return latest}
 async function sync(auto=false,choice=''){guard();if(!connected()||!driveReady)throw Error('Google認証・フォルダ確認が必要です');if(auto&&(!meta.enabled||!aligned()))throw Error('この同期先で自動同期を有効にしてください');const s=session(),h=await graph(),r=rev(h);unchanged(s,auto);if(!h){if(aligned()&&meta.rev)throw Error('同期済みの世代が見つかりません。再確認してください');if(auto||choice==='pull')throw Error('Driveに設定がありません。初回は手動保存してください');if(!confirm('この端末の設定を最初の世代として保存しますか？'))return;await append(validate(state),'',s);anchor(state.revision);status('同期済み');return}
 const remote=await read(h);unchanged(s,auto);if(state.revision===r){pendingMerge=null;if(!same(state,remote))throw Error('同じ版IDで内容が異なります。同期停止');anchor(r);status('同期済み');return}
 if(choice==='pull'){if(!confirm('Driveの設定でこの端末の設定を置き換えます。現在の設定は端末内の安全退避に保存しますか？'))return;apply(remote,s);pendingMerge=null;status('Driveから復元済み');return}
 if(!aligned()||!meta.rev)throw Error('初回同期先に既存設定があります。別端末は「Drive設定を復元」を選択してください');
 if(!generations.some(f=>rev(f)===meta.rev))throw Error('同期基準の世代が見つかりません。自動同期を停止します');const localDirty=state.revision!==meta.rev, remoteDirty=r!==meta.rev;
 if(localDirty&&remoteDirty){
   const baseFile=generations.find(f=>rev(f)===meta.rev),base=await read(baseFile);unchanged(s,auto);
   const plan=mergeSettings(base,state,remote);if(plan.conflicts.length){
     if(!pendingMerge||pendingMerge.localRaw!==s.raw||pendingMerge.remoteRev!==r||pendingMerge.baseRev!==meta.rev){pendingMerge={localRaw:s.raw,remoteRev:r,baseRev:meta.rev,system,conflicts:plan.conflicts,choices:{}}}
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
 async function resolveMerge(){
   const p=pendingMerge;if(!p||p.conflicts.some(c=>!p.choices[c.key]))throw Error('すべての競合項目を選択してください');
   const s=session(),h=await graph();unchanged(s);if(p.system!==system||p.localRaw!==s.raw||p.remoteRev!==rev(h)||p.baseRev!==meta.rev){pendingMerge=null;throw Error('設定が変わりました。「同期する」で差分を再確認してください')}
   const remote=await read(h),base=await read(generations.find(f=>rev(f)===p.baseRev));unchanged(s);
   const plan=mergeSettings(base,state,remote,p.choices);if(plan.conflicts.some(c=>!c.choice))throw Error('未選択の競合があります');
   if(!confirm('選択した項目を統合します。端末・Driveの旧設定は保持します。実行しますか？'))return;
   await finishMerge(plan.merged,remote,s)
 }
 function displayValue(v){if(v===undefined)return '（登録なし）';if(typeof v==='boolean')return v?'登録あり':'登録なし';if(typeof v==='string'&&v.startsWith('data:image/'))return '画像アイコン（JSON書き出しで確認可）';const t=typeof v==='string'?v:JSON.stringify(v);return t.length>400?t.slice(0,400)+'…（全文はJSONで確認）':t||'（空欄）'}
 function mergePanel(){const p=pendingMerge;if(!p)return null;const section=panel(el('h3','競合の解決'),el('p','同じ項目だけ選択してください。競合していない変更は自動で統合します。','muted'));
   const execute=button('選択した内容で同期',()=>withDrive(resolveMerge),'primary');const check=()=>execute.disabled=driveBusy||!connected()||!driveReady||p.conflicts.some(c=>!p.choices[c.key]);
   for(const c of p.conflicts){const row=el('div',undefined,'record'),sel=el('select');for(const [v,t] of [['','選択してください'],['local','この端末を採用'],['remote','Driveを採用']]){const o=el('option',t);o.value=v;sel.append(o)}sel.value=p.choices[c.key]||'';sel.onchange=()=>{p.choices[c.key]=sel.value;check()};row.append(el('strong',c.label),el('p','端末：'+displayValue(c.local)),el('p','Drive：'+displayValue(c.remote)),sel);section.append(row)}check();section.append(actions(execute,button('端末JSON書き出し',()=>fileDownload(state,'PERSONAL_OS_local_'+state.revision+'.json'))));return section
 }
 async function prepare(){await initDrive();status('フォルダ確認済・未同期');try{const s=session(),h=await graph();if(h&&rev(h)===state.revision&&same(state,await read(h))){unchanged(s);anchor(state.revision);status('同期済み')}else if(aligned()&&meta.rev){baseHead=meta.rev;status('同期先確認済・同期待ち')}else if(h)status('既存設定あり・初回は復元を選択');else status('初回：端末設定をDriveに保存してください')}catch(e){status(e.message);throw e}}
 async function manual(choice=''){try{await sync(false,choice)}catch(e){status(e.message);throw e}}
 function queue(){clearTimeout(delayed);if(meta.enabled&&!blocked)delayed=setTimeout(tick,3500)}
 async function tick(){if(running||blocked||pendingMerge||!meta.enabled||!stable()||driveBusy||UC.isBusy())return;if(!connected()){if((driveReady||token)&&msg!=='認証期限切れ・再認証が必要'){status('認証期限切れ・再認証が必要');render()}return}if(!driveReady||!aligned())return;running=true;driveBusy=true;const before=state.revision,old=msg;try{await sync(true)}catch(e){status(e.message)}finally{driveBusy=false;running=false;if(stable()&&(before!==state.revision||old!==msg)&&!UC.isBusy())render()}}
 async function resume(){if(!meta.system||blocked||driveBusy||UC.isBusy()||!connected())return;driveBusy=true;try{const roots=await list("'root' in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='posKey' and value='root-v1' }");if(roots.length!==1)throw Error('登録した同期先が見つかりません。フォルダ確認を実行してください');const systems=await list(qstr(roots[0].id)+" in parents and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='posKey' and value='system' }");if(systems.length!==1||systems[0].id!==meta.system)throw Error('以前と異なるGoogleアカウント／同期先です。自動同期を停止しました');await prepare()}catch(e){status(e.message)}finally{driveBusy=false;render();queue()}}
 function toggle(){try{guard();if(meta.enabled){saveMeta({...meta,enabled:false});status('自動同期OFF');render();return}if(!connected()||!driveReady||!aligned()||!meta.rev)throw Error('まず初回保存または復元を実行してください');if(!confirm('認証中・画面表示中に設定を自動同期します。異なる項目は自動統合し、同じ項目の競合だけ確認します。'))return;saveMeta({...meta,enabled:true});status('自動同期ON');render();queue()}catch(e){toast(e.message)}}
 function fileDownload(x,name){const a=el('a'),u=URL.createObjectURL(new Blob([JSON.stringify(x,null,2)],{type:'application/json'}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000)}
 async function restore(f){guard();const s=session(),h=await graph();if(!h)throw Error('現在のクラウド世代がありません');const x=await read(f);unchanged(s);if(!confirm('選んだ過去世代を新しい設定世代として復元します。現在の端末・Drive設定は保持します。'))return;safety(state);const next={...x,revision:uid(),updated:now()};await append(next,rev(h),s);apply(next,s);pendingMerge=null;status('過去世代を新しい世代として復元済み')}
 function localCopies(){const rows=[];for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(SAFE))try{rows.push({k,x:validate(JSON.parse(localStorage.getItem(k)))})}catch{}}return rows.sort((a,b)=>b.x.updated.localeCompare(a.x.updated))}
 let selected='';async function loadBackups(){if(!selected)throw Error('アプリを選択してください');const a=state.apps.find(a=>a.id===selected);if(!a)throw Error('アプリが見つかりません');const dir=await folder(await appFolder(a),'Backups','dir:Backups');const found=await list(qstr(dir)+' in parents');if(selected===a.id)backups=found;}
 function screen(m){m.append(...head('DATA CENTER','端末間同期・設定の世代管理・バックアップ'),driveControls());const p=panel(el('h3','自動同期'),el('p',msg,'muted'),el('p','最終照合：'+(meta.last?new Date(meta.last).toLocaleString('ja-JP'):'未実施'),'muted'),el('p',meta.enabled?(aligned()?'ON：認証中の画面表示時に同期':'ON設定済：同期先の再確認待ち'):'OFF：初回は保存／復元で同期先を確定','muted'));const ac=actions(button(meta.enabled?'自動同期をOFF':'自動同期をON',toggle,'primary'),button('同期する',()=>withDrive(()=>manual())));ac.children[0].disabled=driveBusy||UC.isBusy();ac.children[1].disabled=!connected()||!driveReady||driveBusy||UC.isBusy();p.append(ac,el('p','変更後約4秒・画面表示中約45秒ごとに確認。異なる項目は自動統合。同一項目の競合・通信断では端末データを保持。バックグラウンド同期はしません。','muted'));m.append(p,panel(el('h3','端末間同期の開始手順'),el('p','全端末をv2.0に更新し、自動同期をOFFにした状態で各端末の設定JSONを書き出してください。Driveの最新世代も保存し、どの設定を基準にするか比較して決めてから手動同期します。初めて接続する端末で、既存設定を無条件に復元しないでください。'),button('この端末の設定JSONを書き出す',download,'primary'),el('small','iPhone・iPad・PCすべてで設定が一致することを確認してから自動同期をON。各アプリ内の売上・試合等は対象外。')));const mp=mergePanel();if(mp)m.append(mp);
 const g=panel(el('h3','設定の世代別バックアップ'),el('p','過去の設定は削除しません。競合時も一覧からJSONを取り出せます。','muted'));const refresh=button('世代一覧を取得',()=>withDrive(async()=>{try{await graph()}catch(e){status(e.message);toast(e.message)}}));refresh.disabled=!connected()||!driveReady||driveBusy;g.append(refresh);for(const f of generations){const row=el('div',undefined,'record');row.append(el('strong',f.createdTime?new Date(f.createdTime).toLocaleString('ja-JP'):f.name),el('p',rev(f),'muted'),actions(button('JSON書き出し',()=>withDrive(async()=>fileDownload(await read(f),f.name))),button('この世代を復元',()=>withDrive(()=>restore(f)))));for(const b of row.querySelectorAll('button'))b.disabled=!connected()||!driveReady||driveBusy;g.append(row)}m.append(g);
 const l=panel(el('h3','端末内の安全退避'),el('p','設定を置換する前のコピー。必要なJSONを書き出し、SETTINGSのJSON復元で使用できます。','muted'));for(const {k,x} of localCopies()){l.append(panel(el('p',x.updated+' ／ '+x.apps.length+'アプリ'),actions(button('JSON書き出し',()=>fileDownload(x,'PERSONAL_OS_safety_'+x.revision+'.json')),button('退避を削除',()=>{if(confirm('この端末内の退避コピーだけ削除しますか？')){localStorage.removeItem(k);render()}},'danger'))))}m.append(l);
 const b=panel(el('h3','アプリ別バックアップ'),el('p','各アプリで書き出したバックアップを保管します。既存アプリの内部データの自動取得・復元は行いません。','muted'));const sel=el('select');for(const a of state.apps){const o=el('option',a.name);o.value=a.id;sel.append(o)}if(!state.apps.some(a=>a.id===selected))selected=state.apps[0]?.id||'';sel.value=selected;sel.onchange=()=>{selected=sel.value;backups=[];render()};const listBtn=button('バックアップ一覧',()=>withDrive(loadBackups)),uploadBtn=button('バックアップを追加',()=>{fileApp=selected;fileDir='Backups';filesView=[];if(mode==='home'){mode='dev'}go('LIBRARY')});listBtn.disabled=!connected()||!driveReady||driveBusy||!selected;uploadBtn.disabled=!selected;b.append(sel,actions(listBtn,uploadBtn));for(const f of backups)b.append(panel(el('strong',f.name),el('p',f.createdTime?new Date(f.createdTime).toLocaleString('ja-JP'):'','muted'),link('Driveで開く',f.webViewLink||'https://drive.google.com/open?id='+encodeURIComponent(f.id))));m.append(b,button('APP LIBRARYを開く',()=>{mode='dev';go('LIBRARY')}))}
 return {screen,prepare,manual,queue,tick,resume,beforeWrite,noteSaved,storageFailure,reset:()=>{pendingMerge=null;generations=[];backups=[];msg='未接続'},safety,graph,read,restore,inspect:()=>({meta,msg,blocked}),mergeSettings};
})();

startApp();
