// 記録に付け足す小さな書き込み。元の記録（record）の形やCSVの列は変えずに、別に持つ。
//  mark    重要の印（☆）      { rec, cat, on, auto, by }     … 記録×区分に1つ。後から付けた方が有効
//  follow  フォローの確認・対応  { rec, resident_id, act: 'seen'|'done'|'open', text, by }  … 記録×職員に1つ
//  alias   利用者の呼び名      { resident_id, names, by }
//  rule    重要の決まり        { fever, stool, by }           … 拠点に1つ
//  fix     内容の確定         { rec, by }                  … 確定できない役割の職員の記録を、確定担当が確かめた
//  topic   改善のテーマ        { title, kind, stage, plan, … by }
//  voice   テーマへの意見・話し合いの記録・結果  { topic, step, group, text, by }
import { DEFAULT_RULE } from './important.js';

export const NOTE_KINDS = ['mark', 'follow', 'alias', 'rule', 'topic', 'voice', 'fix'];
const text = (v, max) => v == null || (typeof v === 'string' && v.length <= max);
const idOk = (v) => typeof v === 'string' && /^[\w:.\-]{3,120}$/.test(v);

// 入浴の前に看護師へ確かめる数字。決めるのは施設。空のままなら判定しない
export const LIMITS = ['sysHigh', 'sysLow', 'pulseHigh'];
export const noteId = {
  mark: (rec, cat) => `MK:${rec}:${cat}`,
  follow: (rec, staff) => `FW:${rec}:${staff}`,
  alias: (resident) => `AL:${resident}`,
  rule: (site) => `RL:${site}`,
  fix: (rec) => `FX:${rec}`,
};
/** 保存・同期してよい書き込みか。だめな時は理由を返す。 */
export function checkNote(d, { site, staffHere, resident } = {}) {
  if (!d || typeof d !== 'object' || !idOk(d.id) || !NOTE_KINDS.includes(d.kind) || !Number.isFinite(Date.parse(d.at))) return '形式が違います';
  if (site && d.site_id !== site) return '拠点が違います';
  if (staffHere && !staffHere(d.by)) return '書いた職員が名簿にありません';
  switch (d.kind) {
    case 'mark': return d.id === noteId.mark(d.rec, d.cat) && typeof d.on === 'boolean' && text(d.auto, 80) ? '' : '形式が違います';
    case 'follow': return d.id === noteId.follow(d.rec, d.by) && ['seen', 'done', 'open'].includes(d.act) && text(d.text, 1000) && (!resident || resident(d.resident_id)) ? '' : '形式が違います';
    case 'alias': return d.id === noteId.alias(d.resident_id) && Array.isArray(d.names) && d.names.length <= 10 && d.names.every((n) => typeof n === 'string' && n.length <= 20) && (!resident || resident(d.resident_id)) ? '' : '呼び名は20文字まで、10個までです';
    case 'rule': return Number(d.fever) >= 36.5 && Number(d.fever) <= 40 && Number.isInteger(d.stool) && d.stool >= 1 && d.stool <= 14 && LIMITS.every((k) => d[k] == null || (Number(d[k]) >= 30 && Number(d[k]) <= 250)) ? '' : '決まりの数字を確かめてください';
    case 'topic': return text(d.title, 200) && d.title && Object.values(d).every((v) => typeof v !== 'string' || v.length <= 4000) ? '' : '題名を入れてください';
    case 'fix': return idOk(d.rec) && d.id === noteId.fix(d.rec) ? '' : '形式が違います';
    case 'voice': return idOk(d.topic) && text(d.text, 6000) && d.text ? '' : '内容を入れてください';
    default: return '形式が違います';
  }
}

/** 画面で使いやすい形にまとめる。 */
export function indexNotes(list = []) {
  const out = { marks: new Map(), follows: new Map(), aliases: new Map(), rule: new Map(), topics: [], voices: new Map(), fixes: new Map() };
  const push = (map, key, v) => map.set(key, [...(map.get(key) || []), v]);
  for (const n of [...list].sort((a, b) => (a.at < b.at ? -1 : 1))) {
    if (n.gone) continue;
    if (n.kind === 'mark') { if (!out.marks.has(n.rec)) out.marks.set(n.rec, new Map()); out.marks.get(n.rec).set(n.cat, n); }
    else if (n.kind === 'follow') push(out.follows, n.rec, n);
    else if (n.kind === 'alias') out.aliases.set(n.resident_id, n);
    else if (n.kind === 'fix') out.fixes.set(n.rec, n);
    else if (n.kind === 'rule') out.rule.set(n.site_id, n);
    else if (n.kind === 'topic') out.topics.push(n);
    else if (n.kind === 'voice') push(out.voices, n.topic, n);
  }
  out.topics.reverse();
  return out;
}
export const ruleOf = (notes, site) => { const r = notes?.rule?.get(site); return r ? { fever: Number(r.fever), stool: Number(r.stool), ...Object.fromEntries(LIMITS.filter((k) => r[k] != null).map((k) => [k, Number(r[k])])) } : DEFAULT_RULE; };

/**
 * 要フォローの記録の状態。
 *  open … まだ　　seen … 自分が確認した　　done … だれかが対応を書いた（全員の一覧から減る）
 */
export function followState(record, notes, me) {
  const list = notes?.follows?.get(record.id) || [];
  const done = [...list].reverse().find((n) => n.act === 'done') || null;
  if (done) return { state: 'done', note: done, seen: list.filter((n) => n.act !== 'open') };
  // これまでの「確認済みにする」：メモがあれば対応済み、なければ確認した職員だけ確認済み
  if (record.review?.memo) return { state: 'done', note: { by: record.review.staff_id, at: record.review.at, text: record.review.memo }, seen: list };
  const mine = list.find((n) => n.by === me);
  const seen = list.filter((n) => n.act === 'seen');
  if (mine?.act === 'seen' || (!mine && record.review?.staff_id === me)) return { state: 'seen', note: mine || { by: me, at: record.review.at, text: '' }, seen };
  return { state: 'open', note: null, seen };
}
