import { h, mount, icon } from './dom.js';
import { uid, saveCheck } from '../store.js';
import { jstStamp } from '../core/csv.js';
import { resultGrid } from './vital-panel.js';
import { parseLifeScan, LIFE_SCAN_MAX_BYTES } from '../core/life-scan.js';
import { openCamera, closeCamera, captureSignal, analyze } from '../adapters/vitals.js';
import { stop as stopGuide } from '../adapters/concierge.js';

const button = (label, onclick, primary = false, symbol) =>
  h('button.btn.big', { type: 'button', class: primary ? 'primary' : 'ghost', onclick }, symbol ? icon(symbol) : null, label);
const caution = () => h('p.muted', {}, '参考値です。診断には使えません。気になる時は職員にお知らせください。');
const demoNote = () => h('p.note', {}, '15秒の測定体験で推定するのは脈拍だけです。血圧・SpO₂・乳酸値は架空の表示例で、保存されません。');
const cameraError = e => ({
  NotAllowedError: 'カメラが許可されていません。ブラウザのサイト設定でカメラを許可してから、もう一度お試しください。',
  NotFoundError: 'カメラが見つかりません。カメラのある端末でお試しください。',
  NotReadableError: 'ほかのアプリで使っているカメラを閉じてください。',
})[e.name] || (e.name === 'Error' ? e.message : 'カメラを起動できません。設定を確認してください。');

export function vitalCheck({ stage, res, staffId, settings, speak, setBubble, finish, lifetime, refresh }) {
  let attempt;
  const seconds = Math.min(60, Math.max(20, Number(settings.rppgSeconds) || 20));
  const external = settings.rppg === 'gateway';
  const who = res.display_name + 'さん（' + res.resident_id + '）';
  let record, summary;
  let saving = false;
  let previewTimer;
  const active = () => !lifetime.aborted && stage.isConnected;
  function cancel() {
    clearTimeout(previewTimer);
    attempt?.abort();
    attempt = null;
    stopGuide();
  }
  function interrupted() {
    if (attempt && active()) {
      cancel();
      failure('画面を離れたため測定を中断しました。結果は保存していません。');
    }
  }
  const visibility = () => { if (document.hidden) interrupted(); };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', interrupted);
  lifetime.addEventListener('abort', () => {
    cancel();
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', interrupted);
  }, { once: true });

  function show(...nodes) {
    mount(stage, ...nodes);
    window.scrollTo(0, 0);
  }
  const back = () => button('測定方法に戻る', offer);
  function offer() {
    cancel();
    setBubble('枠に顔を合わせると、カメラで脈拍を推定できます。');
    show(h('div.card.rppg-offer', {},
      h('p.q-theme', {}, who), h('h2', {}, 'バイタルチェック'),
      h('h3', {}, icon('pulse'), 'カメラで脈拍を推定（約' + seconds + '秒）'),
      h('p', {}, '顔を明るく照らし、端末を固定してください。顔の映像は保存・送信しません。顔の自動検出はありません。必ずご本人の顔を枠に合わせてください。'),
      h('p.muted', {}, external ? '外部解析を選ぶと、色の変化と経過時間を設定済みのゲートウェイに送ります。' : 'この端末の中で解析します。'),
      demoNote(), caution(),
      h('div.vital-actions', {},
        button('測定体験（デモ）', () => measure('local', true), true, 'pulse'),
        button('カメラを開く', () => measure('local'), false, 'camera'),
        external ? button('外部解析で測る', () => measure('gateway')) : null,
        button('Life Scan の結果を取り込む', importFile, false, 'upload'),
        button(record ? '測らずに終了' : '名前の画面に戻る', () => finish(false)))),
      summary);
  }
  function failure(message) {
    setBubble('測定結果は保存していません。');
    show(h('div.card.rppg-result', {}, h('h2', {}, '測定を完了できませんでした'),
      h('p', { role: 'alert' }, message), h('div.vital-actions', {}, button('測り直す', offer, true), button('終了する', () => finish(false)))));
  }
  async function measure(engine, practice = false) {
    const duration = practice ? 15 : seconds;
    cancel();
    attempt = new AbortController();
    const { signal } = attempt;
    const video = h('video.rppg-video', { playsinline: true, muted: true, 'aria-label': '位置合わせ用カメラ' });
    const status = h('b.rppg-count', {}, 'カメラを準備中…');
    const info = h('p', {}, 'カメラの使用を許可してください。');
    const progress = h('progress', { max: duration, value: 0, 'aria-label': '測定の進み具合' });
    const start = button(practice ? '顔スキャンを始める' : '測定を始める', capture, true, 'play');
    start.disabled = true;
    setBubble('枠の中に顔全体を合わせてください。');
    show(h('div.card.rppg-card', {}, h('p.q-theme', {}, who),
      practice ? h('h2', {}, 'バイタル測定体験（デモ）') : null,
      h('div.rppg-frame', {}, video, h('div.rppg-oval')),
      h('div.rppg-meta', { 'aria-live': 'off' }, status, progress, info),
      practice ? demoNote() : null, h('div.vital-actions', {}, start, button('測定を中止', offer))));
    try {
      await openCamera(video, signal);
      if (signal.aborted) return;
      previewTimer = setTimeout(() => {
        if (!signal.aborted) { cancel(); failure('しばらく操作がなかったため、カメラを閉じました。'); }
      }, 90000);
      start.disabled = false;
      status.textContent = '顔を枠に合わせてください';
      info.textContent = '準備ができたら、測定を始めてください。';
    } catch (e) {
      if (!signal.aborted) { cancel(); failure(cameraError(e)); }
    }

    async function capture() {
      if (start.disabled || signal.aborted) return;
      clearTimeout(previewTimer);
      start.disabled = true;
      start.hidden = true;
      status.textContent = 'まもなく測定します';
      info.textContent = 'お話しせず、画面を見てください。';
      // 音声合成とカメラが競合する端末があるため測定中は画面案内だけにする。
      setBubble('顔と端末を動かさず、そのままお待ちください。');
      try {
        const samples = await captureSignal(video, duration, (t, points) => {
          const g = points.at(-1).g;
          const left = Math.ceil(Math.max(0, duration - t));
          const label = 'あと ' + left + ' 秒';
          if (status.textContent !== label) status.textContent = label;
          progress.value = t;
          if (points.length % 10 === 1) {
            info.textContent = g < 25 ? '少し明るくしてください。' : g > 235 ? '光が強すぎます。' : '顔を動かさず、画面を見てください。';
          }
        }, signal);
        closeCamera(video);
        if (signal.aborted) return;
        status.textContent = '解析中…';
        video.parentElement.hidden = true;
        info.textContent = '';
        const result = await analyze(samples, { engine, signal });
        if (signal.aborted) return;
        attempt = null;
        if (!result.bpm) {
          failure(result.message || '十分な信号が得られませんでした。');
          return speak('rppg_fail');
        }
        const v = { measured_at: new Date().toISOString(), pulse_bpm: result.bpm, quality: result.quality, level: result.level, engine: result.engine };
        preview(v, result.fallback, false, practice);
        speak('rppg_done');
      } catch (e) {
        if (!signal.aborted) { cancel(); failure(cameraError(e)); }
      } finally { closeCamera(video); }
    }
  }

  function importFile() {
    cancel();
    setBubble('職員の方が、対象者と測定日時を確認してください。');
    const output = h('div.scan-options', { 'aria-live': 'polite' });
    let readId = 0;
    function choose(rows, demo = false) {
      const select = h('select', { 'aria-label': '取り込む測定日時', onchange: () => { next.disabled = !select.value; } },
        h('option', { value: '' }, '日時を選んでください'),
        rows.map((v, i) => h('option', { value: String(i) }, jstStamp(v.measured_at).slice(0, 16) + '　' + v.pulse_bpm + ' 回/分')));
      const next = button('選んだ結果を確認', () => preview(rows[Number(select.value)], false, demo), true);
      next.disabled = true;
      mount(output, demo ? h('b', {}, '架空のサンプル・保存なし') : null,
        h('p', {}, rows.length + '件のうち1件を選んでください（日本時間）。'), select, next);
    }
    function sample() {
      ++readId;
      input.value = '';
      setBubble('架空のデータです。日時を選んで、結果を見てみましょう。');
      choose(parseLifeScan('データ取得日, 乳酸値, 心拍数, 血圧, 血中酸素飽和度\n202612170900, 1.20, 72, 123/78, 98\n202612170901, 1.10, 68, 122/73, 98'), true);
      output.scrollIntoView({ block: 'nearest' });
    }
    const input = h('input.scan-input', { type: 'file', accept: '.txt,.csv,text/plain,text/csv', 'aria-label': 'Life Scan 測定ファイル',
      onchange: async () => {
        const id = ++readId;
        setBubble('職員の方が、対象者と測定日時を確認してください。');
        const file = input.files?.[0];
        mount(output);
        if (!file) return;
        try {
          if (file.size > LIFE_SCAN_MAX_BYTES) throw new Error('1 MB以下の測定ファイルを選んでください。');
          const rows = parseLifeScan(await file.text());
          if (id !== readId || !input.isConnected) return;
          choose(rows);
        } catch (e) { if (id === readId) mount(output, h('p.err', { role: 'alert' }, e.message)); }
      } });
    show(h('div.card.rppg-offer', {}, h('p.q-theme', {}, who), h('h2', {}, 'Life Scan EZ から取り込む'),
      h('p', {}, 'Android版で出力した「life_scan_日付.txt」を選んでください。iPhoneでは「ファイル」に保存したものを選べます。'),
      h('p.muted', {}, 'ファイルはこの端末内で読み取ります。検証には架空データを使い、APK・ZIPやログイン情報は選ばないでください。'),
      h('div.vital-actions', {}, button('架空のサンプルで試す', sample, false, 'play')),
      input, output, back()));
  }

  function preview(v, fallback, demo = false, practice = false) {
    if (demo) setBubble('サンプルの表示例です。この結果は記録に残りません。');
    const scan = v.engine === 'life-scan-ez';
    const source = scan ? 'Life Scan EZ（外部測定）' : v.engine === 'local-pos' ? '端末内 rPPG' : v.engine === 'qbit' ? '外部 rPPG' : 'ゲートウェイ（POS法）';
    const error = h('p.err', { role: 'alert' });
    const save = button(practice ? '推定脈拍だけを保存' : 'この結果を保存', commit, true, 'check');
    const confirm = h('input', { type: 'checkbox', onchange: e => { save.disabled = !e.target.checked; } });
    if (scan) save.disabled = true;
    const actions = demo
      ? h('div.vital-actions', {}, button('取込画面に戻る', importFile, true), back(), button('終了する', () => finish(false)))
      : h('div.vital-actions', {}, save, scan ? button('ファイルを選び直す', importFile) : practice ? button('もう一度体験する', () => measure('local', true)) : button('測り直す', offer), button('保存せず終了', () => finish(false)));
    show(h('div.card.rppg-result', {},
      h('p.q-theme', {}, demo ? '架空のサンプル・保存なし' : who), h('h2', {}, demo ? 'バイタルの表示例' : scan ? 'バイタルの取込確認' : 'バイタル結果（参考値）'),
      h('p', {}, jstStamp(v.measured_at).slice(0, 16) + '（日本時間）'),
      h('p', {}, demo ? 'Life Scan EZ（架空の取込例）' : source, scan ? '' : '　信号品質 ' + v.level),
      resultGrid(v, practice),
      fallback ? h('p', {}, '外部サービスに接続できなかったため、端末内で解析しました。') : null,
      scan ? null : h('p.muted', {}, '信号品質は色の変化の安定度を示します。測定精度は未検証です。'),
      practice ? h('p.practice-examples', {}, '血圧・SpO₂・乳酸値は表示例です（架空・保存なし）。') : null,
      caution(), scan && !demo ? h('label.scan-confirm', {}, confirm, 'ファイルに利用者名は含まれません。対象者と測定日時が一致することを確認しました。') : null,
      error, actions));

    async function commit() {
      if (demo || !active() || saving || (scan && !confirm.checked)) return;
      saving = true;
      stopGuide();
      for (const b of actions.children) b.disabled = true;
      confirm.disabled = true;
      const id = scan ? ['LS', res.site_id, res.resident_id, v.measured_at].join(':') : uid('VT');
      const vital = { ...v, id, resident_id: res.resident_id, site_id: res.site_id, health_record_id: record?.id };
      const health_result = (scan ? '心拍数 ' : '推定脈拍 ') + v.pulse_bpm + '/分（参考値・' + source + '） ' + jstStamp(v.measured_at).slice(0, 16);
      try {
        await saveCheck({ vital, record: record && { ...record, health_result }, staffId, signal: lifetime });
      } catch (e) {
        error.textContent = e.name === 'ConstraintError' ? 'この利用者の同じ測定日時の結果は既に保存されています。' : '保存できませんでした。端末の空き容量を確認してください。';
        for (const b of actions.children) b.disabled = false;
        confirm.disabled = false;
        saving = false;
        return;
      }
      if (!active()) return;
      await refresh().catch(() => {});
      if (active()) finish(true);
    }
  }
  return (healthRecord, answers) => {
    record = healthRecord;
    summary = answers;
    offer();
  };
}
