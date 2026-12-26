import { jstStamp } from './csv.js';
import { DEMO_RESIDENTS } from './demo.js';

export const metrics = [
  { id: 'pulse', name: '脈拍', unit: '回/分', color: '#b34246' },
  { id: 'oxygen', name: 'SpO₂', unit: '%', color: '#1768a0' },
  { id: 'pressure', name: '血圧', unit: 'mmHg', color: '#b35418' },
  { id: 'lactate', name: '乳酸値', unit: 'mmol/L', color: '#11746b' },
];

export const isExample = row => !!row.demo || ['demo', 'face-scan-demo'].includes(row.engine);
export const sourceName = row => isExample(row) ? 'デモ' : ({
  'life-scan-ez': 'Life Scan EZ', 'local-pos': '端末内 rPPG', qbit: '外部 rPPG', 'gateway-local-pos': '外部解析',
})[row.engine] || '保存記録';

export function residentVitals(rows, person) {
  return rows.filter(v => v.site_id === person.site_id && v.resident_id === person.resident_id &&
    v.measured_at && Number.isFinite(Date.parse(v.measured_at)))
    .sort((a, b) => Date.parse(a.measured_at) - Date.parse(b.measured_at));
}

// 初期データの脈拍に合わせた画面表示用の例。保存・バックアップ・CSVには書き込まない。
export function exampleVitals(rows, person) {
  const seed = DEMO_RESIDENTS.findIndex(r => r.resident_id === person.resident_id && r.site_id === person.site_id);
  if (seed < 0) return [];
  return residentVitals(rows, person).filter(r => r.engine === 'demo' && r.demo).map((r, i) => {
    const n = (i + seed) % 6;
    return { ...r, systolic_bp: [121, 126, 119, 124, 128, 123][n] + seed % 4,
      diastolic_bp: [76, 73, 70, 77, 75, 78][n] + seed % 3,
      spo2: [97, 98, 96, 97, 99, 98][n], lactate_mmol: [1.24, 1.12, 1.28, 1.21, 1.06, 1.16][n] };
  });
}

export function reading(row, id) {
  const pair = id === 'pressure';
  const values = pair ? [row.systolic_bp ?? row.systolic, row.diastolic_bp ?? row.diastolic] :
    [id === 'pulse' ? row.pulse_bpm : id === 'oxygen' ? row.spo2 ?? row.spo2_pct : row.lactate ?? row.lactate_mmol];
  if (!values.every(n => Number.isFinite(n) && (id === 'lactate' ? n >= 0 : n > 0))) return null;
  if (pair && values[0] <= values[1]) return null;
  if (id === 'oxygen' && values[0] > 100) return null;
  const metric = metrics.find(m => m.id === id);
  const unit = id === 'lactate' && row.lactate != null ? '単位記載なし' : metric.unit;
  const stamp = jstStamp(row.measured_at);
  const value = id === 'lactate' && values[0] === Number(values[0].toFixed(2)) ?
    values[0].toFixed(2) : values.join('/');
  return { values, value, stamp, unit, time: Date.parse(row.measured_at), source: sourceName(row) };
}

// カメラ計測で他項目の直近の取込値を消さない。欠損をゼロや前回値で埋めない。
export function vitalSeries(rows, id) {
  const points = rows.map(r => reading(r, id)).filter(Boolean);
  return points.filter(p => p.unit === points.at(-1).unit);
}

// 血圧の両系列は一つの値域・一つの時間軸を共有。表示は古い順。
export function scaleSeries(points) {
  if (!points.length) return null;
  const values = points.flatMap(p => p.values);
  const low = Math.min(...values), high = Math.max(...values);
  const span = high - low;
  const padding = Math.max(span * .16, high < 10 ? .05 : 1);
  const step = high < 10 ? .1 : span >= 30 ? 10 : span >= 10 ? 5 : 1;
  const min = Math.max(0, Math.floor((low - padding) / step) * step);
  const max = Math.ceil((high + padding) / step) * step;
  const start = points[0].time, elapsed = points.at(-1).time - start;
  const x = points.map(p => elapsed ? (p.time - start) / elapsed : .5);
  const lines = points[0].values.map((_, k) => points.map(p => (max - p.values[k]) / (max - min)));
  return { x, lines, min, max };
}
