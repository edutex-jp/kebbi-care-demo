// 申し送りの「利用者の仕分け」と「8区分への整理」（端末内で動くルール版）。
// 本番は医療LLM（Weblab-MedLLM 等）を使うが、同じ出力形式を返すので画面・DBは共通。
import { CATEGORIES, LEXICON, AMBIGUOUS } from './categories.js';
import { buildNameIndex, nameRegex, foldKanji } from './mask.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 本文中の利用者名の出現位置を返す。異体字（髙橋＝高橋など）もそろえて探す。位置は元の文のまま使える。 */
export function findMentions(text, residents) {
  const t = foldKanji(text);
  const hits = [];
  const index = buildNameIndex(residents);
  const variantOwners = Object.create(null);
  index.forEach((e) => { (variantOwners[e.variant] = variantOwners[e.variant] || new Set()).add(e.resident_id); });
  index.forEach((e) => {
    const re = nameRegex(e.variant, e.strict);
    let m;
    while ((m = re.exec(t))) {
      const start = m.index;
      const end = start + m[0].length;
      if (!hits.some((h) => start < h.end && end > h.start)) hits.push({ start, end, resident_id: variantOwners[e.variant].size > 1 ? null : e.resident_id, name: m[0], ambiguous: variantOwners[e.variant].size > 1 });
    }
  });
  return hits.sort((a, b) => a.start - b.start);
}

// 「山田さんと佐藤さんは」「山田さん、佐藤さん」のように、名前だけが続く所
const NAMES_ONLY = /^(と|や|、|,|・|及び|および|\s)*$/;
// 名前の後ろが「と・へ・から」なら相手。「に・を・の」は、すでに「〜さんは」と話している途中の時だけ相手とみなす
const PARTNER = /^(と(?!の事|のこと|も)|へ|から|より)/;
const PARTNER_IN_TOPIC = /^(に|を|の)/;
const PARTNER_ALWAYS = /^と(同じ|一緒|いっしょ|比べ|違)/;
const TOPIC = /^(は|が|も|、)/;
const CONTINUES = /(たら|て|で|ので|から|ながら|とき|時|後|際|ため|に|が)[、,\s]*$/;
const NEW_SENTENCE = /(^|[。！？!?\n]|です|ます|ました|でした|ません|とのこと|なし|済み|あとは|あと|次に|次は|それから|続いて|続きまして)[、,\s]*$/;
export const NOTE_JOINT = '複数の方をまとめて話した内容です。お一人ずつ確かめてください';
export const NOTE_UNSURE = '話の主語がはっきりしません。誰の記録か確かめてください';
export const NOTE_OTHER = 'ほかの利用者の名前が入っています。誰の記録か確かめてください';

/**
 * 連続した申し送りを利用者ごとの区間に分ける。名前より前の部分は resident_id=null（要確認）。
 * 「佐藤さんは山田さんと口論」の山田さんは相手なので、佐藤さんの記録に残して確認を促す。
 */
export function segmentByResident(text, residents) {
  const t = String(text || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  // 続けて出てくる名前を1つの組にまとめる
  const groups = [];
  findMentions(t, residents).forEach((h) => {
    const g = groups[groups.length - 1];
    if (g && NAMES_ONLY.test(t.slice(g.end, h.start))) { g.hits.push(h); g.end = h.end; } else groups.push({ hits: [h], start: h.start, end: h.end });
  });
  const topics = [];
  groups.forEach((g, i) => {
    const prev = topics[topics.length - 1];
    const next = groups[i + 1];
    const after = t.slice(g.end);
    const between = prev ? t.slice(prev.end, g.start) : '';
    const partner = prev && (PARTNER_ALWAYS.test(after) || (!NEW_SENTENCE.test(between) &&
      (PARTNER.test(after) || (PARTNER_IN_TOPIC.test(after) && (TOPIC.test(t.slice(prev.end)) || CONTINUES.test(between))))));
    if (partner) { prev.other = true; return; }
    // 「山田さんの隣に座っていた佐藤さんが転倒」：後ろの「〜が・〜は」の人の話
    if (/^(の|と)/.test(after) && next && !NEW_SENTENCE.test(t.slice(g.end, next.start)) && /^(が|は)/.test(t.slice(next.end))) { next.start = g.start; next.lead = true; next.other = true; return; }
    if (PARTNER.test(after) || /^を/.test(after)) g.unsure = true;
    topics.push(g);
  });
  const segs = [];
  if (!topics.length) return t ? [{ resident_id: null, text: t }] : [];
  if (topics[0].start > 0) {
    const pre = t.slice(0, topics[0].start).replace(/^[、。,.\s]+|[、。,.\s]+$/g, '');
    if (pre) segs.push({ resident_id: null, text: pre });
  }
  topics.forEach((g, i) => {
    const end = i + 1 < topics.length ? topics[i + 1].start : t.length;
    const rawBody = t.slice(g.end, end).replace(/^[はがのもと、。,:：\s]+/, '').replace(/[、。,\s]+$/, '');
    if (!rawBody) return;
    const said = g.lead ? t.slice(g.start, end).replace(/[、。,\s]+$/, '') : rawBody;
    const people = g.hits.filter((h, k) => g.hits.findIndex((x) => x.resident_id === h.resident_id && x.name === h.name) === k);
    const note = [people.length > 1 ? NOTE_JOINT : '', g.other ? NOTE_OTHER : g.unsure ? NOTE_UNSURE : ''].filter(Boolean);
    people.forEach((h) => {
      const body = h.resident_id ? said : `${h.name}（同姓のため要確認）：${said}`;
      const prev = segs[segs.length - 1];
      if (prev && h.resident_id && prev.resident_id === h.resident_id && people.length === 1) {
        prev.text += (prev.text ? '。' : '') + body;
        prev.note = [...new Set([...(prev.note || []), ...note])];
      } else segs.push({ resident_id: h.resident_id, text: body, name: h.name, ...(note.length ? { note } : {}) });
    });
  });
  return segs.filter((s) => s.text);
}

// 区分の言葉と同じ文字を含む、関係のない言葉。先に伏せてから数える。
const NOT_CLUES = /利尿(?=剤)|便利|郵便|宅配便|便箋|便せん|熱心|熱中|熱唱|寝具|寝巻|寝間着|割と|割り当て|割れ|眠前|就寝前|薬指|痛快/g;
function scoreClause(clause) {
  const scores = {};
  const text = clause.replace(NOT_CLUES, (w) => (/前$|^利尿$/.test(w) ? '' : '＿'));
  Object.entries(LEXICON).forEach(([key, words]) => {
    words.forEach(([w, weight]) => {
      if (text.includes(w)) scores[key] = (scores[key] || 0) + weight;
    });
  });
  // 薬の名前の多くは「〜剤」で終わる（下剤は排便、とろみ剤などは薬ではない）
  if (/(?<!下|洗|浴|とろみ|浣腸|洗浄|消臭|保湿)剤/.test(text)) scores.medication_status = (scores.medication_status || 0) + 2;
  // 数値と単位だけで分かるもの（36.8度、150の90、400cc）
  if (/(3[4-9]|4[0-2])(\.\d)?(度|℃)/.test(text)) scores.condition_change = (scores.condition_change || 0) + 2;
  if (/\d+\s*(ml|cc|ミリ(?!グラム|メートル)|シーシー)/i.test(text) && !/尿/.test(text)) scores.meal_intake = (scores.meal_intake || 0) + 2;
  return scores;
}

/** 1文（節）を区分に割り当てる。 */
export function classifyClause(clause) {
  const c = String(clause || '').normalize('NFKC');
  const scores = scoreClause(c);
  const reasons = [];
  let ambiguous = null;
  // 「眠前薬」「睡眠薬」などは服薬のみ
  if (scores.medication_status && scores.sleep_status && !(scoreClause(c.replace(/睡眠薬|睡眠導入剤|入眠剤|眠剤/g, '薬')).sleep_status >= 2)) delete scores.sleep_status;
  AMBIGUOUS.forEach((a) => {
    if (c.includes(a.word) && !a.candidates.some((k) => (scores[k] || 0) >= 2)) ambiguous = a;
  });
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ambiguous) {
    reasons.push(ambiguous.note);
    return { keys: [ambiguous.candidates[0]], confidence: 'low', reasons };
  }
  if (!ranked.length || ranked[0][1] < 2) return { keys: ['not_applicable'], confidence: ranked.length ? 'low' : 'mid', reasons: ranked.length ? ['区分の手がかりが弱い'] : [] };
  // はっきりした手がかりがある区分には、すべて入れる（片方にだけ入って見落とされるのを防ぐ）
  const keys = ranked.filter(([, s]) => s >= 2).map(([k]) => k);
  let confidence = 'high';
  if (keys.includes('medication_status') && /\d/.test(c)) {
    confidence = 'low';
    reasons.push('薬の量・回数は読み上げて確認してください');
  }
  if (/(かも|たぶん|多分|らしい|ような)/.test(c)) {
    confidence = 'low';
    reasons.push('推測を含む表現');
  }
  return { keys, confidence, reasons };
}

// 音声認識の文字には句点が付かないことが多い。言い切りの形の後ろに句点を補う。
// 「〜ましたが」「〜ですので」「〜ますから」など、後ろへ続く言い方は区切らない。
const SENTENCE_END = /(ませんでした|でした|ました|ません|です|ます)(?=[^\s。、，,．.！？!?）)」がけのでかしねらりっとも]|よく)(?!よ(?!く))/g;
// 言いよどみと、次の人へ移る時のつなぎ言葉。項目には残さない（原文はそのまま保存する）。
const FILLERS = /(えーっと|えーと|えっと|あのー+|えー+|うーん+|んー+)[、。\s]*/g;
const TRAILING_LINK = /(^|[。、\s])(あとは|あと|次に|次は|それから|続いて|続きまして|以上です|以上)[、。\s]*$/;
export function tidySpeech(text) {
  let t = String(text || '').replace(FILLERS, '');
  t = t.replace(SENTENCE_END, '$1。');
  while (TRAILING_LINK.test(t)) t = t.replace(TRAILING_LINK, '$1');
  return t.replace(/^[、。\s]+/, '');
}

const splitSentences = (text) =>
  tidySpeech(text)
    .split(/[。！？!?\n]/)
    .map((x) => x.trim())
    .filter(Boolean);

/**
 * 1人分の本文を8区分に整理する。
 * 文ごとに判定し、読点で区切った部分にそれぞれ別の区分の手がかりがある時だけ分ける。
 * 「トイレ」など決めきれない語は、同じ文に「排尿」「便」などがあればそちらに寄せる。
 */
export function extractItems(text) {
  const items = {};
  const flags = {};
  const groups = [];
  splitSentences(text).forEach((sentence) => {
    const whole = classifyClause(sentence);
    const parts = sentence.split('、').map((x) => x.trim()).filter(Boolean);
    const partResults = parts.map((p) => ({ p, r: classifyClause(p) }));
    const strong = partResults.filter((x) => x.r.keys[0] !== 'not_applicable' && x.r.confidence !== 'low');
    const distinct = new Set(strong.map((x) => x.r.keys.join('+')));
    if (parts.length > 1 && distinct.size > 1) {
      let last = null;
      partResults.forEach(({ p, r }) => {
        if (r.keys[0] === 'not_applicable' && last) { last.t += `、${p}`; return; }
        // 決めきれない語は、同じ文の他の部分に強い手がかりがあればそちらへ寄せる
        if (r.confidence === 'low' && r.reasons.some((x) => x.includes('排尿か排便'))) {
          const peer = strong.find((x) => ['urination', 'defecation'].includes(x.r.keys[0]));
          if (peer) { last = { keys: peer.r.keys, t: p, reasons: [] }; groups.push(last); return; }
        }
        last = { keys: r.keys, t: p, reasons: r.confidence === 'low' ? r.reasons : [] };
        groups.push(last);
      });
    } else {
      groups.push({ keys: whole.keys, t: sentence, reasons: whole.confidence === 'low' ? whole.reasons : [] });
    }
  });
  // 同じ区分の連続は1つにまとめる
  const merged = [];
  groups.forEach((g) => {
    const prev = merged[merged.length - 1];
    if (prev && prev.keys.join() === g.keys.join()) { prev.t += `、${g.t}`; prev.reasons = [...prev.reasons, ...g.reasons]; }
    else merged.push({ ...g });
  });
  merged.forEach((g) => g.keys.forEach((k) => {
    items[k] = items[k] ? `${items[k]}／${g.t}` : g.t;
    if (g.reasons.length) flags[k] = [...new Set([...(flags[k] || []), ...g.reasons])];
  }));
  return { items, flags };
}

export function itemsToSummary(items) {
  return CATEGORIES.filter((c) => items[c.key])
    .map((c) => `${c.short}：${items[c.key]}`)
    .join('\n');
}

// 申し送りの前置き（挨拶・始めの言葉・話す人の名乗り）。文の全体がこれだけの時に限り、「誰の話か分からない部分」に出さない。
// 毎回警告が出ると読まれなくなり、本当の入れ漏れを見逃すため。ほかの内容が少しでも入っている文は、必ず残す。
const SHIFT = '(?:夜勤明け|夜勤帯|日勤帯|夜勤者|日勤者|夜勤|日勤|早番|遅番|当直|宿直)';
const GREETING = /^(?:(?:みなさん|皆さん|皆様|みなさま)、?)?(?:おはようございます|お疲れ(?:様|さま)(?:です|でした)|こんにちは|こんばんは|失礼(?:いた)?します|(?:どうぞ)?よろしくお願い(?:いた|致)?します)$/;
const OPENING = new RegExp(`^(?:それでは|では|じゃあ)?、?(?:本日|今日|今朝|昨夜|昨日)?(?:の|は)?、?${SHIFT}?(?:から|より|の|は)?、?(?:朝の|夕方の)?(?:申し?送り|引き?継ぎ|(?<=${SHIFT}.{0,3})報告)(?:を)?(?:(?:始め|開始し|はじめ)?(?:させていただき|いたし|致し|し)?ます|です)$`);
function dropOpening(text, staff = []) {
  const names = staff.map((s) => foldKanji(s.display_name).split(/\s+/)[0]).filter(Boolean);
  const intro = names.length ? new RegExp(`^(?:(?:本日|今日|昨夜)の?)?(?:${SHIFT}(?:担当)?の?)?(?:看護師|介護士|介護職)?の?(?:${names.join('|')})(?:です|と申します|が申し?送ります)$`) : null;
  return splitSentences(text).filter((x) => !(GREETING.test(x) || OPENING.test(x) || intro?.test(foldKanji(x)))).join('。');
}

/**
 * 連続した申し送り全文 → 利用者別の要約案。
 * 戻り値 { results:[{resident_id, source_text, items, flags, ai_summary, confidence}], unassigned:[...] }
 */
export function summarizeHandoff(text, residents, opts = {}) {
  const segs = segmentByResident(text, residents);
  const results = [];
  const unassigned = [];
  segs.forEach((s) => {
    if (!s.resident_id) {
      const rest = dropOpening(s.text, opts.staff);
      if (rest) unassigned.push(rest);
      return;
    }
    const { items, flags } = extractItems(s.text);
    if (s.note) Object.keys(items).forEach((k) => (flags[k] = [...new Set([...(flags[k] || []), ...s.note])]));
    const existing = results.find((r) => r.resident_id === s.resident_id);
    if (existing) {
      Object.entries(items).forEach(([k, v]) => (existing.items[k] = existing.items[k] ? `${existing.items[k]}／${v}` : v));
      Object.assign(existing.flags, flags);
      existing.source_text += `。${s.text}`;
    } else {
      results.push({ resident_id: s.resident_id, source_text: s.text, items, flags });
    }
  });
  results.forEach((r) => {
    if (opts.lowAsrConfidence) Object.keys(r.items).forEach((k) => (r.flags[k] = [...(r.flags[k] || []), '音声認識の確信度が低い']));
    r.ai_summary = itemsToSummary(r.items);
    r.confidence = Object.keys(r.flags).length ? 'low' : 'high';
    r.engine = opts.engine || 'local-rules';
  });
  return { results, unassigned };
}
