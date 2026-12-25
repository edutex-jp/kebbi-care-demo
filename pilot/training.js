import {sampleChange} from '../sample-roster.js';
import {workflow} from './workflow.js';
import {example,exerciseStaff} from './example.js';
import {CATEGORIES} from '../js/core/categories.js';
import {describeTerms,allTerms} from '../js/core/language.js';

// Static demo. This module has no network, disk, session or account capability.
let current,assignment,facility=false;
function fresh(){
 const d=example(),entries=[];
 const bySite=site=>entries.filter(r=>r.site===site);
 const history=(site,id)=>bySite(site).filter(r=>r.person===id);
 const member=(site,id,kind)=>d.people.some(p=>p.site===site&&p.id===id&&p.kind===kind);
 return {directory:d,...workflow({d,directoryId:'exercise',insert:r=>entries.unshift(r),bySite,history,member})};
}
async function startDay(){
 const day=fresh();
 const examples=[
   ['R002','handoff',{source:'昼食は全量。午後は談話室で読書。水分はお茶を150ml。'}],
   ['R001','handoff',{source:'朝食は8割。午前は散歩に参加。次の勤務で飲水量を確認してください。'}],
   ['R001','health',{answers:{D1:'今日は体がだるい',D2:'夜中に一度起きた',C1:'ひとつ思い出した',M1:'いいえ'}}]
 ];
 for(const [person,kind,answers] of examples){
   const info={site:'G01',person,worker:'S0001'};
   const {token}=day.preview({...info,kind,...answers});
   await day.commit({...info,token,confirm:true},async()=>{});
 }
 return day;
}
export async function post(path,b={}){
 if(path==='facility-exercise'){
   const next=exerciseStaff(b);
   if(next.site!=='G01')throw Error('scope');
   if(!facility||!current)current=await startDay();
   current.discard();assignment=next;facility=true;
   return {ok:true};
 }
 if(path==='change-shift'&&current&&assignment&&facility){
   current.discard();assignment=null;return {ok:true};
 }
 if(path==='practice'){
   current=assignment=null;facility=false;
   assignment=exerciseStaff(b);
   current=fresh();return {ok:true};
 }
 if(path==='exit'){current=assignment=null;facility=false;return {ok:true};}
 if(!current||!assignment)throw Error('login');
 const {site,worker}=assignment;
 if(path==='status'){
   if(b.site!==undefined&&b.site!==site)throw Error('scope');
   const page=current.list(site);
   const sites=page.sites.filter(x=>x.code===site);
   const staff=page.people.filter(x=>x.kind==='staff').length;
   return structuredClone({...page,live:false,facility,sites,assigned:worker,counts:{sites:1,staff,residents:page.people.length-staff,photos:0},
     category:CATEGORIES.map(({key,short})=>({key,short})),glossary:describeTerms({mode:'plain',terms:allTerms()})});
 }
 if(b.site!==site||b.worker!==worker)throw Error('scope');
 if(path==='sample-change'&&b.confirm===true){
   const {people}=current.directory;
   const change=sampleChange(people,site,b.kind,b.id);
   current.discard();
   if(change.action==='add')people.push({site,kind:change.kind,id:change.id,name:change.name,image:null});
   else people.find(p=>p.id===change.id).name=change.name;
   return {ok:true};
 }
 if(path==='preview')return current.preview(b);
 if(path==='commit')return current.commit(b,async()=>{});
 throw Error('scope');
}

// A station alias is routing information only. Never accept arbitrary URLs, credentials or records.
export function stationDestination(fragment){
 const match=/^#facility\/([a-z0-9]{8,16})$/.exec(fragment);
 if(!match||match[0]!==fragment)return null;
 return 'https://kc-'+match[1]+'.edutex.co.jp:47772/';
}
