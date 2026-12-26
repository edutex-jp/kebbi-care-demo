// 実証モードの通信。つなぎ先は config.json の pilotApi で決まる。
//  空の時 … この端末の中で、本番と同じ中継サーバーのコードを動かす。どの端末でも、設定なしで使える
//           driveApi があれば、管理DBの「Googleドライブに接続する」を押した時だけ、AWS の中継サーバーとやり取りする（local.js）
//  URL の時 … いつもつなぐ：AWS の中継サーバー → Googleドライブ・さくらのAI Engine
import { setFeatures } from './features.js';

const DEVICE = 'kcp.device', SESSION = 'kcp.session';
const messages = {
  offline: '電波が届きません。記録はこの端末に残り、つながると自動で送ります。',
  server: '中継サーバーで処理できませんでした。少し待って、もう一度お試しください。',
  origin: 'このアドレスからは使えません。会社の案内にあるアドレスで開いてください。',
  llm_rate_limited: 'AIが混み合っています。端末の中で整理しました。', llm_timeout: 'AIから時間内に返事がありませんでした。端末の中で整理しました。', llm_truncated: 'AIの返事が途中で切れました。端末の中で整理しました。',
  llm_invalid_output: 'AIの返事を確認できませんでした。端末の中で整理しました。', llm_unavailable: 'AIにつながりませんでした。端末の中で整理しました。', llm_key: 'AIの鍵を確認できません。管理者にお知らせください。',
  llm_budget: '今月のAIの利用上限に届きました。端末の中で整理します。', llm_off: 'AIは止めています。端末の中で整理しました。', privacy_block: '伏せきれない語があるため、AIへは送らず端末の中で整理しました。',
};
export class ApiError extends Error {
  constructor(code, message, status, data = {}) { super(message || messages[code] || messages.server); this.code = code; this.status = status; this.data = data; }
}
export const messageOf = (code) => messages[code] || '';

const store = { get: (box, k) => { try { return box.getItem(k) || ''; } catch { return ''; } }, set: (box, k, v) => { try { v ? box.setItem(k, v) : box.removeItem(k); } catch { /* 保存できない端末 */ } } };
let session = store.get(globalThis.sessionStorage, SESSION);
export const deviceToken = { get: () => store.get(localStorage, DEVICE), set: (v) => store.set(localStorage, DEVICE, v) };
export const sessionToken = { get: () => session, set: (v) => { session = v || ''; store.set(sessionStorage, SESSION, session); if (!session) setFeatures(null); } };

let config = null;
export async function pilotConfig() {
  if (config) return config;
  let c = {};
  try { const r = await fetch('config.json', { cache: 'no-cache' }); if (r.ok) c = await r.json(); } catch { /* 電波がない時は、前に覚えたつなぎ先を使う */ }
  const saved = store.get(localStorage, 'kcp.api');
  const api = typeof c.pilotApi === 'string' ? c.pilotApi.replace(/\/+$/, '') : saved;
  const driveApi = api ? '' : typeof c.driveApi === 'string' ? c.driveApi.replace(/\/+$/, '') : store.get(localStorage, 'kcp.drive');
  for (const u of [api, driveApi]) if (u && !/^https:\/\/[a-z0-9.-]+(?::\d+)?$|^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(u)) throw new ApiError('config', 'つなぎ先の設定を確認してください（config.json）。');
  store.set(localStorage, 'kcp.api', api);
  store.set(localStorage, 'kcp.drive', driveApi);
  // 練習だけの公開先（GitHub Pages など）から、ドライブとつながる画面へ案内するアドレス
  const drive = !api && /^https:\/\/[a-z0-9.-]+\/$/.test(c.pilotUrl || '') ? c.pilotUrl : '';
  config = { api, trial: !api, drive, driveApi };
  return config;
}

let local = null;
/** この端末の中の中継サーバー（練習の入れ物と、つないだ後のドライブの控え）。 */
export const localService = () => (local ||= import('./local.js').then(async (m) => m.startLocal((await pilotConfig()).driveApi)));
const localHandle = async (req) => (await localService()).handle(req);

/** 中継サーバーを1回呼ぶ。戻り値はJSON（expect: 'bytes' の時は { bytes, mime, size, version }）。 */
export async function api(path, { method = 'GET', json, body, headers = {}, timeout = 30000, expect = 'json', signal } = {}) {
  const { api: base, trial: inside } = await pilotConfig();
  const h = { ...headers, ...(deviceToken.get() ? { 'x-kc-device': deviceToken.get() } : {}), ...(session ? { authorization: `Bearer ${session}` } : {}), ...(json !== undefined ? { 'content-type': 'application/json' } : {}) };
  const data = json !== undefined ? JSON.stringify(json) : body;
  let res;
  if (inside) {
    const [p, q = ''] = path.split('?');
    const bytes = data === undefined ? null : typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Blob ? new Uint8Array(await data.arrayBuffer()) : data;
    const out = await localHandle({ method, path: p, query: Object.fromEntries(new URLSearchParams(q)), headers: h, body: bytes, ip: 'local' });
    if (signal?.aborted) throw new DOMException('中断', 'AbortError');
    res = { status: out.status, json: out.json, bytes: out.bytes, mime: out.mime, header: (k) => out.headers?.[k] };
  } else {
    const ctrl = new AbortController();
    const cancel = () => ctrl.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, timeout);
    try {
      const r = await fetch(base + path, { method, headers: h, body: data, signal: ctrl.signal, redirect: 'error', cache: 'no-store' });
      const isJson = (r.headers.get('content-type') || '').includes('json');
      res = { status: r.status, json: isJson ? await r.json().catch(() => null) : null, bytes: isJson ? null : new Uint8Array(await r.arrayBuffer()), mime: r.headers.get('content-type'), header: (k) => r.headers.get(k) };
    } catch (e) {
      if (signal?.aborted) throw new DOMException('中断', 'AbortError');
      throw new ApiError(ctrl.signal.aborted ? 'timeout' : 'offline', ctrl.signal.aborted ? '時間内に返事がありませんでした。' : '', 0);
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
  }
  if (res.status >= 200 && res.status < 300) return expect === 'bytes' ? { bytes: res.bytes, mime: res.mime, size: Number(res.header('x-kc-size')) || res.bytes?.length || 0, version: res.header('x-kc-version') } : res.json;
  const err = new ApiError(res.json?.code || 'server', res.json?.message, res.status, res.json || {});
  if (err.code === 'login' || err.code === 'device') globalThis.dispatchEvent?.(new CustomEvent('kc-signed-out', { detail: err }));
  throw err;
}
