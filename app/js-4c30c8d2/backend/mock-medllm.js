// 擬似MedLLM：本物につなぐまでの代役。さくらのAI Engine と同じ形（OpenAI互換の応答）を返すので、
// アプリも中継サーバーも、本物に切り替える時に直す所がない。通信はせず、費用もかからない。
//  ・本物と同じ「抜き出して、分類する」仕事だけをする。診断や助言は返さない
//  ・考える時間も本物に近づける（操作の感じを確かめるため）
//  ・faults を入れると、わざと落とす・数字を変える・余計な判断を足す。職員が黄色の警告に気づく練習に使う
import { summarizeHandoff } from '../core/summarizer.js';

export const MOCK_MODEL = '擬似MedLLM（練習用）';
const tokensOf = (s) => Math.ceil(String(s).length * 0.9);
const first = (s) => String(s).split(/[。！？!?\n]/).map((x) => x.trim()).filter(Boolean)[0] || String(s).trim();

function handoff({ tokens, text }) {
  const people = tokens.map((t) => ({ resident_id: t, display_name: `[${t}]` }));
  const { results } = summarizeHandoff(text, people);
  return { results: results.map((r) => ({ token: r.resident_id, items: r.items, low_confidence: Object.keys(r.flags || {}) })) };
}
function health({ answers }) {
  const points = answers.map((a) => ({ id: a.id, summary: first(a.answer) }));
  const follow = points.filter((p) => answers.find((a) => a.id === p.id)?.follow);
  const pick = [...new Set((follow.length ? follow : points.slice(0, 2)).map((p) => p.summary))];
  return { points, summary: `${pick.join('。')}。` };
}
const FAULTS = [
  (out) => { const r = out.results?.find((x) => Object.keys(x.items).length > 1); if (r) delete r.items[Object.keys(r.items).at(-1)]; return !!r; },
  (out) => { for (const r of out.results || []) for (const k of Object.keys(r.items)) if (/\d割/.test(r.items[k])) { r.items[k] = r.items[k].replace(/(\d)割/, (_, d) => `${d === '3' ? 8 : 3}割`); return true; } return false; },
  (out) => { const r = out.results?.[0]; if (!r) return false; r.items.condition_change = `${r.items.condition_change ? `${r.items.condition_change}、` : ''}受診をお勧めします`; return true; },
];

/** 擬似の応答を1件作る。body は本物へ送るものと同じ。 */
export function mockCompletion(body, { faults = false, turn = 0 } = {}) {
  const system = body.messages[0].content;
  const user = body.messages.at(-1).content;
  const data = JSON.parse(user);
  const out = Array.isArray(data.answers) ? health(data) : handoff(data);
  if (faults && out.results) for (let i = 0; i < FAULTS.length; i++) if (FAULTS[(turn + i) % FAULTS.length](out)) break;
  const content = JSON.stringify(out);
  const prompt = tokensOf(system) + tokensOf(user);
  const completion = tokensOf(content) + 350; // 考える分を含む
  return { id: `mock-${turn}`, object: 'chat.completion', model: MOCK_MODEL, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }], usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion } };
}

export function mockTransport({ delay = true, faults = () => false, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let turn = 0;
  return async (body, { signal } = {}) => {
    const json = mockCompletion(body, { faults: await faults(), turn: turn++ });
    if (delay) await sleep(Math.min(6500, 1800 + json.usage.completion_tokens * 4));
    if (signal?.aborted) throw Object.assign(new Error('中断'), { name: 'AbortError' });
    return { status: 200, json };
  };
}
