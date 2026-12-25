// 案内・合成音声・録音の出力を直列化。通信待ちや次のクリップも一緒に中断する。
let active;
let audio;
export function stopOutput() {
  active?.abort();
  active = null;
}
export function beginOutput() {
  stopOutput();
  active = new AbortController();
  return active.signal;
}

// iOS ではユーザー操作中に再生した同じ要素を使い回す。AudioContext の停止に音声を巻き込まない。
export function unlockAudio() {
  if (audio) return;
  audio = new Audio();
  const wav = new Uint8Array(204);
  wav.set([82,73,70,70,196,0,0,0,87,65,86,69,102,109,116,32,16,0,0,0,1,0,1,0,64,31,0,0,128,62,0,0,2,0,16,0,100,97,116,97,160,0,0,0]);
  const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
  audio.src = url;
  audio.play().catch(() => {}).finally(() => URL.revokeObjectURL(url));
}

export function playClip(source, signal, cb = {}) {
  if (signal.aborted) return Promise.resolve(false);
  const el = audio ||= new Audio();
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  return new Promise((resolve) => {
    let done = false, timer, raf;
    const cancel = () => finish(false);
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      signal.removeEventListener('abort', cancel);
      el.onended = el.onerror = el.ontimeupdate = null;
      el.pause();
      if (typeof source !== 'string') URL.revokeObjectURL(url);
      cb.onMouth?.(0);
      resolve(ok);
    };
    const guard = () => { clearTimeout(timer); timer = setTimeout(cancel, 12000); };
    const animate = () => {
      if (done) return;
      cb.onMouth?.(el.paused ? 0 : (cb.levelAt?.(el.currentTime) ?? .25 + .55 * Math.abs(Math.sin(el.currentTime * 12))));
      raf = requestAnimationFrame(animate);
    };
    signal.addEventListener('abort', cancel, { once: true });
    el.onended = () => { if (el.ended) finish(true); };
    el.onerror = () => { if (el.error) cancel(); };
    let last = 0;
    el.ontimeupdate = () => {
      if (el.currentTime > last) { guard(); last = el.currentTime; }
      cb.onTime?.(last, Number.isFinite(el.duration) ? el.duration : 0);
    };
    guard();
    el.src = url;
    // 録音・職員の声は等速。案内をゆっくりにしても声の高さを保つ。
    el.defaultPlaybackRate = el.playbackRate = cb.rate ?? 1;
    el.preservesPitch = true;
    el.play().then(() => {
      if (done) return;
      cb.onStart?.();
      if (cb.onMouth) animate();
    }).catch((e) => { if (e?.name === 'NotAllowedError') cb.onBlocked?.(); cancel(); });
  });
}
