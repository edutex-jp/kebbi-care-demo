// はじめての人向けの「3分で体験」。順番に押すと、価値が分かる所まで進める。進み具合はこの端末だけに残す。
import { h, icon } from './dom.js';
import { loadSettings } from '../settings.js';
import { planHas } from '../core/plans.js';

const KEY = 'kcm.tour.v1';
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const write = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* 保存できない環境では毎回出す */ } };
export const tourDone = (id) => { const s = read(); if (!s[id]) write({ ...s, [id]: 1 }); };
export const tourReset = () => write({});

const STEPS = [
  ['handoff', '#/phone/handoff', 'mic', '申し送りを話す', '「デモ」を押して再生し、AIで仕分けて確定・保存'],
  ['receive', '#/phone/receive', 'ear', '申し送りを受け取る', '職員の声で聞き、「受け取りました」を押す'],
  ['health', '#/tablet', 'tablet', '健康チェック', 'Kebbiの質問に、声かボタンで答える', 'health'],
  ['visit', '#/visit', 'home', '訪問・通所の記録', '記録から、ご家族への連絡文まで作る'],
  ['report', '#/admin/kasan', 'doc', '加算レポート', '記録が、委員会の資料と報告の数字になる'],
];

export function tourCard(onClose) {
  const state = read();
  if (state.closed) return null;
  const plan = loadSettings().plan;
  const steps = STEPS.filter(([, , , , , feature]) => !feature || planHas(plan, feature));
  const done = steps.filter(([id]) => state[id]).length;
  const next = steps.find(([id]) => !state[id]);
  const card = h('section.card.tour', { 'aria-label': '3分で体験' },
    h('div.card-head', {}, h('h2', {}, icon('sparkle', 20), done === steps.length ? 'ひととおり体験しました' : '3分で体験'),
      h('span.pill', {}, `${done}／${steps.length}`),
      h('button.btn.ghost.small', { type: 'button', onclick: () => { write({ ...read(), closed: 1 }); card.remove(); onClose?.(); } }, icon('x', 16), '閉じる')),
    h('ol.tour-steps', {}, steps.map(([id, href, ic, title, text], i) => h('li', { class: state[id] ? 'done' : next?.[0] === id ? 'now' : '' },
      h('a', { href }, h('span.tour-no', {}, state[id] ? icon('check', 18) : String(i + 1)),
        h('span.tour-text', {}, h('b', {}, icon(ic, 18), title), h('small', {}, text)), icon('next', 18, 'chev'))))),
    done === steps.length ? h('div.tour-next', {}, h('p', {}, 'お試しいただき、ありがとうございます。施設で使ってみたい方は、アンケート（2〜3分）からご相談ください。'), h('div.row-actions', {}, h('a.btn.primary', { href: '#/contact' }, icon('mail', 18), '導入を相談する'), h('a.btn', { href: '#/about' }, '検討用の資料を見る'))) : null);
  return card;
}
