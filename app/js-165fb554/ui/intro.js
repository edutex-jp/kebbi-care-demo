import { h, mount, icon } from './dom.js';

// 音声は別の案内プレイヤーから。電力節約時などの自動再生拒否にも対応。
export function intro() {
  const video = h('video.hero-video', { muted: true, playsinline: true, loop: true,
    preload: 'metadata', poster: 'assets/video/intro-poster.jpg', 'aria-hidden': 'true' });
  video.defaultMuted = true;
  video.playsInline = true;
  const button = h('button.movie-toggle', { type: 'button' });
  const frame = h('div.intro-film', {}, video, button);
  function label(playing) {
    button.setAttribute('aria-label', playing ? '紹介動画を一時停止' : '紹介動画を再生');
    mount(button, playing ? h('span.pause-symbol', { 'aria-hidden': 'true' }) : icon('play', 16), playing ? '一時停止' : '動画を再生');
  }
  function fallback() {
    video.hidden = true;
    button.setAttribute('aria-label', '紹介動画を再読み込み');
    mount(button, icon('sync', 16), '動画を再読込');
  }
  const play = () => {
    video.hidden = false;
    if (video.error || !video.src) video.src = 'assets/video/intro.mp4';
    video.play().catch(() => video.error ? fallback() : label(false));
  };
  button.onclick = () => video.paused || video.error ? play() : video.pause();
  video.onplaying = () => { video.hidden = false; label(true); };
  // Chrome では通信エラーの直後に pause も届くため、再読込ボタンを維持する。
  video.onpause = () => video.error ? fallback() : label(false);
  video.onerror = fallback;
  label(false);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const pause = () => video.pause();
  const visibility = () => { if (document.hidden) pause(); };
  document.addEventListener('visibilitychange', visibility);
  motion.addEventListener?.('change', pause);
  requestAnimationFrame(() => {
    if (frame.isConnected && !motion.matches && !document.hidden && !video.src) play();
  });
  return { frame, dispose() {
    motion.removeEventListener?.('change', pause);
    document.removeEventListener('visibilitychange', visibility);
    pause();
    video.removeAttribute('src');
    video.load();
  } };
}
