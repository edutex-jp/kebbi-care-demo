// 署名・暗号の部品。ブラウザとNode（AWS Lambda）の両方で動くよう、WebCrypto だけを使う。
const te = new TextEncoder();
const td = new TextDecoder();
export const toBytes = (v) => (typeof v === 'string' ? te.encode(v) : v instanceof Uint8Array ? v : new Uint8Array(v));
export const toText = (v) => td.decode(v);
export function b64url(bytes) {
  let s = '';
  const b = toBytes(bytes);
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function unb64url(s) {
  const bin = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
const subtle = () => globalThis.crypto.subtle;
export async function sha256Hex(data) {
  return [...new Uint8Array(await subtle().digest('SHA-256', toBytes(data)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const hmacKey = (secret, usage) => subtle().importKey('raw', toBytes(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);

/** 期限付きの署名トークン。中身は読めるので、秘密の値は入れない。 */
export async function signToken(secret, payload) {
  const body = b64url(JSON.stringify(payload));
  const sig = await subtle().sign('HMAC', await hmacKey(secret, 'sign'), te.encode(body));
  return `${body}.${b64url(new Uint8Array(sig))}`;
}
export async function readToken(secret, token, type, now = Date.now()) {
  try {
    const [body, sig, extra] = String(token || '').split('.');
    if (!body || !sig || extra !== undefined || body.length > 4096) return null;
    if (!await subtle().verify('HMAC', await hmacKey(secret, 'verify'), unb64url(sig), te.encode(body))) return null;
    const p = JSON.parse(toText(unb64url(body)));
    return p.t === type && Number.isFinite(p.exp) && p.exp > now ? p : null;
  } catch { return null; }
}

const aesKey = async (secret) => subtle().importKey('raw', await subtle().digest('SHA-256', te.encode(`seal:${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
/** 端末に預けるが、読まれたくない値（録音の送信先など）を包む。 */
export async function seal(secret, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), te.encode(JSON.stringify(value))));
  return `${b64url(iv)}.${b64url(data)}`;
}
export async function unseal(secret, token) {
  try {
    const [iv, data] = String(token || '').split('.');
    return JSON.parse(toText(await subtle().decrypt({ name: 'AES-GCM', iv: unb64url(iv) }, await aesKey(secret), unb64url(data))));
  } catch { return null; }
}

/** 数字の登録番号。片寄りのない乱数で作る。 */
export function randomDigits(n) {
  let out = '';
  while (out.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 250 && out.length < n) out += b % 10;
  return out;
}
export const randomId = (prefix = '') => prefix + b64url(crypto.getRandomValues(new Uint8Array(12)));
/** 長さと内容を、かかる時間から推測されないように比べる。 */
export async function sameSecret(a, b) {
  const [x, y] = await Promise.all([sha256Hex(`cmp:${a}`), sha256Hex(`cmp:${b}`)]);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
}
