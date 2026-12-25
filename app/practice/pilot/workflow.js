import {extractItems,findMentions,itemsToSummary} from '../js/core/summarizer.js';
import {differences} from '../js/core/ai-guard.js';
import {CATEGORIES} from '../js/core/categories.js';
import {findTerms,describeTerms,annotate} from '../js/core/language.js';
import {questionSet,summarizeAnswer,questionById,quickAnswers} from '../js/core/questions.js';
const requireOK=(ok,code)=>{if(!ok)throw Error(code);};
const randomUUID=()=>globalThis.crypto.randomUUID();
const clean=(s,max=1500)=>{
  requireOK(typeof s==='string' && s.trim().length && s.length<=max && !/[\x00-\x08\x0b-\x1f]/.test(s),'input');
  return s.trim();
};
const note=s=>{
  const terms=findTerms(s);
  return terms.length?annotate(s,describeTerms({terms,mode:'plain'})):'';
};
const byKey=new Map(CATEGORIES.map(c=>[c.key,c.short]));
const failIf=(b,e)=>requireOK(!b,e);

// When an answer has a known question, retain that context, especially for yes/no answers.
function healthItems(origin){
  const items={},flags={};
  const keys={D1:'condition_change',D2:'sleep_status',D3:'meal_intake',D4:'condition_change',D6:'condition_change',D7:'meal_intake',D8:'condition_change',M1:'condition_change',M2:'condition_change',M6:'condition_change'};
  for(const a of origin.answers){
    if(questionById(a.id).group==='C')continue;
    let key=keys[a.id]||'not_applicable';
    if(a.id==='D5'){
      const urine=/排尿|尿|おしっこ/.test(a.answer), bowel=/排便|便|お通じ/.test(a.answer);
      if(urine!==bowel)key=urine?'urination':'defecation';
      else flags[key]=['排尿・排便の区分を確認してください'];
    }
    if(a.follow)(flags[key]??=[]).push(a.theme+'の回答は職員確認の対象です');
    const line=(a.theme===byKey.get(key)?'':a.theme+'　')+a.answer;
    items[key]=items[key]?items[key]+'／'+line:line;
  }
  return {items,flags};
}
export function handoff(source,edits,people,resident,origin){
  const text=clean(source);
  const mentions=findMentions(text,people.filter(p=>p.kind==='resident').map(p=>({display_name:p.name,resident_id:p.id})));
  failIf(mentions.some(m=>m.ambiguous||m.resident_id!==resident),'different_person');
  const {items,flags}=origin?healthItems(origin):extractItems(text);
  if(!Object.keys(items).length)items.not_applicable=text;
  const final={}, warnings=new Set(), changes=[];
  if(edits!==undefined)requireOK(edits&&typeof edits==='object'&&!Array.isArray(edits)&&Object.keys(edits).every(k=>byKey.has(k)),'input');
  for(const [k,label] of byKey){
    const before=items[k]||'';
    const after=edits===undefined?before:edits[k]===undefined||edits[k]===''?'':clean(edits[k]);
    if(after)final[k]=after;
    if(before!==after)changes.push({label,before,after});
    for(const msg of flags[k]||[])warnings.add(label+'　'+msg);
    if(before!==after)for(const msg of differences(before,after))warnings.add(label+'　'+msg);
  }
  const summary=itemsToSummary(final);
  requireOK(summary,'empty');
  if(edits!==undefined)failIf(findMentions(summary,people.filter(p=>p.kind==='resident').map(p=>({display_name:p.name,resident_id:p.id}))).some(m=>m.ambiguous||m.resident_id!==resident),'different_person');
  for(const msg of differences(text,Object.values(final).join('。')))warnings.add(msg);
  return {source:text,items:final,original:items,changes,summary,warnings:[...warnings],plain:note(summary)};
}

export function workflow({d,directoryId,member,insert,history,bySite,clock=Date.now,close=()=>{}}) {
  let ticket,writing=false;
  function verify(row){
    requireOK(row?.directory===directoryId && ['handoff','health','review'].includes(row.kind) &&
      member(row.site,row.person,'resident')&&member(row.site,row.worker,'staff'),'scope');
    if(row.kind==='review'){
      const r=history(row.site,row.person).find(e=>e.id===row.target&&e.kind==='health');
      requireOK(r?.follow,'missing');
    }
  }
  function add(row){verify(row);insert(row);}
  function list(site){
    requireOK(d.sites.some(f=>f.code===site),'scope');
    const people=d.people.filter(p=>p.site===site);
    const records=bySite(site);
    const reviewed=new Set(records.filter(r=>r.kind==='review').map(r=>r.target));
    return {sites:d.sites,site,people,records:records.map(r=>({...r,reviewed:reviewed.has(r.id)})),
      questions:Object.fromEntries(people.filter(p=>p.kind==='resident').map(p=>[p.id,questionSet(history(site,p.id).filter(x=>x.kind==='health').length).map(q=>({id:q.id,theme:q.theme,group:q.group,text:q.text.replace(/^\{name\}、?/,''),begin:q.begin,options:q.group==='C'?[]:quickAnswers(q).map(a=>a.t)}))]))};
  }
  function preview(b){
    failIf(writing,'busy');ticket=null;
    const {site,worker,person,kind}=b;
    const row={id:randomUUID(),directory:directoryId,site,worker,person,kind,at:new Date(clock()).toISOString()};
    if(kind==='review')row.target=b.target;
    verify(row);
    const h=history(site,person);
    const checkOwner=text=>{
      const roster=d.people.filter(p=>p.kind==='resident').map(p=>({display_name:p.name,resident_id:p.id}));
      failIf(findMentions(text,roster).some(m=>m.ambiguous||m.resident_id!==person),'different_person');
    };
    if(kind==='handoff'){
      let origin;
      if(b.target){
        origin=h.find(r=>r.kind==='health'&&r.id===b.target);
        requireOK(origin&&!h.some(r=>r.kind==='handoff'&&r.target===b.target)&&origin.summary===b.source,'missing');
        row.target=b.target;
      }
      Object.assign(row,handoff(b.source,b.edits,d.people,person,origin));
    }else if(kind==='health'){
      const qs=questionSet(h.filter(x=>x.kind==='health').length);
      requireOK(b.answers&&Object.keys(b.answers).length===qs.length&&qs.every(q=>Object.hasOwn(b.answers,q.id)),'input');
      row.answers=qs.map(q=>{
        const answer=clean(b.answers[q.id],400);
        checkOwner(answer);
        const {follow}=summarizeAnswer(q,answer);
        return {id:q.id,theme:q.theme,answer,follow};
      });
      const regular=row.answers.filter(a=>questionById(a.id).group!=='C');
      row.follow=regular.some(a=>a.follow);
      row.summary=regular.sort((a,b)=>Number(b.follow)-Number(a.follow)).map(a=>a.theme+'　'+a.answer).join('\n');
      row.warnings=regular.filter(a=>a.follow).map(a=>a.theme+'の回答を職員が確認してください');
    }else{
      requireOK(!h.some(x=>x.kind==='review'&&x.target===b.target),'reviewed');
      row.summary=clean(b.memo,400);checkOwner(row.summary);
    }
    const points=Object.entries(row.items||{}).map(([key,value])=>({key,label:byKey.get(key),value}));
    if(points.length){
      row.brief=points.map(p=>p.label+'　'+p.value).join(' ／ ');
      row.focus=points.filter(p=>/確認|次の勤務|お願い|引き継|再度|見守|注意|予定|申し送/.test(p.value)).map(p=>p.value);
    }
    const token=randomUUID();
    ticket={row,token,until:clock()+180000};
    return {token,record:structuredClone(row)};
  }
  async function commit(b,persist){
    const old=ticket;ticket=null;
    requireOK(!writing&&old&&old.until>clock()&&old.token===b.token&&b.confirm===true&&
      ['site','worker','person'].every(k=>old.row[k]===b[k])&&Object.keys(b).sort().join(',')==='confirm,person,site,token,worker','expired');
    const row=old.row;
    writing=true;
    try{
      verify(row);
      await persist(row);
      add(row);
      return {ok:true};
    }finally{writing=false;}
  }
  return {add,list,preview,commit,discard(){ticket=null;},close(){ticket=null;close();}};
}
