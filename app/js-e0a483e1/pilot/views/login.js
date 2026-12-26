// 実証モードのログイン：お顔、または番号4桁。端末の持ち主でなくても、名簿に載っている方なら入れる。
import { h, mount, icon, toast } from '../../ui/dom.js';
import { app } from '../../app.js';
import { api, deviceToken, pilotConfig, localService } from '../api.js';
import { openSession } from '../session.js';
import { kebbiSays, pinPad, errorLine, hello } from '../ui.js';
import { switchMode } from '../../mode.js';
import { openCamera, closeCamera } from '../../adapters/vitals.js';
import { guide, say, stop, unlockAudio } from '../../adapters/concierge.js';
import { registerView } from './register.js';

const KIND = 'kcp.kind';
const STEPS = { find: 'お顔を枠に合わせてください', near: 'もう少し近づいてください', far: '少し離れてください', many: 'お一人だけで写ってください', hold: 'そのまま、正面を見てください', 'turn-left': 'ゆっくり、左を向いてください', 'turn-right': 'ゆっくり、右を向いてください', front: '正面に戻してください', done: '読み取りました' };
const CUES = { 'turn-left': 'face_turn', 'turn-right': 'face_turn', front: 'face_front' };

/** 端末の中だけで動く時は、登録の画面を出さずに、そのまま始められるようにする。 */
export async function enterHere() { deviceToken.set(await (await localService()).enter('この端末')); }

export async function loginView(main, again = false) {
  const cfg = await pilotConfig();
  if (!deviceToken.get()) { if (!cfg.trial) return registerView(main); await enterHere(); }
  const link = cfg.trial ? await (await localService()).info() : null;
  let kind = 'staff';
  try { if (localStorage.getItem(KIND) === 'resident') kind = 'resident'; } catch { /* 覚えられない端末 */ }
  let entry = null, camera = null, pad = null, leaving = false;
  const says = kebbiSays(`${hello()}。お顔か、番号で入れます。`);
  const stage = h('div.k-stage');
  const err = errorLine();
  const siteName = h('span.k-site', {}, '');

  function closeScan() { camera?.abort(); camera = null; }
  function start() {
    closeScan(); stop();
    pad?.dispose();
    const staff = kind === 'staff';
    const ready = entry?.faces?.[kind];
    pad = pinPad({ show: !staff, onDone: byPin });
    mount(stage,
      h('div.k-kinds', { role: 'group', 'aria-label': 'ログインする方' }, [['staff', '職員', 'users'], ['resident', '利用者', 'heart']].map(([k, l, ic]) => h('button', { type: 'button', class: k === kind ? 'on' : '', 'aria-pressed': String(k === kind), onclick: () => { kind = k; try { localStorage.setItem(KIND, k); } catch { /* noop */ } err.textContent = ''; says.set(k === 'staff' ? `${hello()}。お顔か、番号で入れます。` : 'お会いできて、うれしいです。お顔か、番号で始めましょう。'); start(); } }, icon(ic, 24), l))),
      h('div.k-ways', {},
        h('div.k-way', {},
          h('button.k-face-btn', { type: 'button', disabled: !ready, onclick: byFace }, h('span.k-oval', {}, icon('camera', 40)), h('b', {}, 'お顔で入る')),
          h('p.k-hint', {}, !entry ? '確認しています…' : ready ? '登録したお顔の写真と照らし合わせます。カメラの映像は、保存も送信もしません。' : `${staff ? '職員' : '利用者'}のお顔の写真が、まだ登録されていません。番号で入ってください。`)),
        h('div.k-way', {},
          h('p.k-pin-title', {}, h('b', {}, staff ? '職員番号の4桁' : '利用者番号の4桁'), h('span', {}, staff ? '例：S0012 → 0012' : '例：U012 → 0012（頭に0を付けます）')),
          pad.el)),
      err);
  }
  async function done(found) {
    stop();
    const p = found.person;
    says.set(`${p.name}さんですか？`);
    guide('face_confirm');
    const yes = h('button.btn.primary.big', { type: 'button', onclick: async () => {
      if (leaving) return;
      leaving = true; yes.disabled = no.disabled = true;
      mount(yes, h('span.k-spin'), '準備しています');
      try {
        const r = await openSession(found.ticket);
        app.justLoggedIn = true;
        const next = r.me.kind === 'resident' ? `/tablet/check/${r.me.id}` : app.afterLogin && !/^\/(login|mode|register|tablet)/.test(app.afterLogin) ? app.afterLogin : '/home';
        app.afterLogin = null;
        if (r.me.kind === 'resident') app.tabletResident = r.me.id;
        app.go(next);
      } catch (e) { leaving = false; err.textContent = e.message; start(); stage.append(err); }
    } }, icon('check', 24), 'はい、はじめる');
    const no = h('button.btn.ghost.big', { type: 'button', onclick: () => { says.set('もう一度、お願いします。'); start(); } }, 'ちがいます');
    pad?.dispose();
    mount(stage, h('div.k-confirm', {}, h('span.k-initial', {}, p.name.slice(0, 1)), h('h2', {}, `${p.name} さん`), h('p', {}, `${p.kind === 'staff' ? '職員番号' : '利用者番号'}　${p.id}`), h('p.k-hint', {}, found.method === 'face' ? 'お顔で確認しました' : '番号で確認しました'), h('div.k-two', {}, no, yes)), err);
    yes.focus({ preventScroll: true });
  }
  async function byPin(pin) {
    err.textContent = '';
    unlockAudio();
    try {
      const r = await api('/v1/auth/pin', { method: 'POST', json: { kind, pin } });
      if (r.choose) return choose(r.choose, pin);
      await done(r);
    } catch (e) { fail(e); }
  }
  function choose(list, pin) {
    says.set('同じ番号の方がいます。お名前を押してください。');
    mount(stage, h('div.k-choose-name', {}, list.map((p) => h('button.btn.big', { type: 'button', onclick: async () => { try { await done(await api('/v1/auth/pin', { method: 'POST', json: { kind, pin, id: p.id } })); } catch (e) { start(); fail(e); } } }, p.name)), h('button.btn.ghost', { type: 'button', onclick: start }, '戻る')), err);
  }
  function fail(e) {
    err.textContent = e.message;
    if (e.code === 'device') { deviceToken.set(''); if (!cfg.trial) return registerView(main, e.message); if (!again) return enterHere().then(() => app.go('/login')); }
    if (e.code === 'pin') guide('tablet_pin_wrong');
  }
  async function byFace() {
    unlockAudio(); stop();
    err.textContent = '';
    closeScan();
    pad?.dispose();
    camera = new AbortController();
    const { signal } = camera;
    const video = h('video.k-video', { playsinline: true, muted: true });
    const status = h('p.k-status', { role: 'status' }, 'カメラを準備しています…');
    const ring = h('div.k-cam', {}, video, h('span.k-ring', { 'aria-hidden': 'true' }), h('span.k-arrow', { 'aria-hidden': 'true' }));
    mount(stage, h('div.k-scan', {}, ring, status, h('button.btn.ghost.big', { type: 'button', onclick: () => { says.set('番号で入れます。'); start(); } }, '番号で入る')), err);
    says.set('カメラに、お顔を向けてください。');
    guide('face_start');
    const off = () => { if (document.hidden) { start(); toast('画面を離れたため、カメラを閉じました。'); } };
    document.addEventListener('visibilitychange', off);
    try {
      const { scanFace } = await import('../face.js');
      await openCamera(video, signal);
      let last = '';
      const seen = await scanFace(video, { signal, gentle: kind === 'resident', onStep: (s) => {
        if (s === last || signal.aborted) return;
        ring.dataset.step = s; status.textContent = STEPS[s];
        if (CUES[s] && CUES[last] !== CUES[s]) guide(CUES[s]);
        last = s;
      } });
      closeCamera(video);
      status.textContent = '照らし合わせています…';
      const r = await api('/v1/auth/face', { method: 'POST', json: { kind, ...seen } });
      if (signal.aborted) return;
      guide('face_ok');
      await done(r);
    } catch (e) {
      if (signal.aborted) return;
      closeCamera(video);
      const text = { NotAllowedError: 'カメラが許可されていません。端末の設定で許可するか、番号で入ってください。', NotFoundError: 'カメラが見つかりません。番号で入ってください。', NotReadableError: 'ほかのアプリがカメラを使っています。閉じるか、番号で入ってください。' }[e.name] || (e.code === 'timeout' ? 'お顔を読み取れませんでした。明るい所で試すか、番号で入ってください。' : e.message);
      start();
      says.set('番号を押してください。');
      err.textContent = text;
      if (e.code === 'device') return fail(e);
      say('face_ng').catch(() => {});
    } finally { document.removeEventListener('visibilitychange', off); }
  }

  const hint = link && !link.on ? h('p.k-trial', { hidden: true }, icon('info', 18), h('span', {}, h('b', {}, 'はじめから入っている、架空の名簿です。'), '職員は 0001・0002、利用者は 0001〜0006 で入れます。記録はこの端末の中だけに残ります。', '')) : null;
  // まだつないでいない端末では、施設の名簿につなぐ入口を、番号を押す所の上に出す
  const invite = link && !link.on && link.can ? h('a.k-invite', { href: '#/connect' }, icon('plug', 28), h('span', {}, h('b', {}, '施設の名簿で使う方は、こちら'), h('small', {}, 'はじめの1回だけ、番号を入れてGoogleドライブに接続します')), icon('next', 22)) : link?.broken ? h('a.k-invite', { href: '#/connect' }, icon('info', 28), h('span', {}, h('b', {}, 'ドライブにつなぎ直してください'), h('small', {}, '名簿が入れ替わりました。番号をもう一度入れてください')), icon('next', 22)) : null;
  mount(main, h('section.k-login', {},
    h('header.k-login-top', {}, h('div', {}, h('b', {}, 'Kebbi Care'), siteName), h('button.link-btn', { type: 'button', onclick: () => switchMode('demo') }, 'デモモードへ')),
    says.el, invite, stage,
    h('footer.k-login-foot', {}, hint,
      h('div.k-links', {}, h('button.link-btn', { type: 'button', onclick: () => { unlockAudio(); say('pilot_login'); } }, icon('speaker', 18), 'Kebbiの案内を聞く'), h('a.link', { href: '#/mode' }, '使い方の選択に戻る')))));
  start();
  api('/v1/entry').then((r) => { entry = r; siteName.textContent = r.site.name; if (hint) hint.hidden = r.site.id !== 'trial-hidamari'; if (main.isConnected && !camera && stage.querySelector('.k-ways')) start(); }).catch((e) => { if (e.code === 'device') fail(e); else { entry = { faces: {} }; err.textContent = e.message; } });
  guide('pilot_login');
  return () => { closeScan(); pad?.dispose(); stop(); };
}
