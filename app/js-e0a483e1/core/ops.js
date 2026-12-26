// 端末とドライブの間でやり取りする「記録の出来事」。追記だけで持つので、同時に書いても消し合わない。
// アプリは届いた順にたたみ込んで、いまの状態を作る。
import { checkNote } from './notes.js';
export const OP_TYPES = ['note', 'record', 'vital', 'receipt', 'review', 'health_result', 'exported', 'meta', 'audit', 'ai'];
const MAX_JSON = 45000; // 表計算の1セルに入る長さ（5万文字）より短くする
const isoOk = (v) => typeof v === 'string' && Number.isFinite(Date.parse(v)) && Date.parse(v) < Date.now() + 10 * 60e3;
const idOk = (v) => typeof v === 'string' && /^[\w:.\-]{3,120}$/.test(v);

/** 送ってよい出来事か。だめな時は理由を返す。who: { site, kind, id, admin, residents, staff } */
export function checkOp(o, who) {
  if (!o || typeof o !== 'object' || !idOk(o.op) || !OP_TYPES.includes(o.type) || !isoOk(o.at) || !o.data || typeof o.data !== 'object') return '形式が違います';
  if (JSON.stringify(o.data).length > MAX_JSON) return '1件の内容が長すぎます';
  const d = o.data;
  const resident = (id) => who.residents.some((r) => r.resident_id === id && r.site_id === who.site);
  const staffHere = (id) => who.staff.some((s) => s.staff_id === id && (s.site_id === who.site || s.all_sites));
  if (who.kind === 'resident') {
    // 利用者のログインで残せるのは、本人の健康チェックだけ
    if (o.type === 'record') return d.type === 'health' && d.resident_id === who.id && d.site_id === who.site ? '' : '本人の健康チェックだけを保存できます';
    if (o.type === 'vital') return d.resident_id === who.id && d.site_id === who.site ? '' : '本人の測定だけを保存できます';
    if (o.type === 'health_result' || o.type === 'ai') return idOk(d.id) ? '' : '形式が違います';
    return o.type === 'audit' ? '' : 'この操作はできません';
  }
  if (!staffHere(o.actor)) return '記録した職員が名簿にありません';
  const perm = who.staff.find((s) => s.staff_id === o.actor)?.perm; // 権限（役割別）の表。ない時は制限なし
  switch (o.type) {
    case 'record':
      if (!idOk(d.id) || d.site_id !== who.site || !resident(d.resident_id) || !['handover', 'health'].includes(d.type) || !isoOk(d.recorded_at)) return '拠点か利用者が名簿と合いません';
      if (d.type === 'handover' && !staffHere(d.staff_id)) return '記録した職員が名簿にありません';
      if (d.type === 'handover' && perm?.write === false) return '申し送りを入力できる役割ではありません（権限の表）';
      return '';
    case 'note': return d.by !== o.actor ? '書いた職員が違います' : d.kind === 'fix' && perm?.fix === false ? '内容を確定できる役割ではありません（権限の表）' : checkNote(d, { site: who.site, staffHere, resident });
    case 'vital': return idOk(d.id) && d.site_id === who.site && resident(d.resident_id) ? '' : '拠点か利用者が名簿と合いません';
    case 'receipt': return idOk(d.id) && d.staff_id === o.actor ? '' : 'ほかの職員の受け取りは記録できません';
    case 'review': return idOk(d.id) && d.review?.staff_id === o.actor ? '' : '確認した職員が違います';
    case 'health_result': case 'ai': return idOk(d.id) ? '' : '形式が違います';
    case 'exported': return Array.isArray(d.records) && Array.isArray(d.vitals) ? '' : '形式が違います';
    case 'meta': return /^(kasan|caresoft):[\w-]+$/.test(d.key || '') && d.key.endsWith(`:${who.site}`) ? '' : 'この設定は共有できません';
    default: return '';
  }
}
export const opTarget = (o) => o.data?.id || o.data?.key || '';

/**
 * 出来事を状態に反映する。state は { records:Map, vitals:Map, meta:Map, audit:Map, seen:Set }。
 * 同じ出来事が2回届いても結果は変わらない。
 */
export function applyOp(state, o) {
  if (state.seen.has(o.op)) return false;
  state.seen.add(o.op);
  const d = o.data;
  const rec = () => state.records.get(d.id);
  switch (o.type) {
    case 'record': if (!state.records.has(d.id)) state.records.set(d.id, { ...d, playbacks: d.playbacks || [] }); return true;
    case 'vital': if (!state.vitals.has(d.id)) state.vitals.set(d.id, d); return true;
    case 'receipt': {
      const r = rec();
      if (!r) return false;
      const rest = (r.playbacks || []).filter((p) => p.staff_id !== d.staff_id);
      state.records.set(d.id, { ...r, playbacks: d.mode ? [...rest, { staff_id: d.staff_id, played_at: d.at, mode: d.mode }] : rest });
      return true;
    }
    case 'review': { const r = rec(); if (r && !r.review) state.records.set(d.id, { ...r, review: d.review }); return true; }
    case 'health_result': { const r = rec(); if (r && !r.health_result) state.records.set(d.id, { ...r, health_result: d.value }); return true; }
    case 'ai': { const r = rec(); if (r) state.records.set(d.id, { ...r, ai_health: d.ai }); return true; }
    case 'exported':
      for (const [map, ids] of [[state.records, d.records], [state.vitals, d.vitals]]) for (const id of ids) {
        const r = map.get(id);
        if (!r) continue;
        const next = { ...r };
        if (d.exported) next.exported = d.exported; else delete next.exported;
        map.set(id, next);
      }
      return true;
    case 'meta': state.meta.set(d.key, { key: d.key, value: d.value, at: o.at }); return true;
    case 'note': {
      // 同じ書き込みは、後から書いた方を残す（届く順番が前後しても同じ結果になる）
      const key = `note:${d.id}`, old = state.meta.get(key);
      if (old && old.value.at >= d.at) return false;
      state.meta.set(key, { key, value: d, at: o.at });
      return true;
    }
    case 'audit': state.audit.set(d.id || o.op, { ...d, id: d.id || o.op, at: d.at || o.at }); return true;
    default: return false;
  }
}
