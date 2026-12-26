// 通所の記録。みんなでしたこと・食事と薬と口腔ケア・入浴を、まとめて入れて1人ずつの記録に分ける。
// 保存する形は、これまでの訪問・通所の記録と同じ（items と visit）。visit に内訳（day）を足す。
import { extractItems, itemsToSummary } from './summarizer.js';
import { CATEGORY_KEYS } from './categories.js';

export const MEALS = [['breakfast', '朝食'], ['lunch', '昼食'], ['snack', 'おやつ'], ['dinner', '夕食']];
export const GROUPS = [['training', '機能訓練'], ['activity', 'レクリエーション'], ['exercise', '体操'], ['music', '音楽・歌'], ['craft', '手工芸・作品づくり'], ['walk', '散歩・外出'], ['event', '行事']];
export const BATHS = [['single', '個浴'], ['group', '集団浴'], ['stretcher', '寝台浴'], ['lift', 'リフト浴'], ['shower', 'シャワー浴'], ['wipe', '清拭']];
export const PORTIONS = [10, 8, 5, 3, 0];
export const MEDICINE = [['taken', '飲んだ'], ['none', '薬なし'], ['missed', '飲めなかった']];
export const ORAL = [['done', 'した'], ['help', '手伝った'], ['skip', 'していない']];
const nameIn = (list, id) => (list.find(([k]) => k === id) || [])[1] || '';
export const mealName = (id) => nameIn(MEALS, id);
export const bathName = (id) => nameIn(BATHS, id);
export const groupName = (id) => nameIn(GROUPS, id);
const wari = (n) => (n === 10 ? '全量' : n === 0 ? '食べていない' : `${n}割`);

/** 区分ごとの文章を重ねる。同じ区分は「、」でつなぐ。 */
function merge(...lists) {
  const out = {};
  for (const items of lists) for (const k of CATEGORY_KEYS) if (String(items?.[k] || '').trim()) out[k] = [out[k], String(items[k]).trim()].filter(Boolean).join('、');
  return out;
}
const note = (text) => (String(text || '').trim() ? extractItems(String(text).trim()).items : {});

export const mealFilled = (r) => !!r && !!(r.main != null || r.side != null || r.water || r.medicine || r.oral || String(r.note || '').trim());
export function mealItems(meal, r) {
  const name = mealName(meal), food = [r.main != null ? `主食${wari(r.main)}` : '', r.side != null ? `副食${wari(r.side)}` : ''].filter(Boolean).join('・');
  return merge({
    meal_intake: [food ? `${name} ${food}` : '', r.water ? `水分${r.water}ml` : ''].filter(Boolean).join('、'),
    medication_status: r.medicine === 'taken' ? `${name}の薬を服用` : r.medicine === 'missed' ? `${name}の薬を飲めていない` : '',
    not_applicable: r.oral === 'done' ? '口腔ケア済み' : r.oral === 'help' ? '口腔ケア（介助）' : r.oral === 'skip' ? '口腔ケアはしていない' : '',
  }, note(r.note));
}
export const mealTasks = (r) => [r.main != null || r.side != null || r.water ? 'meal' : '', r.medicine === 'taken' || r.medicine === 'missed' ? 'medicine' : '', r.oral === 'done' || r.oral === 'help' ? 'oral' : ''].filter(Boolean);
export const groupItems = (kind, detail, r) => merge({ not_applicable: `${groupName(kind)}に参加${detail ? `（${detail}）` : ''}` }, note(r?.note));

/**
 * 入浴の前に、看護師の確認がいるか。理由の一覧を返す（空なら不要）。
 * 数字の決まりは施設のもの（rule）だけを使う。決めていない数字では判定しない。
 */
export function bathCautions(r, rule = {}, today = []) {
  const v = r.vital || {}, out = [...today];
  const n = (x) => (x === '' || x == null || !Number.isFinite(Number(x)) ? null : Number(x));
  if (n(v.temp) != null && rule.fever && n(v.temp) >= rule.fever) out.push(`体温 ${n(v.temp).toFixed(1)}度`);
  if (n(v.high) != null && rule.sysHigh && n(v.high) >= rule.sysHigh) out.push(`血圧 上${n(v.high)}`);
  if (n(v.high) != null && rule.sysLow && n(v.high) <= rule.sysLow) out.push(`血圧 上${n(v.high)}`);
  if (n(v.pulse) != null && rule.pulseHigh && n(v.pulse) >= rule.pulseHigh) out.push(`脈拍 ${n(v.pulse)}`);
  if (r.ask) out.push('職員が確認を希望');
  return [...new Set(out)];
}
export const BATH_STATE = [['done', 'できた'], ['stop', '中止'], ['rest', 'お休み']];
export function bathItems(bath, r, nurseName = '') {
  const v = r.vital || {};
  const vital = [v.temp ? `体温${Number(v.temp).toFixed(1)}度` : '', v.high && v.low ? `血圧${v.high}の${v.low}` : '', v.pulse ? `脈拍${v.pulse}` : ''].filter(Boolean).join('、');
  const done = r.state === 'done' ? `${bathName(bath)}を実施` : r.state === 'stop' ? '入浴は中止' : '入浴はお休み';
  return merge({ condition_change: vital, not_applicable: [done, r.nurse ? `看護師${nurseName ? `（${nurseName}）` : ''}が確認` : ''].filter(Boolean).join('、') }, note(r.note));
}
/** 食事・入浴などの1人分を、保存する記録にする。伝えることがなければ routine（申し送りの未受取に数えない）。 */
export function dayRecord({ id, site_id, staff_id, resident_id, at, start_at, end_at, items, tasks, day, text, stt = 'manual' }) {
  const summary = itemsToSummary(items);
  const minutes = Math.max(0, Math.floor(Date.parse(end_at) / 60000) - Math.floor(Date.parse(start_at) / 60000));
  return { id, type: 'handover', site_id, resident_id, staff_id, recorded_at: at, source_text: String(text || '').trim() || summary.replace(/\n/g, '。'), ai_summary: summary, confirmed_text: summary, items, ai_items: { ...items }, flags: {}, playbacks: [], answers: [], status: 'confirmed', engine: 'local-rules', stt, edited: false,
    visit: { service: 'day', tasks, start_at, end_at, minutes, day, routine: !String(text || '').trim() } };
}
