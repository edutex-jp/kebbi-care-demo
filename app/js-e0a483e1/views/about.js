// 導入をお考えの方へ：ログインしなくても開ける紹介ページ。確認できない効果や対応は書かない。
import { h, mount, icon, toast } from '../ui/dom.js';
import { app } from '../app.js';
import { PLANS, planOf } from '../core/plans.js';
import { RULES } from '../core/kasan.js';
import { loadSettings, saveSettings } from '../settings.js';
import { startDemo } from '../ui/demo-start.js';
import { moneyCard, ruleNote } from './kasan.js';
import { stop as stopGuide } from '../adapters/concierge.js';
import { worldMovie } from '../ui/movie.js';
import { APP_VERSION } from '../version.js';

const FLOW = [
  ['mic', '話す', '申し送りも訪問の記録も、区切らずそのまま話します。'],
  ['sparkle', '仕分ける', '利用者ごと・7項目に分け、迷う所だけ職員が確かめます。'],
  ['ear', '受け取る', '次の職員が、本人の声か要点の読み上げで受け取ります。'],
  ['plug', '書き出す', '介護ソフトに合わせたCSVにして、二重入力をなくします。'],
  ['doc', '報告に使う', '同じ記録が、委員会の資料と加算の報告の数字になります。'],
];
const FAQ = [
  ['Kebbi（ロボット）がなくても使えますか？', 'はい。スマホ1台から始められます。共用タブレットを足すと健康チェックが、Kebbi本体を足すと声かけの役割を広げられます。'],
  ['いま使っている介護ソフトとつながりますか？', 'CSVで渡せます。列・見出し・利用者コード・文字コードを合わせて保存できます。各社の取り込みの様式は多くが公開されていないため、導入の前に1件試して確かめます。APIでの自動連携は、介護ソフトの会社との契約が必要です。'],
  ['生産性向上推進体制加算は取れますか？', 'このアプリだけでは判断できません。AIの文書作成補助ツールを対象の機器に加える案が示されていますが、まだ確定していません。加算には、委員会の開催や業務改善の継続なども必要です。'],
  ['電波が弱い所でも使えますか？', '画面・記録・下書きの保存は、つながらなくても動きます。声を文字にする機能は、多くの端末で通信が必要です。つながらない時は、録音と文字入力で続けられます。'],
  ['録音や記録はどこに残りますか？', 'このデモでは、お使いの端末の中だけに残ります。本番では国内のサーバーに保存し、施設ごとに権限を分ける構成にします（未実装）。'],
];

export function aboutView(main) {
  const loggedIn = !!app.session;
  const plans = h('div.plan-grid');
  const drawPlans = () => {
    const now = planOf(loadSettings().plan).id;
    mount(plans, PLANS.map((p) => h('article.card.plan', { class: p.id === now ? 'on' : '' }, h('p.plan-device', {}, p.device), h('h3', {}, p.name), h('p.muted', {}, p.target), h('ul', {}, p.points.map((t) => h('li', {}, icon('check', 16), t))),
      h('p.plan-price', {}, '料金：未定'),
      h('button.btn', { type: 'button', class: p.id === now ? 'primary' : 'ghost', 'aria-pressed': String(p.id === now), onclick: () => { app.settings = saveSettings({ ...loadSettings(), plan: p.id }); toast(`${p.name}の範囲で表示します`); drawPlans(); } }, p.id === now ? 'この範囲で表示中' : 'この範囲で試す'))));
  };
  const cta = () => h('div.row-actions', {}, loggedIn ? h('a.btn.primary.big', { href: '#/home' }, 'ホームへ戻る') : h('button.btn.primary.big', { type: 'button', onclick: startDemo }, icon('play', 22), 'ログインせずに体験する'), h('a.btn.ghost.big', { href: '#/contact' }, icon('mail', 20), '導入を相談する'), h('a.btn.ghost.big', { href: '#/install' }, icon('phone', 20), 'スマホに入れる'));
  mount(main, h('div.about', {},
    h('a.back', { href: loggedIn ? '#/home' : '#/login' }, icon('back', 18), '戻る'),
    h('header.about-hero', {}, h('p.kicker', {}, '導入をお考えの方へ'), h('h1', {}, '話した記録が、そのまま引き継ぎと報告になる。'),
      h('p', {}, '申し送り・訪問の記録・健康チェックを1か所に集め、介護ソフトへの書き出しと、加算の委員会・報告の書類づくりまでつなげます。スマホ1台から始められます。'), cta()),
    h('section', {}, h('h2', {}, '動画で見る Kebbi Care'), worldMovie()),
    h('section', {}, h('h2', {}, '1回話すだけで、5つの仕事がつながる'), h('ol.about-flow', {}, FLOW.map(([ic, t, d]) => h('li', {}, h('span.flow-ic', {}, icon(ic, 24)), h('b', {}, t), h('p', {}, d))))),
    h('section', {}, h('h2', {}, '使う端末に合わせて3つの範囲'), h('p.muted', {}, '選ぶと、アプリの画面がその範囲に変わります。いつでも戻せます。'), plans),
    h('section', {}, h('h2', {}, '費用対効果を試算する'), moneyCard()),
    h('section', {}, h('h2', {}, '制度の動き'), ruleNote(),
      h('div.card', {}, h('ul.plain', {}, h('li', {}, h('b', {}, '対象の機器'), '　文書作成補助ツール（AI等によるものを含む）を加える案。AIを使う場合は「AI事業者ガイドライン」を守ることが求められます。'), h('li', {}, h('b', {}, '対象のサービス'), '　訪問系・通所系・多機能系・居宅介護支援などに広げる案。'), h('li', {}, h('b', {}, '記録'), '　加算（Ⅰ）（Ⅱ）とも「生産性向上の取り組みの過程がわかる記録」を求める案。'), h('li', {}, h('b', {}, '委員会'), '　加算を取らない居宅サービスにも設置と開催を義務付ける案（令和12年度改定の施行まで経過措置）。')),
        h('p.muted', {}, `確認日 ${RULES.checked}。出典：`), h('ul.sources', {}, RULES.sources.map(([t, u]) => h('li', {}, h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, t)))))),
    h('section', {}, h('h2', {}, 'よくある質問'), FAQ.map(([q, a]) => h('details.card.faq', {}, h('summary', {}, q), h('p', {}, a)))),
    h('section.card.consult', {}, h('h2', {}, '導入のご相談'), h('p', {}, '施設の規模、Wi-Fiや端末の状況、お使いの介護ソフトをお聞きし、始め方をご提案します。まだ検討の前でも構いません（2〜3分）。'), h('a.btn.primary.big', { href: '#/contact' }, icon('mail', 22), '導入を相談する')),
    h('section.card.poc', {}, h('h2', {}, 'いまの段階'), h('p', {}, 'これはPoC（検証用）のデモです。架空のデータで動きます。実在の方の氏名・音声・測定値は入れないでください。施設ごとの本番の認証、国内サーバーでの共有、監査、医療機器としての承認は、まだ備えていません。'), h('p.muted', {}, `版 ${APP_VERSION}`), cta())));
  drawPlans();
  return () => stopGuide();
}
