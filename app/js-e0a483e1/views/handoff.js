import { h, mount, icon, toast, fmt, modal } from '../ui/dom.js';
import { ILLUST } from '../ui/illust.js';
import { app } from '../app.js';
import { tryingNote } from '../pilot/ui.js';
import { uid, saveHandoffs, saveDraft, loadDraft, clearDraft } from '../store.js';
import { createListener, openMicLevel, speak, stopSpeaking, browserSttAvailable } from '../adapters/speech.js';
import { summarize } from '../adapters/ai.js';
import { CATEGORIES } from '../core/categories.js';
import { appendFinal } from '../core/stt-merge.js';
import { keepAwake } from '../ui/wake-lock.js';
import { tourDone } from '../ui/tour.js';
import { DEMO_HANDOFF_SCRIPTS } from '../core/demo.js';
import { face } from './shared.js';
import { loadSettings } from '../settings.js';
import { guide, stop as stopGuide } from '../adapters/concierge.js';
import { startRecording, playBlobs, stopAudio } from '../adapters/recorder.js';
import { isPilot } from '../mode.js';
import { importantReason } from '../core/important.js';
import { ruleOf } from '../core/notes.js';
import { markNote, starButton } from './shared.js';
import { saveNotes } from '../store.js';
import { features } from '../pilot/features.js';
import { aiHandoff, aiOn, aiName } from '../pilot/ai.js';

export function handoffView(main) {
  const s = loadSettings();
  const st = { phase: 'ready', finalText: '', interim: '', started: 0, elapsed: 0, lowConf: false, results: [], unassigned: [], reviewStart: 0, engine: '', parts: [], audioSec: 0, playing: false };
  let rec = null;
  let demoTask = null;
  let disposed = false;
  let starting = false;
  let stopping = false;
  let saving = false;
  let listener = null;
  let mic = null;
  let tick = null;
  let awake = null;
  let autosave = null;
  let lastFinal = null;
  const saved = new Map(); // 一部だけ保存した後に仕分けをやり直しても、同じ内容を二重に出さない
  const session = { ...app.session };

  // ------------------------------------------------------------ 書きかけの自動保存
  const hasDraft = () => st.engine !== 'demo' && !demoTask && (st.finalText.trim() || st.parts.length);
  function keepDraft(withAudio = false, extra = null) {
    clearTimeout(autosave);
    if (st.engine === 'demo' || demoTask) return;
    // 文字を全部消した時は、前の下書きも残さない
    if (!hasDraft() && !extra) { clearDraft('handoff', session).catch(() => {}); return; }
    const value = { finalText: st.finalText, elapsed: st.elapsed, audioSec: st.audioSec + (extra?.seconds || 0), engine: st.engine, savedAudioId: st.savedAudioId || null,
      results: st.results, unassigned: st.unassigned, aiEngine: st.aiEngine || '', saved: [...saved] };
    saveDraft('handoff', session, value, withAudio ? [...st.parts, ...(extra ? [extra.blob] : [])] : undefined).catch(() => {
      if (!st.draftWarned && !disposed) { st.draftWarned = true; toast('下書きを自動保存できません。端末の空き容量を確認してください。', 'error'); }
    });
  }
  const keepDraftSoon = () => { clearTimeout(autosave); autosave = setTimeout(() => keepDraft(), 500); };
  const dropDraft = () => { clearTimeout(autosave); return clearDraft('handoff', session).catch(() => {}); };
  function reset() {
    Object.assign(st, { finalText: '', interim: '', elapsed: 0, parts: [], audioSec: 0, savedAudioId: null, results: [], unassigned: [], restoredAt: '', engine: '', lowConf: false });
    saved.clear();
    lastFinal = null;
  }

  const sttLabel = s.stt === 'gateway' ? (isPilot ? '国内の文字起こし' : '外部API（エーアイ vGate 等）') : s.stt === 'manual' || !browserSttAvailable() ? '手入力' : '端末の音声認識';
  const aiLabel = isPilot ? aiName() : s.summarizer === 'gateway' ? '国産医療LLM（ゲートウェイ）' : '端末内AI（ルール版）';

  const body = h('div.handoff-body');
  mount(main,
    isPilot ? tryingNote() : null,
    h('section.page-head', {},
      h('div.page-ill', { html: ILLUST.handoff }),
      h('div', {},
        h('h1', {}, '申し送りを話す'),
        h('p', {}, isPilot && s.stt === 'manual' ? '声は録音して残します。文字起こしはまだつながっていないため、内容は文字でも入れてください（キーボードのマイクも使えます）。' : '利用者を選ばず、時間も気にせず続けて話してください。「山田さんは…、佐藤さんは…」のように名前を言えば、AIが利用者ごとに分けます。'),
        h('div.badges', {}, h('span.badge', {}, icon('mic', 14), `認識：${sttLabel}`), h('span.badge', {}, icon('sparkle', 14), `要約：${aiLabel}`)))),
    body);

  // ------------------------------------------------------------ 録音画面
  function drawRecord() {
    const transcript = h('div.transcript', { 'aria-live': 'polite' }, transcriptNodes());
    const recording = st.phase === 'recording';
    mount(body,
      st.restoredAt && !recording ? h('div.card.draft-bar', { role: 'status' },
        h('span', {}, icon('edit', 18), `保存前の下書き（${fmt.dt(st.restoredAt)}）を開きました。続きから話せます。`),
        h('button.btn.ghost.small', { type: 'button', onclick: () => { stopAudio(); st.playing = false; reset(); dropDraft(); drawRecord(); } }, icon('x', 16), '消して新しく始める')) : null,
      h('div.card.rec-card', { class: recording ? 'on' : '' },
        h('div.rec-row', {},
          h('button.mic-btn', { type: 'button', disabled: starting || stopping, 'aria-label': recording ? (demoTask ? 'デモを止める' : '話し終わる') : '話しはじめる', onclick: recording ? (demoTask ? stopDemo : stopRec) : startRec, class: recording ? 'on' : '' },
            h('span.mic-ring'), icon(recording ? 'stop' : 'mic', 40)),
          h('div.rec-meta', {},
            h('b.rec-state', {}, starting ? 'マイクを準備中…' : recording ? (demoTask ? 'デモを再生中…' : '聞き取っています…') : st.finalText ? 'もう一度押すと続きから話せます' : 'ボタンを押して話しはじめる'),
            h('span.rec-time', {}, fmt.sec(st.elapsed)),
            h('div.level', {}, h('span', { style: { width: `${Math.round((st.level || 0) * 100)}%` } })))),
        transcript,
        st.parts.length && !recording ? h('div.playback', {},
          h('button.btn.ghost', { type: 'button', onclick: togglePlayback }, icon(st.playing ? 'stop' : 'play', 18), st.playing ? '止める' : `録音を聞き返す（${fmt.sec(st.audioSec)}）`),
          h('div.pb-bar', {}, h('span', { style: { width: '0%' } })),
          h('small.muted', {}, st.engine === 'demo' ? 'デモ音声（合成音声の職員の声）' : isPilot ? '保存すると、ほかの端末でも受け取る職員が聞けます。' : 'この端末で録音した声。保存すると受け取る職員も聞けます。')) : null,
        h('details.manual', { open: st.manualOpen || s.stt === 'manual' || !browserSttAvailable() },
          h('summary', {}, icon('text', 16), '文字で入力・修正する'),
          h('textarea', { rows: 4, disabled: !!demoTask, placeholder: '例：山田さんは朝食8割。夜中にトイレ1回、排尿あり。佐藤さんは咳が少し…', value: st.finalText, oninput: (e) => { st.finalText = e.target.value; lastFinal = null; keepDraftSoon(); const ai = body.querySelector('.ai-run'); if (ai) ai.disabled = recording || !st.finalText.trim(); } })),
        h('div.row-actions', {},
          isPilot && !features.trial ? null : h('button.btn.ghost', { type: 'button', onclick: playDemo, disabled: recording }, icon('play', 18), isPilot ? 'お手本：夜勤職員の申し送りを流す' : 'デモ：夜勤職員の申し送りを流す'),
          h('button.btn.primary.ai-run', { type: 'button', onclick: runAI, disabled: recording || !st.finalText.trim() }, icon('sparkle', 18), 'AIで仕分ける'))),
      h('div.tips', {},
        h('div.tip', {}, h('b', {}, '話し方のコツ'), h('p', {}, '名前を先に言う／数字ははっきり（8割、600ミリ、37.4度）／薬の量は必ず言い直して確認されます。')),
        h('div.tip', {}, h('b', {}, '聞き取りにくい時'), h('p', {}, 'ピンマイクやインカムを使うと、周りの音が入りにくくなります。'))));
  }

  function transcriptNodes() {
    return [st.finalText ? h('span', {}, st.finalText) : h('span.ph', {}, 'ここに話した内容が出ます'), st.interim ? h('span.interim', {}, st.interim) : null];
  }
  // 聞き取り中は文字の部分だけを書き換える。画面全体を作り直すと、停止ボタンを押した瞬間に消えて反応しないことがある。
  function updateTranscript() {
    const box = body.querySelector('.transcript');
    if (!box) return;
    mount(box, transcriptNodes());
    box.scrollTop = box.scrollHeight;
    const area = body.querySelector('.manual textarea');
    if (area && document.activeElement !== area) area.value = st.finalText;
  }

  function togglePlayback() {
    if (st.playing) { stopAudio(); st.playing = false; drawRecord(); return; }
    st.playing = true;
    drawRecord();
    playBlobs(st.parts, {
      onTime: (t, total) => { const bar = body.querySelector('.pb-bar span'); if (bar && total) bar.style.width = `${Math.min(100, (t / total) * 100)}%`; },
    }).catch(e => toast(e.message, 'error')).finally(() => {
      if (st.playing && !disposed) { st.playing = false; if (st.phase === 'ready') drawRecord(); }
    });
  }

  async function startRec() {
    if (starting || stopping || st.phase === 'recording') return;
    stopSpeaking();
    stopAudio();
    st.playing = false;
    // 押したらすぐ録音を始める（案内の声を待つと、話し始めの数秒が録れないため。案内の声は録音にも入ってしまう）
    stopGuide();
    st.phase = 'recording';
    st.restoredAt = '';
    lastFinal = null;
    st.snapAt = 0;
    st.started = Date.now() - st.elapsed * 1000;
    st.interim = '';
    listener = createListener({
      onInterim: (t) => { st.interim = t; updateTranscript(); },
      onFinal: (t, conf) => {
        const merged = appendFinal(st.finalText, t, lastFinal);
        st.finalText = merged.text;
        lastFinal = merged.prev;
        st.interim = '';
        if (conf < 0.6) st.lowConf = true;
        updateTranscript();
        keepDraft();
      },
      onError: (m) => {
        if (st.sttWarned) return;
        st.sttWarned = true;
        st.manualOpen = true;
        toast(`${m} 録音は続けています。文字は「文字で入力・修正する」に書いてください。`, 'error');
        drawRecord();
      },
    });
    st.engine = listener.engine;
    awake?.();
    awake = keepAwake();
    if (listener.engine === 'manual' && (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia)) { awake(); st.phase = 'ready'; toast('この端末では音声認識が使えないため、文字で入力してください', 'error'); drawRecord(); return; }
    try {
      starting = true;
      drawRecord();
      rec = await startRecording().catch(() => null);
      if (disposed || document.hidden) {
        rec?.stop(); rec = null;
        starting = false; st.phase = 'ready';
        awake?.();
        if (!disposed) drawRecord();
        return;
      }
      if (!rec && listener.engine === 'manual') throw new Error('マイクを許可するか、文字で入力してください。');
      await listener.start(rec?.stream);
      if (disposed || document.hidden) {
        if (listener.abort) listener.abort(); else listener.stop();
        rec?.stop(); rec = null;
        starting = false; st.phase = 'ready';
        awake?.();
        if (!disposed) drawRecord();
        return;
      }
      if (rec) mic = await openMicLevel((v) => { st.level = v; const bar = body.querySelector('.level span'); if (bar) bar.style.width = `${Math.round(v * 100)}%`; }, rec?.stream || null).catch(() => null);
      if (disposed) { mic?.stop(); return; }
      if (document.hidden) { starting = false; await stopRec(); return; }
      if (!rec) toast('原音を録音できませんでした。文字起こしを確認してください。', 'error');
    } catch (e) {
      listener?.stop(); rec?.stop(); rec = null;
      awake?.();
      st.phase = 'ready';
      toast(`マイクを使えません：${e.message}`, 'error');
    }
    starting = false;
    if (st.phase !== 'recording') { drawRecord(); return; }
    tick = setInterval(() => { st.elapsed = (Date.now() - st.started) / 1000; const t = body.querySelector('.rec-time'); if (t) t.textContent = fmt.sec(st.elapsed);
      // 15秒ごとに途中の録音も下書きへ残す（着信や電池切れで閉じても失わない）
      if (rec?.snapshot && Date.now() - (st.snapAt || st.started) > 15000) { st.snapAt = Date.now(); keepDraft(true, rec.snapshot()); }
    }, 500);
    drawRecord();
  }
  async function stopRec() {
    if (starting || stopping) return;
    stopping = true;
    body.querySelector('.mic-btn').disabled = true;
    clearInterval(tick);
    awake?.();
    const transcribed = listener?.stop();
    mic?.stop();
    mic = null;
    if (rec) {
      const r = await rec.stop();
      rec = null;
      if (r.blob.size > 1000) { st.savedAudioId = null; st.parts.push(r.blob); st.audioSec += r.seconds; }
    }
    await transcribed;
    st.level = 0;
    stopping = false;
    st.phase = 'ready';
    st.interim = '';
    keepDraft(true);
    if (disposed) return;
    drawRecord();
    if (st.parts.length && !document.hidden) guide('handoff_stop');
  }

  function stopDemo() {
    if (demoTask?.previous) Object.assign(st, demoTask.previous);
    demoTask?.abort();
    demoTask = null;
    stopAudio();
    st.phase = 'ready';
    st.level = 0;
    drawRecord();
  }
  async function playDemo() {
    const site = app.session.site_id === 'demo-sakura' ? 'sakura' : 'hidamari';
    const script = DEMO_HANDOFF_SCRIPTS[site === 'sakura' ? 3 : 0];
    stopAudio();
    const task = demoTask = new AbortController();
    const previous = task.previous = { ...st, playing: false };
    Object.assign(st, { finalText: '', parts: [], elapsed: 0, audioSec: 0, phase: 'recording', engine: 'demo', playing: false });
    drawRecord();
    try {
      const res = await fetch('assets/voice/demo_handoff_' + site + '.mp3', { signal: task.signal });
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      if (task.signal.aborted) return;
      const ok = await playBlobs([blob], { onTime(t, duration) {
        st.finalText = script.slice(0, Math.floor(script.length * t / (duration || 31)));
        st.elapsed = t;
        body.querySelector('.transcript').textContent = st.finalText;
        body.querySelector('.rec-time').textContent = fmt.sec(t);
      } });
      if (ok && (previous.finalText.trim() || previous.parts.length)) {
        Object.assign(st, previous);
        toast('デモが終わりました。入力中の内容に戻りました。');
      } else if (ok) Object.assign(st, { finalText: script, parts: [blob], savedAudioId: null, audioSec: Math.round(st.elapsed) });
      else if (!task.signal.aborted) Object.assign(st, previous);
    } catch {
      if (task.signal.aborted) return;
      Object.assign(st, previous);
      if (!task.signal.aborted) toast('デモ音声を再生できません。通信と音声設定をご確認ください。', 'error');
    } finally {
      if (demoTask === task) { demoTask = null; st.phase = 'ready'; drawRecord(); }
    }
  }

  // ------------------------------------------------------------ 仕分け・確認画面
  let activeReview;
  const asDraft = (r) => ({ ...r, stars: {}, confirmed: false, touched: false, items: { ...r.items }, ai_items: { ...r.items } });
  const runAI = () => (isPilot ? runPilotAI() : runDemoAI());
  // 実証モード：端末で整理した結果をすぐに出し、AIの結果は、届いてから照合して重ねる。
  // 職員が直し始めた方・確定した方の内容は、AIの結果で上書きしない。
  async function runPilotAI() {
    if (st.phase !== 'ready' || !st.finalText.trim()) return;
    st.playing = false;
    stopAudio();
    st.reviewStart = Date.now();
    activeReview?.abort();
    const controller = activeReview = new AbortController();
    const raw = st.finalText, people = app.residentsHere();
    const local = await summarize(raw, people, app.data.staff, { engine: 'local', lowAsrConfidence: st.lowConf });
    if (disposed) return;
    const fresh = (list) => list.filter((r) => saved.get(r.resident_id) !== r.source_text).map(asDraft);
    st.results = fresh(local.results);
    st.unassigned = local.unassigned;
    st.aiEngine = 'local-rules';
    st.ai = aiOn() ? { state: 'reading' } : null;
    keepDraft();
    drawReview();
    if (!st.ai) { guide('handoff_review'); return; }
    guide('handoff_thinking');
    const out = await aiHandoff(local, raw, people, app.data.staff, { signal: controller.signal, approve: async (text) => {
      if (disposed) return false;
      return await modal('AIへ送る文章の確認', h('div', {}, h('p', {}, '国内のさくらのAI Engine へ送る文章です。お名前や住所が残っていたら、送らずに戻ってください。'), h('p.k-sent', {}, text)), [{ label: '送らずに端末で整理', value: false, kind: 'ghost' }, { label: '確かめて送る', value: true, kind: 'primary' }]) === true && !disposed;
    } });
    if (disposed || controller.signal.aborted || activeReview !== controller) return;
    st.ai = { state: out.skipped ? 'local' : 'done', reason: out.reason, sent: out.sent, ms: out.ms, name: aiName() };
    if (!out.skipped) {
      st.aiEngine = out.engine;
      for (const r of fresh(out.results)) { const i = st.results.findIndex((x) => x.resident_id === r.resident_id && x.source_text === r.source_text); if (i >= 0 && !st.results[i].touched && !st.results[i].confirmed) st.results[i] = r; }
      keepDraft();
    }
    // 文字を入れている最中は、画面を作り直さない（入力が途切れるため）
    const redraw = () => { if (!disposed && st.phase !== 'recording' && body.querySelector('.review-head')) drawReview(); };
    const typing = document.activeElement;
    if (typing?.matches?.('textarea, input, select') && body.contains(typing)) typing.addEventListener('blur', () => setTimeout(redraw, 0), { once: true }); else redraw();
    guide(st.results.some((r) => Object.keys(r.flags || {}).length) ? (out.skipped ? 'handoff_review' : 'ai_differs') : 'handoff_review');
  }
  function aiNote() {
    if (!isPilot || !st.ai) return null;
    const { state, reason, sent, ms, name } = st.ai;
    return h('div.k-ai', { class: state, role: 'status' },
      state === 'reading' ? h('span.k-spin') : icon(state === 'done' ? 'sparkle' : 'info', 22),
      h('div', {}, h('b', {}, state === 'reading' ? `${aiName()}が読んでいます。先に確かめ始めても大丈夫です。` : state === 'done' ? `${name}の結果を、話した内容と照らし合わせました${ms ? `（${(ms / 1000).toFixed(0)}秒）` : ''}。` : reason || '端末の中で整理しました。'),
        sent ? h('details', {}, h('summary', {}, 'AIに送った文章（お名前は記号）'), h('p.k-sent', {}, sent)) : null));
  }
  async function runDemoAI() {
    if (st.phase !== 'ready' || !st.finalText.trim()) return;
    mount(body, h('div.card.thinking', {}, h('div.spinner'), h('p', {}, 'AIが利用者ごと・項目ごとに仕分けています…')));
    st.playing = false;
    stopAudio();
    st.reviewStart = Date.now();
    guide('handoff_thinking');
    const out = await summarize(st.finalText, app.residentsHere(), app.data.staff, { lowAsrConfidence: st.lowConf });
    if (disposed) return;
    if (out.fallback) toast(`外部AIに接続できないため端末内AIで整理しました（${out.fallback}）`, 'error');
    st.results = out.results.filter((r) => saved.get(r.resident_id) !== r.source_text).map((r) => ({ ...r, confirmed: false, items: { ...r.items }, ai_items: { ...r.items } }));
    st.unassigned = out.unassigned;
    st.aiEngine = out.engine;
    keepDraft();
    drawReview(); // 結果はすぐ出す（案内の声を待たない）
    guide('handoff_review');
  }

  function drawReview() {
    keepDraftSoon();
    const total = st.results.length;
    const done = st.results.filter((r) => r.confirmed).length;
    mount(body,
      h('div.review-head', {},
        h('h2', {}, `${total}人分に仕分けました`),
        h('p', {}, '原文と見比べ、必要な所だけ直して「確定」。黄色は確認が必要な項目です。'),
        h('div.progress', {}, h('span', { style: { width: `${total ? (done / total) * 100 : 0}%` } })),
        h('div.row-actions', {},
          h('button.btn.ghost', { onclick: () => { st.phase = 'ready'; st.results = []; st.unassigned = []; drawRecord(); } }, icon('mic', 18), isPilot ? '続きを話す' : '話し直す・続きを話す'),
          h('button.btn.primary', { onclick: saveAll, disabled: !done }, icon('check', 18), isPilot ? (done ? `${done}人分を保存する` : '確定すると保存できます') : `確定した${done}件を保存`))),
      app.can('fix') ? null : h('p.m-fix', {}, h('span.pill.warn', {}, '確定待ちになります'), 'いまの役割では、保存した内容は「確定待ち」になります。確定担当の職員が確かめます。'),
      aiNote(),
      st.unassigned.length ? unassignedCard() : null,
      st.results.map((r, idx) => residentCard(r, idx)),
      total ? h('div.review-foot', {}, h('p', {}, done < total ? `あと${total - done}人分の確定が残っています。` : '全員分を確定しました。'), saveButton(done)) : null);
  }
  const saveButton = (done) => h('button.btn.primary.big', { type: 'button', onclick: saveAll, disabled: !done }, icon('check', 22), done ? `確定した${done}件を保存` : '確定すると保存できます');
  // 重要の印：決まりで自動に付け、職員の☆を優先する。r.stars = { 区分: true/false }（押した時だけ入る）
  const autoStar = (r, key) => importantReason(r.items[key], ruleOf(app.data.notes, app.session.site_id));
  const starred = (r, key) => r.stars?.[key] ?? !!autoStar(r, key);

  function unassignedCard() {
    return h('div.card.warn-card', {},
      h('h3', {}, icon('info', 18), '誰の話か分からない部分'),
      st.unassigned.map((t, i) => h('div.unassigned', {},
        h('p', {}, `「${t}」`),
        h('select', { onchange: (e) => {
          if (!e.target.value) return;
          const rid = e.target.value;
          const ex = st.results.find((r) => r.resident_id === rid);
          if (ex) { ex.confirmed = false; ex.items.not_applicable = [ex.items.not_applicable, t].filter(Boolean).join('／'); }
          else st.results.push({ resident_id: rid, source_text: t, items: { not_applicable: t }, flags: { not_applicable: ['手動で割り当て'] }, confirmed: false });
          st.unassigned.splice(i, 1);
          drawReview();
        } }, h('option', { value: '' }, '利用者を選択（未割当の文章は保存されません）'), app.residentsHere().map((x) => h('option', { value: x.resident_id }, x.display_name))))));
  }

  function residentCard(r, idx) {
    const res = app.resident(r.resident_id);
    const flagged = Object.keys(r.flags || {});
    const present = CATEGORIES.filter((c) => r.items[c.key] != null);
    const addable = CATEGORIES.filter((c) => r.items[c.key] == null);
    return h('article.card.res-card', { class: r.confirmed ? 'done' : flagged.length ? 'warn' : '' },
      h('header', {},
        face(res, 48),
        h('div', {}, h('h3', {}, res?.display_name || r.resident_id), h('small', {}, `${res?.care_level || ''}・${r.engine === 'local-rules' ? (isPilot ? '端末内で整理' : '端末内AI') : r.engine}`)),
        r.confirmed ? h('span.pill.ok', {}, icon('check', 14), '確定') : flagged.length ? h('span.pill.warn', {}, `要確認 ${flagged.length}`) : h('span.pill', {}, '確認待ち')),
      h('details.src', { open: isPilot }, h('summary', {}, isPilot ? '話した内容' : '原文（音声認識の結果）'), h('p', {}, r.source_text || '—')),
      h('div.edit-items', {}, present.map((c) => h('label.edit-item', { class: [r.flags?.[c.key] ? 'warn' : '', starred(r, c.key) ? 'important' : ''].filter(Boolean).join(' ') },
        h('span', {}, icon(c.icon, 16), c.label, starred(r, c.key) ? h('em.imp', {}, `重要${autoStar(r, c.key) ? `：${autoStar(r, c.key)}` : ''}`) : null, r.flags?.[c.key] ? h('em', {}, r.flags[c.key].join('／')) : null),
        starButton(starred(r, c.key), c.label.replace(/^[①-⑧]/, ''), (on) => { r.stars = { ...r.stars, [c.key]: on }; keepDraftSoon(); drawReview(); }),
        h('textarea', { rows: 2, value: r.items[c.key], disabled: r.confirmed, oninput: (e) => { r.touched = true; r.items[c.key] = e.target.value; keepDraftSoon(); } }),
        r.confirmed ? null : h('button.icon-btn', { type: 'button', 'aria-label': `${c.label}を削除`, onclick: () => { r.touched = true; delete r.items[c.key]; delete r.flags?.[c.key]; drawReview(); } }, icon('x', 16))))),
      r.confirmed ? null : h('div.add-item', {},
        h('select', { 'aria-label': '項目を追加', onchange: (e) => { if (e.target.value) { r.touched = true; r.items[e.target.value] = ''; drawReview(); } } }, h('option', { value: '' }, '＋ 項目を追加'), addable.map((c) => h('option', { value: c.key }, c.label)))),
      h('div.row-actions', {},
        h('button.btn.ghost', { onclick: () => readBack(r) }, icon('speaker', 18), '読み上げて確認'),
        r.confirmed
          ? h('button.btn.ghost', { onclick: () => { r.confirmed = false; drawReview(); } }, icon('edit', 18), '直す')
          : h('button.btn.primary', { onclick: () => { Object.keys(r.items).forEach((k) => { if (!String(r.items[k]).trim()) delete r.items[k]; }); if (!Object.keys(r.items).length) { toast('確定する内容がありません。項目を入力してください。', 'error'); drawReview(); return; } r.confirmed = true; r.flags = {}; drawReview(); } }, icon('check', 18), '確定')));
  }

  function readBack(r) {
    const res = app.resident(r.resident_id);
    const text = `${String(res.speech_name || res.display_name).split(/\s+/)[0]}さん。` + CATEGORIES.filter((c) => r.items[c.key]).map((c) => `${c.short}、${r.items[c.key]}`).join('。');
    speak(text);
  }

  async function saveAll() {
    const now = new Date().toISOString();
    const inputSeconds = Math.round(st.elapsed + (Date.now() - st.reviewStart) / 1000);
    const confirmed = st.results.filter((r) => r.confirmed);
    if (disposed || saving || !confirmed.length) return;
    if (confirmed.length === st.results.length && st.unassigned.length) {
      const ok = await modal('未割当の文章があります',
        h('div', {}, h('p', {}, '次の文章は申し送りに保存されません。必要な場合は戻って利用者を選んでください。'),
          st.unassigned.map(t => h('p', {}, `「${t}」`))),
        [{ label: '戻って割り当てる', value: false }, { label: '未割当を除いて保存', value: true, kind: 'primary' }]);
      if (!ok || disposed || !body.isConnected || saving) return;
    }
    saving = true;
    body.inert = true;
    stopAudio();
    const staffId = app.session.staff_id;
    const audioId = st.savedAudioId || (st.parts.length ? uid('AUD') : null);
    const audio = audioId && !st.savedAudioId ? { id: audioId, parts: st.parts, seconds: st.audioSec, staff_id: staffId, at: now, demo: st.engine === 'demo' } : null;
    const recs = confirmed.map((r) => {
      const summary = CATEGORIES.filter((c) => r.items[c.key]).map((c) => `${c.short}：${r.items[c.key]}`).join('\n');
      return {
        id: uid('HO'), type: 'handover', site_id: app.session.site_id, resident_id: r.resident_id, staff_id: app.session.staff_id, recorded_at: now,
        source_text: r.source_text, ai_summary: r.ai_summary || summary, confirmed_text: summary, items: r.items, ai_items: r.ai_items || {}, flags: {}, playbacks: [], answers: [],
        input_seconds: Math.round(inputSeconds / Math.max(1, confirmed.length)), status: 'confirmed', engine: st.aiEngine, stt: st.engine,
        edited: r.ai_summary !== summary, demo: st.engine === 'demo', audio_id: audioId, audio_seconds: audioId ? st.audioSec : 0,
      };
    });
    try {
      await saveHandoffs(recs, audio, inputSeconds, staffId);
      // 自動の印と、職員の判断の両方を残す（決まりの見直しと、今後の学習に使える）
      const marks = recs.flatMap((rec, i) => Object.keys(rec.items).filter((k) => autoStar(rec, k) || confirmed[i].stars?.[k] !== undefined).map((k) => markNote(rec, k, starred({ ...confirmed[i], items: rec.items }, k), autoStar(rec, k))));
      await saveNotes(marks).catch(() => toast('申し送りは保存しました。重要の印だけ保存できなかったため、受け取り画面で付け直してください。', 'error'));
      st.savedAudioId = audioId;
    } catch {
      toast('保存できませんでした。端末の空き容量を確認してもう一度お試しください。', 'error');
      return;
    } finally { saving = false; body.inert = false; }
    confirmed.forEach((r) => saved.set(r.resident_id, r.source_text));
    st.results = st.results.filter(r => !r.confirmed);
    tourDone('handoff');
    const done = !st.results.length;
    if (done) { reset(); await dropDraft(); } else keepDraft();
    await app.refresh().catch(() => toast('保存済みです。画面を再読み込みしてください。', 'error'));
    toast(`${recs.length}人分の申し送りを保存しました`);
    if (disposed) return;
    guide(isPilot ? 'pilot_handoff_saved' : 'handoff_saved');
    if (done) {
      mount(body, h('div.card.saved', {},
        h('div.saved-ill', { html: ILLUST.receive }),
        h('h2', {}, '保存しました'),
        h('p', {}, `入力にかかった時間：${fmt.sec(inputSeconds)}（記録時間は管理DBのKPIに自動で残ります）`),
        h('div.row-actions', {}, h('a.btn.ghost', { href: '#/home' }, 'ホームへ'), h('a.btn.primary', { href: '#/phone/receive' }, icon('ear', 18), '受け取り画面を見る'))));
    } else drawReview();
  }

  drawRecord();
  // 前回の書きかけがあれば自動で開く。先に入力を始めていた時は、入力中の内容を優先する。
  loadDraft('handoff', session).then((d) => {
    if (!d || disposed || st.finalText || st.parts.length || st.phase !== 'ready' || starting || demoTask) return;
    if (!d.finalText?.trim() && !d.parts.length && !d.results?.length) return;
    Object.assign(st, { finalText: d.finalText || '', elapsed: d.elapsed || 0, audioSec: d.audioSec || 0, engine: d.engine || '', savedAudioId: d.savedAudioId, parts: d.parts,
      results: d.results || [], unassigned: d.unassigned || [], aiEngine: d.aiEngine, restoredAt: d.at, reviewStart: Date.now() });
    (d.saved || []).forEach(([k, v]) => saved.set(k, v));
    if (st.results.length) { toast('前回の確認の続きを開きました'); drawReview(); } else drawRecord();
    guide('draft_found');
  }).catch(() => {});
  const pauseRecording = () => {
    if (demoTask) stopDemo();
    else if (st.phase === 'recording' && !starting && !stopping) stopRec();
  };
  const hidden = () => { if (document.hidden) pauseRecording(); };
  document.addEventListener('visibilitychange', hidden);
  window.addEventListener('pagehide', pauseRecording);
  guide('handoff_intro');
  return () => { document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', pauseRecording); disposed = true; activeReview?.abort(); clearInterval(tick); awake?.();
    if (rec && !demoTask) {
      // 録音中に画面を離れた時も、ここまでの声を下書きに残す
      const current = rec;
      rec = null;
      current.stop().then((r) => { if (r.blob.size > 1000) { st.parts.push(r.blob); st.audioSec += r.seconds; } keepDraft(true); }).catch(() => keepDraft());
    } else if (autosave) keepDraft();
    demoTask?.abort(); if (listener?.abort) listener.abort(); else listener?.stop(); mic?.stop(); rec?.stop(); stopSpeaking(); stopAudio(); stopGuide(); };
}
