// Care Memory（端末内版）：IndexedDB に利用者IDで統合して保存する。
// 本番では gateway の /v1/records（国内クラウドのCare Memory）と同期する前提の同じ形のデータ。
import { DEMO_SITES, DEMO_RESIDENTS, DEMO_STAFF, DEMO_PIN, DEMO_HANDOFF_SCRIPTS, DEMO_CONCERNS, DEMO_HEALTH_ANSWERS } from './core/demo.js';
import { summarizeHandoff, extractItems, itemsToSummary } from './core/summarizer.js';
import { questionSet, summarizeAnswer } from './core/questions.js';

const DB_NAME = 'kebbi-care-mobile';
// デモ用の「夜勤職員が録音した申し送り」（合成音声。実在の職員の声ではない）
export const DEMO_AUDIO_SECONDS = { 'DEMO-AUDIO-hidamari': 34, 'DEMO-AUDIO-sakura': 20 };
const DB_VER = 2;
const STORES = ['sites', 'residents', 'staff', 'records', 'vitals', 'audit', 'meta', 'audio'];
const KEYS = { sites: 'site_id', residents: 'resident_id', staff: 'staff_id', records: 'id', vitals: 'id', audit: 'id', meta: 'key', audio: 'id' };

let dbp = null;
function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      STORES.forEach((s) => { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: KEYS[s] }); });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
const tx = async (store, mode, fn) => {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((v) => (out = v), reject);
    t.oncomplete = () => resolve(out);
    t.onerror = t.onabort = () => reject(t.error);
  });
};
const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

// 一部のWebKit環境ではIndexedDBにBlobを直接保存できない。既存のBlobも読める形にする。
async function audioForStorage(row) {
  const encode = async part => ({ mime: part.type || 'audio/webm', bytes: await part.arrayBuffer() });
  const out = { ...row };
  if (row.parts) out.parts = await Promise.all(row.parts.map(encode));
  if (row.blob) out.blob = await encode(row.blob);
  return out;
}
function audioForPlayback(row) {
  if (!row) return row;
  const decode = part => part?.bytes instanceof ArrayBuffer ? new Blob([part.bytes], { type: part.mime }) : part;
  if (row.parts) row.parts = row.parts.map(decode);
  if (row.blob) row.blob = decode(row.blob);
  return row;
}

export const db = {
  async all(store) {
    const rows = await tx(store, 'readonly', s => reqP(s.getAll()));
    return store === 'audio' ? rows.map(audioForPlayback) : rows;
  },
  async get(store, key) {
    const row = await tx(store, 'readonly', s => reqP(s.get(key)));
    return store === 'audio' ? audioForPlayback(row) : row;
  },
  async put(store, obj) {
    const row = store === 'audio' ? await audioForStorage(obj) : obj;
    return tx(store, 'readwrite', s => reqP(s.put(row)));
  },
  async putMany(store, list) {
    const rows = store === 'audio' ? await Promise.all(list.map(audioForStorage)) : list;
    return tx(store, 'readwrite', s => Promise.all(rows.map(o => reqP(s.put(o)))));
  },
  // 読み込み後に別タブが同じIDを追加しても、上書きせず一括して取り消す。
  addRecords(rows) {
    return tx('records', 'readwrite', s => Promise.all(rows.map(r => reqP(s.add(r)))));
  },
  del: (store, key) => tx(store, 'readwrite', (s) => reqP(s.delete(key))),
  clear: (store) => tx(store, 'readwrite', (s) => reqP(s.clear())),
};

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const uid = (prefix) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** 監査ログ（誰が・いつ・何をしたか）。 */
export async function audit(action, detail = {}, staff_id = '') {
  try { await db.put('audit', { id: uid('AU'), at: new Date().toISOString(), action, staff_id, ...detail }); }
  catch { /* 保存領域が使えない端末でも本処理は止めない */ }
}

// ---------------------------------------------------------------- 初期データ
export async function ensureSeed(force = false) {
  const seeded = await db.get('meta', 'seeded');
  if (!force) {
    if (seeded?.v === 2) return false;
    // 不明な形式のDBや復元データを初期化で上書きしない。
    if (seeded || (await Promise.all(STORES.map(s => tx(s, 'readonly', store => reqP(store.count()))))).some(Boolean))
      throw new Error('既存の記録を保護するため初期化を中止しました。データ形式を確認してください。');
  }
  const pinHash = await sha256(`kcm:${DEMO_PIN}`);
  const at = new Date().toISOString();
  const data = {
    sites: DEMO_SITES,
    residents: DEMO_RESIDENTS.map(r => ({ ...r, pin_hash: null })),
    staff: DEMO_STAFF.map(s => ({ ...s, pin_hash: pinHash })),
    records: buildDemoHistory(),
    vitals: buildDemoVitals(),
    audio: Object.entries(DEMO_AUDIO_SECONDS).map(([id, seconds]) => ({
      id, url: 'assets/voice/' + id.replace('DEMO-AUDIO-', 'demo_handoff_') + '.mp3', seconds, demo: true,
    })),
    meta: [{ key: 'seeded', v: 2, at, demo: true }],
    audit: [{ id: uid('AU'), at, action: 'demo_seed', staff_id: '', note: '架空データで初期化' }],
  };
  await replaceStores(data, force);
  return true;
}

function iso(daysAgo, hh, mm = 0) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hh, mm, 0, 0);
  return d.toISOString();
}

function buildDemoHistory() {
  const out = [];
  let n = 0;
  for (let day = 13; day >= 1; day--) {
    const script = DEMO_HANDOFF_SCRIPTS[day % DEMO_HANDOFF_SCRIPTS.length];
    const { results } = summarizeHandoff(script, DEMO_RESIDENTS);
    results.forEach((r) => {
      const res = DEMO_RESIDENTS.find((x) => x.resident_id === r.resident_id);
      const recorder = res.site_id === 'demo-sakura' ? 'S003' : day % 2 ? 'S001' : 'S002';
      const at = iso(day, 7, 5 + (n % 20));
      const played = res.site_id !== 'demo-sakura' && (day > 1 || n % 3) ? [{ staff_id: recorder === 'S001' ? 'S002' : 'S001', played_at: iso(day, 8, 35), mode: 'app' }] : [];
      out.push({
        id: `HO-D${String(++n).padStart(4, '0')}`, type: 'handover', site_id: res.site_id, resident_id: r.resident_id, staff_id: recorder, recorded_at: at,
        source_text: r.source_text, ai_summary: r.ai_summary, confirmed_text: r.ai_summary, items: r.items, flags: {}, playbacks: played, answers: [],
        input_seconds: 40 + ((n * 7) % 50), status: 'confirmed', engine: 'local-rules', demo: true, edited: n % 6 === 0, ...demoDraft(r.items, n % 6 === 0),
      });
    });
    // 健康アンケート：施設の利用者を日替わりで
    DEMO_RESIDENTS.filter((_, i) => (i + day) % 3 !== 0).forEach((res, i) => {
      const qs = questionSet(13 - day + i);
      const answers = qs.map((q, j) => {
        const every = DEMO_HEALTH_ANSWERS[q.id] || ['はい'];
        const calm = every.filter((x) => !summarizeAnswer(q, x).follow);
        const pool = DEMO_CONCERNS[res.resident_id]?.includes(q.id) || !calm.length ? every : calm;
        const a = pool[(day + i + j) % pool.length];
        const s = summarizeAnswer(q, a, { now: iso(day, 10) });
        return { id: q.id, question: q.theme, answer: a, summary: s.summary, score: s.score, follow: s.follow };
      });
      out.push({
        id: `HC-D${String(++n).padStart(4, '0')}`, type: 'health', site_id: res.site_id, resident_id: res.resident_id, staff_id: '', recorded_at: iso(day, 10, 10 + i * 3),
        answers, items: {}, playbacks: [], follow: answers.some((a) => a.follow), review: day > 3 ? { staff_id: 'S002', at: iso(day, 15, 0), memo: '本人に再確認した' } : null, session_index: 13 - day + i, demo: true,
      });
    });
  }
  // 通いの記録（日中の様子）。確定した人と別の職員が受け取った状態にしておく
  [['U1001', ['meal', 'bath', 'vital'], '昼食は全量食べました。入浴後に水分を200ミリ飲みました。体温36.4度です。'], ['U1004', ['pickup', 'training', 'meal'], '昼食8割、水分500ミリ。体操に参加し、笑顔が多く見られました。'], ['U1002', ['meal', 'activity', 'medicine'], '昼食は半分ほどでした。咳はありません。昼食後の薬は服用済みです。']].forEach(([rid, tasks, text], i) => {
    for (let day = 2 + i; day <= 12; day += 3) {
      const { items } = extractItems(text);
      const summary = itemsToSummary(items);
      out.push({ id: `HO-D${String(++n).padStart(4, '0')}`, type: 'handover', site_id: 'demo-hidamari', resident_id: rid, staff_id: 'S001', recorded_at: iso(day, 15, 40 + i * 5),
        source_text: text, ai_summary: summary, confirmed_text: summary, items, ai_items: { ...items }, flags: {}, playbacks: [{ staff_id: 'S002', played_at: iso(day, 16, 30), mode: 'app' }], answers: [], input_seconds: 48 + i * 9, status: 'confirmed', engine: 'local-rules', demo: true, edited: false,
        visit: { service: 'day', tasks, start_at: iso(day, 9, 30), end_at: iso(day, 15, 30), minutes: 360 } });
    }
  });
  // 今朝の夜勤からの申し送り（まだ誰も受け取っていない）
  const morning = new Date(Date.now() - 90 * 60e3).toISOString();
  [[DEMO_HANDOFF_SCRIPTS[0], 'S002', 'DEMO-AUDIO-hidamari'], [DEMO_HANDOFF_SCRIPTS[3], 'S003', 'DEMO-AUDIO-sakura']].forEach(([script, staff, audioId]) => {
    summarizeHandoff(script, DEMO_RESIDENTS).results.forEach((r) => {
      const res = DEMO_RESIDENTS.find((x) => x.resident_id === r.resident_id);
      out.push({
        id: `HO-D${String(++n).padStart(4, '0')}`, type: 'handover', site_id: res.site_id, resident_id: r.resident_id, staff_id: staff, recorded_at: morning,
        source_text: r.source_text, ai_summary: r.ai_summary, confirmed_text: r.ai_summary, items: r.items, flags: r.flags, playbacks: [], answers: [],
        input_seconds: 52, status: 'confirmed', engine: 'local-rules', demo: true, audio_id: audioId, audio_seconds: DEMO_AUDIO_SECONDS[audioId],
      });
    });
  });
  return out;
}

// 「職員が直した」架空の記録には、直す前のAIの案も持たせる（項目ごとの集計の例）
function demoDraft(items, edited) {
  const draft = { ...items };
  const key = Object.keys(draft)[0];
  if (edited && key) draft[key] = /\d割/.test(draft[key]) ? draft[key].replace(/(\d)割/, (_, d) => `${Math.max(1, d - 1)}割`) : `${draft[key]}とのこと`;
  return { ai_items: draft, ai_summary: itemsToSummary(draft) };
}

function buildDemoVitals() {
  const out = [];
  DEMO_RESIDENTS.forEach((r, i) => {
    for (let day = 12; day >= 1; day -= 2) {
      const base = 64 + ((i * 7) % 18);
      out.push({ id: `VT-D${r.resident_id}-${day}`, site_id: r.site_id, resident_id: r.resident_id, measured_at: iso(day, 10, 20), pulse_bpm: base + ((day * 3 + i) % 7) - 3, quality: 0.4, level: '良', engine: 'demo', demo: true });
    }
  });
  return out;
}

// ---------------------------------------------------------------- まとめて読む
export async function loadAll() {
  const [sites, residents, staff, records, vitals] = await Promise.all(['sites', 'residents', 'staff', 'records', 'vitals'].map((s) => db.all(s)));
  records.sort((a, b) => (a.recorded_at < b.recorded_at ? 1 : -1));
  vitals.sort((a, b) => (a.measured_at < b.measured_at ? 1 : -1));
  return { sites, residents, staff, records, vitals };
}

// JSON.stringify(Blob) は {} になるため、バックアップ時だけ音声をテキスト化する。
async function packAudio(blob) {
  if (!(blob instanceof Blob)) throw new Error('破損した録音があります。');
  const data = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < data.length; i += 16384) binary += String.fromCharCode(...data.subarray(i, i + 16384));
  return { mime: blob.type, base64: btoa(binary) };
}
function unpackAudio(part) {
  if (part instanceof Blob) return part;
  if (!part?.base64 || typeof part.base64 !== 'string' || !/^audio\/(mp4|webm|ogg|mpeg|wav|aac)(;.*)?$/i.test(part.mime))
    throw new Error('音声データが欠けているため、復元を中止しました。');
  return new Blob([Uint8Array.from(atob(part.base64), c => c.charCodeAt(0))], { type: part.mime });
}

export async function exportBackup() {
  const conn = await open();
  const transaction = conn.transaction(STORES, 'readonly');
  const lists = await Promise.all(STORES.map(s => reqP(transaction.objectStore(s).getAll())));
  const data = Object.fromEntries(STORES.map((s, i) => [s, lists[i]]));
  // 確定前の下書きは職員本人のものなので、バックアップに含めない。
  data.meta = data.meta.filter(m => !String(m.key).startsWith('draft:'));
  data.audio = data.audio.filter(a => !String(a.id).startsWith('DRAFT:'));
  for (const row of data.audio) {
    audioForPlayback(row);
    if (row.parts) row.parts = await Promise.all(row.parts.map(packAudio));
    if (row.blob) row.blob = await packAudio(row.blob);
  }
  return { app: 'kebbi-care-mobile', version: 2, exported_at: new Date().toISOString(), data };
}

export async function restoreBackup(json) {
  const data = json?.data;
  if (json?.app !== 'kebbi-care-mobile' || ![1, 2].includes(json.version) || !data ||
      STORES.some(s => !Array.isArray(data[s]) || data[s].some(row => !row?.[KEYS[s]])) ||
      !data.meta.some(m => m.key === 'seeded' && m.v === 2) || !data.sites.length || !data.staff.length)
    throw new Error('バックアップの形式が異なるか、必要な記録が欠けています。');
  const decoded = data.audio.map(row => {
    const out = { ...row };
    if (row.url && !/^assets\/voice\/demo_handoff_(sakura|hidamari)\.mp3$/.test(row.url)) throw new Error('録音の参照先が不正です。');
    if (row.parts) out.parts = row.parts.map(unpackAudio);
    if (row.blob) out.blob = unpackAudio(row.blob);
    if (!out.url && !out.parts?.length && !out.blob) throw new Error('録音が含まれていません。');
    return out;
  });
  const ids = new Set(decoded.map(row => row.id));
  for (const record of data.records) {
    const refs = [record.audio_id, ...(record.answers || []).map(a => a.audio_id)];
    if (refs.some(id => id && !ids.has(id))) throw new Error('記録に対応する録音が欠けているため、復元を中止しました。');
  }
  const audio = await Promise.all(decoded.map(audioForStorage));
  await replaceStores({ ...data, audio }, true);
}

async function replaceStores(data, replace) {
  const conn = await open();
  await new Promise((resolve, reject) => {
    const transaction = conn.transaction(STORES, 'readwrite');
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('復元できませんでした。'));
    try {
      for (const s of STORES) {
        const store = transaction.objectStore(s);
        if (replace) store.clear();
        for (const row of data[s]) store.add(row);
      }
    } catch (e) { transaction.abort(); reject(e); }
  });
}

// 端末の空きが減った時に、ブラウザが記録を自動で消すのを防ぐ（許可されない端末では今までどおり）。
let persistAsked = false;
function keepStorage() {
  if (persistAsked) return;
  persistAsked = true;
  try { globalThis.navigator?.storage?.persist?.()?.catch?.(() => {}); } catch { /* 対応していない端末 */ }
}

// 録音だけが残る・バイタルと回答の片方だけ残ることを防ぐ。
export async function saveCheck({ record, audio = [], vital, staffId, signal }) {
  const conn = await open();
  const stored = await Promise.all(audio.map(audioForStorage));
  if (signal?.aborted) throw new DOMException('中断', 'AbortError');
  return new Promise((resolve, reject) => {
    const transaction = conn.transaction(['vitals', 'records', 'audio', 'audit'], 'readwrite');
    const cancel = () => { try { transaction.abort(); } catch { /* 確定済み */ } };
    signal?.addEventListener('abort', cancel, { once: true });
    const cleanup = () => signal?.removeEventListener('abort', cancel);
    transaction.oncomplete = () => { cleanup(); keepStorage(); resolve(); };
    transaction.onabort = () => { cleanup(); reject(transaction.error || new DOMException('中断', 'AbortError')); };
    try {
      if (vital) transaction.objectStore('vitals').add(vital);
      if (record) {
        const records = transaction.objectStore('records');
        if (vital) {
          const read = records.get(record.id);
          read.onsuccess = () => {
            const r = read.result;
            if (!r || r.resident_id !== vital.resident_id || r.site_id !== vital.site_id || r.health_result) return cancel();
            records.put({ ...r, health_result: record.health_result });
          };
        } else records.add(record);
      }
      for (const row of stored) transaction.objectStore('audio').add(row);
      transaction.objectStore('audit').add({ id: uid('AU'), at: new Date().toISOString(), staff_id: staffId,
        action: vital ? 'vital_save' : 'health_check', resident_id: (vital || record).resident_id,
        record_id: record?.id, follow: record?.follow, vital_id: vital?.id, engine: vital?.engine });
    } catch (e) { cancel(); reject(e); }
  });
}

// 申し送りを録音・操作ログと一緒に確定する。重複や容量不足なら全体を戻す。
export async function saveHandoffs(records, audio, seconds, staffId) {
  const row = audio && await audioForStorage(audio);
  const conn = await open();
  return new Promise((resolve, reject) => {
    const t = conn.transaction(['records', 'audio', 'audit'], 'readwrite');
    t.oncomplete = () => { keepStorage(); resolve(); };
    t.onabort = () => reject(t.error || new Error('申し送りを保存できませんでした。'));
    try {
      if (row) t.objectStore('audio').add(row);
      for (const record of records) t.objectStore('records').add(record);
      t.objectStore('audit').add({ id: uid('AU'), at: new Date().toISOString(), staff_id: staffId,
        action: 'handoff_save', count: records.length, seconds });
    } catch (e) { t.abort(); reject(e); }
  });
}

// 他のタブで保存した確認・受取履歴を消さないよう、最新の行を同じトランザクションで読む。
export async function reviewHealth(record, staffId, memo) {
  const conn = await open();
  return new Promise((resolve, reject) => {
    const t = conn.transaction(['records', 'audit'], 'readwrite');
    const store = t.objectStore('records');
    t.oncomplete = () => resolve();
    t.onabort = () => reject(new Error('回答が変更されたか、確認済みです。再読み込みしてください。'));
    const req = store.get(record.id);
    req.onsuccess = () => {
      const current = req.result;
      if (!current || current.type !== 'health' || current.review || current.site_id !== record.site_id ||
          current.resident_id !== record.resident_id || current.recorded_at !== record.recorded_at ||
          JSON.stringify(current.answers) !== JSON.stringify(record.answers)) return t.abort();
      const at = new Date().toISOString();
      current.review = { staff_id: staffId, at, memo };
      store.put(current);
      t.objectStore('audit').add({ id: uid('AU'), at, staff_id: staffId, record_id: current.id, action: 'health_review' });
    };
  });
}

export async function updateReceipt(record, staffId, mode) {
  const conn = await open();
  return new Promise((resolve, reject) => {
    const t = conn.transaction(['records', 'audit'], 'readwrite');
    const store = t.objectStore('records');
    let changed = false, current;
    t.oncomplete = () => { record.playbacks = current.playbacks || []; resolve(changed); };
    t.onabort = () => reject(t.error || new Error('受取記録を更新できませんでした。'));
    const req = store.get(record.id);
    req.onsuccess = () => {
      current = req.result;
      if (!current || current.type !== 'handover' || current.site_id !== record.site_id ||
          current.resident_id !== record.resident_id || current.staff_id === staffId) return t.abort();
      const list = current.playbacks || [];
      const mine = list.find(p => p.staff_id === staffId);
      if (!!mode === !!mine) return;
      const at = new Date().toISOString();
      current.playbacks = mode ? [...list, { staff_id: staffId, played_at: at, mode }] : list.filter(p => p.staff_id !== staffId);
      store.put(current);
      t.objectStore('audit').add({ id: uid('AU'), at, staff_id: staffId, record_id: record.id,
        action: mode ? 'handoff_receive' : 'handoff_receive_undo', mode: mode || mine.mode, received_at: mine?.played_at });
      changed = true;
    };
  });
}

// ---------------------------------------------------------------- 設定・書類の下書き（meta）
export const getMeta = async (key) => (await db.get('meta', key))?.value ?? null;

/** meta の1件を、読み取りと書き込みを同じトランザクションで更新する（他の画面の変更を消さない）。 */
export async function updateMeta(key, change) {
  const conn = await open();
  return new Promise((resolve, reject) => {
    const t = conn.transaction('meta', 'readwrite');
    const store = t.objectStore('meta');
    let next;
    t.oncomplete = () => resolve(next);
    t.onabort = () => reject(t.error || new Error('保存できませんでした。'));
    const req = store.get(key);
    req.onsuccess = () => {
      try { next = change(structuredClone(req.result?.value ?? {})); store.put({ key, value: next, at: new Date().toISOString() }); }
      catch (e) { t.abort(); reject(e); }
    };
  });
}

// ---------------------------------------------------------------- 書きかけの自動保存
// 電波が切れても、アプリが閉じても、話した内容と録音を失わないように端末内へ残す。職員ごとに分ける。
const draftId = (kind, session) => `${kind}:${session.site_id}:${session.staff_id}`;
let draftQueue = Promise.resolve();
const queued = (job) => (draftQueue = draftQueue.then(job, job));

/** parts を渡した時だけ録音も更新する。 */
export const saveDraft = (kind, session, value, parts) => queued(async () => {
  const id = draftId(kind, session);
  const audio = parts?.length ? await audioForStorage({ id: `DRAFT:${id}`, parts, seconds: value.audioSec || 0 }) : null;
  const conn = await open();
  await new Promise((resolve, reject) => {
    const t = conn.transaction(['meta', 'audio'], 'readwrite');
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error || new Error('下書きを保存できませんでした。'));
    t.objectStore('meta').put({ key: `draft:${id}`, value, at: new Date().toISOString() });
    if (audio) t.objectStore('audio').put(audio);
    else if (parts) t.objectStore('audio').delete(`DRAFT:${id}`);
  });
});
export const loadDraft = (kind, session) => queued(async () => {
  const id = draftId(kind, session);
  const [row, audio] = await Promise.all([db.get('meta', `draft:${id}`), db.get('audio', `DRAFT:${id}`)]);
  return row ? { ...row.value, parts: audio?.parts || [], at: row.at } : null;
});
export const clearDraft = (kind, session) => queued(async () => {
  const id = draftId(kind, session);
  await db.del('meta', `draft:${id}`);
  await db.del('audio', `DRAFT:${id}`);
});

// ---------------------------------------------------------------- 介護ソフトへの書き出し済みの印
/** ids の記録に書き出し済みの印を付ける（batch が空なら外す）。最新の行を読んで更新する。 */
export async function markExported(ids, batch, staffId, vitalIds = [], undoBatch = '') {
  const conn = await open();
  return new Promise((resolve, reject) => {
    const t = conn.transaction(['records', 'vitals', 'audit'], 'readwrite');
    const at = new Date().toISOString();
    t.oncomplete = () => resolve(at);
    t.onabort = () => reject(t.error || new Error('書き出しの記録を保存できませんでした。'));
    for (const [name, keys] of [['records', ids], ['vitals', vitalIds]]) {
      const store = t.objectStore(name);
      for (const id of keys) {
        const req = store.get(id);
        req.onsuccess = () => {
          const r = req.result;
          if (!r || (undoBatch && r.exported?.batch !== undoBatch)) return t.abort();
          if (batch) r.exported = { at, batch, staff_id: staffId };
          else delete r.exported;
          store.put(r);
        };
      }
    }
    t.objectStore('audit').add({ id: uid('AU'), at, staff_id: staffId, action: batch ? 'caresoft_export' : 'caresoft_export_undo', count: ids.length + vitalIds.length, batch: batch || undoBatch });
  });
}

// ---------------------------------------------------------------- デモの日付合わせ
const isSeed = (row) => row.demo === true && /^(HO|HC|VT)-D/.test(row.id);
/** 初期の架空記録が何日古くなっているか。利用者が足した記録があるかも返す。 */
export function demoAge(data, now = Date.now()) {
  const times = data.records.filter(isSeed).map((r) => Date.parse(r.recorded_at)).filter(Number.isFinite);
  const days = times.length ? Math.max(0, Math.floor((now - Math.max(...times)) / 864e5)) : 0;
  return { days, untouched: ![...data.records, ...data.vitals].some((r) => !isSeed(r)) };
}
/** 初期の架空記録だけを今日に合わせてずらす。職員が保存した記録には触れない。 */
export async function shiftDemoDates(days) {
  if (!(days > 0)) return;
  const move = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(Math.min(Date.now(), t + days * 864e5)).toISOString() : iso; };
  const conn = await open();
  await new Promise((resolve, reject) => {
    const t = conn.transaction(['records', 'vitals'], 'readwrite');
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error || new Error('日付を合わせられませんでした。'));
    for (const [name, key] of [['records', 'recorded_at'], ['vitals', 'measured_at']]) {
      const store = t.objectStore(name);
      const req = store.getAll();
      req.onsuccess = () => req.result.filter(isSeed).forEach((r) => {
        r[key] = move(r[key]);
        if (r.visit) {
          const end = Date.parse(r.visit.end_at);
          const offset = Math.min(days * 864e5, Date.now() - end);
          if (offset > 0 && Number.isFinite(Date.parse(r.visit.start_at))) {
            r.visit.start_at = new Date(Date.parse(r.visit.start_at) + offset).toISOString();
            r.visit.end_at = new Date(end + offset).toISOString();
          }
        }
        // 今朝の申し送りは「まだ誰も受け取っていない」状態に戻し、受け取りの体験をやり直せるようにする
        if (r.audio_id) r.playbacks = [];
        else if (r.playbacks) r.playbacks = r.playbacks.map((p) => ({ ...p, played_at: move(p.played_at) }));
        if (r.review) r.review.at = move(r.review.at);
        store.put(r);
      });
    }
  });
}
