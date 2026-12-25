// 申し送りの一覧表：利用者×区分を1枚で見渡し、印刷して朝の引き継ぎに使う。
import { h, mount, icon, fmt } from '../ui/dom.js';
import { app } from '../app.js';
import { taskLabels } from '../core/visit.js';
import { CATEGORIES } from '../core/categories.js';
import { jstStamp } from '../core/csv.js';
import { printSheet } from '../ui/print.js';
import { guide, stop as stopGuide } from '../adapters/concierge.js';
import { backLink } from './shared.js';

const FIRST = ['condition_change', 'medication_status', 'restless_behavior'];
export function boardView(main) {
  let hours = 24;
  let masked = false;
  const body = h('div');
  const cellText = (r, key) => {
    if (r.items?.[key]) return r.items[key];
    if (key !== 'not_applicable' || CATEGORIES.some(c => r.items?.[c.key])) return '';
    const tasks = r.visit && taskLabels(r.visit.service, r.visit.tasks).join('・');
    return tasks || r.confirmed_text || r.ai_summary || r.source_text || '内容を要確認';
  };
  function draw() {
    const recs = app.data.records.filter((r) => r.type === 'handover' && r.site_id === app.session.site_id && Date.now() - new Date(r.recorded_at) < hours * 3600e3);
    const follow = new Set(app.data.records.filter((r) => r.type === 'health' && r.site_id === app.session.site_id && r.follow && !r.review && Date.now() - new Date(r.recorded_at) < 7 * 86400e3).map((r) => r.resident_id));
    const rows = app.residentsHere().map((res) => {
      const mine = recs.filter((r) => r.resident_id === res.resident_id);
      const cells = CATEGORIES.map((c) => mine.map(r => cellText(r, c.key)).filter(Boolean).join('／'));
      return { res, cells, n: mine.length, rank: FIRST.filter((k) => mine.some((r) => r.items?.[k])).length, follow: follow.has(res.resident_id) };
    }).sort((a, b) => b.rank - a.rank || b.n - a.n);
    const sheet = h('div.sheet', {},
      h('h2', {}, `申し送り一覧　${jstStamp(new Date().toISOString()).slice(0, 16)}`), h('p', {}, `${app.site()?.name || ''}　直近${hours}時間　${recs.length}件`),
      h('table.sheet-table.board', {}, h('thead', {}, h('tr', {}, h('th', {}, '利用者'), CATEGORIES.map((c) => h('th', {}, c.short)))),
        h('tbody', {}, rows.map((x) => h('tr', {}, h('th', {}, masked ? x.res.resident_id : x.res.display_name, x.follow ? h('small.board-follow', {}, '健康チェック 未確認') : null),
          x.n ? x.cells.map((t) => h('td', {}, t || '')) : h('td.none', { colspan: '8' }, '記録なし'))))),
      h('p.sheet-note', {}, '体調・服薬・不穏の記録がある方を先に並べています。重症度や緊急性を判定する表ではありません。'));
    mount(body, h('div.toolbar', {},
      h('label', {}, '範囲 ', h('select', { onchange: (e) => { hours = +e.target.value; draw(); } }, [[12, '直近12時間'], [24, '直近24時間'], [72, '直近3日']].map(([v, l]) => h('option', { value: v, selected: v === hours }, l)))),
      h('label.check', {}, h('input', { type: 'checkbox', checked: masked, onchange: (e) => { masked = e.target.checked; draw(); } }), '氏名を番号にする'),
      h('button.btn.primary', { type: 'button', onclick: () => printSheet(`申し送り一覧_${jstStamp(new Date().toISOString()).slice(0, 10)}`, sheet, { landscape: true }) }, icon('print', 18), '印刷・PDF')),
    h('div.card', {}, h('div.table-wrap', {}, sheet)),
    recs[0] ? h('p.muted', {}, `最新の記録：${fmt.dt(recs[0].recorded_at)}`) : null);
  }
  mount(main, backLink('#/phone/receive', '受け取り'), h('section.page-head.simple', {}, h('h1', {}, '申し送りの一覧表'), h('p', {}, '全員分を1枚で見渡せます。印刷やPDFで、朝の引き継ぎに使えます。')), body);
  draw();
  guide('board_intro');
  return () => stopGuide();
}
