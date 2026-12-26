import { beginOutput, playClip, stopOutput } from './output.js';
// 申し送りの録音（職員の声そのもの）。音声認識と並行して録り、受け取る側が「職員の声で聞く」ために残す。
import { db } from '../store.js';
import { isPilot } from '../mode.js';

export function pickMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  return ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported?.(t)) || '';
}

export async function startRecording(stream) {
  const own = !stream;
  const s = stream || (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }));
  const mime = pickMime();
  let mr;
  try {
    mr = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined);
    mr.start(1000);
  } catch (e) {
    if (own) s.getTracks().forEach(t => t.stop());
    throw e;
  }
  const chunks = [];
  const t0 = Date.now();
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  let stopping;
  return {
    stream: s,
    // 録音を続けたまま、ここまでの音声を取り出す（アプリが閉じた時に備えた下書き用）
    snapshot: () => chunks.length ? { blob: new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' }), seconds: Math.round((Date.now() - t0) / 1000) } : null,
    stop: () => stopping ||= new Promise((resolve) => {
      mr.onstop = () => {
        if (own) s.getTracks().forEach((t) => t.stop());
        resolve({ blob: new Blob(chunks, { type: mr.mimeType || mime || 'audio/webm' }), seconds: Math.round((Date.now() - t0) / 1000) });
      };
      if (mr.state !== 'inactive') mr.stop(); else mr.onstop();
    }),
  };
}

export const stopAudio = stopOutput;
export async function playAudio(audioId, cb = {}) {
  const signal = beginOutput();
  let row = await db.get('audio', audioId);
  // 別の端末で録音した声は、ドライブから受け取って聞く
  if (!row && isPilot) row = await (await import('../pilot/sync.js')).fetchAudio(audioId);
  if (signal.aborted) return false;
  if (!row) throw new Error('録音が見つかりません');
  const parts = row.parts || (row.blob ? [row.blob] : []);
  return playSources(parts.length ? parts : [row.url], row.seconds, cb, signal);
}
export const playBlobs = (blobs, cb = {}) => playSources(blobs, null, cb, beginOutput());

async function playSources(sources, total, cb, signal) {
  let offset = 0;
  for (const src of sources) {
    if (signal.aborted) return false;
    let duration = 0;
    const ok = src && await playClip(src, signal, {
      onTime(t, d) { duration = d || t; cb.onTime?.(offset + t, Math.max(total || 0, offset + duration)); },
    });
    if (signal.aborted) return false;
    if (!ok) throw new Error('録音を再生できません。再生ボタンをもう一度押してください。');
    offset += duration;
  }
  cb.onEnd?.();
  return true;
}
