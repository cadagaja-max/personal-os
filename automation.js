'use strict';
// Candidate preparation is separate from explicit PR release. Never stores access tokens.
const AO=(()=>{
 const KEY='personal-os:automation-journal:v1', TEST='cadagaja-max/personal-os-drive-test', OWNER='cadagaja-max/', SHA=/^[a-f0-9]{40}$/, LIMIT=20*1024*1024;
 const enc=new TextEncoder(), dec=new TextDecoder('utf-8',{fatal:true});
 let busy=false, pkg=null, dest=null, pat='', plan=null, reviewed=false, logs=[], history=[], storageOK=true, managementIncomplete=false, rootAtPlan='', tokenAtPlan='', meruProof=null, meruConfirmed=false;
 const assert=(v,m)=>{if(!v)throw Error(m)};
 try{const r=JSON.parse(localStorage.getItem(KEY)||'[]');assert(Array.isArray(r),'履歴不正');history=r.filter(x=>x&&/^cadagaja-max\/[\w.-]+$/.test(x.repo)&&/^pos-auto-[a-z0-9-]+$/.test(x.branch)&&SHA.test(x.base)&&SHA.test(x.oldTree)&&SHA.test(x.candidate)).slice(0,40);managementIncomplete=history.length!==r.length}catch{storageOK=false}
 const STEPS=['更新ZIPの退避・照合','現行ソースの取得・退避・照合','母艦設定の退避・照合','候補データ・コミットの作成','候補ブランチの登録・照合','mainの状態確認'];let progress=null, feedback='', checking=false, cancelled=false;
 function advance(n,detail=''){if(progress){progress.done=n;progress.detail=detail;if(page==='AUTOMATION')render()}}
 function progressView(){const p=el('div',undefined,'auto-progress');p.setAttribute('role','status');p.setAttribute('aria-live','polite');if(!progress){p.append(el('p',busy?'処理中：接続・検査・復旧等を実行しています。':'一括処理を開始すると工程ごとの進捗が表示されます。','muted'));return p}const q=progress,bar=el('progress');bar.max=STEPS.length;bar.value=q.done;bar.setAttribute('aria-label','完了した工程数');p.append(el('strong',q.status+' · '+q.done+' / '+STEPS.length+' 工程'),bar);for(let i=0;i<STEPS.length;i++){const text=i<q.done?'完了':i===q.done&&q.status==='処理中'?'処理中':i===q.done&&q.status==='停止・要確認'?'要確認':'未実行';const r=el('div',undefined,'auto-step');r.append(el('span',(i+1)+'. '+STEPS[i]),el('span',text,'step-status '+(i<q.done?'done':text==='処理中'?'running':text==='要確認'?'warning':'')));p.append(r)}if(q.detail)p.append(el('small',q.detail,'ui-hint'));return p}
 const isBusy=()=>busy;
 function record(r){assert(storageOK,'履歴保存不可');const n=[{...r},...history.filter(x=>x.branch!==r.branch)];if(n.length>40){const proof=n.find(isVerifiedTest);if(proof&&n.indexOf(proof)>=40){n.splice(n.indexOf(proof),1);n.splice(39,0,proof)}const drop=n.slice(40);assert(!drop.some(x=>['作成結果未確定','復旧結果未確定'].includes(x.status)||['公開結果未確定','公開復旧結果未確定','外部変更・要確認'].includes(x.publicStatus)),'未確定履歴を保持するため上限で停止しました');n.length=40}localStorage.setItem(KEY,JSON.stringify(n));history=n}
 function log(s){logs.push(new Date().toLocaleTimeString('ja-JP')+' '+s);if(logs.length>80)logs.shift();if(page==='AUTOMATION')render()}
 function clear(){plan=null;reviewed=false;rootAtPlan=tokenAtPlan=''}
 function repoOf(a){try{const u=new URL(a.repo);const p=u.pathname.split('/').filter(Boolean);return u.origin==='https://github.com'&&!u.username&&!u.password&&p.length>=2&&p.slice(0,2).every(x=>/^[\w.-]+$/.test(x))?p.slice(0,2).join('/'):''}catch{return ''}}
 function target(info,apps){assert(info?.formatVersion===1&&info.repository&&/^cadagaja-max\/[\w.-]+$/.test(info.repository),'app-info.json に対象リポジトリが必要です');if(info.appId==='personal-os-drive-test'){assert(info.repository===TEST,'テスト対象不一致');return {id:info.appId,name:'接続テスト専用',repo:TEST,test:true}}const a=apps.find(a=>a.id===info.appId);assert(a,'開発台帳に対象アプリを登録してください');const registered=repoOf(a)||(a.id==='personal-os'?'cadagaja-max/personal-os':'');assert(registered===info.repository&&registered!==TEST,'台帳とZIPの更新先が一致しません');return {id:a.id,name:a.name,repo:registered,test:false}}
 function sameTarget(){try{return !!pkg&&!!dest&&JSON.stringify(target(pkg.info,state.apps))===JSON.stringify(dest)}catch{return false}}
 async function run(fn){if(busy||driveBusy||UC.legacyBusy()){toast('別の処理中です。完了後に再操作してください。');return}busy=true;feedback='処理中';render();try{await fn();feedback=cancelled?'照合中止：公開状態は履歴で確認':'処理完了。履歴・ログを確認してください'}catch(e){if(progress?.status==='処理中'){progress.status='停止・要確認';progress.detail=e.message}feedback='停止・要確認：'+e.message;log(feedback);toast('処理を停止しました。ログを確認してください。')}finally{busy=false;checking=false;cancelled=false;render();DC.queue();if(page==='AUTOMATION')window.scrollTo(0,0)}}
 async function gh(repo,path,method='GET',body){assert(pat&&/^cadagaja-max\/[\w.-]+$/.test(repo),'GitHub接続が必要');assert(repo===dest?.repo,'接続対象が一致しません');const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),30000);try{const r=await fetch('https://api.github.com/repos/'+repo+path,{method,headers:{Authorization:'Bearer '+pat,Accept:'application/vnd.github+json','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:ctl.signal});assert(r.ok,'GitHub HTTP '+r.status+'（'+method+'）');return await r.json()}finally{clearTimeout(tm)}}
 const headOf=(repo,b='main')=>gh(repo,'/git/ref/heads/'+b).then(x=>{assert(SHA.test(x.object?.sha),'HEAD不正');return x.object.sha});
 const commit=(repo,s)=>gh(repo,'/git/commits/'+s);
 const tree=(repo,s)=>gh(repo,'/git/trees/'+s+'?recursive=1');
 const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
 async function blobSHA(bytes){const h=enc.encode('blob '+bytes.length+'\0'),b=new Uint8Array(h.length+bytes.length);b.set(h);b.set(bytes,h.length);return hex(await crypto.subtle.digest('SHA-1',b))}
 function b64(b){let s='';for(let i=0;i<b.length;i+=16384)s+=String.fromCharCode(...b.subarray(i,i+16384));return btoa(s)}
 async function bytesOf(repo,e){const x=await gh(repo,'/git/blobs/'+e.sha);assert(x.sha===e.sha&&x.encoding==='base64'&&typeof x.content==='string'&&x.content.length<=LIMIT*2,'blob形式不正');const b=Uint8Array.from(atob(x.content.replace(/\s/g,'')),c=>c.charCodeAt(0));assert(b.length===e.size&&await blobSHA(b)===e.sha,'現行ソースのSHA不一致');return b}
 function files(t){assert(!t.truncated&&Array.isArray(t.tree),'ソース一覧が省略されています');const a=t.tree.filter(x=>x.type!=='tree');assert(a.length<=100&&a.every(e=>e.type==='blob'&&e.mode==='100644'&&SHA.test(e.sha)&&Number.isInteger(e.size)&&e.size>=0&&e.path.length<=240&&/^[A-Za-z0-9_./-]+$/.test(e.path)&&e.path.split('/').every(p=>p&&p!=='.'&&p!=='..'))&&a.reduce((n,e)=>n+e.size,0)<=LIMIT,'現行ソースがバックアップ上限または非対応形式を超えています');return a}
 function diff(p,t){const map=new Map(t.tree.map(x=>[x.path.toLowerCase(),x]));const changes=[];for(const f of p.entries){const old=map.get(f.path.toLowerCase());assert(!old||(old.path===f.path&&old.type==='blob'&&old.mode==='100644'),'既存パス衝突：'+f.path);const parts=f.path.split('/');for(let i=1;i<parts.length;i++){const k=parts.slice(0,i).join('/'),v=map.get(k.toLowerCase());assert(!v||(v.path===k&&v.type==='tree'),'親パス衝突：'+k)}if(!old||old.sha!==f.sha)changes.push({...f,kind:old?'変更':'追加'})}return changes}
 function equalTree(old,changes,actual){if(actual.truncated)return false;const a=new Map(old.tree.filter(x=>x.type!=='tree').map(e=>[e.path,[e.type,e.mode,e.sha].join(':')]));for(const e of changes)a.set(e.path,['blob','100644',e.sha].join(':'));const b=actual.tree.filter(x=>x.type!=='tree');return b.length===a.size&&b.every(e=>a.get(e.path)===[e.type,e.mode,e.sha].join(':'))}
 async function load(file){progress=null;pkg=null;dest=null;pat='';meruProof=null;meruConfirmed=false;clear();const p=await UC.parse(file);const d=target(p.info,state.apps);p.digest=await LC.hash(file);pkg=p;dest=d;if(!d.test)returnZip=null;log('ZIP検査済：'+d.name+' / v'+p.info.version+' / '+p.entries.length+'件')}
 async function importFile(file){if(busy||driveBusy||UC.legacyBusy())return;if(pkg&&!confirm('取込中のZIPを置き換えますか？'))return;mode='dev';go('AUTOMATION');await run(()=>load(file))}
 async function connect(value){assert(dest&&/^github_pat_[A-Za-z0-9_]+$/.test(value),'対象専用のFine-grained tokenを入力');pat=value;clear();try{const r=await gh(dest.repo,'');assert(r.full_name===dest.repo&&r.default_branch==='main'&&r.private===false,'公開リポジトリ・mainの一致を確認できません');assert(r.permissions?.push===true,'書き込み権限を確認できません');await headOf(dest.repo);log('GitHub接続：'+dest.repo)}catch(e){pat='';throw e}}
 const infoForMeru=i=>i?.appId==='meru-stats'&&i.repository==='cadagaja-max/meru-stats'&&i.dataSchemaVersion===1&&i.launchUrl==='https://cadagaja-max.github.io/meru-stats/';
 const isMeru=()=>dest?.id==='meru-stats'&&dest.repo==='cadagaja-max/meru-stats';
 async function inspect(){assert(sameTarget()&&pat&&connected()&&driveReady&&!storageWarning,'対象・GitHub・Drive接続と端末保存を確認');clear();const repo=dest.repo,b=await headOf(repo),c=await commit(repo,b),t=await tree(repo,c.tree.sha),entries=files(t);let currentVersion='テスト';if(!dest.test){const old=entries.find(e=>e.path==='app-info.json');assert(old,'現行アプリにapp-info.jsonがありません。個別連携が必要');const info=JSON.parse(dec.decode(await bytesOf(repo,old)));assert(info.formatVersion===1&&info.appId===dest.id&&info.repository===repo&&typeof info.version==='string','現行メタデータ不一致');assert(info.dataSchemaVersion===pkg.info.dataSchemaVersion,'データ形式変更は個別の移行確認が必要');assert(pkg.entries.some(e=>e.path==='index.html')&&pkg.entries.some(e=>e.path==='app-info.json'),'必須ファイルがありません');currentVersion=info.version}if(dest.id==='meru-stats'){assert(infoForMeru(pkg.info)&&currentVersion&&['index.html','app-info.json','drive-backup.js','sync-core.js','sw.js','manifest.json'].every(k=>pkg.entries.some(e=>e.path===k)),'MERU STATSの同期対応済み完全ZIP（形式1）が必要です');}const changes=diff(pkg,t);assert(await headOf(repo)===b,'mainが変化しました。再確認してください');plan={base:b,oldTree:c.tree.sha,t,entries,changes,currentVersion};rootAtPlan=root;tokenAtPlan=token;log('差分確認：'+changes.length+'件（削除なし）')}
 async function store(file,dir){assert(file.size<=LIMIT,'退避ファイルが20MB超');const r={appId:dest.id,dir,file,sha:await LC.hash(file),version:dir==='Updates'?pkg.info.version:''};return LC.storeOne(r)}
 function syncForUpdate(){const x=DC.inspect();return {...x,meta:{...x.meta,enabled:x.meta.enabled||Sync28.vault.auto()&&!Sync28.vault.safe296()},blocked:x.blocked||Sync28.vault.running()||Sync28.vault.paused296()&&!Sync28.vault.safe296()}}
 async function execute(){assert(!Sync28.vault.running(),'暗号化同期が完了するまで待ってください。');if(Sync28.vault.active())assert(confirm('更新用の母艦設定バックアップは従来どおり非共有Driveに暗号化せず保存されます。続行しますか？'),'更新を中止しました');progress={done:0,status:'処理中',detail:'事前条件を確認しています。'};advance(0);assert(sameTarget()&&plan&&reviewed&&pat&&plan.changes.length&&connected()&&driveReady&&root===rootAtPlan&&token===tokenAtPlan&&!storageWarning&&storageOK,'再度差分と接続を確認してください');const p=plan,repo=dest.repo;if(dest.id==='personal-os'&&Sync28.vault.active()){await Sync28.vault.gate296();assert(!syncForUpdate().blocked&&!syncForUpdate().meta.enabled,'DATAで停止状態を確認してください。')}if(isMeru()){assert(meruConfirmed&&MG.valid(meruProof)&&!syncForUpdate().meta.enabled,'MERUのバックアップ照合・全端末同期OFFの確認が必要');await MG.verify(meruProof);await MG.storage()}assert(!history.some(r=>r.repo===repo&&(['作成結果未確定','復旧結果未確定'].includes(r.status)||['公開結果未確定','公開復旧結果未確定','外部変更・要確認'].includes(r.publicStatus))),'未確定の履歴があります。状態確認を先に実行');const revision=state.revision,expectedRoot=rootAtPlan,expectedToken=tokenAtPlan;assert(await headOf(repo)===p.base,'mainが変更されました。差分を再確認');const f=await store(pkg.file,'Updates');log('更新ZIPの退避・読み戻し確認');advance(1,'現行ソースを取得しています。');const source=Object.create(null);for(const e of p.entries)source[e.path]=await bytesOf(repo,e);const backup=new File([BC.zip(source)],dest.id+'_source_'+p.base.slice(0,12)+'.zip',{type:'application/zip'});const s=await store(backup,'Sources');log('現行ソース全体を退避・読み戻し確認');advance(2,'母艦設定を退避しています。');const raw=JSON.stringify(state,null,2),setting=new File([raw],'PERSONAL_OS_settings_'+revision+'.json',{type:'application/json'});const own=state.apps.find(a=>a.id==='personal-os');assert(own,'母艦の登録情報がありません');const saved=await LC.storeOne({appId:own.id,dir:'Backups',file:setting,sha:await LC.hash(setting),version:''});log('母艦設定の退避・読み戻し確認（同期先は変更しません）');advance(3,'候補データを作成しています。');assert(state.revision===revision&&sameTarget()&&connected()&&root===rootAtPlan&&token===tokenAtPlan&&await headOf(repo)===p.base,'バックアップ中に状態が変化。候補作成を中止');const entries=[];for(const x of p.changes){const b=await gh(repo,'/git/blobs','POST',{content:b64(x.bytes),encoding:'base64'});assert(b.sha===x.sha,'blob SHA不一致');entries.push({path:x.path,mode:'100644',type:'blob',sha:x.sha})}const t=await gh(repo,'/git/trees','POST',{base_tree:p.oldTree,tree:entries});assert(SHA.test(t.sha)&&equalTree(p.t,entries,await tree(repo,t.sha)),'候補ツリーに想定外の差分');const c=await gh(repo,'/git/commits','POST',{message:'PERSONAL OS candidate v'+pkg.info.version,tree:t.sha,parents:[p.base]});assert(SHA.test(c.sha),'候補コミット不正');advance(4,'候補ブランチを登録しています。');const r={repo,appId:dest.id,name:dest.name,version:pkg.info.version,previousVersion:p.currentVersion,branch:'pos-auto-'+Date.now()+'-'+uid().replace(/-/g,'').slice(0,8),base:p.base,oldTree:p.oldTree,candidate:c.sha,time:now(),status:'作成結果未確定',updateId:f.id,sourceId:s.id,settingsId:saved.id,releaseProtocol:isMeru()?2:1,...(isMeru()?{meruBackup:{...meruProof}}:{}),candidateTree:t.sha,hashes:{update:await LC.hash(pkg.file),source:await LC.hash(backup),settings:await LC.hash(setting)}};record(r);clear();assert(state.revision===revision&&sameTarget()&&connected()&&root===expectedRoot&&token===expectedToken&&await headOf(repo)===p.base,'mainまたは設定変更を検知。候補登録を中止');await gh(repo,'/git/refs','POST',{ref:'refs/heads/'+r.branch,sha:c.sha});assert(await headOf(repo,r.branch)===c.sha,'候補HEAD不一致');r.status='候補作成成功';record(r);log('候補作成成功：'+r.branch);advance(5,'mainの状態を確認しています。');const unchanged=await headOf(repo)===p.base;log(unchanged?'main変更なし確認':'mainは外部操作で変化。候補を公開しないでください');progress.status=unchanged?'候補作成完了':'停止・要確認';advance(6,unchanged?'main変更なし。正式公開はしていません。':'mainに外部変更があります。候補を公開しないでください。');toast(unchanged?'候補作成完了。正式公開はしていません。':'mainに外部変更があります。候補を公開しないでください。')}
 async function check(r){let h;try{h=await headOf(r.repo,r.branch)}catch(e){if(r.status==='作成結果未確定'&&e.message==='GitHub HTTP 404（GET）'){await headOf(r.repo);record({...r,status:'候補未作成（確認済み）'});log('候補ブランチが存在しません。再度差分を確認できます');return}throw e}const c=await commit(r.repo,h);const status=c.tree.sha===r.oldTree?'復旧済み':h===r.candidate?'候補確認済み':'想定外の変更・要確認';record({...r,status});log(status+'：'+r.branch)}
 async function rollback(r){assert(!PR.active(r),'公開履歴から復旧してください');assert(await headOf(r.repo,r.branch)===r.candidate,'候補HEADが変化しています');const c=await gh(r.repo,'/git/commits','POST',{message:'PERSONAL OS restore candidate',tree:r.oldTree,parents:[r.candidate]});assert(SHA.test(c.sha)&&await headOf(r.repo,r.branch)===r.candidate,'復旧先変更を検知');record({...r,status:'復旧結果未確定'});await gh(r.repo,'/git/refs/heads/'+r.branch,'PATCH',{sha:c.sha,force:false});assert(await headOf(r.repo,r.branch)===c.sha&&(await commit(r.repo,c.sha)).tree.sha===r.oldTree,'復旧結果を確認できません');record({...r,status:'復旧済み'});log('候補を復旧：元のツリー一致。main書き込みなし')}
 function isVerifiedTest(r){return r.repo===TEST&&r.appId==='personal-os-drive-test'&&r.publicStatus==='公開復旧済み'&&r.publishPagesVerified===true&&r.pagesStatus==='配信一致'}
 function testPassed(){return history.some(isVerifiedTest)}
 function releaseApi(r){const repo=r.repo;return {safe:()=>!!pat&&dest?.repo===repo&&connected()&&driveReady&&!storageWarning&&storageOK&&!managementIncomplete&&!syncForUpdate().meta.enabled&&!syncForUpdate().blocked&&(r.appId==='personal-os-drive-test'||sameTarget())&&(!MG.target(r)||meruConfirmed&&MG.valid(meruProof))&&!history.some(x=>x.branch!==r.branch&&x.repo===repo&&['公開結果未確定','公開復旧結果未確定','外部変更・要確認'].includes(x.publicStatus)),verifyMeru:async row=>{assert(meruConfirmed&&MG.valid(meruProof),'現在の販売データのバックアップを確認してください');await MG.verify(row.meruBackup);if(meruProof.id!==row.meruBackup.id||meruProof.sha!==row.meruBackup.sha)await MG.verify(meruProof)},testPassed,head:b=>headOf(repo,b),commit:s=>commit(repo,s),tree:s=>tree(repo,s),checkPause:()=>Sync28.vault.gate296(),patch:s=>gh(repo,'/git/refs/heads/main','PATCH',{sha:s,force:false}),makeRestore:body=>gh(repo,'/git/commits','POST',body),readBackup:async id=>(await api('drive/v3/files/'+encodeURIComponent(id)+'?alt=media')).blob(),hash:LC.hash,blobSHA,save:record,log,fetchPages:async url=>{const u=new URL(url);u.searchParams.set('pos_verify',Date.now()+'-'+uid());const ctl=new AbortController(),tm=setTimeout(()=>ctl.abort(),15000);try{const res=await fetch(u.href,{cache:'no-store',credentials:'omit',redirect:'error',signal:ctl.signal});if(!res.ok)return null;const bytes=new Uint8Array(await res.arrayBuffer());return bytes.length<=LIMIT?bytes:null}finally{clearTimeout(tm)}}}}
 function applyLedger(r){if(r.pagesStatus!=='配信一致'||r.repo===TEST)return;const a=state.apps.find(x=>x.id===r.appId);const v=r.pagesVersion;if(!a||!v|| (repoOf(a)!==r.repo&&!(a.id==='personal-os'&&!repoOf(a))))return;DC.beforeWrite();if(a.version!==v||a.status!=='運用中'){a.version=v;a.status='運用中';a.updated=now();persist();log('台帳反映：'+a.name+' v'+v)}}
 async function verifyPages(r,a){checking=true;cancelled=false;const deadline=Date.now()+180000;let n=r;try{for(let i=1;i<=6&&!cancelled&&Date.now()<deadline;i++){feedback='Pages照合 '+i+'/6';render();n=await PR.pages(n,{...a,stop:()=>cancelled||Date.now()>=deadline,progress:(x,y)=>{feedback='Pages照合 '+i+'/6：'+x+'/'+y;render()}});if(n.pagesStatus==='配信一致'){applyLedger(n);return n}if(cancelled||i===6||Date.now()>=deadline)break;for(let j=0;j<10&&!cancelled&&Date.now()<deadline;j++)await new Promise(resolve=>setTimeout(resolve,1000))}log(cancelled?'照合を中止しました。mainは変更していません。':'配信未一致・時間上限：履歴から再照合してください。');if(!cancelled)throw Error('配信未一致・時間上限。公開を再実行せず、履歴から再照合してください。');return n}finally{checking=false}}
 function approve(repo){const value=prompt('誤操作防止：次の owner/repo を完全一致で入力してください。\n'+repo,'');if(value===repo)return true;feedback=value===null?'承認を中止しました':'リポジトリ名不一致：'+repo+' を入力してください';log(feedback);toast(feedback);return false}
 function releasePanel(r){const p=el('div',undefined,'record');if(!PR.eligible(r)){p.append(el('small','正式公開は対応版で作成した対象候補のみ。MERU STATSはv2.2以降のバックアップ証跡付き候補に限定。','ui-hint'));return p}const a=releaseApi(r),test=r.repo===TEST,ready=!busy&&a.safe(),publication=PR.active(r),validCandidate=['候補作成成功','候補確認済み'].includes(r.status),canPublish=validCandidate&&(!r.publicStatus||r.publicStatus==='公開未反映')&&(test||testPassed());p.append(el('strong',test?'テストリポジトリの公開検証':r.name+' 本番公開（明示承認）'),el('p','GitHub：'+(r.publicStatus||'公開保留')+' ／ Pages：'+(r.pagesStatus||'未確認')+(r.pagesCount?' '+r.pagesCount:''),'muted'));if(sameZip(r)&&!test&&!testPassed())p.append(el('small','先にこの端末でテスト公開・Pages配信・復旧・再配信を確認してください。','ui-hint'));const buttons=actions();const pub=button(test?'テストmainに反映':'候補を正式公開',()=>{if(!confirm('対象：'+r.repo+'\n候補：'+r.candidate+'\n公開候補の内容・動作とデータ互換性を確認済みですか？ mainを更新します。Pagesへの配信は別確認です。'))return;if(!approve(r.repo))return;if(!sameZip(r)){toast('同じ更新ZIPを選び直してください');return}run(async()=>verifyPages(await PR.publish(r,a),a))},'primary');pub.disabled=!ready||!canPublish||!sameZip(r);const check=button('公開状態を確認',()=>run(()=>PR.reconcile(r,a)));check.disabled=busy||!pat||dest?.repo!==r.repo||!publication;const pagesBtn=button('Pages配信を照合',()=>run(()=>verifyPages(r,a)),'primary');pagesBtn.disabled=busy||!pat||dest?.repo!==r.repo||!['公開済み','公開復旧済み'].includes(r.publicStatus);const rb=button(test?'テスト公開を復旧':'正式公開を復旧',()=>{if(confirm(r.repo+' のmainを公開前の内容に戻します。データは復元しません。')&&approve(r.repo))run(async()=>verifyPages(await PR.rollback(r,a),a))},'danger');rb.disabled=!ready||!['公開済み','公開復旧未反映'].includes(r.publicStatus);buttons.append(pub,check,pagesBtn,rb,button('対象リポジトリ名をコピー',async()=>{try{await navigator.clipboard.writeText(r.repo);toast('コピーしました')}catch{toast('コピー不可：'+r.repo)}}));p.append(buttons,el('small',!ready?'公開・復旧には対象専用PAT、Drive接続、自動同期OFFまたは３台の停止確認、未確定履歴なしが必要。':'公開は自動では行いません。候補版の同一URL先行利用は未対応。','ui-hint'));return p}
 function meruPanel(){const p=panel(el('h3','MERU STATS：販売データ保護'),el('p','全端末の自動同期をOFFにし、正常な端末で最新データを通常バックアップ保存・照合 → 照合・JSON取得。そのJSONを選択してください。Drive上の同一ファイルを読み戻してSHA-256・件数・金額を確認します。販売データをGitHubに送信しません。','muted'));const f=el('input');f.type='file';f.accept='.json,application/json';f.disabled=busy||!connected()||!driveReady;f.onchange=()=>{const file=f.files[0];if(!file)return;meruProof=null;meruConfirmed=false;run(async()=>{meruProof=await MG.check(file);log('MERU販売JSONのDrive照合成功：'+meruProof.count+'明細 / ¥'+meruProof.total.toLocaleString('ja-JP'))})};p.append(f);if(meruProof){p.append(el('strong','照合済み：'+meruProof.count+'明細 / ¥'+meruProof.total.toLocaleString('ja-JP')),link('照合したJSONをDriveで確認','https://drive.google.com/open?id='+encodeURIComponent(meruProof.id)));const c=el('input');c.type='checkbox';c.checked=meruConfirmed;c.disabled=busy;c.style.width='20px';c.style.height='20px';c.onchange=()=>{meruConfirmed=c.checked;render()};const l=el('label',undefined,'library-confirm');l.append(c,el('span','このJSONは現在の正常な販売データと一致し、母艦・MERU STATSの全端末の自動同期をOFFにした。更新・復旧が終わるまで編集しない。'));p.append(l)}else p.append(el('small','未照合：候補作成・正式公開・正式復旧はできません。','ui-hint'));p.append(el('small','コードの復旧と販売データの復元は別です。販売データの直接読み書き・自動復元は行いません。','ui-hint'));return p}
 // Only keep the selected file while this page is alive. No credentials in resume state.
 let returnZip=null;
 const sameZip=r=>!!pkg&&!!dest&&r.repo===dest.repo&&r.appId===dest.id&&r.version===pkg.info.version&&r.hashes?.update===pkg.digest;
 const unresolved=r=>['作成結果未確定','復旧結果未確定','想定外の変更・要確認'].includes(r.status)||['公開結果未確定','公開復旧結果未確定','外部変更・要確認'].includes(r.publicStatus);
 const waiting=r=>unresolved(r)||(['公開済み','公開復旧済み'].includes(r.publicStatus)&&r.pagesStatus!=='配信一致')||
   (r.repo===TEST&&r.publicStatus==='公開済み')||(['候補作成成功','候補確認済み'].includes(r.status)&&(!r.publicStatus||r.publicStatus==='公開未反映'));
 function practice(){
  if(busy||driveBusy||UC.legacyBusy())return;
  if(!confirm('このブラウザの公開・復旧テスト用ZIPを作ります。接続中のGitHubトークンと差分確認はリセットされます。この操作では公開しません。'))return;
  const original=pkg&&!dest.test?pkg.file:returnZip;
  const v='3.3-test-'+uid().replace(/-/g,'').slice(0,12);
  const data={formatVersion:1,appId:'personal-os-drive-test',name:'PERSONAL OS TEST',repository:TEST,version:v};
  const file=new File([BC.zip({'app-info.json':JSON.stringify(data),'pos-device-test.txt':'PERSONAL OS / '+v})],'PERSONAL_OS_device_test.zip',{type:'application/zip'});
  run(async()=>{returnZip=original;await load(file)});
 }
 async function resume(r){
  assert(connected()&&driveReady&&PR.eligible(r)&&/^[\w-]+$/.test(r.updateId),'Driveのフォルダと退避履歴を確認してください');
  const b=await (await api('drive/v3/files/'+encodeURIComponent(r.updateId)+'?alt=media')).blob();
  assert(b.size<=LIMIT&&await LC.hash(b)===r.hashes.update,'退避ZIPが履歴と一致しません。元のZIPを確認してください。');
  const f=new File([b],'verified-update.zip',{type:'application/zip'});
  const parsed=await UC.parse(f);
  assert(parsed.info?.appId===r.appId&&parsed.info.repository===r.repo&&parsed.info.version===r.version,'履歴と更新先が一致しません');
  target(parsed.info,state.apps);
  await load(f);log('退避ZIPを照合しました。公開・再送はしていません。');
 }
 function resumeButton(r){
  const b=button('退避ZIPで再開',()=>{
    if(confirm(r.repo+' v'+r.version+' の退避ZIPをDriveから読み込みます。GitHubの再接続が必要になります。公開や復元は行いません。'))run(()=>resume(r))
  });
  b.disabled=busy||driveBusy||!connected()||!driveReady||!PR.eligible(r)||sameZip(r);return b
 }
 function desk(){
  const passed=testPassed(),sync=syncForUpdate(),pending=history.find(unresolved)||history.find(waiting);
  const p=panel(el('h3','このブラウザの更新準備'));
  p.classList.add('device-desk');p.id='way-device';
  const grid=el('div',undefined,'device-grid');
  for(const [name,status,done] of [['公開・復旧テスト',passed?'確認済み':'初回確認が必要',passed],['自動同期',sync.blocked?'要確認':sync.meta.enabled?'ON・公開前に停止':Sync28.vault.safe296()?'３台停止確認':'OFF',!sync.blocked&&!sync.meta.enabled]]){
    const row=el('div');row.append(el('small',name),el('strong',status,done?'pt-ok':''));grid.append(row)
  }
  p.append(grid);
  if(!passed||dest?.test){
   const details=el('details');details.open=!!dest?.test||!!pkg&&!passed;
   details.append(el('summary','初めての端末で公開を準備'),el('p','Safariとホーム画面で履歴が別になる場合があります。実際に更新する画面で１回確認します。PCの確認履歴はこの画面には移しません。','muted'));
   const test=history.find(r=>r.repo===TEST&&waiting(r));
   if(test){
    details.append(el('p','進行中のテストがあります。Drive接続後に退避ZIPで再開できます。'),actions(button('テスト履歴へ',()=>scrollHistory(test.appId,test.repo,test.branch)),resumeButton(test)))
   }else if(!dest?.test){
    const b=button('テスト用ZIPを準備',practice);b.disabled=busy||driveBusy||!!pending&&unresolved(pending)||!storageOK||managementIncomplete;
    details.append(b)
   }
   details.append(el('p','① テスト用ZIPを準備 → Driveとテスト専用GitHubに接続 → 差分確認・退避・候補作成。② 自動同期を止め、テストmainに反映 → 配信一致を確認。③ テスト公開を復旧 → 再配信の一致を確認。','muted'),el('small','実際に '+TEST+' の公開ファイルを変更して元に戻すテストです。専用トークンを使い、個人情報は含めません。テスト後は元のZIPで本番用に再接続します。'));
   p.append(details)
  }
  if(returnZip&&dest?.test){
   const back=button('元の更新ZIPに戻る',()=>importFile(returnZip));back.disabled=busy||driveBusy||!passed||history.some(r=>r.repo===TEST&&waiting(r));p.append(back)
  }
  if(pending&&!pkg){
   p.append(el('p','再開候補　'+pending.repo+' v'+pending.version),el('small',unresolved(pending)?'結果未確定。再実行せず状態を確認してください。':'Drive接続後に退避ZIPを照合するか、同じZIPを選んでください。'),actions(resumeButton(pending),button('履歴を見る',()=>scrollHistory(pending.appId,pending.repo,pending.branch))))
  }
  if(pkg&&history.some(r=>r.repo===dest.repo&&r.version===pkg.info.version&&!sameZip(r))){
    p.append(el('p','同じ版番号で中身の異なるZIPの履歴があります。選択中のZIPと一致する候補だけを公開できます。','pt-fail'))
  }
  const data=button('自動同期の設定へ',()=>{if(!busy&&!driveBusy){mode='home';go('DATA')}});
  data.disabled=busy||driveBusy;
  p.append(actions(data,button('自動診断',()=>go('TEST'))),el('small','公開前は対象の全端末で同期を停止。配信・登録内容の確認後に元の設定へ戻してください。','ui-hint'));
  return p
 }
 function addDrop(p){
  p.classList.add('zip-drop');
  for(const ev of ['dragover','dragleave','drop'])p.addEventListener(ev,e=>{
   e.preventDefault();p.classList.toggle('is-over',ev==='dragover');
   if(ev!=='drop'||busy)return;
   const files=e.dataTransfer?.files;
   if(files?.length!==1||!/[.]zip$/i.test(files[0].name)){toast('ZIPを１件だけ選択してください');return}
   importFile(files[0])
  })
 }
 function guidance(){
  const sync=syncForUpdate(),meru=isMeru(),proof=!!(meruConfirmed&&MG.valid(meruProof));
  const rows=dest?history.filter(r=>r.repo===dest.repo&&r.appId===dest.id):[];
  const pending=rows.find(r=>['作成結果未確定','復旧結果未確定','想定外の変更・要確認'].includes(r.status)||['公開結果未確定','公開復旧結果未確定','外部変更・要確認'].includes(r.publicStatus));
  const item=rows.find(sameZip);
  const step=(text,section,row)=>({text,section,row});
  if(busy||driveBusy)return step(checking?'配信を照合中です。':'処理が終わるまでお待ちください。','progress');
  if(storageWarning||!storageOK||managementIncomplete||sync.blocked)return step('保存状態・履歴を確認し、登録データを退避してください。','history');
  if(!pkg&&history.some(unresolved))return step('未確定の履歴があります。対象ZIPを選び直し、GitHubに再接続して状態を確認してください。','history',history.find(unresolved));
  if(!pkg&&history.some(waiting))return step('このブラウザに作業履歴があります。続きは「履歴」から確認。新しい更新はZIPを選択してください。','history',history.find(waiting));
  if(!pkg&&!testPassed())return step('公開テストの記録がありません。公開する場合は「初回テストの準備へ」。差分確認だけならZIPを選択できます。','device');
  if(!pkg||!dest)return step('更新するアプリの公開用ZIPを選んでください。','zip');
  if(!sameTarget())return step('台帳の更新先が変わりました。ZIPと対象を確認してください。','zip');
  if(pending&&pat)return step('未確定の履歴があります。再実行せず、該当する履歴で状態を確認してください。','history',pending);
  if(!pending&&item&&['公開済み','公開復旧済み'].includes(item.publicStatus)){
    if(item.pagesStatus==='配信一致'&&dest.test&&item.publicStatus==='公開済み')return step('テスト配信を確認しました。履歴から「テスト公開を復旧」を実行し、再配信の一致を確認してください。','history',item);
    if(item.pagesStatus==='配信一致'&&dest.test&&item.publicStatus==='公開復旧済み'&&testPassed())return step('公開・復旧テストが完了しました。元の更新ZIPに戻ってください。','zip');
    if(item.pagesStatus==='配信一致')return step(item.publicStatus==='公開復旧済み'?'更新前の版に復旧し、配信一致を確認した記録があります。端末の表示版と登録データを確認してください。':'同じ版番号の配信一致記録があります。今回の候補と同一か、履歴と端末の表示版を確認してください。','history',item);
    if(pat)return step('公開・復旧済みです。再公開せず「Pages配信を照合」を使ってください。','history',item);
    return step('配信の再照合には対象専用のGitHub接続が必要です。','git');
  }
  if(pending&&!pat)return step('未確定履歴の確認のため、対象専用のGitHubに接続してください。','git');
  if(!connected()||!driveReady)return step(!connected()?'Google認証を行ってください。':'Driveのフォルダを確認してください。','drive');
  if(!dest.test&&!testPassed()&&!plan&&PR.allowed({repo:dest.repo,appId:dest.id}))return step('初回はテスト専用の更新から始めます。「初めての端末で公開を準備」を開いてください。','device');
  if(!pat)return step('対象専用トークンでGitHubに接続してください。','git');
  if(meru&&!proof)return step('MERUの通常バックアップと全端末の同期OFFを確認してください。','meru');
  if(item&&['候補作成成功','候補確認済み'].includes(item.status)&&!plan){
   if(!PR.eligible(item))return step('同じ版の候補があります。履歴で公開条件を確認してください。','history',item);
   
   if(sync.meta.enabled)return step('公開前に全端末で自動同期をOFFにしてください。','history',item);
   return step('同じ版の候補があります。対象と内容を確認し、公開する場合だけ履歴から承認してください。','history',item);
  }
  
  if(!plan)return step('「更新内容を確認」で現行版との差分を確認してください。','diff');
  if(!plan.changes.length)return step('現行版と差分がありません。候補の作成は不要です。','diff');
  return step(reviewed?'バックアップして候補を作成できます。公開には別の承認が必要です。':'変更ファイルと互換性を確認し、確認欄にチェックしてください。','diff');
 }
 function support(){
  const label=dest?.id==='meru-stats'?'MERU STATS':dest?.id==='personal-os'?'PERSONAL OS':dest?.test?'テスト用':dest?'その他の登録アプリ':'未選択';
  return ['対象 '+label,'ZIP '+(pkg?'検査済み':'未選択')+' ／ GitHub '+(pat?'接続済み':'未接続'),
   '差分 '+(plan?plan.changes.length+'件':'未確認')+' ／ 退避・候補作成 '+(progress?progress.done+' / 6工程':'今回の処理記録なし'),
   '画面の案内 '+flow30().text];
 }
 function flow30(){
  const g=guidance(),v=Sync28.vault;
  if(busy||driveBusy)return {...g,section:checking?'history':progress?.status==='処理中'?'progress':driveBusy?'drive':'progress'};
  if(storageWarning||!storageOK||managementIncomplete)return g;
  const same=history.find(sameZip),pending=dest&&history.find(r=>r.repo===dest.repo&&unresolved(r));
  if(pending)return {section:pat?'history':'git',row:pending,text:pat?'前回の結果が未確定です。再実行せず、履歴で状態を確認してください。':'対象専用のGitHubに接続し、前回の結果を確認してください。'};
  if(v.running())return {section:'maint',text:'３台の状態を確認中です。操作せずにお待ちください。'};
  if(!pkg){
   if(history.some(unresolved))return g;
   if(v.paused296())return {section:'maint',text:'一括停止中です。更新を始める場合はZIPを選択。配信・各端末の確認後は停止を解除してください。'};
   return {section:'zip',text:'公開用の更新ZIPを１つ選びます。解凍は不要です。'}
  }
  if(!dest||!sameTarget())return g;
  const other=history.find(r=>r.repo===dest.repo&&r.appId===dest.id&&r.version===pkg.info.version&&!sameZip(r)&&waiting(r));
  if(!same&&other)return {section:'history',row:other,text:'同じ版番号で内容が異なる候補があります。操作を保留し、履歴と選択したZIPを確認してください。'};
  if(same&&(!PR.eligible(same)||!same.branch||(plan&&same.base!==plan.base&&!same.publicStatus)))return {section:'history',row:same,text:'候補の記録と更新条件を確認できません。操作を保留し、履歴を確認してください。'};
  if(same?.pagesStatus==='配信一致'&&!dest.test&&['公開済み','公開復旧済み'].includes(same.publicStatus)){
   return {section:'finish',row:same,text:'配信一致の記録があります。起動版と登録データを確認し、最後に同期を戻してください。'}
  }
  if(same&&['公開済み','公開復旧済み'].includes(same.publicStatus))return g;
  if(!connected()||!driveReady)return {section:'drive',text:connected()?'「フォルダ確認」でバックアップ先を確認してください。':'Google認証後に登録済みフォルダを検索します。未確認の場合は「フォルダ確認」を押してください。'};
  if(dest.id==='personal-os'&&v.active()&&(!v.safe296()&&(v.auto()||v.paused296()))&&!same?.publicStatus){
   if(v.mismatch32())return {section:'maint',text:'３台の停止時の記録に差があります。更新を保留し、DATAで確認してください。'};const left=v.waitingRoles30();
   return {section:'maint',text:v.paused296()?(left.length?left.join('・')+' の停止確認待ちです。該当端末で母艦を開き、必要なら認証してください。停止指示の再送は不要です。':'同期の保留状態をDATAで確認してください。'):'同期中なら３台を一時停止。すでに停止した場合は「停止状況を確認」を押してください。'}
  }
  if(syncForUpdate().blocked)return {section:'device',text:'同期・端末保存の状態をDATAで確認してください。'};
  if(same&&['公開済み','公開復旧済み'].includes(same.publicStatus))return g;
  if(same&&['候補作成成功','候補確認済み'].includes(same.status)&&!plan&&pat&&PR.eligible(same)&&(!isMeru()||meruConfirmed)){
   return {section:'history',row:same,text:'選択したZIPの候補をGitHubで確認してください。正式公開には本人の承認が必要です。'}
  }
  if(g.section==='git'&&!same&&!history.some(r=>r.repo===dest.repo&&unresolved(r)))return {...g,text:'専用トークンを入力し「接続して差分を確認」で２つの操作をまとめられます。'};
  return g
 }
 function focus30(id,row){
  if(id==='zip'&&!pkg){$('way-zip')?.querySelector('input')?.click();return}
  if(id==='history'){scrollHistory(row?.appId,row?.repo,row?.branch);return}
  if(id==='device'){const d=document.querySelector('#way-device details');if(d)d.open=true}
  $('way-'+id)?.scrollIntoView({block:'start'})
 }
 function guidePanel(){
  const d=panel();d.classList.add('work-guide');d.id='workGuide';
  const draw=()=>{
   const g=flow30(),label=el('p',g.text);label.setAttribute('role','status');
   const bar=el('div',undefined,'work-route');
   const v=Sync28.vault,match=history.find(sameZip);
   const route=[['zip','ZIP',!!pkg],['drive','Drive',connected()&&driveReady],['maint','同期',v.safe296()],['git','GitHub',!!pat],['diff','差分',!!plan||!!match&&PR.eligible(match)&&!unresolved(match)],['history','履歴',g.section==='finish'&&match?.pagesStatus==='配信一致']];
   for(const [id,name,ok] of route){
    const b=button((ok?'✓ ':'')+name,()=>focus30(id,g.row));if(g.section===id)b.setAttribute('aria-current','step');bar.append(b)
   }
   const pick=button('ZIPを選ぶ',()=>$('way-zip')?.querySelector('input[type=file]')?.click(),'primary');pick.disabled=busy||driveBusy;
   const section=({zip:'ZIP選択',git:'GitHub接続',maint:'一括メンテナンス',history:'更新履歴',drive:'Drive接続',device:'端末の準備',diff:'差分確認',meru:'販売データ保護',finish:'更新後の確認',progress:'進捗'})[g.section];
   const next=button(g.row&&unresolved(g.row)&&g.section==='history'?'未確定の履歴へ':section+'へ',()=>focus30(g.section,g.row),'primary');
   const title=el('small',busy||driveBusy?'処理中':'次の操作　／　'+section);
   const buttons=actions(...(busy||driveBusy?[]:[!pkg&&(!history.some(unresolved)&&g.section==='maint'||g.section==='zip')?pick:next]),button('ももに質問',Work.help));
   if(!pkg&&history.some(unresolved))pick.classList.remove('primary');
   d.replaceChildren(title);
   if(pkg&&dest)d.append(el('strong',dest.name+'　v'+pkg.info.version+' · '+pkg.entries.length+'件'));
   const row=g.row;
  if(g.section==='history'&&row&&sameZip(row)&&progress?.done===6&&progress.status==='候補作成完了')d.append(el('small','バックアップ照合済み · 候補作成成功 · main変更なし確認','pt-ok'));
   d.append(label,bar,buttons);if(!pkg)d.append(el('small','PCではここにZIPをドロップできます。','ui-hint'));
   if(feedback.startsWith('停止')||progress?.status==='停止・要確認')d.append(el('p',feedback.startsWith('停止')?feedback:progress.detail,'pt-fail'));
   if(!pkg&&history.some(waiting))d.append(button('前回の作業を確認',()=>focus30('device')));
  };
  draw();d.refreshGuide=draw;return d;
 }
 function arrange30(m,h,p,d,driveBox,g){
  const guide=$('workGuide'),maint=$('pause296').closest('section');maint.id='way-maint';
  const save=button('この端末の設定JSONを書き出す',download);
  save.disabled=busy||driveBusy||!!storageWarning;
  maint.append(actions(save),el('small','更新前に各端末で設定を退避してください。書き出したJSONは非公開で保管します。','ui-hint'));
  const route=flow30(),row=route.row;
  const finish=panel(el('h3','配信後の確認'),el('p','母艦の旧タブを閉じ、登録済みの起動方法でPC・iPhone・iPadの版と登録内容を確認してください。未確認の端末だけ確認し、３台が揃うまで再公開・停止解除はしないでください。解除後は３台の世代とアプリ件数を確認します。','muted'));
  finish.id='way-finish';
  const controls=actions(button('自動診断を開く',()=>go('TEST')),button('同期の確認・解除へ',()=>focus30('maint')));
  if(row?.appId==='personal-os'&&row.publicStatus==='公開済み'&&row.pagesStatus==='配信一致'&&/^[0-9.]+$/.test(row.version))controls.prepend(link('PCで配信版を開く','https://cadagaja-max.github.io/personal-os/?v='+row.version));
  finish.append(controls);m.append(finish);
  if(row){
   const match=Array.from(h.children).find(x=>x.dataset.updateBranch===row.branch&&x.dataset.updateRepo===row.repo);
   if(match){h.insertBefore(match,h.children[2]);match.classList.add('target30')}
  }
  const selected=route.section==='history'?h:route.section==='progress'?d:$('way-'+route.section);
  if(selected){selected.classList.add('current30');guide.after(selected)}
  if(route.section==='finish')finish.after(maint);
  if(route.section==='maint'&&!pkg)maint.after(p);
  if(route.section==='zip')p.after(driveBox);
  if(!pkg){p.hidden=true;addDrop(guide)}
  if(route.section==='progress')d.prepend($('way-progress'));

  if(route.section!=='finish')finish.remove();
  if(g.querySelector('input')&&!pat&&dest){
   const both=[...g.querySelectorAll('button')].find(b=>b.textContent==='接続して差分を確認');
   if(both&&!both.disabled&&!history.some(sameZip)){
    const regular=g.querySelector('button');regular.classList.remove('primary');both.classList.add('primary');regular.before(both)
   }
  }
 }
 function screen(m){m.append(...head('UPDATE','一括更新 · 正式公開は本人の承認後に実行します。'),guidePanel(),desk(),Sync28.vault.panel296(),panel(el('h3','安全な一括更新'),el('p','公開用ZIPだけを選択。更新ZIP・現行ソース・母艦設定をDriveに保存し、候補ブランチを作成。候補作成時はmainを変更しません。正式公開は履歴から別途承認。正式公開対象はテスト専用・PERSONAL OS本体・MERU STATS。MERUは販売データの通常バックアップ照合が必須。候補も公開リポジトリから閲覧可能です。','muted'),actions(button('更新履歴へ移動',()=>scrollHistory()))));const inp=el('input');inp.type='file';inp.accept='.zip,application/zip';inp.disabled=busy;inp.onchange=()=>{const f=inp.files[0];if(f)importFile(f)};const p=panel(el('h3','01 更新ZIP'));if(pkg){inp.hidden=true;inp.style.display='none';const pick=button('別のZIPを選び直す',()=>inp.click());pick.disabled=busy;p.append(inp,actions(el('span','取り込み済み','tag'),pick))}else p.append(inp);if(pkg)p.append(el('strong',pkg.file.name),el('p',dest.name+' / v'+pkg.info.version+' / '+dest.repo+' / '+pkg.entries.length+'件','muted'));p.id='way-zip';p.append(el('small','PCはここにZIPをドロップできます。','ui-hint'));addDrop(p);const driveBox=driveControls();driveBox.id='way-drive';m.append(p,driveBox);const g=panel(el('h3','02 GitHub接続'),el('p',dest?dest.repo+' ／ '+(pat?'接続済み':'未接続'):'先にZIPを選択','muted'));const i=el('input');i.type='password';i.setAttribute('aria-label','リポジトリ専用トークン');i.spellcheck=false;i.autocapitalize='none';i.autocomplete='off';i.placeholder='対象リポジトリ専用トークン';i.disabled=busy||!dest||!!pat;const cb=button('GitHubに接続',()=>{const v=i.value.trim();i.value='';run(()=>connect(v))},'primary');cb.disabled=i.disabled;i.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();(g.querySelector('button.primary:enabled')||cb).click()}});const db=button('接続終了',()=>{pat='';clear();render()});db.disabled=busy||!pat;g.append(el('p',dest?'対象：'+dest.repo+' のみ。Contents: Read and write、Metadata: Read-only。期限30日目安。期限内はパスワード管理ツールから再利用できます。':'ZIPから対象を特定するまでトークン入力はできません。誤リポジトリへの接続を防止します。','ui-hint'),actions(link('PAT作成','https://github.com/settings/personal-access-tokens/new'),link('PAT管理','https://github.com/settings/personal-access-tokens')),i,actions(cb,db),el('small','認証トークンはメモリのみ。接続終了で破棄。対象以外の権限は付与しない。'));if(dest&&!pat){
   if(navigator.clipboard?.readText){
    const paste=button('トークンを貼り付け',async()=>{
     const repo=dest.repo;paste.disabled=true;
     try{
      const v=(await navigator.clipboard.readText()).trim();
      if(!i.isConnected||i.disabled||dest?.repo!==repo||busy||pat)return;
      if(!/^github_pat_[a-zA-Z0-9_]+$/.test(v))return toast('専用トークンをコピーしてからお試しください。');
      i.value=v;toast('貼り付けました。対象を確認して接続してください。')
     }catch{toast('入力欄に直接貼り付けてください。')}finally{paste.disabled=false}
    });paste.disabled=i.disabled;g.append(actions(paste))
   }
   const both=button('接続して差分を確認',()=>{const v=i.value.trim();i.value='';run(async()=>{await connect(v);await inspect()})});
   both.disabled=busy||driveBusy||!connected()||!driveReady||!sameTarget()||history.some(r=>r.repo===dest.repo&&unresolved(r));
   g.append(actions(both),el('small','差分確認は読み取り専用。履歴の確認や再開は「GitHubに接続」を選択。','ui-hint'));
  }g.id='way-git';m.append(g);if(isMeru()){const meru=meruPanel();meru.id='way-meru';m.append(meru)}const d=panel(el('h3','03 差分確認・一括処理'));const inspectBtn=button('更新内容を確認',()=>run(inspect),'primary');inspectBtn.disabled=busy||!pat||!connected()||!driveReady||!sameTarget();d.append(inspectBtn);if(inspectBtn.disabled)d.append(el('small',busy?'処理中です。':!pkg?'更新ZIPを選択してください。':!connected()?'Google認証が必要です。':!driveReady?'フォルダ確認が必要です。':!pat?'GitHubに接続してください。':'対象の一致を確認してください。','ui-hint'));if(plan){d.append(el('p','現行 '+plan.currentVersion+' → 候補 v'+pkg.info.version+' / '+plan.changes.length+'件。削除なし。'),el('small','基準コミット '+plan.base));const details=el('details');details.open=true;details.append(el('summary','変更ファイル'));for(const f of plan.changes)details.append(el('div',f.kind+'：'+f.path,'record'));d.append(details,PT.checklist(plan.changes.map(x=>x.path)));const ch=el('input');ch.type='checkbox';ch.style.width='20px';ch.style.height='20px';ch.style.margin='0';ch.checked=reviewed;ch.disabled=busy;const label=el('label',undefined,'library-confirm');label.append(ch,el('span','公開用ソース・対象・変更内容・データ互換性を確認した。母艦設定は非公開のDriveに退避する。'));const b=button('バックアップして候補を作成',()=>{if(confirm(dest.repo+' に公開候補ブランチを作成します。mainは変更しません。実行しますか？'))run(execute)},'primary');b.disabled=busy||!reviewed||!plan.changes.length||!storageOK||(isMeru()&&(!meruConfirmed||!MG.valid(meruProof)));const hint=el('small',undefined,'ui-hint');const refreshHint=()=>{hint.textContent=busy?'処理中：再操作しないでください。':!storageOK?'履歴を保存できません。':!plan.changes.length?'変更がないため候補作成は不要です。':isMeru()&&(!meruConfirmed||!MG.valid(meruProof))?'販売データの照合と同期OFF確認が必要です。':!reviewed?'上の確認欄にチェックしてください。':'候補作成を実行できます。この操作では正式公開しません。'};ch.onchange=()=>{reviewed=ch.checked;$('workGuide')?.refreshGuide?.();b.disabled=busy||!reviewed||!plan.changes.length||!storageOK||(isMeru()&&(!meruConfirmed||!MG.valid(meruProof)));refreshHint()};refreshHint();d.append(label,b,hint)}else d.append(el('p','ZIP・Drive・GitHub接続後に差分を確認できます。','muted'));d.id='way-diff';const pv=progressView();pv.id='way-progress';d.append(pv);const fb=el('p',feedback||'操作を選択してください。','ui-hint');fb.setAttribute('role','status');d.append(fb);if(checking)d.append(button('配信照合を中止',()=>{cancelled=true;feedback='中止要求：現在の通信終了後に停止';render()}));m.append(d);const h=panel(el('h3','04 更新履歴・候補復旧'),el('p','履歴は端末内（最大40件）。失敗時は状態確認後に再操作。候補はGitHubで確認。対応版で作成した候補のみ、別の承認操作で正式公開可能。MERU STATSはバックアップ証跡付き候補に限定。','muted'));h.id='automationHistory';for(const r of history){const row=el('div',undefined,'record');row.dataset.updateRepo=r.repo;row.dataset.updateApp=r.appId;row.dataset.updateBranch=r.branch;row.append(el('strong',r.name+' v'+r.version+' / '+r.status),el('p',r.branch),actions(link('GitHubで候補を確認','https://github.com/'+r.repo+'/tree/'+r.branch),link('現行ソースのバックアップ','https://drive.google.com/open?id='+encodeURIComponent(r.sourceId)),link('設定のバックアップ','https://drive.google.com/open?id='+encodeURIComponent(r.settingsId))));const ck=button('状態確認',()=>run(()=>check(r))),rb=button('候補を復旧',()=>{if(confirm('候補ブランチのみを元のツリーへ戻しますか？'))run(()=>rollback(r))},'danger');ck.disabled=busy||!pat||dest?.repo!==r.repo;rb.disabled=ck.disabled||PR.active(r)||!['候補作成成功','候補確認済み'].includes(r.status);if(MG.target(r)&&MG.valid(r.meruBackup))row.append(el('small','販売データ退避：'+r.meruBackup.count+'明細 / ¥'+r.meruBackup.total.toLocaleString('ja-JP')),link('照合済み販売JSON（非公開Drive）','https://drive.google.com/open?id='+encodeURIComponent(r.meruBackup.id)));if(PR.eligible(r))row.append(el('small',sameZip(r)?'✓ 選択中のZIPと一致':'Drive接続後に退避ZIPを照合して再開できます。','ui-hint'),actions(resumeButton(r)));row.append(actions(ck,rb),releasePanel(r));if(ck.disabled||rb.disabled)row.append(el('small',busy?'処理中です。':!pat||dest?.repo!==r.repo?'対象専用のGitHub接続が必要です。':r.status==='復旧済み'?'復旧済みです。':'状態確認後、復旧可能な場合に操作できます。','ui-hint'));h.append(row)}m.append(h,panel(el('h3','05 処理ログ'),el('pre',logs.join('\n')||'未実行' ,'update-log')));
  const legacy=el('details',undefined,'panel');legacy.append(el('summary','検証用メニュー（テスト専用）'),el('p','本番更新には使いません。上の一括更新をご利用ください。','muted'),button('従来の検証用UPDATEへ',()=>go('UPDATE')));m.append(legacy);
  arrange30(m,h,p,d,driveBox,g)
 }
 function scrollHistory(appId='',repo='',branch=''){
  const h=$('automationHistory');if(!h)return;
  const match=appId&&repo?Array.from(h.children).find(x=>x.dataset?.updateApp===appId&&x.dataset?.updateRepo===repo&&(!branch||x.dataset?.updateBranch===branch)):null;
  (match||h).scrollIntoView({block:'start',behavior:'auto'});
 }
 function openHistory(appId='',repo='',branch=''){
  if(busy||driveBusy||UC.legacyBusy()){toast('別の処理中です。完了後に再操作してください。');return}
  mode='dev';go('AUTOMATION');requestAnimationFrame(()=>{if(page==='AUTOMATION')scrollHistory(appId,repo,branch)});
 }
 // Read-only projection of the existing device journal; no credentials, state changes or network requests.
 function managementHistory(){
  const id=v=>typeof v==='string'&&/^[\w-]{1,200}$/.test(v)?v:'';
  const word=v=>typeof v==='string'?v.slice(0,300):'';
  const rows=history.map(r=>{
   const verified=['update','source','settings'].every(k=>id(r[k+'Id'])&&/^[a-f0-9]{64}$/.test(r.hashes?.[k]));
   return {appId:word(r.appId),repo:word(r.repo),branch:word(r.branch),version:word(r.version),previousVersion:word(r.previousVersion),
    time:word(r.time),status:word(r.status),publicStatus:word(r.publicStatus),pagesStatus:word(r.pagesStatus),pagesVersion:word(r.pagesVersion),
    pagesChecked:word(r.pagesChecked),pagesCount:word(r.pagesCount),
    backup:verified?{update:id(r.updateId),source:id(r.sourceId),settings:id(r.settingsId)}:null,
    meruBackup:MG.target(r)&&MG.valid(r.meruBackup)&&id(r.meruBackup.id)?id(r.meruBackup.id):''};
  });
  return {available:storageOK&&!managementIncomplete,rows};
 }
 return {hasZip32:()=>!!pkg&&!!dest&&!dest.test,delivered32:()=>{
  const r=history.find(x=>x.appId==='personal-os'&&x.repo==='cadagaja-max/personal-os'&&x.publicStatus);
  return !!(storageOK&&!managementIncomplete&&r&&PR.eligible(r)&&r.version===VERSION&&r.publicStatus==='公開済み'&&r.pagesStatus==='配信一致')
 },testPaths:()=>plan?plan.changes.map(x=>x.path):null,screen,importFile,isBusy,target,diff,equalTree,files,blobSHA,managementHistory,openHistory,support};
})();
