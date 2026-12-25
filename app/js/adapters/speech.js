import { beginOutput, playClip, stopOutput } from './output.js';
// 音声の入出力。エンジンを差し替えられる「音声ゲートウェイ」のアプリ側。
//  認識(STT)：browser = 端末のWeb音声認識 / gateway = エーアイ vGate・AmiVoice 等（録音を送る）/ manual = 手入力
//  合成(TTS)：browser = 端末の音声合成 / gateway = エーアイ AITalk（施設の声）
import { DEFAULTS, loadSettings } from '../settings.js';
import { callGateway } from './gateway.js';
import { guideRate, spokenText } from './voice-profile.js';

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
/** 端末（ブラウザ）の音声認識が使えるか。多くのブラウザでは提供元のサーバーで認識するため、「端末内だけ」の設定では使わない。 */
export const browserSttAvailable = () => !!Recognition && !loadSettings().strictLocal;
export const browserSttSupported = () => !!Recognition;

// 端末の音声認識が「この端末では使えない」と分かるエラー
const FATAL_STT = ['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'language-not-supported', 'start-failed'];
export const isFatalSttError = (code) => FATAL_STT.includes(code);
export function sttErrorMessage(code) {
  if (code === 'not-allowed') return 'マイクの使用が許可されていません。端末の設定でこのアプリ（ブラウザ）のマイクを許可してください。';
  if (code === 'service-not-allowed' || code === 'language-not-supported') return 'この端末・ブラウザでは声を文字にする機能が使えません。';
  if (code === 'network') return '声を文字にするにはインターネット接続が必要です。';
  if (code === 'audio-capture') return 'マイクを使えませんでした。ほかのアプリがマイクを使っていないか確かめてください。';
  return `音声認識が使えませんでした（${code}）`;
}

/**
 * 1回分の聞き取り（健康チェックの回答用）。話し終わると自動で止まる。
 * スマホでは「ボタンを押してから」呼ぶこと（押さずに始めると多くの端末で無反応になる）。
 * h: onInterim(text) onFinal(text) onError(code) onEnd(gotFinal)
 */
export function recognizeOnce(h) {
  if (!browserSttAvailable()) return null;
  let rec;
  let got = false;
  try {
    rec = new Recognition();
    rec.lang = 'ja-JP';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
  } catch { h.onError?.('start-failed'); return null; }
  rec.onstart = () => h.onStart?.();
  rec.onaudiostart = () => h.onStart?.();
  rec.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) { got = true; h.onFinal?.(r[0].transcript.trim()); } else interim += r[0].transcript;
    }
    if (interim) h.onInterim?.(interim);
  };
  rec.onerror = (e) => h.onError?.(e.error || 'unknown');
  rec.onend = () => h.onEnd?.(got);
  try { rec.start(); } catch { h.onError?.('start-failed'); return null; }
  return { stop() { try { rec.stop(); } catch { /* noop */ } }, abort() { try { rec.onend = null; rec.onerror = null; rec.onresult = null; rec.abort(); } catch { /* noop */ } } };
}

/** マイク音量（0〜1）を返し続けるメーター。アバターの口・波形表示に使う。 */
export async function openMicLevel(onLevel, sharedStream = null) {
  // 録音中のマイクを使い回す（iPhoneはマイクを2本開くと先に開いた方が無音になるため）
  const stream = sharedStream || (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }));
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 512;
  src.connect(an);
  const buf = new Uint8Array(an.fftSize);
  let raf;
  const loop = () => {
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += ((buf[i] - 128) / 128) ** 2;
    onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
    raf = requestAnimationFrame(loop);
  };
  loop();
  return { stream, stop: () => { cancelAnimationFrame(raf); if (!sharedStream) stream.getTracks().forEach((t) => t.stop()); ctx.close(); } };
}

/**
 * 連続聞き取り。時間制限なし・利用者を先に選ばない（Kebbi版の「1人45秒」を解消）。
 * handlers: onInterim(text), onFinal(text, confidence), onError(msg), onState(state)
 */
export function createListener(handlers, opts = {}) {
  const engine = opts.engine || loadSettings().stt;
  if (engine === 'gateway') return gatewayListener(handlers, opts);
  if (engine === 'browser' && browserSttAvailable()) return browserListener(handlers, opts);
  return { start() { handlers.onState?.('manual'); }, stop() {}, engine: 'manual' };
}

function browserListener(h, opts) {
  let rec = null;
  let active = false;
  const make = () => {
    rec = new Recognition();
    rec.lang = 'ja-JP';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => h.onStart?.();
    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) h.onFinal?.(r[0].transcript.trim(), r[0].confidence || 0.8);
        else interim += r[0].transcript;
      }
      h.onInterim?.(interim);
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      // 使えない理由がはっきりしている時は、再開を繰り返さない
      if (FATAL_STT.includes(e.error)) active = false;
      h.onError?.(sttErrorMessage(e.error), e.error);
    };
    // 端末側が自動で止めても、聞き取り中なら再開して「区切らず話せる」状態を保つ
    rec.onend = () => { if (active) { try { rec.start(); } catch { /* 再開待ち */ } } else h.onState?.('stopped'); };
  };
  return {
    engine: 'browser',
    start() { make(); active = true; rec.start(); h.onState?.('listening'); },
    stop() { active = false; try { rec.stop(); } catch { /* noop */ } },
    single: !!opts.single,
  };
}

function gatewayListener(h, opts) {
  const ctrl = new AbortController();
  let stream, own, mr, timer, stopPromise;
  let stopped = false;
  // 各区間を独立した録音にする。途中のWebMチャンクにはヘッダーがない。
  let queue = Promise.resolve();
  const release = () => { if (own) stream?.getTracks().forEach(t => t.stop()); };
  function segment() {
    const recorder = mr = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      if (!ctrl.signal.aborted && chunks.length) {
        const body = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        queue = queue.then(async () => {
          if (ctrl.signal.aborted) return;
          try {
            const r = await callGateway('/v1/stt', { body, signal: ctrl.signal, headers: { 'Content-Type': body.type, 'X-Lang': 'ja-JP', 'X-Domain': 'care' }, timeout: 45000 });
            if (r.text && !ctrl.signal.aborted) h.onFinal?.(r.text, r.confidence ?? .8);
          } catch (e) { if (!ctrl.signal.aborted) h.onError?.(e.message); }
        });
      }
      if (stopped) {
        release();
        queue.finally(() => { h.onState?.('stopped'); resolveStop?.(); });
      } else {
        try { segment(); }
        catch (e) { stopped = true; mr = null; release(); h.onError?.(e.message); }
      }
    };
    recorder.start();
    timer = setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); }, opts.chunkMs || 8000);
  }
  let resolveStop;
  function stop() {
    if (stopPromise) return stopPromise;
    stopped = true;
    clearTimeout(timer);
    if (!mr) { release(); return queue; }
    stopPromise = new Promise(resolve => { resolveStop = resolve; });
    if (mr.state !== 'inactive') mr.stop();
    return stopPromise;
  }
  return {
    engine: 'gateway',
    async start(shared) {
      own = !shared;
      stream = shared || await navigator.mediaDevices.getUserMedia({ audio: true });
      if (stopped) return release();
      try { segment(); h.onState?.('listening'); }
      catch (e) { mr = null; release(); throw e; }
    },
    stop,
    abort() { ctrl.abort(); stop(); release(); },
  };
}

// ---------------------------------------------------------------- 読み上げ


function pickJaVoice(localOnly = false) {
  const voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
  const japanese = voices.filter((v) => /^ja(?:[-_]|$)/i.test(v.lang || '') && (!localOnly || v.localService));
  const preferred = /Nanami|Kyoko|O-Ren|Haruka|Ayumi|Misaki|Google 日本語/i;
  return japanese.find(v => preferred.test(v.name)) || japanese.find(v => v.default) || japanese[0];
}

/** 1文を端末の合成音声で読む。中断（画面移動・停止ボタン・次の案内）された時は、読みかけの文もすぐ止める。 */
function speakSentence(sentence, { rate, plain, strict, signal, callbacks }) {
  return new Promise((resolve) => {
    const voice = strict ? pickJaVoice(true) : plain ? null : pickJaVoice();
    if (signal.aborted || (strict && !voice)) return resolve('stopped');
    const u = new SpeechSynthesisUtterance(sentence);
    u.lang = 'ja-JP';
    u.rate = Math.min(1.05, Math.max(0.85, rate));
    u.pitch = plain ? 1 : 1.25;
    u.volume = 1;
    if (voice) u.voice = voice;
    let done = false, started = false, mouth;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer); clearTimeout(startWatch); clearInterval(mouth);
      signal.removeEventListener('abort', abort);
      callbacks.onMouth?.(0);
      resolve(result);
    };
    const abort = () => { speechSynthesis.cancel(); finish('stopped'); };
    const timer = setTimeout(() => { speechSynthesis.cancel(); finish('failed'); }, Math.max(12000, sentence.length * 900));
    const startWatch = setTimeout(() => { if (!started) { speechSynthesis.cancel(); finish('failed'); } }, 2500);
    signal.addEventListener('abort', abort, { once: true });
    u.onstart = () => {
      started = true;
      clearTimeout(startWatch);
      callbacks.onStart?.();
      const t0 = Date.now();
      if (callbacks.onMouth) mouth = setInterval(() => callbacks.onMouth(.2 + .5 * Math.abs(Math.sin((Date.now() - t0) / 90))), 60);
    };
    u.onend = () => finish('ok');
    u.onerror = (e) => finish(e.error === 'not-allowed' ? 'stopped' : 'failed');
    try { if (speechSynthesis.paused) speechSynthesis.resume(); speechSynthesis.speak(u); } catch { finish('failed'); }
  });
}

/**
 * 文章を読み上げる。callbacks.onMouth(0〜1) でアバターの口を動かす。
 * 戻り値の Promise は読み終わったら解決する（最後まで読めた時だけ true）。
 */
export async function speak(text, callbacks = {}, opts = {}) {
  const signal = opts.signal || beginOutput();
  if (signal.aborted) return false;
  const s = loadSettings();
  const base = Number.isFinite(s.avatarVoiceRate) && s.avatarVoiceRate > 0 ? s.avatarVoiceRate : DEFAULTS.avatarVoiceRate;
  const rate = opts.rate ?? Math.min(2, Math.max(.5, base * guideRate(s.kebbiRate)));
  const speechText = spokenText(text);
  if ((opts.engine || s.tts) === 'gateway') {
    try {
      const blob = await callGateway('/v1/tts', { json: { text: speechText, voice: opts.voice || 'care-default', rate }, expect: 'blob', timeout: 20000, signal });
      if (await playClip(blob, signal, callbacks)) { callbacks.onEnd?.(); return true; }
    } catch (e) { if (!signal.aborted) callbacks.onError?.(e.message); }
  }
  if (signal.aborted || !window.speechSynthesis || !window.SpeechSynthesisUtterance) return false;
  // 長文を一括で渡すとiOSで無音・途中停止しやすいため、文ごとに分けて自然な間隔で読む
  // iOSではタップ直後にspeakしないと無音になるため、音声一覧の読込を待たない
  const sentences = speechText.split(/(?<=。)/).map((x) => x.trim()).filter(Boolean);
  for (const sentence of sentences.length ? sentences : [speechText]) {
    const common = { rate, strict: !!s.strictLocal, signal, callbacks };
    let result = await speakSentence(sentence, { ...common, plain: true });
    if (result === 'failed' && !signal.aborted) {
      await new Promise((r) => setTimeout(r, 250));
      result = await speakSentence(sentence, { ...common, plain: false });
    }
    if (result !== 'ok') return false;
    await new Promise((r) => setTimeout(r, 180));
  }
  if (signal.aborted) return false;
  callbacks.onEnd?.();
  return true;
}

export const stopSpeaking = stopOutput;
