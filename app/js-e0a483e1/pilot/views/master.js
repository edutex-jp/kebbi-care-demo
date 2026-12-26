// マスター情報：Googleドライブの「マスタ登録シート」の中身（利用者・職員・権限・呼び方・共通設定）を見て、使う名簿を選ぶ。
import { h, mount, icon, toast, fmt } from '../../ui/dom.js';
import { app } from '../../app.js';
import { api, deviceToken } from '../api.js';
import { adminGate, errorLine } from '../ui.js';
import { adminOpen, closeSession } from '../session.js';
import { refreshMasters, syncNow, syncState } from '../sync.js';
import { features } from '../features.js';
import { residentLink, staffLink, PERM_LABEL } from '../../views/people.js';

const day = (v) => (v ? String(v).replaceAll('-', '/') : '');
const yes = (v) => h('span.m-ox', { class: v === false ? 'no' : 'yes' }, v === false ? '不可' : '可');
export async function masterView(body) {
  if (!adminOpen()) return adminGate(body, 'マスター情報');
  let m, tab = 'resident', q = '';
  const alive = () => body.isConnected;
  async function load(reload = false) {
    mount(body, h('div.card.thinking', {}, h('div.spinner'), h('p', {}, 'ドライブの名簿を読んでいます…')));
    try { if (reload) { await api('/v1/admin/reload', { method: 'POST', json: {}, timeout: 60000 }); await refreshMasters(); await app.refresh(); } m = await api('/v1/admin/master', { timeout: 60000 }); }
    catch (e) { if (!alive()) return; if (e.code === 'elevate') return adminGate(body, 'マスター情報'); mount(body, h('div.card', {}, h('p.err', {}, e.message), h('button.btn', { type: 'button', onclick: () => load() }, 'もう一度読む'))); return; }
    if (alive()) draw();
  }
  const table = (heads, rows, empty = '登録がありません。') => (rows.length ? h('div.table-wrap', {}, h('table.records.static.m-table', {}, h('thead', {}, h('tr', {}, heads.map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows.map((r) => h('tr', { class: r.off ? 'm-off' : '' }, r.cells.map((c) => h('td', {}, c || '')))))))
    : h('p.muted', {}, empty));
  const hit = (...v) => !q || v.join(' ').includes(q);
  const tables = {
    resident: ['利用者', () => m.residents.length, () => table(['利用者ID', '画面表示名', '読み', 'Kebbiが読む名前', '呼び名', '利用期間', '同じ名前・似た音の時', '同意の照合日', '備考'], m.residents.filter((r) => hit(r.resident_id, r.display_name, r.kana, r.speech_name, ...(r.aliases || []))).map((r) => ({ off: r.active === false, cells: [r.resident_id, residentLink(r.resident_id), r.kana, r.speech_name, (r.aliases || []).join('、'), `${day(r.from)}〜${day(r.to)}`, r.check, r.consent_on ? day(r.consent_on) : r.consent === false ? h('span.pill.warn', {}, '未照合') : '', r.memo] })))],
    staff: ['職員', () => m.staff.length, () => table(['職員ID', '表示名', '職種', '役割', '勤務形態', '利用期間', '扱える範囲', '前回勤務日以降の表示', '連絡方法', '代行者'], m.staff.filter((s) => hit(s.staff_id, s.display_name, s.role)).map((s) => ({ off: s.active === false, cells: [s.staff_id, staffLink(s.staff_id), s.job || (s.duty ? '' : s.role), s.duty, s.work, `${day(s.from)}〜${day(s.to)}`, s.all_sites ? h('span.pill.ok', {}, '全拠点') : s.range, s.recent, s.contact, s.deputy ? staffLink(s.deputy) : ''] })))],
    role: ['権限', () => m.roles.length, () => h('div', {}, h('p', {}, '役割ごとに「可・不可」を決めた表です。入力・確定・原文の閲覧・読み上げは、この表のとおりにアプリの操作へ反映します。'), table(['役割', '対象', ...Object.values(PERM_LABEL), '使っている職員', '備考'], m.roles.map((r) => ({ cells: [r.name, r.range, ...Object.keys(PERM_LABEL).map((k) => yes(r.perm[k])), `${m.staff.filter((s) => s.duty === r.name).length}人`, r.note] })), '権限の表がありません。全員が、すべての操作を使えます。'))],
    term: ['呼び方・用語', () => m.terms.length, () => table(['種類', '読み方', '通常モード', 'やさしいモード', '条件・注意'], m.terms.filter((t) => hit(t.kind, t.reading, t.normal, t.easy)).map((t) => ({ cells: [t.kind, t.reading, h('b', {}, t.normal), t.easy, t.note] })), '呼称・用語の表がありません。')],
    common: ['共通設定', () => m.common.length, () => table(['区分', '項目', '決めたこと', '備考'], m.common.map((c) => ({ cells: [c.group, c.item, c.value || h('span.pill.warn', {}, '未記入'), c.note] })), '共通設定の表がありません。')],
  };
  function draw() {
    const box = h('div');
    const show = () => mount(box, tables[tab][2]());
    mount(body,
      h('section.card', {}, h('div.card-head', {}, h('h2', {}, icon('db', 24), 'いま使っている名簿'), h('div.row-actions', {}, h('button.btn.ghost.small', { type: 'button', onclick: () => load(true) }, icon('sync', 18), features.trial ? '読み直す' : 'ドライブから読み直す'), h('button.btn.small', { type: 'button', onclick: drawBooks }, icon('upload', 18), '名簿を入れる・切り替える'))),
        h('p', {}, h('b', {}, m.book?.name || '練習用の名簿'), `　${m.site.name || ''}　利用者${m.residents.length}人・職員${m.staff.length}人`, m.used ? h('small.muted', {}, `　${fmt.date(m.used.at)} に切り替え`) : null),
        m.book?.url ? h('a.btn.ghost.small', { href: m.book.url, target: '_blank', rel: 'noopener noreferrer' }, icon('next', 18), 'ドライブで表を開く') : null,
        m.others.length ? h('p.muted', {}, `同じ表にある、ほかの拠点：${m.others.map((x) => `${x.name}（利用者${x.residents}・職員${x.staff}）`).join('、')}`) : null,
        m.warnings.length ? h('details.k-warns', {}, h('summary', {}, icon('info', 18), `確かめてほしい所が${m.warnings.length}つあります`), h('ul', {}, m.warnings.map((w) => h('li', {}, w)))) : null),
      h('section.card', {},
        h('div.m-tabs', { role: 'group', 'aria-label': '表示する表' }, Object.entries(tables).map(([k, [label, n]]) => h('button', { type: 'button', class: k === tab ? 'on' : '', 'aria-pressed': String(k === tab), onclick: () => { tab = k; draw(); } }, `${label}（${n()}）`))),
        ['resident', 'staff', 'term'].includes(tab) ? h('label.k-search', {}, icon('search', 18), h('input', { type: 'search', value: q, placeholder: 'さがす', 'aria-label': 'さがす', oninput: (e) => { q = e.target.value.trim(); show(); } })) : null,
        box, h('p.muted', {}, 'お名前を押すと、その方の記録がひも付いたページを開きます。直す時は、ドライブの表を直してから「読み直す」を押してください。')));
    show();
  }

  // ---------------------------------------------------------------- 名簿を入れる・切り替える
  function drawBooks() {
    const out = h('div', { 'aria-live': 'polite' }), err = errorLine();
    const busy = (t) => mount(out, h('p', {}, h('span.k-spin'), t));
    const look = async (id) => { err.textContent = ''; busy('表の中を確かめています…'); try { preview(out, await api('/v1/admin/book-check', { method: 'POST', json: { id }, timeout: 90000 }), err); } catch (e) { mount(out); err.textContent = e.message; } };
    const file = h('input', { type: 'file', accept: '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', onchange: async (e) => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      err.textContent = ''; busy(features.trial ? 'シートを読んでいます…' : 'ドライブの「01_名簿」に入れています…');
      try { const r = await api(`/v1/admin/book-upload?name=${encodeURIComponent(f.name)}`, { method: 'PUT', body: f, headers: { 'content-type': 'application/octet-stream' }, timeout: 90000 }); await look(r.id); } catch (x) { mount(out); err.textContent = x.message; }
    } });
    mount(body, h('section.card', {}, h('div.card-head', {}, h('h2', {}, '名簿を入れる・切り替える'), h('button.btn.ghost.small', { type: 'button', onclick: draw }, icon('back', 18), '戻る')),
      h('p', {}, '「マスタ登録シート」（利用者・職員・権限・呼称の表）を、そのまま使えます。先に中身を確かめ、最後の「切り替える」を押すまでは、いまの名簿のままです。'),
      features.trial ? h('div.k-note', {}, icon('shield', 22), h('div', {}, h('b', {}, 'この端末の中だけで読みます'), h('p', {}, 'シートも、試しに入れた記録も、外へは送りません。'))) : null,
      h('div', {},
        m.books.length ? h('ul.k-roster', {}, m.books.map((b) => h('li', {}, h('div.k-who', {}, h('b', {}, b.name), h('small', {}, `${features.trial ? 'この端末の中' : b.excel ? 'Excel' : 'スプレッドシート'}・${fmt.date(b.modified)} 更新`)), b.current ? h('span.pill.ok', {}, features.trying ? '使っています（確認用）' : '使っています') : null, h('div.k-row-btns', {}, b.current && !(features.trying && !features.trial) ? null : h('button.btn.small', { type: 'button', onclick: () => look(b.id) }, b.current ? '実証を始める' : '中を確かめる'))))) : null,
        h('div.row-actions', {}, h('label.btn.ghost', {}, icon('upload', 18), 'この端末のExcelを入れる', file))), err, out));
  }
  function preview(out, b, err) {
    const useful = b.sites.filter((s) => s.staff), site = h('select', { 'aria-label': 'この端末で使う拠点' }, useful.map((s) => h('option', { value: s.id, selected: s.id === [...useful].sort((x, y) => y.residents - x.residents)[0]?.id }, `${s.name}（利用者${s.residents}人・職員${s.staff}人）`)));
    const PROMISE = {
      try: ['この名簿を、開発と確認に使ってよいと、施設から聞いている', '実際の方の体調や出来事は入れず、作り話で試す'],
      real: ['施設との契約（覚書）があり、この名簿を実証で使ってよい', `ご本人・ご家族の同意を、同意確認台帳で確かめた${b.noConsent ? `（照合日が空の方が${b.noConsent}人います）` : ''}`],
    };
    // 「実証を始める」から来た時だけ、はじめから実証を選ぶ
    let use = m.books.find((x) => x.current)?.id === b.id && !features.trial ? 'real' : 'try', checks = [];
    const promises = h('div');
    const ask = () => { checks = PROMISE[use].map((t) => { const i = h('input', { type: 'checkbox', onchange: ready }); return [i, h('label.check-row', {}, i, h('span', {}, t))]; }); mount(promises, checks.map((c) => c[1])); ready(); };
    const ready = () => { go.disabled = !useful.length || !checks.every((c) => c[0].checked); go.lastChild.textContent = use === 'real' ? 'この名簿で実証を始める' : features.trial ? 'このシートで試す' : 'この名簿で使用感を試す'; };
    const kinds = features.trial ? null : h('fieldset.m-use', {}, h('legend', {}, 'どちらで使いますか？'), [['try', '使用感を確かめる', '記録と録音は「確認用」として別に残り、実証の記録とは混ざりません。'], ['real', '実証を始める', '実際の利用者の記録を残します。契約と同意がそろってから選んでください。']].map(([v, t, d]) => h('label', {}, h('input', { type: 'radio', name: 'use', value: v, checked: v === use, onchange: () => { use = v; ask(); } }), h('span', {}, h('b', {}, t), h('small', {}, d)))));
    const go = h('button.btn.primary.big', { type: 'button', disabled: true, onclick: async () => {
      go.disabled = true; err.textContent = '';
      try {
        // 送り終えていない記録があると、前の拠点の記録として届けられなくなる
        if (!await syncNow() || syncState.waiting) throw new Error('まだ送っていない記録があります。電波のある所で「保存ずみ」になってから切り替えてください。');
        const r = await api('/v1/admin/book-use', { method: 'POST', json: { id: b.id, site: site.value, use, agreed: true }, timeout: 90000 });
        deviceToken.set(r.device_token);
        await closeSession({ send: false });
        globalThis.dispatchEvent(new CustomEvent('kc-link'));
        toast(`名簿を切り替えました（${r.site.name}）。新しい名簿の番号で入ってください。`);
        app.go('/login');
      } catch (e) { err.textContent = e.message; go.disabled = false; }
    } }, icon('check', 22), h('span', {}, ''));
    const names = (list) => h('ul.m-names', {}, list.map((x) => h('li', { class: x.active ? '' : 'm-off' }, h('small', {}, x.id), ` ${x.name}`, b.sites.length > 1 ? h('small', {}, `　${x.site}`) : null)));
    mount(out, h('div.m-preview', {}, h('h3', {}, `「${b.name}」の中身`),
      h('p', {}, `利用者${b.residents.length}人・職員${b.staff.length}人・役割${b.roles}・呼び方と用語${b.terms}・共通設定${b.common}`),
      h('details', {}, h('summary', {}, '利用者を見る'), names(b.residents)), h('details', {}, h('summary', {}, '職員を見る'), names(b.staff)),
      b.warnings.length ? h('div.k-warns', {}, h('b', {}, '確かめてほしい所'), h('ul', {}, b.warnings.map((w) => h('li', {}, w)))) : null,
      useful.length ? h('label.field', {}, h('span', {}, 'この端末で使う拠点'), site) : h('p.err', {}, '利用中の職員がいる拠点がありません。職員マスターを確かめてください。'),
      kinds, promises, h('p.muted', {}, features.trial ? '切り替えると、いったんログアウトします。シートにある職員番号の4桁で入ってください。「練習用の名簿」に戻すこともできます。' : '切り替えると、この端末はいったんログアウトします。ほかの端末は、新しい登録番号で登録し直してください。前の名簿の記録は、ドライブに残ります。'), go));
    ask();
    out.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  await load();
}
