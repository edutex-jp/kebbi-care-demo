// 音声認識の「確定」結果をつなぐ。
// Android の Chrome などでは、同じ発話が「山田さん」→「山田さんは朝食」→「山田さんは朝食8割」と
// 伸びながら何度も確定として届くことがある。そのまま足すと文章が重複するため、伸びた時は置き換える。
const plain = (s) => String(s || '').replace(/[\s。、]/g, '');

/**
 * text: いまの全文、chunk: 新しく確定した文、prev: { chunk, at } 直前に足した文
 * 戻り値 { text, prev }。手で直された後（末尾が直前の文と違う時）は置き換えない。
 */
export function appendFinal(text, chunk, prev = null, now = Date.now(), windowMs = 4000) {
  const add = String(chunk || '').trim().replace(/。$/, '');
  const base = String(text || '');
  if (!add) return { text: base, prev };
  if (prev?.chunk && now - prev.at < windowMs && base.endsWith(prev.chunk)) {
    if (plain(add) === plain(prev.chunk)) return { text: base, prev: { chunk: prev.chunk, at: now } };
    if (plain(add).startsWith(plain(prev.chunk))) {
      return { text: base.slice(0, base.length - prev.chunk.length) + add, prev: { chunk: add, at: now } };
    }
  }
  return { text: base ? `${base.replace(/。$/, '')}。${add}` : add, prev: { chunk: add, at: now } };
}
