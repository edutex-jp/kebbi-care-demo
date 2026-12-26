// はじめてつなぐ画面。番号を入れるのは、その端末で1回だけ。何を・どこから持ってきて・入れるとどうなるかを、順番に見せる。
import { h, mount, icon, modal } from '../../ui/dom.js';
import { app } from '../../app.js';
import { localService, deviceToken, pilotConfig } from '../api.js';
import { closeSession } from '../session.js';
import { syncNow } from '../sync.js';
import { kebbiSays, errorLine } from '../ui.js';
import { guide, say, stop, unlockAudio } from '../../adapters/concierge.js';

const deviceName = () => (/iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'パソコン');

export async function linkView(main, given = '') {
  const [cfg, s] = [await pilotConfig(), await localService()];
  if (!cfg.trial || !cfg.driveApi) return app.go(cfg.trial ? '/login' : '/register');
  const before = await s.info();
  let kind = 'ticket', busy = false;
  const says = kebbiSays(before.broken ? '名簿が新しくなりました。番号を、もう一度だけ入れてください。' : 'はじめの1回だけ、番号を入れます。次からは、自動でつながります。');
  const stage = h('div');
  const err = errorLine();
  const ticket = h('input.k-code', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 9, placeholder: '0000-0000', 'aria-label': '登録番号8桁', value: /^\d{4}-?\d{4}$/.test(given) ? given.replace(/^(\d{4})-?(\d{4})$/, '$1-$2') : '', oninput: (e) => { const d = e.target.value.normalize('NFKC').replace(/\D/g, '').slice(0, 8); e.target.value = d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d; err.textContent = ''; ready(); } });
  const admin = h('input', { type: 'password', autocomplete: 'off', placeholder: '管理コード', 'aria-label': '管理コード', oninput: () => { err.textContent = ''; ready(); } });
  const name = h('input', { type: 'text', maxlength: 40, value: deviceName(), 'aria-label': 'この端末の呼び名' });
  const go = h('button.btn.primary.big', { type: 'submit', disabled: true }, icon('sync', 24), '接続する');
  const ready = () => { go.disabled = busy || (kind === 'ticket' ? ticket.value.replace(/\D/g, '').length !== 8 : admin.value.trim().length < 8); };

  function form() {
    const field = h('div');
    const pick = () => mount(field, kind === 'ticket' ? [ticket, h('p.k-hint', {}, '1回だけ使えます。出してから24時間で切れます。')] : [admin, h('p.k-hint', {}, '入れた文字は見えません。間違えた時は、もう一度入れてください。')]);
    const kinds = h('div.k-link-kinds', { role: 'group', 'aria-label': '持っている番号' });
    const drawKinds = () => mount(kinds, [['ticket', '登録番号（数字8桁）', '職員の方。管理者から受け取った番号です'], ['admin', '管理コード', '管理者の方。設置の時に決めたコードです']].map(([k, t, d]) => h('button', { type: 'button', class: k === kind ? 'on' : '', 'aria-pressed': String(k === kind), onclick: () => { kind = k; err.textContent = ''; drawKinds(); pick(); ready(); (k === 'ticket' ? ticket : admin).focus(); } }, h('b', {}, t), h('small', {}, d))));
    drawKinds(); pick(); ready();
    mount(stage, h('form.k-link', { onsubmit: submit }, h('h1', {}, 'Googleドライブに接続する'),
      h('ol.k-link-steps', {},
        h('li', {}, h('i', {}, '1'), h('b', {}, 'どちらの番号を持っていますか？'), kinds),
        h('li', {}, h('i', {}, '2'), h('b', {}, '番号を入れる'), field),
        h('li', {}, h('i', {}, '3'), h('b', {}, 'この端末の呼び名'), h('div', {}, name, h('p.k-hint', {}, 'あとで見分けるための名前です。例：2階のタブレット')))),
      err, go,
      h('details', {}, h('summary', {}, '番号がわからない時は'), h('ul.plain', {}, h('li', {}, h('b', {}, '登録番号'), '：つながっている端末の「管理DB → つなぎ先と端末 → 端末を足す」で、管理者が出します。'), h('li', {}, h('b', {}, '管理コード'), '：設置の担当者に聞いてください（AWSのSecrets Managerに入っています）。'))),
      h('p.k-note', {}, icon('shield', 22), h('span', {}, 'つなぐと、名簿と記録の控えがこの端末に入ります。', h('b', {}, '施設で管理している端末だけ'), 'で使ってください。'))));
  }
  function progress(at) {
    const steps = ['番号を確かめています', '名簿と記録を受け取っています', '使えるように準備しています'];
    mount(stage, h('div.k-link', { role: 'status' }, h('h1', {}, '接続しています'), h('ul.k-link-go', {}, steps.map((t, i) => h('li', { class: i < at ? 'done' : i === at ? 'now' : '' }, i < at ? icon('check', 24) : i === at ? h('span.k-spin') : icon('dot', 24), t))), h('p.k-hint', {}, '10秒ほどかかります。画面を閉じずにお待ちください。')));
  }
  function finished(r) {
    says.set('つながりました！これで準備はおしまいです。');
    say('device_ok').catch(() => {});
    mount(stage, h('div.k-link.k-link-done', {}, icon('check', 40), h('h1', {}, 'つながりました'), h('p', {}, h('b', {}, r.site)),
      h('div.k-link-count', {}, [['利用者', r.residents], ['職員', r.staff], ['記録', r.got]].map(([t, n]) => h('div', {}, h('b', {}, String(n)), t))),
      h('p', {}, '記録は、保存するたびに自動でドライブへ届きます。', h('br'), '次からは、番号を入れる必要はありません。'),
      h('button.btn.primary.big', { type: 'button', onclick: () => app.go('/login') }, icon('users', 24), '職員番号で入る')));
  }
  async function submit(e) {
    e.preventDefault();
    if (busy || go.disabled) return;
    unlockAudio(); stop();
    busy = true; err.textContent = '';
    const code = kind === 'ticket' ? ticket.value : admin.value.trim(), label = name.value.trim() || deviceName();
    progress(0);
    const next = setTimeout(() => { if (busy && main.isConnected) progress(1); }, 2500);
    const attempt = async (more = {}) => {
      try { return await s.connect({ code, label, ...more }); }
      catch (x) {
        if (x.code !== 'waiting') throw x;
        return await modal('まだ送っていない記録があります', h('p', {}, `${x.message}つなぎ直すと、この記録は送れずに消えます。`), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '消してつなぎ直す', value: true, kind: 'danger' }]) ? attempt({ ...more, force: true }) : null;
      }
    };
    try {
      if (app.session) await syncNow().catch(() => {});
      let r = await attempt();
      if (r?.choose) { const id = await modal('どの拠点で使いますか？', h('p', {}, 'この端末で使う拠点を選んでください。'), r.choose.map((x) => ({ label: x.name, value: x.id }))); r = id ? await attempt({ site: id }) : null; }
      clearTimeout(next);
      if (!r) { busy = false; return form(); }
      progress(2);
      deviceToken.set(r.device_token);
      if (app.session) await closeSession({ send: false });
      app.afterLogin = null;
      finished(r);
    } catch (x) { clearTimeout(next); busy = false; form(); err.textContent = x.code === 'code' ? (kind === 'admin' ? '管理コードが違います。もう一度入れてください。' : '登録番号が違うか、期限が切れています。管理者に、新しい番号を出してもらってください。') : x.message; ready(); (kind === 'ticket' ? ticket : admin).focus(); }
  }
  mount(main, h('section.k-login', {},
    h('header.k-login-top', {}, h('div', {}, h('b', {}, 'Kebbi Care'), h('span.k-site', {}, 'はじめの接続')), h('a.link', { href: app.session ? '#/admin' : '#/login' }, '戻る')),
    says.el, stage));
  form();
  if (!given) guide('device_register');
  return () => stop();
}
