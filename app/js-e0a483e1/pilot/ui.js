// 実証モードで共通に使う画面の部品。
import { h, mount, icon, toast, fmt } from '../ui/dom.js';
import { kebbiImage } from '../ui/avatar.js';
import { app, render } from '../app.js';
import { localService } from './api.js';
import { elevate } from './session.js';
import { syncState, syncNow } from './sync.js';
import { features } from './features.js';
import { TRIAL_ADMIN } from './trial-info.js';

/** Kebbiが話しかける帯。いますることを1文で伝える。 */
export function kebbiSays(text, { small = false } = {}) {
  const words = h('p', { 'aria-live': 'polite' }, text);
  return { el: h('div.k-says', { class: small ? 'small' : '' }, h('div.k-face', {}, kebbiImage()), h('div.k-bubble', {}, words)), set: (t) => { words.textContent = t; } };
}
export const errorLine = () => h('p.err.k-err', { role: 'alert' });

/** 数字4桁を入れる部品。4桁そろうと onDone を呼ぶ。 */
export function pinPad({ onDone, length = 4, show = false }) {
  let pin = '', busy = false;
  const dots = h('div.k-dots', { role: 'status' });
  const draw = () => { dots.setAttribute('aria-label', `${pin.length}桁入力済み`); mount(dots, Array.from({ length }, (_, i) => h('span', { class: i < pin.length ? 'on' : '' }, i < pin.length ? (show ? pin[i] : '●') : ''))); };
  const press = async (k) => {
    if (busy) return;
    if (k === 'del') pin = pin.slice(0, -1); else if (k === 'clear') pin = ''; else if (pin.length < length) pin += k;
    draw();
    if (pin.length !== length) return;
    busy = true;
    pad.classList.add('busy');
    try { await onDone(pin); } finally { busy = false; pin = ''; pad.classList.remove('busy'); if (pad.isConnected) draw(); }
  };
  const pad = h('div.k-pad', {}, dots, h('div.k-keys', {}, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'del'].map((k) => h('button', { type: 'button', class: k.length > 1 ? 'fn' : '', 'aria-label': k === 'del' ? '1文字消す' : k === 'clear' ? '全部消す' : k, onclick: () => press(k) }, k === 'del' ? icon('back', 26) : k === 'clear' ? '消す' : k))));
  const typed = (e) => { if (!pad.isConnected || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.modal-wrap') || e.target.closest?.('input, select, textarea')) return; if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); else return; e.preventDefault(); };
  document.addEventListener('keydown', typed);
  draw();
  return { el: pad, reset: () => { pin = ''; draw(); }, dispose: () => document.removeEventListener('keydown', typed) };
}

/** 記録がドライブに届いているかを示す印。押すと、その場で送り直す。 */
export function syncChip() {
  if (features.link) return linkChip();
  const el = h('button.top-btn.k-sync', { type: 'button', onclick: async () => { const ok = await syncNow(); toast(ok ? '記録をそろえました' : syncState.message || 'いまは送れません。つながると自動で送ります。', ok ? 'ok' : 'error'); } });
  const place = features.drive === 'google' ? 'ドライブ' : '練習用ドライブ';
  const draw = () => {
    const w = syncState.waiting, f = syncState.failed.length;
    const [ic, label, cls] = f ? ['info', `${f}件を確認`, 'bad'] : syncState.status === 'offline' ? ['clock', w ? `電波待ち ${w}件` : '電波待ち', 'wait'] : syncState.status === 'error' ? ['info', '送れません', 'bad'] : w || syncState.status === 'busy' ? ['sync', '送信中', 'wait'] : ['check', '保存ずみ', 'ok'];
    el.className = `top-btn k-sync ${cls}`;
    el.setAttribute('aria-label', `${place}：${label}`);
    mount(el, icon(ic, 18), h('span', {}, label));
  };
  const on = () => { if (!el.isConnected && on.shown) return window.removeEventListener('kc-sync', on); on.shown ||= el.isConnected; draw(); };
  window.addEventListener('kc-sync', on);
  draw();
  return el;
}

/** ドライブとのつながりの印。まだ送れていない件数を、いつも見える所に出す。 */
function linkChip() {
  const el = h('button.top-btn.k-sync', { type: 'button', onclick: () => app.go(features.link?.on || !features.link?.can ? '/admin' : '/connect') });
  const draw = async () => {
    const i = await (await localService()).info().catch(() => null);
    if (!i) return;
    const [ic, label, cls, long] = !i.on && !i.can ? ['phone', 'この端末だけ', 'ok', '記録はこの端末の中だけにあります'] : !i.on ? ['plug', 'つなぐ', 'wait', 'まだ施設の名簿につないでいません。押すと、つなぎ方を開きます'] : i.broken ? ['info', 'つなぎ直し', 'bad', 'ドライブにつなぎ直してください'] : i.error ? ['clock', i.waiting ? `電波待ち ${i.waiting}` : '電波待ち', 'wait', `ドライブにつながっていません。最後の更新は${fmt.dt(i.last)}です。つながると自動で送ります`] : i.waiting ? ['sync', '送信中', 'wait', `ドライブに${i.waiting}件を送っています`] : ['check', '保存ずみ', 'ok', `ドライブに保存ずみです（${fmt.dt(i.last)}）。押すと、管理DBを開きます`];
    el.className = `top-btn k-sync ${cls}`;
    el.setAttribute('aria-label', long); el.title = long;
    mount(el, icon(ic, 18), h('span', {}, label));
  };
  const on = () => { if (!el.isConnected && on.shown) { window.removeEventListener('kc-link', on); return window.removeEventListener('kc-sync', on); } on.shown ||= el.isConnected; clearTimeout(on.t); on.t = setTimeout(draw, 250); };
  window.addEventListener('kc-link', on); window.addEventListener('kc-sync', on);
  draw();
  return el;
}

/** 管理コードを入れる所。合っていれば30分だけ管理の画面を開く。 */
export function adminGate(body, title = '管理の画面') {
  const err = errorLine();
  const input = h('input', { type: 'password', autocomplete: 'off', 'aria-label': '管理コード', placeholder: '管理コード' });
  const button = h('button.btn.primary.big', { type: 'submit' }, icon('shield', 22), '開く');
  mount(body, h('form.card.k-gate', { onsubmit: async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    button.disabled = true; err.textContent = '';
    try { await elevate(input.value.trim()); render(); } catch (x) { err.textContent = x.message; input.value = ''; input.focus(); } finally { button.disabled = false; }
  } }, h('h2', {}, title), h('p', {}, '名簿・顔写真・つなぎ先を変えられる画面です。施設の管理者が、管理コードを入れて開きます。30分たつと自動で閉じます。'),
  features.trial ? h('p.demo-note', {}, icon('info', 16), h('span', {}, '練習用の管理コードは ', h('b', {}, TRIAL_ADMIN), ' です。')) : null, input, err, button));
}
/** 使用感の確認中だけ出す帯。実際の方のことを入れないよう、記録を入れる画面の近くに置く。 */
export const tryingNote = () => (features.trying ? h('p.k-trying', { role: 'note' }, icon('info', 20), h('span', {}, h('b', {}, '使用感の確認中です。'), '実際の方の体調や出来事は入れず、作り話で試してください。')) : null);
export const hello = () => { const n = new Date().getHours(); return n < 4 ? 'おつかれさまです' : n < 11 ? 'おはようございます' : n < 17 ? 'こんにちは' : 'おつかれさまです'; };
export const familyName = (p) => String(p?.display_name || p?.name || '').split(/\s+/)[0];

