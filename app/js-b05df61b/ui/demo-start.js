// ワンタップ体験：架空の管理者として入り、すぐ触れるようにする（PINはもともと画面に出しているデモ用のもの）。
import { app, setSession } from '../app.js';
import { audit } from '../store.js';
import { unlockAudio } from '../adapters/concierge.js';
import { toast } from './dom.js';
import { isDemo, switchMode } from '../mode.js';

export async function startDemo() {
  unlockAudio();
  // 紹介ページなどから押された時は、先にデモモードへ切り替える
  if (!isDemo) return switchMode('demo', '#/login');
  const staff = app.data.staff.find((s) => s.staff_id === 'S900' && s.admin);
  const site = app.data.sites.find((s) => s.site_id === 'demo-hidamari');
  // 復元したデータなど、デモの職員がいない時は通常のログインへ
  if (!staff || !site) { toast('デモの職員が見つかりません。職員を選んでログインしてください。', 'error'); app.go('/login'); return; }
  setSession({ staff_id: staff.staff_id, site_id: site.site_id, admin: true, at: new Date().toISOString() });
  await audit('login', { via: 'demo' }, staff.staff_id);
  app.justLoggedIn = true;
  const next = app.afterLogin && app.afterLogin !== '/login' ? app.afterLogin : '/home';
  app.afterLogin = null;
  app.go(next);
}
