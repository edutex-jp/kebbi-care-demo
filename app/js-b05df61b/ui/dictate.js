// 文章の欄に、声で入れるボタン。声を文字にできない端末では、キーボードのマイクを案内する。
import { h, mount, icon, toast } from './dom.js';
import { createListener, browserSttAvailable, stopSpeaking } from '../adapters/speech.js';
import { appendFinal } from '../core/stt-merge.js';
import { loadSettings } from '../settings.js';
import { stop as stopGuide } from '../adapters/concierge.js';
import { keepAwake } from './wake-lock.js';

export const canDictate = () => browserSttAvailable() || loadSettings().stt === 'gateway';
/** area に声の文字を足していくボタン。戻り値 { el, stop }。画面を閉じる時に stop を呼ぶ。 */
export function dictate(area, label = '声で入れる') {
  let on = null, last = null, awake = null;
  const live = h('span.dictate-live', { 'aria-live': 'polite' });
  const btn = h('button.btn', { type: 'button', onclick: () => (on ? stop() : start()) });
  const draw = () => { btn.classList.toggle('danger', !!on); btn.setAttribute('aria-pressed', String(!!on)); mount(btn, icon(on ? 'stop' : 'mic', 20), on ? '話し終わる' : label); if (!on) live.textContent = ''; };
  function stop() { const l = on; if (!l) return; on = null; awake?.(); awake = null; Promise.resolve(l.stop()).catch(() => {}); draw(); }
  async function start() {
    stopGuide(); stopSpeaking();
    last = null;
    const l = createListener({
      onInterim: (t) => { if (on === l) live.textContent = t; },
      onFinal: (t) => { const m = appendFinal(area.value, t, last); area.value = m.text; last = m.prev; live.textContent = ''; area.dispatchEvent(new Event('input', { bubbles: true })); },
      onError: (m) => { toast(m, 'error'); if (on === l) stop(); },
    });
    if (l.engine === 'manual') return toast('この端末では声を文字にできません。キーボードのマイクを使うか、文字で入れてください。', 'error');
    on = l; awake = keepAwake(); draw();
    try { await l.start(); } catch (e) { stop(); toast(`マイクを使えません：${e.message}`, 'error'); }
  }
  draw();
  return { el: canDictate() ? h('div.dictate', {}, btn, live) : h('p.muted.dictate', {}, 'キーボードのマイクでも入れられます。'), stop };
}
