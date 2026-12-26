// 利用者・職員の台帳と、記録のひも付け。どちらのページからも、相手と記録へたどれるようにする。
import { h, mount, icon, toast, fmt } from '../ui/dom.js';
import { app } from '../app.js';
import { face, backLink } from './shared.js';
import { noteId } from '../core/notes.js';
import { saveNotes } from '../store.js';

export const PERM_LABEL = { write: '入力・訂正', fix: '内容の確定', raw: '閲覧・原文', play: 'Kebbi音声再生' };
const here = (r) => r.site_id === app.session.site_id && !!app.resident(r.resident_id);
const siteName = (id) => app.data.sites.find((s) => s.site_id === id)?.name || '';
const staffOf = (id) => app.data.staff.find((s) => s.staff_id === id);
const day = (v) => (v ? String(v).replaceAll('-', '/') : '');

/** 名簿の項目を、見出しと値で並べる。空の項目は出さない。 */
export const masterList = (rows) => h('dl.m-list', {}, rows.filter(([, v]) => v).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
export const staffLink = (id) => { const s = staffOf(id); return s ? h('a', { href: `#/staff/${id}` }, s.display_name) : h('span', {}, id || '—'); };
export const residentLink = (id) => { const r = app.resident(id); return r ? h('a', { href: `#/resident/${id}` }, r.display_name) : h('span', {}, id || '—'); };

/** 原文を見てよいか。自分が話したものは見られる。 */
export const seesRaw = (r) => app.can('raw') || r.staff_id === app.session?.staff_id;
export const rawText = (r) => (seesRaw(r) ? r.source_text || '—' : '原文を見られる役割ではありません');

// ---------------------------------------------------------------- 内容の確定（権限の表で「内容の確定」が不可の職員の記録）
export const fixOf = (r) => app.data.notes?.fixes?.get(r.id) || null;
export const needsFix = (r) => r.type === 'handover' && staffOf(r.staff_id)?.perm?.fix === false && !fixOf(r);
export const waitingFix = () => app.data.records.filter((r) => here(r) && needsFix(r));
/** 確定待ちの印と、確定するボタン。確定待ちでない記録では何も出さない。 */
export function fixBox(r, done) {
  const fixed = fixOf(r);
  if (fixed) return h('p.m-fixed', {}, icon('check', 16), `内容の確定：${app.staffName(fixed.by)}（${fmt.dt(fixed.at)}）`);
  if (!needsFix(r)) return null;
  if (!app.can('fix')) return h('p.m-fix', {}, h('span.pill.warn', {}, '確定待ち'), '確定担当の職員が、内容を確かめます。');
  return h('div.m-fix', {}, h('span.pill.warn', {}, '確定待ち'), h('span', {}, '原文と見比べて、合っていれば確定してください。'),
    h('button.btn.primary.small', { type: 'button', onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await saveNotes([{ id: noteId.fix(r.id), kind: 'fix', site_id: r.site_id, rec: r.id, by: app.session.staff_id }]); await app.refresh(); toast('内容を確定しました'); done?.(); }
      catch (x) { toast(x.message || '確定を保存できませんでした。', 'error'); }
    } }, icon('check', 18), '内容を確定する'));
}

// ---------------------------------------------------------------- 利用者のページに足す部品
export function residentMaster(res) {
  return h('section.card', {}, h('h2', {}, '名簿の情報'), masterList([
    ['利用者ID', res.resident_id], ['所属拠点', siteName(res.site_id)], ['お名前の読み', res.kana || res.speech_name], ['Kebbiが呼ぶ名前', res.kana ? res.speech_name : ''],
    ['呼び名', (res.aliases || []).join('、')], ['利用開始日', day(res.from)], ['利用終了日', day(res.to)], ['同じ名前・似た音の時', res.check]]),
  relatedStaff(res.resident_id));
}
function relatedStaff(rid) {
  const n = new Map();
  const add = (id, k) => { if (!id) return; const v = n.get(id) || { wrote: 0, got: 0, checked: 0 }; v[k]++; n.set(id, v); };
  for (const r of app.data.records) if (r.resident_id === rid && r.site_id === app.session.site_id) {
    if (r.type === 'handover') { add(r.staff_id, 'wrote'); (r.playbacks || []).forEach((p) => add(p.staff_id, 'got')); }
    else if (r.review) add(r.review.staff_id, 'checked');
  }
  const list = [...n].sort((a, b) => b[1].wrote + b[1].got - a[1].wrote - a[1].got);
  return list.length ? h('div.m-rel', {}, h('h3', {}, '関わっている職員'), h('div.m-chips', {}, list.map(([id, v]) => h('a.m-chip', { href: `#/staff/${id}` }, h('b', {}, app.staffName(id)), h('small', {}, [v.wrote ? `記録${v.wrote}` : '', v.got ? `受取${v.got}` : '', v.checked ? `確認${v.checked}` : ''].filter(Boolean).join('・')))))) : null;
}

// ---------------------------------------------------------------- 職員
const worksHere = (s) => s.site_id === app.session.site_id;
function workOf(id) {
  const recs = app.data.records.filter(here);
  const wrote = recs.filter((r) => r.type === 'handover' && r.staff_id === id), got = recs.filter((r) => (r.playbacks || []).some((p) => p.staff_id === id)), checked = recs.filter((r) => r.type === 'health' && r.review?.staff_id === id), helped = recs.filter((r) => r.type === 'health' && r.operator === id);
  return { wrote, got, checked, helped };
}
/** 管理DBの「職員」。 */
export function staffTab(body) {
  let q = '', role = '';
  const all = app.data.staff.filter((s) => worksHere(s) && s.active !== false);
  const roles = [...new Set(all.map((s) => s.duty || s.role).filter(Boolean))];
  const list = h('div.res-cards');
  const count = h('span.muted');
  const draw = () => {
    const rows = all.filter((s) => (!role || (s.duty || s.role) === role) && (!q || `${s.staff_id}${s.display_name}${s.role}`.includes(q)));
    count.textContent = `${rows.length}人`;
    mount(list, rows.map((s) => { const w = workOf(s.staff_id), last = w.wrote[0]; return h('a.card.res-card-mini', { href: `#/staff/${s.staff_id}` },
      h('header', {}, face(s, 56), h('div', {}, h('b', {}, s.display_name), h('small', {}, [s.staff_id, s.role].filter(Boolean).join('・'))), w.wrote.some(needsFix) ? h('span.pill.warn', {}, '確定待ちあり') : null),
      h('footer', {}, h('span', {}, `記録${w.wrote.length}　受取${w.got.length}`), h('span', {}, last ? `最後の記録：${fmt.ago(last.recorded_at)}` : '記録なし'), h('span.vt-link', {}, 'くわしく', icon('next', 15)))); }));
    if (!rows.length) mount(list, h('p.muted', {}, '当てはまる職員がいません。'));
  };
  mount(body, h('div.toolbar', {},
    roles.length > 1 ? h('select', { 'aria-label': '役割', onchange: (e) => { role = e.target.value; draw(); } }, h('option', { value: '' }, 'すべての役割'), roles.map((r) => h('option', { value: r }, r))) : null,
    h('label.search', {}, icon('search', 18), h('input', { type: 'search', placeholder: 'お名前・職員番号でさがす', oninput: (e) => { q = e.target.value.trim(); draw(); } })), count), list);
  draw();
}
/** 職員1人のページ：名簿の情報と、その職員が残した記録・受け取った記録・担当した利用者。 */
export function staffDetailView(main, id) {
  const s = staffOf(id);
  if (!s) return app.go('/admin/staff');
  let tab = 'wrote', limit = 30;
  const again = () => { if (main.isConnected) draw(); };
  const draw = () => {
    const w = workOf(id), week = (list) => list.filter((r) => Date.now() - new Date(r.recorded_at) < 7 * 86400e3).length;
    const people = new Map();
    w.wrote.forEach((r) => people.set(r.resident_id, (people.get(r.resident_id) || 0) + 1));
    const tabs = [['wrote', '申し送りの記録', w.wrote], ['got', '受け取った申し送り', w.got], ['health', '健康チェック', [...new Set([...w.helped, ...w.checked])].sort((a, b) => (a.recorded_at < b.recorded_at ? 1 : -1))]];
    const rows = tabs.find(([k]) => k === tab)[2];
    mount(main, backLink('#/admin/staff', '職員一覧'),
      h('section.res-head.card', {}, face(s, 72), h('div', {}, h('h1', {}, s.display_name), h('p', {}, `${s.role || '職員'}・職員ID ${s.staff_id}・${siteName(s.site_id)}`))),
      h('section.card', {}, h('h2', {}, '名簿の情報'),
        masterList([['職員ID', s.staff_id], ['職種', s.job || s.role], ['役割', s.duty], ['所属拠点', siteName(s.site_id)], ['勤務形態', s.work], ['利用開始日', day(s.from)], ['利用終了日', day(s.to)]]),
        s.perm ? h('div.m-rel', {}, h('h3', {}, 'できること（権限の表）'), h('ul.m-perm', {}, Object.entries(PERM_LABEL).map(([k, label]) => h('li', { class: s.perm[k] === false ? 'no' : 'yes' }, icon(s.perm[k] === false ? 'x' : 'check', 16), h('span', {}, `${label}：${s.perm[k] === false ? '不可' : '可'}`))))) : null,
        people.size ? h('div.m-rel', {}, h('h3', {}, '記録した利用者'), h('div.m-chips', {}, [...people].sort((a, b) => b[1] - a[1]).map(([rid, n]) => h('a.m-chip', { href: `#/resident/${rid}` }, h('b', {}, app.resident(rid)?.display_name || rid), h('small', {}, `${n}件`))))) : null),
      h('section.card', {}, h('h2', {}, 'この職員の記録'), h('p.muted', {}, `直近7日：記録${week(w.wrote)}件・受け取り${week(w.got)}件`),
        h('div.m-tabs', { role: 'group', 'aria-label': '表示する記録' }, tabs.map(([k, label, list]) => h('button', { type: 'button', class: k === tab ? 'on' : '', 'aria-pressed': String(k === tab), onclick: () => { tab = k; limit = 30; draw(); } }, `${label}（${list.length}）`))),
        rows.length ? h('ul.timeline.full', {}, rows.slice(0, limit).map((r) => h('li', {}, h('span.tl-dot', { class: r.type }), h('div', {},
          h('div.m-line', {}, h('b', {}, fmt.dt(r.recorded_at)), residentLink(r.resident_id), tab === 'got' ? h('small.muted', {}, `記録：${app.staffName(r.staff_id)}`) : null),
          r.type === 'handover'
            ? h('details', {}, h('summary', {}, (r.confirmed_text || r.ai_summary || '').split('\n').join('　')), h('p.muted', {}, `原文：${rawText(r)}`), h('p.muted', {}, `受取：${(r.playbacks || []).map((p) => `${app.staffName(p.staff_id)} ${fmt.dt(p.played_at)}`).join('、') || '記録なし'}`))
            : h('p.muted', {}, (r.answers || []).map((a) => `${a.id}：${a.answer}`).join('　')),
          tab === 'wrote' ? fixBox(r, again) : null)))) : h('p.muted', {}, 'まだありません。'),
        rows.length > limit ? h('button.btn.ghost', { type: 'button', onclick: () => { limit += 30; draw(); } }, '以前の記録を表示') : null));
  };
  draw();
}
