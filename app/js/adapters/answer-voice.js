// 健康チェックの1問分の聞き取り。話し終わって静かになってから、選んだ秒数だけ待って終える。
//  ・端末の音声認識は、スマホでは1〜2秒の沈黙で勝手に終わる。待つ秒数に届くまでは、つなぎ直して聞き続ける
//  ・スマホは、画面を押した直後でないと聞き取りを始められない。押さずに始める動き（自動の開始）は使わない
import { appendFinal } from '../core/stt-merge.js';
import { browserSttAvailable, isFatalSttError, openMicLevel } from './speech.js';

export const SILENCE = [[2, '短め（2秒）'], [3, 'ふつう（3秒）'], [5, '長め（5秒）']];
/** 指で操作する端末か。自動で聞き取りを始めない端末の目印。 */
export const touchDevice = () => { try { return matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 1; } catch { return false; } };

/**
 * 声を文字にしながら聞く。on: { start, text(いまの全文), error(code), end(全文) }
 * silence: 話した後に待つ秒数　wait: 何も聞こえない時に待つ秒数
 */
export function listenAnswer(on, { silence = 3, wait = 10, max = 90, Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition, touch = touchDevice(), now = Date.now, allowed = browserSttAvailable() } = {}) {
  if (!Recognition || !allowed) return null;
  let saved = '', prev = null, interim = '', rec = null, over = false, stopping = false, heard = false;
  let quietFrom = now(), restarts = 0, fallback = null;
  const began = now();
  const all = () => [saved, interim].filter(Boolean).join(saved && interim ? '。' : '');
  const keep = (t) => { const m = appendFinal(saved, t, prev, now()); saved = m.text; prev = m.prev; };
  const finish = () => {
    if (over) return;
    over = true;
    clearInterval(clock); clearTimeout(fallback);
    // 端末によっては、最後の言葉が「確定」にならないまま終わる。途中の文字も答えとして残す
    if (interim) { keep(interim); interim = ''; }
    try { rec.onend = rec.onerror = rec.onresult = null; rec.abort(); } catch { /* 終わっている */ }
    on.end?.(saved);
  };
  const ask = () => { if (stopping) return; stopping = true; try { rec.stop(); } catch { /* noop */ } fallback = setTimeout(finish, 1200); };
  function begin() {
    rec = new Recognition();
    rec.lang = 'ja-JP';
    rec.continuous = !touch; // スマホの連続認識は、同じ言葉を何度も返すことがある
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => on.start?.();
    rec.onspeechstart = () => { quietFrom = now(); };
    rec.onresult = (ev) => {
      let part = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) { const r = ev.results[i], t = r[0].transcript.trim(); if (r.isFinal) keep(t); else part += t; }
      interim = part;
      if (all()) heard = true;
      quietFrom = now();
      on.text?.(all());
    };
    rec.onerror = (e) => {
      const code = e.error || 'unknown';
      if (code === 'no-speech' || code === 'aborted') return;
      // 途中まで聞けていれば、その答えを使う
      if (heard) return finish();
      if (isFatalSttError(code)) { over = true; clearInterval(clock); clearTimeout(fallback); rec.onend = null; on.error?.(code); }
    };
    rec.onend = () => {
      if (over) return;
      if (interim) { keep(interim); interim = ''; }
      if (stopping || restarts >= 30) return finish();
      restarts++;
      try { begin(); } catch { finish(); }
    };
    rec.start();
  }
  const clock = setInterval(() => {
    if (over) return;
    const quiet = (now() - quietFrom) / 1000;
    if ((heard && quiet >= silence) || (!heard && (now() - began) / 1000 >= wait) || (now() - began) / 1000 >= max) ask();
  }, 200);
  try { begin(); } catch { clearInterval(clock); over = true; on.error?.('start-failed'); return null; }
  return { stop: ask, abort() { if (over) return; over = true; clearInterval(clock); clearTimeout(fallback); try { rec.onend = rec.onerror = rec.onresult = null; rec.abort(); } catch { /* noop */ } } };
}

/**
 * マイクの大きさから「話し終わり」を見つける。周りの音の大きさに合わせて、しきい値を決める。
 * onEnd は、声が聞こえた後に silence 秒静かになった時に1回だけ呼ぶ。
 */
export function silenceWatch({ silence = 3, onEnd, now = Date.now }) {
  let floor = 0.02, spoke = 0, quietFrom = 0, done = false;
  return (level) => {
    if (done) return;
    const t = now(), loud = level > Math.max(0.06, floor * 2.4);
    if (!loud) floor = floor * 0.95 + level * 0.05;
    if (loud) { spoke++; quietFrom = 0; return; }
    if (spoke < 4) return; // 物音ひとつでは、話したことにしない
    quietFrom ||= t;
    if (t - quietFrom >= silence * 1000) { done = true; onEnd(); }
  };
}
/** 録音中のマイクを見張る。止める関数を返す。見張れない端末では、手で止めてもらう。 */
export async function watchSilence(stream, silence, onEnd, onLevel) {
  try { const see = silenceWatch({ silence, onEnd }); const m = await openMicLevel((v) => { see(v); onLevel?.(v); }, stream); return m.stop; } catch { return () => {}; }
}
