// 訪問・通所の記録：移動中でも、話すか押すだけで終わる。書きかけは自動で端末に残る。
import { h, mount, icon, toast, fmt, download } from '../ui/dom.js';
import { app } from '../app.js';
import { uid, saveHandoffs, saveDraft, loadDraft, clearDraft } from '../store.js';
import { createListener, browserSttAvailable, stopSpeaking } from '../adapters/speech.js';
import { SERVICES, serviceOf, serviceLabel, taskName, taskLabels, minutesBetween, visitProblems, toLocalInput, fromLocalInput } from '../core/visit.js';
import { extractItems, itemsToSummary } from '../core/summarizer.js';
import { CATEGORIES } from '../core/categories.js';
import { appendFinal } from '../core/stt-merge.js';
import { buildRows, profileOf, presetColumns, toCareCsv, encodeCareCsv } from '../core/care-export.js';
import { jstStamp } from '../core/csv.js';
import { loadSettings } from '../settings.js';
import { guide, stop as stopGuide } from '../adapters/concierge.js';
import { keepAwake } from '../ui/wake-lock.js';
import { printSheet } from '../ui/print.js';
import { tourDone } from '../ui/tour.js';
import { face } from './shared.js';
import { dayCareView } from './daycare.js';

/** はじめに訪問・通所・泊まりを選ぶ。選んだ形に合わせて、入れる順番を変える。 */
export function visitView(main, kind) {
  if (kind === 'day') return dayCareView(main, (box) => { const off = serviceTable(box); return off; });
  if (kind) return oneView(main, kind);
  const pick = (href, ic, title, text, cls) => h('a.care-pick', { href, class: cls }, h('span.care-ic', {}, icon(ic, 40)), h('b', {}, title), h('span', {}, text));
  const table = h('section.card');
  mount(main,
    h('section.page-head.simple', {}, h('h1', {}, '訪問・通所の記録'), h('p', {}, 'どちらの記録ですか？')),
    h('nav.care-picks', { 'aria-label': '記録の種類' },
      pick('#/visit/home', 'home', '訪問', '人 → 時間 → したこと → ご様子', 'home'),
      pick('#/visit/day', 'users', '通所', '時間 → したこと → 人をまとめて → 気になること', 'day'),
      pick('#/visit/stay', 'moon', '泊まり', '人 → 時間 → したこと → ご様子', 'stay')),
    table);
  serviceTable(table);
  guide('care_choose');
  return () => stopGuide();
}

function oneView(main, kind) {
  const session = { ...app.session };
  const here = app.residentsHere();
  const services = kind === 'home' ? SERVICES.filter((x) => x.place === '訪問') : SERVICES.filter((x) => x.id === (kind === 'stay' ? 'stay' : 'day'));
  const defaultService = services[0].id;
  const DRAFT = kind === 'home' ? 'visit' : `visit-${kind}`;
  const blank = () => ({ resident_id: '', service: defaultService, start_at: '', end_at: '', tasks: [], text: '', items: null });
  let v = blank();
  let disposed = false, listener = null, awake = null, listening = false, last = null, interim = '', usedVoice = false, timer = null, saving = false, dirty = false;
  const body = h('div.visit-body');

  const draft = () => { clearTimeout(timer); if (dirty) saveDraft(DRAFT, session, { ...v, usedVoice }).catch(() => {}); };
  const touch = () => { dirty = true; clearTimeout(timer); timer = setTimeout(draft, 400); };
  const set = (patch) => { Object.assign(v, patch); touch(); draw(); };

  // ------------------------------------------------------------ 声で入れる
  function stopListen() {
    if (!listening) return;
    listening = false;
    interim = '';
    awake?.();
    Promise.resolve(listener?.stop()).catch(() => {});
  }
  async function toggleVoice() {
    if (listening) { stopListen(); draw(); return; }
    stopGuide(); stopSpeaking();
    last = null;
    const l = listener = createListener({
      onInterim: (t) => { interim = t; live(); },
      onFinal: (t) => { if (disposed || listener !== l) return; const m = appendFinal(v.text, t, last); v.text = m.text; last = m.prev; interim = ''; v.items = null; usedVoice = true; touch(); live(); },
      onError: (m) => { toast(m, 'error'); if (listening && listener === l) { stopListen(); draw(); } },
    });
    if (l.engine === 'manual') { toast('この設定・端末では声を文字にできません。文字で入力してください。', 'error'); return; }
    listening = true;
    awake = keepAwake();
    draw();
    try { await l.start(); } catch (e) { stopListen(); if (!disposed) { toast(`マイクを使えません：${e.message}`, 'error'); draw(); } }
  }
  function live() {
    const area = body.querySelector('.visit-text');
    if (area && document.activeElement !== area) area.value = v.text;
    const p = body.querySelector('.visit-interim');
    if (p) p.textContent = interim;
  }

  // ------------------------------------------------------------ 画面
  const stampBtn = (key, label) => h('div.visit-time', {},
    h('label.field', {}, h('span', {}, label), h('input', { type: 'datetime-local', value: toLocalInput(v[key]), 'aria-label': `${label}の時刻`, onchange: (e) => set({ [key]: fromLocalInput(e.target.value) }) })),
    h('button.btn', { type: 'button', class: v[key] ? 'ghost' : 'primary', onclick: () => set({ [key]: new Date().toISOString() }) }, icon('clock', 18), v[key] ? '今に直す' : `今「${label}」`));

  function draw() {
    if (disposed) return;
    const res = app.resident(v.resident_id);
    const minutes = v.start_at && v.end_at ? minutesBetween(v.start_at, v.end_at) : null;
    mount(body,
      h('section.card', {}, h('h2', {}, '1　利用者'),
        h('div.visit-people', {}, here.map((r) => h('button.person-chip', { type: 'button', class: v.resident_id === r.resident_id ? 'on' : '', 'aria-pressed': String(v.resident_id === r.resident_id), onclick: () => set({ resident_id: r.resident_id }) }, face(r, 34), r.display_name)))),
      h('section.card', {}, h('h2', {}, services.length > 1 ? '2　サービスと時刻' : '2　時刻'),
        services.length < 2 ? null : h('div.chips', { role: 'group', 'aria-label': 'サービスの種類' }, services.map((s) => h('button.chip-btn', { type: 'button', class: v.service === s.id ? 'on' : '', 'aria-pressed': String(v.service === s.id), onclick: () => set({ service: s.id, tasks: v.tasks.filter((t) => s.tasks.includes(t)) }) }, s.name))),
        h('div.visit-times', {}, stampBtn('start_at', '開始'), stampBtn('end_at', '終了')),
        minutes !== null ? h('p.muted', {}, `提供時間：${minutes}分`) : null),
      h('section.card', {}, h('h2', {}, '3　したこと'),
        h('div.chips', { role: 'group', 'aria-label': '実施内容' }, serviceOf(v.service).tasks.map((t) => h('button.chip-btn', { type: 'button', class: v.tasks.includes(t) ? 'on' : '', 'aria-pressed': String(v.tasks.includes(t)), onclick: () => set({ tasks: v.tasks.includes(t) ? v.tasks.filter((x) => x !== t) : [...v.tasks, t] }) }, v.tasks.includes(t) ? icon('check', 16) : null, taskName(t))))),
      h('section.card', {}, h('h2', {}, '4　ご様子・気になること'),
        h('p.muted', {}, `${res ? `${res.display_name.split(' ')[0]}さんの` : ''}様子を、そのまま話してください。名前は言わなくても大丈夫です。`),
        browserSttAvailable() || loadSettings().stt === 'gateway' ? h('button.btn', { type: 'button', class: listening ? 'danger' : 'primary', 'aria-pressed': String(listening), onclick: toggleVoice }, icon(listening ? 'stop' : 'mic', 20), listening ? '話し終わる' : '声で入れる') : null,
        h('p.visit-interim', { 'aria-live': 'polite' }, interim),
        h('textarea.visit-text', { rows: 4, 'aria-label': 'ご様子の記録', placeholder: '例：お昼は全量食べました。入浴後に少し疲れた様子でした。体温36.5度です。', value: v.text, oninput: (e) => { v.text = e.target.value; v.items = null; last = null; touch(); } }),
        h('div.row-actions', {}, h('button.btn.ghost', { type: 'button', onclick: sort }, icon('sparkle', 18), '項目に分けて確かめる'))),
      v.items ? itemsCard() : null,
      h('div.visit-save', {},
        h('button.btn.primary.big', { type: 'button', onclick: save }, icon('check', 22), '確かめて保存'),
        h('small.muted', {}, '入力の途中でも、この端末に自動で残ります。')));
  }

  function itemsCard() {
    const keys = CATEGORIES.filter((c) => v.items[c.key] != null);
    return h('section.card', {}, h('h2', {}, '仕分けの結果'), h('p.muted', {}, '内容を見比べて、違う所を直してください。黄色は確認が必要な項目です。'),
      h('div.edit-items', {}, keys.map((c) => h('label.edit-item', { class: v.flags?.[c.key] ? 'warn' : '' },
        h('span', {}, icon(c.icon, 16), c.label, v.flags?.[c.key] ? h('em', {}, v.flags[c.key].join('／')) : null),
        h('textarea', { rows: 2, value: v.items[c.key], oninput: (e) => { v.items[c.key] = e.target.value; touch(); } }),
        h('button.icon-btn', { type: 'button', 'aria-label': `${c.label}を削除`, onclick: () => { delete v.items[c.key]; touch(); draw(); } }, icon('x', 16))))));
  }
  function sort() {
    stopListen();
    if (!v.text.trim()) { toast('先にご様子を入れてください。', 'error'); return draw(); }
    const { items, flags } = extractItems(v.text);
    Object.assign(v, { items, flags, ai_items: { ...items } });
    touch(); draw();
    body.querySelector('.edit-items')?.scrollIntoView({ block: 'nearest' });
  }

  async function save() {
    if (saving) return;
    stopListen();
    const problems = visitProblems(v);
    if (problems.length) { toast(problems[0], 'error'); return draw(); }
    if (v.text.trim() && !v.items) { sort(); toast('仕分けの結果を確かめてから、もう一度「確かめて保存」を押してください。'); return; }
    saving = true;
    const items = Object.fromEntries(Object.entries(v.items || {}).filter(([, t]) => String(t).trim()));
    const summary = itemsToSummary(items);
    const ai = itemsToSummary(v.ai_items || {});
    const now = new Date().toISOString();
    const visit = { service: v.service, tasks: v.tasks, start_at: v.start_at, end_at: v.end_at, minutes: minutesBetween(v.start_at, v.end_at) };
    const did = taskLabels(v.service, v.tasks).join('・');
    const record = { id: uid('HO'), type: 'handover', site_id: session.site_id, resident_id: v.resident_id, staff_id: session.staff_id, recorded_at: now,
      source_text: v.text.trim() || `${serviceLabel(v.service)}：${did}`, ai_summary: ai || summary, confirmed_text: summary || `実施内容：${did}`, items, ai_items: v.ai_items || {}, flags: {}, playbacks: [], answers: [],
      status: 'confirmed', engine: 'local-rules', stt: usedVoice ? loadSettings().stt : 'manual', edited: !!ai && ai !== summary, visit };
    try { await saveHandoffs([record], null, 0, session.staff_id); }
    catch { saving = false; toast('保存できませんでした。端末の空き容量を確認してもう一度お試しください。', 'error'); return; }
    dirty = false; clearTimeout(timer);
    await clearDraft(DRAFT, session).catch(() => {});
    await app.refresh().catch(() => toast('保存済みです。画面を再読み込みしてください。', 'error'));
    saving = false;
    tourDone('visit');
    if (disposed) return;
    toast('記録を保存しました');
    v = blank();
    guide('visit_saved');
    done(record);
    drawToday();
  }
  function done(record) {
    const res = app.resident(record.resident_id);
    mount(body, h('section.card.saved', {}, h('h2', {}, `${res.display_name}さんの記録を保存しました`),
      h('p', {}, `${serviceLabel(record.visit.service)}　${jstStamp(record.visit.start_at).slice(11, 16)}〜${jstStamp(record.visit.end_at).slice(11, 16)}（${record.visit.minutes}分）`),
      h('div.row-actions', {}, h('a.btn.primary', { href: `#/family/${record.resident_id}/${jstStamp(record.visit.start_at).slice(0, 10)}` }, icon('mail', 18), 'ご家族への連絡文を作る'),
        h('button.btn.ghost', { type: 'button', onclick: () => { draw(); window.scrollTo(0, 0); } }, icon('edit', 18), '次の方を記録する'))));
    window.scrollTo(0, 0);
  }

  const today = h('section.card');
  const drawToday = () => serviceTable(today);

  mount(main,
    h('section.page-head.simple', {}, h('a.back', { href: '#/visit' }, icon('back', 18), '種類を選び直す'), h('h1', {}, { home: '訪問の記録', stay: '泊まりの記録', one: '通所の記録（1人ずつ）' }[kind]), h('p', {}, '1人ずつ、押すか話すかで終わります。保存すると、次の職員にも申し送りとして届きます。')),
    body, today);
  draw();
  drawToday();
  loadDraft(DRAFT, session).then((d) => {
    if (!d || disposed || dirty) return;
    if (!d.resident_id && !d.start_at && !d.end_at && !(d.tasks || []).length && !String(d.text || '').trim()) { clearDraft(DRAFT, session).catch(() => {}); return; }
    v = { ...blank(), resident_id: d.resident_id, service: d.service, start_at: d.start_at, end_at: d.end_at, tasks: d.tasks || [], text: d.text || '', items: d.items || null, flags: d.flags, ai_items: d.ai_items };
    usedVoice = !!d.usedVoice;
    if (!app.resident(v.resident_id)) v.resident_id = '';
    if (!services.some((x) => x.id === v.service)) v.service = defaultService;
    draw();
    body.prepend(h('div.card.draft-bar', { role: 'status' }, h('span', {}, icon('edit', 18), `保存前の下書き（${fmt.dt(d.at)}）を開きました。`),
      h('button.btn.ghost.small', { type: 'button', onclick: () => { clearTimeout(timer); dirty = false; v = blank(); clearDraft(DRAFT, session).catch(() => {}); draw(); } }, icon('x', 16), '消して新しく始める')));
  }).catch(() => {});
  const hidden = () => { if (document.hidden) { if (listening) { stopListen(); draw(); } draft(); } };
  document.addEventListener('visibilitychange', hidden);
  guide('visit_intro');
  return () => { document.removeEventListener('visibilitychange', hidden); stopListen(); draft(); disposed = true; stopGuide(); };
}

// ------------------------------------------------------------ サービス提供の記録（一覧・印刷・CSV）
let tableDay = '', tableBy = 'person';
/** その日の記録。利用者ごと（1日を1行にまとめる）と、時間順を切り替えられる。 */
export function serviceTable(box) {
  const site = app.session.site_id;
  tableDay ||= jstStamp(new Date().toISOString()).slice(0, 10);
  const day = tableDay, hm = (iso) => jstStamp(iso).slice(11, 16);
  const list = app.data.records.filter((r) => r.visit && r.site_id === site && jstStamp(r.visit.start_at).slice(0, 10) === day).sort((a, b) => (a.visit.start_at < b.visit.start_at ? -1 : 1));
  const did = (r) => [r.visit.day?.label, taskLabels(r.visit.service, r.visit.tasks).join('・')].filter(Boolean).join('：') || '—';
  const seen = (r) => (r.confirmed_text || '').replace(/\n/g, '／');
  const byPerson = app.residentsHere().map((p) => [p, list.filter((r) => r.resident_id === p.resident_id)]).filter(([, rs]) => rs.length);
  const rows = tableBy === 'person'
    ? byPerson.map(([p, rs]) => [p.display_name, [...new Set(rs.map((r) => serviceLabel(r.visit.service)))].join('・'), `${hm(rs[0].visit.start_at)}〜${hm(rs.reduce((m, r) => (r.visit.end_at > m ? r.visit.end_at : m), rs[0].visit.end_at))}`, rs.map((r) => `${hm(r.visit.start_at)} ${did(r)}`).join('\n'), rs.map(seen).filter(Boolean).join('\n'), [...new Set(rs.map((r) => app.staffName(r.staff_id)))].join('、')])
    : list.map((r) => [app.resident(r.resident_id)?.display_name || r.resident_id, serviceLabel(r.visit.service), `${hm(r.visit.start_at)}〜${hm(r.visit.end_at)}（${r.visit.minutes}分）`, did(r), seen(r), app.staffName(r.staff_id)]);
  const sheet = h('div.sheet', {}, h('h2', {}, `サービス提供の記録　${day}`), h('p', {}, app.site()?.name || ''),
    h('table.sheet-table', {}, h('thead', {}, h('tr', {}, ['利用者', 'サービス', '開始〜終了', '実施内容', 'ご様子', '記録者'].map((t) => h('th', {}, t)))),
      h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', { style: { whiteSpace: 'pre-line' } }, c)))))),
    h('p.sheet-note', {}, '記録用の一覧です。法令で定める記録の様式を満たすかは、事業所で確かめてください。'));
  mount(box, h('div.card-head', {}, h('h2', {}, 'サービス提供の記録'), h('input.day', { type: 'date', value: day, 'aria-label': '日付', onchange: (e) => { tableDay = e.target.value || tableDay; serviceTable(box); } })),
    h('div.k-switch', { role: 'group', 'aria-label': '並べ方' }, [['person', '利用者ごと'], ['time', '時間の順']].map(([k, l]) => h('button', { type: 'button', class: k === tableBy ? 'on' : '', 'aria-pressed': String(k === tableBy), onclick: () => { tableBy = k; serviceTable(box); } }, l))),
    list.length ? h('div.table-wrap', {}, sheet) : h('p.muted', {}, 'この日の記録はありません。'),
    list.length ? h('div.row-actions', {}, h('button.btn.ghost', { type: 'button', onclick: () => printSheet(`サービス提供の記録_${day}`, sheet, { landscape: true }) }, icon('print', 18), '印刷・PDF'),
      h('button.btn.ghost', { type: 'button', onclick: () => {
        const text = toCareCsv(buildRows({ records: list, vitals: [] }, { ...profileOf(), split: false }, app.data), presetColumns('service'));
        download(`service_${day}.csv`, new Blob([encodeCareCsv(text, 'utf-8').bytes], { type: 'text/csv;charset=utf-8' }));
      } }, icon('download', 18), 'CSV')) : null);
}
