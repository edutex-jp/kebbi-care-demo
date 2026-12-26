// AIの信頼性：職員が直した割合と、データの送り先を、設定のとおりに見せる。
import { h, mount, icon, toast } from '../ui/dom.js';
import { app } from '../app.js';
import { getMeta, audit } from '../store.js';
import { editTrend, editByCategory } from '../core/kasan.js';
import { loadSettings, saveSettings } from '../settings.js';
import { browserSttSupported } from '../adapters/speech.js';
import { rateBars, dataTable } from '../ui/charts.js';
import { guide } from '../adapters/concierge.js';
import { isPilot } from '../mode.js';
import { features } from '../pilot/features.js';

/** 今の設定で、どのデータがどこへ行くか。level: ok=端末の外へ出ない／ask=契約先／warn=提供元のサーバー */
export function dataFlow(s, sttSupported = true) {
  const voice = s.stt === 'gateway' ? ['ask', '契約した音声認識へ（ゲートウェイ経由）', '声そのもの'] : s.stt === 'manual' || s.strictLocal || !sttSupported ? ['ok', '端末の外へ出ません', '録音は端末内に保存'] : ['warn', 'ブラウザの提供元の音声認識へ送られる場合があります（国外のサーバーを含む可能性）', '声そのもの。氏名も含まれます'];
  const tts = s.tts === 'gateway' ? ['ask', '契約した音声合成へ（ゲートウェイ経由）', '読み上げる文章'] : s.strictLocal ? ['ok', '端末に入っている声だけを使います', '読み上げる文章'] : ['warn', '端末の声を使います。ブラウザによっては提供元のサーバーで合成します', '読み上げる文章'];
  return [
    ['話した声を文字にする', ...voice],
    ['利用者ごとの仕分け・要約', ...(s.summarizer === 'gateway' ? ['ask', '国内の医療LLMへ（ゲートウェイ経由）', '氏名を記号に置き換えた文章'] : ['ok', '端末の中だけで処理します', '—'])],
    ['要点の読み上げ', ...tts],
    ['Kebbiの案内・質問の声', 'ok', '収録した音声を再生します', '利用者の情報は送りません'],
    ['カメラでの脈拍推定', ...(s.rppg === 'gateway' ? ['ask', '外部解析を選んだ時だけ、契約先へ', '色の変化と時間の数字。映像は送りません'] : ['ok', '端末の中だけで処理します', '映像は保存も送信もしません'])],
    ['顔での確認', ...(s.face === 'gateway' ? ['ask', '契約した顔認証へ（ゲートウェイ経由）', '確認用の顔画像'] : ['ok', '使っていません', '—'])],
    ['記録の保存', 'ok', 'この端末の中（ブラウザの保存領域）', '別の端末とは同期しません'],
    ['画面の文字（フォント）', 'warn', 'Google Fonts から読み込みます', '記録の内容は送りません。接続元の情報は伝わります'],
  ];
}
/** 実証モードのデータの送り先。中継サーバーから届いた、今つながっている機能のとおりに出す。 */
export function pilotFlow(f) {
  const real = f.llm.mode === 'real', google = f.drive === 'google';
  return [
    ['話した声を文字にする', ...(f.stt === 'gateway' ? ['ask', '国内のさくらのAI Engine（whisper-large-v3-turbo）へ', '声そのもの。氏名も含まれます'] : f.stt === 'browser' ? ['warn', 'ブラウザの提供元の音声認識へ送られる場合があります（練習の時だけ）', '声そのもの'] : ['ok', '文字にはせず、録音だけを残します', '—'])],
    ['利用者ごとの仕分け・健康チェックの要点', ...(real ? ['ask', '国内のさくらのAI Engine（Weblab-MedLLM）へ', '氏名・住所などを伏せた文章'] : ['ok', f.llm.mode === 'mock' ? '擬似AIが処理します。外部のAIへは送りません' : '端末の中だけで処理します', '—'])],
    ['記録・録音・名簿・顔写真の保存', ...(google ? ['ask', '施設のGoogleドライブ（中継サーバー経由）', '申し送り・健康チェック・録音・操作ログ'] : ['ok', '練習用：この端末の中だけ', '—'])],
    ['お顔でのログイン', ...(google ? ['ask', '登録写真との照合は中継サーバーで行います', '顔から作った128個の数値。カメラの映像は送りません'] : ['ok', '練習用：この端末の中だけ', '—'])],
    ['カメラでの脈拍推定', 'ok', '端末の中だけで処理します', '映像は保存も送信もしません'],
    ['Kebbiの案内・質問の声', 'ok', '収録した音声を再生します', '利用者の情報は送りません'],
    ['要点の読み上げ', 'ok', '端末に入っている声だけを使います', '読み上げる文章'],
    ['画面の文字（フォント）', 'warn', 'Google Fonts から読み込みます', '記録の内容は送りません。接続元の情報は伝わります'],
  ];
}
const LEVEL = { ok: ['端末内', 'ok'], ask: ['契約先', 'blue'], warn: ['要確認', 'warn'] };

export async function trustView(body) {
  let unit = 'week';
  const site = app.session.site_id;
  const kasan = (await getMeta(`kasan:${site}`)) || {};
  const draw = () => {
    const s = loadSettings();
    const trend = editTrend(app.data.records, site, unit, unit === 'week' ? 8 : 6);
    const cats = editByCategory(app.data.records, site);
    const known = cats.some((c) => c.total);
    const flow = isPilot ? pilotFlow(features) : dataFlow(s, browserSttSupported());
    const warns = flow.filter((r) => r[1] === 'warn').length;
    mount(body,
      h('div.card', {}, h('div.card-head', {}, h('h2', {}, 'AI要約を職員が直した割合'), h('div.vt-toggle', { role: 'group', 'aria-label': '集計の単位' }, [['week', '週ごと'], ['month', '月ごと']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(unit === k), onclick: () => { unit = k; draw(); } }, l)))),
        rateBars(trend, { label: 'AI要約を職員が直した割合' }),
        h('p.muted', {}, '確定する時に、職員がAIの案を1文字でも直した申し送りの割合です。低いほど、そのまま使えています。ただし、確認せずに確定しても低くなるため、原文と見比べる手順と合わせて見てください。'),
        h('details', {}, h('summary', {}, '表で見る'), dataTable([unit === 'week' ? '週のはじめ（月曜）' : '月', '申し送り', '直した件数', '割合'], trend.map((r) => [r.label, `${r.total}件`, `${r.edited}件`, r.rate === null ? '—' : `${r.rate}%`])))),
      h('div.card', {}, h('h2', {}, 'どの項目を直しているか'), known ? dataTable(['項目', '件数', '直した件数', '割合'], cats.filter((c) => c.total).map((c) => [c.name, `${c.total}件`, `${c.edited}件`, `${c.rate}%`])) : h('p.muted', {}, 'この版から、AIの案と確定した内容を項目ごとに残します。新しく申し送りを保存すると、ここに出ます。')),
      h('div.card', {}, h('h2', {}, 'データの送り先（今の設定）'),
        warns ? h('p.caution', {}, icon('info', 18), h('span', {}, `端末や契約先の外へ出る可能性がある項目が${warns}つあります。本番で使う前に、設定か契約を見直してください。`)) : null,
        h('div.table-wrap', {}, h('table.records.static.flow', {}, h('thead', {}, h('tr', {}, ['すること', '区分', '送り先', '送る中身'].map((t) => h('th', { scope: 'col' }, t)))), h('tbody', {}, flow.map(([a, l, b, c]) => h('tr', {}, h('td', {}, h('b', {}, a)), h('td', {}, h('span.pill', { class: LEVEL[l][1] }, LEVEL[l][0])), h('td', {}, b), h('td', {}, c)))))),
        isPilot ? h('p.muted', {}, '送り先は、施設の管理者が「つなぎ先と端末」で決めます。この端末の設定では変えられません。') : h('label.check-row.strong', {}, h('input', { type: 'checkbox', checked: s.strictLocal, disabled: !app.session.admin, onchange: async (e) => { app.settings = saveSettings({ ...loadSettings(), strictLocal: e.target.checked }); await audit('settings_save', { strictLocal: e.target.checked }, app.session.staff_id); toast(e.target.checked ? 'ブラウザの音声認識を止めました。録音と文字入力は使えます' : 'ブラウザの音声認識を使えるようにしました'); draw(); } }),
          h('span', {}, h('b', {}, '声と文章を、ブラウザの提供元へ送らない'), h('br'), 'ブラウザの音声認識を止め、端末に入っている声だけで読み上げます。録音・文字入力・契約した外部APIは使えます。', app.session.admin ? '' : '（変更は管理者だけ）'))),
      h('div.card', {}, h('h2', {}, '線引き'), h('ul.plain', {}, ['診断・緊急度の判定はしません。「要フォロー」は、回答に気になる言葉があったか、問題なしと読み取れなかった目印です。', '脈拍・血圧などは参考値です。医療機器としての承認は取っていません。', 'AIの案は、職員が原文と見比べて確定するまで記録になりません。', '原文・AIの案・確定した内容・確定した人を、分けて残します。', 'このアプリに、海外のAIモデルへ利用者の情報を渡す設定はありません（ゲートウェイの接続先は導入時に確かめます）。ブラウザの音声認識は、上の表のとおりです。'].map((t) => h('li', {}, t)))),
      h('div.card', {}, h('h2', {}, '問い合わせの窓口'), h('p', {}, kasan.device?.contact || 'まだ決まっていません。関わる会社が複数でも、問い合わせと障害の一次窓口は1社に決めます。'), app.session.admin ? h('a.link', { href: '#/admin/kasan' }, '「加算レポート → 機器の説明資料」で入力する') : null));
  };
  draw();
  guide('trust_intro');
}
