import {switchMode} from '../integrated-mode.js';
import { intro } from '../ui/intro.js';
import { h, mount, icon } from '../ui/dom.js';
import { startDemo } from '../ui/demo-start.js';
import { voicePicker } from '../ui/voice-picker.js';
export function loginView(main) {
 const movie = intro();
 mount(main,h('section.login',{},
 h('div.login-hero', {},
        movie.frame,
        h('div.hero-copy', {},
          h('p.kicker', {}, 'ケアの記録と引き継ぎ'),
          h('h1', {}, '話すだけで、', h('br'), 'ケアが次の人へつながる。'),
          h('p', {}, '職員の申し送りから、', 'Kebbiと行う健康チェックまで。架空のデータで体験でき、再読み込みで初期状態に戻ります。'),
          h('details.credit', {}, h('summary', {}, '写真・音声の出典'), '写真：PoCで使用したKebbi（実写）・NUWA Robotics公式写真・実証協力先の提供画像から作成／イラストは提供されたKebbi 3の写真をもとに作成／自己紹介はKebbi Studioの音源、それ以外の定型案内は同音源をもとにした合成音声／デモの職員音声：Style-Bert-VITS2・JVNVコーパス（CC BY-SA 4.0）'))),
      
 h('div.login-card.card',{},
   h('div.edx-caption',{},'EDUTEX　体験版'),
   h('h2',{},'Kebbi Care'),
   h('p.edx-copy',{},'架空の施設で、夜勤の申し送りを確認し、健康チェックの流れを試せます。実在する方の情報は入力しないでください。'),
   h('button.btn.primary.big',{type:'button',onclick:startDemo},icon('play',20),'架空の施設で体験する'),
   switchMode(),
   h('p.edx-copy',{},'マイク・カメラ・実機は使用しません。医療判断や実際のケアには使えません。'),
   voicePicker()
 )));
 return ()=>movie.dispose();
}
