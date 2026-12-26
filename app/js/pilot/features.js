// 実証モードで、中継サーバーから届いた「今つながっている機能」。ログインするまでは何もつながっていない扱い。
export const features = { trial: false, drive: '', llm: { mode: 'off', confirm: true, model: '' }, stt: 'manual' };
export function setFeatures(f) { Object.assign(features, { trial: false, drive: '', llm: { mode: 'off', confirm: true, model: '' }, stt: 'manual' }, f || {}); }
