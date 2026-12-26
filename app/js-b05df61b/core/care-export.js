// 介護ソフトへの書き出し（CSV）。
// 各社の取込様式は公開情報だけでは確認できないため、特定ソフト名の「対応済み」はうたわない。
// 列の並び・見出し・利用者コード・文字コードを施設のソフトに合わせて保存できる方式にしている。
import { CATEGORIES } from './categories.js';
import { jstStamp } from './csv.js';
import { taskLabels, serviceLabel } from './visit.js';

export const RECORD_KINDS = [
  { id: 'handover', name: '申し送り' },
  { id: 'visit', name: '訪問・通所の記録' },
  { id: 'health', name: '健康チェック' },
  { id: 'vital', name: 'バイタル（参考値）' },
];

// 書き出せる項目。key は対応表の保存に使うため変えない。
export const FIELDS = [
  { key: 'record_id', name: '記録番号' },
  { key: 'office_code', name: '事業所番号' },
  { key: 'date', name: '日付' },
  { key: 'time', name: '時刻' },
  { key: 'resident_code', name: '利用者コード' },
  { key: 'resident_name', name: '利用者名' },
  { key: 'kind', name: '記録の種類' },
  { key: 'category', name: '区分' },
  { key: 'content', name: '内容' },
  { key: 'staff_code', name: '職員コード' },
  { key: 'staff_name', name: '記録者' },
  { key: 'service', name: 'サービスの種類' },
  { key: 'start', name: '開始時刻' },
  { key: 'end', name: '終了時刻' },
  { key: 'minutes', name: '提供時間（分）' },
  { key: 'tasks', name: '実施内容' },
  { key: 'pulse', name: '脈拍' },
  { key: 'systolic', name: '血圧（上）' },
  { key: 'diastolic', name: '血圧（下）' },
  { key: 'spo2', name: 'SpO2' },
  { key: 'source_text', name: '原文' },
];
const fieldName = (key) => FIELDS.find((f) => f.key === key)?.name || key;

export const PRESETS = [
  { id: 'progress', name: '経過記録の形（区分ごとに1行）', split: true, columns: ['date', 'time', 'resident_code', 'resident_name', 'kind', 'category', 'content', 'staff_code', 'staff_name'] },
  { id: 'single', name: '1件を1行にまとめる形', split: false, columns: ['record_id', 'date', 'time', 'resident_code', 'resident_name', 'kind', 'content', 'staff_name'] },
  { id: 'service', name: 'サービス提供の記録の形', split: false, columns: ['date', 'resident_code', 'resident_name', 'service', 'start', 'end', 'minutes', 'tasks', 'content', 'staff_name'] },
  { id: 'vital', name: 'バイタルの形', split: false, columns: ['date', 'time', 'resident_code', 'resident_name', 'pulse', 'systolic', 'diastolic', 'spo2'] },
];
export const presetOf = (id) => PRESETS.find((p) => p.id === id) || PRESETS[0];

export const DEFAULT_PROFILE = {
  name: '', preset: 'progress', split: true, columns: PRESETS[0].columns.map((key) => ({ key, name: fieldName(key) })),
  encoding: 'utf-8', office_code: '', residents: {}, staff: {},
};
/** 保存済みの対応表に、足りない設定を補う。 */
export function profileOf(saved) {
  const p = { ...DEFAULT_PROFILE, ...(saved || {}) };
  p.columns = (Array.isArray(p.columns) && p.columns.length ? p.columns : DEFAULT_PROFILE.columns)
    .filter((c) => FIELDS.some((f) => f.key === c.key)).map((c) => ({ key: c.key, name: String(c.name || fieldName(c.key)) }));
  return p;
}
export const presetColumns = (id) => presetOf(id).columns.map((key) => ({ key, name: fieldName(key) }));

const kindOf = (r) => (r.type === 'handover' ? (r.visit ? 'visit' : 'handover') : r.type);

/** 期間（日本時間の日付）と種類で、書き出す対象を選ぶ。 */
export function selectForExport({ records, vitals, residents }, { from, to, kinds, onlyNew = true, siteId }) {
  const within = (iso) => { const d = jstStamp(iso).slice(0, 10); return d && (!from || d >= from) && (!to || d <= to); };
  const people = residents && new Set(residents.filter(r => r.site_id === siteId).map(r => r.resident_id));
  const eligible = r => r.site_id === siteId && (!people || people.has(r.resident_id)) && !(onlyNew && r.exported);
  const recs = records.filter(r => eligible(r) && kinds.includes(kindOf(r)) && within(r.visit?.start_at || r.recorded_at));
  const vit = kinds.includes('vital') ? vitals.filter((v) => eligible(v) && within(v.measured_at)) : [];
  return { records: recs, vitals: vit };
}

const contentOf = (r) => r.type === 'health'
  ? (r.answers || []).map((a) => a.summary || `${a.question || a.id}：${a.answer}`).join('／')
  : String(r.confirmed_text || r.ai_summary || r.source_text || '').split('\n').filter(Boolean).join('／');

/** 記録 → 書き出す行（項目名は FIELDS の key）。 */
export function buildRows({ records, vitals }, profile, masters) {
  const rows = [];
  const person = r => masters.residents.find(x => x.resident_id === r.resident_id && x.site_id === r.site_id);
  const staff = (id) => masters.staff.find((s) => s.staff_id === id);
  const base = (iso, record, sid) => {
    const rid = record.resident_id;
    const stamp = jstStamp(iso);
    return { office_code: profile.office_code || '', date: stamp.slice(0, 10), time: stamp.slice(11, 16),
      resident_code: profile.residents?.[rid] || rid, resident_name: person(record)?.display_name || '',
      staff_code: sid ? profile.staff?.[sid] || sid : '', staff_name: sid ? staff(sid)?.display_name || '' : '' };
  };
  records.forEach((r) => {
    if (!person(r)) return;
    const v = r.visit;
    const row = { ...base(v?.start_at || r.recorded_at, r, r.staff_id || r.operator), record_id: r.id,
      kind: RECORD_KINDS.find((k) => k.id === kindOf(r))?.name || '', content: contentOf(r), source_text: r.source_text || '',
      service: v ? serviceLabel(v.service) : '', start: v ? jstStamp(v.start_at).slice(11, 16) : '', end: v ? jstStamp(v.end_at).slice(11, 16) : '',
      minutes: v?.minutes ?? '', tasks: v ? taskLabels(v.service, v.tasks).join('・') : '' };
    if (!profile.split) { rows.push(row); return; }
    if (r.type === 'health') {
      (r.answers || []).forEach((a) => rows.push({ ...row, category: a.question || a.id, content: a.answer || a.summary || '' }));
      return;
    }
    const items = CATEGORIES.filter((c) => r.items?.[c.key]);
    if (!items.length) rows.push({ ...row, category: '' });
    items.forEach((c) => rows.push({ ...row, category: c.short, content: r.items[c.key] }));
  });
  vitals.filter(person).forEach((v) => rows.push({ ...base(v.measured_at, v, ''), record_id: v.id, kind: 'バイタル（参考値）', category: 'バイタル',
    content: [`脈拍 ${v.pulse_bpm}`, v.systolic_bp ? `血圧 ${v.systolic_bp}/${v.diastolic_bp}` : '', v.spo2 ? `SpO2 ${v.spo2}` : ''].filter(Boolean).join('／') + '（参考値）',
    pulse: v.pulse_bpm, systolic: v.systolic_bp ?? '', diastolic: v.diastolic_bp ?? '', spo2: v.spo2 ?? '' }));
  return rows.sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

// 一部の行だけ出せない場合も、ファイルと書き出し済みの印がずれないよう保存前に止める。
export function exportProblem(target, rows, columns) {
  const keys = new Set(columns.map(c => c.key));
  if (!keys.has('resident_code') && !keys.has('resident_name')) return '利用者コードまたは利用者名の列を追加してください。';
  const written = new Set(rows.map(r => r.record_id));
  if ([...target.records, ...target.vitals].some(r => !written.has(r.id))) return '書き出せない記録があります。対象と利用者の所属、記録内容を確認してください。';
  if (target.records.length && !keys.has('content')) return '選んだ記録の本文を出力できません。「内容」の列を追加するか、記録の種類と形式を合わせてください。';
  const numbers = ['pulse', 'systolic', 'diastolic', 'spo2'];
  if (rows.some(r => r.kind === 'バイタル（参考値）'
    ? !keys.has('content') && !numbers.some(k => keys.has(k) && String(r[k] ?? '').trim())
    : !String(r.content ?? '').trim())) return '出力する内容が空の行があります。記録の種類と出力する列を確認してください。';
  return '';
}

// 表計算ソフトで開いた時に数式として動く書き出しを防ぐ（-3 や +5 のような数値はそのまま）。
const guard = (s) => (/^[=@\t]/.test(s) || /^[+-](?![\d.])/.test(s) ? `'${s}` : s);
const cell = (v) => {
  const s = guard(v == null ? '' : String(v));
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** CSVの本文（改行はCRLF、BOMなし）。 */
export function toCareCsv(rows, columns) {
  return [columns.map((c) => cell(c.name)).join(','), ...rows.map((r) => columns.map((c) => cell(r[c.key])).join(','))].join('\r\n') + '\r\n';
}

// ---- Shift_JIS（Windows-31J）。ブラウザに変換機能がないため、復号器から逆引き表を作る。
let sjis;
function sjisTable() {
  if (sjis) return sjis;
  const dec = new TextDecoder('shift_jis');
  sjis = new Map();
  const put = (bytes) => { const ch = dec.decode(new Uint8Array(bytes)); if (ch.length === 1 && ch !== '\ufffd' && !sjis.has(ch)) sjis.set(ch, bytes); };
  for (let b = 0; b < 0x80; b++) sjis.set(String.fromCharCode(b), [b]);
  for (let b = 0xa1; b <= 0xdf; b++) put([b]);
  for (let hi = 0x81; hi <= 0xfc; hi++) {
    if (hi >= 0xa0 && hi <= 0xdf) continue;
    for (let lo = 0x40; lo <= 0xfc; lo++) if (lo !== 0x7f) put([hi, lo]);
  }
  // よく使う記号のうち、文字コードの違いで表にないものを近い字に寄せる
  for (const [from, to] of [['〜', '～'], ['−', '－'], ['–', '－'], ['—', '―'], ['‖', '∥'], ['¥', '￥']]) if (!sjis.has(from) && sjis.has(to)) sjis.set(from, sjis.get(to));
  for (const [from, to] of [['₂', '2'], ['²', '2']]) if (!sjis.has(from)) sjis.set(from, sjis.get(to));
  return sjis;
}
/** 戻り値 { bytes, missing }。変換できない文字は「〓」にして missing に集める。 */
export function encodeShiftJis(text) {
  const table = sjisTable();
  const out = [];
  const missing = new Set();
  for (const ch of String(text).normalize('NFC')) {
    const bytes = table.get(ch);
    if (bytes) out.push(...bytes);
    else { missing.add(ch); out.push(...table.get('〓')); }
  }
  return { bytes: new Uint8Array(out), missing: [...missing] };
}
export function encodeCareCsv(text, encoding) {
  if (encoding === 'shift_jis') return encodeShiftJis(text);
  return { bytes: new TextEncoder().encode('\ufeff' + text), missing: [] };
}

/** 取り込み機能のない介護ソフト向け：1人分を貼り付け用の文章にする。 */
export function pasteText(record, masters) {
  const res = masters.residents.find((r) => r.resident_id === record.resident_id);
  const staff = masters.staff.find((s) => s.staff_id === (record.staff_id || record.operator));
  const v = record.visit;
  const head = `${jstStamp(v?.start_at || record.recorded_at).slice(0, 16)}　${res?.display_name || record.resident_id}　${RECORD_KINDS.find((k) => k.id === kindOf(record))?.name || ''}`;
  const lines = record.type === 'health' ? (record.answers || []).map((a) => a.summary) : String(record.confirmed_text || record.ai_summary || '').split('\n');
  return [head, v ? `${serviceLabel(v.service)}　${jstStamp(v.start_at).slice(11, 16)}〜${jstStamp(v.end_at).slice(11, 16)}（${v.minutes}分）　${taskLabels(v.service, v.tasks).join('・')}` : '', ...lines, staff ? `記録者：${staff.display_name}` : ''].filter(Boolean).join('\n');
}
