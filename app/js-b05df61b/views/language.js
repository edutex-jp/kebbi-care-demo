import {h,mount,modal} from '../ui/dom.js';
import {loadSettings,gatewayToken} from '../settings.js';
import {callGateway} from '../adapters/gateway.js';
import {findTerms,allTerms,describeTerms,annotate} from '../core/language.js';

/** terms … 施設の「呼称・用語登録」。最新の申し送りに出てきた言葉だけを、やさしいモードの言い方と並べる。 */
export function languageCard(items,terms=[]){
  const source=Object.values(items||{}).filter(x=>typeof x==='string').join('。');
  const hits=findTerms(source);
  const own=terms.filter(t=>t.normal&&t.easy&&t.easy!==t.normal&&source.includes(t.normal)).slice(0,12);
  const list=hits.length?hits:allTerms();
  const out=h('div.stack',{'aria-live':'polite'});
  const select=h('select',{'aria-label':'説明する用語'},list.map(term=>h('option',{value:term},term)));
  const style=h('select',{'aria-label':'表現の種類'},h('option',{value:'explain'},'用語の説明'),h('option',{value:'plain'},'やさしい表現'));
  let turn=0;
  const display=(params,raw,note)=>{
    const rows=describeTerms(params,raw);
    mount(out,h('p.muted',{},note),rows.map(r=>h('div',{},h('b',{},r.term+'（'+r.reading+'）'),h('p',{},r.wording))),
      params.mode==='plain'&&hits.length?h('div',{},h('b',{},'説明を添えた表示（未保存）'),h('p',{},annotate(source,rows))):null);
  };
  const current=()=>({mode:style.value,terms:[select.value]});
  const local=()=>{turn++;display(current(),null,'端末の用語集 ・ 外部送信なし');};
  const choose=async()=>{
    const n=++turn,params=current(),token=gatewayToken.get();
    if(!token)return local();
    const ok=await modal('説明する用語の確認',h('div',{},
      h('p',{},'送信する用語　'+params.terms[0]),h('p',{},'表現の種類と用語を中継に送り、用語集の候補からAIが選びます。記録の文章や氏名は送りません。')),
      [{label:'送らない',value:false},{label:'候補を選んでもらう',value:true,kind:'primary'}]);
    const valid=()=>out.isConnected&&n===turn&&gatewayToken.get()===token;
    if(ok!==true||!valid())return;
    try{
      const result=await callGateway('/v1/language',{json:params,timeout:100000});
      if(valid())display(params,result,'AIが選んだ表現案 ・ 職員が意味を確認してください');
    }catch{
      if(valid())display(params,null,'AIの候補を確認できないため、端末の用語集を表示します。');
    }
  };
  style.onchange=local;select.onchange=local;
  local();
  return h('section.card.stack',{},h('h2',{},'介護用語をわかりやすく'),
    h('p.muted',{},hits.length?'最新の申し送りに含まれる用語です。記録は書き換えません。':'端末の用語集から言葉を選べます。'),
    own.length?h('div',{},h('b',{},'施設で決めた言い方'),h('dl.m-list',{},own.map(t=>h('div',{},h('dt',{},t.normal),h('dd',{},t.easy+(t.reading?'　［'+t.reading.split('、')[0]+'］':'')))))):null,
    h('div.toolbar',{},h('label',{},'用語 ',select),h('label',{},'表示 ',style)),
    out,loadSettings().summarizer==='gateway'&&gatewayToken.get()?
      h('button.btn.ghost',{type:'button',onclick:choose},'AIで表現を選ぶ'):null);
}
