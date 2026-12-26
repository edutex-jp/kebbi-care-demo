// 実証モードの中継サーバー（本体）。AWS Lambda・手元のNode・ブラウザの練習用のどれでも同じコードが動く。
//  ・施設と職員は、送られてきた値ではなくログイン情報から決める
//  ・使えるのは、管理者が登録番号を渡した端末だけ。番号（4桁）は職員番号そのものなので、それだけでは入れない
//  ・本文・音声・顔の数値・トークンはログに出さない
import { signToken, readToken, seal, unseal, sha256Hex, randomDigits, randomId, sameSecret, toText } from './crypto.js';
import { generate, validateHandoff, httpTransport, problem, SAKURA_BASE, SAKURA_MODEL, PROMPT_VERSION } from './llm.js';
import { mockTransport, MOCK_MODEL } from './mock-medllm.js';
import { pinOf, hueOf, PERMS, tryId } from '../core/roster-sheet.js';
import { findFace, validDescriptor } from '../core/face-match.js';
import { findLeaks } from '../core/privacy.js';
import { validAnswers, reviewHealthDraft } from '../core/health-draft.js';
import { checkOp, opTarget } from '../core/ops.js';

export const API_VERSION = '1.0.0';
const MIN = 60, HOUR = 3600, DAY = 86400;
const fail = (status, code, message, extra) => Object.assign(new Error(message || code), { status, code, extra });
const ok = (json, status = 200) => ({ status, json });

export function createService({ repo, state, secrets, options = {}, fetchImpl = globalThis.fetch, transports = {}, now = Date.now, log = () => {} }) {
  const opt = { trial: false, sessionHours: 12, elevateMinutes: 30, pinFails: 5, faceFails: 8, lockMinutes: 5, monthlyYen: 3000, faceLimit: undefined, residentFaceNeedsConsent: true, allowBrowserStt: false, llmBase: SAKURA_BASE, llmModel: SAKURA_MODEL, llmMaxTokens: 8000, llmTimeoutMs: 90000, llmReasoning: false, llmJson: false, sttBase: SAKURA_BASE, sttModel: 'whisper-large-v3-turbo', mockDelay: true, ...options };
  // 名簿・顔の数値は、同じ実行環境の中だけで短く使い回す（ドライブの読み取り回数を減らす）
  const memo = new Map();
  const cached = async (key, ttl, load) => {
    const hit = memo.get(key);
    if (hit && hit.until > now()) return hit.value;
    const value = Promise.resolve().then(load);
    memo.set(key, { value, until: now() + ttl * 1000 });
    try { return await value; } catch (e) { memo.delete(key); throw e; }
  };
  const forget = (...keys) => keys.forEach((k) => memo.delete(k));
  const masters = () => cached('masters', 60, () => repo.masters());
  const key = async () => (await secrets()).signKey;

  const siteOf = async (id) => (await masters()).sites.find((s) => s.site_id === id);
  const person = async (kind, id, site) => {
    const m = await masters();
    if (kind === 'staff') return m.staff.find((s) => s.staff_id === id && s.active && (!site || s.site_id === site || s.all_sites));
    return m.residents.find((r) => r.resident_id === id && r.active && (!site || r.site_id === site));
  };
  const publicPerson = (kind, p) => ({ kind, id: kind === 'staff' ? p.staff_id : p.resident_id, name: p.display_name });
  const candidates = async (kind, site) => { const m = await masters(); return kind === 'staff' ? m.staff.filter((s) => s.active && (s.site_id === site || s.all_sites)) : m.residents.filter((r) => r.active && r.site_id === site); };

  // ---------------------------------------------------------------- 入口の確認
  async function device(req) {
    const t = await readToken(await key(), req.headers['x-kc-device'], 'dev', now());
    if (!t) throw fail(401, 'device', 'この端末は登録されていません。管理者から登録番号を受け取ってください。');
    const row = await state.get(`dev:${t.d}`); // 止めた端末をすぐに断るため、控えを使わない
    if (!row || row.revoked || row.site !== t.s) throw fail(401, 'device', 'この端末の登録は取り消されています。管理者にお知らせください。', { revoked: !!row?.revoked });
    if (!await siteOf(t.s)) {
      // 使う名簿が、ほかの実行環境で切り替わった直後かもしれないので、1回だけ読み直す
      if ((memo.get('reread')?.until || 0) <= now()) { memo.set('reread', { value: 1, until: now() + 15000 }); repo.forgetBook?.(); forget('masters', 'photos', 'templates'); }
      if (!await siteOf(t.s)) throw fail(401, 'device', '使っている名簿に、この端末の拠点がありません。管理者から登録番号を受け取り、登録し直してください。');
    }
    return { id: t.d, site: t.s, label: row.label };
  }
  // link … 「Googleドライブに接続する」を押した端末からの呼び出し。職員のログインは端末の中で済んでいる
  async function session(req, { admin = false, staff = false, link = admin } = {}) {
    const dev = await device(req);
    const t = await readToken(await key(), String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''), 'ses', now());
    if (!t || t.d !== dev.id || t.s !== dev.site) throw fail(401, 'login', 'もう一度ログインしてください。');
    if (t.k === 'link' && !link) throw fail(403, 'scope', 'この機能は、職員のログインが必要です。');
    const who = t.k === 'link' ? { staff_id: t.u, display_name: dev.label } : await person(t.k, t.u, t.s);
    if (!who) throw fail(401, 'login', 'この方は、いま名簿で使える状態ではありません。');
    if (staff && t.k !== 'staff' && t.k !== 'link') throw fail(403, 'scope', '職員だけが使える機能です。');
    const elevated = (t.a || 0) > now();
    if (admin && !elevated) throw fail(403, 'elevate', '管理コードを入れると使えます。');
    const n = await state.incr(`rate:${t.u || t.d}:${Math.floor(now() / 60000)}`, 1, 2 * MIN);
    if (n > 240) throw fail(429, 'rate', '短い時間に操作が多すぎます。1分ほど待ってください。');
    // 権限（役割別）の表で決めたこと。表がない時は、全員がすべて使える
    const perm = t.k === 'staff' ? who.perm || null : null;
    return { ...t, dev, who, elevated, perm };
  }
  async function lock(name, max) {
    const row = Number(await state.get(name)) || 0;
    if (row >= max) throw fail(429, 'locked', `続けて間違えたため、${opt.lockMinutes}分間止めています。`);
  }
  const miss = (name) => state.incr(name, 1, opt.lockMinutes * MIN);
  const body = (req) => { try { const v = JSON.parse(toText(req.body || new Uint8Array())); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; return v; } catch { throw fail(400, 'request', '送信内容を確認できません。'); } };
  // Googleの表は、読める回数に1分ごとの上限がある。新しい記録がない間は、表を開かずに「変わりなし」と答える。
  //  chg:拠点  … 書くたびに1つ増える数　　tail:拠点 … 最後まで読んだ位置と、その時の数
  const append = async (site, ops, m) => { await repo.appendOps(site, ops, m); await state.incr(`chg:${site}`).catch(() => {}); };
  const readTail = async (site, since) => {
    const v = (await state.get(`chg:${site}`)) || 0, tail = await state.get(`tail:${site}`);
    if (tail && tail.v === v && tail.next <= since) return { ops: [], next: since, more: false };
    const out = await repo.ops(site, since);
    if (!out.more && (tail?.v !== v || tail?.next !== out.next)) await state.set(`tail:${site}`, { next: out.next, v }, 300).catch(() => {});
    return out;
  };
  const audit = (site, actor, dev, action, detail = {}) => append(site, [{ op: randomId('sv-'), at: new Date(now()).toISOString(), type: 'audit', actor, dev, data: { id: randomId('AU-'), at: new Date(now()).toISOString(), action, staff_id: actor, ...detail } }]).catch(() => {});

  // ---------------------------------------------------------------- 端末の登録
  async function issueCode(site, label, by) {
    const code = randomDigits(8);
    await state.set(`code:${await sha256Hex(`code:${code}`)}`, { site, label: String(label || '').slice(0, 40), by }, DAY);
    return { code, expires: new Date(now() + DAY * 1000).toISOString() };
  }
  async function registerDevice(req) {
    const b = body(req);
    const code = String(b.code || '').replace(/\D/g, '');
    const from = `reg:${await sha256Hex(`ip:${req.ip || ''}`)}`;
    await lock(from, 10);
    let grant = null;
    if (code.length === 8) grant = await state.take(`code:${await sha256Hex(`code:${code}`)}`);
    // 最初の1台だけは、設置の時に決めた管理コードで登録する（登録番号を出せる端末がまだないため）
    if (!grant && b.admin_code && await sameSecret(b.admin_code, (await secrets()).adminCode)) {
      let m = await masters();
      // ドライブの名簿がまだ空の時は、最初の1人をここで入れる（誰も入れない状態から始められるように）
      if (!m.sites.length || !m.staff.some((x) => x.active)) {
        const f = b.first || {};
        const id = String(f.id || '').normalize('NFKC').trim().toUpperCase(), name = String(f.name || '').normalize('NFKC').replace(/\s+/g, ' ').trim(), place = m.sites[0]?.name || String(f.site || '').normalize('NFKC').trim();
        if (!b.first) return ok({ first: true, site: m.sites[0]?.name || '' });
        if (!/^[A-Z]\d{4}$/.test(id)) throw fail(400, 'first', '職員番号は、英字1つと数字4桁で入れてください（例：S0001）。');
        if (!name || name.length > 40 || !place || place.length > 40) throw fail(400, 'first', '施設の名前と、職員のお名前を入れてください。');
        await repo.upsertPerson('staff', { staff_id: id, site_id: m.sites[0]?.site_id || 'site-first', display_name: name, role: '管理者' }, place);
        forget('masters');
        m = await masters();
      }
      if (m.sites.length > 1 && !b.site) return ok({ choose: m.sites.map((s) => ({ id: s.site_id, name: s.name })) });
      grant = { site: b.site || m.sites[0]?.site_id, label: b.label, by: 'admin-code' };
    }
    if (!grant || !await siteOf(grant.site)) { await miss(from); throw fail(400, 'code', '登録番号が違うか、期限が切れています。'); }
    const id = randomId('D');
    const label = String(b.label || grant.label || '').slice(0, 40) || '名前のない端末';
    await state.set(`dev:${id}`, { site: grant.site, label, by: grant.by, at: new Date(now()).toISOString() });
    await audit(grant.site, '', id, 'device_register', { label });
    const site = await siteOf(grant.site);
    return ok({ device_token: await signToken(await key(), { t: 'dev', d: id, s: grant.site, exp: now() + 180 * DAY * 1000 }), site: { id: site.site_id, name: site.name }, label });
  }

  // ---------------------------------------------------------------- ログイン（顔・番号）
  async function facePeople(kind, site) {
    const [people, templates, photos] = await Promise.all([candidates(kind, site), cached('templates', 60, () => repo.templates()), cached('photos', 60, () => repo.photos())]);
    const current = new Map(photos.filter((p) => p.kind === kind).map((p) => [p.id, p.version]));
    return people.filter((p) => kind === 'staff' || !opt.residentFaceNeedsConsent || p.consent !== false).map((p) => {
      const id = kind === 'staff' ? p.staff_id : p.resident_id;
      const t = templates[`${kind}:${id}`];
      // ドライブの写真が消えた・差し替わった時は、古い顔の数値を使わない
      return { id, descriptors: t && current.get(id) === t.version ? [t.descriptor] : [] };
    });
  }
  const ticketFor = async (kind, p, dev, method) => {
    const id = kind === 'staff' ? p.staff_id : p.resident_id;
    return { ticket: await signToken(await key(), { t: 'tic', k: kind, u: id, s: dev.site, d: dev.id, m: method, exp: now() + 2 * MIN * 1000 }), person: publicPerson(kind, p), method };
  };
  const kindOf = (v) => { if (v !== 'staff' && v !== 'resident') throw fail(400, 'request', '職員か利用者かを選んでください。'); return v; };
  async function loginFace(req) {
    const dev = await device(req);
    const b = body(req), kind = kindOf(b.kind);
    await lock(`face:${dev.id}`, opt.faceFails);
    if (!validDescriptor(b.descriptor)) throw fail(400, 'face', '顔を読み取れませんでした。');
    if (b.live !== true) throw fail(400, 'live', '顔の動きを確かめられませんでした。');
    const found = findFace(b.descriptor, await facePeople(kind, dev.site), { limit: opt.faceLimit });
    if (!found.ok) {
      if (found.reason !== 'no_photo') await miss(`face:${dev.id}`);
      throw fail(401, found.reason, { no_photo: '登録された顔写真がまだありません。番号で入ってください。', similar: 'よく似た方がいるため決められません。番号で入ってください。' }[found.reason] || '登録された顔写真と一致しませんでした。番号で入ってください。');
    }
    return ok(await ticketFor(kind, await person(kind, found.id, dev.site), dev, 'face'));
  }
  async function loginPin(req) {
    const dev = await device(req);
    const b = body(req), kind = kindOf(b.kind);
    await lock(`pin:${dev.id}`, opt.pinFails);
    const pin = String(b.pin || '');
    const people = /^\d{4}$/.test(pin) ? (await candidates(kind, dev.site)).filter((p) => (p.own_pin || pinOf(kind === 'staff' ? p.staff_id : p.resident_id)) === pin) : [];
    const chosen = b.id ? people.filter((p) => (p.staff_id || p.resident_id) === b.id) : people;
    if (!chosen.length) {
      const n = await miss(`pin:${dev.id}`);
      const left = opt.pinFails - n;
      throw fail(401, 'pin', left > 0 ? `番号が違います。あと${left}回間違えると、${opt.lockMinutes}分間止まります。` : `続けて間違えたため、${opt.lockMinutes}分間止めています。`);
    }
    if (chosen.length > 1) return ok({ choose: chosen.map((p) => publicPerson(kind, p)) });
    return ok(await ticketFor(kind, chosen[0], dev, 'pin'));
  }
  const issue = async (t, dev, admin = 0) => {
    const until = now() + (t.k === 'resident' ? 1 : opt.sessionHours) * HOUR * 1000;
    const exp = t.exp && t.t === 'ses' ? t.exp : until;
    return { session: await signToken(await key(), { t: 'ses', k: t.k, u: t.u, s: dev.site, d: dev.id, m: t.m, a: admin, exp }), expires: new Date(exp).toISOString(), admin_until: admin ? new Date(admin).toISOString() : null };
  };
  async function confirm(req) {
    const dev = await device(req);
    const t = await readToken(await key(), body(req).ticket, 'tic', now());
    if (!t || t.d !== dev.id || t.s !== dev.site) throw fail(401, 'expired', '時間が過ぎました。もう一度お願いします。');
    const p = await person(t.k, t.u, t.s);
    if (!p) throw fail(401, 'login', 'この方は、いま名簿で使える状態ではありません。');
    await Promise.all([state.del(`pin:${dev.id}`), state.del(`face:${dev.id}`)]);
    await audit(t.s, t.k === 'staff' ? t.u : '', dev.id, t.k === 'staff' ? 'login' : 'tablet_login', { method: t.m, device: dev.label, ...(t.k === 'resident' ? { resident_id: t.u } : {}) });
    const me = t.k === 'staff' ? { kind: 'staff', id: p.staff_id, name: p.display_name, role: p.role } : { kind: 'resident', id: p.resident_id, name: p.display_name };
    return ok({ ...await issue(t, dev), me, site: { id: dev.site, name: (await siteOf(dev.site)).name }, method: t.m });
  }
  async function elevate(req) {
    const s = await session(req, { staff: true });
    await lock(`adm:${s.dev.id}`, opt.pinFails);
    if (!await sameSecret(String(body(req).code || ''), (await secrets()).adminCode)) { await miss(`adm:${s.dev.id}`); throw fail(401, 'code', '管理コードが違います。'); }
    await audit(s.s, s.u, s.dev.id, 'admin_open');
    return ok(await issue(s, s.dev, now() + opt.elevateMinutes * MIN * 1000));
  }

  // ---------------------------------------------------------------- 端末の連携（管理DBの「Googleドライブに接続する」）
  /** 端末の登録を確かめ、30分だけ使える引換券を出す。管理コードを添えた時だけ、管理の操作もできる。 */
  async function linkOpen(req) {
    const dev = await device(req);
    const b = body(req);
    let admin = 0;
    if (b.code !== undefined) {
      await lock(`adm:${dev.id}`, opt.pinFails);
      if (!await sameSecret(String(b.code || ''), (await secrets()).adminCode)) { await miss(`adm:${dev.id}`); throw fail(401, 'code', '管理コードが違います。'); }
      admin = now() + opt.elevateMinutes * MIN * 1000;
    }
    const who = /^[A-Z]\d{1,6}$/.test(b.actor || '') ? await person('staff', b.actor, dev.site) : null;
    const exp = now() + opt.elevateMinutes * MIN * 1000;
    // 自動の更新は30分ごとに引換券を取り直すので、管理の操作を開いた時だけを操作の記録に残す
    if (admin) await audit(dev.site, who?.staff_id || '', dev.id, 'admin_open', { device: dev.label });
    const site = await siteOf(dev.site);
    return ok({ session: await signToken(await key(), { t: 'ses', k: 'link', u: who?.staff_id || '', s: dev.site, d: dev.id, a: admin, exp }), expires: new Date(exp).toISOString(), admin_until: admin ? new Date(admin).toISOString() : null, site: { id: site.site_id, name: site.name }, features: await features() });
  }
  /** この拠点の名簿と、同意のある方のお顔の数値。写真そのもの・備考・連絡方法は渡さない。 */
  async function linkRoster(req) {
    const s = await session(req, { link: true });
    if (s.k !== 'link') throw fail(403, 'scope', 'この機能は、つないだ端末だけが使えます。');
    const [m, templates, photos] = await Promise.all([masters(), cached('templates', 60, () => repo.templates()), cached('photos', 60, () => repo.photos())]);
    const residents = m.residents.filter((r) => r.site_id === s.s).map((r) => pick(r, ['resident_id', 'site_id', 'display_name', 'speech_name', 'aliases', 'care_level', 'active', 'consent', 'own_pin', 'kana', 'from', 'to', 'check']));
    const staff = m.staff.filter((x) => x.site_id === s.s || x.all_sites).map((x) => ({ ...pick(x, ['staff_id', 'display_name', 'role', 'job', 'duty', 'perm', 'work', 'all_sites', 'active', 'own_pin', 'from', 'to']), site_id: s.s }));
    const faces = {}, seen = [];
    for (const [kind, list, id] of [['staff', staff, 'staff_id'], ['resident', residents, 'resident_id']]) for (const p of list) {
      if (kind === 'resident' && opt.residentFaceNeedsConsent && p.consent === false) continue;
      const k = `${kind}:${p[id]}`, t = templates[k], f = photos.find((x) => x.kind === kind && x.id === p[id]);
      if (p.active && t?.descriptor && f?.version === t.version) { faces[k] = { version: t.version, descriptor: t.descriptor }; seen.push({ file_id: '', kind, id: p[id], version: t.version }); }
    }
    return ok({ masters: { sites: [pick(await siteOf(s.s), ['site_id', 'name', 'kind'])], residents, staff, warnings: [], roles: m.roles || [], terms: m.terms || [], trying: !!m.trying, book: { name: m.book?.name || '', use: m.book?.use || 'real' } }, templates: faces, photos: seen, features: await features() });
  }

  // ---------------------------------------------------------------- 名簿と記録
  const llmSetting = async () => ({ mode: 'mock', faults: false, confirm: true, ...(await cached('cfg:llm', 20, () => state.get('cfg:llm')) || {}) });
  const sttSetting = async () => ({ on: false, ...(await cached('cfg:stt', 20, () => state.get('cfg:stt')) || {}) });
  async function features() {
    const [llm, stt, sec, m] = await Promise.all([llmSetting(), sttSetting(), secrets(), masters()]);
    return { trial: opt.trial, trying: !!m.trying, drive: repo.kind, llm: { mode: llm.mode, confirm: llm.mode === 'real' && llm.confirm !== false, faults: llm.mode === 'mock' && !!llm.faults, model: llm.mode === 'real' ? opt.llmModel : llm.mode === 'mock' ? MOCK_MODEL : '' }, stt: stt.on && sec.llmKey ? 'gateway' : opt.allowBrowserStt || m.trying ? 'browser' : 'manual', version: API_VERSION, prompt: PROMPT_VERSION };
  }
  async function bootstrap(req) {
    const s = await session(req);
    const m = await masters();
    const mine = s.k === 'resident';
    const site = m.sites.find((x) => x.site_id === s.s);
    return ok({
      sites: [{ site_id: site.site_id, name: site.name, kind: site.kind || '' }],
      residents: m.residents.filter((r) => r.site_id === s.s && r.active && (!mine || r.resident_id === s.u)).map((r) => ({ resident_id: r.resident_id, site_id: r.site_id, display_name: r.display_name, speech_name: r.speech_name || '', aliases: r.aliases || [], care_level: r.care_level || '利用者', hue: hueOf(r.resident_id), ...(mine ? {} : pick(r, ['kana', 'from', 'to', 'check'])) })),
      staff: mine ? [] : m.staff.filter((x) => x.site_id === s.s || x.staff_id === s.u || x.all_sites).map((x) => ({ staff_id: x.staff_id, site_id: s.s, display_name: x.display_name, role: x.role, active: x.active, ...pick(x, ['job', 'duty', 'perm', 'work', 'from', 'to']) })),
      terms: mine ? [] : m.terms || [],
      features: await features(), now: new Date(now()).toISOString(),
    });
  }
  const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] != null && o[k] !== '').map((k) => [k, o[k]]));
  async function readOps(req) {
    const s = await session(req, { link: true });
    const since = Math.max(0, Math.floor(Number(req.query.since) || 0));
    const out = await readTail(s.s, since);
    // 利用者としてのログインでは、本人の健康チェックの回数（出題の順番）だけを渡す
    if (s.k === 'resident') return ok({ ops: out.ops.filter((o) => o.type === 'record' && o.data?.type === 'health' && o.data.resident_id === s.u).map((o) => ({ op: o.op, at: o.at, type: 'record', actor: '', data: { id: o.data.id, type: 'health', site_id: s.s, resident_id: s.u, recorded_at: o.data.recorded_at, answers: [], items: {}, playbacks: [] } })), next: out.next, more: out.more });
    // 原文を見られない役割の方には、話した言葉そのものを渡さない（確かめた内容と8区分は見られる）
    if (s.perm?.raw === false) return ok({ ...out, ops: out.ops.map((o) => (o.type === 'record' && o.data?.source_text && o.data.staff_id !== s.u ? { ...o, data: { ...o.data, source_text: '' } } : o)) });
    return ok(out);
  }
  async function writeOps(req) {
    const s = await session(req, { link: true });
    const link = s.k === 'link';
    const list = body(req).ops;
    if (!Array.isArray(list) || !list.length || list.length > 100) throw fail(400, 'request', '送信内容を確認できません。');
    const m = await masters();
    const accepted = [], rejected = [];
    for (const o of list) {
      // つないだ端末からは、その端末で記録した全員の分が届く。1件ずつ、記録した人の資格で確かめる
      const kind = link ? (o?.actor ? 'staff' : 'resident') : s.k, rid = o?.data?.resident_id;
      const reason = checkOp(o, { site: s.s, kind, id: link ? o?.actor || rid : s.u, admin: s.elevated, residents: m.residents, staff: m.staff })
        || (link && kind === 'resident' && rid && !m.residents.some((r) => r.resident_id === rid && r.site_id === s.s) ? '利用者が名簿にありません' : '');
      if (reason) rejected.push({ op: o?.op, reason });
      // 電波が切れている間に別の職員が入れた記録も届ける。誰の端末操作で送られたかを残す
      else accepted.push({ op: o.op, at: o.at, type: o.type, actor: kind === 'resident' ? '' : o.actor, dev: s.dev.id, ...(s.k === 'staff' && o.actor && o.actor !== s.u ? { via: s.u } : {}), data: o.data });
    }
    // 返事だけが届かず、端末が同じ出来事を送り直した時に、表に同じ行を2つ作らない
    const mark = (o) => `op:${s.s}.${o.op}`;
    const known = await Promise.all(accepted.map((o) => state.get(mark(o)).catch(() => null)));
    const fresh = accepted.filter((o, i) => !known[i] && accepted.findIndex((x) => x.op === o.op) === i);
    if (fresh.length) { await append(s.s, fresh, m); await Promise.all(fresh.map((o) => state.set(mark(o), 1, 3 * DAY).catch(() => {}))); }
    return ok({ accepted: accepted.map((o) => o.op), rejected });
  }

  // ---------------------------------------------------------------- 録音
  async function audioStart(req) {
    const s = await session(req, { link: true });
    const b = body(req);
    if (!/^[\w-]{4,80}$/.test(b.id || '') || !/^audio\/(webm|mp4|ogg|mpeg|wav|aac)/.test(b.mime || '') || !Number.isSafeInteger(b.size) || b.size < 1 || b.size > 60 * 1024 * 1024) throw fail(400, 'request', '録音の形式か大きさを確認してください。');
    const handle = await repo.audioStart({ site: s.s, siteName: (await siteOf(s.s)).name, id: b.id, mime: b.mime.split(';')[0], size: b.size });
    return ok({ upload: await seal(await key(), { h: handle, s: s.s, size: b.size, exp: now() + 6 * HOUR * 1000 }) });
  }
  async function audioChunk(req) {
    const s = await session(req, { link: true });
    const u = await unseal(await key(), req.headers['x-kc-upload']);
    if (!u || u.s !== s.s || u.exp < now()) throw fail(400, 'request', '録音の送信をやり直してください。');
    const from = Number(req.query.from), bytes = req.body || new Uint8Array();
    if (!Number.isSafeInteger(from) || from < 0 || !bytes.length || from + bytes.length > u.size) throw fail(400, 'request', '録音の送信をやり直してください。');
    return ok(await repo.audioChunk(u.h, from, bytes));
  }
  async function audioRead(req, id) {
    const s = await session(req, { staff: true, link: true });
    if (s.perm?.raw === false) throw fail(403, 'scope', '原文と録音を見られる役割ではありません。');
    const from = Math.max(0, Number(req.query.from) || 0);
    const a = await repo.audioRead(s.s, id, from, 3 * 1024 * 1024);
    return { status: 200, bytes: a.bytes, mime: a.mime, headers: { 'x-kc-size': String(a.size) } };
  }

  // ---------------------------------------------------------------- AI（擬似／本物）
  const month = () => new Date(now() + 9 * HOUR * 1000).toISOString().slice(0, 7);
  const real = transports.real || ((cfg) => httpTransport({ ...cfg, fetchImpl }));
  const mock = transports.mock || mockTransport({ delay: opt.mockDelay, faults: async () => !!(await llmSetting()).faults });
  async function ask(site, kind, data, validate, { force } = {}) {
    const set = await llmSetting();
    const mode = force || set.mode;
    if (mode === 'off') throw problem('llm_off', 501);
    const sec = await secrets();
    if (mode === 'real' && !sec.llmKey) throw problem('llm_key', 501);
    const budget = `yen:${site}:${month()}`;
    const base = { kind, data, validate, now, maxTokens: opt.llmMaxTokens, timeoutMs: opt.llmTimeoutMs };
    const run = mode === 'real'
      ? { ...base, model: opt.llmModel, reasoning: opt.llmReasoning, json: opt.llmJson, transport: real({ base: opt.llmBase, key: sec.llmKey }),
        reserve: async (u) => { if (await state.incr(budget, u, 70 * DAY) > opt.monthlyYen * 1e6) { await state.incr(budget, -u, 70 * DAY); throw problem('llm_budget', 429); } },
        settle: (d) => state.incr(budget, d, 70 * DAY) }
      : { ...base, model: MOCK_MODEL, transport: mock };
    const t0 = now();
    const entry = { at: new Date(t0).toISOString(), kind, model: run.model, prompt: PROMPT_VERSION, mode };
    try {
      const out = await generate(run);
      await repo.logAi(site, { ...entry, result: 'ok', input: out.usage.input, output: out.usage.output, ms: out.ms, yen: mode === 'real' ? out.yen : 0, discarded: out.discarded || 0 }).catch(() => {});
      return { ...out, mode };
    } catch (e) {
      await repo.logAi(site, { ...entry, result: e.code || 'error', input: e.usage?.input || 0, output: e.usage?.output || 0, ms: now() - t0, yen: 0, discarded: 0 }).catch(() => {});
      throw e;
    }
  }
  const aiRate = async (s) => { if (await state.incr(`ai:${s.u || s.d}:${Math.floor(now() / 60000)}`, 1, 2 * MIN) > 12 || await state.incr(`ai:${s.s}:${Math.floor(now() / 60000)}`, 1, 2 * MIN) > 120) throw problem('llm_rate_limited', 429); };
  function checkText(text, tokens) {
    if (!Array.isArray(tokens) || !tokens.length || tokens.length > 100 || tokens.some((t) => !/^R\d{2,4}$/.test(t) || !String(text).includes(`[${t}]`)) || findLeaks(text).length) throw problem('privacy_block', 400);
  }
  async function summarize(req) {
    const s = await session(req, { staff: true, link: true });
    const { text, tokens } = body(req);
    checkText(text, tokens);
    await aiRate(s);
    const { results, model, mode, prompt_version, usage, ms } = await ask(s.s, 'handoff', { tokens, text }, (raw) => validateHandoff(raw, tokens));
    return ok({ results, model, mode, prompt_version, usage, ms });
  }
  async function healthSummary(req) {
    const s = await session(req, { link: true });
    const { answers } = body(req);
    if (!validAnswers(answers)) throw problem('privacy_block', 400);
    await aiRate(s);
    const out = await ask(s.s, 'health', { answers }, (raw) => { try { return reviewHealthDraft(answers, raw); } catch { throw problem('llm_invalid_output'); } });
    return ok({ points: out.points, summary: out.summary, model: out.model, mode: out.mode, prompt_version: out.prompt_version });
  }
  // 無音の時に音声認識が作りがちな決まり文句は、話した内容として扱わない
  const PHANTOM = /^(?:ご視聴ありがとうございました|ご清聴ありがとうございました|チャンネル登録[^。]*|字幕[^。]*|最後までご視聴[^。]*|おやすみなさい|はい)[。.！!]*$/;
  async function transcribe(req) {
    const s = await session(req, { link: true });
    const [set, sec] = await Promise.all([sttSetting(), secrets()]);
    if (!set.on || !sec.llmKey) throw fail(501, 'stt_off', '音声の文字起こしは、まだつながっていません。');
    if (!req.body?.length || req.body.length > 5 * 1024 * 1024) throw fail(413, 'size', '録音が長すぎます。');
    await aiRate(s);
    const mime = String(req.headers['content-type'] || 'audio/webm').split(';')[0];
    const form = new FormData();
    form.append('model', opt.sttModel);
    form.append('language', 'ja');
    form.append('file', new Blob([req.body], { type: mime }), `voice.${{ 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/mpeg': 'mp3' }[mime] || 'webm'}`);
    const r = await fetchImpl(`${opt.sttBase}/audio/transcriptions`, { method: 'POST', redirect: 'error', headers: { Authorization: `Bearer ${sec.llmKey}` }, body: form, signal: AbortSignal.timeout(60000) }).catch(() => null);
    if (!r?.ok) throw fail(502, 'stt', '声を文字にできませんでした。録音は残っています。');
    const text = String((await r.json().catch(() => ({}))).text || '').trim();
    return ok({ text: PHANTOM.test(text) ? '' : text, confidence: null, engine: opt.sttModel });
  }

  // ---------------------------------------------------------------- 管理（管理コードが必要）
  async function adminStatus(req) {
    const s = await session(req, { admin: true });
    const [drive, sec, llm, stt, yen, logs, devices] = await Promise.all([
      repo.status().catch((e) => ({ ok: false, kind: repo.kind, error: e.message })), secrets(), llmSetting(), sttSetting(), state.get(`yen:${s.s}:${month()}`), repo.aiLog(s.s, 20).catch(() => []), state.list('dev:'),
    ]);
    return ok({ drive, llm: { ...llm, key: !!sec.llmKey, model: opt.llmModel, base: opt.llmBase, limit: opt.monthlyYen, yen: Math.max(0, (Number(yen) || 0) / 1e6), checked: await state.get('llm:checked') || null }, stt: { ...stt, key: !!sec.llmKey, model: opt.sttModel }, logs,
      devices: devices.filter(([, d]) => d.site === s.s && !d.revoked).map(([k, d]) => ({ id: k.slice(4), label: d.label, at: d.at, here: k.slice(4) === s.dev.id })), features: await features() });
  }
  async function llmMode(req) {
    const s = await session(req, { admin: true });
    const b = body(req);
    if (!['mock', 'real', 'off'].includes(b.mode)) throw fail(400, 'request', '切り替え先を選んでください。');
    const sec = await secrets();
    if (b.mode === 'real') {
      if (opt.trial) throw fail(409, 'trial', '練習用の画面では、本物のAIにはつながりません。');
      if (!sec.llmKey) throw fail(409, 'llm_key', 'さくらのAI Engine のトークンが、まだサーバーに入っていません。');
      if (!(await state.get('llm:checked'))?.ok) throw fail(409, 'llm_check', '先に「接続テスト」を行ってください。');
    }
    const next = { mode: b.mode, faults: b.mode === 'mock' && !!b.faults, confirm: b.confirm !== false };
    await state.set('cfg:llm', next); forget('cfg:llm');
    await audit(s.s, s.u, s.dev.id, 'llm_mode', next);
    return ok({ llm: next, features: await features() });
  }
  async function llmTest(req) {
    const s = await session(req, { admin: true });
    const force = body(req).mode === 'real' ? 'real' : 'mock';
    if (force === 'real' && opt.trial) throw fail(409, 'trial', '練習用の画面では、本物のAIにはつながりません。');
    // 送るのは、いつも同じ架空の文だけ
    const data = { tokens: ['R01', 'R02'], text: '[R01]は朝食8割、水分600ml。夜中に1回トイレに起き、排尿ありです。[R02]は転倒なし。体温36.8度、昼食後の薬は服用済みです。' };
    const want = [['8割', '600', '排尿'], ['転倒なし', '36.8', '服用済み']];
    try {
      const out = await ask(s.s, 'handoff', data, (raw) => validateHandoff(raw, data.tokens), { force });
      const missing = want.flatMap((list, i) => { const all = Object.values(out.results.find((r) => r.token === data.tokens[i])?.items || {}).join('。').normalize('NFKC').replace(/\s/g, ''); return list.filter((w) => !all.includes(w)); });
      const result = { ok: !missing.length, model: out.model, ms: out.ms, input: out.usage.input, output: out.usage.output, yen: force === 'real' ? out.yen : 0, missing, at: new Date(now()).toISOString(), mode: force, results: out.results };
      if (force === 'real') await state.set('llm:checked', { ok: result.ok, model: out.model, ms: out.ms, at: result.at });
      return ok(result);
    } catch (e) { return ok({ ok: false, mode: force, error: e.code || 'llm_unavailable', at: new Date(now()).toISOString() }); }
  }
  async function sttMode(req) {
    const s = await session(req, { admin: true });
    const on = !!body(req).on;
    if (on && !(await secrets()).llmKey) throw fail(409, 'llm_key', 'さくらのAI Engine のトークンが、まだサーバーに入っていません。');
    await state.set('cfg:stt', { on }); forget('cfg:stt');
    await audit(s.s, s.u, s.dev.id, 'stt_mode', { on });
    return ok({ features: await features() });
  }
  async function people(req) {
    const s = await session(req, { admin: true });
    const [m, photos, templates] = await Promise.all([masters(), cached('photos', 60, () => repo.photos()), cached('templates', 60, () => repo.templates())]);
    const row = (kind, p) => {
      const id = kind === 'staff' ? p.staff_id : p.resident_id;
      const photo = photos.find((x) => x.kind === kind && x.id === id);
      const t = templates[`${kind}:${id}`];
      const blocked = kind === 'resident' && opt.residentFaceNeedsConsent && p.consent === false, held = kind === 'resident' && m.trying;
      return { kind, id, name: p.display_name, reading: p.speech_name || '', role: p.role || '', job: p.job || p.role || '', duty: p.duty || '', pin: p.own_pin ? '個別' : pinOf(id), active: p.active, photo: photo ? { file_id: photo.file_id, version: photo.version } : null, face: held ? 'trying' : blocked ? 'consent' : !photo ? 'none' : t?.version === photo.version ? 'ready' : t?.failed === photo.version ? 'failed' : 'waiting' };
    };
    return ok({ people: [...m.staff.filter((x) => x.site_id === s.s || x.all_sites).map((x) => row('staff', x)), ...m.residents.filter((x) => x.site_id === s.s).map((x) => row('resident', x))], roles: (m.roles || []).map((x) => x.name), warnings: m.warnings || [] });
  }
  async function savePerson(req) {
    const s = await session(req, { admin: true });
    const b = body(req), kind = kindOf(b.kind);
    const id = String(b.id || '').normalize('NFKC').toUpperCase().trim();
    const name = String(b.name || '').trim();
    if (!(kind === 'staff' ? /^[A-Z]\d{4}$/ : /^[A-Z]\d{3}$/).test(id)) throw fail(400, 'id', kind === 'staff' ? '職員番号は「S0001」のように、英字1つと数字4桁で入れてください。' : '利用者番号は「U001」のように、英字1つと数字3桁で入れてください。');
    if (!name || name.length > 40 || /[\x00-\x1f<>]/.test(name)) throw fail(400, 'name', 'お名前を入れてください（40文字まで）。');
    const m = await masters();
    const exists = kind === 'staff' ? m.staff.find((x) => x.staff_id === id) : m.residents.find((x) => x.resident_id === id);
    if (exists && exists.site_id !== s.s) throw fail(409, 'duplicate', 'この番号は、ほかの拠点で使われています。');
    if (exists && !b.update) throw fail(409, 'duplicate', 'この番号は、すでに登録されています。');
    const reading = String(b.reading || '').trim().slice(0, 40), role = String(b.role || '').trim().slice(0, 40);
    // 権限の表がある名簿では、役割がないと内容を確定できない。表にある名前だけを受け付ける
    const duty = String(b.duty || '').trim();
    if (duty && !(m.roles || []).some((x) => x.name === duty)) throw fail(400, 'duty', '役割は、権限の表にあるものから選んでください。');
    await repo.upsertPerson(kind, { [kind === 'staff' ? 'staff_id' : 'resident_id']: id, site_id: s.s, display_name: name, ...(kind === 'staff' ? { role: role || exists?.job || exists?.role || '介護', ...(duty ? { duty, perm: m.roles.find((x) => x.name === duty).perm } : {}) } : { speech_name: reading }) }, (await siteOf(s.s)).name);
    forget('masters');
    await audit(s.s, s.u, s.dev.id, exists ? 'person_update' : 'person_add', { kind, person: id });
    return ok({ id });
  }
  // ---------------------------------------------------------------- 管理DB：名簿の表（マスター）
  /** この拠点の利用者・職員・権限・用語・共通設定を、表のまま見せる。 */
  async function master(req) {
    const s = await session(req, { admin: true });
    const m = await masters();
    const R = ['resident_id', 'display_name', 'speech_name', 'kana', 'aliases', 'from', 'to', 'check', 'consent_on', 'consent', 'memo', 'active'];
    const S = ['staff_id', 'display_name', 'job', 'duty', 'role', 'work', 'from', 'to', 'range', 'recent', 'contact', 'deputy', 'perm', 'active', 'all_sites'];
    const [books, setting] = await Promise.all([repo.books ? repo.books().catch(() => []) : [], state.get('cfg:book')]);
    return ok({ book: m.book || null, books, used: setting || null, site: pick(await siteOf(s.s), ['site_id', 'name', 'kind']),
      residents: m.residents.filter((x) => x.site_id === s.s).map((x) => pick(x, R)), staff: m.staff.filter((x) => x.site_id === s.s || x.all_sites).map((x) => pick(x, S)),
      others: m.sites.filter((x) => x.site_id !== s.s).map((x) => ({ name: x.name, residents: m.residents.filter((r) => r.site_id === x.site_id).length, staff: m.staff.filter((r) => r.site_id === x.site_id).length })),
      perms: PERMS, roles: m.roles || [], terms: m.terms || [], common: m.common || [], warnings: m.warnings || [] });
  }
  const bookId = (v) => { if (!/^[\w-]{2,100}$/.test(String(v || ''))) throw fail(400, 'request', '表を選んでください。'); return String(v); };
  const needBooks = () => { if (!repo.readBook) throw fail(409, 'trial', '練習用の画面では、名簿の表を切り替えられません。Googleドライブにつないだ画面で使えます。'); };
  const checkBook = async (id) => {
    const b = await repo.readBook(bookId(id)).catch((e) => { if (e.code === 'roster_format') throw fail(409, 'roster_format', e.message); throw e; });
    const m = b.masters;
    return { ...b, sites: m.sites.map((x) => ({ id: x.site_id, name: x.name, residents: m.residents.filter((r) => r.active && r.site_id === x.site_id).length, staff: m.staff.filter((r) => r.active && (r.site_id === x.site_id || r.all_sites)).length })) };
  };
  async function bookCheck(req) {
    await session(req, { admin: true }); needBooks();
    const b = await checkBook(body(req).id);
    const m = b.masters, row = (kind) => (x) => ({ id: x[`${kind}_id`], name: x.display_name, site: m.sites.find((y) => y.site_id === x.site_id)?.name || '', active: x.active });
    return ok({ id: b.id, name: b.name, sites: b.sites, residents: m.residents.map(row('resident')), staff: m.staff.map(row('staff')), roles: m.roles.length, terms: m.terms.length, common: m.common.length, noConsent: m.residents.filter((x) => x.active && !x.consent).length, warnings: m.warnings });
  }
  async function bookUpload(req) {
    const s = await session(req, { admin: true }); needBooks();
    const b = req.body || new Uint8Array(), name = String(req.query.name || '').normalize('NFKC').replace(/[\x00-\x1f<>:"/\\|?*]/g, '').trim().slice(0, 80);
    if (b.length < 1000 || b.length > 5 * 1024 * 1024 || b[0] !== 0x50 || b[1] !== 0x4b || !/\.xlsx$/i.test(name)) throw fail(400, 'book', 'Excelのファイル（.xlsx・5MBまで）を選んでください。');
    const f = await repo.addBook(name, b);
    await audit(s.s, s.u, s.dev.id, 'book_upload');
    return ok({ id: f.id, name: f.name });
  }
  /** 使う名簿を切り替える。拠点も人も替わるので、この端末を新しい拠点に登録し直して、ログインからやり直す。 */
  async function bookUse(req) {
    const s = await session(req, { admin: true }); needBooks();
    const q = body(req);
    const use = q.use === 'real' ? 'real' : 'try';
    if (q.agreed !== true) throw fail(400, 'agree', use === 'real' ? '契約と同意を確かめてから切り替えてください。' : '2つの約束を確かめてから切り替えてください。');
    if (use === 'real' && opt.trial) throw fail(409, 'trial', '練習用の画面では、実証を始められません。');
    const b = await checkBook(q.id);
    const site = b.sites.find((x) => x.id === q.site);
    if (!site || !site.staff) throw fail(409, 'book', 'この端末で使う拠点（職員がいる拠点）を選んでください。');
    await audit(s.s, s.u, s.dev.id, 'book_use', { from: s.s, to: site.id, use });
    await repo.useBook(b.id, use);
    forget('masters', 'photos', 'templates');
    const to = (await siteOf(tryId(site.id)))?.site_id || site.id;
    await state.set('cfg:book', { at: new Date(now()).toISOString(), by: s.u, name: b.name, use });
    await state.set(`dev:${s.dev.id}`, { site: to, label: s.dev.label, by: s.u, at: new Date(now()).toISOString() });
    return ok({ device_token: await signToken(await key(), { t: 'dev', d: s.dev.id, s: to, exp: now() + 180 * DAY * 1000 }), site: { id: to, name: (await siteOf(to))?.name || site.name }, use });
  }
  const photoTarget = async (req, s) => {
    const kind = kindOf(req.query.kind), id = String(req.query.id || '');
    const p = kind === 'staff' ? (await masters()).staff.find((x) => x.staff_id === id && x.site_id === s.s) : (await masters()).residents.find((x) => x.resident_id === id && x.site_id === s.s);
    if (!p) throw fail(404, 'person', '名簿に見つかりません。');
    return { kind, id };
  };
  async function photoSave(req) {
    const s = await session(req, { admin: true });
    const { kind, id } = await photoTarget(req, s);
    if (kind === 'resident' && (await masters()).trying) throw fail(409, 'trying', '使用感の確認中は、利用者のお顔を登録できません。実証を始めてから撮ってください。');
    const b = req.body || new Uint8Array();
    if (b.length < 2000 || b.length > 3 * 1024 * 1024 || b[0] !== 255 || b[1] !== 216) throw fail(400, 'photo', '写真の形式か大きさを確認してください（JPEG・3MBまで）。');
    const row = await repo.savePhoto(kind, id, b);
    forget('photos');
    await audit(s.s, s.u, s.dev.id, 'photo_save', { kind, person: id });
    return ok(row);
  }
  async function photoRead(req) {
    const s = await session(req, { admin: true });
    const { kind, id } = await photoTarget(req, s);
    const p = (await cached('photos', 60, () => repo.photos())).find((x) => x.kind === kind && x.id === id);
    if (!p) throw fail(404, 'photo', '写真が登録されていません。');
    const f = await repo.readPhoto(p.file_id);
    return { status: 200, bytes: f.bytes, mime: f.mime, headers: { 'x-kc-version': p.version } };
  }
  async function photoRemove(req) {
    const s = await session(req, { admin: true });
    const { kind, id } = await photoTarget(req, s);
    const p = (await repo.photos()).find((x) => x.kind === kind && x.id === id);
    if (p) await repo.removePhoto(p.file_id);
    await repo.saveTemplates((t) => { const n = { ...t }; delete n[`${kind}:${id}`]; return n; });
    forget('photos', 'templates');
    await audit(s.s, s.u, s.dev.id, 'photo_remove', { kind, person: id });
    return ok({ ok: true });
  }
  async function templatesSave(req) {
    const s = await session(req, { admin: true });
    const list = body(req).items;
    if (!Array.isArray(list) || !list.length || list.length > 60) throw fail(400, 'request', '送信内容を確認できません。');
    const [m, photos] = await Promise.all([masters(), repo.photos()]);
    const change = {};
    for (const x of list) {
      const p = photos.find((f) => f.kind === x.kind && f.id === x.id && f.version === x.version);
      const known = x.kind === 'staff' ? m.staff.some((y) => y.staff_id === x.id && (y.site_id === s.s || y.all_sites)) : m.residents.some((y) => y.resident_id === x.id && y.site_id === s.s);
      if (!p || !known) continue;
      change[`${x.kind}:${x.id}`] = validDescriptor(x.descriptor) ? { version: x.version, descriptor: x.descriptor.map((v) => Math.round(v * 1e5) / 1e5), at: new Date(now()).toISOString() } : { failed: x.version };
    }
    await repo.saveTemplates((t) => ({ ...t, ...change }));
    forget('templates', 'photos');
    return ok({ saved: Object.keys(change).length });
  }
  async function deviceCode(req) {
    const s = await session(req, { admin: true });
    const out = await issueCode(s.s, body(req).label, s.u);
    await audit(s.s, s.u, s.dev.id, 'device_code');
    return ok(out);
  }
  async function deviceRevoke(req) {
    const s = await session(req, { admin: true });
    const id = String(body(req).id || '');
    const row = await state.get(`dev:${id}`);
    if (!row || row.site !== s.s) throw fail(404, 'device', '端末が見つかりません。');
    await state.set(`dev:${id}`, { ...row, revoked: new Date(now()).toISOString() });
    forget(`dev:${id}`);
    await audit(s.s, s.u, s.dev.id, 'device_revoke', { label: row.label });
    return ok({ ok: true });
  }

  const routes = {
    'GET /v1/health': async () => ok({ name: 'kebbi-care-pilot', version: API_VERSION, trial: opt.trial }),
    'POST /v1/device/register': registerDevice,
    'GET /v1/entry': async (req) => { const d = await device(req); const [staff, resident] = await Promise.all([facePeople('staff', d.site), facePeople('resident', d.site)]); return ok({ site: { id: d.site, name: (await siteOf(d.site)).name }, label: d.label, faces: { staff: staff.some((p) => p.descriptors.length), resident: resident.some((p) => p.descriptors.length) } }); },
    'POST /v1/auth/face': loginFace, 'POST /v1/auth/pin': loginPin, 'POST /v1/auth/confirm': confirm, 'POST /v1/auth/elevate': elevate,
    'POST /v1/link/open': linkOpen, 'GET /v1/link/roster': linkRoster,
    'GET /v1/bootstrap': bootstrap, 'GET /v1/ops': readOps, 'POST /v1/ops': writeOps,
    'POST /v1/audio/start': audioStart, 'PUT /v1/audio/chunk': audioChunk,
    'POST /v1/ai/summarize': summarize, 'POST /v1/ai/health': healthSummary, 'POST /v1/ai/stt': transcribe,
    'GET /v1/admin/status': adminStatus, 'POST /v1/admin/setup': async (req) => { const s = await session(req, { admin: true }); const r = await repo.setup(); memo.clear(); await audit(s.s, s.u, s.dev.id, 'drive_setup'); return ok(r); },
    'POST /v1/admin/reload': async (req) => { await session(req, { admin: true }); forget('masters', 'photos', 'templates'); await masters(); return people(req); },
    'POST /v1/admin/llm-mode': llmMode, 'POST /v1/admin/llm-test': llmTest, 'POST /v1/admin/stt-mode': sttMode,
    'GET /v1/admin/master': master, 'POST /v1/admin/book-check': bookCheck, 'PUT /v1/admin/book-upload': bookUpload, 'POST /v1/admin/book-use': bookUse,
    'GET /v1/admin/people': people, 'POST /v1/admin/people': savePerson, 'GET /v1/admin/photo': photoRead, 'PUT /v1/admin/photo': photoSave, 'DELETE /v1/admin/photo': photoRemove, 'POST /v1/admin/templates': templatesSave,
    'POST /v1/admin/device-code': deviceCode, 'POST /v1/admin/device-revoke': deviceRevoke,
  };

  /** req: { method, path, query, headers（小文字）, body: Uint8Array, ip } */
  async function handle(req) {
    const t0 = now();
    let res;
    try {
      const audio = req.method === 'GET' && /^\/v1\/audio\/([\w-]{4,80})$/.exec(req.path);
      const route = audio ? (r) => audioRead(r, audio[1]) : routes[`${req.method} ${req.path}`];
      if (!route) throw fail(404, 'missing', '見つかりません。');
      if (req.body && req.body.length > 6 * 1024 * 1024) throw fail(413, 'size', '大きすぎます。');
      res = await route({ query: {}, headers: {}, ...req });
    } catch (e) {
      const known = e.status && e.code;
      res = { status: known ? e.status : 502, json: { code: known ? e.code : 'server', message: known && !/^llm_|^privacy/.test(e.code) ? e.message : '', ...(e.extra || {}) } };
      if (!known) log({ level: 'error', path: req.path.replace(/\/v1\/audio\/.+/, '/v1/audio/*'), error: String(e?.message || e).slice(0, 200) });
    }
    log({ path: req.path.replace(/\/v1\/audio\/[^/]{12,}/, '/v1/audio/*'), method: req.method, status: res.status, ms: now() - t0, code: res.json?.code });
    return res;
  }
  return { handle, issueCode, ready: () => repo.setup(), refresh: () => memo.clear() };
}
export { opTarget };
