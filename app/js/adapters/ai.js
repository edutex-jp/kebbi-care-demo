// AI処理の切り替え。local = 端末内ルール版 / gateway = 国産医療LLM（Weblab-MedLLM 等。さくらのAI Engine経由）
// 外部へ送るのは「氏名を記号にした本文」だけ。結果は端末で記号を名前に戻す。
import { reconcile } from '../core/ai-guard.js';
import { loadSettings } from '../settings.js';
import { summarizeHandoff } from '../core/summarizer.js';
import { maskNames, countBlocked } from '../core/mask.js';
import { CATEGORY_KEYS } from '../core/categories.js';
import { callGateway } from './gateway.js';

export async function summarize(text, residents, staff, opts = {}) {
  const engine = opts.engine || loadSettings().summarizer;
  const local = summarizeHandoff(text, residents, { engine: 'local-rules', lowAsrConfidence: opts.lowAsrConfidence, staff });
  if (engine !== 'gateway') return { ...local, engine: 'local-rules' };
  const masked = maskNames(text, residents, staff);
  if (masked.blocked || !Object.keys(masked.map).length) {
    countBlocked();
    return {...local,engine:'local-rules',fallback:'送信を保留しました。伏せ字と対象者をご確認ください'};
  }
  try {
    if (!opts.approve || await opts.approve(masked.text)!==true)
      return {...local,engine:'local-rules',fallback:'外部には送信していません'};
    if (opts.signal?.aborted) return local;
    const r = await callGateway('/v1/summarize', { json: { text: masked.text, tokens: Object.keys(masked.map), categories: CATEGORY_KEYS, task: 'handoff' }, timeout: 100000, signal: opts.signal });
    const results = reconcile(local, r, masked.map, residents);
    return { results: results.length ? results : local.results, unassigned: local.unassigned, engine: r.model || 'medllm', masked: true };
  } catch (e) {
    return { ...local, engine: 'local-rules', fallback: e.code || 'llm_unavailable' };
  }
}
