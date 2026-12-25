// rPPG健康チェック：タブレットのカメラで顔の色の微細な変化を取り、脈拍を推定する（参考値）。
// local = 端末内POS法 / gateway = Qbit rPPG解析API（ゲートウェイ経由。映像ではなく色の時系列だけ送る）
import { loadSettings } from '../settings.js';
import { estimatePulse, signalIssue } from '../core/rppg.js';
import { callGateway } from './gateway.js';

export function closeCamera(video) {
  video.srcObject?.getTracks().forEach(track => track.stop());
  video.pause();
  video.srcObject = null;
}

export async function openCamera(video, signal) {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)
    throw new Error('カメラにはHTTPS接続と対応ブラウザが必要です。Safari または Chrome で開いてください。');
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } }, audio: false,
  });
  if (signal?.aborted || !video.isConnected) {
    stream.getTracks().forEach(t => t.stop());
    throw new DOMException('中断', 'AbortError');
  }
  video.muted = video.defaultMuted = video.playsInline = true;
  video.srcObject = stream;
  const close = () => closeCamera(video);
  signal?.addEventListener('abort', close, { once: true });
  let timer;
  try {
    await Promise.race([video.play(), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('カメラの起動に時間がかかっています。')), 10000);
    })]);
    if (signal?.aborted || !video.videoWidth) throw new Error('カメラの映像を確認できません。');
    return stream;
  } catch (e) { close(); throw e; }
  finally { clearTimeout(timer); }
}

// object-fit:cover の 4:3 プレビューと同じ範囲で額と左右の頬を抽出する。
export function captureSignal(video, seconds, onTick, signal) {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 120;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const samples = [];
  const useVideoFrames = typeof video.requestVideoFrameCallback === 'function';
  return new Promise((resolve, reject) => {
    let id, first, last, timer, done = false;
    const track = video.srcObject?.getVideoTracks()[0];
    const finish = error => {
      if (done) return;
      done = true;
      if (useVideoFrames) video.cancelVideoFrameCallback?.(id);
      else cancelAnimationFrame(id);
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      track?.removeEventListener('ended', interrupted);
      canvas.width = 0;
      if (error) reject(error); else resolve(samples);
    };
    const abort = () => finish(new DOMException('中断', 'AbortError'));
    const interrupted = () => finish(new Error('映像が途切れました。カメラを確認してください。'));
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
    track?.addEventListener('ended', interrupted, { once: true });
    const next = () => { id = useVideoFrames ? video.requestVideoFrameCallback(step) : requestAnimationFrame(step); };
    const step = (now, meta) => {
      if (done) return;
      try {
        if (document.hidden || !video.isConnected || track?.readyState === 'ended') return interrupted();
        // WebKit のライブ映像では mediaTime が全フレーム 0 でも表示時刻は進む。
        const time = useVideoFrames ? (meta.presentationTime || now) : video.currentTime * 1000;
        if (video.readyState < 2 || time === last) return next();
        first ??= time;
        last = time;
        const t = time - first;
        const w = video.videoWidth, h = video.videoHeight;
        const scale = Math.min(w / 160, h / 120);
        ctx.drawImage(video, (w - scale * 160) / 2, (h - scale * 120) / 2, scale * 160, scale * 120, 0, 0, 160, 120);
        const data = ctx.getImageData(54, 28, 52, 47).data;
        let r = 0, g = 0, b = 0, g2 = 0, n = 0;
        for (let y = 0; y < 47; y++) for (let x = 0; x < 52; x++) {
          if (!(y < 13 && x >= 9 && x < 43 || y >= 31 && (x < 17 || x >= 35))) continue;
          const i = (y * 52 + x) * 4;
          r += data[i]; g += data[i + 1]; g2 += data[i + 1] ** 2; b += data[i + 2]; n++;
        }
        samples.push({ t, r: r / n, g: g / n, b: b / n, contrast: Math.sqrt(Math.max(0, g2 / n - (g / n) ** 2)) });
        onTick?.(t / 1000, samples);
        if (t >= seconds * 1000) finish();
        else next();
      } catch (e) { finish(e); }
    };
    timer = setTimeout(interrupted, (seconds + 5) * 1000);
    next();
  });
}

export async function analyze(samples, { engine = loadSettings().rppg, signal } = {}) {
  const issue = signalIssue(samples);
  if (issue) return { bpm: null, message: issue };
  if (engine === 'gateway') {
    try {
      const r = await callGateway('/v1/rppg', { json: { signal: samples.map(s => [Math.round(s.t), +s.r.toFixed(3), +s.g.toFixed(3), +s.b.toFixed(3)]), format: 't_r_g_b' }, timeout: 30000, signal });
      if (!Number.isFinite(r.pulse_bpm) || r.pulse_bpm < 42 || r.pulse_bpm > 180 ||
        !Number.isFinite(r.quality) || r.quality < .35 || r.quality > 1 || /低|poor|low/i.test(r.level))
        return { bpm: null, message: '外部解析で十分な信号品質を確認できませんでした。' };
      return { bpm: Math.round(r.pulse_bpm), quality: r.quality, level: r.quality >= .55 ? '良' : '可',
        engine: r.engine === 'gateway-local-pos' ? r.engine : 'qbit' };
    } catch (e) {
      if (signal?.aborted) throw e;
      return { ...estimatePulse(samples), engine: 'local-pos', fallback: true };
    }
  }
  return { ...estimatePulse(samples), engine: 'local-pos' };
}

/** 顔認証（外部API）。未設定なら PIN（利用者IDの下4桁）で入る。 */
export async function verifyFace(video, resident_id, signal) {
  if (loadSettings().face !== 'gateway') return { ok: false, reason: 'off' };
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 240;
  c.getContext('2d').drawImage(video, 0, 0, 320, 240);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.8));
  const r = await callGateway('/v1/face/verify', { signal, body: blob, headers: { 'Content-Type': 'image/jpeg', 'X-Resident-Id': resident_id } });
  return { ok: !!r.match, score: r.score };
}
