// The public module lives in its own document. Only a return action crosses this boundary.
import {h,mount} from './ui/dom.js';
import {app} from './app.js';

export function pilotView(main,station){
  const destination='./practice/index.html#facility'+(station?'/'+station:'');
  const frame=h('iframe.kc-mode-frame',{title:'実証モード体験版',src:destination,
    referrerpolicy:'no-referrer',allow:"camera 'none'; microphone 'none'; geolocation 'none'"});
  function returnToNormal(event){
    if(event.origin!==location.origin||event.source!==frame.contentWindow||
        event.data!=='kc-return-normal'||!frame.isConnected)return;
    app.go(app.session?'/home':'/login');
  }
  window.addEventListener('message',returnToNormal);
  main.classList.add('kc-mode-view');
  mount(main,frame);
  return ()=>{window.removeEventListener('message',returnToNormal);frame.remove();};
}
export function switchMode(){
  return h('section.kc-mode-select',{'aria-label':'モード切り替え'},
    h('div',{},h('span',{},'通常モード'),h('b',{},'施設での勤務を体験'),
      h('p',{},'健康チェックの音声案内・申し送り・担当交代を試せます。')),
    h('button.btn.big.kc-change',{type:'button',onclick:()=>app.go('/pilot')},'実証モードに切り替え'));
}
