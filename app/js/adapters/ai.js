// AI処理の切り替え。local = 端末内ルール版 / gateway = 国産医療LLM（Weblab-MedLLM 等。さくらのAI Engine経由）
// 外部へ送るのは「氏名を記号にした本文」だけ。結果は端末で記号を名前に戻す。
import { loadSettings } from '../settings.js';
import { summarizeHandoff, itemsToSummary } from '../core/summarizer.js';
import { maskNames } from '../core/mask.js';
import { CATEGORY_KEYS } from '../core/categories.js';
import { callGateway } from './gateway.js';

export async function summarize(text, residents, staff, opts = {}) {
  const engine = opts.engine || loadSettings().summarizer;
  const local = summarizeHandoff(text, residents, { engine: 'local-rules', lowAsrConfidence: opts.lowAsrConfidence, staff });
  if (engine !== 'gateway') return { ...local, engine: 'local-rules' };
  const masked = maskNames(text, residents, staff);
  try {
    const r = await callGateway('/v1/summarize', { json: { text: masked.text, tokens: Object.keys(masked.map), categories: CATEGORY_KEYS, task: 'handoff' }, timeout: 60000 });
    const results = (r.results || [])
      .filter((x) => masked.map[x.token])
      .map((x) => {
        const items = {};
        CATEGORY_KEYS.forEach((k) => x.items?.[k] && (items[k] = String(x.items[k])));
        const flags = {};
        (x.low_confidence || []).forEach((k) => (flags[k] = ['AIの確信度が低い']));
        // 端末ルール版の「要確認」も重ねる（安全側に倒す）
        const loc = local.results.find((l) => l.resident_id === masked.map[x.token]);
        if (loc) Object.entries(loc.flags).forEach(([k, v]) => (flags[k] = [...(flags[k] || []), ...v]));
        return { resident_id: masked.map[x.token], source_text: loc?.source_text || '', items, flags, ai_summary: itemsToSummary(items), confidence: Object.keys(flags).length ? 'low' : 'high', engine: r.model || 'medllm' };
      });
    // 外部AIが一部の利用者分だけ返した場合は、抜けた分を端末ルール版で補う（欠落させない）
    const returned = new Set(results.map((x) => x.resident_id));
    local.results.filter((l) => !returned.has(l.resident_id)).forEach((l) => {
      results.push({ ...l, flags: { ...l.flags, not_applicable: [...(l.flags.not_applicable || []), '外部AIの結果に含まれなかったため端末内で整理しました'] }, confidence: 'low' });
    });
    return { results: results.length ? results : local.results, unassigned: local.unassigned, engine: r.model || 'medllm', masked: true };
  } catch (e) {
    return { ...local, engine: 'local-rules', fallback: e.message };
  }
}
