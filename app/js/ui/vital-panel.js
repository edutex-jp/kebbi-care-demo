import { h, mount, icon } from './dom.js';
import { exampleVitals, isExample, metrics, reading, residentVitals, scaleSeries, vitalSeries } from '../core/vital-series.js';

const lineBlue = '#2163a3';
function svg(tag, attrs, ...nodes) {
  const node = h(tag, { svg: true }, ...nodes);
  for (const [key, val] of Object.entries(attrs)) if (val != null) node.setAttribute(key, String(val));
  return node;
}
const glyphs = {
  pulse: 'M3 12h4l2-7 4 14 3-10 2 3h3',
  oxygen: 'M11 3v10M13 3v10M10 8C7 5 3 14 3 18c0 5 7 1 7-1V8M14 8c3-3 7 6 7 10 0 5-7 1-7-1V8',
  pressure: 'M4 18a9 9 0 1 1 16 0M12 13l4-5M10 15a2 2 0 1 0 4 0 2 2 0 1 0-4 0M4 18h16',
  lactate: 'M9 3h6M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M8 14h8',
};

function label(m, cardiac = false) {
  const title = cardiac && m.id === 'pulse' ? '心拍数' : m.name;
  return h('span.vt-label', {},
    svg('svg', { viewBox: '0 0 24 24', width: '20', height: '20', fill: 'none', stroke: 'currentColor',
      'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
      svg('path', { d: glyphs[m.id] })), title);
}

function number(p, empty = '記録なし') {
  if (!p) return h('span.vt-none', {}, empty);
  return h('span.vt-reading', {}, h('b', { class: p.value.length > 7 ? 'long' : '' }, p.value),
    h('small', {}, ' ' + p.unit));
}

function legend(detail = false) {
  return h('span.vt-legend', {}, h('span', {}, detail ? '上（収縮期）' : '上'), h('span', {}, detail ? '下（拡張期）' : '下'));
}

// １回分の結果。例示値は表示するだけで、保存に渡すオブジェクトは変更しない。
export function resultGrid(row, practice) {
  const example = { demo: true, systolic_bp: 120, diastolic_bp: 75, spo2: 98, lactate_mmol: 1.2 };
  return h('div.vital-grid.vt-result', {}, metrics.map(m => {
    const mock = practice && m.id !== 'pulse';
    const p = reading(mock ? example : row, m.id);
    return h('div.vital-tile', { style: '--tone: ' + m.color, 'data-metric': m.id },
      label(m, row.engine === 'life-scan-ez'), number(p, '未測定'),
      mock ? h('small.vt-sample', {}, '架空の表示例') : null);
  }));
}

const axisDate = (p, sameDay) => sameDay ? p.stamp.slice(11, 16) : p.stamp.slice(5, 10).replace('-', '/');
const shortDate = p => p.stamp.slice(5, 16).replace('-', '/');
const tick = v => String(Number(v.toFixed(v < 10 ? 2 : 1)));

function graph(points, color, selected, onSelect) {
  const detail = !!onSelect;
  const current = selected ?? points.length - 1;
  const s = scaleSeries(points);
  if (!s) return h('span.vt-blank', {}, '—');
  const width = detail ? 330 : 210, height = detail ? 144 : 64;
  const pad = detail ? 10 : 7;
  const x = i => pad + s.x[i] * (width - 2 * pad);
  const y = value => pad + value * (height - 2 * pad);
  // 円形のマーカーは可変幅のグラフに重ね、縦横比が変わっても丸く保つ。
  const markers = svg('svg', { class: 'vt-dots', 'aria-hidden': 'true' });
  const plot = svg('svg', { viewBox: '0 0 ' + width + ' ' + height, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  for (const v of [0, .5, 1]) {
    plot.append(svg('line', { x1: pad, x2: width - pad, y1: y(v), y2: y(v), stroke: '#dae4e2', 'stroke-dasharray': '3 4' }));
  }
  if (detail) plot.append(svg('line', { x1: x(current), x2: x(current), y1: pad, y2: height - pad, stroke: '#82948f' }));
  s.lines.forEach((series, k) => {
    const stroke = k ? lineBlue : color;
    const coords = series.map((v, i) => x(i) + ',' + y(v)).join(' ');
    if (!k && s.lines.length === 1) plot.append(svg('polygon', { points: x(0) + ',' + y(1) + ' ' + coords + ' ' +
      x(series.length - 1) + ',' + y(1), fill: color, opacity: '.075' }));
    plot.append(svg('polyline', { points: coords, fill: 'none', stroke, 'stroke-width': '2.4',
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': k ? '5 5' : null, 'vector-effect': 'non-scaling-stroke' }));
    const dots = series.length > 14 ? [current] : series.map((_, i) => i);
    for (const i of dots) markers.append(svg('circle', { cx: x(i) * 100 / width + '%', cy: y(series[i]) * 100 / height + '%',
      r: i === current ? (detail ? 5.5 : 4) : (detail ? 3.5 : 2.4),
      fill: i === current ? stroke : '#fff', stroke: i === current ? '#fff' : stroke, 'stroke-width': '1.6' }));
  });
  const a = points[0], b = points.at(-1);
  const sameDay = a.stamp.slice(0, 10) === b.stamp.slice(0, 10);
  const labels = h('span.vt-dates', {}, points.length === 1 ? '記録 1件' :
    [h('span', {}, axisDate(a, sameDay)), h('span', {}, axisDate(b, sameDay))]);
  if (detail) {
    plot.addEventListener('click', e => {
      const box = plot.getBoundingClientRect();
      const target = (e.clientX - box.left) * width / box.width;
      const nearest = s.x.reduce((best, _, i) => Math.abs(x(i) - target) < Math.abs(x(best) - target) ? i : best, 0);
      onSelect(nearest);
    });
  }
  const axis = detail && h('span.vt-axis', {}, [s.max, (s.min + s.max) / 2, s.min].map(v => h('span', {}, tick(v))));
  return h('span.vt-graph', { class: detail ? 'detail' : '' }, axis, h('span.vt-plot', {}, plot, markers), labels);
}

function dialog(parent, title, content) {
  const dlg = h('dialog.vt-dialog', { 'aria-label': title },
    h('div.vt-dialog-head', {}, h('strong', {}, title),
      h('button.btn.ghost.small', { type: 'button', onclick: () => dlg.close() }, icon('x', 16), '閉じる')),
    content);
  parent.append(dlg);
  dlg.addEventListener('close', () => dlg.remove(), { once: true });
  dlg.showModal();
  return dlg;
}

function explore(parent, person, metric, series, examples) {
  let index = series.length - 1;
  const valueBox = h('div.vt-detail-value', { 'aria-live': 'polite' });
  const chart = h('div');
  const previous = h('button.btn.ghost', { type: 'button', onclick: () => select(index - 1) }, icon('back', 16), '前の記録');
  const next = h('button.btn.ghost', { type: 'button', onclick: () => select(index + 1) }, '次の記録', icon('next', 16));
  const list = h('select', { 'aria-label': '測定日時を選ぶ', onchange: e => select(Number(e.target.value)) },
    series.map((p, i) => h('option', { value: String(i) }, p.stamp + '　' + p.value)).reverse());
  function select(i) {
    if (!series[i]) return;
    index = i;
    list.value = String(index);
    previous.disabled = index === 0;
    next.disabled = index === series.length - 1;
    const p = series[index];
    const first = Math.max(0, Math.min(index - 15, series.length - 30));
    mount(valueBox, h('span', {}, p.stamp + '（日本時間）'), number(p),
      h('span', {}, examples ? '架空の表示例' : p.source));
    mount(chart, graph(series.slice(first, first + 30), metric.color, index - first, j => select(first + j)));
  }
  select(index);
  const caption = metric.id === 'pressure' ? '血圧（上・下）' : metric.id === 'oxygen' ? '血中酸素飽和度（SpO₂）' :
    metric.id === 'pulse' ? '脈拍・心拍数' : metric.name;
  dialog(parent, person.display_name + 'さんの' + caption,
    h('div.vt-detail', { style: '--tone: ' + metric.color }, valueBox, metric.id === 'pressure' && legend(true), chart,
      h('div.vt-nav', {}, previous, next), list,
      h('p.muted', {}, 'グラフをタップして記録を選べます。' + (series.length > 30 ? '選んだ記録の前後を含む30件を表示します。' : ''))));
}

// 直近の記録は項目別。利用者と施設の両方を照合し、デモと保存値は別々に扱う。
export function vitalPanel(person, rows) {
  const saved = residentVitals(rows, person).filter(v => !isExample(v));
  const samples = exampleVitals(rows, person);
  let examples = !saved.length && !!samples.length;
  const grid = h('div.vital-grid.vt-trends');
  const message = h('p.vt-message', { 'aria-live': 'polite' });
  const choices = [false, true].map((value, i) => h('button', {
    type: 'button', onclick: () => { examples = value; draw(); },
  }, i ? '表示例' : '保存記録'));
  const footer = h('p.vt-note');
  const panel = h('section.card.vt-panel', {},
    h('div.vt-head', {}, h('h2', {}, 'バイタル推移'),
      samples.length > 0 && h('div.vt-toggle', { role: 'group', 'aria-label': '表示するデータ' }, choices)),
    message, grid, footer);
  function draw() {
    choices.forEach((b, i) => b.setAttribute('aria-pressed', String(i === Number(examples))));
    message.className = 'vt-message' + (examples ? ' sample' : '');
    message.textContent = examples ? '架空の表示例です。保存記録には含まれません。' :
      saved.length ? '各項目の最新値と直近の推移（最大7件）' : '保存された記録がありません。';
    const rows = examples ? samples : saved;
    footer.textContent = rows.length ? '項目を押すと日時別の記録を確認できます。表示は日本時間です。' :
      '健康チェックで脈拍を保存するか、Life Scanの測定結果を取り込むと表示されます。';
    mount(grid, metrics.map(m => {
      const points = vitalSeries(rows, m.id);
      const last = points.at(-1);
      return h('button.vital-tile', { type: 'button', 'data-metric': m.id, disabled: !last,
        style: '--tone: ' + m.color, 'aria-haspopup': 'dialog',
        onclick: () => explore(panel, person, m, points, examples) },
        h('span.vt-top', {}, label(m, last?.source === 'Life Scan EZ'), last && icon('next', 16)),
        number(last), m.id === 'pressure' && last && legend(),
        graph(points.slice(-7), m.color),
        last && h('span.vt-meta', {}, h('span', {}, shortDate(last)), h('span', {}, examples ? '表示例' : last.source)));
    }));
  }
  draw();
  return panel;
}

export function showVitalPanel(parent, person, rows) {
  return dialog(parent, person.display_name + 'さん', vitalPanel(person, rows));
}
