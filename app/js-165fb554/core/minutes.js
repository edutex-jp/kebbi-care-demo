// 話し合いの文章を、決まった言葉で分けて下書きにする（AIは使わない）。直すのは人。
const RULES = [
  ['decision', /(?:決ま(?:り|った)|決定|こととする|ことにする|ことにします|していきます|していく(?:こと)?|進めます|始めます|やめます|担当(?:は|を)|までに|次回)/],
  ['safety', /(?:転倒|事故|ヒヤリ|けが|誤薬|誤嚥|安全|見守り|離設|皮膚|感染|虐待|身体拘束|利用者さん?の(?:様子|安全))/],
  ['device', /(?:機器|アプリ|端末|タブレット|スマホ|マイク|カメラ|インカム|センサー|Kebbi|ケビー|充電|故障|点検|Wi-?Fi|電波)/i],
  ['training', /(?:研修|勉強会|教育|使い方|練習|マニュアル|手順書|新人|個人情報)/],
  ['burden', /(?:残業|休憩|負担|人手|忙し|時間が(?:ない|かか|足り)|疲れ|腰|夜勤|分担|書類|二重|手書き|記録に)/],
];
export const sentences = (text) => String(text || '').normalize('NFKC').split(/(?<=[。！？\n])/).map((s) => s.replace(/[。\n]+$/, '').trim()).filter(Boolean);
/** 会議の文章を { safety, burden, device, training, decision, other } に分ける。 */
export function splitMinutes(text) {
  const out = { safety: [], burden: [], device: [], training: [], decision: [], other: [] };
  for (const s of sentences(text)) (out[(RULES.find(([, re]) => re.test(s)) || ['other'])[0]]).push(s);
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.map((x) => `・${x}`).join('\n')]));
}
export const THEMES = [
  ['record', '記録・書類', /記録|書類|入力|手書き|二重|パソコン|転記/], ['handover', '申し送り・連絡', /申し?送|連絡|伝わ|共有|引き継/], ['bath', '入浴', /入浴|お?風呂|浴/], ['meal', '食事', /食事|配膳|食介|口腔|とろみ/],
  ['toilet', '排泄', /排泄|トイレ|オムツ|おむつ|パッド/], ['move', '移乗・腰の負担', /移乗|移動|腰|リフト|車いす|車椅子/], ['night', '夜勤・人手', /夜勤|人手|シフト|残業|休憩|人が足り/], ['safe', '安全・ヒヤリ', /転倒|ヒヤリ|事故|安全|離設|誤薬/], ['tool', '物品・機器', /物品|備品|機器|端末|充電|マイク|壊れ|足りない/], ['other', 'そのほか', /./],
];
export const themeOf = (text) => THEMES.find(([, , re]) => re.test(String(text || ''))) || THEMES.at(-1);
export const STAGES = [['issue', '課題を決める'], ['talk', '話し合う'], ['plan', '計画を立てる'], ['do', 'やってみる'], ['review', '結果をまとめる'], ['closed', '終わったテーマ']];
export const stageName = (id) => (STAGES.find(([k]) => k === id) || STAGES[0])[1];
