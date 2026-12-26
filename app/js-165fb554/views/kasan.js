// 加算レポート：日々の記録から、加算の委員会・報告に使う書類の下書きを作る。算定できるかの判定はしない。
import { h, mount, icon, toast, download, modal } from '../ui/dom.js';
import { app } from '../app.js';
import { getMeta, updateMeta, audit, uid } from '../store.js';
import { monthlySummary, workload, committeeStatus, compareAnnual, estimate, recentMonths, monthLabel, RULES, STEPS, AGENDA, ANNUAL_FIELDS, ymOf } from '../core/kasan.js';
import { toCsv, jstStamp } from '../core/csv.js';
import { loadSettings } from '../settings.js';
import { stackedBars, dataTable } from '../ui/charts.js';
import { printSheet } from '../ui/print.js';
import { guide } from '../adapters/concierge.js';
import { tourDone } from '../ui/tour.js';
import { APP_VERSION } from '../version.js';
import { splitMinutes } from '../core/minutes.js';
import { dictate } from '../ui/dictate.js';
import { kaizenFacts } from './kaizen.js';

const TABS = [['month', '月次レポート'], ['committee', '委員会'], ['work', '業務量'], ['annual', '年1回の実績'], ['device', '機器の説明資料'], ['money', '試算']];
let current = 'month';
const today = () => jstStamp(new Date().toISOString()).slice(0, 10);
const v = (n, unit = '') => (n === null || n === undefined ? '—' : `${n}${unit}`);
export const ruleNote = () => h('p.rule-note', {}, icon('info', 18), h('span', {}, RULES.current, h('br'), RULES.draft, h('br'), '算定できるかどうかは、指定権者（都道府県・市町村）に確認してください。'));

/** この加算で要ることのうち、このアプリでできることを1枚で示す。 */
export const coverCard = () => h('details.card.cover-card', {}, h('summary', {}, '生産性向上推進体制加算と、このアプリでできること'),
  h('p', {}, h('b', {}, '加算（Ⅰ）は、このアプリだけでは取れません。'), '見守り機器・インカムなどの連絡機器・記録の機器の3種類すべてと、取り組みの成果の確認が要ります。'),
  h('p', {}, h('b', {}, '加算（Ⅱ）は、機器が1種類以上で足ります。'), 'このアプリが「記録の機器」に当たるかは、指定権者（都道府県・市町村）に確かめてください。委員会と業務改善の取り組み、年1回の報告も要ります。'),
  h('p', {}, '対象は、短期入所・特定施設・グループホーム・小規模多機能・看護小規模多機能・施設のサービスです。通所介護と訪問介護は、いまの通知の一覧にありません。'),
  h('div.table-wrap', {}, h('table.records.static', {}, h('thead', {}, h('tr', {}, ['要ること', 'このアプリ', '施設ですること'].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, [
    ['3か月に1回以上の委員会', '○ 議事録・資料・開催の履歴', '開催する。内容を確かめる'],
    ['業務改善の取り組みの記録', '○ 困りごと → 計画 → 結果のレポート', '取り組みを行う'],
    ['年1回の実績の報告', '△ 書き写すための控えまで', '勤怠・調査票を集計し、電子申請で提出'],
    ['記録の機器', '△ 当たるかは指定権者に確認', '確かめてから届け出る'],
    ['見守り機器・インカムなど', '× ありません', '別に用意する（加算Ⅰは全部、Ⅱはどれか1つ以上）'],
  ].map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))) ),
  h('p.muted', {}, 'すでに加算を取っている施設では、委員会と報告の書類づくりを減らす使い方が中心になります。'), ruleNote());

export async function kasanView(body) {
  const site = app.session.site_id;
  const KEY = `kasan:${site}`;
  const months = recentMonths(6);
  let doc = (await getMeta(KEY)) || {};
  let ym = months[0];
  // 月初で今月の記録がまだない時は、前月を開く
  if (!app.data.records.some((r) => r.site_id === site && ymOf(r.recorded_at) === ym) && app.data.records.some((r) => r.site_id === site && ymOf(r.recorded_at) === months[1])) ym = months[1];
  const pane = h('div.kasan-pane');
  const drafts = new Map();
  let talk = null;
  const canEdit = !!app.session.admin;
  const input = (month = ym) => ({ records: app.data.records, residents: app.data.residents, staff: app.data.staff, siteId: site, ym: month });
  const store = async (change, action, message) => {
    try { doc = await updateMeta(KEY, change); await audit(action, {}, app.session.staff_id); if (message) toast(message); return true; }
    catch { toast('保存できませんでした。端末の空き容量を確認してください。', 'error'); return false; }
  };
  const tabs = h('div.sub-tabs', { role: 'group', 'aria-label': '加算レポートの種類' });
  const drawTabs = () => mount(tabs, TABS.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(current === k), class: current === k ? 'on' : '', onclick: () => { talk?.stop(); current = k; drawTabs(); draw(); } }, l))) && tabs.querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  const monthPick = (extra) => h('div.toolbar', {}, h('label', {}, '対象の月 ', h('select', { onchange: (e) => { ym = e.target.value; draw(); } }, months.map((m) => h('option', { value: m, selected: m === ym }, monthLabel(m))))), extra);
  const printBtn = (title, node, opt) => h('button.btn.primary', { type: 'button', onclick: () => printSheet(title, node(), opt) }, icon('print', 18), '印刷・PDF');
  const who = () => `${app.site()?.name || ''}　作成 ${today()}`;

  // ------------------------------------------------------------ 月次「取り組みの過程」
  function month() {
    const s = monthlySummary(input());
    const prevYm = months[months.indexOf(ym) + 1] || null;
    const p = prevYm ? monthlySummary(input(prevYm)) : null;
    const base = Number(doc.baselineSec) || null;
    const saved = base && s.inputMean ? base - s.inputMean : null;
    const rows = [
      ['申し送り', v(s.handoffs, '件'), p?.records ? v(p.handoffs, '件') : '—', `${s.people}人中${s.handoffPeople}人分`],
      ['うち訪問・通所の記録', v(s.visits, '件'), p?.records ? v(p.visits, '件') : '—', s.visits ? `提供時間の合計 ${s.visitMinutes}分` : ''],
      ['職員の受け取り確認', v(s.receiptRate, '%'), p?.records ? v(p.receiptRate, '%') : '—', '記録した人を除く全職員が受け取った割合'],
      ['1件あたりの記録時間', v(s.inputMean, '秒'), p?.records ? v(p.inputMean, '秒') : '—', s.inputMedian === null ? '' : `中央値 ${s.inputMedian}秒${saved === null ? '' : `／導入前（${base}秒）との差 ${saved >= 0 ? `${saved}秒短い` : `${-saved}秒長い`}`}`],
      ['AI要約を職員が直した割合', v(s.editRate, '%'), p?.records ? v(p.editRate, '%') : '—', `${s.handoffs}件中${s.edited}件`],
      ['健康チェック', v(s.health, '回'), p?.records ? v(p.health, '回') : '—', `${s.people}人中${s.healthPeople}人が実施`],
      ['確認が必要な回答', v(s.follow, '件'), p?.records ? v(p.follow, '件') : '—', `うち職員が確認済み ${s.followReviewed}件`],
      ['介護ソフトへの書き出し', v(s.exported, '件'), p?.records ? v(p.exported, '件') : '—', '二重入力をなくす取り組み'],
    ];
    const monthKey = ym;
    if (!drafts.has(monthKey)) drafts.set(monthKey, { ...doc.process?.[monthKey] });
    const notes = drafts.get(monthKey);
    const sheet = () => h('div.sheet', {}, h('h2', {}, `生産性向上の取り組みの記録　${monthLabel(ym)}`), h('p', {}, who()),
      h('h3', {}, '1　記録から自動で集計した数字'),
      h('table.sheet-table', {}, h('thead', {}, h('tr', {}, ['指標', '今月', '前月', '補足'].map((t) => h('th', {}, t)))), h('tbody', {}, rows.map((r) => h('tr', {}, h('th', {}, r[0]), r.slice(1).map((c) => h('td', {}, c)))))),
      h('h3', {}, '2　取り組みの過程（改善活動の6つの手順）'),
      h('table.sheet-table', {}, h('tbody', {}, STEPS.map((x) => h('tr', {}, h('th', {}, `${x.id}　${x.name}`), h('td', { style: { whiteSpace: 'pre-wrap' } }, (doc.process?.[ym] || {})[x.id] || '（未記入）'))))),
      h('h3', {}, '3　この月の委員会'),
      h('p', {}, (doc.committees || []).filter((c) => c.date.startsWith(ym)).map((c) => `${c.date}（${c.members || '出席者未記入'}）`).join('、') || '開催の記録なし'),
      h('p.sheet-note', {}, `数字は${app.site()?.name || 'この施設'}のこの端末の記録から集計。${s.records ? `記録のある日数 ${s.days}日。` : ''}${RULES.draft}`));
    mount(pane, monthPick([printBtn(`取り組みの記録_${ym}`, sheet), h('button.btn.ghost', { type: 'button', onclick: () => download(`kasan_${ym}.csv`, toCsv(['指標', '今月', '前月', '補足'], rows.map((r) => ({ 指標: r[0], 今月: r[1], 前月: r[2], 補足: r[3] })))) }, icon('download', 18), 'CSV')]),
      h('div.card', {}, h('h2', {}, `${monthLabel(ym)}の数字`), s.records ? h('div.table-wrap', {}, h('table.records.static', {}, h('thead', {}, h('tr', {}, ['指標', '今月', '前月', '補足'].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows.map((r) => h('tr', {}, h('td', {}, h('b', {}, r[0])), r.slice(1).map((c, i) => h('td', { class: i < 2 ? 'num' : '' }, c))))))) : h('p.muted', {}, 'この月の記録はありません。'),
        canEdit ? h('label.field.inline', {}, h('span', {}, '導入前の1件あたりの記録時間（秒・任意）'), h('input', { type: 'number', inputmode: 'numeric', min: 0, max: 3600, value: doc.baselineSec ?? '', placeholder: '例 240', onchange: async (e) => { const n = e.target.value === '' ? null : Math.min(3600, Math.max(0, Math.round(Number(e.target.value)))); if (await store((d) => ({ ...d, baselineSec: n }), 'kasan_save') && current === 'month' && ym === monthKey) draw(); } })) : null),
      h('div.card', {}, h('h2', {}, '取り組みの過程'), h('p.muted', {}, '審議報告（案）が求める「過程がわかる記録」の様式はまだ示されていません。厚生労働省の改善活動の6つの手順に沿って残しておくと、様式が出た時に書き写せます。'),
        STEPS.map((x) => h('label.field', {}, h('span', {}, `${x.id}　${x.name}`), h('textarea', { rows: 2, 'data-step': x.id, disabled: !canEdit, placeholder: x.hint, value: notes[x.id] || '', oninput: e => { notes[x.id] = e.target.value; } }))),
        canEdit ? h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: () => {
          const target = ym;
          const values = Object.fromEntries([...pane.querySelectorAll('[data-step]')].map((el) => [el.dataset.step, el.value.trim()]));
          store((d) => ({ ...d, process: { ...d.process, [target]: values } }), 'kasan_save', '取り組みの過程を保存しました');
        } }, icon('check', 18), '保存')) : h('p.muted', {}, '記入は管理者だけができます。')));
  }

  // ------------------------------------------------------------ 委員会
  function committee() {
    const status = committeeStatus(doc.committees);
    const latest = monthlySummary(input());
    const w = workload(input());
    const busy = [...w.hours].sort((a, b) => (b.record + b.receive) - (a.record + a.receive))[0];
    const facts = {
      safety: `健康チェック ${latest.health}回。確認が必要な回答 ${latest.follow}件（確認済み ${latest.followReviewed}件）。`,
      burden: [`1件あたりの記録時間 平均${v(latest.inputMean, '秒')}。操作が多い時間帯 ${busy && busy.record + busy.receive ? `${busy.hour}時台` : '—'}。`, kaizenFacts() ? `取り組み中の課題：\n${kaizenFacts()}` : ''].filter(Boolean).join('\n'),
      device: `AI要約を職員が直した割合 ${v(latest.editRate, '%')}。アプリの版 ${APP_VERSION}。`,
    };
    const hints = { safety: '例：確認が必要な回答への対応、機器の使い方の見直し', burden: '例：忙しい時間帯の分担、休憩の取り方', device: '例：マイク・カメラ・充電の点検結果', training: '例：使い方、ヒヤリ・ハットの共有、個人情報の扱いの研修日と参加者' };
    const sheet = (c) => h('div.sheet', {}, h('h2', {}, '委員会の記録'), h('p', {}, '利用者の安全並びに介護サービスの質の確保及び職員の負担軽減に資する方策を検討するための委員会'),
      h('table.sheet-table', {}, h('tbody', {}, [['施設', app.site()?.name || ''], ['開催日', c.date], ['出席者（職種）', c.members], ['開催の方法', c.online ? 'オンライン' : '対面']].map(([a, b]) => h('tr', {}, h('th', {}, a), h('td', {}, b || '（未記入）'))),
        AGENDA.map((a) => h('tr', {}, h('th', {}, a.name), h('td', { style: { whiteSpace: 'pre-wrap' } }, [c.facts?.[a.id], c.notes?.[a.id]].filter(Boolean).join('\n') || '（未記入）'))),
        h('tr', {}, h('th', {}, '決めたこと・次の取り組み'), h('td', { style: { whiteSpace: 'pre-wrap' } }, c.decision || '（未記入）')))),
      h('p.sheet-note', {}, `検討事項は現行の通知の4項目に沿っています。${RULES.draft}`));
    const form = { date: today(), members: '', online: false, decision: '', notes: {} };
    // 会議の内容をまとめて話し、決まった言葉で項目に分ける。分けた後は、必ず人が直す
    const memo = h('textarea', { rows: 4, maxlength: 12000, 'aria-label': '会議の内容', placeholder: '例：夕方の記録の負担が大きいという意見が出た。来月から入浴の記録をその場で入れることに決まった。' });
    talk?.stop();
    talk = dictate(memo, '会議の内容を話して入れる');
    const share = () => {
      talk.stop();
      if (!memo.value.trim()) return toast('先に、会議の内容を入れてください。', 'error');
      const out = splitMinutes(memo.value);
      for (const a of AGENDA) if (out[a.id]) form.notes[a.id] = [form.notes[a.id], out[a.id]].filter(Boolean).join('\n');
      form.decision = [form.decision, out.decision].filter(Boolean).join('\n');
      pane.querySelectorAll('[data-agenda]').forEach((el) => { el.value = (el.dataset.agenda === 'decision' ? form.decision : form.notes[el.dataset.agenda]) || ''; el.rows = Math.max(2, Math.min(10, el.value.split('\n').length + 1)); });
      memo.value = out.other;
      toast(out.other ? '項目に分けました。分けられなかった文は、上の欄に残しています' : '項目に分けました。内容を確かめて直してください');
    };
    const list = [...(doc.committees || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
    mount(pane, monthPick(),
      h('div.kpis.three', {},
        h('div.kpi.card', {}, h('span', {}, '前回の開催'), h('b', {}, status.last || '—'), h('small', {}, `記録 ${list.length}回`)),
        h('div.kpi.card', { class: status.days !== null && status.days < 14 ? 'warn' : '' }, h('span', {}, '次の目安（前回から3か月）'), h('b', {}, status.due || '—'), h('small', {}, status.days === null ? '開催の記録がありません' : status.days < 0 ? `${-status.days}日過ぎています` : `あと${status.days}日`)),
        h('div.kpi.card', {}, h('span', {}, '頻度の決まり'), h('b.small', {}, '3か月に1回以上'), h('small', {}, '現行の加算の要件。見直し案は「適切な頻度」'))),
      h('p.rule-note', {}, icon('info', 18), h('span', {}, '審議報告（案）では、加算を取らない居宅サービスの事業所にも、この委員会の設置と開催を義務付ける方向です（令和12年度改定の施行まで経過措置の案）。')),
      canEdit ? h('div.card', {}, h('h2', {}, '委員会の記録を作る'), h('p.muted', {}, `${monthLabel(ym)}の記録から、数字を自動で入れます。`),
        h('div.grid-2.tight', {}, h('label.field', {}, h('span', {}, '開催日'), h('input', { type: 'date', value: form.date, onchange: (e) => { form.date = e.target.value; } })),
          h('label.field', {}, h('span', {}, '出席者（職種）'), h('input', { type: 'text', maxlength: 200, placeholder: '例：管理者、看護師、介護職2名', oninput: (e) => { form.members = e.target.value; } }))),
        h('label.check', {}, h('input', { type: 'checkbox', onchange: (e) => { form.online = e.target.checked; } }), 'オンラインで開催'),
        h('div.minutes-box', {}, h('b', {}, '話して議事録を作る'), h('p.muted', {}, '話した文を、決まった言葉で下の項目に分けます（AIは使いません）。参加者の名前や利用者の名前は入れないでください。'), memo, talk.el, h('button.btn.ghost', { type: 'button', onclick: share }, icon('sparkle', 18), '項目に分ける')),
        AGENDA.map((a) => h('label.field', {}, h('span', {}, a.name), facts[a.id] ? h('small.auto-fact', {}, facts[a.id]) : null, h('textarea', { rows: 2, 'data-agenda': a.id, placeholder: hints[a.id], oninput: (e) => { form.notes[a.id] = e.target.value; } }))),
        h('label.field', {}, h('span', {}, '決めたこと・次の取り組み'), h('textarea', { rows: 2, 'data-agenda': 'decision', oninput: (e) => { form.decision = e.target.value; } })),
        h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: async () => {
          if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) return toast('開催日を入れてください。', 'error');
          const row = { ...form, id: uid('CM'), facts, by: app.session.staff_id };
          if (await store((d) => ({ ...d, committees: [...(d.committees || []), row] }), 'committee_save', '委員会の記録を保存しました')) draw();
        } }, icon('check', 18), '保存'), h('button.btn.ghost', { type: 'button', onclick: () => printSheet(`委員会資料_${form.date}`, sheet({ ...form, facts })) }, icon('print', 18), '保存せずに印刷'))) : null,
      h('div.card', {}, h('h2', {}, 'これまでの記録'), list.length ? h('ul.doc-list', {}, list.map((c) => h('li', {}, h('div', {}, h('b', {}, c.date), h('small', {}, c.decision || c.members || '')),
        h('button.btn.ghost.small', { type: 'button', onclick: () => printSheet(`委員会の記録_${c.date}`, sheet(c)) }, icon('print', 16), '印刷'),
        canEdit ? h('button.btn.ghost.small', { type: 'button', 'aria-label': `${c.date}の記録を削除`, onclick: async () => {
          if (!await modal('委員会の記録を削除しますか？', h('p', {}, `${c.date}の記録を消します。元に戻せません。`), [{ label: 'やめる', value: false }, { label: '削除する', value: true, kind: 'danger' }])) return;
          if (await store((d) => ({ ...d, committees: (d.committees || []).filter((x) => x.id !== c.id) }), 'committee_delete', '削除しました')) draw();
        } }, icon('x', 16), '削除') : null))) : h('p.muted', {}, 'まだありません。')));
  }

  // ------------------------------------------------------------ 業務量
  function work() {
    const { hours, people } = workload(input());
    const series = [{ key: 'record', name: '申し送り・訪問の記録', cls: 's-record' }, { key: 'receive', name: '受け取り', cls: 's-receive' }, { key: 'health', name: '健康チェック', cls: 's-health' }];
    const rows = hours.map((x) => ({ ...x, label: `${x.hour}時台`, short: String(x.hour) }));
    const used = hours.filter((x) => x.record || x.receive || x.health);
    const staffRows = people.map((p) => [`${p.name}（${p.role}）`, `${p.record}件`, `${p.visit}件`, `${p.receive}件`, `${p.review}件`, p.record ? `${Math.round(p.seconds / 60)}分` : '—']);
    const heads = ['職員', '記録', 'うち訪問・通所', '受け取り', '健康チェックの確認', '記録にかけた時間'];
    const sheet = () => h('div.sheet', {}, h('h2', {}, `職員別・時間帯別の業務量　${monthLabel(ym)}`), h('p', {}, who()),
      canEdit ? h('table.sheet-table', {}, h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))), h('tbody', {}, staffRows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))) : null,
      h('h3', {}, '時間帯別の件数'), h('table.sheet-table', {}, h('thead', {}, h('tr', {}, ['時間帯', ...series.map((s) => s.name)].map((t) => h('th', {}, t)))), h('tbody', {}, used.map((x) => h('tr', {}, h('td', {}, `${x.hour}時台`), series.map((s) => h('td', {}, String(x[s.key]))))))),
      h('p.sheet-note', {}, 'このアプリに残った操作の件数です。介護業務全体の量や、職員の評価を示すものではありません。'));
    mount(pane, monthPick(printBtn(`業務量_${ym}`, sheet)),
      h('div.card', {}, h('h2', {}, '時間帯ごとの件数'), stackedBars(rows, series, { label: `${monthLabel(ym)}の時間帯ごとの件数`, every: 3 }),
        used.length ? h('details', {}, h('summary', {}, '表で見る'), dataTable(['時間帯', ...series.map((s) => s.name)], used.map((x) => [`${x.hour}時台`, ...series.map((s) => String(x[s.key]))]))) : null),
      h('div.card', {}, h('h2', {}, '職員ごとの件数'), canEdit ? dataTable(heads, staffRows) : h('p', {}, '職員ごとの件数は、管理者だけが見られます。'), h('p.muted', {}, 'このアプリに残った操作の件数です。介護業務全体の量や、職員の評価を示すものではありません。役割分担を話し合う材料に使ってください。')));
  }

  // ------------------------------------------------------------ 年1回の実績
  function annual() {
    const year = doc.annual?.year || String(Number(today().slice(0, 4)) - (Number(today().slice(5, 7)) < 4 ? 1 : 0));
    const a = { year, before: {}, after: {}, ...(doc.annual || {}) };
    const rows = compareAnnual(a.before, a.after);
    const heads = ['項目', '前', '今', '差', '変化'];
    const cells = rows.map((r) => [`${r.name}${r.tier === 1 ? '（加算Ⅰのみ）' : ''}`, v(r.before, r.unit), v(r.after, r.unit), r.diff === null ? '—' : `${r.diff > 0 ? '+' : ''}${r.diff}${r.unit}`, r.state || '—']);
    const sheet = () => h('div.sheet', {}, h('h2', {}, `生産性向上の取り組みに関する実績（転記用）　${a.year}年度`), h('p', {}, who()), h('table.sheet-table', {}, h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))), h('tbody', {}, cells.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))),
      h('p.sheet-note', {}, `国への報告は「電子申請・届出システム」で行います。この紙は書き写すための控えです。${RULES.draft}`));
    const field = (side, f) => h('input', { type: 'number', step: '0.1', min: 0, inputmode: 'decimal', disabled: !canEdit, 'data-side': side, 'data-key': f.key, 'aria-label': `${f.name}（${side === 'before' ? '前' : '今'}）`, value: a[side]?.[f.key] ?? '' });
    mount(pane, ruleNote(),
      h('div.card', {}, h('h2', {}, '年1回の実績データ'), h('p.muted', {}, '勤怠の記録や調査票の集計から、平均の数字を入れてください。小数第1位までです。個人の回答や氏名は入れないでください。'),
        h('label.field.inline', {}, h('span', {}, '年度'), h('input', { type: 'number', min: 2024, max: 2100, value: a.year, id: 'annual-year', disabled: !canEdit })),
        h('div.table-wrap', {}, h('table.records.static.annual', {}, h('thead', {}, h('tr', {}, ['項目', '前（導入前・前年度）', '今（この年度）', '差', '変化'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, ANNUAL_FIELDS.map((f, i) => h('tr', {}, h('td', {}, h('b', {}, f.name), h('small', {}, ` ${f.unit}${f.tier === 1 ? '・加算（Ⅰ）のみ' : ''}`)), h('td', {}, field('before', f)), h('td', {}, field('after', f)), h('td', {}, cells[i][3]), h('td', {}, cells[i][4])))))),
        h('div.row-actions', {}, canEdit ? h('button.btn.primary', { type: 'button', onclick: async () => {
          const next = { year: pane.querySelector('#annual-year').value || a.year, before: {}, after: {} };
          pane.querySelectorAll('[data-side]').forEach((el) => { if (el.value !== '' && Number.isFinite(Number(el.value))) next[el.dataset.side][el.dataset.key] = Math.round(Number(el.value) * 10) / 10; });
          if (await store((d) => ({ ...d, annual: next }), 'kasan_save', '実績を保存しました')) draw();
        } }, icon('check', 18), '保存') : null,
          h('button.btn.ghost', { type: 'button', onclick: () => printSheet(`実績_${a.year}年度`, sheet()) }, icon('print', 18), '印刷・PDF'),
          h('button.btn.ghost', { type: 'button', onclick: () => download(`jisseki_${a.year}.csv`, toCsv(heads, cells.map((r) => Object.fromEntries(heads.map((x, i) => [x, r[i]]))))) }, icon('download', 18), 'CSV'))),
      h('div.card', {}, h('h2', {}, '調査の決まり（現行の通知）'), h('ul.plain', {}, ['総業務時間・超過勤務時間：対象年度の10月（算定の初年度は算定開始月）', '年次有給休暇：10月を起点とした直近1年間', '利用者の満足度：WHO-5など、5名程度の利用者', '加算（Ⅰ）は、心理的負担（SRS-18）とモチベーションの調査も必要', 'タイムスタディは、審議報告（案）で報告を求めない方向'].map((t) => h('li', {}, t)))));
  }

  // ------------------------------------------------------------ 機器の説明資料
  function device() {
    const s = loadSettings();
    const d = doc.device || {};
    const stt = s.stt === 'gateway' ? '契約した外部の音声認識（ゲートウェイ経由）' : s.stt === 'manual' || s.strictLocal ? '使わない（文字入力・録音のみ）' : 'ブラウザの音声認識（提供元のサーバーを使う場合がある）';
    const ai = s.summarizer === 'gateway' ? '国内の医療LLM（ゲートウェイ経由。氏名は記号に置き換えて送る）' : '端末内のルール方式（学習型AIではない）';
    const rows = [
      ['製品名・版', `Kebbi Care スマホ・タブレット版　${APP_VERSION}（PoC）`],
      ['機器の種類', '文書作成補助ツール（申し送り・訪問記録の仕分けと要約の下書き）'],
      ['入力 → 保存 → 活用', '話す・押す → 利用者ごとに保存 → 次の職員の受け取り、介護ソフトへの書き出し、委員会の資料'],
      ['文字にする仕組み', stt], ['仕分け・要約の仕組み', ai],
      ['人の確認', '職員が原文と見比べて確定する。確定するまで保存しない。AIの案と確定した内容の両方を残す'],
      ['記録の残り方', '原文・AIの案・確定した内容・確定した人・受け取った人・操作の記録'],
      ['診断・判定', 'しない。脈拍などは参考値'],
      ['TAISコード', d.tais || '未登録'], ['問い合わせの一次窓口', d.contact || '未定'],
    ];
    const checks = [['human', '人間中心：最後は職員が判断し、確定している'], ['safety', '安全性：誤った要約に気づく手順を、職員が知っている'], ['fair', '公平性：利用者によって使い方に差が出ないか確かめた'], ['privacy', 'プライバシー保護：利用者・家族への説明と、送り先の確認をした'], ['security', 'セキュリティ：端末の画面ロックと紛失時の連絡先を決めた'], ['clear', '透明性：AIを使っていることを、利用者・家族に伝えている'], ['account', 'アカウンタビリティ：問い合わせと事故の担当者を決めた'], ['literacy', '教育・リテラシー：使い方と限界の研修をした']];
    const sheet = () => h('div.sheet', {}, h('h2', {}, '機器の説明資料（下書き）'), h('p', {}, who()), h('table.sheet-table', {}, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('th', {}, a), h('td', {}, b))))),
      h('h3', {}, 'AIの使い方の自己点検'), h('table.sheet-table', {}, h('tbody', {}, checks.map(([k, t]) => h('tr', {}, h('td', {}, d.checks?.[k] ? '済' : '未'), h('td', {}, t))))),
      h('p.sheet-note', {}, `自己点検は「AI事業者ガイドライン」の共通の指針を、施設向けに言い換えた控えです。公式のチェックリストの代わりにはなりません。${RULES.draft}`));
    mount(pane, h('p.rule-note', {}, icon('info', 18), h('span', {}, '審議報告（案）では、対象の機器に「文書作成補助ツール（AI等によるものを含む）」を加え、AIを使う場合は「AI事業者ガイドライン」を守ることが求められます。このアプリが対象になるかは、まだ決まっていません。')),
      h('div.card', {}, h('div.card-head', {}, h('h2', {}, '対象機器の説明資料（下書き）'), printBtn('機器の説明資料', sheet)), h('table.mini.wide', {}, h('tbody', {}, rows.map(([a, b]) => h('tr', {}, h('th', {}, a), h('td', {}, b)))))),
      h('div.card', {}, h('h2', {}, 'AIの使い方の自己点検'),
        checks.map(([k, t]) => h('label.check-row', {}, h('input', { type: 'checkbox', 'data-check': k, checked: !!d.checks?.[k], disabled: !canEdit }), h('span', {}, t))),
        h('div.grid-2.tight', {}, h('label.field', {}, h('span', {}, 'TAISコード（登録後に記入）'), h('input', { type: 'text', id: 'dev-tais', maxlength: 40, value: d.tais || '', disabled: !canEdit })), h('label.field', {}, h('span', {}, '問い合わせの一次窓口（1社）'), h('input', { type: 'text', id: 'dev-contact', maxlength: 120, value: d.contact || '', placeholder: '例：会社名・電話・受付時間', disabled: !canEdit }))),
        canEdit ? h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: async () => {
          const next = { tais: pane.querySelector('#dev-tais').value.trim(), contact: pane.querySelector('#dev-contact').value.trim(), checks: Object.fromEntries([...pane.querySelectorAll('[data-check]')].map((el) => [el.dataset.check, el.checked])) };
          if (await store((x) => ({ ...x, device: next }), 'kasan_save', '保存しました')) draw();
        } }, icon('check', 18), '保存')) : null));
  }

  function draw() {
    ({ month, committee, work, annual, device, money: () => mount(pane, moneyCard({ users: app.residentsHere().length })) })[current]();
  }
  mount(body, coverCard(), h('a.card.kz-topic', { href: '#/kaizen' }, icon('users', 24), h('div', {}, h('b', {}, '困りごと・話し合い'), h('small', {}, '困りごとを集め、小グループの話し合いから、結果のレポートまで')), icon('next', 20, 'chev')), tabs, pane);
  draw();
  drawTabs();
  guide('report_intro');
  tourDone('report');
  return () => talk?.stop();
}

/** 費用対効果の試算（導入案内のページからも使う）。 */
export function moneyCard(initial = {}) {
  const st = { users: 29, tier: 2, yen: 10, savedMinutes: 0, workDays: 30, wage: 1500, fee: '', ...initial };
  const out = h('div.money-out', { 'aria-live': 'polite' });
  const yen = (n) => `${n.toLocaleString('ja-JP')}円`;
  const draw = () => {
    const r = estimate(st);
    mount(out, h('div.kpis.three', {},
      h('div.kpi.card', {}, h('span', {}, '加算の収入（月）'), h('b', {}, yen(r.income)), h('small', {}, st.tier ? `${st.users}人 × ${RULES.units[st.tier]}単位 × ${st.yen}円` : '加算を取らない場合')),
      h('div.kpi.card', {}, h('span', {}, '短くなる記録の時間（月）'), h('b', {}, String(r.hours), h('small', {}, '時間')), h('small', {}, `人件費に直すと ${yen(r.labor)}`)),
      h('div.kpi.card', { class: r.net !== null && r.net < 0 ? 'warn' : '' }, h('span', {}, '加算の収入 − 利用料（月）'), h('b', {}, r.net === null ? '—' : yen(r.net)), h('small', {}, r.net === null ? '利用料を入れると計算します' : r.net >= 0 ? '加算の収入だけで利用料をまかなえます' : '加算の収入だけでは足りません'))));
  };
  const num = (key, label, opt = {}) => h('label.field', {}, h('span', {}, label), h('input', { type: 'number', min: 0, inputmode: 'decimal', value: st[key], ...opt, oninput: (e) => { st[key] = e.target.value; draw(); } }));
  draw();
  return h('div.card.money', {}, h('h2', {}, '導入の試算'), h('p.muted', {}, '数字は入力した条件での計算です。効果を約束するものではありません。訪問・通所などの新しい評価は単位数が示されていないため、計算に入れていません。加算（Ⅰ）には、見守り機器・インカムなど・記録の機器の3種類すべての導入と、成果の確認が必要です。'),
    h('div.money-in', {}, num('users', '利用者数（人）', { max: 500 }),
      h('label.field', {}, h('span', {}, '取る加算（現行の単位）'), h('select', { onchange: (e) => { st.tier = Number(e.target.value); draw(); } }, [[0, '取らない・対象外'], [2, '加算（Ⅱ）10単位／月'], [1, '加算（Ⅰ）100単位／月']].map(([k, l]) => h('option', { value: k, selected: st.tier === k }, l)))),
      num('yen', '1単位の単価（円・地域で変わります）', { step: '0.01', max: 12 }), num('savedMinutes', '1日に短くなる記録の時間（施設全体・分）', { max: 1440 }), num('workDays', '1か月の日数', { max: 31 }), num('wage', '1時間あたりの人件費（円）', { max: 10000 }), num('fee', '月の利用料（円・未定）', { placeholder: '見積もりが出たら入力' })),
    out);
}
