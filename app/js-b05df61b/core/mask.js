// 個人情報マスク：外部LLMへ送る前に氏名などを伏せ、戻ってきた結果を元に戻す。
// 名前を探す部品は names.js、伏せ字と送信前の検査は privacy.js。端末と中継サーバーで同じものを使う。
export { nameRegex, foldKanji, buildNameIndex, unmaskTokens } from './names.js';
export { maskForAi as maskNames, isSafeToSend as safeToSend, findLeaks, hideDetails } from './privacy.js';
export function countBlocked() {
  try {
    const key='kcm.privacy.blocked';
    localStorage.setItem(key,String(1+(Number(localStorage.getItem(key))||0)));
  } catch { /* local storage can be unavailable */ }
}
