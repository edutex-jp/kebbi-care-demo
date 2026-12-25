// Only built-in fictional identities can be added in the exercise.
const extra={
  staff:{id:'S0099',name:'朝日 職員'},
  resident:{id:'R099',name:'花園 四'}
};
export function sampleChange(people,site,kind,id){
  if(!Object.hasOwn(extra,kind))throw Error('scope');
  const item=people.find(p=>p.id===(id||extra[kind].id));
  if(id){
    if(!item||item.kind!==kind||item.site!==site)throw Error('scope');
    const name=item.name.endsWith('（練習）')?item.name.slice(0,-4):item.name+'（練習）';
    return {action:'rename',site,kind,id,name};
  }
  if(item)throw Error('duplicate');
  return {action:'add',site,kind,...extra[kind]};
}
export function sampleManagement({el,action,title,card,hint,p,rows,confirmRow,post,load,notice,render,show,state,active}){
  const {people,site,assigned:worker}=state;
  function prepare(kind,person){
    const id=person?.id;
    const change=sampleChange(people,site,kind,id);
    const update=async()=>{
      await post('sample-change',{kind,id,site,worker,confirm:true});
      if(!active())return;
      await load(site);notice('練習用の名簿に反映しました。');
    };
    show(card(title((kind==='staff'?'職員':'利用者')+(id?'の表示名を修正':'の新規登録')),
      p(state.sites[0].name+'　'+change.id),el('div.quote',{},(id?person.name+'　→　':'')+change.name),
      hint('用意された架空の氏名で操作します。練習を終了すると変更は消えます。'),
      confirmRow('拠点と氏名を確認しました','練習用の名簿に反映',update),action('管理DBに戻る',render)));
  }
  const add=kind=>!people.some(x=>x.id===extra[kind].id)?action((kind==='staff'?'職員':'利用者')+'を登録',()=>prepare(kind)):null;
  return {
    edit:x=>action('表示名を修正',()=>prepare(x.kind,x)),
    panel:card(title('名簿の登録と修正'),hint('架空の利用者と職員を1人ずつ追加できます。修正しても、同じIDの記録を引き継ぎます。'),rows(add('resident'),add('staff')))
  };
}
