// 練習用の中継サーバー。AWSで動くものと同じコード（js/backend/service.js）を、この端末の中で動かす。
// 名簿・記録・顔写真はこの端末の IndexedDB だけに置き、外へは何も送らない。
import { createService } from '../backend/service.js';
import { createLocalRepo, kvState } from '../backend/local-repo.js';
import { trialSeed } from '../backend/trial-seed.js';
import { randomId } from '../backend/crypto.js';

import { TRIAL_ADMIN, TRIAL_CODE } from './trial-info.js';
const DB = 'kebbi-care-trial';
let dbp;
const open = () => (dbp ||= new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }));
const run = async (mode, fn) => { const db = await open(); return new Promise((ok, no) => { const t = db.transaction('kv', mode); const r = fn(t.objectStore('kv')); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }); };
const kv = { get: (k) => run('readonly', (s) => s.get(k)), set: (k, v) => run('readwrite', (s) => s.put(v, k)), del: (k) => run('readwrite', (s) => s.delete(k)), keys: async (p = '') => (await run('readonly', (s) => s.getAllKeys())).filter((k) => String(k).startsWith(p)) };

export async function startTrial() {
  let signKey = await kv.get('signKey');
  if (!signKey) { signKey = randomId() + randomId() + randomId(); await kv.set('signKey', signKey); }
  const state = kvState(kv);
  const service = createService({ repo: createLocalRepo(kv, { seed: trialSeed }), state, secrets: async () => ({ signKey, adminCode: TRIAL_ADMIN, llmKey: '' }), options: { trial: true, allowBrowserStt: true } });
  await service.ready();
  return {
    handle: async (req) => {
      // 練習用の登録番号は、いつでも同じものを使えるようにする
      if (req.path === '/v1/device/register' && req.body) { const b = JSON.parse(new TextDecoder().decode(req.body)); if (String(b.code || '').replace(/\D/g, '') === TRIAL_CODE.replace(/\D/g, '')) req = { ...req, body: new TextEncoder().encode(JSON.stringify({ admin_code: TRIAL_ADMIN, label: b.label })) }; }
      return service.handle(req);
    },
    /** 練習のデータを、最初の状態に戻す。 */
    reset: async () => { for (const k of await kv.keys()) await kv.del(k); },
  };
}
