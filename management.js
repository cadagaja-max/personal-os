'use strict';
// v2.4: read-only overview of the existing app registry and local automation receipts.
// No new persistent keys, automatic edits, Drive requests, or credentials. Explicit same-origin public metadata GET only.
const MC=(()=>{
 const TEST='cadagaja-max/personal-os-drive-test';
 const uncertain=r=>['作成結果未確定','復旧結果未確定','想定外の変更・要確認'].includes(r.status)||
   ['公開結果未確定','公開復旧結果未確定','外部変更・要確認'].includes(r.publicStatus);
 const waiting=r=>!uncertain(r)&&(
   ['公開未反映','公開復旧未反映'].includes(r.publicStatus)||
   (['公開済み','公開復旧済み'].includes(r.publicStatus)&&r.pagesStatus!=='配信一致')||
   (['候補作成成功','候補確認済み'].includes(r.status)&&!r.publicStatus)
 );
 function repo(a){
   try{const u=new URL(a.repo);const p=u.pathname.split('/').filter(Boolean);
    if(u.origin==='https://github.com'&&!u.username&&!u.password&&p.length>=2&&p.slice(0,2).every(x=>/^[\w.-]+$/.test(x)))return p.slice(0,2).join('/');
   }catch{}
   return a.id==='personal-os'&&!a.repo?'cadagaja-max/personal-os':'';
 }
 function matches(a,r){return !!(a.id===r.appId&&r.repo!==TEST&&repo(a)===r.repo);}
 function model(apps,j){
   const rows=j.available?j.rows:[],items=apps.map(a=>{
     const history=rows.filter(r=>matches(a,r)),latest=history[0]||null;
     const pending=history.filter(uncertain),need=latest&&waiting(latest);
     const missing=!['開発中','保留','終了'].includes(a.status)&&(!a.version||!safeUrl(a.url)||!repo(a));
     // Mark recorded delivery only, not current remote state or all-device status.
     const delivery=history.filter(r=>['公開済み','公開復旧済み'].includes(r.publicStatus)&&r.pagesStatus==='配信一致'&&r.pagesVersion&&Number.isFinite(Date.parse(r.pagesChecked)))
       .sort((x,y)=>Date.parse(y.pagesChecked)-Date.parse(x.pagesChecked))[0]||null;
     const backup=history.filter(r=>r.backup&&Number.isFinite(Date.parse(r.time))).sort((x,y)=>Date.parse(y.time)-Date.parse(x.time))[0]||null;
     return {a,history,latest,pending,need:!!need,missing,delivery,backup};
   });
   const unresolved=rows.filter(uncertain);
   const unmatched=unresolved.filter(r=>!apps.some(a=>matches(a,r)));
   return {items,unresolved,unmatched,available:j.available};
 }
 const snapshot=()=>model(state.apps,AO.managementHistory());
 // Only user-requested, credential-free GET to the registered Pages origin and repository path.
 // This reads metadata, not a complete asset/commit verification or the other device's running code.
 const checks=new Map();
 function metadataTarget(a,origin){
   const r=repo(a);
   if(r===TEST||!/^cadagaja-max\/[\w.-]+$/.test(r)||origin!=='https://cadagaja-max.github.io')return '';
   const base=origin+'/'+r.split('/')[1]+'/';
   try{
     const u=new URL(!a.url&&a.id==='personal-os'&&r==='cadagaja-max/personal-os'?base:a.url);
     if(u.origin!==origin||u.username||u.password||u.pathname!==new URL(base).pathname)return '';
   }catch{return ''}
   return base+'app-info.json';
 }
 function checkInfo(a,x,url){
   if(!x||x.formatVersion!==1||x.appId!==a.id||x.repository!==repo(a)||typeof x.version!=='string'||!/^[A-Za-z0-9._+-]{1,40}$/.test(x.version))throw Error('アプリID・更新先・版情報を照合できません');
   if(x.launchUrl!==url.slice(0,-'app-info.json'.length))throw Error('公開メタデータの起動先が一致しません');
   return x.version;
 }
 async function fetchVersion(a,url,fetcher=fetch){
   if(!url||url!==metadataTarget(a,location.origin))throw Error('対象の公開URLを確認してください');
   const c=new AbortController(),timer=setTimeout(()=>c.abort(),8000);
   try{
     const r=await fetcher(url+'?pos-check='+Date.now(),{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',signal:c.signal,headers:{Accept:'application/json'}});
     if(r.status===404)throw Error('app-info.json が見つかりません（個別対応が必要）');
     if(!r.ok)throw Error('公開版の取得に失敗しました');
     if(Number(r.headers?.get?.('content-length')||0)>16384)throw Error('公開メタデータの容量上限を超えています');
     const t=await r.text();if(t.length>16384)throw Error('公開メタデータの容量上限を超えています');
     let x;try{x=JSON.parse(t)}catch{throw Error('公開メタデータを読み込めません')}
     return checkInfo(a,x,url);
   }finally{clearTimeout(timer)}
 }
 function versionControl(a){
   const d=el('div',undefined,'manage-version-check'),url=metadataTarget(a,location.origin);
   if(!url){d.append(el('small','公開版の照会：対応する起動URL・GitHub登録が必要'));return d}
   const key=JSON.stringify([a.id,repo(a),url]),msg=el('small','公開版メタデータ：未照会');
   msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');
   const b=button('公開版を照会',async()=>{
     if(checks.get(key)?.busy)return;
     const item={busy:true};checks.set(key,item);
     item.promise=(async()=>{
       try{item.version=await fetchVersion(a,url);item.time=new Date().toISOString();}
       catch(e){item.error=e.name==='AbortError'?'取得時間の上限です。再試行できます。':e.message;}
       finally{item.busy=false;}
     })();
     paint();await item.promise;paint();
   });
   const paint=()=>{
     const r=checks.get(key);b.disabled=!!r?.busy;
     msg.textContent=!r?'公開版メタデータ：未照会':r.busy?'公開版を照会中…':r.error?'照会できません：'+r.error:'公開版メタデータ v'+r.version+' ／ '+(a.version===r.version?'台帳と一致':a.version?'台帳 v'+a.version+' と相違':'台帳版未登録')+' · '+timestamp(r.time);
     msg.className=r&&!r.busy&&(r.error||a.version!==r.version)?'manage-warning':'muted';
   };
   d.append(msg,b);paint();
   if(checks.get(key)?.busy)checks.get(key).promise?.then(paint);
   return d;
 }
 const timestamp=v=>Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('ja-JP'):'日時記録なし';
 const badge=(t,kind='')=>el('span',t,'manage-badge '+kind);
 function summary(x){
   const g=el('div',undefined,'manage-stats');
   for(const [n,t] of [[x.items.length,'登録アプリ'],[x.items.filter(i=>i.a.status==='運用中').length,'運用中（台帳）'],[x.available?x.unresolved.length:'—','結果未確定（端末）'],[x.items.filter(i=>i.missing).length,'登録情報要確認']]){
     const p=el('div',undefined,'stat');p.append(el('b',n),el('small',t));g.append(p);
   }return g;
 }
 function overview(){
   const x=snapshot();
   return panel(el('h3','APP MANAGEMENT'),summary(x),
    el('p',x.available?'登録版・候補・配信照合・退避記録を一か所で確認できます。':'端末の更新履歴が読み取れません。AUTOMATIONで状態を確認してください。','muted'),
    button('アプリ管理を開く',()=>go('MANAGE'),'primary'));
 }
 function backups(i){
   const r=i.backup,d=el('div',undefined,'manage-section');
   d.append(el('h4','更新前の退避'));
   if(r){
     d.append(el('p','読戻し照合の記録：'+timestamp(r.time)+'（候補 v'+r.version+'）','muted'));
     const l=actions();
     for(const [k,t] of [['update','更新ZIP'],['source','現行ソース'],['settings','母艦設定']])l.append(link(t,'https://drive.google.com/open?id='+encodeURIComponent(r.backup[k])));
     if(r.meruBackup)l.append(link('MERU販売JSON','https://drive.google.com/open?id='+encodeURIComponent(r.meruBackup)));
     d.append(l);
     d.append(el('small','当時の退避記録です。現在のファイル・データ一致は未確認。'));
   }else d.append(el('p','この端末に退避記録なし（バックアップ未実施の意味ではありません）','muted'));
   d.append(button('アプリのBackupsを開く',()=>{fileApp=i.a.id;fileDir='Backups';go('LIBRARY')}));
   return d;
 }
 function receipt(i){
   const d=el('div',undefined,'manage-section'),r=i.latest;
   d.append(el('h4','更新・配信'));
   if(r){
     d.append(el('p','最近の操作記録：候補 v'+(r.version||'不明')+' ／ '+(r.status||'状態未記録')));
     d.append(el('p','GitHub：'+(r.publicStatus||'公開記録なし')+' ／ Pages：'+(r.pagesStatus||'配信記録なし'),'muted'));
     if(i.delivery)d.append(el('small','最後の配信一致記録：v'+i.delivery.pagesVersion+' · '+timestamp(i.delivery.pagesChecked)+(i.delivery.pagesCount?' · '+i.delivery.pagesCount:'')));
     if(i.pending.length)d.append(el('p','結果未確定 '+i.pending.length+'件。再実行せず一括更新の履歴で状態を確認。','manage-warning'));
     const more=el('details');more.append(el('summary','端末の更新記録（'+i.history.length+'件）'));
     for(const h of i.history){
       const row=el('div',undefined,'record');
       row.append(el('strong','候補 v'+(h.version||'不明')+' ／ '+(h.status||'未記録')),
        el('p',(h.publicStatus||'公開記録なし')+' · '+(h.pagesStatus||'配信記録なし')+' · '+timestamp(h.time),'muted'));
       if(/^pos-auto-[a-z0-9-]+$/.test(h.branch))row.append(link('候補ブランチを確認','https://github.com/'+h.repo+'/tree/'+h.branch));
       more.append(row);
     }d.append(more);
   }else d.append(el('p','この端末の対象履歴なし。登録版は公開状態を保証しません。','muted'));
   d.append(button(r?'更新履歴・状態確認':'一括更新を開く',()=>r?AO.openHistory(i.a.id,r.repo,r.branch):go('AUTOMATION'),'primary'));
   return d;
 }
 function card(i){
   const a=i.a,p=panel(),h=el('div',undefined,'manage-app-title'),n=el('div',undefined,'manage-app-name');
   n.append(el('h3',a.name),el('small',a.category||'カテゴリー未登録'));
   h.append(icon(a),n,badge(a.status||'運用状況未登録',a.status==='運用中'?'good':''));
   p.classList.add('manage-app');p.append(h);
   const meta=el('div',undefined,'manage-meta');
   meta.append(el('span','台帳：'+(a.version?'v'+a.version:'版未確認')),
    el('span','更新：'+timestamp(a.updated)));
   if(a.id==='personal-os')meta.append(el('span','実行中：v'+VERSION));
   p.append(meta,versionControl(a));
   const brief=el('div',undefined,'manage-flags');
   if(i.delivery)brief.append(badge('配信一致記録 v'+i.delivery.pagesVersion));
   if(i.backup)brief.append(badge('更新前の退避記録あり'));
   if(brief.children.length)p.append(brief);
   if(i.pending.length||i.need||i.missing){
     const flags=el('div',undefined,'manage-flags');
     if(i.pending.length)flags.append(badge('結果未確定 '+i.pending.length,'warn'));
     else if(i.need)flags.append(badge('更新・配信要確認','warn'));
     if(i.missing)flags.append(badge('登録情報要確認','warn'));
     p.append(flags);
   }
   const ac=actions(button('台帳・開発メモを編集',()=>editApp(a)));
   if(a.url&&safeUrl(a.url))ac.append(button('アプリ起動',()=>launch(a)));
   if(a.repo&&repo(a))ac.append(link('GitHub',a.repo));p.append(ac);
   const details=el('details',undefined,'manage-details');details.append(el('summary','更新・退避・開発記録を表示'),receipt(i),backups(i));
   const memo=el('div',undefined,'manage-section');memo.append(el('h4','開発メモ・変更履歴'),el('p',a.memo||'概要・メモ未登録','manage-note'),el('p',a.history||'変更履歴・改善要望未登録','manage-note'),actions(button('引き継ぎを作成',()=>BC.openHandover(a.id)),button('メモを編集',()=>editApp(a))));details.append(memo);
   p.append(Work.board(a),details);return p;
 }
 function nextActions(x){
   const p=panel(el('h3','次に確認すること'));
   // Prioritize unresolved outcomes across all branches, including unregistered/test ones.
   const pending=x.items.filter(i=>i.pending.length),waitingItems=x.items.filter(i=>!i.pending.length&&i.need);
   for(const i of pending){
     const r=i.pending[0],row=el('div',undefined,'manage-task');
     row.append(el('div',i.a.name+'：結果未確定 '+i.pending.length+'件','manage-warning'),button('状態確認へ',()=>AO.openHistory(i.a.id,r.repo,r.branch)));p.append(row);
   }
   if(x.unmatched.length){
     const row=el('div',undefined,'manage-task');
     row.append(el('div','登録外・テストの結果未確定 '+x.unmatched.length+'件','manage-warning'),button('履歴を確認',()=>AO.openHistory()));p.append(row);
   }
   for(const i of waitingItems){
     const r=i.latest,row=el('div',undefined,'manage-task');
     const label=['公開済み','公開復旧済み'].includes(r.publicStatus)?'配信照合が必要':r.publicStatus?'公開・復旧の状態確認':'候補の確認・承認待ち';
     row.append(el('div',i.a.name+'：'+label),button('履歴を開く',()=>AO.openHistory(i.a.id,r.repo,r.branch)));p.append(row);
   }
   if(!x.available)p.append(el('p','履歴読込み不可。AUTOMATIONで先に状態を確認。','manage-warning'),button('履歴を確認',()=>AO.openHistory()));
   else if(!pending.length&&!x.unmatched.length&&!waitingItems.length)p.append(el('p','この端末の記録に、結果未確定・配信待ちの項目はありません。','muted'));
   return p;
 }
 function screen(m){
   const x=snapshot();
   m.append(...head('APP MANAGEMENT','登録アプリと、更新・配信・退避の記録。'),summary(x),nextActions(x));
   
   m.append(el('p','台帳は共有設定、更新履歴はこの端末の記録です。公開版の照会は、対応するapp-info.jsonの確認だけです。全資産の配信一致・バックアップの現存・他端末の動作は別途確認してください。','muted'));
   const controls=panel(),s=el('input'),select=el('select'),list=el('div',undefined,'manage-list'),count=el('p','','muted');
   s.placeholder='名称・カテゴリー・開発メモを検索';s.setAttribute('aria-label','アプリを検索');
   select.setAttribute('aria-label','アプリの絞り込み');
   for(const [v,t] of [['all','すべて'],['tasks','未完了タスクあり'],['pending','更新・配信要確認'],['missing','登録情報要確認'],['running','運用中'],['dev','開発中・保留']]){
     const o=el('option',t);o.value=v;select.append(o);
   }
   const draw=()=>{
     const q=s.value.trim().toLowerCase(),f=select.value||'all';
     const items=x.items.filter(i=>[i.a.name,i.a.category,i.a.memo,i.a.history].join(' ').toLowerCase().includes(q)&&
       (f==='all'||f==='tasks'&&Work.tasks(i.a).some(t=>t.status!=='完了')||f==='pending'&&(i.pending.length||i.need)||f==='missing'&&i.missing||f==='running'&&i.a.status==='運用中'||f==='dev'&&['開発中','公開保留','保留'].includes(i.a.status)));
     count.textContent=items.length+' / '+x.items.length+'件';
     list.replaceChildren(...items.map(card));
     if(!items.length)list.append(el('p','該当アプリはありません。','empty'));
   };
   s.oninput=draw;select.onchange=draw;count.setAttribute('role','status');
   controls.append(s,select,count,actions(button('＋ アプリ登録',()=>editApp(),'primary'),button('企画を作る',()=>go('BUILDER')),button('自動診断を開く',()=>go('TEST')),button('DEV CENTERへ',()=>go('DEV'))));
   m.append(controls,list);draw();
 }
 return {screen,overview,model,metadataTarget,checkInfo,fetchVersion};
})();
