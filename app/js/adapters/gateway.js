// 音声ゲートウェイ（外部API連携の口）へのクライアント。
// アプリ → ゲートウェイ → エーアイ／AmiVoice／医療LLM／Qbit rPPG。APIキーはゲートウェイ側だけが持つ。
import { loadSettings, gatewayToken } from '../settings.js';
import { isPilot } from '../mode.js';

export class GatewayError extends Error {}

export function gatewayConfigured() {
  return !!loadSettings().gatewayUrl;
}

export async function callGateway(path, { method = 'POST', json, body, headers = {}, timeout = 30000, expect = 'json', signal } = {}) {
  // 実証モードの外部連携は、登録した端末のログインを確かめる中継サーバーだけを通す
  if (isPilot) {
    if (path !== '/v1/stt') throw new GatewayError('実証モードでは使わない連携です。');
    const { api } = await import('../pilot/api.js');
    return api('/v1/ai/stt', { method, body, headers: { 'content-type': headers['Content-Type'] || body?.type || 'audio/webm' }, timeout, signal });
  }
  const base = loadSettings().gatewayUrl.replace(/\/+$/, '');
  if (!base) throw new GatewayError('ゲートウェイのURLが未設定です（管理 → 外部API連携）。');
  let target;
  try { target = new URL(base); } catch { throw new GatewayError('ゲートウェイURLを確認してください。'); }
  if (!['https://api-care-stg.edutex.co.jp','https://api-care.edutex.co.jp'].includes(base) ||
      target.origin !== base) throw new GatewayError('会社の接続先を確認してください。');
  const tok = gatewayToken.get();
  if ((path.startsWith('/v1/roster/')||['/v1/summarize','/v1/health-summary','/v1/language'].includes(path)) && !tok)
    throw Object.assign(new GatewayError('職員のログインが必要です'),{code:'login_required'});
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const h = { ...headers };
  if (tok) h.Authorization = `Bearer ${tok}`;
  if (json !== undefined) h['Content-Type'] = 'application/json';
  try {
    const res = await fetch(base + path, { method, redirect: 'error', headers: h, body: json !== undefined ? JSON.stringify(json) : body, signal: ctrl.signal });
    if (!res.ok) {
      let code;
      try { code = (await res.json()).code; } catch { /* no raw server error */ }
      const safe = ['llm_rate_limited','llm_timeout','llm_invalid_output','llm_unavailable','llm_truncated','llm_budget','privacy_block'];
      const e = new GatewayError('中継サーバーで処理できませんでした');
      e.code = res.status === 401 ? 'login_required' : safe.includes(code) ? code : 'llm_unavailable';
      throw e;
    }
    return await (expect === 'blob' ? res.blob() : res.json());
  } catch (e) {
    if (e.name === 'AbortError') throw Object.assign(new GatewayError('時間切れです'), {code:'llm_timeout'});
    throw e instanceof GatewayError ? e : new GatewayError('中継サーバーに接続できません');
  } finally {
    signal?.removeEventListener('abort', cancel);
    clearTimeout(timer);
  }
}

export const gatewayHealth = () => callGateway('/health', { method: 'GET', timeout: 8000 });
