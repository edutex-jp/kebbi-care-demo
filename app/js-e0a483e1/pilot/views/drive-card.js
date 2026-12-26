// 管理DBのいちばん上に出す、Googleドライブとのつながり。つなぐ前は「接続する」、つないだ後は、いまの状態を見せる。
import { h, mount, icon, toast, modal, fmt } from '../../ui/dom.js';
import { app, render } from '../../app.js';
import { localService, deviceToken, pilotConfig } from '../api.js';
import { closeSession } from '../session.js';
import { refreshMasters, syncNow } from '../sync.js';
import { features } from '../features.js';

const pilotOnly = 'https://care.edutex.co.jp/';
let last = null; // 直前の結果（同じ画面にいる間だけ見せる）
const told = (r) => `受け取った記録${r.got}件・送った記録${r.sent}件${r.audio ? `・録音${r.audio}件` : ''}`;

/** ドライブと更新する。ログインしたまま、名簿と記録を新しくする。 */
export async function updateNow() {
  const s = await localService();
  try {
    await syncNow(); // 画面で保存した記録を、先に端末の控えへ入れる
    last = await s.exchange(app.session?.staff_id || '');
    await refreshMasters(); await syncNow(); await app.refresh();
    toast(`更新しました。${told(last)}`);
    return true;
  } catch (e) { toast(e.message, 'error'); return false; }
}
/**
 * つないだ後の自動の更新。記録を保存した時はすぐに、開いている間は30秒ごとに、送って受け取る。
 * 新しい記録か名簿が届いた時だけ、画面の中身を新しくする。
 */
export function startAuto() {
  let running = false, soon = null;
  const run = async () => {
    if (running || document.hidden || !app.session || !features.link?.on) return;
    running = true;
    try {
      const s = await localService(), r = await s.exchange(app.session.staff_id || '', { quick: true });
      if (app.session && (r.got || r.roster || r.changed)) { if (r.roster) await refreshMasters(); await syncNow(); }
    } catch { /* 電波がない時など。印に出し、次の回でやり直す */ } finally { running = false; }
  };
  const later = () => { clearTimeout(soon); soon = setTimeout(async () => { if ((await (await localService()).info()).waiting) run(); }, 1200); };
  window.addEventListener('kc-sync', later);
  window.addEventListener('online', run);
  document.addEventListener('visibilitychange', run);
  setInterval(run, 30000);
}
async function leave() {
  const s = await localService(), i = await s.info();
  if (!await modal('接続をやめて、この端末から消しますか？', h('div', {}, i.waiting ? h('p.err', {}, `まだ送っていない記録が${i.waiting}件あります。消すと元に戻せません。`) : null, h('p', {}, 'この端末に入っている名簿と記録の控えを消します。ドライブの名簿と記録は、そのまま残ります。')), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '消す', value: true, kind: 'danger' }])) return;
  await closeSession({ send: false });
  await s.disconnect();
  deviceToken.set(''); last = null;
  toast('この端末から消しました。はじめの架空の名簿に戻ります。');
  app.go('/login');
}
export function driveCard() {
  const box = h('section.k-drive', { 'aria-label': 'Googleドライブとの接続' });
  const run = async (label, job) => { mount(box, h('p.k-drive-busy', { role: 'status' }, h('span.k-spin'), label)); const done = await job(); if (box.isConnected) { if (done) render(); else draw(); } };
  async function draw() {
    const [i, cfg] = [await (await localService()).info(), await pilotConfig()];
    const text = (title, lead, cls = '') => h('div.k-drive-text', { class: cls }, h('b', {}, title), h('small', {}, lead));
    if (!i.can) return mount(box, icon('db', 28), text('この画面は、端末の中だけで動きます', 'Googleドライブとつなぐ時は、実証用のアドレスを開いてください。'), h('a.btn.primary', { href: `${cfg.drive || pilotOnly}?mode=pilot` }, '実証用のアドレスを開く'));
    if (!i.on) return mount(box, icon('db', 28), text('まだ、施設の名簿につないでいません', 'はじめの1回だけ、番号を入れて接続します。その後は、記録が自動でGoogleドライブに届きます。'), h('a.btn.primary.big', { href: '#/connect' }, icon('sync', 22), 'Googleドライブに接続する'));
    if (i.broken) return mount(box, icon('info', 28), text('つなぎ直しが必要です', 'ドライブの名簿が入れ替わりました。管理コードか登録番号を入れてください。', 'warn'), h('a.btn.primary', { href: '#/connect' }, icon('sync', 20), 'つなぎ直す'));
    const kinds = i.refused.slice(-10).reverse();
    mount(box, icon(i.waiting ? 'clock' : 'check', 28),
      text(i.waiting ? `まだ送れていない記録が${i.waiting}件あります` : 'Googleドライブとつながっています', `${i.site}　最後の更新：${fmt.dt(i.last)}（${fmt.ago(i.last)}）${last ? `　${told(last)}` : ''}`, i.waiting ? 'warn' : ''),
      h('div.k-drive-btns', {}, h('button.btn.primary', { type: 'button', onclick: () => run('ドライブと更新しています…', updateNow) }, icon('sync', 20), 'いますぐ更新する'), h('button.link-btn', { type: 'button', onclick: leave }, '接続をやめて消す')),
      h('p.k-drive-foot', {}, i.error ? '電波がないか、ドライブが混み合っています。記録はこの端末に残っていて、つながると自動で送ります。' : '記録は、保存するたびに自動で送ります。ほかの端末の記録は、開いている間、30秒ごとに届きます。'),
      kinds.length ? h('details.k-warns', {}, h('summary', {}, icon('info', 18), `ドライブが受け付けなかった記録が${i.refused.length}件あります`), h('ul', {}, kinds.map((f) => h('li', {}, `${fmt.dt(f.at)}　${f.rejected}`)))) : null);
  }
  mount(box, h('p.k-drive-busy', {}, h('span.k-spin'), '確かめています…'));
  draw().catch((e) => mount(box, h('p.err', {}, e.message)));
  return box;
}
/** ホームに出す知らせ：つながらないまま、送れていない記録がある時・しばらく届いていない時。 */
export function staleNote() {
  const el = h('a.k-stale', { href: '#/admin', hidden: true });
  localService().then((s) => s.info()).then((i) => {
    const hours = i.last ? (Date.now() - Date.parse(i.last)) / 3600e3 : 99;
    if (!i.broken && !(i.error && (i.waiting || hours > 1))) return;
    el.hidden = false;
    mount(el, icon('sync', 22), h('span', {}, h('b', {}, i.broken ? 'ドライブにつなぎ直してください' : i.waiting ? `まだ送れていない記録が${i.waiting}件あります` : `最後の更新は${fmt.ago(i.last)}です`), h('small', {}, i.broken ? '名簿が入れ替わりました。' : '電波のある所で開くと、自動で送り、ほかの端末の申し送りも届きます。')), icon('next', 20));
  }).catch(() => {});
  return el;
}
