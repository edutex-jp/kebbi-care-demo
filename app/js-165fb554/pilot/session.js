// 実証モードのログイン・ログアウト。だれが使っているかは、中継サーバーが出した引換券で決まる。
import { api, sessionToken, deviceToken } from './api.js';
import { startSync, stopSync, syncNow, syncState } from './sync.js';
import { purgeLocal } from '../store.js';
import { app, setSession } from '../app.js';

export const isResidentSession = () => app.session?.role === 'resident';
export async function openSession(ticket) {
  const r = await api('/v1/auth/confirm', { method: 'POST', json: { ticket } });
  sessionToken.set(r.session);
  const staff = r.me.kind === 'staff';
  await startSync(staff ? r.me.id : '');
  await app.refresh();
  setSession({ role: r.me.kind, staff_id: staff ? r.me.id : '', resident_id: staff ? '' : r.me.id, site_id: r.site.id, admin: false, method: r.method, expires: r.expires, at: new Date().toISOString() });
  return r;
}
/** 管理コードを確かめ、30分だけ管理の画面を開けるようにする。 */
export async function elevate(code) {
  const r = await api('/v1/auth/elevate', { method: 'POST', json: { code } });
  sessionToken.set(r.session);
  setSession({ ...app.session, admin: true, admin_until: r.admin_until });
}
export const adminOpen = () => !!app.session?.admin && Date.parse(app.session.admin_until || 0) > Date.now();

/** 記録を送り終えてから、この端末の記録と名簿を消してログアウトする。 */
export async function closeSession({ send = true } = {}) {
  if (send && sessionToken.get()) await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 6000))]);
  const left = syncState.waiting;
  stopSync();
  sessionToken.set('');
  setSession(null);
  await purgeLocal().catch(() => {});
  await app.refresh().catch(() => {});
  return left;
}
/** 画面を開き直した時に、前のログインの続きから始める。 */
export async function resumeSession() {
  if (!app.session || !sessionToken.get() || !deviceToken.get()) { setSession(null); sessionToken.set(''); await purgeLocal().catch(() => {}); await app.refresh().catch(() => {}); return false; }
  try { await startSync(app.session.staff_id); await app.refresh(); return true; }
  catch (e) {
    if (e.code === 'offline' || e.code === 'timeout' || e.code === 'drive_busy') return true; // 電波がなくても、この端末に残っている記録で続けられる
    await closeSession({ send: false });
    return false;
  }
}

