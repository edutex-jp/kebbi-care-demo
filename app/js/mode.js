// デモモードと実証モード。画面は同じでも、保存先・設定・ログインを完全に分ける。
//  demo  : これまでの体験版（架空のデータ・この端末の中だけ）
//  pilot : 登録した端末と、顔か番号のログインで使う。記録はGoogleドライブと同期する
// 切り替える時は必ず画面を読み込み直し、片方のデータがもう片方に残らないようにする。
const KEY = 'kc.mode';
function read() {
  try {
    const asked = new URLSearchParams(globalThis.location?.search || '').get('mode');
    if (asked === 'demo' || asked === 'pilot') { localStorage.setItem(KEY, asked); return asked; }
    const v = localStorage.getItem(KEY);
    return v === 'demo' || v === 'pilot' ? v : '';
  } catch { return ''; }
}
export const mode = read();
export const isPilot = mode === 'pilot';
export const isDemo = mode === 'demo';
export function switchMode(next, hash = '#/login') {
  try { localStorage.setItem(KEY, next); sessionStorage.removeItem('kcm.session'); sessionStorage.removeItem('kcp.session'); sessionStorage.removeItem('kcp.session.v1'); } catch { /* 保存できない端末では、今回だけの切り替えになる */ }
  const url = new URL(location.href);
  url.search = '';
  url.hash = hash;
  history.replaceState(null, '', url);
  location.reload();
}
