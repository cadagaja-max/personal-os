'use strict';
// APP LIBRARY v1.7: private Drive storage only; no external app data or GitHub writes.
const LC=(()=>{
 const LIMIT=20*1024*1024, MAX=20, INBOX='@inbox', COMMON='@common';
 const labels={Updates:'更新ZIP',Sources:'ソース',Backups:'バックアップ',Library:'画像・素材',Documents:'資料・引き継ぎ',Releases:'正式配布版',Archive:'旧版・保管'};
 let queue=[],scanning=false,view=null,search='',message='',sessionRoot='',sessionToken='';
 const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\p{L}\p{N}]+/gu,' ').trim();
 const matches=(n,alias)=>alias&&(' '+n+' ').includes(' '+alias+' ');
 const extOf=n=>n.toLowerCase().split('.').pop();
 const mimeOf=n=>({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',gif:'image/gif',pdf:'application/pdf',zip:'application/zip',json:'application/json',txt:'text/plain',md:'text/plain',mp4:'video/mp4',mov:'video/quicktime'}[extOf(n)]||'application/octet-stream');
 const targets=()=>[...state.apps,...(!state.apps.some(a=>a.id==='personal-os-drive-test')?[{id:'personal-os-drive-test',name:'接続テスト専用'}]:[])];
 const nameOK=n=>typeof n==='string'&&n.length>0&&n.length<=200&&!/[\u0000-\u001f\u007f/\\]/.test(n)&&n!=='.'&&n!=='..';
 const hex=buf=>Array.from(new Uint8Array(buf),v=>v.toString(16).padStart(2,'0')).join('');
 const hash=async b=>hex(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()));
 const repoOf=a=>{try{const u=new URL(a.repo);return u.origin==='https://github.com'?u.pathname.split('/').filter(Boolean).slice(0,2).join('/'):''}catch{return ''}};
 function classify(name,apps,info=null){
  const ext=extOf(name),n=norm(name),stem=norm(name.replace(/\.[^.]+$/,''));
  let appId='',dir='',reason='',version='',ambiguous=false;
  const hits=apps.filter(a=>[a.id,a.name,repoOf(a).split('/').pop()].map(norm).some(k=>matches(stem,k)));
  // A test repository also contains the parent application's name; prefer a longer exact alias.
  const ranked=hits.map(a=>({a,len:Math.max(...[a.id,a.name,repoOf(a).split('/').pop()].map(norm).filter(k=>matches(stem,k)).map(k=>k.length))})).sort((a,b)=>b.len-a.len);
  if(ranked.length===1||ranked.length>1&&ranked[0].len>ranked[1].len&&[ranked[1].a.id,ranked[1].a.name].map(norm).some(k=>k&&matches(norm(ranked[0].a.id),k))){appId=ranked[0].a.id;reason='ファイル名'}else if(ranked.length>1){ambiguous=true;reason='複数アプリ候補'}
  if(info){version=String(info.version||'');const exact=apps.find(a=>a.id===info.appId);if(exact){if(appId&&appId!==exact.id){ambiguous=true;appId='';reason='ファイル名とメタデータが不一致'}else if(info.repository&&repoOf(exact)&&info.repository!==repoOf(exact)){ambiguous=true;appId='';reason='更新先メタデータ不一致'}else{appId=exact.id;ambiguous=false;reason=ext==='zip'?'app-info.json':'JSONメタデータ'}}else{appId='';ambiguous=true;reason='未登録のappId：'+info.appId}}
  const has=(...words)=>words.some(w=>matches(n,norm(w)));
  if(has('handover','引き継ぎ','引継ぎ','仕様書','操作マニュアル','readme','spec','manual','documents'))dir='Documents';
  else if(has('backup','backups','バックアップ','settings','設定','export','退避'))dir='Backups';
  else if(has('archive','旧版','旧資料'))dir='Archive';
  else if(has('release','releases','正式版','正式配布版'))dir='Releases';
  else if(has('source','sources','ソース','ソースコード'))dir='Sources';
  else if(ext==='zip'&&info)dir='Updates';
  else if(ext==='zip'&&has('update','updates','更新'))dir='Updates';
  else if(['png','jpg','jpeg','webp','gif','svg','heic','mp4','mov'].includes(ext))dir='Library';
  else if(['pdf','md','txt','doc','docx','ppt','pptx'].includes(ext))dir='Documents';
  else if(['html','js','css','mjs','webmanifest'].includes(ext))dir='Sources';
  else if(ext==='zip'&&/(?:^|[ _-])v\d+(?:[._-]\d+)*/i.test(name)&&appId)dir='Updates';
  return {appId,dir,reason:reason||'対象不明',version,ambiguous};
 }
 function reset(){queue=[];view=null;message='';sessionRoot=sessionToken='';search=''}
 function contextOK(){return connected()&&driveReady&&!!root&&!!appRoot&&!driveBusy&&!UC.isBusy()&&!scanning}
 function bindSession(){if(sessionRoot!==root||sessionToken!==token){view=null;sessionRoot=root;sessionToken=token;for(const r of queue)if(r.status!=='保存済み'&&r.status!=='重複・保存済み')r.review=false}}
 async function dirFor(id,dir){if(id===INBOX)return folder(root,'Inbox','inbox-v1');if(id===COMMON)return folder(root,'Common Library','common');const a=targets().find(x=>x.id===id);if(!a||!DIRS.includes(dir))throw Error('対象アプリ・分類を確認してください');return folder(await appFolder(a),dir,'dir:'+dir)}
 async function inspectFile(file,apps=targets()){
  if(!nameOK(file.name)||file.size>LIMIT||file.size===0)throw Error('空ファイル・長い名前・20MB超は対象外');
  let info=null,zipNote='';
  if(extOf(file.name)==='zip'){try{info=(await UC.parse(file)).info;zipNote=info?'公開ZIPのメタデータを取得':'app-info.jsonなし'}catch{zipNote='公開用ZIPとしては未確認。保管のみ可能・更新には別途検査が必要'}}
  if(extOf(file.name)==='json'&&file.size<=1024*1024){try{const x=JSON.parse(await file.text());if(x&&typeof x.appId==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x.appId)&&Number.isInteger(x.formatVersion)){info={appId:x.appId,version:typeof x.version==='string'?x.version:'',repository:typeof x.repository==='string'?x.repository:''};zipNote='JSONの明示的なアプリIDを参照'}}catch{}}
  const c=classify(file.name,apps,info);return {...c,file,sha:await hash(file),zipNote,review:false,status:'未保存',error:'',id:'',savedName:''};
 }
 async function pick(files){if(scanning||driveBusy||UC.isBusy())return;const fs=Array.from(files);if(!fs.length)return;if(queue.some(r=>r.sha&&!['保存済み','重複・保存済み'].includes(r.status))&&!confirm('未保存の取込一覧を置き換えますか？元ファイルは削除しません。'))return;if(fs.length>MAX||fs.reduce((n,f)=>n+f.size,0)>60*1024*1024){toast('一度に20件・合計60MBまで');return}scanning=true;queue=[];message='解析中';render();try{for(const file of fs){try{queue.push(await inspectFile(file))}catch(e){queue.push({file,status:'対象外',error:e.message,review:false})}}message='保存先を確認してください。ファイルはまだ送信していません。'}finally{scanning=false;render()}}
 const valid=r=>r.sha&&r.review&&r.status!=='保存済み'&&r.status!=='重複・保存済み'&&(r.appId===INBOX||r.appId===COMMON||targets().some(a=>a.id===r.appId)&&DIRS.includes(r.dir));
 async function verify(id,sha){const b=await (await api('drive/v3/files/'+encodeURIComponent(id)+'?alt=media')).blob();if(b.size>LIMIT||await hash(b)!==sha)throw Error('Drive読み戻しの内容が不一致。自動再送せず一覧を確認してください');return b}
 async function storeOne(r){
  const parent=await dirFor(r.appId,r.dir),base=qstr(parent)+' in parents';
  const dupe=await list(base+" and appProperties has { key='posSha256' and value="+qstr(r.sha)+' }');
  if(dupe.length){if(dupe[0].size&&Number(dupe[0].size)>LIMIT)throw Error('同じハッシュのファイルが20MB超です。一覧で確認してください');await verify(dupe[0].id,r.sha);return {id:dupe[0].id,name:dupe[0].name,duplicate:true}}
  let name=r.file.name;const same=await list(base+' and name = '+qstr(name));
  // Older library entries lack hashes. Compare content when the size allows it.
  for(const f of same){try{if(!f.mimeType?.startsWith('application/vnd.google-apps.')&&(!f.size||Number(f.size)<=LIMIT)){await verify(f.id,r.sha);return {id:f.id,name:f.name,duplicate:true}}}catch(e){if(!connected()||!String(e.message).includes('内容が不一致'))throw e}}
  if(same.length){const at=name.lastIndexOf('.'),suffix='_'+now().replace(/[:.]/g,'-')+'_'+uid().slice(0,8);name=(at>0?name.slice(0,at):name).slice(0,140)+suffix+(at>0?name.slice(at).slice(0,20):'')}
  const props={posKind:'libraryFile',posSha256:r.sha,posCategory:r.appId===INBOX?'Inbox':r.appId===COMMON?'Common Library':r.dir};if(![INBOX,COMMON].includes(r.appId))props.posAppId=r.appId;if(r.version&&/^[\w.-]{1,40}$/.test(r.version))props.posVersion=r.version;
  // Opaque original bytes; no HTML or ZIP execution, no conversion or public sharing.
  const result=await upload(parent,name,new Blob([r.file],{type:mimeOf(name)}),props);if(!result.id)throw Error('保存結果IDなし。再送せず一覧を確認してください');r.id=result.id;r.savedName=name;await verify(result.id,r.sha);return {id:result.id,name,duplicate:false};
 }
 async function save(){if(!contextOK()||!queue.some(valid))return;if(!confirm('確認済みのファイルを自分のGoogle Driveに新規保存します。既存ファイルは上書きしません。'))return;const rows=queue.filter(valid);await withDrive(async()=>{for(const r of rows){if(!connected()||!driveReady)break;try{r.status='保存中';r.error='';const f=await storeOne(r);r.id=f.id;r.savedName=f.name;r.status=f.duplicate?'重複・保存済み':'保存済み'}catch(e){r.status='要確認';r.error=e.message;r.review=false;message='保存結果を確認してください。未処理ファイルは保持しています。';break}}view=null;message=rows.every(r=>['保存済み','重複・保存済み'].includes(r.status))?'保存・読み戻し確認完了':message;toast(message)})}
 const destText=r=>r.appId===INBOX?'Inbox（未分類）':r.appId===COMMON?'Common Library':(targets().find(a=>a.id===r.appId)?.name||'未選択')+' / '+(r.dir||'分類未選択');
 function select(options,value,fn,disabled=false){const s=el('select');for(const [v,t] of options){const o=el('option',t);o.value=v;s.append(o)}s.value=value;s.disabled=disabled;s.onchange=()=>fn(s.value);return s}
 const targetOptions=()=>[['','対象を選択'],...targets().map(a=>[a.id,a.name]),[COMMON,'Common Library（共通素材）'],[INBOX,'Inbox（未分類）']];
 const dirOptions=()=>[['','分類を選択'],...DIRS.map(d=>[d,d+' / '+labels[d]])];
 function pickRow(r){const p=el('div',undefined,'record');p.append(el('strong',r.file.name),el('p',r.status+(r.error?'：'+r.error:''),'muted'));if(!r.sha)return p;const done=['保存済み','重複・保存済み'].includes(r.status);if(done){p.append(el('p',destText(r)+' / '+r.savedName),link('Driveで開く','https://drive.google.com/open?id='+encodeURIComponent(r.id)));if(r.dir==='Updates'&&extOf(r.file.name)==='zip'){const b=button('UPDATE CENTERへ',()=>UC.importFile(r.file));b.disabled=driveBusy||UC.isBusy();const au=button('一括更新に使用',()=>AO.importFile(r.file),'primary');au.disabled=b.disabled;p.append(actions(au,b))}return p}
  p.append(el('small',r.reason+(r.version?' / v'+r.version:'')+(r.zipNote?' / '+r.zipNote:'')),select(targetOptions(),r.appId,v=>{r.appId=v;r.review=false;render()},driveBusy||scanning));if(![INBOX,COMMON].includes(r.appId))p.append(select(dirOptions(),r.dir,v=>{r.dir=v;r.review=false;render()},driveBusy||scanning));const cb=el('input');cb.type='checkbox';cb.checked=r.review;cb.disabled=driveBusy||scanning||!r.appId||(![INBOX,COMMON].includes(r.appId)&&!r.dir);cb.style.width='20px';cb.style.height='20px';cb.style.margin='0';cb.onchange=()=>{r.review=cb.checked;render()};const lab=el('label',undefined,'library-confirm');lab.append(cb,el('span','保存先・内容を確認した'));p.append(lab);return p;
 }
 async function load(){const id=fileApp,dir=fileDir;await withDrive(async()=>{const parent=await dirFor(id,dir),items=await list(qstr(parent)+' in parents');view={id,dir,parent,items,root};message='一覧取得済み：'+items.length+'件'})}
 async function retrieve(f,intoUpdate=false){if(!contextOK())return;await withDrive(async()=>{const current=view;if(!current||current.root!==root||!current.items.some(x=>x.id===f.id))throw Error('一覧を再取得してください');if(f.mimeType?.startsWith('application/vnd.google-apps.'))throw Error('Google形式はDriveで開いてください');if(f.size&&Number(f.size)>LIMIT)throw Error('20MB超はDriveから取得してください');const b=await (await api('drive/v3/files/'+encodeURIComponent(f.id)+'?alt=media')).blob();if(b.size>LIMIT)throw Error('20MB超はDriveから取得してください');if(f.appProperties?.posSha256&&await hash(b)!==f.appProperties.posSha256)throw Error('保存時のハッシュと一致しません');if(intoUpdate){const file=new File([b],f.name,{type:'application/zip'}); // hand off after withDrive releases lock
    setTimeout(()=>intoUpdate==='automation'?AO.importFile(file):UC.importFile(file),0);return}
   const url=URL.createObjectURL(new Blob([b],{type:'application/octet-stream'})),a=el('a');a.href=url;a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);toast('取得しました')})}
 function screen(m){bindSession();m.append(...head('APP LIBRARY','自動分類・アプリ別フォルダ・Driveファイル管理。'),driveControls());const ready=contextOK(),p=panel(el('h3','01 ファイルを取り込む'),el('p','複数選択 → 自動判別 → 保存先を確認 → 一括保存。未登録・不明は保存先を手動指定（Inboxも選択可）。20MB/件、20件・合計60MBまで。','muted'));const input=el('input');input.type='file';input.multiple=true;input.disabled=scanning||driveBusy;input.onchange=()=>pick(input.files);if(queue.length){input.hidden=true;input.style.display='none';const pickMore=button('ファイルを選び直す',()=>input.click());pickMore.disabled=input.disabled;p.append(input,actions(el('span',queue.length+'件取り込み済み','tag'),pickMore))}else p.append(input);for(const r of queue)p.append(pickRow(r));if(queue.length){const saveBtn=button('確認済みをDriveに保存（'+queue.filter(valid).length+'件）',save,'primary');saveBtn.disabled=!ready||!queue.some(valid);const clear=button('取込一覧をクリア',()=>{if(confirm('取込一覧をクリアします。Driveの保存済みファイルは削除しません。')){queue=[];render()}});clear.disabled=scanning||driveBusy;p.append(actions(saveBtn,clear),el('small',!ready?'Google認証・フォルダ確認を行ってください。':!queue.some(valid)?'保存先と内容の確認欄にチェックしてください。':'確認済みのファイルを保存できます。','ui-hint'))}p.append(el('p',message||'Google認証・フォルダ確認後に保存できます。','muted'));m.append(p);
  if(!targets().some(a=>a.id===fileApp)&&![INBOX,COMMON].includes(fileApp))fileApp=state.apps[0]?.id||INBOX;
  const b=panel(el('h3','02 アプリ別ファイル'),select(targetOptions().filter(x=>x[0]),fileApp,v=>{fileApp=v;view=null;search='';render()},driveBusy));if(![INBOX,COMMON].includes(fileApp))b.append(select(dirOptions().filter(x=>x[0]),fileDir,v=>{fileDir=v;view=null;render()},driveBusy));const all=button('7フォルダを生成',()=>withDrive(async()=>{const a=targets().find(x=>x.id===fileApp);if(!a)throw Error('アプリを選択');await ensureApp(a);toast('アプリ別フォルダ確認完了')}));all.disabled=!ready||[INBOX,COMMON].includes(fileApp);const get=button('一覧取得',load,'primary');get.disabled=!ready;b.append(actions(get,all));if(!ready)b.append(el('small','Google認証・フォルダ確認後に一覧を取得できます。','ui-hint'));if(view&&view.id===fileApp&&view.dir===fileDir&&view.root===root){b.append(link('Driveでフォルダを開く','https://drive.google.com/drive/folders/'+encodeURIComponent(view.parent)));const s=el('input');s.placeholder='ファイル名で検索';s.value=search;const results=el('div');const draw=()=>{results.replaceChildren();const items=view.items.filter(f=>norm(f.name).includes(norm(search))).sort((a,b)=>(b.createdTime||'').localeCompare(a.createdTime||''));results.append(el('p',items.length+'件','muted'));for(const f of items){const row=el('div',undefined,'record');row.append(el('strong',f.name),el('p',(f.createdTime?new Date(f.createdTime).toLocaleString('ja-JP'):'')+(f.size?' / '+Math.ceil(Number(f.size)/1024)+' KB':''),'muted'),link('Driveで開く','https://drive.google.com/open?id='+encodeURIComponent(f.id)));const dl=button('↓ ダウンロード',()=>retrieve(f),'primary');dl.disabled=!ready||f.mimeType?.startsWith('application/vnd.google-apps.')||Number(f.size)>LIMIT;row.append(actions(dl));if(fileDir==='Updates'&&extOf(f.name)==='zip'&&![INBOX,COMMON].includes(fileApp)){const up=button('UPDATEへ取り込む',()=>retrieve(f,true));up.disabled=dl.disabled;const au=button('一括更新に使用',()=>retrieve(f,'automation'));au.disabled=dl.disabled;row.append(actions(au,up))}results.append(row)}};s.oninput=()=>{search=s.value;draw()};b.append(s,results);draw()}m.append(b, panel(el('h3','安全な保管'),el('p','既存アプリの内部データは読み書きしません。素材はLibrary、未分類はInbox、共通素材はCommon Library。ファイルはDriveに保存し、端末の元ファイルは削除しません。公開・共有設定も変更しません。','muted')))
 }
 return {screen,reset,classify,inspectFile,storeOne,dirFor,hash};
})();
