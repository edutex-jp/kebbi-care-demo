// 訪問・通所の記録。申し送りと同じ記録に「いつ・どこで・何をしたか」を足した形で保存する。
export const SERVICES = [
  { id: 'visit_care', name: '訪問介護', place: '訪問', tasks: ['toilet', 'meal', 'bath', 'dress', 'transfer', 'medicine', 'watch', 'clean', 'laundry', 'cook', 'shop'] },
  { id: 'visit_nurse', name: '訪問看護', place: '訪問', tasks: ['observe', 'vital', 'medicine', 'treatment', 'bath', 'toilet', 'consult'] },
  { id: 'day', name: '通い・通所', place: '通い', tasks: ['pickup', 'vital', 'meal', 'bath', 'toilet', 'oral', 'training', 'activity', 'medicine'] },
  { id: 'stay', name: '泊まり', place: '泊まり', tasks: ['meal', 'toilet', 'dress', 'transfer', 'medicine', 'watch', 'observe'] },
];
const TASKS = {
  toilet: '排泄の介助', meal: '食事の介助', bath: '入浴・清拭', dress: '着替え・整容', transfer: '移動・移乗', medicine: '服薬の確認', watch: '見守り・声かけ',
  clean: '掃除', laundry: '洗濯', cook: '調理・配膳', shop: '買い物', observe: '状態の観察', vital: 'バイタルの確認', treatment: '医療処置', consult: '相談・助言',
  pickup: '送迎', oral: '口腔ケア', training: '機能訓練', activity: 'レクリエーション',
};
export const serviceOf = (id) => SERVICES.find((s) => s.id === id) || SERVICES[0];
export const serviceLabel = (id) => (SERVICES.find((s) => s.id === id) || {}).name || '';
export const taskName = (id) => TASKS[id] || id;
/** 実施内容を、画面と同じ並び順の名前にする。 */
export const taskLabels = (service, tasks = []) => serviceOf(service).tasks.filter((t) => tasks.includes(t)).map(taskName);

/** 開始・終了から提供時間（分）。日をまたぐ泊まりにも対応。 */
export function minutesBetween(start, end) {
  const a = Date.parse(start), b = Date.parse(end);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.floor(b / 60000) - Math.floor(a / 60000);
}
/** 保存前の確かめ。直す必要がある所を日本語で返す。 */
export function visitProblems(v, now = Date.now()) {
  const out = [];
  if (!v.resident_id) out.push('利用者を選んでください。');
  if (!v.start_at) out.push('開始の時刻を入れてください。');
  if (!v.end_at) out.push('終了の時刻を入れてください。');
  const minutes = v.start_at && v.end_at ? minutesBetween(v.start_at, v.end_at) : 0;
  if (minutes === null) out.push('終了が開始より前になっています。');
  else if (minutes > 24 * 60) out.push('24時間を超えています。時刻を確かめてください。');
  if (v.start_at && Date.parse(v.start_at) > now + 60000 || v.end_at && Date.parse(v.end_at) > now + 60000) out.push('これから先の時刻が入っています。');
  const hasText = v.items == null ? String(v.text || '').trim() : Object.values(v.items).some(t => String(t || '').trim());
  if (!(v.tasks || []).length && !hasText) out.push('実施内容か、様子の記録を入れてください。');
  return out;
}
// 日付と時刻の入力欄（端末の時間）と、保存用のISO文字列の変換
const p2 = (n) => String(n).padStart(2, '0');
export const toLocalInput = (iso) => { const d = new Date(iso); return iso && Number.isFinite(+d) ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}T${p2(d.getHours())}:${p2(d.getMinutes())}` : ''; };
export const fromLocalInput = (v) => { const d = new Date(v); return v && Number.isFinite(+d) ? d.toISOString() : ''; };
