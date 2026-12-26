import {questionById} from './questions.js';
import {maskNames, safeToSend, countBlocked} from './mask.js';
import {differences, judgment} from './ai-guard.js';

const allowed = id => typeof id==='string' && /^(D[1-8]|M[1-7])$/.test(id);
const wording = id => questionById(id).text.replace(/^\{name\}、?/,'');
const sensitive = /脈拍|心拍|血圧|spo2|bpm|rppg|録音あり|音声のみ|\[(?:R|S)\d+\]/i;
function check(valid) {
  if (!valid) throw new Error('要点を確認できないため端末内で続けます');
}

// Only the device's stored follow flag is authoritative. Never send the answer record itself.
export function prepareHealth(answers,residents,staff) {
  const rows=[];
  for(const row of answers) {
    if (!allowed(row.id)||typeof row.answer!=='string'||!row.answer.trim()) continue;
    if (sensitive.test(row.answer.normalize('NFKC'))) { countBlocked(); return []; }
    const masked=maskNames(row.answer,residents,staff);
    const answer=masked.text.replace(/\[(?:R|S)\d+\]/g,'[人物]');
    if(masked.blocked||!safeToSend(answer)) {countBlocked();return [];}
    rows.push({id:row.id,question:wording(row.id),answer,follow:!!row.follow});
  }
  return rows;
}
export function validAnswers(rows) {
  return Array.isArray(rows) && rows.length>=1 && rows.length<=15 &&
    new Set(rows.map(r=>r?.id)).size===rows.length &&
    rows.every(r=>r && allowed(r.id) && Object.keys(r).every(k=>['id','question','answer','follow'].includes(k)) &&
      r.question===wording(r.id) && typeof r.follow==='boolean' && safeToSend(r.answer) &&
      r.answer.length<=1200 && !sensitive.test(r.answer));
}
const sentences = s=>s.split(/[。！？!?\n]/).map(x=>x.trim()).filter(Boolean);
function evidence(text, source, max) {
  check(typeof text==='string' && text.length<=400 && !judgment.test(text) && !sensitive.test(text));
  const lines=sentences(text);
  check(lines.length>=1 && lines.length<=max);
  // Select whole source sentences only: a substring can invert a negative.
  check(lines.every(line=>source.some(row=>sentences(row.answer).includes(line))));
  return text.trim();
}
export function reviewHealthDraft(rows,proposal) {
  check(validAnswers(rows)&&Array.isArray(proposal?.points)&&proposal.points.length===rows.length);
  const points=rows.map(row=>{
    const point=proposal.points.find(p=>p?.id===row.id);
    const summary=evidence(point?.summary,[row],1);
    check(differences(row.answer,summary).length===0);
    return {id:row.id,summary,follow:row.follow};
  });
  // 要フォローの回答が3つ以上ある時は、全部を残せる長さにする（2文に限ると必ず落ちる）
  const summary=evidence(proposal.summary,rows,Math.max(2,points.filter(p=>p.follow).length));
  const lines=sentences(summary);
  check(new Set(lines).size===lines.length);
  // Follow-up entries must retain the exact reviewed point, not an unrelated
  // sentence from the same answer. Do not drop important events elsewhere.
  check(points.filter(p=>p.follow).every(p=>lines.includes(sentences(p.summary)[0])));
  check(!differences(rows.map(r=>r.answer).join('。'),summary).some(x=>!x.includes('数値')));
  return {points,summary,follow:rows.some(r=>r.follow),draft:true};
}
