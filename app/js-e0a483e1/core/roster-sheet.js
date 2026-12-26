// 名簿（利用者マスター・職員マスター）の読み取り。既存の管理DB（Kebbi Care 4）・「マスタ登録シート」と同じ表の形を使う。
const BROKEN = /^#(?:REF|N\/A|NAME|VALUE|DIV\/0|NUM|NULL|ERROR|SPILL|CALC)[!?]?$/i; // 式が壊れた欄は、空として扱う
const text = (v) => { const s = v == null ? '' : String(v).trim(); return BROKEN.test(s) ? '' : s; };
const norm = (v) => text(v).normalize('NFKC').replace(/[\s_\-()（）・]/g, '').toLowerCase();
const day = (v) => {
  const s = text(v);
  if (!s) return null;
  if (/^\d{5}(\.\d+)?$/.test(s)) return Date.UTC(1899, 11, 30) + Number(s) * 864e5; // 表計算ソフトの日付の数値
  const m = s.normalize('NFKC').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) - 9 * 3600e3 : null;
};
const isoDay = (v) => { const d = day(v); return d == null ? '' : new Date(d + 9 * 3600e3).toISOString().slice(0, 10); };
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0).toString(16).padStart(8, '0'); };
export const hueOf = (id) => parseInt(hash(id).slice(0, 4), 16) % 360;

export const SHEETS = { resident: '利用者マスター', staff: '職員マスター', site: '拠点マスター' };
/** 名簿と一緒に読む表。シートの名前は、始まりが同じなら同じ表とみなす（例：「権限（役割別）」）。 */
export const EXTRA_SHEETS = { role: '権限', term: '呼称', common: '共通設定' };
export const sheetKey = (title) => { const t = norm(title); return Object.values(SHEETS).find((x) => t === norm(x)) || Object.values(EXTRA_SHEETS).find((x) => t.startsWith(norm(x))) || ''; };
export const PERMS = [['write', '入力・訂正'], ['fix', '内容の確定'], ['raw', '閲覧・原文'], ['play', 'Kebbi音声再生']];
export const RESIDENT_HEAD = ['利用者ID', '所属拠点', '利用開始日', '利用終了日', '画面表示名', '発話名（Kebbiが読む名前）', '読み（ひらがな）', '認識させたい呼び名（複数は「、」区切り）', '同名・類似音時の確認方法', '同意確認台帳 照合日', '備考'];
export const STAFF_HEAD = ['職員ID', '表示名', '役割（権限シートから選択）', '職種', '所属拠点', '扱える利用者／拠点の範囲', '勤務形態', '利用開始日', '利用終了日'];

/**
 * ログインに使う4桁。
 *  職員：頭のアルファベットを除いた4桁（S0012 → 0012）
 *  利用者：アルファベットを除いた3桁の頭に0を付ける（U012 → 0012）
 */
export const pinOf = (id) => {
  const d = text(id).normalize('NFKC').replace(/\D/g, '');
  return d ? d.padStart(4, '0').slice(-4) : '';
};

function table(rows, first) {
  const at = (rows || []).findIndex((r) => norm(r?.[0]).startsWith(norm(first)));
  if (at < 0) return null;
  const heads = rows[at].map(norm);
  const col = (...names) => { for (const n of names) { const i = heads.findIndex((h) => h.startsWith(norm(n))); if (i >= 0) return i; } return -1; };
  return { at, col, width: rows[at].length, body: rows.slice(at + 1).map((r, i) => ({ row: at + 2 + i, cell: (i2) => (i2 < 0 ? '' : text(r?.[i2])) })) };
}

const can = (v) => !/^(?:不可|×|✕|なし|no)/i.test(text(v).normalize('NFKC'));
/** 「権限（役割別）」。表がない時は null（全員がすべて使える）。 */
export function readRoles(rows) {
  const t = table(rows, '役割名');
  if (!t) return null;
  const at = PERMS.map(([k, label]) => [k, t.col(label)]);
  const perm = (r) => Object.fromEntries(at.filter(([, i]) => i >= 0).map(([k, i]) => [k, can(r.cell(i))]));
  const roles = [], except = new Map();
  for (const r of t.body) {
    if (!r.cell(0) || /^個人差|^例外|^職員ID/.test(r.cell(0))) break;
    // 役割名だけで可・不可が空の行は、まだ決まっていない行として使わない
    if (at.some(([, i]) => i >= 0 && r.cell(i))) roles.push({ name: r.cell(0), range: r.cell(t.col('対象範囲')), note: r.cell(t.col('備考')), perm: perm(r) });
  }
  const e = table(rows, '職員ID');
  if (e) for (const r of e.body) if (r.cell(0) && !skip(r.cell(0))) except.set(r.cell(0).normalize('NFKC').toUpperCase(), Object.fromEntries(PERMS.map(([k, label]) => [k, e.col(label)]).filter(([, i]) => i >= 0 && r.cell(i)).map(([k, i]) => [k, can(r.cell(i))])));
  return roles.length ? { roles, except } : null;
}
/** 「呼称・用語登録」。Kebbiの読み方と、通常・やさしいモードの言い方。 */
export function readTerms(rows) {
  const t = table(rows, 'ID');
  if (!t) return [];
  const c = { kind: t.col('種類'), read: t.col('読み方'), normal: t.col('通常モード'), easy: t.col('やさしいモード'), note: t.col('条件') };
  return t.body.filter((r) => !/架空|例/.test(r.cell(0)) && (r.cell(c.normal) || r.cell(c.read))).slice(0, 500).map((r) => ({ id: r.cell(0), kind: r.cell(c.kind), reading: r.cell(c.read), normal: r.cell(c.normal), easy: r.cell(c.easy), note: r.cell(c.note) }));
}
export function readCommon(rows) {
  const t = table(rows, '区分');
  return t ? t.body.filter((r) => r.cell(1)).slice(0, 60).map((r) => ({ group: r.cell(0), item: r.cell(1), value: r.cell(2), note: r.cell(3) })) : [];
}

/** 表の行（配列の配列）から、アプリが使う名簿を作る。読めない行は warnings に理由を残す。 */
export function readRoster(sheets, now = Date.now()) {
  const warnings = [];
  const residentTable = table(sheets[SHEETS.resident], '利用者ID');
  const staffTable = table(sheets[SHEETS.staff], '職員ID');
  if (!residentTable) throw Object.assign(new Error('「利用者マスター」の見出し（利用者ID）が見つかりません。'), { code: 'roster_format' });
  if (!staffTable) throw Object.assign(new Error('「職員マスター」の見出し（職員ID）が見つかりません。'), { code: 'roster_format' });
  const siteTable = table(sheets[SHEETS.site], '拠点ID');
  const sites = [];
  const siteKeys = new Map();
  const addSite = (site, names) => { sites.push(site); names.filter(Boolean).forEach((n) => siteKeys.set(norm(n), site.site_id)); };
  if (siteTable) for (const r of siteTable.body) {
    const id = r.cell(0), name = r.cell(siteTable.col('拠点名', '名称'));
    if (!id || !name || !/^[\w-]{2,40}$/.test(id)) continue;
    addSite({ site_id: id, name, kind: r.cell(siteTable.col('種別', 'サービス')) }, [id, name, ...r.cell(siteTable.col('別名')).split(/[、,]/)]);
  }
  const rCol = residentTable.col('所属拠点', '拠点'), sCol = staffTable.col('所属拠点', '拠点');
  const names = [...new Set([...residentTable.body.map((r) => (skip(r.cell(0)) ? '' : r.cell(rCol))), ...staffTable.body.map((r) => (skip(r.cell(0)) ? '' : r.cell(sCol)))].filter(Boolean))].sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (siteKeys.has(norm(name))) continue;
    // 「つばさの家」と「つばさの家東」のような略記は、候補が1つだけの時に同じ拠点とみなす
    const longer = sites.filter((s) => norm(s.name).startsWith(norm(name)));
    if (longer.length === 1 && norm(name).length >= 3) { siteKeys.set(norm(name), longer[0].site_id); warnings.push(`拠点「${name}」は「${longer[0].name}」と同じ拠点として扱いました。違う場合は「拠点マスター」を作ってください。`); continue; }
    addSite({ site_id: `site-${hash(norm(name))}`, name, kind: '' }, [name]);
  }
  const seen = new Set();
  const usable = (kind, r) => {
    const id = r.cell(0).normalize('NFKC').toUpperCase();
    if (!id || skip(r.cell(0))) return null;
    const label = kind === 'staff' ? '職員マスター' : '利用者マスター';
    if (!/^[A-Z]{0,3}\d{1,6}$/.test(id)) { warnings.push(`${label} ${r.row}行目：ID「${id}」の形が正しくありません。`); return null; }
    if (seen.has(kind + id)) { warnings.push(`${label} ${r.row}行目：ID「${id}」が重複しています。先の行を使います。`); return null; }
    seen.add(kind + id);
    return id;
  };
  const inTerm = (from, to) => (from == null || from <= now) && (to == null || to + 864e5 > now);
  const residents = [], staff = [];
  const R = { name: residentTable.col('画面表示名', '氏名', '表示名'), speech: residentTable.col('発話名'), kana: residentTable.col('読み'), alias: residentTable.col('認識させたい呼び名'), from: residentTable.col('利用開始日'), to: residentTable.col('利用終了日'), consent: residentTable.col('同意確認'), check: residentTable.col('同名'), memo: residentTable.col('備考'), pin: residentTable.col('暗証番号', 'PIN') };
  for (const r of residentTable.body) {
    const id = usable('resident', r);
    if (!id) continue;
    const site_id = siteKeys.get(norm(r.cell(rCol)));
    if (!site_id) { warnings.push(`利用者マスター ${r.row}行目：所属拠点が空欄です。`); continue; }
    const display = r.cell(R.name) || id;
    residents.push({ resident_id: id, site_id, display_name: display, speech_name: r.cell(R.speech).replace(/さん$/, '') || r.cell(R.kana), aliases: r.cell(R.alias).split(/[、,]/).map((x) => x.trim()).filter(Boolean).filter((x) => x !== `${display}さん`).slice(0, 8),
      active: inTerm(day(r.cell(R.from)), day(r.cell(R.to))), consent: R.consent < 0 ? null : !!r.cell(R.consent), own_pin: /^\d{4}$/.test(r.cell(R.pin)) ? r.cell(R.pin) : '', row: r.row,
      kana: r.cell(R.kana), from: isoDay(r.cell(R.from)), to: isoDay(r.cell(R.to)), check: r.cell(R.check), consent_on: isoDay(r.cell(R.consent)) || r.cell(R.consent), memo: r.cell(R.memo) });
  }
  const rules = readRoles(sheets[EXTRA_SHEETS.role]);
  const ruleOf = new Map((rules?.roles || []).map((x) => [norm(x.name), x.perm]));
  const noRole = [];
  const S = { name: staffTable.col('表示名', '氏名', '職員名'), role: staffTable.col('役割'), job: staffTable.col('職種'), range: staffTable.col('扱える利用者'), work: staffTable.col('勤務形態'), recent: staffTable.col('前回勤務日'), contact: staffTable.col('連絡方法'), deputy: staffTable.col('代行者ID'), from: staffTable.col('利用開始日'), to: staffTable.col('利用終了日'), pin: staffTable.col('暗証番号', 'PIN') };
  for (const r of staffTable.body) {
    const id = usable('staff', r);
    if (!id) continue;
    const site_id = siteKeys.get(norm(r.cell(sCol)));
    if (!site_id) { warnings.push(`職員マスター ${r.row}行目：所属拠点が空欄です。`); continue; }
    const duty = r.cell(S.role);
    // 役割が権限の表にない方は、入力まではできて、確定はできないことにする（安全な側）
    const perm = !rules ? null : { write: true, fix: true, raw: true, play: true, ...(ruleOf.get(norm(duty)) || { fix: false }), ...(rules.except.get(id) || {}) };
    if (rules && !ruleOf.has(norm(duty))) noRole.push(id);
    staff.push({ staff_id: id, site_id, display_name: r.cell(S.name) || id, role: [r.cell(S.job), r.cell(S.role)].filter(Boolean).join('・') || '職員', all_sites: /全(?:拠点|施設)|すべての拠点/.test(r.cell(S.range)),
      active: inTerm(day(r.cell(S.from)), day(r.cell(S.to))), own_pin: /^\d{4}$/.test(r.cell(S.pin)) ? r.cell(S.pin) : '', row: r.row,
      job: r.cell(S.job), duty, perm, work: r.cell(S.work), from: isoDay(r.cell(S.from)), to: isoDay(r.cell(S.to)), range: r.cell(S.range), recent: r.cell(S.recent), contact: r.cell(S.contact), deputy: r.cell(S.deputy).normalize('NFKC').toUpperCase() });
  }
  if (noRole.length) warnings.push(`役割が「権限（役割別）」の表にない職員が${noRole.length}人います（${noRole.slice(0, 5).join('、')}${noRole.length > 5 ? ' ほか' : ''}）。入力はできますが、内容の確定はできません。`);
  if (R.consent >= 0) { const n = residents.filter((x) => x.active && !x.consent).length; if (n) warnings.push(`「同意確認台帳 照合日」が空の利用者が${n}人います。同意を確かめ、日付を入れてください。お顔でのログインは、日付が入るまで使えません。`); }
  for (const site of sites) {
    const n = staff.filter((x) => x.active && x.site_id === site.site_id && !x.all_sites).length;
    if (n && residents.length && !residents.some((x) => x.site_id === site.site_id)) warnings.push(`拠点「${site.name}」には利用者がいません（職員${n}人）。ほかの拠点の利用者を担当する職員は、「扱える利用者／拠点の範囲」に「全拠点」と入れてください。`);
  }
  const pins = new Map();
  for (const s of staff.filter((x) => x.active)) { const k = s.site_id + pinOf(s.staff_id); if (pins.has(k)) warnings.push(`職員 ${pins.get(k)} と ${s.staff_id} は番号の4桁が同じです。ログインの時に名前を選びます。`); else pins.set(k, s.staff_id); }
  return { sites, residents, staff, warnings, roles: rules?.roles || [], terms: readTerms(sheets[EXTRA_SHEETS.term]), common: readCommon(sheets[EXTRA_SHEETS.common]) };
}
/**
 * 使用感の確認：拠点のIDと名前を別にする。記録・録音・端末の登録が、実証を始めた後のものと混ざらない。
 * 実証を始めると拠点が替わるので、確認用の端末と記録は、そのまま続きには使えない。
 */
export const TRY = '（確認用）';
export const tryId = (id) => `${id}-try`;
export const forTry = (m) => ({ ...m, trying: true, sites: m.sites.map((s) => ({ ...s, site_id: tryId(s.site_id), name: `${s.name}${TRY}` })), residents: m.residents.map((r) => ({ ...r, site_id: tryId(r.site_id) })), staff: m.staff.map((s) => ({ ...s, site_id: tryId(s.site_id) })) });
function skip(id) { return !text(id) || /架空|例/.test(id); }

/** 顔写真のファイル名（S0001.jpg／0001.jpg／U001_山田.png）から、誰の写真かを決める。推測が必要な時は null。 */
export function photoOwner(name, folderKind, roster) {
  const base = text(name).normalize('NFKC').replace(/\.[a-z]{3,4}$/i, '');
  const full = base.match(/^([A-Za-z]{1,3}\d{1,6})(?:[_\s\-.]|$)/)?.[1]?.toUpperCase();
  const pools = [['staff', roster.staff, 'staff_id'], ['resident', roster.residents, 'resident_id']].filter(([k]) => !folderKind || k === folderKind);
  if (full) for (const [kind, list, key] of pools) if (list.some((x) => x[key] === full)) return { kind, id: full };
  const digits = base.match(/^(\d{3,4})(?:[_\s\-.]|$)/)?.[1];
  if (digits && folderKind) {
    const [, list, key] = pools[0];
    const hit = list.filter((x) => pinOf(x[key]) === digits.padStart(4, '0'));
    if (hit.length === 1) return { kind: folderKind, id: hit[0][key] };
  }
  return null;
}
