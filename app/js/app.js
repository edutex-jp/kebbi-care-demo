// アプリ本体：状態・画面遷移・共通の枠。
import { h, mount, icon, toast } from './ui/dom.js';
import { ensureSeed, loadAll, demoAge, shiftDemoDates } from './store.js';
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
import { visitView } from './views/visit.js';
import { familyView } from './views/family.js';
import { boardView } from './views/board.js';
import { aboutView } from './views/about.js';
import { inquiryView } from './views/inquiry.js';
import { installView, isStandalone } from './ui/install.js';

export const app = {
  data: { sites: [], residents: [], staff: [], records: [], vitals: [] },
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
  has(feature) { return planHas(loadSettings().plan, feature); },
  go(path) { if (location.hash !== `#${path}`) location.hash = path; else render(); },
};

const SESSION_KEY = 'kcm.session';
export function setSession(s) {
  app.session = s;
  app.tabletResident = null;
  if (!s) gatewayToken.set('');
  try { s ? sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)) : sessionStorage.removeItem(SESSION_KEY); } catch { /* noop */ }
}

import {pilotView} from './integrated-mode.js';
const routes = [
  [/^\/pilot(?:\/([a-z0-9]{8,16}))?$/, pilotView, {open:true}],
  [/^\/login$/, loginView, { open: true }],
  [/^\/install$/, installView, { open: true }],
  [/^\/about$/, aboutView, { open: true }],
  [/^\/contact$/, inquiryView, { open: true }],
  [/^\/home$/, homeView],
  [/^\/visit$/, visitView],
  [/^\/family\/([\w-]+)(?:\/(\d{4}-\d{2}-\d{2}))?$/, familyView],
  [/^\/board$/, boardView],
  [/^\/phone\/handoff$/, handoffView],
  [/^\/phone\/receive$/, receiveView],
  [/^\/phone\/receive\/([\w-]+)$/, receiveDetailView],
  [/^\/tablet$/, tabletView, { kiosk: true, feature: 'health' }],
  [/^\/tablet\/check\/([\w-]+)$/, tabletCheckView, { kiosk: true, feature: 'health' }],
  [/^\/resident\/([\w-]+)(?:\/health\/([^/]+))?$/, residentDetailView],
  [/^\/admin(?:\/(\w+))?$/, adminView],
];

let cleanup = null;
export async function render() {
  const path = location.hash.replace(/^#/, '') || '/home';
  if (cleanup) { try { cleanup(); } catch { /* noop */ } cleanup = null; }
  stopGuide();
  document.querySelectorAll('.modal-wrap').forEach(el => el.remove());
  const root = document.getElementById('app');
  document.getElementById('print-root')?.remove();
  let match = routes.map(([re, view, opt]) => ({ m: path.match(re), view, opt: opt || {} })).find((x) => x.m);
  if (!match) return app.go('/home');
  if (path === '/login' && app.session) setSession(null);
  if (!match.opt.open && !app.session) { app.afterLogin = path; return app.go('/login'); }
  // 共用タブレットを渡す際に職員向けの通知を次の画面に残さない。
  if (match.opt.kiosk && !root.querySelector('.kiosk')) document.getElementById('toasts')?.replaceChildren();
  if (match.opt.feature && !app.has(match.opt.feature)) match = { m: path.match(/^.*$/), view: lockedView(match.opt.feature), opt: {} };
  const main = h('main.view', { id: 'main', tabindex: '-1' });
  const shell = match.opt.open ? main : match.opt.kiosk ? h('div.kiosk', {}, main) : h('div.shell', {}, header(), main, tabbar(path));
  mount(root, shell);
  try {
    const out = await match.view(main, ...match.m.slice(1));
    if (typeof out === 'function') cleanup = out;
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
function toggleFont() {
  const steps = [1, 1.15, 1.3];
  const cur = loadSettings().fontScale || 1;
  const next = steps[(steps.indexOf(cur) + 1) % steps.length] || 1;
  app.settings = saveSettings({ ...loadSettings(), fontScale: next });
  document.documentElement.style.setProperty('--font-scale', next);
}

function header() {
  const me = app.me();
  const site = app.site();
  const guideOn = loadSettings().voiceGuide;
  return h('header.topbar', {},
    h('a.brand', { href: '#/home', 'aria-label': 'ホームへ' },
      h('span.brand-mark', { html: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="#1E4A43"/><path d="M9 20c0-5 3-9 7-9s7 4 7 9" stroke="#F3C9A6" stroke-width="2.6" fill="none" stroke-linecap="round"/><circle cx="13" cy="17" r="1.6" fill="#fff"/><circle cx="19" cy="17" r="1.6" fill="#fff"/><path d="M8 23h16" stroke="#7FB8A6" stroke-width="2.6" stroke-linecap="round"/></svg>' }),
      h('span.brand-text', {}, h('b', {}, 'Kebbi Care'), h('small', {}, 'スマホ・タブレット版'))),
    h('div.topbar-right', {},
      site ? h('span.chip.site', {}, site.name.replace('（架空）', '')) : null,
      me ? h('span.chip.me', {}, icon('users', 16), me.display_name) : null,
      h('button.top-btn', { type: 'button', onclick: toggleGuide, 'aria-pressed': String(guideOn), 'aria-label': `音声案内を${guideOn ? '止める' : '流す'}` }, icon(guideOn ? 'speaker' : 'x', 18), h('span', {}, guideOn ? '案内 ON' : '案内 OFF')),
      h('button.top-btn', { type: 'button', onclick: toggleFont, 'aria-label': '文字の大きさを切り替える' }, h('b', {}, 'A'), h('span', {}, '文字')),
      app.has('vitals') ? null : h('a.chip.plan-chip', { href: '#/about', title: '表示している機能の範囲' }, `${planOf(loadSettings().plan).name}表示`),
      h('span.chip.demo', { title: '再読み込みで初期化します' }, '架空データ')));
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
    tabs.map(([p, ic, label]) => h('a', { href: `#${p}`, class: path === p || (p !== '/home' && path.startsWith(p)) ? 'active' : '', 'aria-current': path === p ? 'page' : null }, icon(ic, 24), h('span', {}, label))));
}

export async function start() {
  try { app.session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { app.session = null; }
  document.documentElement.style.setProperty('--font-scale', app.settings.fontScale || 1);
  await ensureSeed();
  await app.refresh();
  // 架空の初期記録（seed）だけを自動で今日に合わせる。職員が保存した記録には触れない（shiftDemoDates が seed のみ対象）。
  // 利用者が足した記録がある端末でも、初見のKPIが0にならないようにする。
  const age = demoAge(app.data);
  if (age.days >= 1) { try { await shiftDemoDates(age.days); await app.refresh(); } catch { /* 日付が古いまま続ける。ホームのボタンで合わせ直せる */ } }
  if (app.session && (!app.me() || !app.site() || !!app.me().admin !== !!app.session.admin ||
      (!app.me().admin && app.me().site_id !== app.session.site_id))) setSession(null);
  window.addEventListener('hashchange', render);
  // スマホは画面に触れるまで音を出せないため、最初のタップで音声を使えるようにする
  window.addEventListener('click', unlockAudio, { once: true, capture: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopGuide(); });
  window.addEventListener('pagehide', stopGuide);
  render();
  document.documentElement.classList.toggle('standalone', !!isStandalone());
  // No offline access in private preview.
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
