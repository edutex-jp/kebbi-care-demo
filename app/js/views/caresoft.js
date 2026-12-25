// 介護ソフトへの書き出し：二重入力をなくす。列・見出し・コードを施設のソフトに合わせて保存する。
import { h, mount, icon, toast, fmt, download, modal } from '../ui/dom.js';
import { app } from '../app.js';
import { getMeta, updateMeta, markExported, audit, uid } from '../store.js';
import { RECORD_KINDS, FIELDS, PRESETS, presetColumns, presetOf, profileOf, selectForExport, buildRows, exportProblem, toCareCsv, encodeCareCsv, pasteText } from '../core/care-export.js';
import { jstStamp } from '../core/csv.js';
import { copyText } from '../ui/print.js';
import { guide } from '../adapters/concierge.js';

const dayAgo = (n) => jstStamp(new Date(Date.now() - n * 864e5).toISOString()).slice(0, 10);
export async function caresoftView(body) {
  const site = app.session.site_id;
  const KEY = `caresoft:${site}`;
  const canEdit = !!app.session.admin;
  let profile = profileOf(await getMeta(KEY));
  const f = { from: dayAgo(1), to: dayAgo(0), kinds: ['handover', 'visit'], onlyNew: true };
  const top = h('div.block'), setup = h('div.block'), history = h('div.block');
  let exporting = false;
  const pick = () => selectForExport(app.data, { ...f, siteId: site });

  function drawTop() {
    const target = pick();
    const rows = buildRows(target, profile, app.data);
    const total = target.records.length + target.vitals.length;
    const problem = total ? exportProblem(target, rows, profile.columns) : '';
    mount(top, h('section.card', {}, h('h2', {}, '1　書き出す'),
      h('div.toolbar', {}, h('label', {}, 'いつから ', h('input.day', { type: 'date', value: f.from, onchange: (e) => { f.from = e.target.value; drawTop(); } })), h('label', {}, 'いつまで ', h('input.day', { type: 'date', value: f.to, onchange: (e) => { f.to = e.target.value; drawTop(); } }))),
      h('div.chips', { role: 'group', 'aria-label': '書き出す記録' }, RECORD_KINDS.map((k) => h('button.chip-btn', { type: 'button', class: f.kinds.includes(k.id) ? 'on' : '', 'aria-pressed': String(f.kinds.includes(k.id)), onclick: () => { f.kinds = f.kinds.includes(k.id) ? f.kinds.filter((x) => x !== k.id) : [...f.kinds, k.id]; drawTop(); } }, k.name))),
      h('label.check-row', {}, h('input', { type: 'checkbox', checked: f.onlyNew, onchange: (e) => { f.onlyNew = e.target.checked; drawTop(); } }), h('span', {}, 'まだ書き出していない記録だけ（二重の取り込みを防ぎます）')),
      h('p.muted', {}, '訪問・通所はサービス開始日、バイタルは測定日、そのほかは記録日で絞り込みます。'),
      problem ? h('p.err', { role: 'alert' }, problem) : null,
      f.from && f.to && f.from > f.to ? h('p.err', {}, '期間の始まりと終わりが逆になっています。') : null,
      h('p', {}, h('b', {}, `${total}件`), `（${rows.length}行）`, profile.name ? `　書き出し先：${profile.name}` : ''),
      rows.length ? h('div.table-wrap', {}, h('table.records.static', {}, h('thead', {}, h('tr', {}, profile.columns.map((c) => h('th', { scope: 'col' }, c.name)))), h('tbody', {}, rows.slice(0, 5).map((r) => h('tr', {}, profile.columns.map((c) => h('td.clip', {}, String(r[c.key] ?? '')))))))) : h('p.muted', {}, '書き出す記録がありません。期間か種類を変えてください。'),
      rows.length > 5 ? h('p.muted', {}, `先頭の5行を表示しています（全${rows.length}行）。`) : null,
      h('div.row-actions', {}, h('button.btn.primary', { type: 'button', disabled: !!problem || !rows.length, onclick: async e => {
        if (exporting) return;
        exporting = true;
        const btn = e.currentTarget;
        btn.disabled = true;
        try { await save(target, rows); }
        finally { exporting = false; btn.disabled = false; }
      } }, icon('download', 18), 'CSVを保存'),
        target.records.length ? h('button.btn.ghost', { type: 'button', onclick: () => paste(target.records) }, icon('copy', 18), '1件ずつ貼り付ける') : null)));
  }
  async function save(target, rows) {
    const { bytes, missing } = encodeCareCsv(toCareCsv(rows, profile.columns), profile.encoding);
    if (missing.length && !await modal('この文字コードにない文字があります', h('p', {}, `「${missing.slice(0, 20).join('」「')}」は「〓」に置き換わります。UTF-8に変えると、そのまま書き出せます。`), [{ label: 'やめる', value: false }, { label: '置き換えて保存', value: true, kind: 'primary' }])) return;
    download(`kebbi-care_${f.from || 'all'}_${f.to || 'all'}.csv`, new Blob([bytes], { type: `text/csv;charset=${profile.encoding}` }));
    try {
      await markExported(target.records.map(r => r.id), uid('EX'), app.session.staff_id, target.vitals.map(v => v.id));
      await app.refresh();
    } catch { toast('CSVの出力後に書き出し済みの印を更新できませんでした。再読込して確認してください。', 'error'); return; }
    toast(`${rows.length}行を書き出しました`);
    drawTop(); drawHistory();
  }
  function paste(records) {
    const wrap = h('div.paste-list', {}, h('p.muted', {}, '取り込みの機能がない介護ソフトには、1件ずつコピーして貼り付けられます。'), records.slice(0, 60).map((r) => {
      const text = pasteText(r, app.data);
      return h('div.paste-item', {}, h('pre', {}, text), h('button.btn.ghost.small', { type: 'button', onclick: async (e) => { const b = e.currentTarget; if (await copyText(text)) b.lastChild.textContent = 'コピー済み'; else toast('コピーできませんでした。文章を長押しして選んでください。', 'error'); } }, icon('copy', 16), 'コピー'));
    }), records.length > 60 ? h('p.muted', {}, '先頭の60件です。期間を短くしてください。') : null);
    modal('1件ずつ貼り付ける', wrap, [{ label: '貼り付けた分を書き出し済みにする', value: 'mark' }, { label: '閉じる', value: null, kind: 'primary' }]).then(async (x) => {
      if (x !== 'mark') return;
      const ok = await modal('書き出し済みにしますか？', h('p', {}, `表示していた${Math.min(60, records.length)}件に印を付けます。`), [{ label: 'やめる', value: false }, { label: '印を付ける', value: true, kind: 'primary' }]);
      if (!ok) return;
      try { await markExported(records.slice(0, 60).map((r) => r.id), uid('EX'), app.session.staff_id); await app.refresh(); drawTop(); drawHistory(); }
      catch { toast('印を付けられませんでした。', 'error'); }
    });
  }

  function drawSetup() {
    const p = structuredClone(profile);
    const box = h('div');
    const redraw = () => {
      const rest = FIELDS.filter((x) => !p.columns.some((c) => c.key === x.key));
      mount(box, h('ol.col-list', {}, p.columns.map((c, i) => h('li', {}, h('span', {}, FIELDS.find((x) => x.key === c.key).name), h('input', { type: 'text', value: c.name, maxlength: 60, disabled: !canEdit, 'aria-label': `${i + 1}列目の見出し`, oninput: (e) => { c.name = e.target.value; } }),
        canEdit ? h('span.col-btns', {}, h('button.icon-btn', { type: 'button', disabled: i === 0, 'aria-label': `${c.name}を前へ`, onclick: () => { p.columns.splice(i - 1, 0, p.columns.splice(i, 1)[0]); redraw(); } }, icon('up', 16)), h('button.icon-btn', { type: 'button', disabled: i === p.columns.length - 1, 'aria-label': `${c.name}を後ろへ`, onclick: () => { p.columns.splice(i + 1, 0, p.columns.splice(i, 1)[0]); redraw(); } }, icon('down', 16)), h('button.icon-btn', { type: 'button', disabled: p.columns.length === 1, 'aria-label': `${c.name}を外す`, onclick: () => { p.columns.splice(i, 1); redraw(); } }, icon('x', 16))) : null))),
      canEdit && rest.length ? h('select', { 'aria-label': '列を足す', onchange: (e) => { const x = FIELDS.find((y) => y.key === e.target.value); if (x) { p.columns.push({ key: x.key, name: x.name }); redraw(); } } }, h('option', { value: '' }, '＋ 列を足す'), rest.map((x) => h('option', { value: x.key }, x.name))) : null);
    };
    redraw();
    const codes = (kind, people, idKey) => h('details', {}, h('summary', {}, `${kind}コードの対応表（空欄はこのアプリの番号のまま）`), h('div.code-grid', {}, people.map((x) => h('label', {}, h('span', {}, `${x.display_name}（${x[idKey]}）`), h('input', { type: 'text', maxlength: 40, disabled: !canEdit, value: p[kind === '利用者' ? 'residents' : 'staff'][x[idKey]] || '', oninput: (e) => { p[kind === '利用者' ? 'residents' : 'staff'][x[idKey]] = e.target.value.trim(); } })))));
    mount(setup, h('section.card', {}, h('h2', {}, '2　介護ソフトに合わせる'),
      h('p.muted', {}, '取り込みの様式は介護ソフトごとに違い、多くは公開されていません。お使いのソフトの説明書か、サポート窓口で「CSV取り込みの列」を確かめて、下で合わせてください。特定のソフトへの対応を保証するものではありません。'),
      h('div.grid-2.tight', {}, h('label.field', {}, h('span', {}, '介護ソフトの名前（覚え書き）'), h('input', { type: 'text', value: p.name, maxlength: 60, disabled: !canEdit, placeholder: '例：介護ソフトA', oninput: (e) => { p.name = e.target.value; } })),
        h('label.field', {}, h('span', {}, '事業所番号（デモでは入れないでください）'), h('input', { type: 'text', value: p.office_code, maxlength: 20, disabled: !canEdit, oninput: (e) => { p.office_code = e.target.value.trim(); } })),
        h('label.field', {}, h('span', {}, '形'), h('select', { disabled: !canEdit, onchange: (e) => { p.preset = e.target.value; p.split = presetOf(p.preset).split; p.columns = presetColumns(p.preset); redraw(); } }, PRESETS.map((x) => h('option', { value: x.id, selected: p.preset === x.id }, x.name)))),
        h('label.field', {}, h('span', {}, '文字コード'), h('select', { disabled: !canEdit, onchange: (e) => { p.encoding = e.target.value; } }, [['utf-8', 'UTF-8（新しいソフト・Excel）'], ['shift_jis', 'Shift_JIS（古くからあるソフト）']].map(([k, l]) => h('option', { value: k, selected: p.encoding === k }, l))))),
      h('h3', {}, '列の並びと見出し'), box,
      codes('利用者', app.residentsHere(), 'resident_id'), codes('職員', app.data.staff.filter((s) => s.site_id === site), 'staff_id'),
      canEdit ? h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: async () => {
        try { profile = profileOf(await updateMeta(KEY, () => p)); await audit('caresoft_setup', { name: p.name, columns: p.columns.length }, app.session.staff_id); toast('設定を保存しました'); drawTop(); drawSetup(); }
        catch { toast('保存できませんでした。', 'error'); }
      } }, icon('check', 18), '設定を保存')) : h('p.muted', {}, '設定の変更は管理者だけができます。')),
    h('section.card', {}, h('h2', {}, '自動でつなぐまでの段階'), h('ol.plain', {}, h('li', {}, h('b', {}, 'CSVで渡す（今ここ）'), '　書き出して、介護ソフトの取り込み画面で読み込みます。'), h('li', {}, h('b', {}, 'APIでつなぐ'), '　介護ソフトの会社との契約が必要です。ゲートウェイの口（/v1/records）を用意しています。'), h('li', {}, h('b', {}, '国の仕組みに渡す'), '　LIFE・ケアプランデータ連携は、介護ソフトを通して送る前提です。利用者コード・日時・区分をそろえて残しています。'))));
  }
  function drawHistory() {
    const batches = new Map();
    for (const [rows, key] of [[app.data.records, 'ids'], [app.data.vitals, 'vitalIds']]) {
      for (const r of rows) {
        if (r.site_id !== site || !r.exported || !app.resident(r.resident_id)) continue;
        const b = batches.get(r.exported.batch) || { ...r.exported, ids: [], vitalIds: [] };
        b[key].push(r.id);
        batches.set(r.exported.batch, b);
      }
    }
    const list = [...batches.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 10);
    mount(history, h('section.card', {}, h('h2', {}, '書き出しの履歴'), list.length ? h('ul.doc-list', {}, list.map((b) => h('li', {}, h('div', {}, h('b', {}, fmt.dt(b.at)), h('small', {}, `${b.ids.length + b.vitalIds.length}件・${app.staffName(b.staff_id)}`)),
      h('button.btn.ghost.small', { type: 'button', onclick: async () => { try { await markExported(b.ids, '', app.session.staff_id, b.vitalIds, b.batch); await app.refresh(); toast('書き出し済みの印を外しました'); drawTop(); drawHistory(); } catch { toast('取り消せませんでした。', 'error'); } } }, icon('back', 16), '印を外す')))) : h('p.muted', {}, 'まだありません。')));
  }
  mount(body, top, setup, history);
  drawTop(); drawSetup(); drawHistory();
  guide('caresoft_intro');
}
