// Install guidance runs on the training site and on certified stations only.
const standalone=matchMedia('(display-mode: standalone)');
const installed=()=>standalone.matches||navigator.standalone===true;
const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const android=/Android/.test(navigator.userAgent);
let pending;
const banner=document.createElement('div');
banner.className='installBar';
const dialog=document.createElement('dialog');
dialog.setAttribute('aria-labelledby','installTitle');
dialog.className='installGuide';
dialog.innerHTML='<div class="stack">'+
  '<div class="between"><h2 id="installTitle">ホーム画面に追加</h2><button type="button" class="closeGuide">閉じる</button></div>'+
  '<p class="installNote"></p><button hidden type="button" class="primary">この端末にインストール</button>'+
  '<details class="ios"><summary>iPhone・iPad</summary><ol>'+
  '<li>このページを <b>Safari</b> で開きます。</li>'+
  '<li>四角に上向き矢印の「共有」をタップします。見当たらないときは「…」を開きます。</li>'+
  '<li>「ホーム画面に追加」を選びます。「Webアプリとして開く」が表示されたらオンにして「追加」をタップします。</li></ol></details>'+
  '<details class="android"><summary>Android スマホ・タブレット</summary><ol>'+
  '<li>このページを <b>Chrome</b> で開きます。</li>'+
  '<li>右上の「︙」から「ホーム画面に追加」または「アプリをインストール」を選びます。</li>'+
  '<li>画面に沿って「インストール」または「追加」をタップします。</li></ol></details>'+
  '<p class="muted">アプリ内ブラウザーでは追加できない場合があります。追加後はホーム画面のアイコンから開けます。</p>'+
  '<p class="installStatus" role="status"></p></div>';
const promptButton=dialog.querySelector('.primary');
const message=dialog.querySelector('.installStatus');
const note=dialog.querySelector('.installNote');

dialog.querySelector('.ios').open=!android;
dialog.querySelector('.android').open=!apple;
dialog.querySelector('.closeGuide').onclick=()=>dialog.close();
dialog.addEventListener('keydown',e=>e.stopPropagation());
const launch=document.createElement('button');
launch.type='button';
launch.setAttribute('aria-haspopup','dialog');
launch.textContent='ホーム画面に追加';
launch.onclick=()=>dialog.showModal();
const status=document.createElement('span');
status.className='installState';

banner.append(status,launch);
document.querySelector('#status').after(banner);
document.body.append(dialog);
function update(){
  banner.hidden=installed()||window.parent!==window;
  promptButton.hidden=!pending;
}
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault();
  pending=e;
  update();
});
promptButton.onclick=async()=>{
  if(!pending)return;
  const event=pending;
  pending=null;
  update();
  try{
    await event.prompt();
    const {outcome}=await event.userChoice;
    if(outcome==='accepted'){dialog.close();banner.hidden=true;}
    else message.textContent='追加をキャンセルしました。下の手順からも追加できます。';
  }catch{message.textContent='ブラウザーのメニューから追加してください。';}
};
window.addEventListener('appinstalled',()=>{pending=null;banner.hidden=true;dialog.close();});
standalone.addEventListener?.('change',update);
update();
// Only the public exercise registers this worker. Never send form data to it.
note.textContent='追加するのは架空データの練習用アプリです。入力内容は終了や再読み込みで消えます。';
let ready=false;
function showNetwork(){
  if(!navigator.onLine){
    status.textContent=ready?'オフラインで練習中':'オフライン';
  }else{
    status.textContent=ready?'オフライン練習にも対応':'この端末で練習';
  }
}
showNetwork();
window.addEventListener('online',showNetwork);
window.addEventListener('offline',showNetwork);
if('serviceWorker' in navigator&&window.isSecureContext){
  navigator.serviceWorker.register('./exercise-worker.js',{scope:'./',updateViaCache:'none'})
    .then(()=>navigator.serviceWorker.ready)
    .then(()=>{ready=true;showNetwork();})
    .catch(()=>{message.textContent='このブラウザーでは、起動時にインターネットへの接続が必要です。';});
}
