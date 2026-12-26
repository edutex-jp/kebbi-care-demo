// 最初の画面：デモモードと実証モードを選ぶ。
import { h, mount, icon } from '../../ui/dom.js';
import { mode, switchMode } from '../../mode.js';
import { kebbiSays } from '../ui.js';
import { say, unlockAudio, stop } from '../../adapters/concierge.js';
import { isStandalone } from '../../ui/install.js';
import { pilotConfig } from '../api.js';

export function modeView(main) {
  document.documentElement.classList.add('k-warm');
  const card = (id, title, lead, points, label, cls) => h('button.k-mode', { type: 'button', class: cls, onclick: () => { unlockAudio(); switchMode(id, id === 'demo' ? '#/login' : '#/login'); } },
    h('b', {}, title), h('span.k-mode-lead', {}, lead), h('ul', {}, points.map((p) => h('li', {}, icon('check', 18), p))), h('span.k-mode-go', {}, label, icon('next', 22)));
  mount(main, h('section.k-choose', {},
    kebbiSays('こんにちは。どちらで使いますか？').el,
    h('h1', {}, '使い方を選んでください'),
    h('div.k-modes', {},
      card('pilot', '実証モード', '施設の職員・利用者が使う', ['お顔か番号でログイン', '記録はGoogleドライブと同期', 'ほかの端末にもすぐ届く'], mode === 'pilot' ? '続ける' : '実証モードを開く', 'pilot'),
      card('demo', 'デモモード', '架空のデータで試す', ['ログインなしで体験できる', '記録はこの端末の中だけ', 'ご説明・ご紹介に'], mode === 'demo' ? '続ける' : 'デモモードを開く', 'demo')),
    h('p.k-foot', {}, '2つのモードの記録は、別々に保存されます。混ざることはありません。'),
    h('div.k-links', {}, h('button.link-btn', { type: 'button', onclick: () => { unlockAudio(); say('mode_intro'); } }, icon('speaker', 18), 'Kebbiの案内を聞く'), isStandalone() ? null : h('a.link', { href: '#/install' }, 'ホーム画面に追加する'))));
  // 中継サーバーにつながっていない公開先では、実証モードは「練習」だと、選ぶ前に分かるようにする
  pilotConfig().then((c) => {
    const pilot = main.querySelector('.k-mode.pilot');
    if (!c.trial || !pilot) return;
    if (!c.driveApi) pilot.querySelector('b').textContent = '実証モード（練習）';
    (c.driveApi ? ['設定なしで、すぐ使える', 'お顔か番号でログイン', '番号を1回入れると、ドライブと自動で同期'] : ['お顔か番号でログイン', '記録はこの端末の中だけ', 'マスタ登録シートも試せる']).forEach((t, i) => { pilot.querySelectorAll('li')[i].lastChild.textContent = t; });
    if (c.drive) main.querySelector('.k-links')?.prepend(h('a.link', { href: `${c.drive}?mode=pilot` }, 'Googleドライブとつながる実証モードへ'));
  }).catch(() => {});
  return () => { stop(); if (mode !== 'pilot') document.documentElement.classList.remove('k-warm'); };
}
