// 練習用の名簿と記録（すべて架空）。番号の付け方は実際の施設と同じ形にして、本番と同じ操作を確かめられるようにする。
import { DEMO_SITES, DEMO_RESIDENTS, DEMO_STAFF, DEMO_HANDOFF_SCRIPTS, DEMO_HEALTH_ANSWERS } from '../core/demo.js';
import { summarizeHandoff, extractItems, itemsToSummary } from '../core/summarizer.js';
import { questionSet, summarizeAnswer } from '../core/questions.js';

const SITE = DEMO_SITES[0];
const all = { write: true, fix: true, raw: true, play: true };
const DUTY = ['確定担当', '確定担当', '記録担当'];
const ROLES = [{ name: '確定担当', range: '常勤', note: '', perm: all }, { name: '記録担当', range: '非常勤', note: '確定は、確定担当が行う', perm: { ...all, fix: false } }];
const TERMS = [['用語', 'たいい', '体位変換', '体の向きを変える'], ['用語', 'げざい', '下剤', 'お通じの薬'], ['用語', 'とんぷく', '頓服', 'つらい時だけ飲む薬'], ['略語', 'エーディーエル', 'ADL', 'ADL（ふだんの動作）']].map(([kind, reading, normal, easy]) => ({ id: '', kind, reading, normal, easy, note: '' }));
const COMMON = [['利用者', '標準の呼び方', '姓＋さん'], ['権限', '内容の確定', '確定担当だけが行う']].map(([group, item, value]) => ({ group, item, value, note: '練習用' }));
export async function trialSeed(now = Date.now()) {
  const site = { site_id: 'trial-hidamari', name: 'ひだまりの家（練習）', kind: SITE.kind || '' };
  const people = DEMO_RESIDENTS.filter((r) => r.site_id === SITE.site_id);
  const residents = people.map((r, i) => ({ resident_id: `U${String(i + 1).padStart(3, '0')}`, site_id: site.site_id, display_name: r.display_name, speech_name: r.speech_name, aliases: r.aliases || [], care_level: r.care_level, active: true, consent: true, own_pin: '', kana: r.speech_name, from: '2026-10-01', check: i === 0 || i === 3 ? 'お顔と居室を確かめる' : '', consent_on: '2026-09-20' }));
  const staff = DEMO_STAFF.filter((s) => !s.admin).map((s, i) => ({ staff_id: `S${String(i + 1).padStart(4, '0')}`, site_id: site.site_id, display_name: s.display_name, all_sites: false, active: true, own_pin: '', job: s.role, duty: DUTY[i] || '記録担当', role: `${s.role}・${DUTY[i] || '記録担当'}`, work: '日勤', from: '2026-10-01', perm: ROLES.find((r) => r.name === (DUTY[i] || '記録担当')).perm }));
  const ops = [];
  let n = 0;
  const at = (days, h, m = 0) => { const d = new Date(now); d.setDate(d.getDate() - days); d.setHours(h, m, 0, 0); return new Date(Math.min(d.getTime(), now - 60e3)).toISOString(); };
  const push = (type, when, actor, data) => ops.push({ op: `seed-${++n}`, at: when, type, actor, dev: '', data });
  for (let day = 4; day >= 0; day--) {
    const recorder = staff[day % 2 ? 0 : 1];
    const when = day ? at(day, 7, 10) : new Date(now - 80 * 60e3).toISOString();
    summarizeHandoff(DEMO_HANDOFF_SCRIPTS[day % 3], residents).results.forEach((r) => {
      const id = `HO-T${String(n + 1).padStart(4, '0')}`;
      push('record', when, recorder.staff_id, { id, type: 'handover', site_id: site.site_id, resident_id: r.resident_id, staff_id: recorder.staff_id, recorded_at: when, source_text: r.source_text, ai_summary: r.ai_summary, confirmed_text: r.ai_summary, items: r.items, ai_items: r.items, flags: {}, playbacks: [], answers: [], input_seconds: 48, status: 'confirmed', engine: 'local-rules', edited: false });
      if (day) push('receipt', at(day, 8, 40), staff[day % 2 ? 1 : 0].staff_id, { id, staff_id: staff[day % 2 ? 1 : 0].staff_id, mode: 'app', at: at(day, 8, 40) });
    });
    if (day) residents.filter((_, i) => (i + day) % 3 === 0).forEach((r, i) => {
      const when2 = at(day, 10, 10 + i * 5);
      const answers = questionSet(4 - day).map((q, j) => { const pool = DEMO_HEALTH_ANSWERS[q.id] || ['はい']; const answer = pool[(day + i + j) % pool.length]; const s = summarizeAnswer(q, answer, { now: when2 }); return { id: q.id, question: q.theme, answer, summary: s.summary, score: s.score, follow: s.follow }; });
      push('record', when2, staff[0].staff_id, { id: `HC-T${String(n + 1).padStart(4, '0')}`, type: 'health', site_id: site.site_id, resident_id: r.resident_id, staff_id: '', recorded_at: when2, answers, items: {}, playbacks: [], follow: answers.some((a) => a.follow), review: null, session_index: 4 - day, operator: staff[0].staff_id });
    });
  }
  // 「重要」の例（便・薬の変更、熱）
  const night = new Date(now - 5 * 3600e3).toISOString();
  for (const [i, text] of [[4, '寝る前の体温が37.8度あり、水分をすすめました。'], [3, '便が3日出ていません。昨日の受診で、下剤が追加になりました。']]) {
    const items = extractItems(text).items, summary = itemsToSummary(items);
    push('record', night, staff[1].staff_id, { id: `HO-T${String(n + 1).padStart(4, '0')}`, type: 'handover', site_id: site.site_id, resident_id: residents[i].resident_id, staff_id: staff[1].staff_id, recorded_at: night, source_text: text, ai_summary: summary, confirmed_text: summary, items, ai_items: { ...items }, flags: {}, playbacks: [], answers: [], input_seconds: 30, status: 'confirmed', engine: 'local-rules', edited: false });
  }
  return { masters: { sites: [site], residents, staff, warnings: [], roles: ROLES, terms: TERMS, common: COMMON }, ops: { [site.site_id]: ops } };
}
