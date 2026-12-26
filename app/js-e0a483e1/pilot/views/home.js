// 実証モードのホーム：いま必要な3つを大きく、ほかの機能は下にまとめる。
import { h, mount, icon, fmt } from '../../ui/dom.js';
import { app } from '../../app.js';
import { threeCounts, followList, face } from '../../views/shared.js';
import { kebbiSays, hello, familyName, tryingNote } from '../ui.js';
import { guide } from '../../adapters/concierge.js';
import { features } from '../features.js';
import { aiName } from '../ai.js';
import { voicePicker } from '../../ui/voice-picker.js';
import { waitingFix } from '../../views/people.js';
import { staleNote } from './drive-card.js';

export function pilotHomeView(main) {
  const me = app.me();
  const here = app.residentsHere();
  const c = threeCounts();
  const follow = followList(7);
  const checked = new Set(app.data.records.filter((r) => r.type === 'health' && new Date(r.recorded_at).toDateString() === new Date().toDateString()).map((r) => r.resident_id));
  const line = c.important ? `重要な申し送りが${c.important}件あります。先に確かめましょう。` : c.unread ? `まだ受け取っていない申し送りが${c.unread}件あります。` : '受け取っていない申し送りは、ありません。';
  const tile = (href, title, n, unit, sub, cls) => h('a.k-tile', { href, class: `${cls}${n ? '' : ' zero'}`, 'aria-label': `${title}　${unit}${n}件` }, h('b', {}, title), h('strong', {}, String(n)), h('span', {}, unit), h('small', {}, sub));
  const says = kebbiSays(`${hello()}、${familyName(me)}さん。${line}`);
  const big = (href, ic, title, text, cls, badge) => h('a.k-big', { href, class: cls }, h('span.k-big-ic', {}, icon(ic, 40)), h('span', {}, h('b', {}, title), h('small', {}, text)), badge ? h('span.k-badge', { 'aria-label': `${badge}件` }, String(badge)) : null);
  const toFix = app.can('fix') ? waitingFix().length : 0;
  const small = (href, ic, title) => h('a.k-small', { href }, icon(ic, 24), h('span', {}, title));
  mount(main, h('div.k-home', {},
    says.el,
    tryingNote(),
    features.link?.on ? staleNote() : null,
    h('nav.k-tiles', { 'aria-label': '確かめること' },
      tile('#/phone/receive', '申し送り', c.unread, '未受取', `${c.period}に${c.all}件`, 'all'),
      tile('#/important', '重要', c.important, '未受取', '必ず確かめる', 'imp'),
      tile('#/follow', '要フォロー', c.follow, '未確認', c.seen + c.done ? `確認${c.seen}・対応${c.done}` : '健康チェックから', 'fol')),
    h('nav.k-bigs', { 'aria-label': 'よく使う機能' },
      app.can('write') ? big('#/phone/handoff', 'mic', '申し送りを話す', 'いつもどおり話すだけ', 'talk') : big('#/phone/receive', 'ear', '申し送りを受け取る', '読む・聞く', 'talk'),
      app.has('health') ? big('#/tablet', 'heart', '健康チェック', `きょうは${checked.size}人が終わりました（${here.length}人中）`, 'check') : null,
      app.can('write') ? big('#/visit', 'home', '訪問・通所の記録', '入浴・食事もまとめて', 'care') : null,
      toFix ? big('#/admin/fix', 'check', '内容を確定する', '確定待ちの申し送りがあります', 'care', toFix) : null),
    h('section.k-panel', {}, h('h2', {}, '利用者のみなさん'),
      h('div.k-people', {}, here.map((r) => h('a.k-person', { href: `#/resident/${r.resident_id}` }, face(r, 56), h('b', {}, r.display_name), follow.includes(r.resident_id) ? h('span.pill.warn', {}, '要フォロー') : checked.has(r.resident_id) ? h('span.pill.ok', {}, 'きょう済み') : null)))),
    h('section.k-panel', {}, h('h2', {}, 'そのほかの記録と書類'),
      h('nav.k-smalls', { 'aria-label': 'そのほかの機能' }, small('#/kaizen', 'users', '困りごと・話し合い'), small('#/board', 'print', '一覧表を印刷'), small('#/admin/kasan', 'doc', '加算レポート'), app.has('caresoft') ? small('#/admin/caresoft', 'plug', '介護ソフトへ書き出し') : null, small('#/admin', 'db', '管理DB'), small('#/admin/residents', 'heart', '利用者の台帳'), small('#/admin/staff', 'users', '職員の台帳'), small('#/admin/master', 'doc', 'マスター情報'), small('#/admin/roster', 'camera', '名簿・顔写真'))),
    h('section.k-panel.k-quiet', {}, voicePicker('home_intro'),
      h('p', {}, `記録の保存先：${features.drive === 'google' ? 'Googleドライブ' : '練習用のドライブ（この端末の中）'}　／　AI：${aiName()}`),
      h('p', {}, `最後の記録：${app.data.records[0] ? fmt.ago(app.data.records[0].recorded_at) : 'まだありません'}`))));
  const first = app.justLoggedIn;
  app.justLoggedIn = false;
  guide(first ? [`name_${app.session.staff_id}`, 'pilot_hello'] : 'home_intro');
}
