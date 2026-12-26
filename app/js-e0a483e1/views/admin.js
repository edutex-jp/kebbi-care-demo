import { isPilot } from '../mode.js';
import { maskForAi } from '../core/privacy.js';
import { rosterView } from '../pilot/views/roster.js';
import { masterView } from '../pilot/views/master.js';
import { driveCard } from '../pilot/views/drive-card.js';
import { staffTab, fixBox, needsFix, waitingFix, rawText, seesRaw, residentLink, staffLink } from './people.js';
import { connectView } from '../pilot/views/connect.js';
import { adminGate } from '../pilot/ui.js';
import { features } from '../pilot/features.js';
import { h, mount, icon, toast, fmt, download, modal } from '../ui/dom.js';
import { ILLUST } from '../ui/illust.js';
import { app, setSession, lockedView } from '../app.js';
import { db, audit, exportBackup, restoreBackup, ensureSeed } from '../store.js';
import { exportHandoffCsv, exportHealthCsv, exportQuestionsCsv, exportVitalsCsv, importCsv, toCsv } from '../core/csv.js';
import { loadSettings, saveSettings, gatewayToken } from '../settings.js';
import { gatewayHealth } from '../adapters/gateway.js';
import { browserSttAvailable, speak } from '../adapters/speech.js';
import { isExample, residentVitals } from '../core/vital-series.js';
import { lifeScanDetails } from '../core/life-scan.js';
import { face, itemsGrid } from './shared.js';
import { guide } from '../adapters/concierge.js';
import { playAudio } from '../adapters/recorder.js';
import { receiptStats } from '../core/kasan.js';
import { kasanView } from './kasan.js';
import { caresoftView } from './caresoft.js';
import { trustView } from './trust.js';

const TABS = [
  ['dashboard', 'grid', 'ダッシュボード'],
  ['records', 'list', '記録一覧'],
  ['residents', 'heart', '利用者'],
  ['staff', 'users', '職員'],
  ['health', 'heart', '健康チェック'],
  ['kasan', 'doc', '加算レポート'],
  ['caresoft', 'plug', '介護ソフト連携'],
  ['trust', 'sparkle', 'AIの信頼性'],
  ...(isPilot ? [['master', 'db', 'マスター情報'], ['roster', 'camera', '名簿・顔写真']] : []),
  ['data', 'download', 'データ・CSV'],
  ['integrations', 'plug', isPilot ? 'つなぎ先と端末' : '外部API連携'],
  ['audit', 'shield', '操作ログ'],
];

const NEEDS = { health: 'health', caresoft: 'caresoft' }; // プランで出し分けるタブ
export function adminView(main, tab = 'dashboard') {
  if (NEEDS[tab] && !app.has(NEEDS[tab])) return lockedView(NEEDS[tab])(main);
  const view = { ...(isPilot ? { roster: rosterView, master: masterView } : {}), dashboard, records, fix: (b) => records(b, 'fix'), residents, staff: staffTab, health, data, integrations: isPilot ? connectView : integrations, audit: auditView, kasan: kasanView, caresoft: caresoftView, trust: trustView }[tab] || dashboard;
  const body = h('div.admin-body');
  mount(main,
    isPilot && features.link ? driveCard() : null,
    h('section.admin-head', {},
      h('div', {}, h('h1', {}, '管理DB'), h('p', {}, `${app.site()?.name || ''}｜${isPilot ? (features.trial ? 'この端末の中だけの記録（練習）' : 'ドライブと同期している記録') : '端末内の Care Memory（利用者IDで統合）'}`)),
      h('nav.admin-tabs', { 'aria-label': '管理DBのメニュー' }, TABS.filter(([k]) => !NEEDS[k] || app.has(NEEDS[k])).map(([k, ic, label]) => h('a', { href: `#/admin/${k}`, class: k === (tab === 'fix' ? 'records' : tab) ? 'active' : '', 'aria-current': k === tab ? 'page' : null }, icon(ic, 18), label)))),
    body);
  if (tab === 'dashboard') guide('admin_intro');
  return view(body);
}

const inSite = r => r.site_id === app.session.site_id && !!app.resident(r.resident_id);
const siteRecords = () => app.data.records.filter(inSite);
const inDays = (iso, d) => Date.now() - new Date(iso).getTime() < d * 86400e3;
const needAdmin = (body) => {
  if (isPilot) { if (app.session.admin && Date.parse(app.session.admin_until || 0) > Date.now()) return false; adminGate(body); return true; }
  if (app.session.admin) return false;
  mount(body, h('div.card', {}, h('h2', {}, '管理者だけが使えます'), h('p', {}, '「管理者 デモ」でログインし直してください（デモPINは同じです）。')));
  return true;
};

// ---------------------------------------------------------------- ダッシュボード
function dashboard(body) {
  let days = 7;
  const draw = () => {
    const recs = siteRecords().filter((r) => inDays(r.recorded_at, days));
    const ho = recs.filter((r) => r.type === 'handover');
    const hc = recs.filter((r) => r.type === 'health');
    const here = app.residentsHere();
    const { expected, actual, received } = receiptStats(ho, app.data.staff, app.session.site_id);
    const avgSec = ho.length ? Math.round(ho.reduce((a, r) => a + (r.input_seconds || 0), 0) / ho.length) : 0;
    const checkedRes = new Set(hc.map((r) => r.resident_id)).size;
    const follow = new Set(hc.filter((r) => r.follow).map((r) => r.resident_id)).size;
    const unreviewed = hc.filter((r) => !r.review).length;
    const edited = ho.filter((r) => r.edited).length;
    const daysArr = Array.from({ length: days }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (days - 1 - i)); return d; });
    const perDay = daysArr.map((d) => ({ d, ho: ho.filter((r) => new Date(r.recorded_at).toDateString() === d.toDateString()).length, hc: hc.filter((r) => new Date(r.recorded_at).toDateString() === d.toDateString()).length }));
    const max = Math.max(1, ...perDay.map((x) => x.ho + x.hc));
    mount(body,
      h('div.toolbar', {}, h('label', {}, '期間 ', h('select', { onchange: (e) => { days = +e.target.value; draw(); } }, [7, 14, 30].map((n) => h('option', { value: n, selected: n === days }, `直近${n}日`)))),
        h('button.btn.ghost', { onclick: () => download(`kpi_${new Date().toISOString().slice(0, 10)}.csv`, kpiCsv(ho)) }, icon('download', 18), '効果データCSV')),
      h('div.kpis', {},
        kpi(`申し送り（直近${days}日）`, ho.length, '件', `${here.length}人中${new Set(ho.map((r) => r.resident_id)).size}人分`),
        kpi(`全担当者確認率（直近${days}日）`, expected ? Math.round(100 * actual / expected) : '—', expected ? '%' : '', expected ? `受取 ${actual}/${expected}人分（分母＝申し送り${ho.length}件×記録者以外の担当職員。1件でも受取あり ${received}/${ho.length}件）` : '受取対象者なし'),
        kpi(`1件あたりの入力（直近${days}日）`, avgSec, '秒', '話す〜確定まで（自動計測）'),
        kpi(`確定時に修正（直近${days}日）`, ho.length ? Math.round((edited / ho.length) * 100) : '—', ho.length ? '%' : '', 'AI要約を職員が直した割合'),
        kpi(`健康チェック実施（直近${days}日）`, hc.length, '回', `${checkedRes}/${here.length}人が実施`),
        kpi(`要フォロー（直近${days}日）`, follow, '人', '職員の確認をおすすめする回答があった利用者', follow ? 'warn' : ''),
        kpi(`未確認（直近${days}日）`, unreviewed, '件', '職員の確認がまだの健康チェック', unreviewed ? 'warn' : '')),
      h('div.card', {}, h('h2', {}, '日ごとの記録'),
        h('div.chart', { role: 'img', 'aria-label': `直近${days}日の日ごとの記録件数` }, perDay.map((x) => h('div.col', {},
          h('div.stack', {}, h('span.hc', { style: { height: `${(x.hc / max) * 100}%` }, title: `健康チェック ${x.hc}` }), h('span.ho', { style: { height: `${(x.ho / max) * 100}%` }, title: `申し送り ${x.ho}` })),
          h('small', {}, `${x.d.getMonth() + 1}/${x.d.getDate()}`)))),
        h('div.legend', {}, h('span.ho', {}, '申し送り'), h('span.hc', {}, '健康チェック'))),
      h('div.card.note', {}, h('div.note-ill', { html: ILLUST.data }), h('div', {}, h('h3', {}, '加算の効果報告に使える形で残します'), h('p', {}, '記録時間・件数・受取率・確認率を自動で計測します。加算の対象になるかは、指定権者への確認が必要です。'), h('a.btn.ghost.small', { href: '#/admin/kasan' }, icon('doc', 16), '加算レポートを開く'))));
  };
  const kpiCsv = handovers => {
    const rows = handovers.map((r) => [r.id, fmt.date(r.recorded_at), r.resident_id, r.staff_id, r.input_seconds || '', (r.playbacks || []).length, r.edited ? 1 : 0].join(','));
    return '﻿record_id,date,resident_id,staff_id,input_seconds,playback_count,edited\r\n' + rows.join('\r\n');
  };
  draw();
}
const kpi = (label, val, unit, sub, cls = '') => h('div.kpi.card', { class: cls }, h('span', {}, label), h('b', {}, String(val), h('small', {}, unit)), h('small', {}, sub));

// ---------------------------------------------------------------- 記録一覧
function records(body, type = 'all') {
  const f = { type, rid: 'all', sid: 'all', q: '', days: 30 };
  const by = (r, id) => r.staff_id === id || r.operator === id || r.review?.staff_id === id || (r.playbacks || []).some((p) => p.staff_id === id);
  const vitalText = (v) => (v.engine === 'life-scan-ez' ? lifeScanDetails(v) : [`脈拍 ${v.pulse_bpm ?? '—'}回/分`, v.systolic_bp ?? v.systolic ? `血圧 ${v.systolic_bp ?? v.systolic}/${v.diastolic_bp ?? v.diastolic ?? '—'}` : '', v.spo2 ?? v.spo2_pct ? `SpO2 ${v.spo2 ?? v.spo2_pct}%` : ''].filter(Boolean).join('　'));
  const draw = () => {
    if (f.type === 'vital') return drawVitals();
    const list = siteRecords().filter((r) => (f.type === 'all' || r.type === f.type || (f.type === 'fix' && needsFix(r))) && (f.sid === 'all' || by(r, f.sid)) && (f.rid === 'all' || r.resident_id === f.rid) && inDays(r.recorded_at, f.days) &&
      (!f.q || [seesRaw(r) ? r.source_text : '', r.ai_summary, r.confirmed_text, ...Object.values(r.items || {}), r.staff_id, JSON.stringify(r.answers || [])].some(v => v?.includes?.(f.q))));
    mount(body, tools(list.length),
      h('div.table-wrap.card', {}, h('table.records', {},
        h('thead', {}, h('tr', {}, ['日時', '種類', '利用者', '内容', '記録・受取'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, list.slice(0, 200).map((r) => {
          return h('tr', { tabindex: 0, onclick: () => detail(r), onkeydown: (e) => e.key === 'Enter' && detail(r) },
            h('td', {}, fmt.dt(r.recorded_at)),
            h('td', {}, h('span.pill', { class: r.type === 'health' ? 'blue' : '' }, r.type === 'handover' ? (r.visit ? '訪問・通所' : '申し送り') : '健康チェック')),
            h('td', { onclick: (e) => e.target.closest('a') && e.stopPropagation() }, residentLink(r.resident_id)),
            h('td.clip', {}, r.type === 'handover' ? (r.confirmed_text || r.ai_summary || '').replace(/\n/g, '　') : (r.answers || []).map((a) => `${a.id}:${a.answer}`).join('　')),
            h('td', { onclick: (e) => e.target.closest('a') && e.stopPropagation() }, needsFix(r) ? h('span.pill.warn', {}, '確定待ち') : null, r.type === 'handover' ? h('span', {}, staffLink(r.staff_id), `／受取${(r.playbacks || []).length}`) : r.review ? '確認済み' : h('span.pill.warn', {}, '未確認')));
        })))));
  };
  const tools = (n) => h('div.toolbar', {},
    h('select', { 'aria-label': '種類', onchange: (e) => { f.type = e.target.value; draw(); } }, [['all', '申し送りと健康チェック'], ['handover', '申し送り'], ['health', '健康チェック'], ['vital', 'バイタル（参考値）'], ...(f.type === 'fix' || waitingFix().length ? [['fix', '確定待ちの申し送り']] : [])].map(([v, l]) => h('option', { value: v, selected: f.type === v }, l))),
    h('select', { 'aria-label': '利用者', onchange: (e) => { f.rid = e.target.value; draw(); } }, h('option', { value: 'all' }, 'すべての利用者'), app.residentsHere().map((r) => h('option', { value: r.resident_id, selected: f.rid === r.resident_id }, r.display_name))),
    f.type === 'vital' ? null : h('select', { 'aria-label': '職員', onchange: (e) => { f.sid = e.target.value; draw(); } }, h('option', { value: 'all' }, 'すべての職員'), app.data.staff.filter((s) => s.site_id === app.session.site_id).map((s) => h('option', { value: s.staff_id, selected: f.sid === s.staff_id }, s.display_name))),
    h('select', { 'aria-label': '期間', onchange: (e) => { f.days = +e.target.value; draw(); } }, [[7, '直近7日'], [30, '直近30日'], [3650, '全期間']].map(([v, l]) => h('option', { value: v, selected: f.days === v }, l))),
    f.type === 'vital' ? null : h('label.search', {}, icon('search', 18), h('input', { type: 'search', placeholder: '原文・要約・職員IDを検索', value: f.q, onchange: (e) => { f.q = e.target.value; draw(); } })),
    h('span.muted', {}, `${n}件`));
  const drawVitals = () => {
    const list = app.data.vitals.filter((v) => inSite(v) && (!isPilot || !isExample(v)) && (f.rid === 'all' || v.resident_id === f.rid) && inDays(v.measured_at, f.days));
    mount(body, tools(list.length), h('div.table-wrap.card', {}, list.length ? h('table.records.static', {}, h('thead', {}, h('tr', {}, ['測定日時', '利用者', '測定した値（参考値）', '測り方'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, list.slice(0, 200).map((v) => h('tr', {}, h('td', {}, fmt.dt(v.measured_at)), h('td', {}, residentLink(v.resident_id)), h('td', {}, vitalText(v)), h('td', {}, isExample(v) ? 'デモの値' : v.engine === 'life-scan-ez' ? 'Life Scan' : v.demo ? 'デモ' : v.engine === 'local-pos' ? '端末のカメラ' : '外部の機器'))))) : h('p.muted', {}, '期間内の測定はありません。')),
      h('p.muted', {}, '診断には使わない参考値です。お名前を押すと、推移のグラフを見られます。'));
  };
  const detail = (r) => {
    const res = app.resident(r.resident_id);
    modal(`${res?.display_name || ''}｜${r.type === 'handover' ? '申し送り' : '健康チェック'}（${fmt.dt(r.recorded_at)}）`,
      r.type === 'handover'
        ? h('div', {}, h('div.compare', {}, h('div', {}, h('h4', {}, '原文（音声認識）'), h('p', {}, rawText(r))), h('div', {}, h('h4', {}, 'AI要約（確定版）'), h('p', { style: { whiteSpace: 'pre-line' } }, r.confirmed_text || r.ai_summary || '—'))), itemsGrid(r.items, r.flags), fixBox(r, () => { document.querySelectorAll('.modal-wrap').forEach((x) => x.remove()); if (body.isConnected) draw(); }),
          h('p', {}, '利用者：', residentLink(r.resident_id), '　記録した職員：', staffLink(r.staff_id)),
          h('p.muted', {}, `入力 ${r.input_seconds || '—'}秒　AI：${r.engine || '—'}`),
          h('p.muted', {}, `受取・再生：${(r.playbacks || []).map((p) => `${app.staffName(p.staff_id)}（${fmt.dt(p.played_at)}）`).join('、') || '記録なし（未取込の可能性も含む）'}`))
        : h('div', {}, h('table.mini', {}, h('tbody', {}, (r.answers || []).map((a) => h('tr', { class: a.follow ? 'warn' : '' }, h('th', {}, a.id), h('td', {}, h('div', {}, a.answer), h('small', {}, a.summary), a.audio_id ? h('button.btn.ghost.small', { type: 'button', onclick: () => playAudio(a.audio_id).catch((e) => toast(e.message, 'error')) }, icon('play', 16), '録音を聞く') : null))))), r.health_result ? h('p', {}, r.health_result) : null),
      [...(app.can('play') ? [{ label: '読み上げる', value: 'read', kind: 'ghost' }] : []), { label: '閉じる', value: null, kind: 'primary' }]).then((v) => v === 'read' && speak(r.type === 'handover' ? `${res.display_name}さん。${r.confirmed_text || r.ai_summary}` : (r.answers || []).map((a) => a.answer).join('。')));
  };
  draw();
}

// ---------------------------------------------------------------- 利用者
function residents(body) {
  mount(body, h('div.res-cards', {}, app.residentsHere().map((res) => {
    const recs = siteRecords().filter((r) => r.resident_id === res.resident_id);
    const lastH = recs.find((r) => r.type === 'health');
    const lastHo = recs.find((r) => r.type === 'handover');
    return h('a.card.res-card-mini', { href: `#/resident/${res.resident_id}` },
      h('header', {}, face(res, 56), h('div', {}, h('b', {}, res.display_name), h('small', {}, `${res.care_level}・${res.resident_id}`)), lastH?.follow ? h('span.pill.warn', {}, '要フォロー') : null),
      h('p', {}, lastHo ? (lastHo.confirmed_text || lastHo.ai_summary || '').split('\n').slice(0, 2).join('　') : '申し送りなし'),
      h('footer', {}, h('span', {}, `健康チェック：${lastH ? fmt.ago(lastH.recorded_at) : 'なし'}`), h('span.vt-link', {}, icon('pulse', 17), 'バイタル推移', icon('next', 15))));
  })));
}

// ---------------------------------------------------------------- 健康チェック
function health(body) {
  let onlyUnreviewed = false, limit = 80, period = 0, selected = '';
  const draw = () => {
    const all = app.residentsHere();
    const here = all.filter(r=>!selected||r.resident_id===selected);
    const hc = siteRecords().filter(r=>r.type==='health' && (!selected||r.resident_id===selected) &&
      (!period||Date.now()-new Date(r.recorded_at)<period*86400000));
    const rows = here.map((res) => {
      const mine = hc.filter((r) => r.resident_id === res.resident_id);
      const last = mine[0];
      const days = last ? Math.floor((Date.now() - new Date(last.recorded_at)) / 86400e3) : null;
      const status = !last ? '期間内の記録なし' : days >= 7 ? '前回から7日以上' : last.follow ? '要フォロー' : '実施済み';
      return { res, last, vital: residentVitals(app.data.vitals, res).filter(v => !isExample(v)).at(-1), count: mine.length, status, unreviewed: mine.filter((r) => !r.review).length };
    });
    const filtered = hc.filter(r => !onlyUnreviewed || !r.review);
    const answers = filtered.slice(0, limit);
    mount(body,
      h('div.card', {}, h('h2', {}, '利用者ごとの状況'),
        h('div.toolbar',{},
          h('label',{},'期間 ',h('select',{onchange:e=>{period=+e.target.value;limit=80;draw();}},
            [0,7,30,90].map(n=>h('option',{value:n,selected:period===n},n?'直近'+n+'日':'全期間')))),
          h('label',{},'利用者 ',h('select',{onchange:e=>{selected=e.target.value;limit=80;draw();}},
            h('option',{value:''},'すべての利用者'),all.map(r=>h('option',{value:r.resident_id,selected:r.resident_id===selected},r.display_name))))),
        h('div.table-wrap', {}, h('table.records', {}, h('thead', {}, h('tr', {}, ['利用者', '状況', '最新', '回数', '未確認', '最新のバイタル（参考値）'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, rows.map((x) => h('tr', { tabindex: 0, onclick: () => app.go(`/resident/${x.res.resident_id}`) },
            h('td', {}, h('a', { href: '#/resident/' + x.res.resident_id }, x.res.display_name)), h('td', {}, h('span.pill', { class: x.status === '実施済み' ? 'ok' : 'warn' }, x.status)), h('td', {}, x.last ? fmt.dt(x.last.recorded_at) : '—'), h('td', {}, String(x.count)), h('td', {}, String(x.unreviewed)), h('td', {}, x.vital ? h('a', { href: '#/resident/' + x.res.resident_id }, fmt.dt(x.vital.measured_at) + '　' + x.vital.pulse_bpm + ' 回/分' + (x.vital.engine === 'life-scan-ez' ? '（Life Scan）' : '')) : h('a', { href: '#/resident/' + x.res.resident_id }, 'バイタル推移を見る')))))))),
      h('p.muted', {}, '「要フォロー」は回答に気になる言葉があったか、問題なしと読み取れなかった目印です。体調の重症度・病気・緊急性を判定する表示ではありません。'),
      h('div.card', {},
        h('div.card-head', {}, h('h2', {}, '回答一覧'),
          h('label.check', {}, h('input', { type: 'checkbox', checked: onlyUnreviewed, onchange: (e) => { onlyUnreviewed = e.target.checked; limit = 80; draw(); } }), '未確認だけ表示'),
          h('button.btn.ghost', { onclick: () => download('health_check_answer_list.csv', exportHealthCsv(filtered)) }, icon('download', 18), '絞り込んだ回答CSVを保存')),
        h('div.table-wrap', {}, h('table.records', {}, h('thead', {}, h('tr', {}, ['日時', '利用者', '設問・回答原文', 'AI要約', '確認'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, answers.flatMap((r) => r.answers.map((a, i) => h('tr', { class: a.follow ? 'warn' : '' },
            h('td', {}, i ? '' : fmt.dt(r.recorded_at)), h('td', {}, i ? '' : app.resident(r.resident_id)?.display_name || ''), h('td', {}, h('b', {}, `${a.id} `), a.answer, a.audio_id ? h('button.btn.ghost.small', { type: 'button', onclick: () => playAudio(a.audio_id).catch((e) => toast(e.message, 'error')) }, icon('play', 16), '録音を聞く') : null), h('td', {}, a.summary), h('td', {}, i ? '' : r.review ? '済' : h('a.link', { href: `#/resident/${r.resident_id}/health/${encodeURIComponent(r.id)}` }, '確認する'))))))))));
    if (filtered.length > limit) body.append(h('button.btn.ghost', { type: 'button', onclick: () => { limit += 80; draw(); } }, '以前の回答を表示'));
  };
  draw();
}

// ---------------------------------------------------------------- データ・CSV
function data(body) {
  if (needAdmin(body)) return;
  const recs = siteRecords();
  const stamp = new Date().toISOString().slice(0, 10);
  const fileInput = h('input', { type: 'file', accept: '.csv,text/csv', multiple: true, onchange: async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const session = app.session;
    const seen = new Set(app.data.records.map(r => r.id));
    const fresh = [], errs = [];
    fileInput.disabled = true;
    try {
      for (const file of files) {
        const raw = await file.text();
        if (!body.isConnected || app.session !== session) return;
        const out = importCsv(raw, app.data, session.site_id, seen);
        for (const r of out.records) fresh.push(r);
        for (const x of out.errors) errs.push(`${file.name} ${x.line}行目：${x.message}`);
      }
      const canImport = fresh.length > 0 && errs.length===0;
      const approved=await modal('記録をマスタと照合しました',h('div',{},
        h('p',{},(app.site()?.name||'')+'　新しく登録 '+fresh.length+'件　修正が必要 '+errs.length+'件'),
        errs.length?h('ul',{},errs.slice(0,30).map(x=>h('li',{},x))):null,
        h('p.muted',{},canImport?'日時と利用者を確認してください。':'保存していません。重複やエラーを解消してから再照合してください。'),
        h('div.table-wrap',{},h('table.records',{},h('tbody',{},fresh.map(r=>h('tr',{},
          h('td',{},fmt.dt(r.recorded_at)),h('td',{},app.resident(r.resident_id)?.display_name||'—'),
          h('td',{},r.type==='health'?'健康チェック':'申し送り'))))))),
        [{label:'閉じる',value:false},...(canImport?[{label:'確認した内容を取り込む',value:true,kind:'primary'}]:[])]);
      if(!approved||!canImport||!body.isConnected||app.session!==session||!app.session?.admin)return;
      await db.addRecords(fresh);
    } catch {
      toast('取り込みを中止しました。ファイル、記録IDの重複、端末の空き容量を確認してください。', 'error');
      return;
    } finally { fileInput.disabled = false; }
    await audit('csv_import', { added: fresh.length, errors: errs.length }, session.staff_id);
    await app.refresh();
    if (!body.isConnected || app.session !== session) return;
    toast(`新しく${fresh.length}件を取り込みました${errs.length ? `（エラー${errs.length}件）` : ''}`, errs.length ? 'error' : 'ok');

  } });
  const jsonInput = h('input', { type: 'file', accept: '.json,application/json', onchange: async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      e.target.value = '';
      const backup = JSON.parse(await file.text());
      const ok = await modal('端末内の全記録を置き換えますか？', h('p', {}, '復元すると、現在の記録と録音はバックアップの内容に置き換わります。'),
        [{ label: 'やめる', value: false }, { label: '復元する', value: true, kind: 'danger' }]);
      if (!ok || !body.isConnected || !app.session?.admin) return;
      await restoreBackup(backup);
      await audit('backup_restore', {}, app.session.staff_id);
      await app.refresh();
      toast('バックアップから復元しました。再ログインしてください。');
      setSession(null); app.go('/login');
    } catch (err) { toast(err.message, 'error'); }
  } });
  mount(body,
    h('div.card.note', {}, h('div.note-ill', { html: ILLUST.data }), h('div', {},
      h('h2', {}, '既存の管理DB（Kebbi Care 4・GAS版）とつなぐ'),
      h('p', {}, '本アプリは既存の管理DBアプリに直接書き込みません。下のCSVは既存アプリの「データ取込」でそのまま読める形式です（同梱テストで互換性を確認済み）。施設・利用者ID・職員IDは既存マスタと同じものを使ってください。'))),
    h('div.export-grid', {},
      exp('申し送り', 'handoff.csv', '利用者・職員、原文・要約、7項目＋該当なし、受取履歴', () => download(`handoff_${stamp}.csv`, exportHandoffCsv(recs))),
      exp('健康チェックの回答', 'health_check_answer_list.csv', '実施日時、利用者ID、4問の回答原文・AI要約', () => download(`health_check_answer_list_${stamp}.csv`, exportHealthCsv(recs))),
      exp('健康チェックの設問', 'health_check_question_list.csv', '設問IDと設問文（21問）', () => download('health_check_question_list.csv', exportQuestionsCsv())),
      exp('バイタル（参考値）', 'vitals.csv', '推定脈拍・品質・解析元・Life Scanの取込値', () => download(`vitals_${stamp}.csv`, exportVitalsCsv(app.data.vitals.filter(inSite)))),
      exp('重要の印（学習・見直し用）', 'important_marks.csv', '項目の文章（名前は記号）、自動の印の理由、職員が付けた・外した', () => download(`important_marks_${stamp}.csv`, marksCsv())),
      exp('バックアップ（全データ）', 'JSON', '端末内のCare Memoryを丸ごと保存', async () => {
        try { download(`kebbi-care-mobile_backup_${stamp}.json`, JSON.stringify(await exportBackup()), 'application/json'); }
        catch { toast('バックアップを作成できませんでした。空き容量や録音を確認してください。', 'error'); }
      })),
    h('div.card', {}, h('h2', {}, '取り込み'),
      h('p', {}, 'Kebbiや既存の管理DBが書き出したCSV（申し送り・健康チェック回答）を取り込めます。施設と利用者IDを照合します。重複やエラーがある間は保存できません。'),
      h('div.row-actions', {}, h('label.btn.ghost', {}, icon('upload', 18), 'CSVを選ぶ', fileInput), isPilot ? null : h('label.btn.ghost', {}, icon('sync', 18), 'バックアップから復元', jsonInput))),
    isPilot ? null : h('div.card.danger', {}, h('h2', {}, 'デモデータを作り直す'), h('p', {}, '端末内のデータを消して、架空のデモデータに戻します。'),
      h('button.btn.danger', { onclick: async () => {
        const ok = await modal('デモデータを作り直しますか？', h('p', {}, 'この端末に保存した記録はすべて消えます。先にバックアップを保存してください。'), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '作り直す', value: true, kind: 'danger' }]);
        if (!ok) return;
        await ensureSeed(true);
        await app.refresh();
        toast('デモデータを作り直しました');
        app.go('/home');
      } }, '作り直す')));
}
/** 自動の印と、職員の☆の記録。文章の氏名は記号にするが、個人データとして扱う。 */
function marksCsv() {
  const heads = ['record_id', 'recorded_at', 'category', 'text_masked', 'auto_reason', 'staff_mark', 'staff_id', 'marked_at'];
  const rows = (app.data.noteList || []).filter((n) => n.kind === 'mark' && n.site_id === app.session.site_id).map((n) => {
    const r = app.data.records.find((x) => x.id === n.rec);
    return r ? { record_id: n.rec, recorded_at: r.recorded_at, category: n.cat, text_masked: maskForAi(r.items?.[n.cat] || '', app.data.residents, app.data.staff).text, auto_reason: n.auto || '', staff_mark: n.on ? '1' : '0', staff_id: n.by, marked_at: n.at } : null;
  }).filter(Boolean);
  return toCsv(heads, rows);
}
const exp = (title, file, desc, fn) => h('div.card.export', {}, h('b', {}, title), h('code', {}, file), h('p', {}, desc), h('button.btn.primary', { onclick: fn }, icon('download', 18), '保存'));

// ---------------------------------------------------------------- 外部API連携
function integrations(body) {
  if (needAdmin(body)) return;
  const s = loadSettings();
  const result = h('div.gw-result');
  const sel = (key, label, opts) => h('label.field', {}, h('span', {}, label), h('select', { onchange: (e) => (s[key] = e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: s[key] === v }, l))));
  const partners = [
    ['音声認識・合成・対話', 'エーアイ｜vGate・AITalk・AITalk Agent', '/v1/stt・/v1/tts', '協議中（連携の口は新規開発）'],
    ['予備の音声認識', 'アドバンスト・メディア｜AmiVoice API', '/v1/stt', '候補'],
    ['医療LLM（要約）', '東大 松尾・岩澤研｜Weblab-MedLLM', '/v1/summarize', '公開モデル（Apache-2.0）'],
    ['LLM実行基盤', 'さくらインターネット｜AI Engine', '/v1/summarize', '従量課金・国内DC'],
    ['rPPG（非接触バイタル）', 'QBIT Robotics｜rPPG解析API', '/v1/rppg', '条件協議中'],
    ['顔認証', '既存部品（保有者は要確認）', '/v1/face/verify', '要確認'],
    ['Care Memory 同期', '国内クラウド（Edutex運用）', '/v1/records', '本番基盤で実装'],
    ['他社介護ソフトへ直接保存', 'カイポケ等（各社API・契約が必要）', '/v1/records', 'CSVで対応（「介護ソフト連携」）。APIは契約後'],
  ];
  mount(body,
    h('div.card', {},
      h('h2', {}, 'ゲートウェイ（外部API連携の口）'),
      h('p', {}, 'アプリは外部の会社のAPIを直接呼びません。APIキーはゲートウェイ（同梱の gateway/）のサーバー側にだけ置き、アプリにはURLだけを設定します。空欄ならゲートウェイに送信しません。端末の音声認識・音声合成はブラウザの外部サービスを使用する場合があります。'),
      h('label.field', {}, h('span', {}, 'ゲートウェイURL'), h('input', { type: 'url', placeholder: 'https://gateway.example.jp', value: s.gatewayUrl, oninput: (e) => (s.gatewayUrl = e.target.value.trim()) })),
      h('label.field', {}, h('span', {}, '利用トークン（このタブを閉じると消えます）'), h('input', { type: 'password', autocomplete: 'off', value: gatewayToken.get(), oninput: (e) => gatewayToken.set(e.target.value) })),
      h('div.grid-2', {},
        sel('stt', '音声認識', [['browser', `端末の音声認識${browserSttAvailable() ? '' : '（この端末は非対応）'}`], ['gateway', '外部API：エーアイ vGate／AmiVoice'], ['manual', '手入力のみ']]),
        sel('tts', '読み上げ', [['browser', '端末の音声合成'], ['gateway', '外部API：エーアイ AITalk（施設の声）']]),
        sel('summarizer', '申し送りの要約', [['local', '端末内AI（ルール版）'], ['gateway', '外部API：国産医療LLM']]),
        sel('rppg', 'rPPG解析', [['local', '端末内（POS法）'], ['gateway', '外部API：Qbit rPPG解析API']]),
        sel('face', '顔認証', [['off', '使わない（番号で確認）'], ['gateway', '外部API']])),
      h('label.field', {}, h('span', {}, '文字の大きさ'), h('select', { onchange: (e) => { s.fontScale = +e.target.value; document.documentElement.style.setProperty('--font-scale', s.fontScale); } }, [[1, '標準'], [1.15, '大きい'], [1.3, 'とても大きい']].map(([v, l]) => h('option', { value: v, selected: +s.fontScale === v }, l)))),
      h('div.row-actions', {},
        h('button.btn.ghost', { onclick: async () => {
          mount(result, h('p', {}, '接続を確認しています…'));
          try {
            const r = await gatewayHealth();
            mount(result, h('div.card.ok-card', {}, h('b', {}, `接続できました：${r.name || 'gateway'} ${r.version || ''}`), h('ul', {}, Object.entries(r.services || {}).map(([k, v]) => h('li', {}, `${({ stt: '音声認識', tts: '音声合成', llm: '医療LLM', rppg: 'rPPG', face: '顔認証' })[k] || k}：${v.configured ? `設定済み（${v.provider}）` : '未設定（端末内の処理に切り替え）'}`)))));
          } catch (e) { mount(result, h('p.err', {}, e.message)); }
        } }, icon('plug', 18), '接続を確認'),
        h('button.btn.primary', { onclick: async () => { app.settings = saveSettings(s); await audit('settings_save', { stt: s.stt, tts: s.tts, summarizer: s.summarizer, rppg: s.rppg }, app.session.staff_id); toast('設定を保存しました'); } }, icon('check', 18), '保存')),
      result),
    h('div.card', {}, h('h2', {}, '連携先と状態'),
      h('div.table-wrap', {}, h('table.records', {}, h('thead', {}, h('tr', {}, ['技術', 'パートナー／製品', 'ゲートウェイの口', '状態'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, partners.map((p) => h('tr', {}, p.map((c, i) => h('td', {}, i === 2 ? h('code', {}, c) : c)))))))),
    h('div.card.note', {}, h('div', {}, h('h3', {}, 'データを守る5つの原則'),
      h('ol', {}, ['音声は施設内または国内で文字にする', '氏名などは記号にして外部AIへ送る（端末でマスク）', '利用者の内部情報を海外モデルに渡さない', '発話の原文・AI要約・確定者を分けて保存', '「診断」はしない。職員が原文と見比べて確定する'].map((t) => h('li', {}, t))))));
}

// ---------------------------------------------------------------- 操作ログ
async function auditView(body) {
  const list = (await db.all('audit')).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 150);
  const names = { login: 'ログイン', logout: 'ログアウト', handoff_save: '申し送りを保存', handoff_receive: '申し送りを受取', handoff_receive_undo: '申し送りの受取を取り消し', vital_save: 'バイタル参考値を保存', health_check: '健康チェック', health_review: '健康チェックを確認', csv_import: 'CSV取込', backup_restore: '復元', settings_save: '設定変更', demo_seed: 'デモデータ作成', tablet_login: 'タブレットで本人確認', caresoft_export: '介護ソフトへ書き出し', caresoft_export_undo: '書き出し済みの印を外す', caresoft_setup: '介護ソフトの設定', kasan_save: '加算レポートに記入', committee_save: '委員会の記録を保存', committee_delete: '委員会の記録を削除', family_note: 'ご家族への連絡文を取り出し', follow_seen: '要フォローを確認', follow_done: '要フォローに対応', follow_open: '要フォローに戻した', important_rule: '重要の決まりを変更', kaizen_delete: '課題を削除',
    device_register: '端末を登録', device_code: '登録番号を発行', device_revoke: '端末を止めた', admin_open: '管理の画面を開いた', llm_mode: 'AIの切り替え', stt_mode: '文字起こしの切り替え', person_add: '名簿に追加', person_update: '名簿を修正', photo_save: '顔写真を登録', photo_remove: '顔写真を削除', drive_setup: 'ドライブの準備' };
  mount(body, h('div.card', {}, h('h2', {}, '操作ログ（誰が・いつ・何を）'),
    h('div.table-wrap', {}, h('table.records', {}, h('thead', {}, h('tr', {}, ['日時', '職員', '操作', '詳細'].map((t) => h('th', { scope: 'col' }, t)))),
      h('tbody', {}, list.map((a) => h('tr', {}, h('td', {}, fmt.dt(a.at)), h('td', {}, a.staff_id ? app.staffName(a.staff_id) : '—'), h('td', {}, names[a.action] || a.action),
        h('td.clip', {}, Object.entries(a).filter(([k]) => !['id', 'at', 'action', 'staff_id'].includes(k)).map(([k, v]) => `${k}:${v}`).join(' ')))))))));
}
