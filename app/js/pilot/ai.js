// 実証モードのAI整理。先に端末のルール版で整理した結果を出し、AIの結果は照合してから重ねる。
//  1. 登録名を記号に、ほかの個人情報を伏せ字にする（core/privacy.js）
//  2. 伏せきれない語があれば送らない
//  3. 返ってきた結果を、話した内容と照合する（core/ai-guard.js：落とした項目・数字・打ち消し・重大な言葉）
import { api, messageOf } from './api.js';
import { features } from './features.js';
import { maskNames, countBlocked } from '../core/mask.js';
import { reconcile } from '../core/ai-guard.js';
import { prepareHealth, reviewHealthDraft, validAnswers } from '../core/health-draft.js';

export const aiOn = () => features.llm.mode === 'mock' || features.llm.mode === 'real';
export const aiName = () => (features.llm.mode === 'real' ? 'Weblab-MedLLM' : features.llm.mode === 'mock' ? '擬似MedLLM（練習用）' : '端末内のルール版');

export async function aiHandoff(local, text, residents, staff, { signal, approve } = {}) {
  const masked = maskNames(text, residents, staff);
  const tokens = Object.keys(masked.map).filter((t) => masked.text.includes(`[${t}]`));
  if (masked.blocked || !tokens.length) { countBlocked(); return { skipped: true, sent: '', reason: tokens.length ? `伏せきれない語があるため、AIへは送りませんでした（${masked.reasons.join('・')}）。` : '利用者のお名前が見つからないため、AIへは送りませんでした。' }; }
  if (features.llm.confirm && !(await approve?.(masked.text))) return { skipped: true, sent: '', reason: 'AIへは送らず、端末の中で整理しました。' };
  try {
    const r = await api('/v1/ai/summarize', { method: 'POST', json: { text: masked.text, tokens }, timeout: 100000, signal });
    return { results: reconcile(local, r, masked.map, residents), engine: r.model, ms: r.ms, sent: masked.text };
  } catch (e) {
    if (e.name === 'AbortError') return { skipped: true, sent: '', reason: '' };
    return { skipped: true, sent: e.code === 'privacy_block' ? '' : masked.text, reason: messageOf(e.code) || e.message };
  }
}

/** 健康チェックの要点。要フォローの印は、端末の判定から変えない。 */
export async function aiHealth(answers, residents, staff, { signal } = {}) {
  if (!aiOn()) return null;
  try {
    const rows = prepareHealth(answers, residents, staff);
    if (!validAnswers(rows)) return null;
    const r = await api('/v1/ai/health', { method: 'POST', json: { answers: rows }, timeout: 100000, signal });
    const checked = reviewHealthDraft(rows, r);
    return { points: checked.points, summary: checked.summary, model: r.model, at: new Date().toISOString() };
  } catch { return null; }
}
