import { h, mount, icon, toast } from '../ui/dom.js';
import { app } from '../app.js';
import { uid, audit, saveCheck } from '../store.js';
import { fmt } from '../ui/dom.js';
import { createAvatar } from '../ui/avatar.js';
import { stopSpeaking, createListener, browserSttAvailable, sttErrorMessage } from '../adapters/speech.js';
import { startRecording, playBlobs, playAudio, stopAudio } from '../adapters/recorder.js';
import { showVitalPanel } from '../ui/vital-panel.js';
import { vitalCheck } from '../ui/vital-check.js';
import { openCamera, closeCamera, verifyFace } from '../adapters/vitals.js';
import { questionSet, fillName, summarizeAnswer, quickAnswers, answerInputMode } from '../core/questions.js';
import { loadSettings } from '../settings.js';
import { face } from './shared.js';
import { say as cueSay, textOf, stop as stopGuide, unlockAudio } from '../adapters/concierge.js';
import { voicePicker } from '../ui/voice-picker.js';
import { keepAwake } from '../ui/wake-lock.js';
import { tourDone } from '../ui/tour.js';
import { isPilot } from '../mode.js';
import { listenAnswer, touchDevice, watchSilence, SILENCE } from '../adapters/answer-voice.js';
import { saveSettings } from '../settings.js';
import { pinOf } from '../core/roster-sheet.js';
import { api } from '../pilot/api.js';
import { aiHealth } from '../pilot/ai.js';
import { outbox } from '../store.js';

function kioskTop(title, exitLabel = '職員メニュー') {
  return h('div.kiosk-top', {},
    h('div.kiosk-brand', {}, h('b', {}, 'Kebbi Care'), h('span', {}, title)),
    h('a.kiosk-exit', { href: '#/home' }, icon('logout', 18), exitLabel));
}

// 回答を声で受け取る方法（この端末で一度失敗したら、次の設問からは録音に切り替える）
const VOICE_KEY = 'kcm.answerVoice';
const voiceMode = () => { try { return sessionStorage.getItem(VOICE_KEY) || ''; } catch { return ''; } };
const setVoiceMode = (v) => { try { sessionStorage.setItem(VOICE_KEY, v); } catch { /* noop */ } };

// アバターに話させる（コンシェルジュの声。口パク・吹き出しを連動）。keys は音声キュー。
function caption(av, bubble, text) {
  av.request = null;
  av.setState('idle');
  bubble.textContent = text;
}
async function say(av, keys, bubble, explicit = false) {
  if (!bubble?.isConnected) return;
  const id = av.request = Symbol();
  const enabled = explicit || loadSettings().voiceGuide;
  const words = textOf(keys).then(text => {
    if (text && av.request === id && bubble.isConnected) bubble.textContent = text;
  });
  if (enabled) {
    av.setState('speaking');
    await cueSay(keys, { onMouth: v => av.setMouth(v) });
  }
  await words;
  if (av.request === id && bubble.isConnected) av.setState('idle');
}

// ---------------------------------------------------------------- 利用者を選ぶ
export function tabletView(main) {
  const av = createAvatar({ size: 230 });
  const bubble = h('p.bubble', {}, 'こんにちは。健康チェックをしましょう。お名前を押してください。');
  let picked = null;
  let loginCamera;
  let checking = false;
  const clearCamera = () => { loginCamera?.abort(); loginCamera = null; };
  const leave = () => { if (loginCamera) { clearCamera(); drawPin(); } };
  const hide = () => { if (document.hidden) leave(); };
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', leave);
  async function enter(id, method) {
    if (checking || picked !== id) return;
    checking = true;
    try {
      await audit('tablet_login', { resident_id: id, method });
      if (picked === id && main.isConnected) {
        app.tabletResident = id;
        app.go('/tablet/check/' + id);
      }
    } catch { toast('利用者の確認を記録できませんでした。', 'error'); }
    finally { checking = false; }
  }
  let pin = '';
  const pad = h('div.kiosk-pin');

  const drawPin = () => {
    if (!picked) return mount(pad);
    const res = app.resident(picked);
    mount(pad, h('div.card.pin-card', {},
      h('div.pin-who', {}, face(res, 64), h('div', {}, h('b', {}, `${res.display_name}さん`), h('span', {}, isPilot ? '利用者番号の数字4桁を押してください' : '利用者番号の下4桁を押してください'), isPilot ? null : h('b', {}, 'デモ用 ' + res.resident_id.slice(-4)))),
      h('div.pin-dots.big', {}, [0, 1, 2, 3].map((i) => h('span', { class: i < pin.length ? 'on' : '' }))),
      h('div.keypad.big', {}, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', app.has('face') ? 'face' : ''].map((k) => !k ? h('span') :
        h('button', { type: 'button', class: k.length > 1 ? 'fn' : '', 'aria-label': k === 'del' ? '1文字消す' : k === 'face' ? '顔で確認' : k, onclick: () => key(k) },
          k === 'del' ? icon('back', 26) : k === 'face' ? icon('camera', 26) : k))),
      h('p.muted', {}, isPilot ? '3桁の番号は、頭に0を付けます（例：U012 → 0012）' : `利用者番号 ${res.resident_id}`)));
  };
  const key = async (k) => {
    if (k === 'face') return faceLogin();
    if (k === 'del') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    drawPin();
    if (pin.length === 4) {
      if (pin === (isPilot ? pinOf(picked) : picked.slice(-4))) await enter(picked, 'pin');
      else { pin = ''; drawPin(); say(av, 'tablet_pin_wrong', bubble); }
    }
  };
  const faceLogin = async () => {
    if (isPilot) return pilotFace(picked);
    if (loadSettings().face !== 'gateway') { toast('顔認証は外部API（ゲートウェイ）設定時に使えます。今は番号で確認します。', 'error'); return; }
    clearCamera();
    const id = picked;
    loginCamera = new AbortController();
    const { signal } = loginCamera;
    const v = h('video.face-cam', { playsinline: true, muted: true });
    mount(pad, h('div.card.pin-card', {}, h('p', {}, 'カメラに顔を向けてください。確認用の顔画像を設定済みの外部APIに送信します。'), v,
      h('button.btn.ghost', { onclick: leave }, '中止して番号で確認')));
    try {
      await openCamera(v, signal);
      await new Promise(r => setTimeout(r, 1200));
      if (signal.aborted) return;
      const result = await verifyFace(v, id, signal);
      if (signal.aborted) return;
      if (result.ok) await enter(id, 'face');
      else { toast('顔で確認できませんでした。番号で入ってください。', 'error'); drawPin(); }
    } catch (e) { if (!signal.aborted) { toast(e.message, 'error'); drawPin(); } }
    finally { closeCamera(v); if (loginCamera?.signal === signal) clearCamera(); }
  };

  // 実証モード：お名前を選ばなくても、お顔だけで始められる
  const pilotFace = async (expected = null) => {
    clearCamera();
    loginCamera = new AbortController();
    const { signal } = loginCamera;
    const v = h('video.k-video', { playsinline: true, muted: true });
    const status = h('p.k-status', { role: 'status' }, 'カメラを準備しています…');
    const back = () => { clearCamera(); drawPin(); };
    mount(pad, h('div.card.k-scan', {}, h('div.k-cam', {}, v, h('span.k-ring')), status, h('button.btn.ghost.big', { type: 'button', onclick: back }, 'やめて番号で入る')));
    pad.scrollIntoView({ block: 'nearest' });
    caption(av, bubble, 'カメラに、お顔を向けてください。');
    cueSay('face_start').catch(() => {});
    try {
      const { scanFace } = await import('../pilot/face.js');
      await openCamera(v, signal);
      const TEXT = { find: 'お顔を枠に合わせてください', near: 'もう少し近づいてください', far: '少し離れてください', many: 'お一人だけで写ってください', hold: 'そのまま、正面を見てください', 'turn-left': 'お顔を、少し横に向けてください', 'turn-right': 'お顔を、少し横に向けてください', front: '正面に戻してください', done: '読み取りました' };
      let last = '';
      const seen = await scanFace(v, { signal, gentle: true, onStep: (s) => { if (s === last || signal.aborted) return; status.textContent = TEXT[s]; if (/^turn/.test(s) && !/^turn/.test(last)) cueSay('face_turn').catch(() => {}); if (s === 'front') cueSay('face_front').catch(() => {}); last = s; } });
      closeCamera(v);
      const r = await api('/v1/auth/face', { method: 'POST', json: { kind: 'resident', ...seen } });
      if (signal.aborted) return;
      if (expected && r.person.id !== expected) throw new Error('選んだ方と、お顔が違うようです。お名前を選び直してください。');
      picked = r.person.id;
      clearCamera();
      await enter(picked, 'face');
    } catch (e) {
      if (signal.aborted) return;
      closeCamera(v); clearCamera();
      toast(e.name === 'NotAllowedError' ? 'カメラが許可されていません。番号で入ってください。' : e.message, 'error');
      drawPin();
      if (picked) cueSay('tablet_pin').catch(() => {});
    }
  };

  // お顔の写真が登録されている拠点だけ、お顔のボタンを出す
  if (isPilot) api('/v1/entry').then((r) => { const b = main.querySelector('.k-face-any'); if (b && r.faces?.resident) b.hidden = false; }).catch(() => {});
  mount(main,
    kioskTop('共用タブレット・健康チェック', isPilot ? '職員の画面へ（ログイン）' : '職員メニュー'),
    h('section.kiosk-stage', {},
      h('div.kiosk-avatar', {}, av.el, bubble,
        h('button.btn.primary.big', { onclick: () => { unlockAudio(); say(av, 'tablet_intro', bubble, true); } }, icon('speaker', 22), 'Kebbiの声を聞く')),
      h('div.kiosk-right', {},
        h('h1', {}, 'お名前を押してください'),
        isPilot && app.has('face') ? h('button.btn.big.k-face-any', { type: 'button', hidden: true, onclick: () => { unlockAudio(); picked = null; pin = ''; main.querySelectorAll('.kiosk-person').forEach((b) => b.classList.remove('on')); pilotFace(); } }, icon('camera', 26), 'お顔で始める') : null,
        voicePicker('tablet_intro', () => say(av, 'tablet_intro', bubble, true)),
        h('div.kiosk-grid', {}, app.residentsHere().map((r) => {
          const doneToday = app.data.records.some((x) => x.type === 'health' && x.site_id === r.site_id && x.resident_id === r.resident_id && new Date(x.recorded_at).toDateString() === new Date().toDateString());
          return h('button.kiosk-person', { type: 'button', class: picked === r.resident_id ? 'on' : '', onclick: () => { clearCamera(); picked = r.resident_id; pin = ''; drawPin(); pad.scrollIntoView({ block: 'nearest' }); say(av, [`name_${r.resident_id}`, 'tablet_pin'], bubble); main.querySelectorAll('.kiosk-person').forEach((b) => b.classList.toggle('on', b.textContent.includes(r.display_name))); } },
            face(r, 76), h('b', {}, r.display_name), doneToday ? h('span.pill.ok', {}, '今日は済') : h('span.pill', {}, 'まだ'));
        })),
        pad)));
  say(av, 'tablet_intro', bubble);
  return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('pagehide', leave); clearCamera(); av.destroy(); stopSpeaking(); stopGuide(); };
}

// ---------------------------------------------------------------- 健康アンケート＋rPPG
export function tabletCheckView(main, rid) {
  const res = app.resident(rid);
  if (!res || app.tabletResident !== rid) return app.go('/tablet');
  app.tabletResident = null;
  const s = loadSettings();
  const vitals = app.has('vitals');
  const awake = keepAwake();
  const name = res.display_name.split(' ')[0];
  const sessionIndex = app.data.records.filter((r) => r.type === 'health' && r.site_id === res.site_id && r.resident_id === rid).length;
  const qs = questionSet(sessionIndex);
  const answers = [];
  const av = createAvatar({ size: 250 });
  const bubble = h('p.bubble.big');
  const stage = h('div.check-stage');
  const steps = h('ol.steps');
  let alive = true;
  let record = null;
  const pendingAudio = [];
  const controller = new AbortController();
  const setBubble = text => caption(av, bubble, text);
  const openVitals = vitalCheck({ stage, res, staffId: app.session.staff_id, settings: s, finish, setBubble,
    speak: keys => say(av, keys, bubble), lifetime: controller.signal, refresh: () => app.refresh() });

  const drawSteps = (cur) => mount(steps, [...qs.map((q, i) => h('li', { class: i < cur ? 'done' : i === cur ? 'now' : '' }, `${i + 1}`)), vitals ? h('li', { class: cur >= 4 ? (cur === 5 ? 'done' : 'now') : '' }, icon('heart', 14)) : null]);

  mount(main,
    kioskTop(`${res.display_name}さんの健康チェック`, '中断して戻る'),
    h('section.kiosk-stage.check-mode', {},
      h('div.kiosk-avatar', {}, av.el, bubble, steps),
      h('div.kiosk-right', {}, stage,
        h('div.quit-row', {}, h('button.btn.ghost.quit-btn', { type: 'button', onclick: quit }, icon('x', 18), 'チェックをやめる')))));

  // 途中でやめる：答えた分は保存しない。声・マイク・カメラを止めて名前の画面へ戻る
  function quit() {
    alive = false;
    cleanups.forEach((f) => { try { f(); } catch { /* noop */ } });
    stopSpeaking(); stopGuide(); stopAudio();
    controller.abort();
    toast(record ? '健康チェックを終えました（回答は保存済み）' : '健康チェックを中断しました（回答は保存していません）');
    app.go('/tablet');
  }

  const interruptVoice = () => {
    if (alive && stage.querySelector('.answer-zone .mic-answer.on')) quit();
  };
  const onHidden = () => { if (document.hidden) interruptVoice(); };
  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('pagehide', interruptVoice);
  controller.signal.addEventListener('abort', () => {
    document.removeEventListener('visibilitychange', onHidden);
    window.removeEventListener('pagehide', interruptVoice);
  }, { once: true });

  // 話し終わってから待つ秒数。この画面で変えられる
  const silenceSec = () => { const v = Number(loadSettings().silenceSec); return SILENCE.some(([x]) => x === v) ? v : 3; };
  const silencePick = () => h('div.silence-pick', { role: 'group', 'aria-label': '話し終わりを待つ長さ' }, h('span', {}, '話し終わりを待つ'), h('div.k-switch', {}, SILENCE.map(([v, l]) => h('button', { type: 'button', class: v === silenceSec() ? 'on' : '', 'aria-pressed': String(v === silenceSec()), onclick: (e) => {
    app.settings = saveSettings({ ...loadSettings(), silenceSec: v });
    e.currentTarget.parentElement.querySelectorAll('button').forEach((b) => { const on = b === e.currentTarget; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  } }, l))));
  const isCogQ = (q) => q.group === 'C';
  const cleanups = new Set();
  const qKeys = (q) => (q.id === 'D1' ? [`name_${rid}`, 'q_D1'] : [`q_${q.id}`]);

  // 1問分の回答を待つ。戻り値 { text, follow, audio }（follow はボタンで答えた時だけ入る／audio は声を録音した時）
  // スマホでは画面を押さないとマイクが使えない端末が多いため「話して答える」ボタンで始める。
  // 声を文字にできない端末では、声そのものを録音して残し、職員があとで聞いて確かめる。
  function listenOnce(q, seconds, keep = false, ready = null) {
    return new Promise((resolve) => {
      let text = '';
      let done = false;
      let audio = null; // { blob, seconds }
      let active = null; // 聞き取り中／録音中の操作
      let recTimer = null;
      let misses = 0; // 声を文字にできなかった回数
      const numeric = answerInputMode(q) === 'numeric';
      const isCog = q.group === 'C';
      const gateway = s.stt === 'gateway';
      const canRecord = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
      let busy = false, recordingPending = false;
      let mode = s.stt === 'manual' ? 'none' : gateway ? 'gateway' : browserSttAvailable() && voiceMode() !== 'record' ? 'speech' : canRecord ? 'record' : 'none';
      // 押さずに始められるのはパソコンだけ。スマホ・タブレットでは、2問目からも毎回押してもらう（押さないと端末がマイクを開かない）
      const autoStart = mode === 'speech' && s.voiceGuide && voiceMode() === 'speech-ok' && !touchDevice();
      let unwatch = null;

      const replay = h('button.btn.ghost', { onclick: async () => {
        if (active || busy || done) return;
        stopCountdown();
        busy = true; drawMic();
        await say(av, qKeys(q), bubble, true);
        busy = false; if (!done) drawMic();
      } }, icon('speaker', 18), 'もう一度聞く');
      const live = h('p.live-answer', { 'aria-live': 'polite' }, '');
      const ring = h('div.count-ring', {}, h('span', {}, String(seconds)));
      const micLabel = h('span', {}, '');
      const micBtn = h('button.btn.mic-answer', { type: 'button', onclick: () => (active ? stopVoice() : startVoice()) }, h('span.mic-dot', { html: '' }), micLabel);
      const playBtn = h('button.btn.ghost', { type: 'button', hidden: true, onclick: () => { stopAudio(); if (audio) playBlobs([audio.blob]).catch(e => toast(e.message, 'error')); } }, icon('play', 18), '録音を聞き返す');
      const headLine = h('b', {}, '');
      let left = seconds;
      let cd = null;
      const stopCountdown = () => { clearInterval(cd); cd = null; ring.classList.add('paused'); };
      const drawMic = () => {
        micBtn.classList.toggle('on', !!active);
        micBtn.disabled = busy || mode === 'none';
        replay.disabled = busy || !!active;
        playBtn.disabled = busy || !!active;
        micLabel.textContent = active ? (mode === 'record' ? '録音を止める' : '話し終わる') : mode === 'record' ? (audio ? '録音しなおす' : '声を録音して答える') : '話して答える';
        mount(micBtn.querySelector('.mic-dot'), icon(active ? 'stop' : 'mic', 26));
        headLine.textContent = active ? (mode === 'record' ? '録音しています。話し終わったら押してください' : 'お話しください（聞き取っています）')
          : mode === 'none' ? 'ボタンか文字で答えてください'
          : isCog ? 'ボタンを押して、声で答えてください' : 'ボタンを押して話すか、下から選んでください';
      };
      const finish = (t, follow) => {
        if (done) return;
        if (alive && (recordingPending || active && mode === 'record')) {
          toast('録音を止めてから次へ進んでください。', 'error');
          return;
        }
        if (alive && !String(t ?? text).trim() && !audio) {
          live.textContent = '声・ボタン・文字のいずれかで答えてください。';
          return;
        }
        done = true;
        stopGuide(); stopSpeaking();
        clearInterval(cd); clearTimeout(recTimer);
        unwatch?.(); unwatch = null;
        if (active) { try { active.abort ? active.abort() : active.stop(); } catch { /* noop */ } active = null; }
        stopAudio();
        av.setState('idle');
        resolve({ text: String(t ?? text).trim(), follow, audio });
      };
      cleanups.add(() => finish(''));

      function startVoice() {
        if (done) return;
        stopSpeaking(); stopGuide(); stopAudio();
        stopCountdown();
        if (mode === 'speech') return startSpeech();
        if (mode === 'gateway') return startGateway();
        if (mode === 'record') return startRec();
      }
      function stopVoice() {
        if (!active) return;
        const a = active;
        if (mode === 'record') return stopRec();
        a.stop();
      }

      function startSpeech() {
        const before = text;
        const whole = (t) => [before, t].filter(Boolean).join(' ');
        const r = listenAnswer({
          start: () => { if (!text) live.textContent = 'お話しください'; },
          text: (t) => { live.textContent = whole(t); },
          error: (code) => {
            active = null;
            if (canRecord && code !== 'not-allowed') {
              // 声を文字にできない端末：録音に切り替える
              mode = 'record'; setVoiceMode('record');
              toast(`${sttErrorMessage(code)} 声を録音して残します。もう一度ボタンを押して話してください。`, 'error');
            } else toast(sttErrorMessage(code), 'error');
            av.setState('idle'); drawMic();
          },
          end: (t) => {
            active = null;
            av.setState('idle');
            if (done) return;
            if (t) {
              text = whole(t); live.textContent = text; misses = 0; setVoiceMode('speech-ok');
              drawMic();
              if (keep) live.textContent = `${text}（続けて話す時は、もう一度押してください）`;
              else setTimeout(() => { if (!active && !busy) finish(); }, 900);
              return;
            }
            misses++;
            // 2回続けて文字にならない端末（ホーム画面のアプリ版iPhoneなど）は、声を録音して残す方法に切り替える
            if (misses >= 2 && canRecord && voiceMode() !== 'speech-ok') {
              mode = 'record'; setVoiceMode('record');
              live.textContent = 'この端末では声を文字にできないようです。声を録音して残します。もう一度ボタンを押して話してください。';
            } else live.textContent = '聞き取れませんでした。もう一度ボタンを押して、はっきり話してください。';
            drawMic();
          },
        }, { silence: silenceSec() });
        if (!r) { if (mode === 'speech' && canRecord) { mode = 'record'; setVoiceMode('record'); } drawMic(); return; }
        active = r;
        av.setState('listening');
        drawMic();
      }

      function startGateway() {
        const l = createListener({
          onInterim: (t) => { live.textContent = (text ? `${text} ` : '') + t; },
          onFinal: (t) => { text = `${text} ${t}`.trim(); live.textContent = text; },
          onError: (m) => toast(m, 'error'),
        }, { engine: 'gateway', chunkMs: 20000 });
        const g = active = { abort: () => { unwatch?.(); l.abort(); }, stop: async () => { unwatch?.(); unwatch = null; live.textContent = text || '文字にしています…'; busy = true; drawMic(); await l.stop(); busy = false; if (done) return; active = null; av.setState('idle'); drawMic(); if (text && !keep) setTimeout(() => finish(), 500); } };
        navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(async (stream) => {
          const off = () => stream.getTracks().forEach((x) => x.stop());
          if (active !== g) return off();
          await l.start(stream);
          const stopWatch = await watchSilence(stream, silenceSec(), () => active === g && g.stop());
          unwatch = () => { stopWatch(); setTimeout(off, 300); };
          if (active !== g) { unwatch(); unwatch = null; }
        }).catch((e) => { active = null; toast(`マイクを使えません：${e.message}`, 'error'); drawMic(); });
        av.setState('listening');
        drawMic();
      }

      async function startRec() {
        recordingPending = busy = true; drawMic();
        try {
          const r = await startRecording();
          if (done || document.hidden) { r.stop(); recordingPending = busy = false; if (!done) drawMic(); return; }
          recordingPending = busy = false;
          active = r;
          const t0 = Date.now();
          av.setState('listening');
          drawMic();
          const tick = () => { if (active !== r) return; live.textContent = `録音中 ${fmt.sec((Date.now() - t0) / 1000)}`; recTimer = setTimeout(tick, 500); };
          tick();
          // 話し終わって静かになったら、選んだ秒数で自動的に止める。大きさを測れない端末では、押して止める
          watchSilence(r.stream, silenceSec(), () => active === r && stopRec()).then((off) => { if (active === r) unwatch = off; else off(); });
          setTimeout(() => active === r && stopRec(), 60000); // 1分で自動的に止める
        } catch (e) {
          active = null;
          recordingPending = busy = false;
          if (done) return;
          mode = 'none';
          toast('マイクを使えません。端末の設定でマイクを許可するか、ボタン・文字で答えてください。', 'error');
          drawMic();
        }
      }
      async function stopRec() {
        const r = active;
        active = null;
        clearTimeout(recTimer);
        av.setState('idle');
        unwatch?.(); unwatch = null;
        recordingPending = busy = true; drawMic();
        const out = await r.stop();
        recordingPending = busy = false;
        if (done) return;
        if (out.blob.size > 800) {
          audio = { blob: out.blob, seconds: Math.max(1, out.seconds) };
          live.textContent = `声を録音しました（${fmt.sec(audio.seconds)}）。「次へ」で保存します。`;
          playBtn.hidden = false;
        } else live.textContent = '録音できませんでした。もう一度押して話してください。';
        drawMic();
      }

      const quick = quickAnswers(q);
      const manual = h('input.answer-input', { type: 'text', inputmode: numeric ? 'numeric' : 'text', 'aria-label': '文字で答える', placeholder: numeric ? '数字で答える' : isCog ? '聞き取った答えを書く（代筆可）' : '文字で答える（代筆可）', onkeydown: (e) => e.key === 'Enter' && !e.isComposing && finish(e.target.value || text), oninput: () => { stopCountdown(); ring.querySelector('span').textContent = '書'; } });
      mount(stage.querySelector('.answer-zone'),
        h('div.listen-head', {}, autoStart ? ring : null, h('div', {}, headLine, live)),
        h('div.voice-row', {}, micBtn, playBtn),
        mode === 'none' ? null : silencePick(),
        h('div.quick', { class: quick.length < 3 ? 'few' : '' }, quick.map((a) => h('button.btn.big', { type: 'button', 'aria-pressed': 'false', onclick: (e) => { e.currentTarget.classList.add('on'); e.currentTarget.setAttribute('aria-pressed', 'true'); finish(a.t, a.f); } }, a.t))),
        h('div.manual-row', {}, manual, h('button.btn.primary', { type: 'button', onclick: () => finish(manual.value || text) }, icon('next', 20), '次へ')), replay);
      drawMic();
      // 一度声を文字にできた端末だけ、押さなくても聞き取りを始める（時間で次の質問へ）。
      // 選択肢は質問と同時に表示済み。自動聞き取りだけ読み上げ終了後に始め、案内の声を拾わない。
      const beginAuto = () => { if (busy && !done) { setTimeout(beginAuto, 500); return; } if (autoStart && !done && !active) {
        cd = setInterval(() => { left--; ring.querySelector('span').textContent = String(Math.max(0, left)); ring.style.setProperty('--p', `${(left / seconds) * 100}%`); if (left <= 0) {
          stopCountdown();
          if (text) finish();
          else {
            active?.abort?.(); active = null;
            av.setState('idle'); drawMic();
            live.textContent = 'もう一度話すか、ボタンか文字でお答えください。';
          }
        } }, 1000);
        startSpeechAuto();
      } };
      if (ready) Promise.resolve(ready).then(beginAuto, beginAuto); else beginAuto();
      function startSpeechAuto() {
        if (done || active || mode !== 'speech') return;
        startSpeech();
        // 自動の時は、何も聞こえず終わっても時間内なら聞き直す
        const watch = setInterval(() => {
          if (done || !cd) return clearInterval(watch);
          if (!active && !busy && mode === 'speech' && !text && left > 3) startSpeech();
          if (!active && text && !keep) clearInterval(watch);
        }, 800);
      }
    });
  }

  async function run() {
    drawSteps(0);
    mount(stage, h('div.q-card.card', {}, h('p.q-theme', {}, 'はじめに'), h('h2', {}, `${name}さん、こんにちは`)), h('div.answer-zone'));
    await say(av, [`name_${rid}`, 'check_start'], bubble);
    const c1 = qs.find((q) => q.id === 'C1');
    if (c1 && alive) {
      mount(stage, h('div.q-card.card', {}, h('h2', {}, '言葉を覚えてください'), h('p', {}, c1.begin)));
      await say(av, 'q_C1_begin', bubble);
      if (!alive) return;
      await new Promise(resolve => {
        cleanups.add(resolve);
        stage.append(h('button.btn.primary.big', { onclick: resolve }, '質問へ進む'));
      });
    }
    for (let i = 0; i < qs.length && alive; i++) {
      const q = qs[i];
      drawSteps(i);
      const text = fillName(q.text, name);
      mount(stage, h('div.q-card.card', {}, h('p.q-theme', {}, `${i + 1}問目／4問　${q.theme}`), h('h2', {}, text)), h('div.answer-zone'));
      window.scrollTo(0, 0);
      // 選択肢を質問と同時に表示し、読み上げは並行。答えれば読み上げを止めて次へ進む。
      const narration = say(av, qKeys(q), bubble);
      const { text: a, follow, audio } = await listenOnce(q, q.seconds || 20, !!q.seconds, narration);
      if (!alive) return;
      if (!alive) return;
      let audioId = null;
      if (audio) {
        audioId = uid('AU');
        pendingAudio.push({ id: audioId, parts: [audio.blob], seconds: audio.seconds, staff_id: app.session.staff_id, resident_id: rid, kind: 'health_answer', question_id: q.id, at: new Date().toISOString() });
      }
      const voiceOnly = audioId && !a;
      const sum = voiceOnly
        ? { summary: `${q.theme}：声で回答（録音を職員が確認）`, score: isCogQ(q) ? '要確認' : '', follow: !isCogQ(q) }
        : summarizeAnswer(q, a, { follow });
      answers.push({ id: q.id, question: q.theme, answer: voiceOnly ? '（声で回答・録音あり）' : a, summary: sum.summary, score: sum.score, follow: sum.follow, ...(audioId ? { audio_id: audioId } : {}) });
      if (alive) await say(av, sum.follow ? 'ack_follow' : `ack_${(i % 3) + 1}`, bubble);
    }
    if (!alive) return;
    const draft = { id: uid('HC'), type: 'health', site_id: res.site_id, resident_id: rid, staff_id: '', recorded_at: new Date().toISOString(), answers, items: {}, playbacks: [], follow: answers.some((a) => a.follow), review: null, session_index: sessionIndex, operator: app.session.staff_id };
    await saveCheck({ record: draft, audio: pendingAudio, staffId: app.session.staff_id, signal: controller.signal });
    if (!alive) return;
    record = draft;
    if (isPilot) addHealthPoints(draft);
    pendingAudio.length = 0;
    await app.refresh();
    tourDone('health');
    if (!alive) return;
    if (!vitals) return finish(false, summaryList());
    drawSteps(4);
    openVitals(record, summaryList());
    await say(av, [`name_${rid}`, 'check_done'], bubble);
  }
  // 実証モード：回答の要点をAIが整理して、記録に付ける。要フォローの印は端末の判定のまま変えない。待たせない
  async function addHealthPoints(rec) {
    const ai = await aiHealth(rec.answers, app.data.residents, app.data.staff);
    if (ai) await outbox.push('ai', app.session?.staff_id || rec.operator || '', { id: rec.id, ai }).catch(() => {});
  }
  function summaryList() {
    return h('details.card', {}, h('summary', {}, '保存したアンケート回答を確認'),
      h('ul.answer-list', {}, answers.map(a => h('li', { class: a.follow ? 'warn' : '' },
        h('b', {}, a.id), h('span', {}, a.summary),
        a.audio_id ? h('button.btn.ghost.small', { type: 'button', onclick: () => playAudio(a.audio_id).catch(e => toast(e.message, 'error')) }, icon('play', 16), '録音') : null))));
  }

  let returnTimer, reviewing = false;
  const returnSoon = () => {
    clearTimeout(returnTimer);
    if (alive && !reviewing) returnTimer = setTimeout(() => alive && app.go('/tablet'), 3500);
  };
  const trendButton = (done = false) => h('button.btn.ghost.big', { type: 'button', onclick: () => {
    stopGuide();
    clearTimeout(returnTimer);
    reviewing = true;
    const dialog = showVitalPanel(stage, res, app.data.vitals);
    dialog.addEventListener('close', () => {
      reviewing = false;
      if (done) returnSoon();
    }, { once: true });
  } }, icon('pulse', 20), 'バイタルの推移を見る');

  async function finish(saved, summary = null) {
    if (!alive) return;
    stopGuide();
    drawSteps(5);
    const result = saved ? 'バイタルの参考値を保存しました。' : 'バイタルは保存していません。';
    mount(stage, h('div.card.q-card.done', {}, h('h2', {}, 'おつかれさまでした'),
      h('p', {}, vitals ? (record ? 'アンケートは保存済みです。' : '') + result : 'アンケートを保存しました。'),
      h('div.vital-actions', {}, saved && trendButton(true),
        h('a.btn.primary.big', { href: '#/tablet' }, icon('users', 22), '次の方へ（名前の画面に戻る）'))), summary);
    summary?.addEventListener('toggle', () => { reviewing = summary.open; if (reviewing) clearTimeout(returnTimer); else returnSoon(); });
    window.scrollTo(0, 0);
    main.querySelector('.quit-row')?.remove();
    await say(av, [`name_${rid}`, vitals ? 'check_bye' : 'check_done_only'], bubble);
    returnSoon();
  }

  mount(stage, h('div.card.q-card', {},
    h('p.q-theme', {}, '健康チェック'), h('h2', {}, res.display_name + 'さん、はじめましょう'),
    h('div.vital-actions', {},
      h('button.btn.primary.big', { onclick: () => {
        unlockAudio();
        run().catch(() => {
          if (!alive) return;
          mount(stage, h('p.err', { role: 'alert' }, record ? '回答は保存されました。画面を開き直してください。' : '回答を保存できませんでした。端末の空き容量をご確認ください。'));
        });
      } }, icon('play', 22), 'はじめる（4問）'),
      vitals ? h('button.btn.ghost.big', { onclick: () => { steps.hidden = true; openVitals(); } }, icon('pulse'), 'バイタルチェックのみ') : null,
      vitals ? trendButton() : null)));
  say(av, [`name_${rid}`, 'check_ready'], bubble);
  drawSteps(0);
  return () => {
    alive = false;
    awake();
    clearTimeout(returnTimer);
    controller.abort();
    cleanups.forEach(f => { try { f(); } catch { /* noop */ } });
    av.destroy(); stopGuide();
  };
}
