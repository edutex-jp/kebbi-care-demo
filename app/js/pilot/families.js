// Kebbiの声で呼べる名字。録音した音声があるものだけを並べる（assets/voice/announcer-kebbi/）。
// 名字の読みを推測して間違えないよう、読みが分かれる漢字は、名簿に読みがある時だけ声に出す。
const LIST = [
  ['name_U1001', 'やまだ', '山田'],
  ['name_U1002', 'さとう', '佐藤'],
  ['name_U1003', 'たなか', '田中'],
  ['name_U1004', 'すずき', '鈴木'],
  ['name_U1005', 'たかはし', '高橋'],
  ['name_U1006', 'いとう', '伊藤'],
  ['name_U2001', 'わたなべ', '渡辺'],
  ['name_U2002', 'なかむら', '中村'],
  ['name_U2003', 'こまつ', '小松'],
  ['name_U2004', 'もり', '森'],
  ['name_S001', 'なかじま', '中島'],
  ['name_S002', 'こばやし', '小林'],
  ['fam_saito', 'さいとう', '斎藤 斉藤'],
  ['fam_yamamoto', 'やまもと', '山本'],
  ['fam_kato', 'かとう', '加藤'],
  ['fam_yoshida', 'よしだ', '吉田'],
  ['fam_sasaki', 'ささき', '佐々木'],
  ['fam_yamaguchi', 'やまぐち', '山口'],
  ['fam_matsumoto', 'まつもと', '松本'],
  ['fam_inoue', 'いのうえ', '井上'],
  ['fam_kimura', 'きむら', '木村'],
  ['fam_hayashi', 'はやし', '林'],
  ['fam_shimizu', 'しみず', '清水'],
  ['fam_yamazaki', 'やまざき', '山崎'],
  ['fam_abe', 'あべ', '阿部 安部'],
  ['fam_ikeda', 'いけだ', '池田'],
  ['fam_hashimoto', 'はしもと', '橋本'],
  ['fam_yamashita', 'やました', '山下'],
  ['fam_ishikawa', 'いしかわ', '石川'],
  ['fam_maeda', 'まえだ', '前田'],
  ['fam_fujita', 'ふじた', '藤田'],
  ['fam_ogawa', 'おがわ', '小川'],
  ['fam_goto', 'ごとう', '後藤'],
  ['fam_okada', 'おかだ', '岡田'],
  ['fam_hasegawa', 'はせがわ', '長谷川'],
  ['fam_murakami', 'むらかみ', '村上'],
  ['fam_kondo', 'こんどう', '近藤'],
  ['fam_ishii', 'いしい', '石井'],
  ['fam_sakamoto', 'さかもと', '坂本'],
  ['fam_endo', 'えんどう', '遠藤'],
  ['fam_aoki', 'あおき', '青木'],
  ['fam_fujii', 'ふじい', '藤井'],
  ['fam_nishimura', 'にしむら', '西村'],
  ['fam_fukuda', 'ふくだ', '福田'],
  ['fam_ota', 'おおた', '太田 大田'],
  ['fam_fujiwara', 'ふじわら', '藤原'],
  ['fam_okamoto', 'おかもと', '岡本'],
  ['fam_matsuda', 'まつだ', '松田'],
  ['fam_nakagawa', 'なかがわ', '中川'],
  ['fam_nakano', 'なかの', '中野'],
  ['fam_harada', 'はらだ', '原田'],
  ['fam_ono', 'おの', '小野'],
  ['fam_tamura', 'たむら', '田村'],
  ['fam_takeuchi', 'たけうち', '竹内'],
  ['fam_kaneko', 'かねこ', '金子'],
  ['fam_wada', 'わだ', '和田'],
  ['fam_nakayama', 'なかやま', '中山'],
  ['fam_ishida', 'いしだ', '石田'],
  ['fam_ueda', 'うえだ', '上田 植田'],
  ['fam_morita', 'もりた', '森田'],
  ['fam_shibata', 'しばた', '柴田'],
  ['fam_sakai', 'さかい', '酒井'],
  ['fam_kudo', 'くどう', '工藤'],
  ['fam_yokoyama', 'よこやま', '横山'],
  ['fam_miyazaki', 'みやざき', '宮崎'],
  ['fam_miyamoto', 'みやもと', '宮本'],
  ['fam_uchida', 'うちだ', '内田'],
  ['fam_takagi', 'たかぎ', '高木'],
  ['fam_ando', 'あんどう', '安藤'],
  ['fam_taniguchi', 'たにぐち', '谷口'],
  ['fam_ohno', 'おおの', '大野'],
  ['fam_maruyama', 'まるやま', '丸山'],
  ['fam_imai', 'いまい', '今井'],
];
const UNSURE = new Set(['山崎', '中島', '大田', '安部', '上田', '宮崎', '近藤']);
import { foldKanji } from '../core/names.js';

const kana = (s) => String(s || '').normalize('NFKC').replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96)).replace(/さん$/, '').trim();
/** その方の名字を呼ぶ音声のキー。確かに呼べる音声がなければ空文字（声には出さず、画面にだけ名前を出す）。 */
export function familyCue(person) {
  const family = foldKanji(person?.display_name || '').trim().split(/\s+/)[0];
  const reading = kana(person?.speech_name).split(/\s+/)[0];
  if (!family) return '';
  for (const [key, read, kanji] of LIST) {
    if (reading) { if (read === reading) return key; } else if (kanji.split(' ').includes(family) && !UNSURE.has(family)) return key;
  }
  return '';
}
export const FAMILY_KEYS = LIST.map(([k]) => k);
