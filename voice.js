// Only prerecorded cues. Never send a name, answer or a note to any speech service.
let current;
export function stopVoice(){
  if(!current)return;
  const {audio,button,label}=current;
  current=null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  button.textContent=label;
  button.setAttribute('aria-pressed','false');
}
export function voiceButton(el,notice,key,label){
  if(!/^(?:check_start|ack_1|q_(?:D[1-8]|C[1-6]|C1_begin|M[1-7]))$/.test(key))return null;
  const button=el('button.kcVoice',{type:'button','aria-pressed':false},label);
  button.onclick=()=>{
    const toggled=current?.button===button;
    stopVoice();
    if(toggled)return;
    const audio=new Audio();
    const cue={audio,button,label};
    current=cue;
    const fail=()=>{
      if(current!==cue)return;
      stopVoice();
      notice('音声を再生できません。音量と接続を確認し、もう一度お試しください。');
    };
    audio.onended=()=>{if(current===cue)stopVoice();};
    audio.onerror=fail;
    audio.src='./assets/voice/'+key+'.mp3';
    button.textContent='■ 音声を停止';
    button.setAttribute('aria-pressed','true');
    audio.play().catch(fail);
  };
  return button;
}
window.addEventListener('pagehide',stopVoice);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopVoice();});
