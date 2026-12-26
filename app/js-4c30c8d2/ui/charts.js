// 業務量・修正率のグラフ。棒を押すと、その値を文字で読める。表でも確認できる。
import { h, mount } from './dom.js';

/** 積み上げ棒。series: [{ key, name, cls }]、rows: [{ label, ...値 }] */
export function stackedBars(rows, series, { unit = '件', label = '', every = 1, empty = '記録がありません。' } = {}) {
  const total = (r) => series.reduce((a, s) => a + (r[s.key] || 0), 0);
  const max = Math.max(...rows.map(total), 0);
  if (!max) return h('p.muted', {}, empty);
  const read = h('p.chart-read', { 'aria-live': 'polite' }, '棒を押すと、内訳を表示します。');
  const show = (r) => mount(read, h('b', {}, r.label), `　${series.map((s) => `${s.name} ${r[s.key] || 0}${unit}`).join('　')}`);
  return h('figure.bars-fig', {},
    h('div.legend.v2', {}, series.map((s) => h('span', { class: s.cls }, s.name))),
    h('div.vbars', { role: 'group', 'aria-label': label }, h('span.vbars-max', {}, `${max}${unit}`), rows.map((r, i) =>
      h('button.vbar', { type: 'button', 'aria-label': `${r.label}　${series.map((s) => `${s.name}${r[s.key] || 0}${unit}`).join('、')}`, onclick: () => show(r), onmouseenter: () => show(r), onfocus: () => show(r) },
        h('span.vbar-plot', {}, series.filter((s) => r[s.key]).map((s) => h('span', { class: s.cls, style: { height: `${(r[s.key] / max) * 100}%` } }))),
        h('small', {}, i % every ? '' : r.short ?? r.label)))),
    read);
}

/** 割合の推移（0〜100%）。記録がない期間は棒を出さず「—」と書く。 */
export function rateBars(rows, { label = '' } = {}) {
  if (!rows.some((r) => r.rate !== null)) return h('p.muted', {}, 'まだ集計できる記録がありません。');
  const top = Math.max(20, Math.ceil(Math.max(...rows.map((r) => r.rate || 0)) / 10) * 10);
  return h('figure.bars-fig', {},
    h('div.vbars.rate', { role: 'img', 'aria-label': `${label}：${rows.map((r) => `${r.label} ${r.rate === null ? '記録なし' : `${r.rate}%`}`).join('、')}` }, h('span.vbars-max', {}, `${top}%`), rows.map((r) =>
      h('div.vbar', {}, h('span.vbar-plot', {}, r.rate === null ? null : h('span.rate', { style: { height: `${(r.rate / top) * 100}%` } })),
        h('b', {}, r.rate === null ? '—' : `${r.rate}%`), h('small', {}, r.label), h('small.n', {}, r.total ? `${r.total}件` : '')))));
}
export const dataTable = (heads, rows) => h('div.table-wrap', {}, h('table.records.static', { class: heads.length > 4 ? 'fit' : '' }, h('thead', {}, h('tr', {}, heads.map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))));
