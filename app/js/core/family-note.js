// ご家族への連絡文（通所の連絡帳・訪問後のお知らせ）。
// 端末の中で、決まった言い換えだけを行う。内容を足したり、推測したりしない。必ず職員が確かめてから渡す。
import { jstStamp } from './csv.js';
import { tidySpeech } from './summarizer.js';
import { buildNameIndex, nameRegex, foldKanji } from './mask.js';
import { taskLabels, serviceOf } from './visit.js';

// on: 初めから入れる項目。hold: ご家族へ伝える前に、伝え方の相談が必要になりやすい項目。
export const NOTE_ITEMS = [
  { key: 'meal_intake', head: 'お食事', on: true },
  { key: 'sleep_status', head: 'お休みのご様子', on: true },
  { key: 'condition_change', head: '体調', on: true, hold: '体調の変化は、文章だけでなく電話での連絡も検討してください。' },
  { key: 'urination', head: 'お手洗い', on: false },
  { key: 'defecation', head: 'お通じ', on: false },
  { key: 'medication_status', head: 'お薬', on: false, hold: 'お薬の内容は、看護職員に確かめてから伝えてください。' },
  { key: 'restless_behavior', head: 'お気持ちのご様子', on: false, hold: '伝え方で受け止めが変わる内容です。伝えるかどうかを職員同士で相談してください。' },
  { key: 'not_applicable', head: 'その他', on: false },
];

const SOFT = [
  [/帰宅願望があり/g, 'ご自宅のことを気にかけておられ'], [/帰宅願望/g, 'ご自宅を気にかけるご様子'], [/徘徊/g, '歩いて過ごされる時間'], [/不穏/g, '落ち着かないご様子'],
  [/服薬拒否/g, 'お薬が進まないこと'], [/拒否/g, '気が進まないご様子'], [/失禁/g, 'お手洗いの失敗'], [/大声/g, '大きなお声'], [/眠前薬/g, 'お休み前のお薬'], [/頓服/g, '必要な時のお薬'],
  [/排便/g, 'お通じ'], [/排尿/g, 'お小水'], [/むせ込み/g, 'むせること'], [/完食(?:しました|です|でした|(?=$|[、。]))/g, '残さず召し上がりました'], [/朝食/g, '朝のお食事は'], [/昼食/g, 'お昼のお食事は'], [/夕食/g, '夜のお食事は'],
  [/食べました/g, '召し上がりました'], [/食べた/g, '召し上がった'], [/飲みました/g, 'お飲みになりました'], [/起きていました/g, '目を覚まされていました'], [/眠れなかった/g, 'あまりお休みになれなかった'],
];
const POLITE = /(です|ます|ました|ません|でした|ください|ございます)$/;
function polish(sentence) {
  let s = sentence.trim();
  if (!s) return '';
  SOFT.forEach(([re, to]) => { s = s.replace(re, to); });
  s = s.replace(/のお食事は(は|も|を)/g, 'のお食事$1').replace(/は、?全量/g, 'は全量').replace(/、、+/g, '、');
  s = s.replace(/([^がは、])ありです$/, '$1がありました').replace(/お通じあり/g, 'お通じがあり').replace(/お通じ(\d+)日なし/g, 'お通じが$1日なく');
  if (!POLITE.test(s)) {
    if (/検討$/.test(s)) s += 'しています';
    else if (/を\d+(分|時間)$/.test(s)) s += 'されました';
    else if (/あり$/.test(s)) s = s.replace(/あり$/, 'がありました').replace(/がが/, 'が');
    else if (/なし$/.test(s)) s = s.replace(/なし$/, 'はありませんでした');
    else if (/り$/.test(s) && /召し上がり$/.test(s)) s += 'ました';
    else if (/[たるい]$/.test(s)) s += 'とのことです';
    else s += 'でした';
  }
  return `${s}。`;
}
export const softSentence = (text) => tidySpeech(text).split(/[。／\n]/).map(polish).join('');

/** ほかの利用者の名前を「ほかの方」に置き換える（ご家族へ、別の方の情報を伝えないため）。 */
export function hideOthers(text, resident, residents = []) {
  const own = foldKanji(resident.display_name).split(/\s+/)[0];
  return buildNameIndex(residents.filter((r) => r.resident_id !== resident.resident_id)).filter((e) => foldKanji(e.variant) !== own)
    .reduce((t, e) => (nameRegex(e.variant, e.strict).test(foldKanji(t)) ? foldKanji(t).replace(nameRegex(e.variant, e.strict), 'ほかの方') : t), text);
}

/** records（同じ利用者・同じ日の申し送り／訪問の記録）から連絡文の下書きを作る。residents を渡すと、ほかの利用者の名前を伏せる。 */
export function familyNote({ resident, records, siteName = '', keys, style = 'polite', staffName = '', residents = [] }) {
  const list = [...records].filter((r) => r.type === 'handover').sort((a, b) => (a.recorded_at < b.recorded_at ? -1 : 1));
  const latest = list.at(-1);
  const stamp = latest ? jstStamp(latest.visit?.start_at || latest.recorded_at) : '';
  const day = stamp ? `${Number(stamp.slice(5, 7))}月${Number(stamp.slice(8, 10))}日` : '本日';
  const use = keys || NOTE_ITEMS.filter((i) => i.on).map((i) => i.key);
  const lines = [];
  const visits = list.filter((r) => r.visit);
  visits.forEach((r) => {
    const tasks = taskLabels(r.visit.service, r.visit.tasks);
    const when = `${jstStamp(r.visit.start_at).slice(11, 16)}〜${jstStamp(r.visit.end_at).slice(11, 16)}`;
    const place = serviceOf(r.visit.service).place;
    lines.push(`${when} ${place === '訪問' ? 'お伺いしました' : place === '通い' ? 'お過ごしいただきました' : 'お泊まりいただきました'}。${tasks.length ? `（${tasks.join('・')}）` : ''}`);
  });
  NOTE_ITEMS.filter((i) => use.includes(i.key)).forEach((i) => {
    const text = [...new Set(list.map((r) => r.items?.[i.key]).filter(Boolean))].map((x) => softSentence(hideOthers(x, resident, residents))).join('');
    if (text) lines.push(`${i.head}：${text}`);
  });
  if (!lines.length) return '';
  const family = resident.display_name.split(/\s+/)[0];
  const body = lines.join('\n');
  if (style === 'short') return `【${day} ${family}様のご様子】\n${body}\n${siteName}`.trim();
  return `${family}様　ご家族様\n\nいつもお世話になっております。${siteName}です。\n${day}のご様子をお知らせします。\n\n${body}\n\n気になることがございましたら、いつでもご連絡ください。\n${[siteName, staffName].filter(Boolean).join('　')}`.trim();
}
/** 伝える前に相談した方がよい項目（選ばれていて、内容があるものだけ）。 */
export const noteCautions = (records, keys) => NOTE_ITEMS.filter((i) => i.hold && keys.includes(i.key) && records.some((r) => r.items?.[i.key]));
