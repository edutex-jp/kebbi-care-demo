import { jstStamp } from './csv.js';

// Life Scan EZ 1.0 のダウンロードファイルは UTF-8 のカンマ区切り .txt。
// 取得日は yyyyMMddHHmm（タイムゾーン情報なし）。日本国内の施設を想定。
const fields = ['データ取得日', '乳酸値', '心拍数', '血圧', '血中酸素飽和度'];
export const LIFE_SCAN_MAX_BYTES = 1024 * 1024;

function number(s) {
  if (!/^\d{1,3}(?:\.\d{1,6})?$/.test(s)) throw new Error('数値の形式が不正です');
  return Number(s);
}

function parseRow(cols) {
  const [date, lactate, pulse, pressure, oxygen] = cols;
  if (cols.length !== 5 || !/^20\d{10}$/.test(date)) throw new Error('列数または日時が不正です');
  const stamp = date.replace(/^(....)(..)(..)(..)(..)$/, '$1-$2-$3T$4:$5:00+09:00');
  const at = new Date(stamp);
  if (!Number.isFinite(+at) || jstStamp(at).replace(/\D/g, '').slice(0, 12) !== date) throw new Error('日時が不正です');
  const bpm = number(pulse);
  const parts = pressure.split('/');
  const [sys, dia] = parts.map(number);
  const spo2 = number(oxygen);
  // 形式検査のみ。臨床上の正常・異常の判定には使わない。
  if (parts.length !== 2 || sys <= dia || dia <= 0 || sys > 400 || bpm <= 0 || bpm > 300 || spo2 <= 0 || spo2 > 100) throw new Error('測定項目に無効な値があります');
  return { measured_at: at.toISOString(), pulse_bpm: bpm, systolic_bp: sys, diastolic_bp: dia,
    spo2, lactate: number(lactate), quality: null, level: '不明', engine: 'life-scan-ez' };
}

export function parseLifeScan(input) {
  if (typeof input !== 'string' || input.length > LIFE_SCAN_MAX_BYTES) throw new Error('ファイルのサイズが大きすぎます。');
  const lines = input.trim().split(/\r\n?|\n/).filter(line => line.trim());
  const split = line => line.split(',').map(s => s.trim());
  if (split(lines.shift() || '').join(',') !== fields.join(',')) throw new Error('Life Scan EZ で出力した life_scan_日付.txt を選んでください。');
  if (!lines.length || lines.length > 5000) throw new Error('測定結果は1〜5,000件のファイルを選んでください。');
  return lines.map((line, i) => {
    try { return parseRow(split(line)); }
    catch (e) { throw new Error((i + 2) + '行目を確認してください。' + e.message); }
  }).sort((a, b) => b.measured_at.localeCompare(a.measured_at));
}

export function lifeScanDetails(v) {
  return '血圧 ' + v.systolic_bp + '/' + v.diastolic_bp + ' mmHg　SpO₂ ' + v.spo2 + '%　乳酸値 ' + v.lactate + '（単位記載なし）';
}
