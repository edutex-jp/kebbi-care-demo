// 健康アンケート21問（Kebbi PoCと同じ設問ID）と出題ルール。
// 毎回4問：D1は固定、残り3問は「日々（D2〜D8）」「認知（C1〜C6）」「月次（M1〜M7）」から各1問を順番に。
import { cognitiveScore, needsFollow } from './answers.js';
export const QUESTIONS = [
  { id: 'D1', group: 'D', theme: '主観的な体調', text: '{name}、今日の体の調子は、いつもと比べてどうですか？', summary: '体調の自己評価、具体的な訴え' },
  { id: 'D2', group: 'D', theme: '睡眠', text: '昨日の夜は、よく眠れましたか？夜中に目が覚めましたか？', summary: '眠れた／眠れない、中途覚醒の有無' },
  { id: 'D3', group: 'D', theme: '食欲・食事', text: 'ごはんは、おいしく食べられていますか？今朝は何を食べましたか？', summary: '食欲の有無、食事内容' },
  { id: 'D4', group: 'D', theme: '痛み', text: '体で、痛いところや、つらいところはありますか？', summary: '痛みの有無・部位・新しい痛みか' },
  { id: 'D5', group: 'D', theme: '排泄', text: 'お通じやおしっこで、いつもと違うことはありますか？', summary: '便秘・下痢・頻尿などの訴え' },
  { id: 'D6', group: 'D', theme: 'ふらつき・息切れ', text: '歩くときに、ふらついたり、息が切れたりしますか？', summary: 'ふらつき・息切れ・転びそうになった体験' },
  { id: 'D7', group: 'D', theme: '水分', text: '今日は、お茶やお水を飲みましたか？どのくらい飲みましたか？', summary: '水分摂取の有無と量の目安' },
  { id: 'D8', group: 'D', theme: 'かぜ症状', text: 'せき、のどの痛み、熱っぽさなど、かぜのような症状はありますか？', summary: 'せき・のど・発熱感の有無' },
  { id: 'C1', group: 'C', theme: '記憶（遅延再生）', text: 'さっきの3つの言葉、覚えていますか？', begin: 'これから3つの言葉を言います。「さくら・ねこ・電車」。最後にもう一度聞くので、覚えておいてくださいね。', summary: '正答数', expect: ['さくら', 'ねこ', '電車'] },
  { id: 'C2', group: 'C', theme: '見当識', text: '今日は何月何日、何曜日でしょう？', summary: '月・日・曜日それぞれの正誤' },
  { id: 'C3', group: 'C', theme: '言葉あつめ（流暢性）', text: '30秒で、動物の名前をできるだけたくさん言ってください。よーい、スタート！', summary: '言えた個数、重複の有無', seconds: 30 },
  { id: 'C4', group: 'C', theme: 'お買い物計算', text: '100円持ってお買い物。60円のアメを買うと、おつりはいくら？そこから20円のガムを買うと、残りはいくら？', summary: '1問目・2問目の正誤', expect: ['40', '20'] },
  { id: 'C5', group: 'C', theme: 'さかさ数字（注意）', text: 'これから言う数字を、反対から言ってください。「3・8・2」', summary: '正誤', expect: ['283', '2 8 3', '2・8・3'] },
  { id: 'C6', group: 'C', theme: 'なかまはずれクイズ（思考）', text: 'りんご、みかん、にんじん、ぶどう。この中で仲間はずれはどれでしょう？どうしてですか？', summary: '正誤、理由を説明できたか', expect: ['にんじん'] },
  { id: 'M1', group: 'M', theme: '気分の落ち込み', text: 'この1か月、気分が沈んだり、ゆううつになったりすることはありましたか？', summary: '落ち込みの有無と頻度' },
  { id: 'M2', group: 'M', theme: '興味・楽しみの減退', text: '前は楽しめていたことが、最近楽しめないと感じることはありますか？', summary: '興味・関心の低下の有無' },
  { id: 'M3', group: 'M', theme: '外出・人との交流', text: 'この1か月で、ご家族や友だちと会ったり、出かけたりしましたか？', summary: '外出・交流の有無' },
  { id: 'M4', group: 'M', theme: '生活の困りごと', text: '買い物、料理、掃除、お金の管理などで、前より大変になったことはありますか？', summary: '困っている生活行為' },
  { id: 'M5', group: 'M', theme: '楽しみ・張り合い', text: '最近、楽しみにしていることや、やってみたいことはありますか？', summary: '楽しみの有無と内容' },
  { id: 'M6', group: 'M', theme: '心配ごと', text: 'いま一番気になっていることや、心配なことは何ですか？', summary: '心配ごとの内容' },
  { id: 'M7', group: 'M', theme: '物忘れの自覚', text: '最近、物の置き場所を忘れたり、同じことを人に聞いたりすることが増えましたか？', summary: '物忘れの自覚の有無' },
];

export const questionById = (id) => QUESTIONS.find((q) => q.id === id);

// 回答ボタン。設問の意味に合う言葉だけを出す（f: 職員に確認してほしい答え）。
// 認知の設問（C）は答えを言葉や数字で引き出すため、答えの手がかりになる選択肢は出さない。
const A = (t, f = false) => ({ t, f });
const QUICK = {
  D1: [A('いつも通り'), A('いつもより良い'), A('少し悪い', true), A('悪い', true)],
  D2: [A('よく眠れた'), A('夜中に目が覚めた', true), A('あまり眠れなかった', true), A('わからない')],
  D3: [A('おいしく食べた'), A('少しだけ食べた', true), A('食べられなかった', true), A('わからない')],
  D4: [A('ない'), A('ある', true), A('わからない')],
  D5: [A('いつも通り'), A('いつもと違う', true), A('わからない')],
  D6: [A('ない'), A('ふらつく', true), A('息が切れる', true), A('わからない')],
  D7: [A('たくさん飲んだ'), A('少しだけ飲んだ', true), A('飲んでいない', true), A('わからない')],
  D8: [A('ない'), A('せきが出る', true), A('のどが痛い', true), A('熱っぽい', true)],
  M1: [A('なかった'), A('ときどきあった', true), A('よくあった', true), A('わからない')],
  M2: [A('ない'), A('ある', true), A('わからない')],
  M3: [A('会った・出かけた'), A('していない', true), A('わからない')],
  M4: [A('ない'), A('ある', true), A('わからない')],
  M5: [A('ある'), A('特にない'), A('わからない')],
  M6: [A('特にない'), A('ある（話す・書く）', true), A('わからない')],
  M7: [A('増えていない'), A('少し増えた', true), A('増えた', true), A('わからない')],
};
/** 画面に出す回答ボタン。認知の設問は「わからない」だけ。 */
export const quickAnswers = (q) => (q && q.group === 'C' ? [A('わからない')] : QUICK[q?.id] || [A('はい'), A('いいえ'), A('わからない')]);
/** 文字で答える欄の入力の種類（計算・数字の設問は数字キー）。 */
export const answerInputMode = (q) => (q && (q.id === 'C4' || q.id === 'C5') ? 'numeric' : 'text');

/** n回目（0始まり）の4問を返す。PoC資料の「8回目 D1 D2 C2 M1／9回目 D1 D3 C3 M2」と一致。 */
export function questionSet(sessionIndex) {
  const k = Math.max(0, Math.floor(sessionIndex || 0));
  const d = QUESTIONS.filter((q) => q.group === 'D' && q.id !== 'D1');
  const c = QUESTIONS.filter((q) => q.group === 'C');
  const m = QUESTIONS.filter((q) => q.group === 'M');
  return [questionById('D1'), d[k % d.length], c[k % c.length], m[k % m.length]];
}

export const fillName = (text, name) => text.replace('{name}', name ? `${name}さん` : 'こんにちは');

// 「要フォロー」の目印と、認知の設問の正誤は answers.js で決める（診断ではない。職員の確認を促す）。
export function summarizeAnswer(question, answer, opts = {}) {
  const a = String(answer || '').normalize('NFKC').trim();
  if (!a) return { summary: '（回答なし）', follow: false, score: '' };
  const cognitive = question?.group === 'C';
  const score = cognitive ? cognitiveScore(question.id, a, opts.now) : '';
  const follow = !cognitive && (typeof opts.follow === 'boolean' ? opts.follow : needsFollow(question?.id, a));
  const summary = `${question ? question.theme : '回答'}：${a.slice(0, 80)}${score ? `（${score}）` : ''}`;
  return { summary, follow, score };
}
