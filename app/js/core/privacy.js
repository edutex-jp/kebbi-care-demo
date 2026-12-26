// 外部のAIへ送る前の伏せ字（実証モード）。
// 登録済みの氏名は mask.js が記号に変える。ここでは、登録のない人名・日付・住所・医療機関・連絡先を伏せ、
// 「伏せきれていないか」を最後に確かめる。端末と中継サーバーの両方で同じ検査を使う。
// 旧版の「漢字4文字以上は送らない」は、体調不良・口腔ケア実施など普通の介護記録の約半数を止めていたため、
// 姓の一覧と敬称・文脈で判断する方式に改めた。自由文から個人情報を完全に除くことはできない。
import { buildNameIndex, foldKanji, nameRegex } from './names.js';

// 多い姓（2文字以上）。1文字の姓は普通の言葉と区別できないため、敬称が付いた時だけ人名とみなす。
const SURNAMES = `佐藤 鈴木 高橋 田中 伊藤 渡辺 山本 中村 小林 加藤 吉田 山田 佐々木 山口 松本 井上 木村 斎藤 清水 山崎 阿部 池田 橋本 山下 石川 中島 前田 藤田 小川 後藤 岡田 長谷川 村上 近藤 石井 坂本 遠藤 青木 藤井 西村 福田 太田 三浦 藤原 岡本 松田 中川 中野 原田 小野 田村 竹内 金子 和田 中山 石田 上田 森田 柴田 酒井 工藤 横山 宮崎 宮本 内田 高木 安藤 島田 谷口 大野 高田 丸山 今井 河野 藤本 村田 武田 上野 杉山 増田 平野 大塚 千葉 久保 松井 小島 岩崎 桜井 野口 松尾 野村 木下 菊地 菊池 佐野 大西 杉本 新井 浜田 古川 市川 水野 小松 島崎 山内 高野 西田 西川 吉川 北村 五十嵐 安田 中田 川口 平田 川崎 飯田 本田 久保田 沢田 辻 富田 田口 関口 岩田 矢野 望月 服部 川上 樋口 荒木 内藤 松下 黒田 永井 小沢 吉村 大久保 熊谷 野田 堀 星野 尾崎 広瀬 馬場 篠原 児玉 栗原 田辺 松岡 福島 松村 成田 三宅 平井 大橋 中西 小山 河合 石原 川村 土屋 石橋 榎本 土井 須藤 奥村 本間 片山 竹田 青山 秋山 荒井 浅野 浅井 足立 安達 天野 荒川 飯塚 飯島 石黒 石塚 泉 市原 稲垣 稲葉 今村 岩井 岩本 植田 上原 臼井 梅田 江口 大石 大川 大島 大沢 大谷 大竹 大田 大坪 大村 大森 岡崎 岡村 岡部 奥田 奥野 小田 小野寺 織田 落合 加賀 柏木 片岡 勝又 角田 金井 金田 上村 川島 川田 川端 川原 神田 神谷 北川 北野 木田 吉岡 桑原 黒川 小池 小泉 小西 小宮 小森 近江 佐久間 笹川 佐竹 塩田 志村 島 下田 白井 白石 杉浦 須田 瀬戸 関 関根 高井 高島 高山 滝沢 武井 竹中 武藤 立花 田代 田島 立川 谷川 玉井 田原 塚本 津田 土田 堤 角 手塚 寺田 寺島 戸田 冨田 豊田 内山 中井 永田 長田 中尾 長尾 長沢 中沢 長野 中原 西 西尾 西岡 西沢 西山 二宮 根本 野崎 野中 野沢 橋口 橋爪 長谷 畑中 林田 早川 早坂 東 樋渡 日高 平岡 平川 平松 平山 福井 福岡 福本 藤岡 藤川 藤沢 藤野 藤村 船橋 古田 堀内 堀江 堀川 本多 牧野 町田 松浦 松永 松原 松山 三上 三木 水谷 溝口 三谷 南 宮内 宮川 宮沢 宮田 向井 村井 村山 室井 茂木 森岡 森川 森下 森本 門脇 八木 安井 柳田 柳沢 山岸 山根 山中 山村 横井 横田 吉沢 吉野 吉本 若林 渡部 渡邉 綾部 眞瀬 張 王 李 陳 金 朴`.split(/\s+/).map((s) => foldKanji(s)).filter((s) => s.length >= 2);
const SURNAME = [...new Set(SURNAMES)].sort((a, b) => b.length - a.length).join('|');
// 姓と同じ字で始まる、人ではない言葉（石川県・小松菜・千葉市・大橋病院・山口県 など）
const NOT_NAME = '県|市|区|町|村|郡|駅|線|湖|港|菜|園|牧場|温泉|病院|医院|クリニック|歯科|薬局|商店|製|産|式|弁|城|海岸|平野|銀行|大学|高校|小学校|中学校';
// 続柄・役割。残してよい言葉（人を特定しない）
const ROLE_KANJI = 'お孫|孫|お子|子ども|子供|ご家族|家族|ご親族|親族|親戚|ご主人|主人|旦那|奥|お嫁|嫁|婿|娘|息子|長女|次女|三女|四女|長男|次男|三男|四男|姉|妹|兄|弟|お姉|お兄|お母|お父|母|父|祖母|祖父|伯母|叔母|伯父|叔父|姪|甥|義母|義父|妻|夫|ご本人|本人|利用者|入居者|入所者|患者|職員|看護師|介護士|介護職員|主任|師長|施設長|所長|相談員|管理者|担当者|担当|栄養士|薬剤師|療法士|理学療法士|作業療法士|歯科衛生士|業者|訪問看護師|訪問看護|往診医|主治医|嘱託医|当直医|担当医|医師|先生|運転手|隣|隣人|近所|友人|知人|友達|同室|お客|客|皆|皆様|保佐人|後見人|民生委員|ケアマネ|ケアマネージャー|ケアマネジャー|ヘルパー|ナース|スタッフ|ドライバー|リハビリ|リハ|ボランティア|パート|キーパーソン|ドクター|デイ|デイサービス|ショート|ショートステイ|訪看|包括|役所|区役所|市役所|警備|清掃|美容師|理容師|床屋|薬局|歯医者|お医者|医者|消防|救急隊|救急隊員|大家|管理人';
const ROLE_KANA = 'おかあ|おとう|おじい|おばあ|おにい|おねえ|おく|むすめ|むすこ|おまご|まご|みな|たく|いとこ|おじ|おば|あか|わん|ねこ|くま|うさぎ|あに|あね|おい|めい|ごくろう|おつかれ|おきゃく';
const ROLE = new RegExp(`(?:${ROLE_KANJI}|${ROLE_KANA})$`);
const ROLE_TITLE = /(?:主治|担当|嘱託|当直|往診|訪問|専門|家庭|かかりつけ|内科|外科|整形外科|皮膚科|精神科|眼科|歯科|耳鼻科|泌尿器科|脳外科|婦人科|病棟|夜勤|日勤|早番|遅番|常勤|非常勤|他|別|前|今日|本日|昨日|当日|施設|上記|同|各|元|女性|男性|若い|新しい|新人|の|は|が|に|を|と|も|で|や|へ|から|、|。|\s|^)$/;
const HON = 'さん|さま|様(?!子|々|式|態|相)|ちゃん|くん|氏(?!名|神)|君(?!が代)';
const TITLE = '先生|医師|ドクター|Dr\\.?|看護師|師長|主任|薬剤師|介護士|相談員|施設長|所長|理学療法士|作業療法士|ケアマネ(?:ージャー|ジャー)?|ヘルパー';
const K = '一-龯々〆ヶ';
const MARK = /\[(?:R\d{2,4}|R\?\?|S\d{1,4}|人物|番号|住所|医療機関|日付|他|TEL|連絡先)\]/g;

function hideNames(input) {
  let t = input;
  // 敬称・肩書きの前にある語。続柄や役割（お孫さん・主治医）は残し、人名とみられる語だけを伏せる
  t = t.replace(new RegExp(`([${K}ァ-ヴーA-Za-z・]{1,12})(${HON})`, 'g'), (m, name, hon) => {
    if (ROLE.test(name)) return m;
    // 「長女の美咲さん」のように、続柄が漢字のまま直前に付いた語は続柄を残す
    const lead = name.match(new RegExp(`^(?:${ROLE_KANJI})(?=.)`));
    if (lead && !SURNAMES.some((s) => name.startsWith(s))) return `${lead[0]}[人物]`;
    if (/[同模仕多異有一]$/.test(name) && hon.startsWith('様')) return m;
    return '[人物]';
  });
  // ひらがなの名前（すずきさん）。「朝食後にすずきさん」「たくさん」「ちゃんと」を区別する
  t = t.replace(new RegExp(`(^|[はがのにをともでへ、。「（(\\s${K}])([ぁ-んー]{2,6}?)(さん|さま|くん|ちゃん)(?!と[食飲寝起出座歩])`, 'g'), (m, pre, name, hon) => {
    if (ROLE.test(name) || /^(?:たく|みな)$/.test(name)) return m;
    if (hon === 'ちゃん' && /^(?:は|も|で|に|でも|には|では)$/.test(name)) return m;
    return `${pre}[人物]`;
  });
  t = t.replace(new RegExp(`([${K}ァ-ヴー]{1,8}?)(${TITLE})`, 'g'), (m, name, title) => {
    if (ROLE.test(name) || ROLE_TITLE.test(name) || ROLE.test(name + title) && !SURNAMES.some((s) => name === s)) return m;
    if (SURNAMES.some((s) => name.endsWith(s))) { const s = SURNAMES.find((x) => name.endsWith(x)); return `${name.slice(0, -s.length)}[人物]${title}`; }
    return name.length <= 2 && new RegExp(`^[${K}]+$`).test(name) ? `[人物]${title}` : m;
  });
  // 敬称のない氏名。姓の後ろに名前（1〜3文字）が続く形も伏せる
  t = t.replace(new RegExp(`(^|[^${K}])(${SURNAME})(?!${NOT_NAME})(?:[ 　]?[${K}]{1,3}(?=[とがはにをのもへ、。\\s（(]|から|$)|(?=[とがはにをのもへ、。\\s（(「」]|から|$))`, 'g'), (m, pre) => `${pre}[人物]`);
  t = t.replace(new RegExp(`(^|[^${K}])([${K}]{1,4})[ 　]([${K}ぁ-んァ-ヴー]{1,5})(?=(?:さん|様|さま|氏|先生|医師|が|は|と|に|を|の))`, 'g'), (m, pre, a, b) => SURNAMES.includes(a) ? `${pre}[人物]` : m);
  // 「○○と散歩」「○○が面会」：登録のない人名が来やすい文脈
  t = t.replace(new RegExp(`(^|[はをにで、。\\s])([${K}]{2,5})(?=と(?:散歩|会話|面会|外出|話し|話を|口論|けんか|喧嘩)|(?:が|は)(?:面会|来訪|来所|同席|訪問))`, 'g'), (m, pre, name) => ROLE.test(name.replace(/(?:様|さま)$/, '')) || /[者員族人士師医方]$/.test(name) ? m : `${pre}[人物]`);
  return t;
}

/** 登録のない個人情報らしい並びを伏せる。体温・血圧・時刻・量・続柄は残す。 */
export function hideDetails(input) {
  let t = String(input).normalize('NFKC');
  t = t.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[連絡先]').replace(/https?:\/\/\S+/g, '[連絡先]')
    .replace(/(?:\+81[-\s]?|0)\d{1,4}[-\s()]\d{1,4}[-\s)]\d{3,4}(?!\d)|(?<!\d)0[5789]0\d{8}(?!\d)/g, '[TEL]')
    .replace(/(?:被?保険者(?:番号|証)?|保険証(?:番号)?|介護保険証|個人番号|マイナンバー|患者番号|カルテ番号|口座番号)[\s:：はが]*[A-Za-z]?[0-9][0-9 -]{3,}/g, '[番号]')
    .replace(/(?:明治|大正|昭和|平成|令和|[MTSHR])(?:元|[0-9一二三四五六七八九十]{1,3})(?:年|[./-])(?:[0-9一二三四五六七八九十]{1,3}(?:月|[./-])(?:[0-9一二三四五六七八九十]{1,3}日?)?)?(?:生まれ|生)?/g, (m) => /^[MTSHR]/.test(m) && !/[./-]\d+[./-]\d/.test(m) ? m : '[日付]')
    .replace(/(?:18|19|20)\d{2}(?:年|[./-])\d{1,2}(?:月|[./-])\d{1,2}日?(?:生まれ|生)?/g, '[日付]').replace(/(?:19|20)\d{2}年(?:生まれ|生)/g, '[日付]')
    .replace(/〒?\s?\d{3}-\d{4}(?!\d)|(?<![\d.])\d{7,}(?!\d)/g, '[番号]')
    // 住所：都道府県・市区町村の後に番地が続くもの、または「○○市○○区」
    .replace(new RegExp(`[${K}ァ-ヴー]{1,8}(?:都|道|府|県|市|区|郡|町|村)[${K}ぁ-んァ-ヴー]{0,16}?[0-9一二三四五六七八九十]{1,4}(?:丁目|番地?|号|-\\d+)[0-9０-９丁目番地号の-]*`, 'g'), '[住所]')
    .replace(new RegExp(`[${K}]{1,4}(?:県|府|市)[${K}ァ-ヴー]{1,6}(?:市|区|町|村)`, 'g'), '[住所]')
    .replace(new RegExp(`(?!(?:総合|大学|市民|中央|近く|近所|同じ|別|他|前|次|协力|協力|提携|かかりつけ|救急|地域|専門|外来|リハビリ|精神|の)(?:病院|医院|クリニック|医療センター|診療所|歯科))[${K}ァ-ヴーA-Za-z0-9第]{2,20}(?:総合病院|大学病院|病院|医院|クリニック|医療センター|診療所|歯科医院|整形外科|薬局)`, 'g'), (m) => /^(?:近く|かかりつけ|救急|協力|総合|大学|市民|同|別|他|訪問|調剤|門前|院外|院内|隣|当)/.test(m) && m.length <= 7 ? m : '[医療機関]')
    .replace(/[ぁ-ん]{3,8}(?<![はのにをでがとらへもやか])(?:総合病院|病院|医院|クリニック|医療センター|診療所|歯科|整形外科|薬局)/g, '[医療機関]');
  t = hideNames(t);
  return t.replace(/(?:生年月日|誕生日)(?:は|:|：|\s)*\[日付\]/g, '[日付]').replace(/住所(?:は|:|：|\s)*\[住所\]/g, '[住所]')
    .replace(/(?:\[人物\]){2,}/g, '[人物]');
}

/** 伏せきれていない語を種類ごとに返す。空なら送ってよい。端末とサーバーの両方で使う。 */
export function findLeaks(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return ['本文なし'];
  const out = new Set();
  if (raw.length > 12000) out.add('長すぎる本文');
  if (hideDetails(raw) !== raw.normalize('NFKC')) out.add('氏名・連絡先など');
  const t = raw.replace(MARK, '');
  if (/[\[\]【】@＠]/.test(t)) out.add('記号');
  if (/(?:生年月日|誕生日|住所|本籍|電話番号|携帯番号|メールアドレス|フルネーム|マイナンバー|保険証番号)/.test(t)) out.add('個人情報の項目名');
  if (/\d{7,}|https?:/.test(t)) out.add('番号・URL');
  return [...out];
}
export const isSafeToSend = (raw) => findLeaks(raw).length === 0;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TITLES = '先生|医師|ドクター|Dr|看護師|師長|主任|薬剤師|ケアマネ|施設長|所長|部長|係長|ヘルパー';
/**
 * 本文の氏名を記号に置き換える。map で記号→利用者IDを引ける（mask.js の maskNames と同じ形）。
 * blocked が true の時は外部へ送らず、端末内の整理を使う。
 */
export function maskForAi(text, residents, staff = []) {
  let t = foldKanji(text);
  const map = {};
  const typedBrackets = /[\[\]【】]/.test(t);
  // 「山田 花子」のように空白を挟んだ登録名をつなげる
  for (const r of [...residents, ...staff]) { const full = foldKanji(r.display_name).trim(); if (full.includes(' ')) t = t.replaceAll(full, full.replace(/\s+/g, '')); }
  const index = buildNameIndex(residents);
  const owners = Object.create(null);
  index.forEach((e) => (owners[e.variant] ||= new Set()).add(e.resident_id));
  // 職員のフルネームを先に伏せる（利用者と同じ姓の職員を、利用者と取り違えない）
  staff.forEach((s, i) => { const full = foldKanji(s.display_name).replace(/\s+/g, ''); if (full.length >= 3) t = t.replaceAll(full, `[S${i + 1}]`); });
  index.filter((e) => e.variant.length >= 2 && !e.strict).forEach((e) => { t = t.replace(new RegExp(`${esc(e.variant)}(?=${TITLES})`, 'g'), '[他]'); });
  let ambiguous = false;
  index.forEach((e) => {
    const re = nameRegex(e.variant, e.strict);
    if (!re.test(t)) return;
    re.lastIndex = 0;
    if (owners[e.variant].size > 1) { ambiguous = true; t = t.replace(re, '[R??]'); return; }
    map[e.token] = e.resident_id;
    t = t.replace(re, `[${e.token}]`);
  });
  // 敬称なしの下の名前（漢字・カタカナ2文字以上）も、残さず伏せる
  index.filter((e) => e.strict && /^[々一-龥ァ-ヴー]{2,}$/.test(e.variant)).forEach((e) => { t = t.replace(new RegExp(`(?<![々一-龥ァ-ヴー])${esc(e.variant)}(?![々一-龥ァ-ヴー])`, 'g'), '[人物]'); });
  staff.forEach((s, i) => {
    const fam = foldKanji(s.display_name).trim().split(/\s+/)[0];
    if (!fam) return;
    // 姓が1文字の職員（林さん）は、敬称が付いた時だけ伏せる
    t = t.replace(new RegExp(`${esc(fam)}(?:さん|さま|様|くん|君|先生|看護師|主任)${fam.length === 1 ? '' : `|(?<![${K}])${esc(fam)}(?!${NOT_NAME}|[${K}])`}`, 'g'), `[S${i + 1}]`);
  });
  t = hideDetails(t);
  const leaks = findLeaks(t);
  const reasons = [...(typedBrackets ? ['記号'] : []), ...(ambiguous ? ['同じ姓の利用者'] : []), ...leaks];
  return { text: t, map, blocked: reasons.length > 0, reasons };
}
