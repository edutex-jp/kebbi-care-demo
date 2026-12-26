// 登録済みの利用者の名前を、異体字・敬称の有無・読みがなをそろえて探す部品。

// 呼び名に付いている敬称
const HONOR = /(?:さん|様|さま|ちゃん|くん|君)$/;
const kanaOnly = (v) => /^[ぁ-んー]+$/.test(v);
function nameVariants(r) {
  const out = new Map(); // 名前 → 敬称がある時だけ名前とみなすか
  const add = (v, strict = false) => { const k = String(v || '').normalize('NFKC').trim(); if (k && !(out.has(k) && !out.get(k))) out.set(k, strict); };
  for (const src of [r.display_name, r.speech_name]) {
    const parts = String(src || '').normalize('NFKC').trim().replace(/さん$/, '').split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    add(parts.join(''));
    add(parts[0]);
    // 下の名前で呼ばれることも多い。ふつうの言葉（花子・茂る・はな…）と間違えないよう、「さん」などが付いた時だけ
    if (parts.length > 1) add(parts.at(-1), true);
  }
  // 登録した呼び名。短いひらがな（はな・きよ）は、敬称が付いた時だけ
  (r.aliases || []).forEach((a) => { const v = String(a || '').normalize('NFKC').trim(); if (v) add(v, !HONOR.test(v) && kanaOnly(v) && v.length <= 3); });
  // 1文字の姓（森・林など）は「さん」等が付いた時だけ名前として扱う
  return [...out].sort((a, b) => b[0].length - a[0].length);
}

// 名前の異体字（髙橋・渡邉など）。1文字ずつ置き換えるので、文の長さと位置は変わらない。
const KANJI = { 髙: '高', 﨑: '崎', 嵜: '崎', 邊: '辺', 邉: '辺', 齋: '斎', 齊: '斉', 澤: '沢', 濱: '浜', 廣: '広', 國: '国', 嶋: '島', 嶌: '島', 眞: '真', 惠: '恵', 榮: '栄', 櫻: '桜', 瀨: '瀬', 德: '徳', 條: '条', 會: '会', 藏: '蔵', 冨: '富', 圓: '円', 龍: '竜', 曾: '曽', 桒: '桑', 舘: '館', 𠮷: '吉' };
export const foldKanji = (text) => String(text || '').normalize('NFKC').replace(/[髙﨑嵜邊邉齋齊澤濱廣國嶋嶌眞惠榮櫻瀨德條會藏冨圓龍曾桒舘]/g, (c) => KANJI[c]);
// 医師・職員（利用者と同じ姓のことがある）
const ROLES = '先生|医師|ドクター|Dr|看護師|師長|主任|薬剤師|ケアマネ|施設長|所長|部長|係長|ヘルパー';
// 姓と同じ文字で始まる、人ではない言葉（小松菜・伊藤園・山田町など）
const THINGS = '菜|園|町|市|区|村|駅|川|病院|医院|クリニック|歯科|薬局|商店|製|家具';

/** 利用者の名前を探す正規表現。1文字の語と、下の名前（strict）は敬称を必須にする。医師や物の名前は除く。 */
export function nameRegex(variant, strict = false) {
  const e = foldKanji(variant).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 「山田花子さん」の「花子さん」だけを拾わないよう、前に漢字やカタカナが続く時は除く
  if (strict) return new RegExp(`(?<![々一-龥ァ-ヴー])${e}(?:さん|様|さま|ちゃん|くん|君)`, 'g');
  return new RegExp(e + (variant.length < 2 ? '(さん|様|さま)' : `(?:(?:さん|様|さま|ちゃん|くん|君)|(?!${ROLES}|${THINGS}))`), 'g');
}

export function buildNameIndex(residents) {
  const entries = [];
  residents.forEach((r, i) => {
    nameVariants(r).forEach(([v, strict]) => entries.push({ variant: foldKanji(v), strict, resident_id: r.resident_id, token: `R${String(i + 1).padStart(2, '0')}` }));
  });
  return entries.sort((a, b) => b.variant.length - a.variant.length);
}

export function unmaskTokens(text, map, residents) {
  return String(text || '').replace(/\[(R\d{2,4})\]/g, (m, tok) => {
    const id = map[tok];
    const r = residents.find((x) => x.resident_id === id);
    return r ? `${r.display_name.split(/\s+/)[0]}さん` : m;
  });
}
