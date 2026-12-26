// 前の版の画面が端末に残っていた時の受け皿。新しい入口を取り直して、開き直す（2回まで）。
const KEY = 'kcm-reopen';
let count = 0;
try { count = Number(sessionStorage.getItem(KEY)) || 0; sessionStorage.setItem(KEY, String(count + 1)); } catch { count = 2; }
if (count < 2) fetch(location.pathname, { cache: 'reload' }).catch(() => {}).then(() => location.reload());
