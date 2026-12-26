import { h } from './dom.js';

export const kebbiImage = () => h('img', { src: 'assets/img/kebbi-guide.webp', alt: '', width: '640', height: '640' });

export function createAvatar({ size = 230 } = {}) {
  const mouth = h('ellipse', { svg: true, cx: '620', cy: '429', rx: '30', ry: '0', fill: '#32e4ff' });
  const face = h('div.kebbi-face', {}, kebbiImage(),
    h('svg', { viewBox: '0 0 1254 1254', 'aria-hidden': 'true' }, mouth,
      h('circle.av-ring', { svg: true, cx: '612', cy: '870', r: '76' })));
  const el = h('div.avatar.idle', { style: { width: size + 'px' } },
    face, h('span.avatar-name', {}, 'Kebbi'));

  function setMouth(value) {
    const radius = Math.round(Math.max(0, Math.min(1, value)) * 25);
    if (mouth.ry.baseVal.value !== radius) mouth.setAttribute('ry', String(radius));
  }
  function setState(state) {
    el.className = 'avatar ' + state;
    if (state !== 'speaking') setMouth(0);
  }
  return { el, setMouth, setState, destroy: () => setState('idle') };
}
