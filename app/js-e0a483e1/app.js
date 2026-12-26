// アプリ本体：状態・画面遷移・共通の枠。
import { h, mount, icon, toast, modal } from './ui/dom.js';
import { ensureSeed, loadAll, demoAge, shiftDemoDates, audit } from './store.js';
import { loadSettings, saveSettings, gatewayToken } from './settings.js';
import { planHas, planNeeded, planOf } from './core/plans.js';
import { unlockAudio, say, stop as stopGuide } from './adapters/concierge.js';
import { loginView } from './views/login.js';
import { homeView } from './views/home.js';
import { handoffView } from './views/handoff.js';
import { receiveView, receiveDetailView } from './views/receive.js';
import { tabletView, tabletCheckView } from './views/tablet.js';
import { adminView } from './views/admin.js';
import { residentDetailView } from './views/resident.js';
import { staffDetailView } from './views/people.js';
import { visitView } from './views/visit.js';
import { importantView, followView } from './views/important.js';
import { kaizenView, topicView } from './views/kaizen.js';
import { familyView } from './views/family.js';
import { boardView } from './views/board.js';
import { aboutView } from './views/about.js';
import { inquiryView } from './views/inquiry.js';
import { installView, isStandalone } from './ui/install.js';
import { isPilot, isDemo, mode, switchMode } from './mode.js';
import { modeView } from './pilot/views/mode.js';
import { loginView as pilotLoginView } from './pilot/views/login.js';
import { registerView } from './pilot/views/register.js';
import { linkView } from './pilot/views/link.js';
import { startAuto } from './pilot/views/drive-card.js';
import { pilotHomeView } from './pilot/views/home.js';
import { syncChip } from './pilot/ui.js';
import { closeSession, resumeSession } from './pilot/session.js';

export const app = {
  data: { sites: [], residents: [], staff: [], records: [], vitals: [], notes: null, noteList: [], terms: [] },
  session: null,
  // 期間は現在のログインだけで共有。再読込後もホーム・一覧・詳細を一致させる。
  get receiveHours() {
    const hours = this.session?.receiveHours;
    return [36, 96, 240].includes(hours) ? hours : 36;
  },
  set receiveHours(hours) {
    if (this.session && [36, 96, 240].includes(hours)) setSession({ ...this.session, receiveHours: hours });
  },
  settings: loadSettings(),
  async refresh() { this.data = await loadAll(); },
  me() { return this.session && this.data.staff.find((s) => s.staff_id === this.session.staff_id); },
  site() { return this.data.sites.find((s) => s.site_id === this.session?.site_id); },
  residentsHere() { return this.data.residents.filter((r) => r.site_id === this.session?.site_id); },
  resident(id) { return this.residentsHere().find((r) => r.resident_id === id); },
  staffName(id) { const s = this.data.staff.find((x) => x.staff_id === id); return s ? s.display_name : id || '—'; },
  /** 権限（役割別）の表で「不可」とされた操作か。表がない時は、全員がすべて使える。 */
  can(what) { return this.me()?.perm?.[what] !== false; },
  has(feature) { return planHas(loadSettings().plan, feature); },
  go(path) { if (location.hash !== `#${path}`) location.hash = path; else render(); },
};

const SESSION_KEY = isPilot ? 'kcp.session.v1' : 'kcm.session';
export function setSession(s) {
  if (app.session?.staff_id!==s?.staff_id || app.session?.site_id!==s?.site_id) gatewayToken.set('');
  app.session = s;
  app.tabletResident = null;
  if (!s) gatewayToken.set('');
  try { s ? sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)) : sessionStorage.removeItem(SESSION_KEY); } catch { /* noop */ }
}

const routes = [
  [/^\/mode$/, modeView, { open: true }],
  [/^\/login$/, isPilot ? pilotLoginView : loginView, { open: true }],
  ...(isPilot ? [[/^\/register(?:\/([\d-]+))?$/, registerView, { open: true }], [/^\/connect(?:\/([\d-]+))?$/, linkView, { open: true }]] : []),
  [/^\/install$/, installView, { open: true }],
  [/^\/about$/, aboutView, { open: true }],
  [/^\/contact$/, inquiryView, { open: true }],
  [/^\/home$/, isPilot ? pilotHomeView : homeView],
  [/^\/visit(?:\/(home|day|stay|one))?$/, visitView, { perm: 'write' }],
  [/^\/important$/, importantView],
  [/^\/follow$/, followView],
  [/^\/kaizen$/, kaizenView],
  [/^\/kaizen\/([\w-]+)$/, topicView],
  [/^\/family\/([\w-]+)(?:\/(\d{4}-\d{2}-\d{2}))?$/, familyView],
  [/^\/board$/, boardView],
  [/^\/phone\/handoff$/, handoffView, { perm: 'write' }],
  [/^\/phone\/receive$/, receiveView],
  [/^\/phone\/receive\/([\w-]+)$/, receiveDetailView],
  [/^\/tablet$/, tabletView, { kiosk: true, feature: 'health' }],
  [/^\/tablet\/check\/([\w-]+)$/, tabletCheckView, { kiosk: true, feature: 'health' }],
  [/^\/resident\/([\w-]+)(?:\/health\/([^/]+))?$/, residentDetailView],
  [/^\/staff\/([\w-]+)$/, staffDetailView],
  [/^\/admin(?:\/(\w+))?$/, adminView],
];

let cleanup = null;
let inKiosk = false;
let turn = 0;
export async function render() {
  const mine = ++turn;
  const path = location.hash.replace(/^#/, '') || '/home';
  // これまでの公開版で配った入口（#/pilot と、登録端末の専用リンク #/pilot/番号）も、開けなくしない
  const old = /^\/pilot(?:\/([a-z0-9]{8,16}))?$/.exec(path);
  if (old?.[1]) return location.replace(`./practice/index.html#facility/${old[1]}`);
  if (old) return isPilot ? app.go('/login') : switchMode('pilot');
  // 初めて開いた時は、デモモードか実証モードかを選ぶ（紹介・相談・追加の方法のページは、そのまま開く）
  if (!mode && !/^\/(mode|install|about|contact)/.test(path)) return app.go('/mode');
  if (cleanup) { try { cleanup(); } catch { /* noop */ } cleanup = null; }
  stopGuide();
  document.querySelectorAll('.modal-wrap').forEach(el => el.remove());
  const root = document.getElementById('app');
  document.getElementById('print-root')?.remove();
  let match = routes.map(([re, view, opt]) => ({ m: path.match(re), view, opt: opt || {} })).find((x) => x.m);
  if (!match) return app.go('/home');
  if (isPilot && app.session) {
    const kiosk = !!match.opt.kiosk;
    // 利用者に渡した画面から職員の画面へは、もう一度ログインしないと戻れない
    const left = inKiosk && !kiosk && path !== '/login';
    const own = app.session.role === 'resident' && path !== `/tablet/check/${app.session.resident_id}`;
    if (path === '/login' || left || own) { inKiosk = false; await closeSession(); if (path !== '/login') return app.go('/login'); }
    else inKiosk = kiosk;
  } else if (path === '/login' && app.session) setSession(null);
  if (!match.opt.open && !app.session) { app.afterLogin = path; return app.go('/login'); }
  // 共用タブレットを渡す際に職員向けの通知を次の画面に残さない。
  if (match.opt.kiosk && !root.querySelector('.kiosk')) document.getElementById('toasts')?.replaceChildren();
  if (match.opt.feature && !app.has(match.opt.feature)) match = { m: path.match(/^.*$/), view: lockedView(match.opt.feature), opt: {} };
  if (match.opt.perm && !app.can(match.opt.perm)) match = { m: path.match(/^.*$/), view: deniedView, opt: {} };
  const main = h('main.view', { id: 'main', tabindex: '-1' });
  const shell = match.opt.open ? main : match.opt.kiosk ? h('div.kiosk', {}, main) : h('div.shell', {}, header(), main, tabbar(path));
  mount(root, shell);
  try {
    const out = await match.view(main, ...match.m.slice(1));
    // 準備を待つ間に別の画面へ移っていたら、古い画面のカメラや音声をその場で片付ける
    if (typeof out === 'function') { if (mine === turn) cleanup = out; else out(); }
  } catch (e) {
    console.error(e);
    mount(main, h('div.card.error', {}, h('h2', {}, '画面を表示できませんでした'), h('p', {}, e.message)));
  }
  main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

/** 選んだプランに入っていない画面。いつでも全機能の表示へ戻せる。 */
export const lockedView = (feature) => (main) => mount(main, h('section.card.locked', {}, h('h1', {}, `${planNeeded(feature).name} から使える機能です`),
  h('p', {}, `いまは「${planOf(loadSettings().plan).name}」の範囲で表示しています。`),
  h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: () => { app.settings = saveSettings({ ...loadSettings(), plan: 'premium' }); render(); } }, 'すべての機能を表示する'), h('a.btn.ghost', { href: '#/about' }, 'プランの違いを見る'))));

/** 権限の表で「入力・訂正」が不可の職員が、入力の画面を開いた時。 */
const deniedView = (main) => mount(main, h('section.card.locked', {}, h('h1', {}, '記録の入力は、ほかの職員にお願いしてください'),
  h('p', {}, `いまの役割（${app.me()?.duty || app.me()?.role || '—'}）は、施設の権限の表で「入力・訂正」が不可になっています。申し送りを受け取ることはできます。`),
  h('div.row-actions', {}, h('a.btn.primary', { href: '#/phone/receive' }, icon('ear', 18), '申し送りを受け取る'), h('a.btn.ghost', { href: '#/home' }, 'ホームへ'))));

function toggleGuide(event) {
  app.settings = saveSettings({ ...loadSettings(), voiceGuide: !loadSettings().voiceGuide });
  unlockAudio();
  const on = app.settings.voiceGuide;
  const btn = event.currentTarget;
  btn.setAttribute('aria-pressed', String(on));
  btn.setAttribute('aria-label', on ? '音声案内を止める' : '音声案内を流す');
  mount(btn, icon(on ? 'speaker' : 'x', 18), h('span', {}, on ? '案内 ON' : '案内 OFF'));
  stopGuide();
  if (on && !document.querySelector('.rec-card.on')) say('guide_on');
}
const FONT = [[1, '小'], [1.15, '中'], [1.3, '大']];
const fontName = () => (FONT.find(([v]) => v === (loadSettings().fontScale || 1)) || FONT[0])[1];
/** 文字の大きさ。押すと「小・中・大」が、その大きさで出る。 */
function fontMenu() {
  const wrap = h('div.font-pick');
  const close = () => { wrap.querySelector('.font-pop')?.remove(); wrap.querySelector('button').setAttribute('aria-expanded', 'false'); document.removeEventListener('click', away, true); };
  const away = (e) => { if (!wrap.contains(e.target)) close(); };
  const label = h('b', {}, fontName());
  const btn = h('button.top-btn.hd', { type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': `文字の大きさ：${fontName()}`, onclick: () => {
    if (wrap.querySelector('.font-pop')) return close();
    btn.setAttribute('aria-expanded', 'true');
    wrap.append(h('div.font-pop', { role: 'group', 'aria-label': '文字の大きさ' }, h('span', {}, '文字の大きさ'), h('div', {}, FONT.map(([v, name]) => h('button', { type: 'button', class: name === fontName() ? 'on' : '', 'aria-pressed': String(name === fontName()), style: { fontSize: `${1.15 * v}rem` }, onclick: () => {
      app.settings = saveSettings({ ...loadSettings(), fontScale: v });
      document.documentElement.style.setProperty('--font-scale', v);
      label.textContent = name;
      btn.setAttribute('aria-label', `文字の大きさ：${name}`);
      close();
    } }, name)))));
    document.addEventListener('click', away, true);
  } }, label, h('span', {}, '文字'));
  wrap.append(btn);
  return wrap;
}
async function logout(e) {
  if (document.querySelector('.rec-card.on')) return toast('録音を止めてから、ログアウトしてください。', 'error');
  const btn = e.currentTarget;
  btn.disabled = true;
  if (!await modal('ログアウトしますか？', h('p', {}, '書きかけの内容は、この端末に残ります。'), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: 'ログアウト', value: true, kind: 'primary' }])) { btn.disabled = false; return; }
  await audit('logout', {}, app.session?.staff_id);
  if (isPilot) await closeSession(); else setSession(null);
  app.go('/login');
}

function header() {
  const me = app.me();
  const site = app.site();
  const guideOn = loadSettings().voiceGuide;
  return h('header.topbar', {},
    h('a.brand', { href: '#/home', 'aria-label': 'ホームへ' },
      h('span.brand-mark', { html: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#1E4A43"/><path d="M9 20c0-5 3-9 7-9s7 4 7 9" stroke="#F3C9A6" stroke-width="2.6" fill="none" stroke-linecap="round"/><circle cx="13" cy="17" r="1.6" fill="#fff"/><circle cx="19" cy="17" r="1.6" fill="#fff"/><path d="M8 23h16" stroke="#7FB8A6" stroke-width="2.6" stroke-linecap="round"/></svg>' }),
      h('span.brand-text', {}, h('b', {}, 'Kebbi Care'), h('small', {}, isPilot ? '実証モード' : 'スマホ・タブレット版'))),
    h('div.topbar-right', {},
      site ? h('span.chip.site', {}, site.name.replace('（架空）', '')) : null,
      me ? h('span.chip.me', {}, icon('users', 16), h('span', {}, me.display_name)) : null,
      h('button.top-btn.hd', { type: 'button', onclick: toggleGuide, 'aria-pressed': String(guideOn), 'aria-label': `音声案内を${guideOn ? '止める' : '流す'}` }, icon(guideOn ? 'speaker' : 'x', 18), h('span', {}, guideOn ? '案内 ON' : '案内 OFF')),
      fontMenu(),
      app.has('vitals') ? null : h('a.chip.plan-chip', { href: '#/about', title: '表示している機能の範囲' }, `${planOf(loadSettings().plan).name}表示`),
      isPilot ? syncChip() : h('a.top-btn.hd.demo', { href: '#/mode', title: '架空データで動いています。押すと、実証モードに切り替えられます' }, icon('sync', 18), h('span', {}, 'デモ')),
      h('button.top-btn.hd.out', { type: 'button', onclick: logout }, icon('logout', 18), h('span', {}, 'ログアウト'))));
}

function tabbar(path) {
  const tabs = [
    ['/home', 'grid', 'ホーム'],
    ['/phone/handoff', 'mic', '申し送る'],
    ['/phone/receive', 'ear', '受け取る'],
    app.has('health') ? ['/tablet', 'tablet', '健康チェック'] : ['/visit', 'home', '訪問・通所'],
    ['/admin', 'db', '管理DB'],
  ];
  return h('nav.tabbar', { 'aria-label': '主なメニュー' },
    tabs.map(([p, ic, label]) => h('a', { href: `#${p}`, class: path === p || (p !== '/home' && path.startsWith(p)) || (p === '/phone/receive' && /^\/(important|follow)$/.test(path)) ? 'active' : '', 'aria-current': path === p ? 'page' : null }, icon(ic, 24), h('span', {}, label))));
}

export async function start() {
  try { app.session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { app.session = null; }
  document.documentElement.style.setProperty('--font-scale', app.settings.fontScale || 1);
  document.documentElement.classList.toggle('k-warm', isPilot);
  document.documentElement.dataset.mode = mode || 'none';
  await (isDemo ? startDemoData() : isPilot ? startPilotData() : null);
  window.addEventListener('hashchange', render);
  // スマホは画面に触れるまで音を出せないため、最初のタップで音声を使えるようにする
  window.addEventListener('click', unlockAudio, { once: true, capture: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopGuide(); });
  window.addEventListener('pagehide', stopGuide);
  render();
  document.documentElement.classList.toggle('standalone', !!isStandalone());
  registerServiceWorker();
}

async function startDemoData() {
  await ensureSeed();
  await app.refresh();
  // 架空の初期記録（seed）だけを自動で今日に合わせる。職員が保存した記録には触れない（shiftDemoDates が seed のみ対象）。
  // 利用者が足した記録がある端末でも、初見のKPIが0にならないようにする。
  const age = demoAge(app.data);
  if (age.days >= 1) { try { await shiftDemoDates(age.days); await app.refresh(); } catch { /* 日付が古いまま続ける。ホームのボタンで合わせ直せる */ } }
  if (app.session && (!app.me() || !app.site() || !!app.me().admin !== !!app.session.admin ||
      (!app.me().admin && app.me().site_id !== app.session.site_id))) setSession(null);
}
const IDLE_MS = 20 * 60e3;
async function startPilotData() {
  await app.refresh();
  await resumeSession();
  startAuto();
  if (app.session?.role === 'staff' && !app.me()) await closeSession({ send: false });
  const quiet = () => !document.querySelector('.modal-wrap, .rec-card.on, .k-shoot') && !document.activeElement?.closest?.('input, textarea, select');
  // ほかの端末の記録が届いたら、一覧の画面だけを新しくする（入力中の画面は動かさない）
  window.addEventListener('kc-synced', async () => { await app.refresh(); if (app.session && quiet() && /^#\/(home|phone\/receive|important|follow|kaizen|board|admin\/(?:records|fix|staff|residents))$/.test(location.hash)) render(); });
  window.addEventListener('kc-signed-out', async (e) => { if (!app.session) return; await closeSession({ send: false }); toast(e.detail?.message || 'もう一度ログインしてください。', 'error'); app.go('/login'); });
  // 置き忘れた端末から見られないよう、20分さわらなければログアウトする。録音中と、利用者に渡した画面では止めない
  let last = Date.now();
  for (const ev of ['pointerdown', 'keydown', 'scroll']) window.addEventListener(ev, () => { last = Date.now(); }, { passive: true, capture: true });
  setInterval(async () => {
    if (!app.session || inKiosk || Date.now() - last < IDLE_MS || document.querySelector('.rec-card.on')) return;
    await closeSession();
    toast('しばらく操作がなかったため、ログアウトしました。書きかけの内容は残っています。');
    app.go('/login');
  }, 30000);
}

// 新しい版を公開したら、アプリを開いている人に知らせて再読み込みしてもらう（録音中に勝手に切り替えない）
function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  let hadController = !!navigator.serviceWorker.controller;
  let shown = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (shown || !navigator.serviceWorker.controller) return;
    // 初回の制御開始だけを除外し、開いたままのタブにも次の更新を知らせる。
    if (!hadController) { hadController = true; return; }
    shown = true;
    const bar = h('div.update-bar', { role: 'status' },
      h('span', {}, icon('sync', 18), '新しい版があります'),
      h('button.btn.primary.small', { type: 'button', onclick: () => location.reload() }, '更新する'));
    document.body.append(bar);
  });
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    // 画面が落ち着いてから、案内の音声を端末に取っておく（通信量の節約を選んでいる端末では行わない）
    if (!navigator.connection?.saveData) navigator.serviceWorker.ready.then((r) => setTimeout(() => r.active?.postMessage('warm-voice'), 8000));
    // アイコンから開いたままのことが多いので、画面に戻った時にも更新を確かめる
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}
