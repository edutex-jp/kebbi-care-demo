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
    nameVariants(r).forEach((v) => entries.push({ variant: foldKanji(v), resident_id: r.resident_id, token: `R${String(i + 1).padStart(2, '0')}` }));
  });
  return entries.sort((a, b) => b.variant.length - a.variant.length);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 本文の氏名をトークンに置換。戻り値の map でトークン→利用者IDを引ける。 */
export function maskNames(text, residents, staff = []) {
  let t = foldKanji(text);
  const map = {};
  const ambiguous = /[\[\]【】]/.test(t);
  for (const r of residents) {
    const full = foldKanji(r.display_name).trim();
    if (full.includes(' ')) t = t.replaceAll(full, full.replace(/\s+/g,''));
  }
  const index = buildNameIndex(residents);
  const variantOwners = Object.create(null);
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
    const full = foldKanji(s.display_name).trim();
    const fam = full.split(/\s+/)[0];
    if (!fam) return;
    const marker = '[S'+(i+1)+']';
    if (full.length > 1) t=t.replaceAll(full,marker).replaceAll(full.replace(/\s+/g,''),marker);
    t=t.replace(new RegExp(escapeRe(fam)+'(?:さん|さま|様|先生|看護師|主任)'+(fam.length===1?'':'?'),'g'),marker);
  });
  t=hideDetails(t);
  return {text:t, map, blocked:ambiguous || !safeToSend(t)};
}

export function unmaskTokens(text, map, residents) {
  return String(text || '').replace(/\[(R\d{2,4})\]/g, (m, tok) => {
    const id = map[tok];
    const r = residents.find((x) => x.resident_id === id);
    return r ? `${r.display_name.split(/\s+/)[0]}さん` : m;
  });
}

// Free text may still identify someone. These checks supplement, not replace, human review.
const roleWords = /お孫さん|お子さん|ご家族様|ご家族さん|家族さん|業者さん|職員さん|長女さん|次女さん|次男さん|長男さん|娘さん|息子さん|奥さん|看護師さん|先生方|往診医|皆さん/g;
export function hideDetails(input) {
  const protectedWords=[];
  const text=String(input).normalize('NFKC').replace(roleWords,w=>{
    protectedWords.push(w);return '【役'+protectedWords.length+'】';
  })
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g,'[連絡先]')
    .replace(/(?:\+81[-\s]?|0)\d{1,4}[-\s()]?\d{1,4}[-\s]?\d{3,4}(?!\d)/g,'[TEL]')
    .replace(/(?:被保険者(?:番号|証)|保険証番号|保険者番号|個人番号|患者番号)[\s:は]*[A-Za-z0-9 -]+/g,'[番号]')
    .replace(/(?:明治|大正|昭和|平成|令和)(?:元|[0-9一二三四五六七八九十]+)年(?:[\d一二三四五六七八九十]+月(?:[\d一二三四五六七八九十]+日)?)?|(?:18|19|20)\d{2}[年./-]\d{1,2}[月./-]\d{1,2}日?/g,'[日付]')
    .replace(/〒?\d{3}-\d{4}|\d{7,}/g,'[番号]')
    .replace(/[一-龯々ァ-ン]{1,14}(?:市|区|町|村|郡|都|府|県)[一-龯々ァ-ン\d-]{1,24}(?:丁目|番地|番|号|[-ー]\d+)[\dー番地号-]*/g,'[住所]')
    .replace(/[一-龯々ァ-ン\d]{1,25}(?:病院|医院|クリニック|医療センター|診療所|歯科医院)/g,'[医療機関]')
    .replace(/[一-龯々]{1,5}[ 　]+[一-龯々]{1,4}(?:さん|様|さま|先生|医師)?/g,'[人物]')
    .replace(/[一-龯々ァ-ヶ]{1,7}(?:さん|さま|様|ちゃん|先生|医師|看護師|薬剤師|ドクター)/g,'[人物]')
    .replace(/(^|[はをとにでの、。が\s])([ぁ-ん]{2,9}?)(?:さん|さま|ちゃん|先生|医師)/g,'$1[人物]')
    .replace(/[一-龯々]{3,5}(?=と(?:散歩|会話|面会|外出|話)|(?:が|は)(?:面会|来訪|同席|訪問))/g,'[人物]')
    .replace(/(?:生年月日は?|誕生日は?)\[日付\]/g,'[日付]')
    .replace(/(?:住所は?)\[住所\]/g,'[住所]')
    .replace(/【役(\d+)】/g,(_,n)=>protectedWords[Number(n)-1]||'[役割]');
  return text;
}

export function safeToSend(raw) {
  if (typeof raw!=='string' || !raw.trim() || raw.length>12000 || hideDetails(raw)!==raw) return false;
  const t=raw.replace(roleWords,'').replace(/\[(?:R\d{2,}|S\d+|人物|番号|住所|医療機関|日付|他|TEL|NUM|連絡先|役割)\]/g,'');
  const uncommon=t.replace(/(?<![一-龯々])帰宅願望(?![一-龯々])|食事量|朝食後|朝食前|昼食後|昼食前|夕食後|夕食前|食事摂取|介助|見守|血圧|体温|水分|朝食|散歩|転倒|出血|打撲|発熱|異常|夜中|意識|呼吸|症状|食欲|飲水|良好|定時|食事|摂取|症候|確認|必要|職員|服薬|血糖|回数|歩行|通院|体調|睡眠|対応|排尿|排便|入浴|手伝|起床|就寝|面会|病院|家族|昼食|夕食|全量|症状|一緒|指示|無視|食後|食前/g,' ');
  if (/[一-龯々]{4,}/.test(uncommon)) return false;
  return !/[\[\]@＠【】]|(?:さん|さま|様|医師|先生|生年月日(?!は?[。 、]|は?$)|住所|携帯|電話番号|メールアドレス|病院|医院|クリニック|丁目|番地|保険者|氏名|フルネーム|マイナンバー)|[一-龯]{3,6}(?=と(?:同席|話|一緒|来)|(?:氏|君|くん))|https?:|[0-9]{7,}/.test(t);
}
