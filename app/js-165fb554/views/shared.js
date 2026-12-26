import { h, icon } from '../ui/dom.js';
import { app } from '../app.js';
import { CATEGORIES } from '../core/categories.js';
import { importantOf } from '../core/important.js';
import { ruleOf, followState, noteId } from '../core/notes.js';
import { saveNotes } from '../store.js';

const mineOrHeard = (r, staffId) => r.staff_id === staffId || (r.playbacks || []).some((p) => p.staff_id === staffId);
/** 食事や口腔ケアの一括記録のように、伝えることがない記録。申し送りの未受取には数えない（経過・サービス記録・CSVには残る）。 */
export const isRoutine = (r) => !!r.visit?.routine && !importantIn(r).length;
/** 期間内の申し送りの全部。 */
export const handoversIn = (hours = 36) => app.data.records.filter((r) => r.type === 'handover' && r.site_id === app.session.site_id && Date.now() - new Date(r.recorded_at) < hours * 3600e3 && !isRoutine(r));
/** まだ自分が受け取っていない申し送り。通常は直近36時間、お休み明けは範囲を広げて見る。 */
export const unreadFor = (staffId, hours = 36) => handoversIn(hours).filter((r) => !mineOrHeard(r, staffId));

// ---------------------------------------------------------------- 重要
/** その記録の「重要」の項目。職員の☆を、自動の印より優先する。 */
export const importantIn = (r) => importantOf(r, app.data.notes?.marks.get(r.id), ruleOf(app.data.notes, app.session?.site_id));
/** 期間内で「重要」の項目がある申し送り。 */
export const importantList = (hours = 36) => app.data.records.filter((r) => r.type === 'handover' && r.site_id === app.session.site_id && Date.now() - new Date(r.recorded_at) < hours * 3600e3 && importantIn(r).length);
export const importantUnread = (staffId, hours = 36) => importantList(hours).filter((r) => !mineOrHeard(r, staffId));
export const isReceived = (r) => mineOrHeard(r, app.session.staff_id);
/** ☆を付ける・外す。自動の印がどうだったかも一緒に残す（あとで決まりや学習の見直しに使う）。 */
export function markNote(record, cat, on, auto = '') {
  return { id: noteId.mark(record.id, cat), kind: 'mark', site_id: record.site_id, rec: record.id, cat, on, auto, by: app.session.staff_id };
}

// ---------------------------------------------------------------- 要フォロー
/** 健康チェックで「要フォロー」の目印が付いた記録（直近days日）と、いまの状態。 */
export function followRecords(days = 7) {
  const since = Date.now() - days * 86400e3, me = app.session.staff_id;
  return app.data.records.filter((r) => r.type === 'health' && r.follow && r.site_id === app.session.site_id && new Date(r.recorded_at) > since).map((r) => ({ record: r, ...followState(r, app.data.notes, me) }));
}
/** まだ自分が確認していない、要フォローの利用者。 */
export const followList = (days = 7) => [...new Set(followRecords(days).filter((x) => x.state === 'open').map((x) => x.record.resident_id))];
/** ホームと受け取り画面の上に並べる3つ。 */
export function threeCounts() {
  const me = app.session.staff_id, hours = app.receiveHours;
  const all = handoversIn(hours), f = followRecords(7);
  const people = (state) => new Set(f.filter((x) => x.state === state).map((x) => x.record.resident_id)).size;
  return { all: all.length, unread: all.filter((r) => !mineOrHeard(r, me)).length, important: importantUnread(me, hours).length, importantAll: importantList(hours).length, follow: followList(7).length, seen: people('seen'), done: people('done'), hours, period: hours === 36 ? '36時間' : `${hours / 24}日間` };
}
/** 申し送り・重要・要フォローを行き来するボタン。 */
export function threeTabs(current) {
  const c = threeCounts();
  return h('nav.three-tabs', { 'aria-label': '確かめること' }, [['all', '#/phone/receive', '申し送り', c.unread], ['important', '#/important', '重要', c.important], ['follow', '#/follow', '要フォロー', c.follow]].map(([k, href, label, n]) =>
    h('a', { href, class: `${k}${k === current ? ' on' : ''}`, 'aria-current': k === current ? 'page' : null }, label, h('b', { 'aria-label': `${n}件` }, String(n)))));
}

export function face(res, size = 44) {
  return h('span.face', { style: { background: `hsl(${res?.hue ?? 160} 55% 86%)`, width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px` } }, res ? res.display_name.slice(0, 1) : '？');
}

/**
 * 8区分の表示（申し送り1件分）。record を渡すと、重要の項目を大きく上に出し、右に☆を付ける。
 * onStar(cat, on) … ☆を押した時。
 */
export function itemsGrid(items = {}, flags = {}, { record = null, onStar = null } = {}) {
  const shown = CATEGORIES.filter((c) => items[c.key]);
  if (!shown.length) return h('p.muted', {}, '項目なし');
  const imp = new Map((record ? importantIn(record) : []).map((x) => [x.key, x]));
  shown.sort((a, b) => imp.has(b.key) - imp.has(a.key));
  return h('div.items-grid', {}, shown.map((c) => {
    const m = imp.get(c.key), name = c.label.replace(/^[①-⑧]/, '');
    return h('div.item', { class: [m ? 'important' : '', flags[c.key] ? 'warn' : ''].filter(Boolean).join(' ') },
      h('span.item-label', {}, icon(c.icon, 16), name, m ? h('em', {}, m.reason) : null),
      h('span.item-text', {}, items[c.key]),
      record ? starButton(!!m, name, onStar && ((on) => onStar(c.key, on))) : null,
      flags[c.key] ? h('span.item-flag', {}, icon('info', 14), flags[c.key].join('／')) : null);
  }));
}
/** 重要の☆。押せない時は印だけを出す。 */
export function starButton(on, name, onToggle) {
  const star = h('span', { 'aria-hidden': 'true' }, on ? '★' : '☆');
  if (!onToggle) return on ? h('span.star.on', { role: 'img', 'aria-label': '重要' }, star) : null;
  return h('button.star', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), 'aria-label': `${name}を重要に${on ? 'しない' : 'する'}`, title: on ? '重要の印を外す' : '重要の印を付ける', onclick: (e) => { e.preventDefault(); onToggle(!on); } }, star);
}
/** 保存済みの申し送りの☆を切り替える。 */
export async function toggleStar(record, cat, on) {
  const { autoImportant } = await import('../core/important.js');
  await saveNotes([markNote(record, cat, on, autoImportant(record.items, ruleOf(app.data.notes, record.site_id))[cat] || '')]);
  await app.refresh();
}

export function sparkline(values, w = 160, hgt = 40, color = '#B8561A') {
  if (values.length < 2) return h('span.muted', {}, '—');
  const min = Math.min(...values) - 2;
  const max = Math.max(...values) + 2;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${hgt - ((v - min) / (max - min)) * hgt}`).join(' ');
  return h('span.spark', { html: `<svg viewBox="0 0 ${w} ${hgt}" width="${w}" height="${hgt}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg>` });
}

export const backLink = (href, label = '戻る') => h('a.back', { href }, icon('back', 18), label);
