// 管理DB（Kebbi Care 4・GAS版）と互換のCSV入出力。
// 既存の管理DBアプリには一切書き込まず、「データ取込」で読める形式のファイルを作るだけ。
import { CATEGORY_KEYS } from './categories.js';
import { QUESTIONS } from './questions.js';

const q = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (headers, rows) => '﻿' + [headers.join(','), ...rows.map((r) => headers.map((h) => q(r[h])).join(','))].join('\r\n') + '\r\n';

/** ISO文字列 → 管理DBが読む "YYYY-MM-DD HH:mm:ss"（日本時間） */
export function jstStamp(iso) {
  const d = new Date(iso);
  if (!isFinite(d)) return '';
  const j = new Date(d.getTime() + 9 * 3600e3).toISOString();
  return `${j.slice(0, 10)} ${j.slice(11, 19)}`;
}

export const HANDOFF_HEADERS = ['record_id', 'record_type', 'site_id', 'resident_id', 'staff_id', 'recorded_at', 'source_text', 'ai_summary', 'confirmed_text', ...CATEGORY_KEYS, 'played_by', 'played_at'];

/** 申し送り：記録行＋受取（再生）履歴の行。 */
export function exportHandoffCsv(records) {
  const rows = [];
  records
    .filter((r) => r.type === 'handover')
    .forEach((r) => {
      const row = { record_id: r.id, record_type: 'handover', site_id: r.site_id, resident_id: r.resident_id, staff_id: r.staff_id, recorded_at: jstStamp(r.recorded_at), source_text: r.source_text, ai_summary: r.ai_summary, confirmed_text: r.confirmed_text };
      CATEGORY_KEYS.forEach((k) => (row[k] = (r.items || {})[k] || ''));
      rows.push(row);
      (r.playbacks || []).forEach((p) => rows.push({ record_id: r.id, record_type: 'playback', site_id: r.site_id, resident_id: r.resident_id, played_by: p.staff_id, played_at: jstStamp(p.played_at) }));
    });
  return toCsv(HANDOFF_HEADERS, rows);
}

export const HEALTH_HEADERS = ['record_id', 'site_id', 'resident_id', 'save_date_time', ...[1, 2, 3, 4].flatMap((n) => [`question_no${n}`, `user_answer${n}`, `user_answer_ai_summary${n}`])];

/** 健康チェック：Kebbiの health_check_answer_list.csv と同じ横持ち（1回4問）。 */
export function exportHealthCsv(records) {
  const rows = records
    .filter((r) => r.type === 'health' && (r.answers || []).length)
    .map((r) => {
      const row = { record_id: r.id, site_id: r.site_id, resident_id: r.resident_id, save_date_time: jstStamp(r.recorded_at) };
      r.answers.slice(0, 4).forEach((a, i) => {
        row[`question_no${i + 1}`] = a.id;
        row[`user_answer${i + 1}`] = a.answer;
        row[`user_answer_ai_summary${i + 1}`] = a.summary;
      });
      return row;
    });
  return toCsv(HEALTH_HEADERS, rows);
}

export function exportQuestionsCsv() {
  return toCsv(['question_id', 'question', 'prompt_beginning', 'prompt_end'], QUESTIONS.map((x) => ({ question_id: x.id, question: x.text.replace('{name}', '〇〇さん'), prompt_beginning: x.begin || '', prompt_end: '' })));
}

export const VITALS_HEADERS = ['vital_id', 'site_id', 'resident_id', 'measured_at', 'pulse_bpm', 'quality', 'engine', 'note', 'systolic_bp', 'diastolic_bp', 'spo2', 'lactate_raw', 'health_record_id'];
export function exportVitalsCsv(vitals) {
  return toCsv(VITALS_HEADERS, vitals.map((v) => ({ vital_id: v.id, site_id: v.site_id, resident_id: v.resident_id, measured_at: jstStamp(v.measured_at), pulse_bpm: v.pulse_bpm, quality: v.quality, engine: v.engine, note: v.demo ? 'デモ用データ（診断に使わない）' : '参考値（診断に使わない）', systolic_bp: v.systolic_bp ?? v.systolic, diastolic_bp: v.diastolic_bp ?? v.diastolic, spo2: v.spo2 ?? v.spo2_pct, lactate_raw: v.lactate ?? v.lactate_mmol, health_record_id: v.health_record_id })));
}

/** 簡易CSVパーサ（引用符対応）。 */
export function parseCsv(text) {
  const s = String(text).replace(/^﻿/, '');
  const rows = [];
  let row = [];
  let f = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') { f += '"'; i++; } else quoted = false;
      } else f += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(f); f = '';
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
    } else f += c;
  }
  row.push(f);
  if (row.some((v) => v !== '')) rows.push(row);
  const headers = (rows.shift() || []).map((h) => h.trim());
  return { headers, rows: rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? '']))) };
}

// JS の日付の繰り上げ（例 2月30日 → 3月2日）も、欠落・異常値として扱う。
function fromStamp(value) {
  const m = String(value || '').trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return '';
  const pad = n => n.padStart(2, '0');
  const stamp = `${m[1]}-${pad(m[2])}-${pad(m[3])} ${pad(m[4])}:${m[5]}:${m[6] || '00'}`;
  const date = new Date(stamp.replace(' ', 'T') + '+09:00');
  return jstStamp(date) === stamp ? date.toISOString() : '';
}

/** 同時に選んだファイル間では ID 集合を共有する。受取履歴は同じ記録の子として扱う。 */
export function importCsv(text, masters, siteId, seen = new Set()) {
  const { headers, rows } = parseCsv(text);
  const residentIds = new Set(masters.residents.filter(r => r.site_id === siteId).map(r => r.resident_id));
  const out = { records: [], playbacks: [], errors: [] };
  const wide = headers.some(h => /^question_no\d+$/.test(h));
  const byId = new Map();
  const receipts = [];
  rows.forEach((o, i) => {
    const line = i + 2;
    const fail = message => out.errors.push({ line, message });
    const rid = (o.resident_id || o.user_id || '').trim();
    if (o.site_id?.trim() && o.site_id.trim() !== siteId) return fail('選択中の施設と施設IDが異なります。');
    if (!residentIds.has(rid)) return fail(`この施設の利用者IDではありません：${rid || '空欄'}`);
    const playback = !wide && o.record_type === 'playback';
    const raw = wide ? o.save_date_time || o.checked_at : playback ? o.played_at : o.recorded_at;
    const at = fromStamp(raw);
    if (!at) return fail(`日時が正しくありません：${raw || '空欄'}`);
    const recordId = o.record_id?.trim();
    if (playback) {
      receipts.push({ line, rid, id: recordId, staff: o.played_by, at });
      return;
    }
    const id = recordId || `imp-${wide ? 'h-' : ''}${rid}-${raw}`;
    if (seen.has(id)) return fail(`記録IDが重複しています：${id}（上書きしていません）`);
    const r = { id, type: wide ? 'health' : 'handover', site_id: siteId, resident_id: rid, staff_id: '', recorded_at: at, items: {}, playbacks: [], source: 'csv' };
    if (wide) {
      r.answers = [1, 2, 3, 4].filter(n => o[`question_no${n}`] || o[`user_answer${n}`]).map(n => ({
        id: o[`question_no${n}`], answer: o[`user_answer${n}`], summary: o[`user_answer_ai_summary${n}`] || '',
      }));
      if (!r.answers.length) return fail('健康チェックの回答がありません。');
    } else {
      if (!headers.includes('source_text') && !headers.includes('ai_summary')) return fail('申し送りの原文・要約の列がありません。');
      CATEGORY_KEYS.forEach(k => { if (o[k]) r.items[k] = o[k]; });
      Object.assign(r, { staff_id: o.staff_id, source_text: o.source_text, ai_summary: o.ai_summary, confirmed_text: o.confirmed_text });
    }
    seen.add(id);
    byId.set(id, r);
    out.records.push(r);
  });
  for (const { line, rid, id, staff, at } of receipts) {
    const r = byId.get(id);
    if (!r || r.resident_id !== rid || !staff) {
      out.errors.push({ line, message: '受取履歴の記録ID・利用者ID・職員IDを照合できません。' });
      continue;
    }
    r.playbacks.push({ staff_id: staff, played_at: at, mode: 'csv' });
    out.playbacks.push({ record_id: id, staff_id: staff, played_at: at });
  }
  return out;
}
