import {stopVoice,voiceButton} from './voice.js';
import {welcome,connected,management,messages,post,shift} from './environment.js';
const el=(tag,att={},...c)=>{
  const [name,cls]=tag.split('.');
  const n=document.createElement(name);
  if(cls)n.className=cls;
  for(const [k,v] of Object.entries(att)){
    if(k.startsWith('on'))n.addEventListener(k.slice(2),v);
    else if(k.startsWith('aria-'))n.setAttribute(k,String(v));
    else n[k]=v;
  }
  n.append(...c.flat(Infinity).filter(a=>a!=null&&a!==false));
  return n;
};
const $=s=>document.querySelector(s), main=$('main'),session=$('#session'),controls=$('#controls');
const p=s=>el('p',{},s),hint=s=>el('p.muted',{},s),title=s=>el('h2',{},s),card=(...a)=>el('section.card',{},a);
const action=(name,fn,strong=false)=>el('button',{type:'button',className:strong?'primary':'',onclick:()=>run(fn)},name);
const tag=(s,w=false)=>el('span',{className:w?'tag warm':'tag'},s);
const errors={...messages,scope:'所属拠点や記録者を確認してください。',expired:'確認が期限切れです。もう一度内容を照合してください。',changed:'データに変更があるか保存結果が不明です。再接続して履歴を確認してください。',different_person:'選択した利用者以外の氏名、または同姓の方が含まれます。対象者を確認し、1人分ずつ入力してください。',input:'各欄に回答を入力してください。',empty:'確定する内容がありません。',missing:'元の記録がないか、すでに申し送りに反映済みです。',reviewed:'この回答は確認済みです。',busy:'処理中です。少し待ってからお試しください。',size:'保存容量または入力文字数の上限を超えています。',};
let state,worker='',person='',view='概要',busy=false,timer,epoch=0;
function notice(s){$('#status').textContent=s;if(s)window.scrollTo(0,0);}
function arm(){
  clearTimeout(timer);
  timer=setTimeout(()=>{lock();post('exit').catch(()=>{});notice('一定時間操作がなかったため終了しました。');},14*60000);
}
async function run(fn){
  if(busy)return;
  busy=true;document.body.inert=true;notice('');
  try{await fn();}catch(e){
    if(!['portrait','limited','profile','duplicate','unchanged','input','empty','different_person','expired','missing','reviewed','scope','busy','size'].includes(e.message))lock();
    notice(errors[e.message]||'接続を確認し、もう一度ログインしてください。');
  }finally{busy=false;document.body.inert=false;}
}
const rows=(...a)=>el('div.row',{},a);
const show=(...a)=>{stopVoice();main.replaceChildren(...a.filter(Boolean));window.scrollTo(0,0);};
const option=(v,s,active)=>el('option',{value:v,selected:v===active},s);
function pick(label,list,current,set){
  return el('label',{},label,el('select',{onchange:e=>{const val=e.target.value;run(()=>set(val));},'aria-label':label},
    list.map(([id,s])=>option(id,s,current))));
}
const stat=(s,n)=>el('div.stat',{},hint(s),el('b',{},String(n)));
const stats=c=>el('div.stats',{},stat('施設',c.sites),stat('職員',c.staff),stat('利用者',c.residents),stat('職員写真',c.photos));
function lock(){
  stopVoice();
  document.onkeydown=null;epoch++;clearTimeout(timer);state=null;person=worker='';view='概要';controls.replaceChildren();
  welcome({session,tag,show,el,p,rows,action,card,hint,practice,lock,load});
}
function practice(back,facility=false){
  shift({el,show,run,facility,back:back===true?lock:typeof back==='function'?back:undefined,enter:async selection=>{
    await post(facility?'facility-exercise':'practice',selection);
    await load();
  }});
}
const who=id=>state.people.find(p=>p.id===id)?.name||'未選択';
const current=()=>({site:state.site,person,worker});
const selected=()=>state.records.filter(r=>r.person===person);
const unreviewed=r=>r.kind==='health'&&r.follow&&!r.reviewed;
function confirmRow(text,caption,save){
  const button=action(caption,()=>check.checked&&save(),true);
  button.disabled=true;
  const check=el('input',{type:'checkbox',onchange:()=>{button.disabled=!check.checked;}});
  return el('div.stack',{},el('label.check',{},check,text),rows(button));
}
async function load(site){
  const version=epoch,s=await post('status',{site});
  if(version!==epoch)return;
  document.onkeydown=null;
  arm();state=s;
  const expire=ms=>{clearTimeout(timer);timer=setTimeout(()=>{lock();post('exit').catch(()=>{});notice('操作時間が終了しました。');},Math.max(0,ms));};
  const changeShift=async()=>{
    if(state!==s||!s.facility||s.live)return;
    await post('change-shift');
    if(state!==s)return;
    epoch++;state=null;worker=person='';view='概要';controls.replaceChildren();
    const finish=async()=>{await post('exit');lock();};
    session.replaceChildren(tag('練習用・担当交代'),action('練習を終了',finish));
    practice(null,true);
    notice('前の担当者が確定した内容だけを引き継ぎます。');
  };
  connected({s,session,tag,changeShift,expire,el,action,rows,load,lock,notice,active:()=>state===s,stamp,controls,show,card,title,p,stats,hint,confirmRow});
  if(s.initial||s.delegated)return;
  if(s.assigned)worker=s.assigned;
  if(s.facility&&!person)person=s.people.find(x=>x.kind==='resident')?.id||'';
  if(!s.people.some(x=>x.id===worker&&x.kind==='staff'))worker='';
  if(!s.people.some(x=>x.id===person&&x.kind==='resident'))person='';
  render();
}
function render(){
  notice('');
  const staff=state.people.filter(p=>p.kind==='staff'),res=state.people.filter(p=>p.kind==='resident');
  const members=a=>a.map(x=>[x.id,x.name+'　'+x.id]);
  const tabs=['概要','管理DB','申し送り','健康チェック','記録・確認','用語'];
  controls.replaceChildren(el('div.trio',{},
    pick('拠点',state.sites.map(f=>[f.code,f.name]),state.site,code=>{worker=person='';view='概要';return load(code);}),
    pick('担当職員',state.assigned?members(staff.filter(p=>p.id===state.assigned)):[['','職員を選択'],...members(staff)],worker,v=>{worker=v;render();}),
    pick('利用者',[['',res.length?'利用者を選択':'登録なし'],...members(res)],person,v=>{person=v;render();})),
    el('nav',{'aria-label':'実証メニュー'},tabs.map(s=>el('button',{'aria-pressed':s===view,onclick:()=>{view=s;render();}},s))));
  if(state.assigned){
    for(const node of [...controls.querySelectorAll('select')].slice(0,2))node.disabled=true;
  }
  const records=selected();
  const shortcuts=rows(action('健康チェックを開く',()=>{view='健康チェック';render();},true),action('申し送りを作る',()=>{view='申し送り';render();}));
  if(!person&&res.length&&worker)shortcuts.replaceChildren(...res.map(x=>action(x.name+' さん',()=>{person=x.id;render();})));
  if(view==='概要'){
    const needs=state.records.filter(unreviewed);
    show(el('div.between',{},title(state.facility?'勤務の引き継ぎ':'この拠点の記録'),tag('模擬AI・外部AI送信なし')),
      el('div.stats',{},stat('担当職員',staff.length),stat('利用者',res.length),stat('申し送り',state.records.filter(r=>r.kind==='handoff').length),stat('フォロー未確認',needs.length)),
      state.facility?el('div.quote',{},el('b',{},'施設での操作練習'),p('前の勤務の記録を読み、未確認の回答を見直します。健康チェックの後に申し送りを作り、担当者を交代できます。')):null,
      card(title(person?who(person)+' さん':'利用者を選んでください'),
        p(person?'健康チェックから必要な内容を選び、申し送りを作成できます。':res.length?worker?'記録を開く利用者を選びます。':'上の選択欄から担当職員と利用者を選びます。':'この拠点には利用者が登録されていません。別の拠点の記録は表示しません。'),
        shortcuts),
      needs.length?card(title('確認を待っている回答'),needs.map(r=>action(who(r.person)+' さん　'+stamp(r.at),()=>{person=r.person;view='記録・確認';render();}))):null,
      person?latest(records):null,person?history(records.slice(0,3)):null);
  }else if(view==='管理DB'){
    const activeState=state;
    const admin=!state.faceSession?management({lock,el,action,title,card,hint,p,rows,confirmRow,post,load,notice,render,show,state,active:()=>state===activeState,stamp}):null;
    const roster=(a,name)=>card(title(name+'　'+a.length+'名'),el('div.scroll',{tabIndex:0},el('table',{},
      el('thead',{},el('tr',{},['ID','表示名','職員写真','操作'].map(s=>el('th',{},s)))),
      el('tbody',{},a.map(x=>el('tr',{},el('td',{},x.id),el('td',{},x.name),el('td',{},x.image?el('img',{src:'data:image/jpeg;base64,'+x.image,alt:'職員の確認用写真'}):'—'),
        el('td',{},admin?.edit(x),state.assigned&&x.kind==='staff'?null:action(x.kind==='staff'?'担当に選択':'記録を見る',()=>{if(x.kind==='staff'){worker=x.id;view='概要';}else{person=x.id;view='記録・確認';}render();}))))))));
    const search=el('input',{type:'search',placeholder:'名前またはIDで絞り込み',autocomplete:'off','aria-label':'名簿を検索'});
    const tables=el('div.stack',{});
    const filter=()=>{
      const needle=search.value.normalize('NFKC').replace(/\s/g,'').toLowerCase();
      const matches=p=>(p.name+p.id).normalize('NFKC').replace(/\s/g,'').toLowerCase().includes(needle);
      tables.replaceChildren(roster(res.filter(matches),'利用者'),roster(staff.filter(matches),'職員'));
    };
    search.oninput=filter;filter();
    show(title(state.assigned?'管理DB　担当拠点の登録数':'管理DB　全拠点の登録数'),stats(state.counts),admin?.panel,hint('以下の名簿は選択中の拠点だけです。'),search,tables);
  }else if(view==='用語')show(card(title('用語の読み方と説明'),state.glossary.map(x=>el('div.entry',{},el('b',{},x.term+'　'+x.reading),p(x.wording)))));
  else if(!person||(!worker&&view!=='記録・確認'))show(card(title(view),p('上の欄で'+(!worker&&view!=='記録・確認'?'担当職員と':'')+'利用者を選んでください。')));
  else if(view==='記録・確認')show(history(records));
  else if(view==='健康チェック')health();
  else handoff();
}
const stamp=s=>new Date(s).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo',hour12:false});
const area=(label,value='',maxLength=1500)=>el('label',{},label,el('textarea',{value,maxLength,autocomplete:'off',spellcheck:false,'aria-label':label}));
const details=(label,...items)=>el('details',{},el('summary',{},label),...items);
const identity=()=>rows(tag(who(person)+' さん　'+person),tag('担当　'+who(worker)));
function latest(records){
  const seen=new Set(),parts=[];
  for(const r of records){
    if(r.kind!=='handoff')continue;
    for(const c of state.category){
      if(!r.items[c.key]||seen.has(c.key))continue;
      seen.add(c.key);
      parts.push(el('div.entry',{},rows(tag(c.short),hint(stamp(r.at)+'　'+who(r.worker))),p(r.items[c.key])));
    }
  }
  return parts.length?card(title('項目ごとの最新の申し送り'),hint('記録日時は項目ごとに異なります。原文と修正内容は「記録・確認」で確認できます。'),parts):null;
}
function history(records){
  return card(title('記録・確認　'+who(person)+' さん'),records.length?el('div.history',{},records.map(r=>{
    const linked=state.records.some(e=>e.target===r.id&&e.kind==='handoff');
    return el('div.entry',{},el('div.between',{},el('b',{},({handoff:'申し送り',health:'健康チェック',review:'フォロー確認'})[r.kind]),hint(stamp(r.at)+'　'+who(r.worker))),
      p(r.summary),r.focus?.length?el('div.notice',{},el('b',{},'次の勤務で確認する候補'),r.focus.map(p)):null,
      r.plain&&r.plain!==r.summary?details('やさしい表現で読む',p(r.plain)):null,
      r.source?details('原文と変更点',p(r.source),r.changes.map(x=>p(x.label+'　'+(x.before||'追加')+' → '+(x.after||'削除')))):null,
      r.kind==='health'?details('設問別の回答',r.answers.map(a=>p(a.theme+'　'+a.answer))):null,
      rows(unreviewed(r)?tag('フォロー未確認',true):r.reviewed?tag('確認済み'):null,
        r.kind==='health'&&linked?tag('申し送りに反映済み'):null,
        r.kind==='health'&&!linked?action('申し送り案を作る',()=>{if(!worker)return notice('担当職員を選んでください。');view='申し送り';render();handoff(r);}):null,
        unreviewed(r)?action('確認内容を記録',()=>{if(!worker)return notice('担当職員を選んでください。');review(r);}):null));
  })):hint('この利用者の記録はまだありません。'));
}
function handoff(origin){
  const input=area('申し送りの原文',origin?.summary||'');
  input.lastChild.readOnly=!!origin;
  const output=el('div.stack',{}), draft=el('div.stack',{});
  input.lastChild.oninput=()=>{draft.replaceChildren();output.replaceChildren();};
  const arrange=async()=>{
    const request={...current(),kind:'handoff',source:input.lastChild.value,...(origin?{target:origin.id}:{})};
    const {record}=await post('preview',request);if(!state)return;
    const editors=state.category.map(c=>[c.key,area(c.short,record.items[c.key]||'')]);
    const update=()=>output.replaceChildren();
    editors.forEach(([,line])=>line.lastChild.oninput=update);
    draft.replaceChildren(title('分類された内容を確認'),rows(state.category.filter(c=>record.items[c.key]).map(c=>tag(c.short))),el('p.quote',{},record.brief),
      ...(record.focus?.length?[el('div.notice',{},el('b',{},'次の勤務で確認する候補'),record.focus.map(p))]:[]),
      ...(record.plain?[details('やさしい表現で読む',p(record.plain))]:[]),hint('原文に照らして修正できます。空にした項目は、照合時に削除内容を表示します。'),
      ...editors.filter(([k])=>record.items[k]).map(([,line])=>line),
      details('ほかの区分を追加',editors.filter(([k])=>!record.items[k]).map(([,line])=>line)),
      action('保存前に照合',async()=>{const edits=Object.fromEntries(editors.map(([k,line])=>[k,line.lastChild.value.trim()]));await preview({...request,edits},output);},true));
    output.replaceChildren();draft.scrollIntoView({block:'start'});
  };
  show(card(title('申し送り'),identity(),hint('1人分ずつ原文を入れてください。食事・排尿・排便・体調・不穏・睡眠・服薬・その他に整理します。'),input,rows(action('模擬AIで仕分ける',arrange,true),
    !state.live&&!origin?action('例文を入れる',()=>{input.lastChild.value='朝食8割。飲水200ml。夜間に2回覚醒した。転倒なし。次の勤務で移乗時の見守りをお願いします。';input.lastChild.oninput();}):null),draft,output));
}
function health(){
  const questions=state.questions[person];
  const output=el('div.stack',{}),answers=questions.map(q=>[q,area(q.text,'',400)]);
  answers.forEach(([,field])=>field.lastChild.oninput=()=>output.replaceChildren());
  const play=(key,label)=>voiceButton(el,notice,key,label);
  show(card(title('健康チェック'),identity(),
    el('div.voiceBox',{},el('b',{},'Kebbiの音声案内'),hint('ボタンを押すと質問を読み上げます。回答とお名前は読み上げません。'),
      rows(play('check_start','▶ はじめの挨拶'))),hint('認知の回答は設問別の記録に残し、申し送りの要約から除きます。'),
    questions.filter(q=>q.begin).map(q=>el('div.quote',{},el('b',{},'質問を始める前にお伝えください'),p(q.begin),play('q_C1_begin','▶ 3つの言葉を聞く'))),
    answers.map(([q,a],i)=>el('div.entry',{},rows(tag((i+1)+' / '+answers.length+'　'+q.theme),play('q_'+q.id,'▶ 質問'+(i+1)+'を聞く')),a,
      q.options?.length?el('div.row',{className:'row answers'},q.options.map(t=>action(t,()=>{a.lastChild.value=t;a.lastChild.oninput();}))):null)),
    rows(play('ack_1','▶ お礼のひとこと'),action('回答を整理して確認',()=>preview({...current(),kind:'health',answers:Object.fromEntries(answers.map(([q,a])=>[q.id,a.lastChild.value]))},output),true),
      !state.live?action('回答例を入れる',()=>{answers.forEach(([q,a],i)=>a.lastChild.value=i===0?'今日は体がだるい':q.group==='C'?'わからない':q.options?.[0]||'いつもどおりです');output.replaceChildren();}):null),output));
}
function review(r){
  const f=area('職員が確認した内容','',400),output=el('div.stack',{});
  f.lastChild.oninput=()=>output.replaceChildren();
  show(card(title('フォローの確認'),identity(),p(stamp(r.at)),el('p.quote',{},r.summary),f,
    rows(action('確認内容を照合',()=>preview({...current(),kind:'review',target:r.id,memo:f.lastChild.value},output),true),action('戻る',render)),output));
}
async function preview(data,output){
  stopVoice();
  output.replaceChildren();
  const {token,record:r}=await post('preview',data);if(!state)return;
  output.replaceChildren(title('保存前の確認'),identity(),
    ...(r.source?[el('div.entry',{},el('b',{},'原文'),p(r.source))]:[]),
    ...(r.changes||[]).map(x=>el('div.notice',{},el('b',{},x.label+'の変更'),p('変更前　'+(x.before||'なし')),p('変更後　'+(x.after||'削除')))),
    ...(r.warnings?.length?[el('div.notice',{},r.warnings.map(p))]:[]),
    ...(r.answers?[details('回答を確認',r.answers.map(a=>p(a.theme+'　'+a.answer)))]:[]),
    el('div.quote',{},el('b',{},'記録する内容'),p(r.summary)),
    ...(r.plain&&r.plain!==r.summary?[details('やさしい表現で読む',p(r.plain))]:[]),
    confirmRow('対象者・担当職員と原文を照合し、記録する内容を確認しました',state.live?'管理DBに保存':'練習用の記録に反映',async()=>{
      const site=state.site;await post('commit',{...current(),token,confirm:true});if(!state)return;view='記録・確認';await load(site);if(state)notice('練習用の記録に反映しました。');
    }));
  output.scrollIntoView({block:'start'});
}
window.addEventListener('pagehide',()=>{lock();});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&state?.live){lock();post('exit').catch(()=>{});}});
for(const event of ['pointerdown','keydown'])document.addEventListener(event,()=>{
  if(state&&!state.live&&!state.delegated)arm();
},{passive:true});
run(async()=>{try{await load();}catch(e){if(e.message==='login')lock();else throw e;}});
