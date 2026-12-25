// 端末ごとの設定。秘密情報（APIキー）はここに置かない：キーはゲートウェイ（サーバー側）の環境変数だけに置く。
const KEY = 'kcm.settings.v1';

export const DEFAULTS = {
  gatewayUrl: '', // 例: https://gateway.example.jp  空ならすべて端末内で動作
  stt: 'manual', // browser | gateway | manual
  tts: 'browser', // browser | gateway（エーアイ AITalk）
  summarizer: 'local', // local | gateway（医療LLM）
  rppg: 'local', // local | gateway（Qbit rPPG解析API）
  face: 'off', // off | gateway
  fontScale: 1,
  avatarVoiceRate: 0.88,
  kebbiRate: 1, // 1 | 0.85
  rppgSeconds: 20,
  voiceGuide: false, // 画面ごとの音声案内
  plan: 'premium', // lite | standard | premium（画面に出す機能の範囲。既定はすべて）
  strictLocal: true, // true: ブラウザの音声認識など、提供元のサーバーを使う機能を止める
};

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}'),gatewayUrl:'',stt:'manual',tts:'browser',summarizer:'local',face:'off',rppg:'local',strictLocal:true };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(s) {
  const clean = Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, s[k] ?? DEFAULTS[k]]));
  try { localStorage.setItem(KEY, JSON.stringify(clean)); } catch { /* 保存できない環境ではメモリのみ */ }
  return {...clean,gatewayUrl:'',stt:'manual',tts:'browser',summarizer:'local',face:'off',rppg:'local',strictLocal:true};
}

// ゲートウェイの利用トークンはタブを閉じると消える sessionStorage に置く。
export const gatewayToken = {
  get: () => { try { return sessionStorage.getItem('kcm.gwtoken') || ''; } catch { return ''; } },
  set: (v) => { try { v ? sessionStorage.setItem('kcm.gwtoken', v) : sessionStorage.removeItem('kcm.gwtoken'); } catch { /* noop */ } },
};
