import { start } from './app.js';

if (window.edutexDemoActive) start().catch((e) => {
  console.error(e);
  const el = document.getElementById('app');
  el.textContent = '';
  const p = document.createElement('p');
  p.className = 'boot-error';
  p.textContent = `起動できませんでした：${e.message}（プライベートブラウズではデータを保存できない場合があります）`;
  el.appendChild(p);
});
