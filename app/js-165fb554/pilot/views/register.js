// 端末の登録（最初の1回だけ）。管理者から受け取った8桁の番号を入れる。
import { h, mount, icon, toast } from '../../ui/dom.js';
import { app } from '../../app.js';
import { api, deviceToken, pilotConfig } from '../api.js';
import { kebbiSays, errorLine } from '../ui.js';
import { switchMode } from '../../mode.js';
import { guide, say, stop, unlockAudio } from '../../adapters/concierge.js';
import { isStandalone } from '../../ui/install.js';
import { TRIAL_CODE } from '../trial-info.js';

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const guessName = () => (/iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? (/Mobile/.test(navigator.userAgent) ? 'Androidスマホ' : 'Androidタブレット') : 'パソコン');

export async function registerView(main, given = '') {
  const cfg = await pilotConfig();
  const invited = /^\d{4}-?\d{4}$/.test(given) ? given : '';
  const err = errorLine();
  if (given && !invited) err.textContent = given;
  const code = h('input.k-code', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 9, placeholder: '0000-0000', 'aria-label': '登録番号8桁', value: invited || (cfg.trial ? TRIAL_CODE : ''), oninput: (e) => { const d = e.target.value.normalize('NFKC').replace(/\D/g, '').slice(0, 8); e.target.value = d.length > 4 ? `${d.slice(0, 4)}-${d.slice(4)}` : d; err.textContent = ''; } });
  const label = h('input', { type: 'text', maxlength: 40, value: guessName(), 'aria-label': '端末の呼び名' });
  const admin = h('input', { type: 'password', autocomplete: 'off', 'aria-label': '管理コード', placeholder: '管理コード' });
  const go = h('button.btn.primary.big', { type: 'submit' }, icon('check', 24), 'この端末を登録する');
  const first = h('details.k-first', {}, h('summary', {}, '最初の1台を登録する（管理者の方）'), h('p', {}, '登録番号を出せる端末がまだない時だけ使います。設置の時に決めた管理コードを入れてください。'), admin);
  let site = '';
  async function submit(e) {
    e?.preventDefault();
    if (go.disabled) return;
    unlockAudio();
    err.textContent = '';
    const digits = code.value.replace(/\D/g, '');
    if (digits.length !== 8 && !admin.value) { err.textContent = '登録番号の8桁を入れてください。'; code.focus(); return; }
    go.disabled = true;
    try {
      const r = await api('/v1/device/register', { method: 'POST', json: { code: digits, label: label.value.trim(), ...(admin.value ? { admin_code: admin.value.trim(), site, ...(first1 ? { first: { site: first1.site.value, id: first1.id.value, name: first1.name.value } } : {}) } : {}) }, timeout: 90000 });
      if (r.first) return askFirst(r.site);
      if (r.choose) { mount(pick, h('p', {}, 'どの拠点で使いますか？'), r.choose.map((s) => h('button.btn.big', { type: 'button', onclick: () => { site = s.id; go.disabled = false; submit(); } }, s.name))); return; }
      deviceToken.set(r.device_token);
      toast(`${r.site.name}の端末として登録しました`);
      say('device_ok').catch(() => {});
      app.go('/login');
    } catch (x) { err.textContent = x.message; if (x.code !== 'first') admin.value = ''; } finally { go.disabled = false; }
  }
  // 名簿がまだ空の時だけ：最初に入る職員を1人入れる
  let first1 = null;
  function askFirst(place) {
    first1 = { site: h('input', { type: 'text', value: place || '', maxlength: 40, placeholder: '例：ひだまりの家' }), id: h('input', { type: 'text', maxlength: 5, placeholder: 'S0001', autocapitalize: 'characters' }), name: h('input', { type: 'text', maxlength: 40, placeholder: '山田 花子' }) };
    mount(pick, h('div.k-note', {}, icon('info', 22), h('div', {}, h('b', {}, 'ドライブの名簿が、まだ空です'), h('p', {}, '最初に使う職員を1人だけ入れてください。ほかの方は、ログインした後の「名簿・顔写真」か、ドライブの「01_名簿」の表で足せます。'))),
      h('label.field', {}, h('span', {}, '施設（拠点）の名前'), first1.site), h('label.field', {}, h('span', {}, '職員番号（英字1つ＋数字4桁）'), first1.id), h('label.field', {}, h('span', {}, 'お名前（姓と名の間を空ける）'), first1.name));
    (place ? first1.id : first1.site).focus();
  }
  const pick = h('div.k-choose-name');
  mount(main, h('section.k-login', {},
    h('header.k-login-top', {}, h('div', {}, h('b', {}, 'Kebbi Care'), h('span.k-site', {}, '端末の登録')), h('button.link-btn', { type: 'button', onclick: () => switchMode('demo') }, 'デモモードへ')),
    kebbiSays('はじめに、この端末を登録します。1回だけで終わります。').el,
    IOS && !isStandalone() && !cfg.trial ? h('div.k-note', {}, icon('info', 22), h('div', {}, h('b', {}, '先に、ホーム画面に追加してください'), h('p', {}, 'iPhone・iPadでは、Safariとホーム画面のアプリの登録が別になります。追加したアイコンから開いて登録してください。'), h('a.btn.small', { href: '#/install' }, '追加のしかたを見る'))) : null,
    h('form.k-register', { onsubmit: submit }, h('label.field', {}, h('span', {}, '登録番号（管理者から受け取った8桁）'), code), h('label.field', {}, h('span', {}, '端末の呼び名（あとで見分けるため）'), label), pick, err, go, cfg.trial ? null : first),
    h('footer.k-login-foot', {}, cfg.trial ? h('p.k-trial', {}, icon('info', 18), h('span', {}, h('b', {}, '練習用です。'), '番号はあらかじめ入っています。そのまま登録してください。記録はこの端末の中だけに残ります。')) : h('p.k-foot', {}, '登録していない端末からは、職員番号を知っていても入れません。端末をなくした時は、管理者がすぐに止められます。'), cfg.drive ? h('a.link', { href: `${cfg.drive}?mode=pilot` }, 'Googleドライブとつながる実証モードへ') : null, h('a.link', { href: '#/mode' }, '使い方の選択に戻る'))));
  guide('device_register');
  return () => stop();
}
