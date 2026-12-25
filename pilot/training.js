import {sampleChange} from '../sample-roster.js';
import {workflow} from './workflow.js';
import {example,exerciseStaff} from './example.js';
import {CATEGORIES} from '../js/core/categories.js';
import {describeTerms,allTerms} from '../js/core/language.js';

// Static demo. This module has no network, disk, session or account capability.
let current,assignment;
function fresh(){
 const d=example(),entries=[];
 const bySite=site=>entries.filter(r=>r.site===site);
 const history=(site,id)=>bySite(site).filter(r=>r.person===id);
 const member=(site,id,kind)=>d.people.some(p=>p.site===site&&p.id===id&&p.kind===kind);
 return {directory:d,...workflow({d,directoryId:'exercise',insert:r=>entries.unshift(r),bySite,history,member})};
}
export async function post(path,b={}){
 if(path==='practice'){
   current=assignment=null;
   assignment=exerciseStaff(b);
   current=fresh();return {ok:true};
 }
 if(path==='exit'){current=assignment=null;return {ok:true};}
 if(!current)throw Error('login');
 const {site,worker}=assignment;
 if(path==='status'){
   if(b.site!==undefined&&b.site!==site)throw Error('scope');
   const page=current.list(site);
   const sites=page.sites.filter(x=>x.code===site);
   const staff=page.people.filter(x=>x.kind==='staff').length;
   return structuredClone({...page,live:false,sites,assigned:worker,counts:{sites:1,staff,residents:page.people.length-staff,photos:0},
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
