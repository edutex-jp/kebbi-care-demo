import { h, icon } from '../ui/dom.js';
import { app } from '../app.js';
import { CATEGORIES } from '../core/categories.js';

/** まだ自分が受け取っていない申し送り。通常は直近36時間、お休み明けは範囲を広げて見る。 */
export function unreadFor(staffId, hours = 36) {
  return app.data.records.filter((r) => r.type === 'handover' && r.site_id === app.session.site_id && Date.now() - new Date(r.recorded_at) < hours * 3600e3 && r.staff_id !== staffId && !(r.playbacks || []).some((p) => p.staff_id === staffId));
}

/** 健康チェックで「要フォロー」の目印が付いた利用者（直近days日）。 */
export function followList(days = 7) {
  const since = Date.now() - days * 86400e3;
  const ids = new Set(app.data.records.filter((r) => r.type === 'health' && r.follow && r.site_id === app.session.site_id && new Date(r.recorded_at) > since).map((r) => r.resident_id));
  return [...ids];
}

export function face(res, size = 44) {
  return h('span.face', { style: { background: `hsl(${res?.hue ?? 160} 55% 86%)`, width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.42)}px` } }, res ? res.display_name.slice(0, 1) : '？');
}

/** 8区分の表示（申し送り1件分）。 */
export function itemsGrid(items = {}, flags = {}) {
  const shown = CATEGORIES.filter((c) => items[c.key]);
  if (!shown.length) return h('p.muted', {}, '項目なし');
  return h('div.items-grid', {}, shown.map((c) => h('div.item', { class: flags[c.key] ? 'warn' : '' },
    h('span.item-label', {}, icon(c.icon, 16), c.label.replace(/^[①-⑧]/, '')),
    h('span.item-text', {}, items[c.key]),
    flags[c.key] ? h('span.item-flag', {}, icon('info', 14), flags[c.key].join('／')) : null)));
}

export function sparkline(values, w = 160, hgt = 40, color = '#B8561A') {
  if (values.length < 2) return h('span.muted', {}, '—');
  const min = Math.min(...values) - 2;
  const max = Math.max(...values) + 2;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${hgt - ((v - min) / (max - min)) * hgt}`).join(' ');
  return h('span.spark', { html: `<svg viewBox="0 0 ${w} ${hgt}" width="${w}" height="${hgt}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg>` });
}

export const backLink = (href, label = '戻る') => h('a.back', { href }, icon('back', 18), label);
