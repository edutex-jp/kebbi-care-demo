// 加算レポート：日々の記録から、委員会の資料・取り組みの記録・年1回の報告に使う数字を作る。
// 数字はすべて端末内の記録からの集計。算定できるかどうかの判定はしない。
import { CATEGORIES } from './categories.js';
import { jstStamp } from './csv.js';

// 制度の前提（画面と書類に必ず添える）。確認日を変える時は文言も見直す。
export const RULES = {
  checked: '2026/12/22',
  current: '現行：加算（Ⅰ）100単位／月・加算（Ⅱ）10単位／月（令和6年3月15日 老高発0315第4号）',
  draft: '見直しは審議報告（案）の段階（第281回 介護給付費分科会 2026/12/21）。告示・通知で確定してから使ってください。',
  units: { 1: 100, 2: 10 },
  sources: [
    ['第281回 社会保障審議会介護給付費分科会 資料（厚生労働省）', 'https://www.mhlw.go.jp/stf/newpage_77994.html'],
    ['生産性向上推進体制加算の基本的考え方・事務処理手順（厚生労働省通知）', 'https://www.mhlw.go.jp/content/001227729.pdf'],
    ['介護現場の改善活動の標準的なステップ（厚生労働省）', 'https://www.mhlw.go.jp/kaigoseisansei/what/step.html'],
    ['AI事業者ガイドライン 第1.2版（総務省・経済産業省）', 'https://www.soumu.go.jp/main_content/001064299.pdf'],
  ],
};
// 厚生労働省が示す改善活動の6つの手順。「取り組みの過程がわかる記録」の型に使う。
export const STEPS = [
  { id: 1, name: '準備', hint: '例：プロジェクトの担当者を決めた。経営層から取り組みの開始を伝えた。' },
  { id: 2, name: '課題の見える化', hint: '例：申し送りに時間がかかる時間帯を調べた。' },
  { id: 3, name: '実行計画', hint: '例：夜勤明けの申し送りを、話すだけの方法に変える。期間は3か月。' },
  { id: 4, name: '取り組み', hint: '例：夜勤の職員から使い始め、毎朝の受け取りを画面で確かめた。' },
  { id: 5, name: '振り返り', hint: '例：直した割合が高い項目を、委員会で話し合った。' },
  { id: 6, name: '計画の練り直し', hint: '例：来月は通いの記録にも広げる。' },
];
// 委員会で検討する事項（現行通知の4項目）。
export const AGENDA = [
  { id: 'safety', name: '利用者の安全とケアの質の確保' },
  { id: 'burden', name: '職員の負担軽減と勤務状況への配慮' },
  { id: 'device', name: '介護機器の点検' },
  { id: 'training', name: '職員への研修' },
];

export const ymOf = (iso) => jstStamp(iso).slice(0, 7);
export const recentMonths = (n = 6, now = new Date()) => {
  const [y, m] = ymOf(now.toISOString()).split('-').map(Number);
  return Array.from({ length: n }, (_, i) => { const d = new Date(Date.UTC(y, m - 1 - i, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; });
};
export const monthLabel = (ym) => `${Number(ym.slice(0, 4))}年${Number(ym.slice(5, 7))}月`;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const mean = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);
const median = (list) => {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b), k = s.length >> 1;
  return Math.round(s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2);
};

// 受取者は記録者以外の同じ施設の職員。古いデモに含まれる本人の履歴は数えない。
export function receiptStats(handovers, staff, siteId) {
  const members = new Set(staff.filter(s => s.site_id === siteId).map(s => s.staff_id));
  let expected = 0, actual = 0, received = 0;
  for (const r of handovers) {
    expected += members.size - Number(members.has(r.staff_id));
    const recipients = new Set((r.playbacks || []).map(p => p.staff_id).filter(id => id !== r.staff_id && members.has(id)));
    actual += recipients.size;
    if (recipients.size) received++;
  }
  return { expected, actual, received };
}

/** 1か月分の集計。記録がない指標は null（0 と区別する）。 */
export function monthlySummary({ records, residents, staff, siteId, ym }) {
  const recs = records.filter((r) => r.site_id === siteId && ymOf(r.recorded_at) === ym);
  const ho = recs.filter((r) => r.type === 'handover');
  const hc = recs.filter((r) => r.type === 'health');
  const visits = ho.filter((r) => r.visit);
  const { expected, actual, received } = receiptStats(ho.filter((r) => !r.visit?.routine), staff, siteId);
  const seconds = ho.map((r) => r.input_seconds).filter((n) => Number.isFinite(n) && n > 0);
  const follow = hc.filter((r) => r.follow);
  return {
    ym, days: new Set(recs.map((r) => jstStamp(r.recorded_at).slice(0, 10))).size,
    handoffs: ho.length, handoffPeople: new Set(ho.map((r) => r.resident_id)).size,
    received, receiptRate: pct(actual, expected),
    health: hc.length, healthPeople: new Set(hc.map((r) => r.resident_id)).size,
    people: residents.filter((r) => r.site_id === siteId).length,
    follow: follow.length, followReviewed: follow.filter((r) => r.review).length,
    inputMean: mean(seconds), inputMedian: median(seconds),
    edited: ho.filter((r) => r.edited).length, editRate: pct(ho.filter((r) => r.edited).length, ho.length),
    visits: visits.length, visitMinutes: visits.reduce((a, r) => a + (r.visit.minutes || 0), 0),
    exported: recs.filter((r) => r.exported).length, records: recs.length,
  };
}

// ---- AI要約を職員が直した割合
const monday = (iso) => {
  const d = new Date(`${jstStamp(iso).slice(0, 10)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
/** unit: 'week' | 'month'。古い順。記録のない期間は rate: null。 */
export function editTrend(records, siteId, unit = 'week', count = 8, now = new Date()) {
  const keyOf = unit === 'month' ? ymOf : monday;
  const keys = unit === 'month' ? recentMonths(count, now).reverse()
    : Array.from({ length: count }, (_, i) => monday(new Date(now.getTime() - (count - 1 - i) * 7 * 864e5).toISOString()));
  const ho = records.filter((r) => r.site_id === siteId && r.type === 'handover');
  return keys.map((key) => {
    const list = ho.filter((r) => keyOf(r.recorded_at) === key);
    const edited = list.filter((r) => r.edited).length;
    return { key, label: unit === 'month' ? `${Number(key.slice(5, 7))}月` : `${Number(key.slice(5, 7))}/${Number(key.slice(8, 10))}`, total: list.length, edited, rate: pct(edited, list.length) };
  });
}
/** 区分ごとの修正率。AIの案（ai_items）を残している記録だけを数える。 */
export function editByCategory(records, siteId) {
  const list = records.filter((r) => r.site_id === siteId && r.type === 'handover' && r.ai_items);
  return CATEGORIES.map((c) => {
    const rows = list.filter((r) => r.ai_items[c.key] || r.items?.[c.key]);
    const edited = rows.filter((r) => String(r.ai_items[c.key] || '').trim() !== String(r.items?.[c.key] || '').trim()).length;
    return { key: c.key, name: c.short, total: rows.length, edited, rate: pct(edited, rows.length) };
  });
}

/** 職員別・時間帯別の業務量（アプリに残った操作の件数。業務全体の量ではない）。 */
export function workload({ records, staff, siteId, ym }) {
  const recs = records.filter((r) => r.site_id === siteId && ymOf(r.recorded_at) === ym);
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, record: 0, receive: 0, health: 0 }));
  const people = new Map(staff.filter((s) => s.site_id === siteId).map((s) => [s.staff_id, { staff_id: s.staff_id, name: s.display_name, role: s.role, record: 0, visit: 0, receive: 0, review: 0, seconds: 0 }]));
  const hourOf = (iso) => Number(jstStamp(iso).slice(11, 13));
  recs.forEach((r) => {
    const h = hours[hourOf(r.recorded_at)];
    if (!h) return;
    if (r.type === 'health') h.health++; else h.record++;
    const who = people.get(r.staff_id);
    if (r.type === 'handover' && who) { who.record++; if (r.visit) who.visit++; who.seconds += r.input_seconds || 0; }
    if (r.review && people.has(r.review.staff_id)) people.get(r.review.staff_id).review++;
  });
  records.filter((r) => r.site_id === siteId && r.type === 'handover').forEach((r) => (r.playbacks || []).forEach((p) => {
    if (ymOf(p.played_at) !== ym) return;
    const h = hours[hourOf(p.played_at)];
    if (h) h.receive++;
    if (people.has(p.staff_id)) people.get(p.staff_id).receive++;
  }));
  return { hours, people: [...people.values()] };
}

/** 次の委員会の目安。現行は3か月に1回以上（案では「適切な頻度」）。 */
export function committeeStatus(list = [], today = jstStamp(new Date().toISOString()).slice(0, 10)) {
  const dates = list.map((c) => c.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= today).sort();
  const last = dates.at(-1);
  if (!last) return { last: '', due: '', days: null };
  const d = new Date(`${last}T00:00:00Z`);
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + 3);
  if (d.getUTCDate() !== day) d.setUTCDate(0); // 11/30 の3か月後は 2/28
  const due = d.toISOString().slice(0, 10);
  return { last, due, days: Math.round((d - new Date(`${today}T00:00:00Z`)) / 864e5) };
}

// ---- 年1回の実績（入力した数字の前後比較と、転記用CSV）
export const ANNUAL_FIELDS = [
  { key: 'who5', name: '利用者の満足度（WHO-5 の平均点）', unit: '点', better: 'up', tier: 2 },
  { key: 'staff', name: '対象の介護職員数', unit: '人', better: '', tier: 2 },
  { key: 'hours', name: '総業務時間（1人1か月の平均）', unit: '時間', better: 'down', tier: 2 },
  { key: 'overtime', name: '超過勤務時間（1人1か月の平均）', unit: '時間', better: 'down', tier: 2 },
  { key: 'leave', name: '年次有給休暇の取得（1人の平均）', unit: '日', better: 'up', tier: 2 },
  { key: 'srs18', name: '心理的負担（SRS-18 の平均点）', unit: '点', better: 'down', tier: 1 },
];
export function compareAnnual(before = {}, after = {}) {
  const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
  return ANNUAL_FIELDS.map((f) => {
    const a = num(before[f.key]), b = num(after[f.key]);
    const diff = a === null || b === null ? null : Math.round((b - a) * 10) / 10;
    const state = diff === null || !f.better ? '' : diff === 0 ? '維持' : (diff > 0) === (f.better === 'up') ? '改善' : '悪化';
    return { ...f, before: a, after: b, diff, state };
  });
}

/** 費用対効果の試算。月額の利用料は未定のため、入力された時だけ差し引く。 */
export function estimate({ users = 0, tier = 0, yen = 10, savedMinutes = 0, wage = 0, workDays = 30, fee = null }) {
  const n = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Number(v)) : 0);
  const units = n(users) * (RULES.units[tier] || 0);
  const income = Math.floor(units * n(yen));
  const hours = Math.round((n(savedMinutes) * n(workDays)) / 6) / 10;
  const labor = Math.round(hours * n(wage));
  const cost = fee === null || fee === '' ? null : n(fee);
  return { units, income, hours, labor, fee: cost, net: cost === null ? null : income - cost };
}
