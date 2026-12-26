import { CATEGORY_KEYS } from './categories.js';
import { unmaskTokens } from './mask.js';
import { itemsToSummary, NOTE_OTHER } from './summarizer.js';

const digit = '〇一二三四五六七八九';
function numberOf(word) {
  let part = 0, total = 0;
  for (const ch of word.replaceAll('零', '〇')) {
    const unit = {十:10, 百:100, 千:1000}[ch];
    if (unit) { total += (part || 1) * unit; part = 0; }
    else part = part * 10 + digit.indexOf(ch);
  }
  return String(total + part);
}
function normalizedNumbers(value) {
  return String(value).normalize('NFKC').toLowerCase()
    .replace(/[零〇一二三四五六七八九十百千]+(?=[点.割分度回錠時名人本日杯個枚滴ミリ分秒年月]|ml|mg|cc|kg|%)/g, numberOf)
    .replace(/(\d)点(?=\d)/g,'$1.').replace(/ミリリットル/g,'ml').replace(/ミリグラム/g,'mg');
}
export function quantities(value) {
  const normalized=normalizedNumbers(value).replace(/\[[^\]]+\]/g,'');
  return [...normalized.matchAll(/([+-]?\d+(?:\.\d+)?)\s*(ml|mg|kg|cc|°c|mmhg|割|度|回|錠|時|分|秒|年|月|日|人|杯|本|枚|個|滴|%|g|l)?/g)]
    .map(([,n,u]) => String(Number(n)) + (u === '°c' ? '度' : u || ''));
}

const important = /転倒|転落|出血|骨折|打撲|発熱|嘔吐|下血|誤薬|飲み忘れ|誤嚥|むせ|呼吸|意識|けいれん|痙攣|急変|救急|離設/g;
function events(s) {
  const events = new Map();
  for (const m of s.matchAll(important)) {
    const rest = s.slice(m.index + m[0].length).split(/[。！？、,\n]/)[0];
    const negative = /^(?:(?:・|と|及び)(?:転倒|発熱|転落|出血|嘔吐))*(?:は|が|も|を|の様子は|して|し|されて|を認め|が見られ|は見られ|\s)*(?:ありません|なし|無し|無い|ない|なかった|ません|いない|いません|せず|ず)/.test(rest);
    events.set(m[0], (events.get(m[0]) || 0) | (negative ? 1 : 2));
  }
  return events;
}
export function differences(source, draft) {
  const warnings = [];
  const left = quantities(source);
  for (const n of quantities(draft)) {
    const i = left.indexOf(n);
    if (i === -1) warnings.push('原文にない数値です');
    else left.splice(i,1);
  }
  if (left.length) warnings.push('原文の数値が抜けています');
  const a = events(source), b = events(draft);
  for (const w of new Set([...a.keys(), ...b.keys()])) {
    if (!b.has(w)) warnings.push(w + 'の記載が抜けています');
    else if (!a.has(w)) warnings.push('原文にない記載です（' + w + '）');
    else if (a.get(w) !== b.get(w)) warnings.push(w + 'の打ち消しが変わっています');
  }
  return [...new Set(warnings)];
}
export const judgment = /診断|治療|疑[いわ]|可能性|受診|受療|受けてくださ|病気|疾患|症候|症状から|[一-龯]{2,}(?:症|病|炎)|必要です|お勧め|推奨|緊急|重篤|軽症|救急車|投与|増量|減量|処方|服用して|中止して|異常なしと判断|問題ありません/;

// A bag of quantities cannot distinguish a swap between meals or times.
function evidenceKey(value){
  return normalizedNumbers(value).replace(/[\s、。／/,]+/g,'');
}
function hasEvidence(local,k,text){
  const key=evidenceKey(text);
  if(!key)return false;
  if(local.items[k])return evidenceKey(local.items[k])===key;
  // A newly suggested category must use a complete source segment. Never
  // accept an arbitrary substring that could omit a qualifier or negation.
  return local.source_text.split(/[。！？!?\n]/).some(part=>evidenceKey(part)===key);
}

// Use local segmentation as the only authority on who is represented in the draft.
export function reconcile(local, remote, map, residents) {
  return local.results.map(loc => {
    const rows = (remote.results || []).filter(x => x && Object.hasOwn(map,x.token) && map[x.token] === loc.resident_id);
    const flags = structuredClone(loc.flags);
    const items = {};
    const warn = (k,w) => { const f = flags[k] ||= []; if (!f.includes(w)) f.push(w); };
    if (rows.length !== 1 || !rows[0].items) {
      for (const k of Object.keys(loc.items)) warn(k,'AIの対象者を照合できず、端末内で整理しました');
      return {...loc, flags, confidence:'low'};
    }
    const row = rows[0];
    for (const k of CATEGORY_KEYS) {
      const v = typeof row.items[k] === 'string' ? row.items[k].trim() : '';
      if (!v) {
        if (loc.items[k]) {
          items[k] = loc.items[k];
          warn(k,'AIの結果になかったため、端末の整理結果を表示しています');
        }
        continue;
      }
      if (row.low_confidence?.includes(k)) warn(k,'AIの確信度が低い');
      let text = unmaskTokens(v,map,residents);
      if (/\[R\d+\]/.test(v)) warn(k,NOTE_OTHER);
      const bad = differences(loc.source_text,text).filter(w=>w.startsWith('原文にない')||w.includes('打ち消し'));
      if (loc.items[k]) {
        const changed=differences(loc.items[k],text);
        if (changed.some(w=>w.includes('数値'))) bad.push('この区分の数値を確認してください');
        bad.push(...changed.filter(w=>w.includes('記載が抜けています')));
      }
      if (judgment.test(text) && !loc.source_text.includes(text)) bad.push('医療上の判断を含む案を除きました');
      if (/\[(?:R|S)[^\]]*\]/.test(text)) bad.push('記号を確認してください');
      if (!hasEvidence(loc,k,text)) bad.push('原文と表現や順序が異なるため、端末の整理結果を表示しています');
      else if (!loc.items[k]) warn(k,'AIが新たに提案した区分です。重複や対象者を確認してください');
      if (bad.length) {
        text = loc.items[k] || '';
        for (const why of bad) warn(text ? k : Object.keys(loc.items)[0] || 'not_applicable',why);
      }
      if (text) items[k] = text;
    }
    const missing = differences(loc.source_text, Object.values(items).join('。'));
    if (missing.length) {
      for (const k of Object.keys(loc.items)) {
        items[k] = loc.items[k];
        for (const detail of missing) warn(k,detail);
      }
    }
    return {...loc, items, flags, confidence: Object.keys(flags).length ? 'low' : 'high',
      ai_summary:itemsToSummary(items), engine:remote.model || 'medllm'};
  });
}
