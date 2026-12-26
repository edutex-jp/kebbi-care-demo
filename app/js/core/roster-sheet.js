// 名簿（利用者マスター・職員マスター）の読み取り。既存の管理DB（Kebbi Care 4）と同じ表の形を使う。
const text = (v) => (v == null ? '' : String(v).trim());
const norm = (v) => text(v).normalize('NFKC').replace(/[\s_\-()（）・]/g, '').toLowerCase();
const day = (v) => {
  const s = text(v);
  if (!s) return null;
  if (/^\d{5}(\.\d+)?$/.test(s)) return Date.UTC(1899, 11, 30) + Number(s) * 864e5; // 表計算ソフトの日付の数値
  const m = s.normalize('NFKC').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) - 9 * 3600e3 : null;
};
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 0).toString(16).padStart(8, '0'); };
export const hueOf = (id) => parseInt(hash(id).slice(0, 4), 16) % 360;

export const SHEETS = { resident: '利用者マスター', staff: '職員マスター', site: '拠点マスター' };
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
    // 「ゆるり・あ」と「ゆるり・あ鶴舞」のような略記は、候補が1つだけの時に同じ拠点とみなす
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
  const R = { name: residentTable.col('画面表示名', '氏名', '表示名'), speech: residentTable.col('発話名'), kana: residentTable.col('読み'), alias: residentTable.col('認識させたい呼び名'), from: residentTable.col('利用開始日'), to: residentTable.col('利用終了日'), consent: residentTable.col('同意確認'), pin: residentTable.col('暗証番号', 'PIN') };
  for (const r of residentTable.body) {
    const id = usable('resident', r);
    if (!id) continue;
    const site_id = siteKeys.get(norm(r.cell(rCol)));
    if (!site_id) { warnings.push(`利用者マスター ${r.row}行目：所属拠点が空欄です。`); continue; }
    const display = r.cell(R.name) || id;
    residents.push({ resident_id: id, site_id, display_name: display, speech_name: r.cell(R.speech).replace(/さん$/, '') || r.cell(R.kana), aliases: r.cell(R.alias).split(/[、,]/).map((x) => x.trim()).filter(Boolean).filter((x) => x !== `${display}さん`).slice(0, 8),
      active: inTerm(day(r.cell(R.from)), day(r.cell(R.to))), consent: R.consent < 0 ? null : !!r.cell(R.consent), own_pin: /^\d{4}$/.test(r.cell(R.pin)) ? r.cell(R.pin) : '', row: r.row });
  }
  const S = { name: staffTable.col('表示名', '氏名', '職員名'), role: staffTable.col('役割'), job: staffTable.col('職種'), range: staffTable.col('扱える利用者'), from: staffTable.col('利用開始日'), to: staffTable.col('利用終了日'), pin: staffTable.col('暗証番号', 'PIN') };
  for (const r of staffTable.body) {
    const id = usable('staff', r);
    if (!id) continue;
    const site_id = siteKeys.get(norm(r.cell(sCol)));
    if (!site_id) { warnings.push(`職員マスター ${r.row}行目：所属拠点が空欄です。`); continue; }
    staff.push({ staff_id: id, site_id, display_name: r.cell(S.name) || id, role: [r.cell(S.job), r.cell(S.role)].filter(Boolean).join('・') || '職員', all_sites: /全(?:拠点|施設)|すべての拠点/.test(r.cell(S.range)),
      active: inTerm(day(r.cell(S.from)), day(r.cell(S.to))), own_pin: /^\d{4}$/.test(r.cell(S.pin)) ? r.cell(S.pin) : '', row: r.row });
  }
  const pins = new Map();
  for (const s of staff.filter((x) => x.active)) { const k = s.site_id + pinOf(s.staff_id); if (pins.has(k)) warnings.push(`職員 ${pins.get(k)} と ${s.staff_id} は番号の4桁が同じです。ログインの時に名前を選びます。`); else pins.set(k, s.staff_id); }
  return { sites, residents, staff, warnings };
}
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
