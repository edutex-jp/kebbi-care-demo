import {switchMode} from '../integrated-mode.js';
import { intro } from '../ui/intro.js';
import { h, mount, icon, fmt, toast } from '../ui/dom.js';
import { ILLUST } from '../ui/illust.js';
import { app, setSession } from '../app.js';
import { audit, demoAge, shiftDemoDates } from '../store.js';
import { tourCard } from '../ui/tour.js';
import { unreadFor, followList } from './shared.js';
import { guide } from '../adapters/concierge.js';
import { voicePicker } from '../ui/voice-picker.js';
import { installBanner } from '../ui/install.js';

export function homeView(main) {
  const me = app.me();
  const here = app.residentsHere();
  const unread = unreadFor(app.session.staff_id, app.receiveHours);
  const period = app.receiveHours === 36 ? '36時間' : `${app.receiveHours / 24}日間`;
  const today = app.data.records.filter((r) => r.site_id === app.session.site_id && Date.now() - new Date(r.recorded_at) < 86400e3);
  const follows = followList(7);
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'おはようございます' : hour < 17 ? 'こんにちは' : 'おつかれさまです';

  const age = demoAge(app.data);
  const oldDemo = age.days >= 1 ? h('div.card.draft-bar', { role: 'status' }, h('span', {}, icon('clock', 18), `はじめから入っている架空の記録が${age.days}日前のものです。`),
    h('button.btn.primary.small', { type: 'button', onclick: async (e) => { e.currentTarget.disabled = true; try { await shiftDemoDates(age.days); await app.refresh(); toast('架空の記録を今日の日付に合わせました'); app.go('/home'); } catch { toast('日付を合わせられませんでした。', 'error'); } } }, '今日に合わせる')) : null;
  const movie = intro();
  const tour = tourCard(() => app.go('/home'));
  mount(main,
    switchMode(),
    h('section.home-hero', {},
      h('div.home-hero-media', {},
        movie.frame),
      h('div.home-hero-copy', {},
        h('p.kicker', {}, `${app.site()?.name || ''}`),
        h('h1', {}, greet + '、', h('span', { class: 'greet-name' }, me.display_name.split(' ')[0] + 'さん')),
        h('div.hero-stats', {},
          stat(unread.length, `未受取の申し送り（直近${period}）`, '#/phone/receive'),
          stat(today.filter((r) => r.type === 'handover').length, '申し送り（24時間）', '#/admin/records'),
          stat(follows.length, '要フォロー（7日）', '#/admin/health')))),
    oldDemo,
    tour,
    // 体験ガイド表示中は機能カードを畳み、導線を一本化する（閉じるとカードが出る）
    tour ? null : h('section.big-actions', {},
      action('#/phone/handoff', 'handoff', '申し送りを話す', '区切らず続けて話すだけ。AIが利用者ごと・7項目に仕分けます。', 'mic', 'primary'),
      action('#/phone/receive', 'receive', '申し送りを受け取る', `直近${period}の未受取 ${unread.length}件。読み上げと画面で確認できます。`, 'ear', ''),
      app.has('health') ? action('#/tablet', 'tablet', '健康チェック', app.has('vitals') ? 'Kebbiの質問と、カメラでの脈拍推定・Life Scanの結果取込。' : 'Kebbiの質問に、声かボタンで答えます。', 'tablet', '') : null,
      action('#/visit', 'visit', '訪問・通所の記録', '移動中でも1人ずつ。ご家族への連絡文まで作れます。', 'home', ''),
      action('#/admin/kasan', 'report', '加算レポート', '日々の記録から、委員会の資料と報告の数字を作ります。', 'doc', ''),
      action('#/admin', 'data', '管理DBを開く', '記録・利用者の経過・健康チェック・CSV出力・外部API連携。', 'db', '')),
    installBanner(),
    h('section.card.consult-bar', {}, h('p', {}, h('b', {}, '施設で使ってみたい方へ'), h('span', {}, '施設の状況をお聞きし、始め方をご提案します（2〜3分）。')), h('a.btn.primary', { href: '#/contact' }, icon('mail', 18), '導入を相談する')),
    h('section.card', {}, voicePicker('home_intro')),
    h('section.card.today', {},
      h('div.card-head', {}, h('h2', {}, '最近の動き'), h('a.link', { href: '#/admin/records' }, 'すべて見る')),
      h('ul.timeline', {}, app.data.records.filter((r) => r.site_id === app.session.site_id).slice(0, 6).map((r) => {
        const res = app.resident(r.resident_id);
        return h('li', {},
          h('span.tl-dot', { class: r.type }),
          h('a', { href: `#/resident/${r.resident_id}` },
            h('b', {}, res ? res.display_name : r.resident_id),
            h('span', {}, r.type === 'handover' ? `申し送り：${(r.confirmed_text || r.ai_summary || '').split('\n')[0] || '—'}` : `健康チェック：${(r.answers || []).map((a) => a.id).join('・')}`),
            h('small', {}, `${fmt.ago(r.recorded_at)}・${r.type === 'handover' ? app.staffName(r.staff_id) : 'タブレット'}`)));
      }))),
    h('nav.more-links', { 'aria-label': 'その他' }, [['#/board', 'print', '申し送りの一覧表（印刷）'], app.has('caresoft') ? ['#/admin/caresoft', 'plug', '介護ソフトへの書き出し'] : null, ['#/admin/trust', 'shield', 'AIの信頼性'], ['#/about', 'info', '導入をお考えの方へ']].filter(Boolean).map(([p, ic, l]) => h('a', { href: p }, icon(ic, 18), l))),
    h('section.home-foot', {},
      h('div.residents-strip', {}, here.map((r) => h('a.res-chip', { href: `#/resident/${r.resident_id}` }, h('span.face', { style: { background: `hsl(${r.hue} 55% 86%)` } }, r.display_name.slice(0, 1)), r.display_name.split(' ')[0]))),
      h('button.btn.ghost', { onclick: async () => { await audit('logout', {}, app.session.staff_id); setSession(null); app.go('/login'); } }, icon('logout', 18), 'ログアウト')));
  const first = app.justLoggedIn;
  app.justLoggedIn = false;
  const starting = first && main.querySelector('.tour') && !main.querySelector('.tour .done');
  guide(first ? [`hello_${app.session.staff_id}`, starting ? 'tour_start' : 'home_intro'] : 'home_intro');
  return movie.dispose;
}

function stat(n, label, href) {
  return h('a.hero-stat', { href }, h('b', {}, String(n)), h('span', {}, label));
}
function action(href, ill, title, text, ic, kind) {
  return h('a.action-card', { href, class: kind },
    h('div.action-ill', { html: ILLUST[ill] }),
    h('div.action-copy', {}, h('h3', {}, icon(ic, 22), title), h('p', {}, text)),
    icon('next', 22, 'chev'));
}
