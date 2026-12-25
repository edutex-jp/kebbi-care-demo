export {shift} from './shift.js';
// Public shell. No tokens or facility data can be entered at this origin.
import {post,stationDestination} from './pilot/training.js';
export {post};
export const messages={};
export {sampleManagement as management} from './sample-roster.js';
const label='施設向け実証モード';
export function welcome({session,tag,show,el,p,rows,action,hint,practice,lock}){
  const embedded=window.parent!==window;
  const backToApp=()=>{
    if(embedded){window.parent.postMessage('kc-return-normal',location.origin);return;}
    location.assign('./app/#/home');
  };
  const normal=()=>{
    session.replaceChildren(action(label,facility),action('通常モード',backToApp));
    practice();
  };
  const facility=()=>{
    document.onkeydown=null;
    session.replaceChildren(action('通常モードへ戻る',backToApp));
    show(el('section.facilityWelcome',{},
      el('div.facilityHeading',{},tag('施設のスマホ・タブレット用'),el('h1',{},label),
        p('申し送りと健康チェックを、職員の交代まで通して確認できます。')),
      el('div.two',{},
        el('section.card',{},el('h2',{},'操作を練習する'),
          p('架空の1拠点で、前の勤務の申し送りや確認待ちの回答から始めます。'),
          hint('この端末の画面だけに記録します。実際の氏名や介護情報は入力しないでください。'),
          action('練習用の勤務を始める',()=>practice(facility,true),true)),
        secureEntry({el,p,hint,tag})
      )));
  };
  if(embedded||location.hash==='#facility'||stationDestination(location.hash))facility();else normal();
}
function secureEntry({el,p,hint,tag}){
  const destination=stationDestination(location.hash);
  return el('section.card',{},el('h2',{},'職員専用の実証'),tag('登録端末のみ',true),
    p('登録写真での顔認証とドライブ同期に対応しています。'),
    destination?hint('端末証明書を確認します。移動先で接続を申請し、管理者の承認を受けてください。'):
      p('管理者から案内された専用のリンクを、登録済みの端末で開いてください。'),
    destination?el('a.btn',{className:'btn primary',href:destination,target:'_top',rel:'noopener noreferrer',referrerPolicy:'no-referrer'},'登録端末で接続する'):
      el('details',{},el('summary',{},'接続までの流れ'),
        hint('専用リンクで登録端末から接続を申請します。管理者の承認後、登録写真のある職員はカメラで顔を照合します。'),
        hint('担当拠点の名簿や記録を読み込み、確認した変更だけを保存します。外部のAIに情報は送りません。')),
    hint('この公開画面ではカメラと施設のデータを使用しません。'));
}
export function connected({s,session,tag,action,lock,changeShift}){
  const worker=s.people.find(x=>x.id===s.assigned);
  const exit=action(s.facility?'練習を終了':'ログアウト',async()=>{
    await post('exit');lock();
  });
  session.replaceChildren(tag(worker.name),exit);
  if(s.facility)session.insertBefore(action('担当を交代',changeShift),exit);
}
