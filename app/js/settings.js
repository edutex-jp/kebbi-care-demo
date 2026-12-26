// 端末ごとの設定。秘密情報（APIキー）はここに置かない：キーはゲートウェイ（サーバー側）の環境変数だけに置く。
import { isDemo, isPilot } from './mode.js';
import { features } from './pilot/features.js';
// 2つのモードで設定を共有しない
const KEY = isPilot ? 'kcp.settings.v1' : 'kcm.settings.v1';

export const DEFAULTS = {
  gatewayUrl: '', // 例: https://gateway.example.jp  空ならすべて端末内で動作
  stt: isDemo ? 'browser' : 'manual', // browser | gateway | manual
  tts: 'browser', // browser | gateway（エーアイ AITalk）
  summarizer: 'local', // local | gateway（医療LLM）
  rppg: 'local', // local | gateway（Qbit rPPG解析API）
  face: 'off', // off | gateway
  fontScale: 1,
  avatarVoiceRate: 0.88,
  kebbiRate: 1, // 1 | 0.85
  rppgSeconds: 20,
  voiceGuide: true, // 画面ごとの音声案内
  plan: 'premium', // lite | standard | premium（画面に出す機能の範囲。既定はすべて）
  silenceSec: 3, // 健康チェックで、話し終わってから次へ進むまで待つ秒数（2・3・5）
  strictLocal: !isDemo, // true: ブラウザの音声認識など、提供元のサーバーを使う機能を止める
};

// デモモードは、これまでの体験版と同じ設定で動く（端末の音声認識・ゲートウェイの試験を選べる）。
// 実証モードでは、声・AIの送り先を画面から選べない。管理者がサーバーで決めたものだけを使う。
const localMedia = { stt: 'manual', tts: 'browser', strictLocal: true, face: 'off', rppg: 'local' };
const forced = () => {
  if (isDemo) return {};
  if (!isPilot) return localMedia;
  return { ...localMedia, gatewayUrl: '', stt: features.stt, strictLocal: features.stt !== 'browser', summarizer: features.llm.mode === 'off' ? 'local' : 'gateway' };
};
export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}'), ...forced() };
  } catch {
    return { ...DEFAULTS, ...forced() };
  }
}

export function saveSettings(s) {
  const clean = { ...Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, s[k] ?? DEFAULTS[k]])), ...forced() };
  try { localStorage.setItem(KEY, JSON.stringify(clean)); } catch { /* 保存できない環境ではメモリのみ */ }
  return clean;
}

// 試験用ゲートウェイの利用トークンは、メモリの中だけに置く（画面を閉じると消える）。
try { sessionStorage.removeItem('kcm.gwtoken'); } catch { /* storage unavailable */ }
let access='';
export const gatewayToken={get:()=>access,set:value=>{access=typeof value==='string'?value:'';}};
