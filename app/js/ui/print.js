// 印刷・PDF保存。画面とは別に、紙に出す部分だけを組んで印刷する。
import { h } from './dom.js';

export function printSheet(title, content, { landscape = false } = {}) {
  document.getElementById('print-root')?.remove();
  const node = content instanceof Node ? content.cloneNode(true) : h('div', {}, content);
  node.querySelectorAll('button, .no-print').forEach((b) => b.remove());
  const root = h('div', { id: 'print-root', class: landscape ? 'landscape' : '' }, node);
  document.body.append(root);
  // iPhone は印刷画面を閉じた合図が早く届くことがあるため、組んだ紙面は次の印刷まで残す（画面には出ない）
  const before = document.title;
  document.title = title;
  window.addEventListener('afterprint', () => { document.title = before; }, { once: true });
  window.print();
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 下の方法を試す */ }
  const area = h('textarea', { value: text, readonly: true, style: { position: 'fixed', opacity: '0', top: '0' } });
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* noop */ }
  area.remove();
  return ok;
}
