import { speak } from './speech.js';
import { beginOutput, playClip, stopOutput } from './output.js';
import { loadSettings } from '../settings.js';
import { guideRate, cueSpokenText } from './voice-profile.js';
import { isPilot } from '../mode.js';
import { familyCue } from '../pilot/families.js';
import { app } from '../app.js';
export { unlockAudio } from './output.js';
// 実証モードの名簿は施設ごとに違うため、番号ではなく名字の音声で呼ぶ
const personOf = (key) => { const id = /^(?:name|hello)_(.+)$/.exec(key)?.[1]; return id && (app.data.residents.find((r) => r.resident_id === id) || app.data.staff.find((s) => s.staff_id === id)); };
const cueOf = (key) => { if (!isPilot || !/^(?:name|hello)_/.test(key)) return key; return familyCue(personOf(key)); };
export const stop = stopOutput;

let cues, loading, mouth;
function loadCues() {
  if (cues) return Promise.resolve(cues);
  if (!loading) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4500);
    loading = fetch('assets/voice/cues-e0a483e1.json', { signal: ctrl.signal })
      .then(r => {
        if (!r.ok) throw new Error('案内を取得できません');
        return r.json();
      }).then(data => {
        mouth = data.mouth;
        return (cues = data.cues);
      }).catch(() => ({})).finally(() => { clearTimeout(timer); loading = null; });
  }
  return loading;
}

export const cueText = key => cues?.[key] || '';
export async function textOf(keys) {
  const map = await loadCues();
  return [keys].flat().map(k => typeof k === 'object' ? k.text :
    (isPilot && String(k).startsWith('name_') ? `${String(personOf(k)?.display_name || '').split(/\s+/)[0]}さん` : map[k] || '') + (String(k).startsWith('name_') ? '、' : '')).join('');
}

export async function say(keys, cb = {}) {
  const signal = beginOutput();
  const rate = guideRate(loadSettings().kebbiRate);
  const pending = loadCues();
  let success = true;
  let blocked = false;
  const output = { onMouth: cb.onMouth, onStart: cb.onStart, onBlocked: () => { blocked = true; } };
  for (const asked of [keys].flat()) {
    if (signal.aborted) return false;
    const k = typeof asked === 'string' ? cueOf(asked) : asked;
    if (k?.text) {
      if (!await speak(k.text, output, { signal })) success = false;
      continue;
    }
    if (typeof k !== 'string' || !/^[a-zA-Z0-9_]+$/.test(k)) continue;
    // 音声ファイルは台本の読み込みを待たずに再生。口の開きは50ミリ秒ごとの音量に合わせる。
    const ok = await playClip('assets/voice/announcer-kebbi/' + k + '.mp3', signal,
      { ...output, rate, levelAt: t => Number(mouth?.[k]?.[Math.floor(t * 20)] || 0) / 9 });
    // 画面に触れる前で再生を止められた時は、別の声（端末の合成音声）に切り替えず静かに終わる。
    if (blocked) return false;
    if (!ok && !signal.aborted) {
      const text = (await pending)[k];
      if (signal.aborted) return false;
      if (!text || !await speak(cueSpokenText(k, text), output, { signal, rate })) success = false;
    }
  }
  if (signal.aborted) return false;
  cb.onEnd?.();
  return success;
}

export function guide(keys, cb) {
  return loadSettings().voiceGuide ? say(keys, cb) : Promise.resolve(true);
}
