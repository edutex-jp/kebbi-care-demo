// The on-screen code is an exercise. Only a synthetic site and staff ID leave this component.
import {example} from './pilot/example.js';
export const sampleCode='246810';
export function shift({el,show,run,enter,back,facility=false}){
  const {sites,people}=example();
  if(facility)sites.splice(1);
  let site=sites[0].code,worker='',digits='';
  const keys=el('div.keypad',{'aria-label':'テンキー'});
  const choice=el('div.staffList',{'aria-label':'練習用の職員'});
  const bySite=el('select',{'aria-label':'練習用の拠点'},sites.map(x=>el('option',{value:x.code},x.name)));
  const dots=el('div.pinState',{role:'status','aria-live':'polite'});
  const warning=el('p.pinWarning',{role:'alert'});
  const name=el('p.shiftWho');
  function button(text,fn,cls=''){
    return el('button',{type:'button',className:cls,onclick:fn},text);
  }
  const submit=button('ログイン',()=>{
    if(digits!==sampleCode){clear();warning.textContent='練習用コードを確認し、もう一度入力してください。';return;}
    clear();
    run(()=>enter({site,worker}));
  },'primary enter');
  function draw(){
    dots.replaceChildren(...Array.from(sampleCode,(_,i)=>el('i',{className:i<digits.length?'filled':'','aria-hidden':true})));
    dots.setAttribute('aria-label',digits.length+'桁入力済み');
    submit.disabled=digits.length!==sampleCode.length;
    warning.textContent='';
  }
  function clear(){digits='';draw();}
  function digit(key){
    if(key==='消去')digits='';
    else if(key==='一字戻す')digits=digits.slice(0,-1);
    else if(digits.length<sampleCode.length)digits+=key;
    draw();
  }
  function reset(){
    site=bySite.value;
    const staff=people.filter(x=>x.kind==='staff'&&x.site===site);
    const select=id=>{
      worker=id;
      const selected=staff.find(x=>x.id===id);
      name.textContent=selected.name+'　/　'+selected.id;
      for(const node of choice.children)node.setAttribute('aria-pressed',String(node.value===id));
      clear();
    };
    choice.replaceChildren(...staff.map((x,i)=>el('button.staffOption',{type:'button',value:x.id,onclick:()=>select(x.id)},
      el('span.staffIcon',{'aria-hidden':true},x.name.slice(0,1)),
      el('span',{},el('b',{},x.name),el('small',{},x.id+'　・　介護職員')),el('i',{'aria-hidden':true}))));
    select(staff[0].id);
  }
  bySite.onchange=reset;
  bySite.disabled=facility;
  for(const key of [...'123456789','消去','0','一字戻す'])keys.append(button(key,()=>digit(key),key.length>1?'minor':''));
  const guide=button('コードを入れる',()=>{digits=sampleCode;draw();},'fillCode');
  const panel=el('section.shift',{},
    el('div.shiftLeft',{},el('small.shiftKicker',{},'実証モード体験版'),el('h1',{},facility?'実証用の職員を選択':'職員ログイン'),
      el('p.muted',{},'拠点と職員を選んで勤務を始めます。'),
      el('label',{},'拠点',bySite),el('div',{},el('b',{},'担当職員'),choice),
      el('p.shiftHelp',{},'架空の名簿で操作を練習します。実際の暗証番号や個人情報は入力しないでください。'),
      back?button('戻る',back,'back'):null),
    el('div.shiftRight',{},name,el('h2',{},'練習用コードを入力'),el('div.codeHelp',{},el('b',{},sampleCode),guide),
      dots,keys,warning,submit,el('p.muted',{},facility?'担当を交代しても練習記録は残ります。':'終了・再読み込みで練習記録は消えます。')));
  reset();
  show(panel);
  // Limit keyboard input to this view, including after repeated sign-ins.
  document.onkeydown=e=>{
    if(!panel.isConnected||document.body.inert||e.altKey||e.ctrlKey||e.metaKey||e.target===bySite)return;
    if(/^[0-9]$/.test(e.key))digit(e.key);
    else if(e.key==='Backspace')digit('一字戻す');
    else if(e.key==='Escape')clear();
    else if(e.key==='Enter'&&!submit.disabled&&e.target.tagName!=='BUTTON')submit.click();
    else return;
    e.preventDefault();
  };
}
