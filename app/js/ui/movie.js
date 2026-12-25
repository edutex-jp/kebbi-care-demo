// 世界観の紹介動画（YouTube・限定公開）。押すまで YouTube にはつながない（通信量と、閲覧情報の送信を抑えるため）。
import { h, mount, icon, modal } from './dom.js';
import { stop as stopGuide } from '../adapters/concierge.js';

const ID = 'ZZ-jwRLr9oY';
export const MOVIE_URL = `https://youtu.be/${ID}`;

function player() {
  // このアプリは参照元を送らない設定のため、埋め込みだけ参照元（サイト名のみ）を送る。送らないと YouTube がエラー153で再生しない。
  return h('iframe.world-frame', { title: '紹介動画「Kebbi Care 活用イメージ」', referrerpolicy: 'strict-origin-when-cross-origin',
    allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true,
    src: `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&playsinline=1&rel=0&hl=ja` });
}

export function worldMovie(playNow = false) {
  const stage = h('div.world-stage');
  const start = () => {
    stopGuide();
    if (navigator.onLine === false) {
      mount(stage, h('div.world-offline', { role: 'status' }, h('p', {}, '動画は通信が必要です。つながる場所で、もう一度お試しください。'), h('button.btn', { type: 'button', onclick: poster }, '戻る')));
      return;
    }
    const frame = player();
    mount(stage, frame);
    if (!playNow) frame.focus();
  };
  const poster = () => mount(stage, h('button.world-poster', { type: 'button', 'aria-label': '紹介動画「Kebbi Care 活用イメージ」を再生', onclick: start }, h('img', { src: 'assets/video/world-poster.webp', width: '960', height: '540', alt: '', decoding: 'async' }), h('span.world-play', {}, icon('play', 26), '動画を見る（30秒）')));
  if (playNow) start(); else poster();
  return h('figure.world', {}, stage,
    h('figcaption.muted', {}, '映像はAI生成によるイメージです。バイタル測定は体験用のデモで、診断や治療には使えません。再生すると YouTube につながります。',
      h('a.link', { href: MOVIE_URL, target: '_blank', rel: 'noopener noreferrer' }, 'YouTubeで開く')));
}
/** 押したらすぐ再生する窓。閉じると動画も止まる。 */
export const openMovie = () => modal('動画で見る Kebbi Care', worldMovie(true), [{ label: '閉じる', kind: 'primary', value: null }]);
