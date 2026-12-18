'use strict';
// Local diagnostics. Only synthetic records enter the test storage or report.
const PT=(()=>{
 const key='personal-os:diagnostics:v3.3',build='3.3';
 const manual={
  basic:'PC・iPhone・iPadで起動し、表示版と登録内容を確認',
  ui:'変更画面を開き、縦横の表示、タップとPCのクリックを確認',
  data:'３端末の検証用コピーで保存・再起動・バックアップ復元・競合停止を確認',
  update:'テスト専用の公開先で認証、退避、配信照合、復旧を確認',
  cache:'オンラインで全タブを閉じて開き直し、切替後にオフライン起動を確認',
  docs:'変更は資料のみ。記載内容とリンクを確認',
  other:'対象アプリの変更機能を架空データで確認。保存や通信への影響も確認'
 };
 function scope(paths){
  if(!paths)return ['basic','ui','data','update','cache'];
  if(!paths.length)return [];
  if(paths.every(p=>/\.md$/i.test(p)))return ['docs'];
  const out=new Set(['basic']);
  for(const path of paths){
   const n=path.split('/').pop().toLowerCase();
   if(n.endsWith('.md'))continue;
   if(/\.(css|png|svg|ico|webp|jpe?g)$/.test(n))out.add('ui');
   else if(['sw.js','manifest.json','app-info.json'].includes(n))out.add('cache');
   else if(['automation.js','publish.js','release.js','update.js','meru-guard.js'].includes(n)){out.add('update');out.add('ui');out.add('data')}
   else if(['data.js','sync-core.js','drive-backup.js'].includes(n))out.add('data');
   else {out.add('ui');out.add('data');out.add('other');if(['app.js','index.html'].includes(n))out.add('update')}
  }
  return [...out];
 }
 function checklist(paths){
  const box=el('div',undefined,'pt-list');
  box.append(el('h3','実機で確認すること'),el('p',paths===null?'差分未確認のため基本項目を表示。':'変更 '+paths.length+'件からの目安。候補版の動作確認は別途必要です。','muted'));
  for(const k of scope(paths))box.append(el('p','・'+manual[k]));
  if(paths?.length===0)box.append(el('p','変更ファイルはありません。'));
  return box;
 }
 const sample=()=>validate({formatVersion:4,revision:'lab',apps:[{id:'test-only',name:'試験',category:'検証'}],categories:['検証'],files:[],ideas:[],actions:[],plans:[],theme:'dark'});
 const ok=x=>{if(!x)throw Error('check')};
 const rejects=fn=>{try{fn()}catch{return true}return false};
 async function delivery(offline){
  const sha='a'.repeat(40),hash='b'.repeat(64),bytes=new Uint8Array([1,2]);
  const r={appId:'personal-os-drive-test',repo:'cadagaja-max/personal-os-drive-test',releaseProtocol:1,publicStatus:'公開済み',base:sha,oldTree:sha,candidate:sha,candidateTree:sha,hashes:{update:hash,source:hash,settings:hash},updateId:'test',sourceId:'test',settingsId:'test'};
  const asset={path:'index.html',type:'blob',size:2,sha:await AO.blobSHA(bytes)};
  let saved;
  await PR.pages(r,{head:async()=>sha,commit:async()=>({tree:{sha}}),tree:async()=>({tree:[asset]}),fetchPages:async()=>{if(offline)throw Error('offline');return bytes},blobSHA:AO.blobSHA,save:x=>saved=x,log:()=>{}});
  ok(saved.pagesStatus===(offline?'配信未一致':'配信一致')&&saved.pagesCount===(offline?'0/1':'1/1'))
 }
 const tests=[
 ['MERUの通常JSON・空端末・同額の内容差・旧形式の往復','販売データを変更せず元の控えを保管してください。',MeruCheck.test33],
 ['停止時の端末記録と世代差の判定','３台の版・世代・アプリ数を確認してください。',Sync28.vault.test32],
 ['停止状況の変化検出と確認間隔','手動で停止状況を確認してください。',Sync28.vault.test31],
 ['停止記録の再読込と検証エラー時の即時停止','送信せず停止状況を確認してください。',Sync28.vault.test297],
 ['一括停止の３台確認と別指示の拒否','更新を保留してください。',Sync28.vault.test296],
 ['MERU VIEWの履歴・分岐・明細差分','共有更新を保留してください。',Sync28.vault.check06],
 ['MERU VIEWの３台照合・改変と未承認の拒否','販売明細の共有を保留してください。',Sync28.vault.check05],
 ['登録アプリの起動案内の判定','いつものアプリアイコンから起動してください。',()=>{const u='https://example.org/',phone={userAgent:'iPhone'};ok(needsLaunchGuide(u,phone)&&needsLaunchGuide(u,{platform:'MacIntel',maxTouchPoints:5})&&!needsLaunchGuide(u,{platform:'MacIntel',maxTouchPoints:0})&&!needsLaunchGuide(u,{platform:'Win32',maxTouchPoints:10})&&!needsLaunchGuide('shortcuts://run-shortcut',phone))}],
 ['復帰後の再照合と回数制限','接続を確認し手動で照合してください。',Sync28.vault.retryTests],
 ['競合・認証切れ・手動操作の再試行禁止','自動同期を止めて状態を確認してください。',Sync28.vault.stopTests],
 ['３台限定の鍵配布・別鍵と改変の拒否','暗号化同期を停止してください。',Sync28.vault.test],
 ['世代統合と競合時の停止','元設定を退避してください。',Sync28.vault.testMerge],
 ['端末署名・誤承認の拒否・入れ替え','端末の登録を保留してください。',Sync28.deviceTests],
 ['暗号化・復号と不正データ拒否（12項目）','同期移行を保留してください。',async()=>ok(await Sync28.selftest()===12)],
 ['３端末の設定統合と競合停止','旧同期を維持してください。',Sync28.simulate],
 ['模擬配信の一致判定','更新を保留し、配信照合の処理を確認してください。',()=>delivery(false)],
 ['模擬通信断での誤判定防止','公開を再実行せず、配信状態を確認してください。',()=>delivery(true)],
 ['画面と読込ファイルの版','オンラインで母艦をすべて閉じ、開き直してください。',()=>{
   const refs=[...document.querySelectorAll('script[defer][src],link[rel=stylesheet]')].map(x=>x.getAttribute('src')||x.getAttribute('href')).filter(x=>!x.includes('://'));
   ok(VERSION===build&&$('versionLabel').textContent.endsWith('v'+build)&&refs.length===17&&refs.includes("meru-check.js?v="+build)&&refs.includes('sync28.js?v='+build)&&Sync28.version===build&&refs.every(x=>x.endsWith('?v='+build))&&refs.includes('personal-test.js?v='+build));
 }],
 ['現在の画面幅と操作ボタン','向きと表示倍率を確認し、はみ出す画面を控えてください。',()=>{
   ok(document.documentElement.scrollWidth<=innerWidth+1&&['askMomo','mode','ptStart'].every(id=>$(id)?.getBoundingClientRect().width>0));
   let n=0;const b=button('試験',()=>n++);b.disabled=true;b.click();b.disabled=false;b.click();ok(n===1)
 }],
 ['旧設定形式１〜４の読込','設定を上書きせず、更新元の版を確認してください。',()=>{
   for(let i=1;i<=4;i++){const a=sample();a.formatVersion=i;ok(validate(a).apps[0].id==='test-only')}
 }],
 ['登録・変更・削除と読戻し','空き容量とブラウザの保存許可を確認してください。',()=>{
   const k='personal-os:probe:'+uid(),x=sample();ok(localStorage.getItem(k)===null);
   try{
    localStorage.setItem(k,JSON.stringify(x));const a=validate(JSON.parse(localStorage.getItem(k)));
    ok(a.apps[0].name==='試験');a.apps[0].name='変更済';localStorage.setItem(k,JSON.stringify(a));
    ok(validate(JSON.parse(localStorage.getItem(k))).apps[0].name==='変更済');
   }finally{localStorage.removeItem(k)}
   ok(localStorage.getItem(k)===null)
 }],
 ['設定バックアップの復元','元データを維持し、バックアップの形式を確認してください。',()=>{
   const a=sample();a.apps[0].history='【開発｜進行中｜中｜改善】 検証';const raw=JSON.stringify(a);
   const restored=validate(JSON.parse(raw));ok(JSON.stringify(restored)===raw&&Work.tasks(restored.apps[0]).length===1)
 }],
 ['重複IDと不正な設定の拒否','取り込みを中止し、設定の形式を確認してください。',()=>{
   const a=sample();ok(rejects(()=>validate({...a,apps:a.apps.concat(a.apps)}))&&rejects(()=>validate({...a,formatVersion:99})))
 }],
 ['異なる変更の統合','同期を保留し、端末ごとに設定を退避してください。',()=>{
   const a=sample(),b=sample();a.apps[0].favorite=true;b.apps[0].memo='B';
   const r=DC.mergeSettings(sample(),a,b);ok(!r.conflicts.length&&r.merged.apps[0].favorite&&r.merged.apps[0].memo==='B')
 }],
 ['同じ項目の競合検出','同期を保留し、競合した項目を確認してください。',()=>{
   const a=sample(),b=sample();a.apps[0].memo='A';b.apps[0].memo='B';
   ok(DC.mergeSettings(sample(),a,b).conflicts.some(x=>!x.choice))
 }],
 ['更新ZIPの作成と読戻し','ブラウザのZIP対応と安全な接続を確認してください。',async()=>{
   const z=BC.zip({'index.html':'<title>Test</title>','app-info.json':JSON.stringify({formatVersion:1,appId:'lab',version:'1.0'})});
   const result=await UC.parse(new File([z],'test.zip'));ok(result.entries.length===2&&result.info.appId==='lab')
 }],
 ['更新差分とパス衝突の検出','候補を作成せずZIP内のファイル名を確認してください。',()=>{
   const p={entries:[{path:'a.js',sha:'a'},{path:'b.js',sha:'b'}]},t={tree:[{path:'a.js',type:'blob',mode:'100644',sha:'z'}]};
   ok(AO.diff(p,t).map(x=>x.kind).join()==='変更,追加');t.tree[0].path='A.js';ok(rejects(()=>AO.diff(p,t)))
 }]
 ];
 let running=false,last=null,notice='',refresh=()=>{};
 function read(){
  const rows=JSON.parse(localStorage.getItem(key)||'[]');
  if(!Array.isArray(rows)||rows.some(r=>!r||!Number.isSafeInteger(r.time)||!Number.isFinite(new Date(r.time).valueOf())||!Number.isInteger(r.width)||!Array.isArray(r.bits)||r.bits.length!==tests.length||r.bits.some(x=>typeof x!=='boolean')))throw Error();
  return rows.slice(0,10)
 }
 const score=r=>r.bits.filter(Boolean).length+' / '+tests.length+' 合格';
 const stamp=r=>new Date(r.time).toLocaleString('ja-JP')+' · '+r.width+'px';
 async function run(){
  if(running)return;
  running=true;last=null;notice='';refresh();
  try{
   await new Promise(resolve=>setTimeout(resolve,80));
   const bits=[];
   for(const [,,fn] of tests){try{await fn();bits.push(true)}catch{bits.push(false)}}
   last={time:Date.now(),width:innerWidth,bits};
   try{localStorage.setItem(key,JSON.stringify([last,...read()].slice(0,10)))}catch{notice='履歴を保存できません。今回の結果は画面からコピーできます。'}
  }finally{running=false;refresh()}
 }
 function report(r){
  return ['PERSONAL TEST / PERSONAL OS v'+build,stamp(r),score(r),...tests.map(([name,hint],i)=>name+' '+(r.bits[i]?'合格':'要確認 '+hint)),'母艦の架空データ診断のみ。実Drive・GitHub・端末間通信・更新候補は未検証。','次の操作を教えてください。'].join('\n')
 }
 function screen(m){
  const main=panel(),past=panel(),tasks=panel(checklist(AO.testPaths()));
  m.append(...head('PERSONAL TEST','この端末で動いている母艦を診断'),main,tasks,past,actions(button('DEV CENTERへ',()=>go('DEV'))));
  refresh=()=>{
   if(!main.isConnected)return;
   const start=button(running?'診断中…':'一括テスト開始',run,'primary');start.id='ptStart';start.disabled=running;
   const status=el('h3',running?'確認しています…':last?score(last):'自動診断 · '+tests.length+'項目');status.setAttribute('role','status');
   main.replaceChildren(status,el('p','架空データで保存・復元と同期の判定を確認します。登録内容は変更しません。実通信・他アプリ・更新候補の動作は対象外です。','muted'),start);
   if(last){
    main.append(el('p',stamp(last),'muted'));
    tests.forEach(([name,hint],i)=>{
     const pass=last.bits[i],row=el('div',undefined,'pt-row');row.append(el('span',name),el('strong',pass?'合格':'要確認',pass?'pt-ok':'pt-fail'));main.append(row);
     if(!pass)main.append(el('p',hint,'pt-fail'))
    });
    const msg=el('p','','muted');msg.setAttribute('role','status');
    const r=last,copy=button('ももに相談する結果をコピー',async()=>{
     copy.disabled=true;
     try{await navigator.clipboard.writeText(report(r));msg.textContent='コピーしました。内容を確認してチャットに貼り付けてください。'}
     catch{const box=el('textarea');box.readOnly=true;box.value=report(r);msg.textContent='下の結果を選択してコピーしてください。';msg.append(box);box.select()}
     finally{copy.disabled=false}
    });
    main.append(actions(copy),msg);
   }
   past.replaceChildren(el('h3','このブラウザの履歴 · 最新10回'));
   if(notice)past.append(el('p',notice,'pt-fail'));
   try{
    const rows=read();if(!rows.length)past.append(el('p','まだ記録がありません。','muted'));
    for(const r of rows){const d=el('details');d.append(el('summary',stamp(r)+'　'+score(r)),el('p',tests.filter((_,i)=>!r.bits[i]).map(t=>t[0]).join('、')||'全項目合格'));past.append(d)}
   }catch{past.append(el('p','履歴が読み取れません。既存の記録は保持しています。','pt-fail'))}
  };
  refresh()
 }
 function afterUpdate32(){
  try{
   if(!AO.delivered32()||read().length||document.hidden||storageWarning||page!=='HOME')return;
   mode='dev';go('TEST');if($('ptStart'))run()
  }catch{toast('DEVのPERSONAL TESTで手動診断してください。')}
 }
 return {afterUpdate32,screen,scope,checklist,isBusy:()=>running}
})();
