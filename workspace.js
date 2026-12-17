'use strict';
const Work=(()=>{
 const phase=['未着手','進行中','保留','完了'],priority=['高','中','低'],kind=['改善','不具合','次回更新','検証'];
 const linePattern=/^【開発｜(未着手|進行中|保留|完了)｜(高|中|低)｜(改善|不具合|次回更新|検証)】 (.+)$/;
 function tasks(a){
  return (a.history||'').split('\n').flatMap((line,index)=>{
   const m=line.match(linePattern);
   return m?[{index,status:m[1],priority:m[2],kind:m[3],title:m[4],line}]:[];
  }).sort((x,y)=>Number(x.status==='完了')-Number(y.status==='完了')||priority.indexOf(x.priority)-priority.indexOf(y.priority));
 }
 function taskEdit(a,t){
  const version=state.revision;
  modal(t?'タスクを編集':'開発タスクを追加',[
   {label:'内容（共有設定に保存・180文字まで）',key:'title',value:t?.title,required:true},
   {label:'種類',key:'kind',options:kind,value:t?.kind||kind[0]},
   {label:'優先度',key:'priority',options:priority,value:t?.priority||'中'},
   {label:'進み具合',key:'status',options:phase,value:t?.status||phase[0]}
  ],v=>{
   if(!v.title||v.title.length>180||/[\r\n]/.test(v.title))throw Error('内容は1〜180文字の1行で入力してください');
   BC.scan(v.title);
   if(driveBusy||UC.isBusy()||version!==state.revision||!state.apps.includes(a))throw Error('処理中か、台帳が変わりました。閉じて内容を再確認してください');
   DC.beforeWrite();
   const line='【開発｜'+v.status+'｜'+v.priority+'｜'+v.kind+'】 '+v.title;
   const lines=a.history?a.history.split('\n'):[];
   if(t){if(lines[t.index]!==t.line)throw Error('変更履歴を確認してください');lines[t.index]=line}else lines.push(line);
   const history=lines.join('\n');if(history.length>8000)throw Error('履歴の上限です。先に設定を退避し、履歴を整理してください');
   const old=state;state={...state,apps:state.apps.map(x=>x===a?{...x,history,updated:now()}:x)};
   persist();
   if(localStorage.getItem(KEY)!==JSON.stringify(state)){state=old;throw Error('端末の保存を確認できません。設定を退避してください')}
   expanded.add(a.id);toast('タスクを端末に保存しました');
  });
 }
 const expanded=new Set();
 function board(a){
  const rows=tasks(a),n=rows.filter(t=>t.status!=='完了').length;
  const d=el('details',undefined,'work-board');d.open=expanded.has(a.id);
  d.ontoggle=()=>{if(d.open)expanded.add(a.id);else expanded.delete(a.id)};
  d.append(el('summary','開発タスク　未完了 '+n+'件'),actions(button('＋ タスク追加',()=>taskEdit(a)),button('ももに開発を依頼',()=>BC.openHandover(a.id),'primary')));
  for(const t of rows){
   const r=el('div',undefined,'work-item'),label=el('div');
   label.append(el('small',t.status+' · 優先度 '+t.priority+' · '+t.kind,t.status!=='完了'&&t.priority==='高'?'manage-warning':'muted'),el('div',t.title));
   r.append(label,button('編集',()=>taskEdit(a,t)));d.append(r);
  }
  d.append(el('small','変更履歴・改善要望欄に1行ずつ保存。編集で完了にできます。','ui-hint'));return d;
 }
 const features=[
 ['写真登録','画像の追加・表示・削除を確認し、元画像は変更しない'],
 ['文字認識（OCR）','読み取り結果を保存前に訂正できること'],
 ['グラフ集計','架空データで明細と集計値を突き合わせる'],
 ['Driveバックアップ','架空の退避データを別の検証環境で読み戻す'],
 ['端末間同期','通信断・同時編集・同一項目の競合を検証する'],
 ['PDF出力','改ページと日本語の欠けを確認する'],
 ['CSV出力','日本語・改行・数式扱いになる値を確認する'],
 ['複数人共有','閲覧と編集の権限を分け、権限のない操作を拒否する']
 ];
 function template(open){
  const d=el('details',undefined,'panel work-template'),grid=el('div',undefined,'work-choices');
  d.append(el('summary','機能を選んで企画を作る'),el('p','欲しい機能を選ぶと、仕様案と確認項目を下書きします。','muted'));
  const boxes=features.map(([name])=>{const c=el('input'),l=el('label');c.type='checkbox';l.append(c,el('span',name));grid.append(l);return c});
  const design=el('select');design.setAttribute('aria-label','デザイン案');
  for(const t of ['母艦に合わせた紺色・カード形式','明るい背景・一覧中心','大きなボタン・片手操作','相談して決める']){const o=el('option',t);o.value=t;design.append(o)}
  const result=el('small','','ui-hint');result.setAttribute('role','status');
  d.append(grid,design,actions(button('企画の下書きを開く',()=>{
   const selected=features.filter((_,i)=>boxes[i].checked);
   if(!selected.length){result.textContent='必要な機能を1つ以上選んでください';return}
   open({features:selected.map(x=>x[0]).join('\n'),tests:selected.map(x=>x[1]).join('\n'),design:design.value});
  },'primary')),result);return d;
 }
 function request(a,include){
  const list=include?tasks(a).filter(t=>t.status!=='完了'):[];
  return ['# ももへの開発依頼',a.name+'（台帳版 '+(a.version||'未確認')+'）',
   '公開版と添付ソースを照合し、未確認の点を明示してください。既存の機能・デザイン・登録データ・保存キーを維持し、アプリ内マニュアルを更新してください。実機確認と本人承認の前に公開しないでください。',
   '## 次に取り組む項目',include?(list.length?list.map(t=>'- '+t.line).join('\n'):'未完了タスクなし。変更内容を相談してください。'):'台帳メモとタスクは未収録。依頼内容は別途確認してください。',
   '## 検証と納品','架空データで更新前後と復旧を確認。変更点、未検証事項、更新ZIP、更新先・起動リンクを提示してください。'].join('\n\n');
 }
 const names={HOME:'ホーム',APPS:'アプリ一覧',DEV:'開発センター',TEST:'自動診断',MANAGE:'アプリ管理',AUTOMATION:'一括更新',UPDATE:'更新センター',RELEASE:'公開テスト',DATA:'データ同期',ACTION:'アクション',IDEA:'アイディア',DESIGN:'デザイン',BUILDER:'企画管理',HANDOVER:'引き継ぎ',LIBRARY:'ライブラリ',SETTINGS:'設定'};
 function compose(p,topic){
  const lines=['PERSONAL OS v'+VERSION+' の「'+(names[p]||'操作画面')+'」で相談です。',topic];
  if(['AUTOMATION','DATA','LIBRARY','DEV','MANAGE','UPDATE','SETTINGS'].includes(p)){
   const d=DC.inspect();
   lines.push('Drive '+(!connected()?'未接続':driveReady?'接続・フォルダ確認済み':'接続済み・フォルダ未確認'),
   'この端末の自動同期設定 '+(d.meta.enabled?'ON':'OFF')+(d.blocked?'（安全停止中）':''));
  }
  if(p==='AUTOMATION')lines.push(...AO.support());
  lines.push('データを守りながら、確認する場所と次の操作を一つずつ教えてください。');
  return lines.join('\n');
 }
 function help(){
  const dlg=$('helpDialog'),p=page,topic=el('select'),preview=el('textarea'),feedback=el('p','','ui-hint');
  for(const t of ['次に何を押せばいいですか？','ボタンが押せない理由を確認したいです。','操作を途中から再開したいです。','この画面でできることを教えてください。']){
   const o=el('option',t);o.value=t;topic.append(o)
  }
  topic.setAttribute('aria-label','質問の種類');preview.readOnly=true;preview.rows=9;preview.setAttribute('aria-label','質問文の確認');feedback.setAttribute('role','status');
  topic.onchange=()=>{preview.value=compose(p,topic.value);feedback.textContent=''};topic.onchange();
  const copy=button('質問をコピー',async()=>{
   copy.disabled=true;
   try{await navigator.clipboard.writeText(preview.value);feedback.textContent='コピーしました。ChatGPTのこのプロジェクトに貼り付けて送信してください。'}
   catch{preview.focus();preview.select();feedback.textContent='自動コピーできません。選択した質問文を手動でコピーしてください。'}
   finally{copy.disabled=false}
  },'primary');
  dlg.replaceChildren(el('h2','ももに質問'),el('p','画面を開いた時点の状態から質問を作ります。入力欄・ファイル名・ログは含めません。','muted'),topic,preview,feedback,actions(copy,link('ChatGPTを開く','https://chatgpt.com/'),button('閉じる',()=>dlg.close())),el('small','自動送信はしません。補足は貼り付け後に追記してください。'));
  dlg.setAttribute('aria-label','ももに質問');dlg.showModal();
 }
 return {board,tasks,template,request,help,compose};
})();
