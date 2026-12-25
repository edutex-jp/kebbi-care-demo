export const example=()=>({schema:'care.directory/1',sites:[{code:'G01',name:'ひなた練習室'},{code:'G02',name:'こもれび練習室'}],
  people:[['S0001','空野 職員'],['S0002','星野 職員'],['R001','若葉 一'],['R002','青空 二'],['S0003','木立 職員'],['R003','小川 三']].map(([id,name],i)=>({id,name,kind:id.startsWith('S')?'staff':'resident',image:null,site:i<4?'G01':'G02'}))});

// This selection can only describe one employee in the built-in exercise.
export function exerciseStaff(input){
  if(!input||Object.keys(input).sort().join(',')!=='site,worker')throw Error('scope');
  const {site,worker}=input;
  if(!example().people.some(p=>p.kind==='staff'&&p.site===site&&p.id===worker))throw Error('scope');
  return {site,worker};
}
