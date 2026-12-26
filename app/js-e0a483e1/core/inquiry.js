// 導入アンケート・相談の設問と、送る形への変換。Googleフォーム（tools/google-form）も、この定義から作る。
// 設問や選択肢を変える時は、ここを直し、Googleフォームも同じ文言に直す（tools/google-form/README.md）。
export const INQUIRY_TITLE = 'Kebbi Care 導入のご相談・アンケート';
export const INQUIRY_TO = 'y_cho@edutex.co.jp';
// 送り先のGoogleフォーム。entries は設問ごとの番号（フォームを作り直すと変わる。tools/google-form/check.js で読み取る）。
export const FORM = {
  base: 'https://docs.google.com/forms/d/e/1FAIpQLSeAN2Wia_G7T_TbC1kuScigIOmlKr4ryoTnAyLG-_AALHs2KA',
  entries: { org: 2123202091, name: 45311918, email: 389669959, tel: 1548497979, role: 2056653809, pref: 1886767653, service: 409672220, sites: 1617217884, users: 260150083, staff: 2046882194, wifi: 1023630312, devices: 1447089122, soft: 92932177, handoff: 347033998, issues: 902926056, kebbi: 1195342156, timing: 449123469, subsidy: 1788160034, next: 1222555769, message: 2109181040, agree: 1470176852 },
};
export const PRIVACY = 'お名前・連絡先・回答の内容は、Edutex株式会社が、ご相談への回答と導入のご提案のために使います。同じ目的のため、監修元の株式会社ジェネラスにも提供します（メールまたはファイルの共有による）。回答はGoogleフォームに保存され、担当者にメールで届きます。';
export const NO_CARE_DATA = '利用者の方のお名前や健康状態は書かないでください。';

export const GROUPS = [
  { id: 'you', title: 'お客様について', note: '必須は「法人名・施設名」「お名前」「メールアドレス」の3つだけです。' },
  { id: 'site', title: '施設とICT環境', note: '分かる所だけで構いません。' },
  { id: 'wish', title: '導入のご希望', note: 'まだ決まっていない段階でも、お気軽にどうぞ。' },
];

const PREFS = '北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県'.split(' ');

// type: text・email・tel・long（自由記述）／ select（一覧）／ one（1つ選ぶ）／ many（複数選ぶ）。other: 「その他」を書ける。
export const QUESTIONS = [
  { id: 'org', group: 'you', type: 'text', label: '法人名・施設名', required: true, max: 100, auto: 'organization' },
  { id: 'name', group: 'you', type: 'text', label: 'お名前', required: true, max: 60, auto: 'name' },
  { id: 'email', group: 'you', type: 'email', label: 'メールアドレス', required: true, max: 120, auto: 'email' },
  { id: 'tel', group: 'you', type: 'tel', label: '電話番号', max: 20, auto: 'tel' },
  { id: 'role', group: 'you', type: 'one', label: 'お立場', other: true, options: ['経営者・法人本部', '施設長・管理者', '介護職', '看護職', '事務・ICT担当', '販売・代理店', '自治体・支援機関'] },
  { id: 'pref', group: 'you', type: 'select', label: '施設の所在地（都道府県）', options: PREFS },

  { id: 'service', group: 'site', type: 'many', label: 'サービスの種類（複数選べます）', other: true, options: ['特別養護老人ホーム', '介護老人保健施設・介護医療院', '有料老人ホーム・特定施設', 'グループホーム', '小規模多機能・看護小規模多機能', '通所（デイサービス・デイケア）', '訪問介護・訪問看護', '短期入所', '障害福祉サービス'] },
  { id: 'sites', group: 'site', type: 'one', label: '導入を考えている施設・事業所の数', options: ['1か所', '2〜5か所', '6〜20か所', '21か所以上', 'まだ決まっていない'] },
  { id: 'users', group: 'site', type: 'one', label: '1施設あたりの利用者の人数', options: ['29人以下', '30〜49人', '50〜99人', '100人以上', 'わからない'] },
  { id: 'staff', group: 'site', type: 'one', label: '1施設あたりの職員の人数', options: ['10人以下', '11〜30人', '31〜50人', '51〜100人', '101人以上', 'わからない'] },
  { id: 'wifi', group: 'site', type: 'one', label: 'Wi-Fiの状況', options: ['施設全体で使える', '一部の場所で使える', 'ない', 'わからない'] },
  { id: 'devices', group: 'site', type: 'many', label: '職員が仕事で使っている機器（複数選べます）', other: true, options: ['施設のスマートフォン', '施設のタブレット', 'パソコン', '職員個人のスマートフォン', 'インカム', '見守り機器（センサー・カメラなど）', '特にない'] },
  { id: 'soft', group: 'site', type: 'many', label: '使っている介護ソフト（複数選べます）', other: true, options: ['ほのぼの（ほのぼのNEXTなど）', 'ワイズマン', 'カイポケ', 'カナミック', 'ケアカルテ', 'ブルーオーシャンノート', '使っていない（紙・Excel）', 'わからない'] },
  { id: 'handoff', group: 'site', type: 'many', label: 'いまの申し送りの方法（複数選べます）', other: true, options: ['口頭（集まって伝える）', '紙のノート', '介護ソフトに入力', 'チャット・メール', 'インカム'] },

  { id: 'issues', group: 'wish', type: 'many', label: '解決したいこと（複数選べます）', other: true, options: ['申し送りの時間を短くしたい', '伝え漏れ・聞き漏れを減らしたい', '記録の二重入力をなくしたい', '健康チェック・声かけの負担を減らしたい', '加算の報告や委員会の資料づくりを楽にしたい', 'ご家族への連絡を楽にしたい'] },
  { id: 'kebbi', group: 'wish', type: 'one', label: '【オプション】会話ロボット「Kebbi」への関心', options: ['実物を見てみたい', '話を聞いてみたい', 'まずはアプリだけで始めたい', 'まだわからない'] },
  { id: 'timing', group: 'wish', type: 'one', label: '導入を考えている時期', options: ['3か月以内', '半年以内', '1年以内', '1年より先', '時期は未定（情報収集）'] },
  { id: 'subsidy', group: 'wish', type: 'one', label: '補助金・助成金の利用', options: ['利用したい', '利用する予定はない', 'わからないので相談したい'] },
  { id: 'next', group: 'wish', type: 'many', label: 'ご希望の進め方（複数選べます）', options: ['資料がほしい', 'オンラインで説明を聞きたい', '施設で説明・実演をしてほしい', '見積もりがほしい', '試験導入を相談したい', 'まずは質問だけ'] },
  { id: 'message', group: 'wish', type: 'long', label: 'ご相談・ご質問', max: 2000, help: NO_CARE_DATA },

  { id: 'agree', group: 'wish', type: 'many', label: '個人情報の取り扱い', required: true, options: ['上の内容を確認し、同意します'], help: PRIVACY, consent: true },
];

const clean = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
/** 入力中の値を、送れる形にそろえる。{ id: 文字列 or 配列 }。「その他」は { other: '…' } を配列・値に含めず別に持つ。 */
export function normalize(raw = {}) {
  const out = {};
  QUESTIONS.forEach((q) => {
    const v = raw[q.id];
    if (q.type === 'many') {
      const list = (Array.isArray(v) ? v : []).filter((x) => q.options.includes(x));
      const other = q.other ? clean(raw[`${q.id}_other`]) : '';
      if (list.length || other) out[q.id] = { list, other };
    } else if (q.type === 'one' || q.type === 'select') {
      const other = q.other && v === OTHER ? clean(raw[`${q.id}_other`]) : '';
      if (q.options.includes(v)) out[q.id] = { list: [v], other: '' };
      else if (other) out[q.id] = { list: [], other };
    } else if (clean(v, q.max)) out[q.id] = { text: clean(v, q.max) };
  });
  return out;
}
export const OTHER = 'その他';

/** 足りない・正しくない項目を { id: 理由 } で返す。 */
export function validate(answers) {
  const err = {};
  QUESTIONS.filter((q) => q.required && !answers[q.id]).forEach((q) => { err[q.id] = q.consent ? '送るには、同意が必要です。' : `${q.label}を入れてください。`; });
  if (answers.email && !/^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[A-Za-z]{2,}$/.test(answers.email.text)) err.email = 'メールアドレスの形を確かめてください。';
  if (answers.tel && !/^[0-9０-９+＋()（）\-ー－\s]{8,20}$/.test(answers.tel.text)) err.tel = '電話番号は数字で入れてください。';
  return err;
}
export const answerText = (a) => (!a ? '' : a.text ?? [...a.list, a.other ? `その他：${a.other}` : ''].filter(Boolean).join('、'));

/** Googleフォームへ送る値（[名前, 値] の並び）。複数選択は同じ名前を繰り返す。 */
export function toFormEntries(answers, entries) {
  const out = [];
  QUESTIONS.forEach((q) => {
    const a = answers[q.id];
    const name = `entry.${entries[q.id]}`;
    if (!a || !entries[q.id]) return;
    if (a.text != null) out.push([name, a.text]);
    else {
      a.list.forEach((x) => out.push([name, x]));
      if (a.other) out.push([name, '__other_option__'], [`${name}.other_option_response`, a.other]);
    }
  });
  return out;
}

export const mailSubject = (answers) => `【Kebbi Care 導入相談】${answerText(answers.org) || '（施設名なし）'} ${answerText(answers.name)}様`.replace(/\s+/g, ' ');
/** メールの本文。まとまりごとに「項目：回答」を並べる。 */
export function mailBody(answers) {
  const blocks = GROUPS.map((g) => {
    const lines = QUESTIONS.filter((q) => q.group === g.id && !q.consent && answers[q.id]).map((q) => `・${q.label.replace(/（複数選べます）/, '')}：${answerText(answers[q.id])}`);
    return lines.length ? `■ ${g.title}\n${lines.join('\n')}` : '';
  }).filter(Boolean);
  return `Kebbi Care のデモを体験し、導入の相談を希望します。\n\n${blocks.join('\n\n')}\n\n個人情報の取り扱いに同意済み：${answers.agree ? 'はい' : 'いいえ'}`;
}
/** メールソフトを開くための宛先。長すぎると開けない端末があるため、上限を超える時は本文を短くする。 */
export function mailtoUrl(answers, limit = 6000) {
  const make = (body) => `mailto:${INQUIRY_TO}?subject=${encodeURIComponent(mailSubject(answers))}&body=${encodeURIComponent(body.replace(/\n/g, '\r\n'))}`;
  let body = mailBody(answers);
  let url = make(body);
  while (url.length > limit && body.length > 200) { body = `${body.slice(0, Math.floor(body.length * 0.85))}…`; url = make(body); }
  return url;
}
