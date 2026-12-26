// アプリとして使う（ホーム画面に追加）ための仕組み。
// ・Android／PCのChrome・Edge：ブラウザが出す「インストール」の合図を受け取り、ボタン1つで追加できるようにする
// ・iPhone／iPad：Safariの「共有」→「ホーム画面に追加」の手順を絵で案内する（OSがボタンでの追加を許していないため）
import { isPilot } from '../mode.js';
import { h, icon, toast, mount } from './dom.js';

let deferredPrompt = null;
const listeners = new Set();
const notify = () => listeners.forEach((f) => { try { f(); } catch { /* noop */ } });

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); // ブラウザ任せの小さな表示ではなく、画面内のボタンから出す
  deferredPrompt = e;
  notify();
});
window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  toast('ホーム画面に追加しました。次からはアイコンから開けます');
  notify();
});

/** ホーム画面のアイコンから開いている（＝アプリとして動いている）か */
export const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches ||
  window.matchMedia?.('(display-mode: fullscreen)').matches ||
  navigator.standalone === true;

/** 端末とブラウザの種類（案内を出し分けるため。おおまかな判定） */
export function platform() {
  const ua = navigator.userAgent || '';
  const iPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1; // iPadのSafariはMacを名乗る
  const ios = /iPhone|iPad|iPod/.test(ua) || iPadOS;
  const android = /Android/.test(ua);
  const inApp = /Line\/|FBAN|FBAV|Instagram|KAKAOTALK|MicroMessenger|; wv\)/i.test(ua);
  return { ios, iPad: /iPad/.test(ua) || iPadOS, android, inApp, desktop: !ios && !android };
}

export const canPrompt = () => !!deferredPrompt;
export function onInstallChange(f) { listeners.add(f); return () => listeners.delete(f); }

export async function promptInstall() {
  if (!deferredPrompt) return false;
  const ev = deferredPrompt;
  deferredPrompt = null;
  ev.prompt();
  const choice = await ev.userChoice.catch(() => ({ outcome: 'dismissed' }));
  notify();
  return choice.outcome === 'accepted';
}

const DISMISS_KEY = 'kcm.installDismissed';
const dismissedRecently = () => {
  try { return Date.now() - Number(localStorage.getItem(DISMISS_KEY) || 0) < 14 * 864e5; } catch { return false; }
};

/** ログイン画面・ホームに出す小さな案内。アプリとして開いている時は出さない。 */
export function installBanner({ dismissible = true } = {}) {
  if (isStandalone() || (dismissible && dismissedRecently())) return null;
  const p = platform();
  const box = h('aside.install-banner', { 'aria-label': 'アプリとして使う' });
  const draw = () => {
    box.textContent = '';
    const action = canPrompt()
      ? h('button.btn.primary', { type: 'button', onclick: async () => { if (await promptInstall()) box.remove(); } }, icon('download', 18), 'アプリとして追加')
      : h('a.btn.primary', { href: '#/install' }, icon('phone', 18), p.ios ? '追加のしかた' : 'アプリにする方法');
    box.append(
      h('img.install-icon', { src: 'assets/icons/apple-touch-icon.png', alt: '', width: 48, height: 48 }),
      h('div.install-text', {}, h('b', {}, 'ホーム画面に追加して、アプリとして使えます'),
        h('span', {}, p.ios ? 'Safariの「共有」から追加すると、全画面で開けます。' : 'アイコンから全画面で開き、電波が弱くても画面が開きます。')),
      h('div.install-actions', {}, action,
        dismissible ? h('button.btn.ghost.small', { type: 'button', 'aria-label': 'この案内を閉じる', onclick: () => { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* noop */ } box.remove(); } }, icon('x', 16), 'あとで') : null));
  };
  draw();
  onInstallChange(() => (isStandalone() ? box.remove() : draw()));
  return box;
}

// ---- 手順の絵（OSの画面を写したものではなく、目印の形だけを描いた図） ----
const SHARE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4"/><path d="M6 11H5v10h14V11h-1"/></svg>';
const ADD_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/></svg>';
const DOTS_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
const INSTALL_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M12 7v6M9 10l3 3 3-3M8 21h8"/></svg>';

function steps(list) {
  return h('ol.install-steps', {}, list.map(([mark, title, text]) =>
    h('li', {}, h('div', {}, h('b', {}, mark ? h('span.mark', { html: mark }) : null, title), text ? h('p', {}, text) : null))));
}

/** 「アプリとして使う」案内ページ（ログインしなくても開ける） */
export function installView(main) {
  const p = platform();
  const standalone = isStandalone();
  const back = h('a.back', { href: sessionStorage.getItem('kcm.session') && sessionStorage.getItem('kcm.session') !== 'null' ? '#/home' : '#/login' }, icon('back', 18), '戻る');

  const iosSec = h('section.card.install-sec', { id: 'ios', class: p.ios ? 'here' : '' },
    h('div.card-head', {}, h('h2', {}, icon('phone', 22), 'iPhone・iPad'), p.ios ? h('span.pill.ok', {}, 'お使いの端末') : null),
    steps([
      ['', 'Safariでこのページを開く', 'LINEなどのアプリ内で開いている場合は、右上のメニューから「Safariで開く」を選びます。'],
      [SHARE_SVG, '画面下（iPadは右上）の「共有」ボタンを押す', '四角から上向きの矢印が出ている形のボタンです。'],
      [ADD_SVG, '「ホーム画面に追加」を選ぶ', '見つからない時は、メニューを下へ送るか「その他」を押します。'],
      ['', '右上の「追加」を押す', 'ホーム画面に「Kebbi Care」のアイコンができます。次からはアイコンから開きます。'],
    ]));

  const promptBtn = h('div.install-cta');
  const drawPrompt = () => {
    promptBtn.textContent = '';
    if (standalone) return;
    if (canPrompt()) {
      promptBtn.append(h('button.btn.primary.big', { type: 'button', onclick: async () => { if (await promptInstall()) toast('追加しました'); } }, icon('download', 22), 'このボタンでアプリとして追加'));
    } else if (!p.ios) {
      promptBtn.append(h('p.muted', {}, 'ボタンが出ない時は、下の手順で追加してください（すでに追加済みの場合も出ません）。'));
    }
  };
  drawPrompt();
  const off = onInstallChange(drawPrompt);

  const androidSec = h('section.card.install-sec', { id: 'android', class: p.android ? 'here' : '' },
    h('div.card-head', {}, h('h2', {}, icon('tablet', 22), 'Androidのスマホ・タブレット'), p.android ? h('span.pill.ok', {}, 'お使いの端末') : null),
    steps([
      ['', 'Chromeでこのページを開く', 'アプリ内のブラウザで開いている場合は「Chromeで開く」を選びます。'],
      [DOTS_SVG, '右上の「︙」メニューを押す', ''],
      [INSTALL_SVG, '「アプリをインストール」または「ホーム画面に追加」を選ぶ', '確認が出たら「インストール」を押します。アプリ一覧にも入ります。'],
    ]));

  const pcSec = h('section.card.install-sec', { id: 'pc', class: p.desktop ? 'here' : '' },
    h('div.card-head', {}, h('h2', {}, icon('grid', 22), 'パソコン（管理DB用）'), p.desktop ? h('span.pill.ok', {}, 'お使いの端末') : null),
    h('div.pc-grid', {},
      steps([
        [INSTALL_SVG, 'ChromeかEdgeで開き、アドレス欄の右にある「インストール」の印を押す', 'メニューの「アプリをインストール」からも追加できます。'],
        ['', 'スマホ・タブレットで開くには右のQRコードを読み取る', 'カメラアプリで読み取り、開いたページで上の手順を行います。'],
      ]),
      h('figure.qr', {}, h('img', { src: 'assets/img/qr-app.png', alt: 'Kebbi CareのQRコード（care.edutex.co.jp）', width: 180, height: 180 }),
        h('figcaption', {}, 'スマホ・タブレットで開く'))));

  const ordered = p.ios ? [iosSec, androidSec, pcSec] : p.android ? [androidSec, iosSec, pcSec] : [pcSec, iosSec, androidSec];

  mount(main,
    h('div.install-page', {},
      back,
      h('section.install-hero', {},
        h('img', { src: 'assets/icons/maskable-192.png', alt: '', width: 96, height: 96 }),
        h('div', {},
          h('h1', {}, standalone ? 'アプリとして開いています' : 'スマホ・タブレットのアプリとして使う'),
          h('p', {}, standalone
            ? 'ホーム画面のアイコンから起動しています。ブラウザの枠がない全画面で使えます。'
            : 'ホーム画面に追加すると、アイコンから全画面で開けます。ストアからのダウンロードは不要です。'))),
      promptBtn,
      p.inApp ? h('p.card.warn-note', {}, icon('info', 18), 'LINEなどのアプリ内ブラウザでは追加できません。メニューから「ブラウザで開く」を選んでください。') : null,
      ...ordered,
      h('section.card.install-notes', {},
        h('h2', {}, '知っておくこと'),
        h('ul', {},
          h('li', {}, isPilot ? '実証モードの記録はドライブに保存され、登録したどの端末でも見られます。ログアウトすると、この端末からは消えます。' : 'デモモードの記録は、端末の中だけに保存されます。端末ごとに別のデータになり、アプリを削除するとデータも消えます。'),
          h('li', {}, '最初の1回はインターネットにつないで開いてください。その後は電波が弱くても画面が開きます（AIの外部連携は接続時のみ）。'),
          h('li', {}, '申し送りの録音にはマイク、脈の測定にはカメラの許可が必要です。最初に聞かれたら「許可」を選んでください。'),
          h('li', {}, '新しい版を公開すると、次に開いた時に「更新があります」と表示されます。'),
          h('li', {}, '外す時は、アイコンを長押しして「削除」（Androidは「アンインストール」）を選びます。')))));
  return () => off();
}
