// 「重要」の印。必ず確かめてほしい申し送りを、決まった言葉と数字だけで見つける（AIには判断させない）。
// 緊急度や受診の要否は決めない。職員が☆で付けた印・外した印を、いつも優先する。
import { CATEGORIES } from './categories.js';

export const DEFAULT_RULE = { fever: 37.5, stool: 3 };
const KANJI = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const num = (s) => KANJI[s] || Number(s);
const N = '(\\d{1,2}|[一二三四五六七八九十])';
const NONE = '(?:出て(?:い)?(?:ない|なく|ません)|出ない|出ません|なし|無し|ない|ありません|みられ(?:ない|ません|ず)|見られ(?:ない|ません|ず))';
// 「38度を超えたら連絡」のような、これからの約束は数えない
const IF = /^(?:\s*(?:度|℃|°C))?\s*(?:以上|以下)?(?:の時|のとき|の場合|なら|だったら|になったら|を超え(?:たら|る(?:時|とき|場合|よう))|(?:に)?なる(?:時|とき|場合|よう))|^(?:\s*(?:度|℃|°C))?\s*以上(?:は|で)(?:連絡|受診|報告)/;

function fever(t, rule) {
  const hits = [];
  for (const m of t.matchAll(/(?<![\d.])(3[5-9]|4[0-2])(?:[.．](\d)|度(\d)分?)?(\s*(?:度|℃|°C))?/g)) {
    const after = t.slice(m.index + m[0].length), before = t.slice(Math.max(0, m.index - 12), m.index);
    // 「度」や「熱・体温」が近くにない数字（ミリ・分・回など）は、体温とみなさない
    if (!(m[3] || m[4] || (m[2] && /(?:熱|体温|KT|検温)[^。]*$/.test(before)))) continue;
    if (IF.test(after)) continue;
    hits.push(Number(`${m[1]}.${m[2] || m[3] || 0}`));
  }
  const top = Math.max(0, ...hits);
  if (top >= rule.fever) return `体温 ${top.toFixed(1)}度`;
  return !hits.length && /(?:発熱(?:し|が?(?:あり|見られ|みられ))|熱(?:が|も)(?:あり|出)|高熱)/.test(t) && !/(?:発熱|熱)(?:は|が|も)?(?:なし|ない|なく|ありません|出て(?:い)?ません)/.test(t) ? '発熱の記載' : '';
}
function stool(t, rule) {
  const days = [];
  for (const re of [`(?:便|お通じ|排便)[^。、]{0,6}?${N}\\s*日(?:間|目)?[^。、]{0,4}?${NONE}`, `${N}\\s*日(?:間|も)?[^。]{0,4}?(?:便|お通じ|排便)[^。、]{0,6}?${NONE}`, `(?:便秘|(?:便|排便|お通じ)[^。、]{0,3}?(?:なし|無し|ない|ありません))[^。\\d]{0,5}?${N}\\s*日(?:目|間)?`, `(?:最終排便|最後の(?:便|排便))[^。\\d]{0,5}?${N}\\s*日前`])
    for (const m of t.matchAll(new RegExp(re, 'g'))) days.push(num(m[1]));
  const top = Math.max(0, ...days);
  return top >= rule.stool ? `便が${top}日出ていない` : '';
}
const NOT = '(?:は|が|も|の)?(?:なし|無し|なく|ない|ありません|なかった|せず|していない|していません)';
const PREVENT = '(?:防止|予防|のおそれ|の恐れ|のリスク|リスク|に(?:は)?(?:ご)?注意|しないよう|しそう|未遂)';
const IF_CARE = /(?:なら|たら|場合(?:は|に)?|(?:とき|時)は?|必要(?:が|に)(?:あれば|応じて))[、\s]*[^。、]{0,6}$/;
const event = (t, words) => { const m = new RegExp(`(${words})(?!${NOT}|${PREVENT})`).exec(t); return m ? m[1] : ''; };
function medicine(t) {
  if (!/薬|内服|服用|点眼|軟膏|湿布|座薬|坐薬|インスリン|処方|頓服|眠剤|下剤|錠|貼付/.test(t)) return '';
  const miss = /飲み忘れ|飲んで(?:い)?(?:ない|ません)|飲めて(?:い)?(?:ない|ません)|飲まれ(?:ませんでした|て(?:い)?(?:ない|ません))|服用(?:でき|して|され)(?:て)?(?:い)?(?:ない|ません|ず)|服用(?:できず|されず|せず)|(?:服薬|内服)(?:でき(?:ず|ません|ない)|せず)|拒薬|(?:服薬|内服|薬)(?:を|の)?拒否|誤薬|落薬|吐き出/.exec(t);
  if (miss && !new RegExp(`${miss[0]}(?:は|が|も)?(?:なし|ない|なく|ありません)`).test(t)) return '薬を飲めていない';
  return event(t, '変更|中止|追加|開始|増量|減量|休薬|切り替え|切替|新しい薬|薬が変わ|薬が増え|薬が減') ? '薬の変更' : '';
}

/** 1項目の文章から「重要」の理由を返す。なければ空文字。 */
export function importantReason(text, rule = DEFAULT_RULE) {
  const t = String(text || '').normalize('NFKC');
  if (!t.trim()) return '';
  const r = { ...DEFAULT_RULE, ...rule };
  const falls = event(t, '転倒|転落|ずり落ち|尻もち|滑落|骨折|誤嚥|窒息|意識(?:消失|がない|が低下|レベル(?:の)?低下)|けいれん|痙攣|離設');
  const care = event(t, '受診|入院|救急(?:搬送|車)|搬送');
  return [fever(t, r), stool(t, r), medicine(t), falls, care && !IF_CARE.test(t.slice(0, t.indexOf(care))) && !/受診(?:の)?(?:予定|予約)(?:は|が)?(?:なし|ない|ありません)/.test(t) ? care.replace('救急車', '救急搬送') : ''].filter(Boolean).join('・');
}
/** 申し送り1件の自動の印。{ 区分: 理由 } */
export const autoImportant = (items = {}, rule) => Object.fromEntries(CATEGORIES.map((c) => [c.key, importantReason(items[c.key], rule)]).filter(([, v]) => v));

/**
 * いまの印。marks は、この記録に職員が付けた印（区分 → { on, by, at }）。
 * 戻り値は [{ key, reason, by }]。職員の印があれば、自動の印より優先する。
 */
export function importantOf(record, marks, rule) {
  if (record.type !== 'handover') return [];
  const auto = autoImportant(record.items, rule);
  // 同じ文が2つの区分に入った時は、自動の印を1つにする
  const seen = new Set();
  for (const k of Object.keys(auto)) { const t = `${auto[k]}｜${record.items[k]}`; if (seen.has(t)) delete auto[k]; seen.add(t); }
  return CATEGORIES.filter((c) => record.items?.[c.key]).map((c) => {
    const m = marks?.get?.(c.key);
    if (m) return m.on ? { key: c.key, reason: auto[c.key] || '職員が付けた印', by: m.by } : null;
    return auto[c.key] ? { key: c.key, reason: auto[c.key], by: '' } : null;
  }).filter(Boolean);
}
