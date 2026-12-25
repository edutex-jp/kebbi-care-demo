// 話している間・測っている間に画面が自動で消えると、録音や測定が止まってしまう。その間だけ画面を消さない。
// 対応していない端末では何もしない。戻り値を呼ぶと解除する。
export function keepAwake() {
  let released = false;
  let lock = null;
  const acquire = async () => {
    try {
      if (released || lock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener?.('release', () => { lock = null; });
      if (released) await lock?.release();
    } catch { lock = null; /* 省電力モードなどで断られた時 */ }
  };
  const visible = () => { if (document.visibilityState === 'visible') acquire(); };
  document.addEventListener('visibilitychange', visible);
  acquire();
  return () => {
    if (released) return;
    released = true;
    document.removeEventListener('visibilitychange', visible);
    lock?.release?.().catch(() => {});
  };
}
