// 架空のデモデータ。実在の利用者・職員・施設ではありません。
export const DEMO_SITES = [
  { site_id: 'demo-hidamari', name: 'デモ看多機 ひだまり（架空）', kind: '看護小規模多機能' },
  { site_id: 'demo-sakura', name: 'デモ特養 さくら苑（架空）', kind: '特別養護老人ホーム' },
];

export const DEMO_RESIDENTS = [
  { resident_id: 'U1001', display_name: '山田 花子', speech_name: 'やまだ はなこ', site_id: 'demo-hidamari', care_level: '要介護2', hue: 18 },
  { resident_id: 'U1002', display_name: '佐藤 一郎', speech_name: 'さとう いちろう', site_id: 'demo-hidamari', care_level: '要介護3', hue: 200 },
  { resident_id: 'U1003', display_name: '田中 キヨ', speech_name: 'たなか きよ', site_id: 'demo-hidamari', care_level: '要介護1', hue: 330 },
  { resident_id: 'U1004', display_name: '鈴木 正夫', speech_name: 'すずき まさお', site_id: 'demo-hidamari', care_level: '要介護2', hue: 140 },
  { resident_id: 'U1005', display_name: '高橋 ハル', speech_name: 'たかはし はる', site_id: 'demo-hidamari', care_level: '要介護4', hue: 45 },
  { resident_id: 'U1006', display_name: '伊藤 茂', speech_name: 'いとう しげる', site_id: 'demo-hidamari', care_level: '要介護2', hue: 260 },
  { resident_id: 'U2001', display_name: '渡辺 トメ', speech_name: 'わたなべ とめ', site_id: 'demo-sakura', care_level: '要介護4', hue: 300 },
  { resident_id: 'U2002', display_name: '中村 弘', speech_name: 'なかむら ひろし', site_id: 'demo-sakura', care_level: '要介護3', hue: 170 },
  { resident_id: 'U2003', display_name: '小松 ミツ', speech_name: 'こまつ みつ', site_id: 'demo-sakura', care_level: '要介護5', hue: 90 },
  { resident_id: 'U2004', display_name: '森 清', speech_name: 'もり きよし', site_id: 'demo-sakura', care_level: '要介護3', hue: 220 },
];

// PINは端末内でハッシュ化して保存。デモ用PINは画面に表示する（実運用では使わない）。
export const DEMO_STAFF = [
  { staff_id: 'S001', display_name: '中島 あや', role: '介護職', site_id: 'demo-hidamari', admin: false },
  { staff_id: 'S002', display_name: '小林 誠', role: '看護師', site_id: 'demo-hidamari', admin: false },
  { staff_id: 'S003', display_name: '加藤 さくら', role: '介護職', site_id: 'demo-sakura', admin: false },
  { staff_id: 'S900', display_name: '管理者 デモ', role: '管理者', site_id: 'demo-hidamari', admin: true },
];
export const DEMO_PIN = '1234';

// デモ用の申し送り（音声認識の結果を想定した文）。
export const DEMO_HANDOFF_SCRIPTS = [
  '夜勤から申し送ります。山田さんは朝食8割食べました。夜中にトイレ1回、排尿ありです。睡眠は良好でした。佐藤さんは咳が少し出ています、体温36.9度。痰は出ていません。眠れなかったようで3時に起きていました。田中さんは夕方から帰宅願望があり、そわそわしていました。眠前薬は服用済みです。',
  '鈴木さんは昼食全量、水分600ミリ。排便あり、普通便です。高橋さんは食欲がなく主食3割。顔色は良いです。伊藤さんは頓服を1錠飲みました。夜間は熟睡されていました。',
  '山田さんは昼食完食、おやつも食べました。お通じがありました。佐藤さんは熱が37.4度に上がり、看護師に報告済みです。田中さんは落ち着いて過ごされ、昼寝を30分。',
  '渡辺さんは朝食5割、むせ込みあり。中村さんは夜間大声が2回ありました。小松さんは排便3日なし、下剤を検討。森さんは服薬拒否が1回ありましたが、再度声をかけて内服できました。',
];

// 気になる答えが出やすい設問（架空）。ほかの方は、問題のない答えだけにする。全員が要フォローになると、目印の意味が伝わらないため。
export const DEMO_CONCERNS = { U1002: ['D2', 'D8'], U1003: ['D4', 'M7'], U1005: ['D3', 'D7', 'M2'], U2002: ['D5', 'D6'], U2004: ['D1', 'M1'] };
export const DEMO_HEALTH_ANSWERS = {
  D1: ['まあまあね、いつもと同じよ', 'ちょっと腰が痛いの', '元気ですよ'],
  D2: ['2回起きたけど、まあ眠れた', 'よく眠れました', 'あまり眠れなかった'],
  D3: ['おいしかったよ、おかゆと卵焼き', '今朝はパンを食べた'],
  D4: ['特にないです', '膝が痛い'],
  D5: ['いつもと同じです', '少し便秘気味かな'],
  D6: ['ふらつきはないよ', '階段で少し息が切れる'],
  D7: ['お茶を2杯飲みました', 'まだあまり飲んでない'],
  D8: ['ないです', '少しせきが出る'],
  C1: ['さくら、ねこ…あと一つは忘れた', 'さくら、ねこ、電車'],
  C2: ['12月の、15日かな、火曜日', 'わからないねえ'],
  C3: ['いぬ、ねこ、うさぎ、くま、さる、きりん', 'いぬ、ねこ、ぞう'],
  C4: ['40円、そのあと20円', '40円かな'],
  C5: ['2・8・3', '2、3、8'],
  C6: ['にんじん。野菜だから', 'ぶどう'],
  M1: ['ないね、楽しくやってる', '時々さみしくなる'],
  M2: ['特にない', '歌が楽しくなくなった'],
  M3: ['娘が来てくれた', '出かけてないね'],
  M4: ['料理は大変になった', '特にないよ'],
  M5: ['孫に会うのが楽しみ', '花を育てたい'],
  M6: ['足が弱くなったこと', '特にない'],
  M7: ['眼鏡をよく探す', 'あまりない'],
};
