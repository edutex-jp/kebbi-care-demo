// The public entry has no server, external application identifiers or persistent storage.
import {post} from './pilot/training.js';
export {post};
export const messages={};
export {sampleManagement as management} from './sample-roster.js';
export function welcome({session,tag,practice}){
  session.replaceChildren(tag('架空データ専用'));
  practice();
}
export function connected({s,session,tag,action,lock}){
  const worker=s.people.find(x=>x.id===s.assigned);
  session.replaceChildren(tag(worker.name),action('ログアウト',async()=>{
    await post('exit');lock();
  }));
}
