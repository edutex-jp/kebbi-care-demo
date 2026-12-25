// 個人情報マスク：外部LLMへ送る前に氏名を記号に置き換え、戻ってきた結果を元に戻す。
// 「利用者の内部情報を海外モデルに渡さない／氏名などは記号にして送る」原則の実装。

function nameVariants(r) {
  const out = new Set();
  const full = String(r.display_name || '').normalize('NFKC').trim();
  if (full) {
    out.add(full.replace(/\s+/g, ''));
    out.add(full.split(/\s+/)[0]);
  }
  const kana = String(r.speech_name || '').normalize('NFKC').trim();
  if (kana) {
    out.add(kana.replace(/\s+/g, ''));
    out.add(kana.split(/\s+/)[0]);
  }
  (r.aliases || []).forEach((a) => a && out.add(String(a).normalize('NFKC').trim()));
  // 1文字の姓（森・林など）は「さん」等が付いた時だけ名前として扱う
  return [...out].filter((v) => v.length >= 1).sort((a, b) => b.length - a.length);
}

// 名前の異体字（髙橋・渡邉など）。1文字ずつ置き換えるので、文の長さと位置は変わらない。
const KANJI = { 髙: '高', 﨑: '崎', 嵜: '崎', 邊: '辺', 邉: '辺', 齋: '斎', 齊: '斉', 澤: '沢', 濱: '浜', 廣: '広', 國: '国', 嶋: '島', 嶌: '島', 眞: '真', 惠: '恵', 榮: '栄', 櫻: '桜', 瀨: '瀬', 德: '徳', 條: '条', 會: '会', 藏: '蔵', 冨: '富', 圓: '円', 龍: '竜', 曾: '曽', 桒: '桑', 舘: '館', 𠮷: '吉' };
export const foldKanji = (text) => String(text || '').normalize('NFKC').replace(/[髙﨑嵜邊邉齋齊澤濱廣國嶋嶌眞惠榮櫻瀨德條會藏冨圓龍曾桒舘]/g, (c) => KANJI[c]);
// 医師・職員（利用者と同じ姓のことがある）
const ROLES = '先生|医師|ドクター|Dr|看護師|師長|主任|薬剤師|ケアマネ|施設長|所長|部長|係長|ヘルパー';
// 姓と同じ文字で始まる、人ではない言葉（小松菜・伊藤園・山田町など）
const THINGS = '菜|園|町|市|区|村|駅|川|病院|医院|クリニック|歯科|薬局|商店|製|家具';

/** 利用者の名前を探す正規表現。1文字の語は敬称を必須にする。医師や物の名前は除く。 */
export function nameRegex(variant) {
  const e = foldKanji(variant).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(e + (variant.length < 2 ? '(さん|様|さま)' : `(?:(?:さん|様|さま|ちゃん)|(?!${ROLES}|${THINGS}))`), 'g');
}

export function buildNameIndex(residents) {
  const entries = [];
  residents.forEach((r, i) => {
    nameVariants(r).forEach((v) => entries.push({ variant: v, resident_id: r.resident_id, token: `R${String(i + 1).padStart(2, '0')}` }));
  });
  return entries.sort((a, b) => b.variant.length - a.variant.length);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 本文の氏名をトークンに置換。戻り値の map でトークン→利用者IDを引ける。 */
export function maskNames(text, residents, staff = []) {
  let t = foldKanji(text);
  const map = {};
  const index = buildNameIndex(residents);
  const variantOwners = {};
  index.forEach((e) => { (variantOwners[e.variant] = variantOwners[e.variant] || new Set()).add(e.resident_id); });
  // 利用者と同じ姓の医師なども、氏名なので伏せる（利用者の記号には置き換えない）
  index.filter((e) => e.variant.length >= 2).forEach((e) => { t = t.replace(new RegExp(`${escapeRe(foldKanji(e.variant))}(?=${ROLES})`, 'g'), '[他]'); });
  index.forEach((e) => {
    const re = nameRegex(e.variant);
    if (re.test(t)) {
      if (variantOwners[e.variant].size > 1) { t = t.replace(re, '[R??]'); return; }
      map[e.token] = e.resident_id;
      t = t.replace(re, `[${e.token}]`);
    }
  });
  staff.forEach((s, i) => {
    const fam = foldKanji(s.display_name).split(/\s+/)[0];
    if (fam && fam.length >= 2) t = t.replace(new RegExp(escapeRe(fam) + '(さん)?', 'g'), `[S${i + 1}]`);
  });
  // 電話番号・数字の長い並び（ID等）も伏せる
  t = t.replace(/\d{2,4}-\d{2,4}-\d{3,4}/g, '[TEL]').replace(/\b\d{7,}\b/g, '[NUM]');
  return { text: t, map };
}

export function unmaskTokens(text, map, residents) {
  return String(text || '').replace(/\[(R\d{2})\]/g, (m, tok) => {
    const id = map[tok];
    const r = residents.find((x) => x.resident_id === id);
    return r ? `${r.display_name.split(/\s+/)[0]}さん` : m;
  });
}
