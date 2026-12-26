// 重要（必ず確かめる申し送り）と、要フォロー（健康チェックの確認と対応）。
import { h, mount, icon, toast, fmt, modal } from '../ui/dom.js';
import { app } from '../app.js';
import { updateReceipt, saveNotes, audit } from '../store.js';
import { CATEGORIES } from '../core/categories.js';
import { questionById } from '../core/questions.js';
import { DEFAULT_RULE } from '../core/important.js';
import { noteId, ruleOf, LIMITS } from '../core/notes.js';
import { guide, stop as stopGuide } from '../adapters/concierge.js';
import { face, threeTabs, importantList, importantIn, isReceived, followRecords, starButton, toggleStar } from './shared.js';

const label = (key) => (key === 'not_applicable' ? 'そのほか' : (CATEGORIES.find((c) => c.key === key)?.label || key).replace(/^[①-⑧]/, ''));
const saveError = (e) => toast(e?.message || '保存できませんでした。画面を開き直して確かめてください。', 'error');
const rangePick = (redraw) => h('label.range-pick', {}, '期間 ', h('select', { onchange: (e) => { app.receiveHours = Number(e.target.value); redraw(); } }, [[36, '直近36時間'], [96, 'お休み明け（4日）'], [240, '長いお休み明け（10日）']].map(([v, l]) => h('option', { value: v, selected: v === app.receiveHours }, l))));

// ---------------------------------------------------------------- 重要
export function importantView(main, quiet = false) {
  const me = app.session.staff_id;
  const redraw = () => importantView(main, true);
  const list = importantList(app.receiveHours);
  const todo = list.filter((r) => !isReceived(r)), done = list.filter((r) => isReceived(r));
  const receive = async (r, undo) => { try { await updateReceipt(r, me, undo ? null : 'app'); await app.refresh(); if (!main.isConnected) return; toast(undo ? '受け取りを取り消しました' : '受け取りました'); redraw(); } catch (e) { saveError(e); } };
  const card = (r) => {
    const res = app.resident(r.resident_id), got = isReceived(r), own = r.staff_id === me;
    return h('article.card.imp-card', { class: got ? 'done' : '' },
      h('header', {}, face(res, 52), h('div', {}, h('b', {}, res?.display_name || r.resident_id), h('small', {}, `${fmt.dt(r.recorded_at)}　${app.staffName(r.staff_id)}`))),
      importantIn(r).map((m) => h('div.imp-item', {}, h('div', {}, h('small', {}, `${label(m.key)}　${m.reason}`), h('p', {}, r.items[m.key])),
        starButton(true, label(m.key), async () => { try { await toggleStar(r, m.key, false); if (main.isConnected) redraw(); toast('重要の印を外しました'); } catch (e) { saveError(e); } }))),
      h('div.row-actions', {},
        own ? h('span.pill', {}, 'ご自身の記録') : got ? h('button.btn.ghost', { type: 'button', onclick: () => receive(r, true) }, icon('back', 18), '受け取りを取り消す') : h('button.btn.primary.big', { type: 'button', onclick: () => receive(r) }, icon('check', 22), '受け取りました'),
        h('a.btn.ghost', { href: `#/phone/receive/${r.resident_id}` }, '申し送りの全文')));
  };
  mount(main,
    threeTabs('important'),
    h('section.page-head.simple', {}, h('h1', {}, '重要な申し送り'), h('p', {}, '熱・便・薬・転倒・受診など、必ず確かめることだけを出しています。')),
    h('div.list-tools', {}, rangePick(redraw)),
    todo.length ? h('section', {}, h('h2.list-head', {}, `受け取っていない重要 ${todo.length}件`), todo.map(card)) : h('p.ok-note', {}, icon('check', 18), '受け取っていない重要はありません。'),
    done.length ? h('section', {}, h('h2.list-head', {}, `受け取った重要 ${done.length}件`), done.map(card)) : null,
    ruleCard(redraw));
  if (!quiet) guide('important_intro');
  return () => stopGuide();
}

/** 自動で☆を付ける決まり。施設で数字を決められる。 */
function ruleCard(redraw) {
  const site = app.session.site_id, r = ruleOf(app.data.notes, site), can = !!app.session.admin;
  const fever = h('select', { disabled: !can }, [37, 37.3, 37.5, 37.8, 38].map((v) => h('option', { value: v, selected: v === r.fever }, `${v.toFixed(1)}度以上`)));
  const stool = h('select', { disabled: !can }, [2, 3, 4, 5, 7].map((v) => h('option', { value: v, selected: v === r.stool }, `${v}日以上`)));
  const names = { sysHigh: '血圧（上）がこの数以上', sysLow: '血圧（上）がこの数以下', pulseHigh: '脈拍がこの数以上' };
  const limits = LIMITS.map((k) => h('input', { type: 'number', inputmode: 'numeric', min: 30, max: 250, disabled: !can, value: r[k] ?? '', placeholder: '決めない', 'data-key': k, 'aria-label': names[k] }));
  return h('details.card.rule-card', {}, h('summary', {}, '自動で「重要」になる決まり'),
    h('p', {}, '決まった言葉と数字だけで見つけます。AIの判断ではなく、緊急度を示すものでもありません。付け足しと取り消しは、申し送りの☆でできます。'),
    h('div.grid-2.tight', {}, h('label.field', {}, h('span', {}, '熱'), fever), h('label.field', {}, h('span', {}, '便が出ていない日数'), stool)),
    h('ul.plain', {}, ['薬の変更・中止・追加、飲み忘れ・飲めなかった時', '転倒・転落・ずり落ち・骨折・誤嚥・意識がない・けいれん・離設', '受診・入院・救急搬送'].map((t) => h('li', {}, t))),
    h('h3', {}, '入浴の前に、看護師へ確かめる数字'), h('p.muted', {}, '看護師・主治医と相談して、施設で決めてください。空のままなら、熱だけで判定します。'),
    h('div.grid-2.tight', {}, limits.map((x) => h('label.field', {}, h('span', {}, names[x.dataset.key]), x))),
    can ? h('button.btn.primary', { type: 'button', onclick: async () => { try { await saveNotes([{ id: noteId.rule(site), kind: 'rule', site_id: site, fever: Number(fever.value), stool: Number(stool.value), ...Object.fromEntries(limits.filter((x) => x.value !== '').map((x) => [x.dataset.key, Number(x.value)])), by: app.session.staff_id }]); await audit('important_rule', {}, app.session.staff_id); await app.refresh(); toast('決まりを保存しました'); redraw(); } catch (e) { saveError(e); } } }, icon('check', 18), 'この決まりにする')
      : h('p.muted', {}, `数字を変えられるのは管理者です。はじめの決まりは、熱${DEFAULT_RULE.fever}度以上・便${DEFAULT_RULE.stool}日以上です。`));
}

// ---------------------------------------------------------------- 要フォロー
export function followView(main, quiet = false) {
  const me = app.session.staff_id;
  const redraw = () => followView(main, true);
  const all = followRecords(7);
  const by = (state) => all.filter((x) => x.state === state);
  const save = async (r, act, text, message) => {
    try { await saveNotes([{ id: noteId.follow(r.id, me), kind: 'follow', site_id: r.site_id, rec: r.id, resident_id: r.resident_id, act, text, by: me }]); await audit(`follow_${act}`, { record_id: r.id }, me); await app.refresh(); if (!main.isConnected) return; toast(message); redraw(); } catch (e) { saveError(e); }
  };
  const respond = async (r) => {
    const area = h('textarea', { rows: 4, maxlength: 1000, 'aria-label': '対応したこと', placeholder: '例：看護師に伝え、体温を測り直した。36.6度。午後も様子を見る' });
    if (!await modal(`${app.resident(r.resident_id)?.display_name || ''}さんへの対応`, h('div', {}, h('p', {}, 'したことを書くと、全員の一覧で「対応済み」になります。'), area), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '対応済みにする', value: true, kind: 'primary' }])) return;
    const text = area.value.trim();
    if (!text) return toast('対応したことを書いてください。', 'error');
    save(r, 'done', text, '対応を記録しました');
  };
  const card = ({ record: r, state, note, seen }) => {
    const res = app.resident(r.resident_id);
    const others = seen.filter((n) => n.act === 'seen' && n.by !== me).map((n) => app.staffName(n.by));
    return h('article.card.follow-card', { class: state },
      h('header', {}, face(res, 52), h('div', {}, h('b', {}, res?.display_name || r.resident_id), h('small', {}, `健康チェック　${fmt.dt(r.recorded_at)}`)),
        h('span.pill', { class: state === 'open' ? 'warn' : 'ok' }, { open: '要フォロー', seen: '確認済み', done: '対応済み' }[state])),
      h('ul.follow-points', {}, (r.answers || []).filter((a) => a.follow).map((a) => h('li', {}, h('small', {}, questionById(a.id)?.theme || a.question || a.id), h('span', {}, a.answer || a.summary)))),
      state === 'done' ? h('div.follow-done', {}, h('b', {}, `対応：${app.staffName(note.by)}　${fmt.dt(note.at)}`), h('p', {}, note.text)) : null,
      state === 'seen' ? h('p.muted', {}, `${fmt.dt(note.at)} に確認しました`) : null,
      others.length ? h('p.muted', {}, `ほかに確認した人：${others.join('、')}`) : null,
      h('div.row-actions', {},
        state === 'open' ? h('button.btn.primary', { type: 'button', onclick: () => save(r, 'seen', '', '確認済みにしました') }, icon('check', 20), '確認しました') : null,
        state !== 'done' ? h('button.btn', { type: 'button', onclick: () => respond(r) }, icon('edit', 20), '対応を書く') : null,
        (state === 'seen' && note.id) || (state === 'done' && note.by === me && note.id) ? h('button.btn.ghost', { type: 'button', onclick: () => save(r, 'open', '', '要フォローに戻しました') }, icon('back', 18), '取り消す') : null,
        h('a.btn.ghost', { href: `#/resident/${r.resident_id}/health/${r.id}` }, '回答を見る')));
  };
  const part = (state, title, empty) => { const list = by(state); return list.length ? h('section', {}, h('h2.list-head', {}, `${title} ${list.length}件`), list.map(card)) : empty ? h('p.ok-note', {}, icon('check', 18), empty) : null; };
  mount(main,
    threeTabs('follow'),
    h('section.page-head.simple', {}, h('h1', {}, '要フォロー'), h('p', {}, '直近7日の健康チェックから、確かめてほしい回答だけを出しています。診断ではありません。')),
    part('open', 'まだ確認していない方', 'まだ確認していない方はいません。'),
    part('seen', '自分が確認した方'),
    part('done', '対応が済んだ方'));
  if (!quiet) guide('follow_intro');
  return () => stopGuide();
}
