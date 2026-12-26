// A closed vocabulary. The model may select a prewritten wording, never compose advice.
const dictionary = [
  ['移乗','いじょう','ベッドから車いすなどへ乗り移ること','別の座席やベッドへ移ること'],
  ['更衣','こうい','服を着替えること','着替え'],
  ['臥床','がしょう','寝床で横になること','ベッドなどで横になること'],
  ['離床','りしょう','寝床を離れること','ベッドなどから起き出すこと'],
  ['清拭','せいしき','タオルなどで体を拭くこと','体を拭いて清潔にすること'],
  ['排尿','はいにょう','尿を出すこと','おしっこをすること'],
  ['排便','はいべん','便を出すこと','お通じ'],
  ['摂取','せっしゅ','食べ物や水分などを体に取り入れること','体に取り入れること'],
  ['飲水','いんすい','水を飲むこと','水分を飲んでとること'],
  ['介助','かいじょ','日常の動作に手を貸すこと','生活の動作を手伝うこと'],
  ['見守り','みまもり','必要なときに手助けできるように様子を見ること','そばで様子を見て支えること'],
  ['巡視','じゅんし','順番に回って様子を確かめること','見回り'],
  ['口腔ケア','こうくうケア','口の中を清潔に保つための手入れ','口の中のお手入れ'],
  ['覚醒','かくせい','目が覚めていること','眠りから覚めること、または起きている状態'],
  ['整容','せいよう','髪や顔などの身だしなみを整えること','身だしなみを整えること']
];
const terms=new Map(dictionary.map(([term,reading,a,b])=>[term,{term,reading,options:[a,b]}]));
export const allTerms=()=>[...terms.keys()];
export const findTerms=text=>allTerms().filter(term=>String(text).includes(term));
export function languageInput(body){
  if(!body||Object.keys(body).sort().join(',')!=='mode,terms'||!['explain','plain'].includes(body.mode)||
     !Array.isArray(body.terms)||!body.terms.length||body.terms.length>dictionary.length||
     new Set(body.terms).size!==body.terms.length||!body.terms.every(x=>terms.has(x)))throw Error('invalid_terms');
  return {mode:body.mode,words:body.terms.map(t=>structuredClone(terms.get(t)))};
}
export function verifyChoices(input,raw){
  const list=raw?.choices;
  if(!Array.isArray(list)||list.length!==input.words.length||
    !list.every((x,i)=>x?.term===input.words[i].term&&[0,1].includes(x.option)&&Object.keys(x).length===2))
    throw Error('invalid_choice');
  return {choices:list.map(({term,option})=>({term,option}))};
}
export function describeTerms(body,raw){
  const input=languageInput(body);
  const selected=raw?verifyChoices(input,raw).choices:null;
  return input.words.map((w,i)=>({term:w.term,reading:w.reading,wording:w.options[selected?selected[i].option:body.mode==='plain'?1:0]}));
}
// Add notes locally without changing words, amount, attribution, order or negation.
export function annotate(text,rows){
  const byWord=new Map(rows.map(x=>[x.term,x.wording]));
  return String(text).replace(new RegExp(allTerms().join('|'),'g'),w=>byWord.has(w)?w+'（'+byWord.get(w)+'）':w);
}
