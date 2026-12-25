// ご家族への連絡文：確定済みの記録から下書きを作り、職員が確かめてから渡す。自動では送らない。
import { h, mount, icon, toast, modal } from '../ui/dom.js';
import { app } from '../app.js';
import { audit } from '../store.js';
import { familyNote, noteCautions, NOTE_ITEMS } from '../core/family-note.js';
import { jstStamp } from '../core/csv.js';
import { copyText, printSheet } from '../ui/print.js';
import { guide, stop as stopGuide } from '../adapters/concierge.js';
import { face, backLink } from './shared.js';

export function familyView(main, rid, visitDay) {
  const res = app.resident(rid);
  if (!res) return app.go('/visit');
  const all = app.data.records.filter((r) => r.type === 'handover' && r.resident_id === rid && r.site_id === res.site_id);
  const dayOf = (r) => jstStamp(r.visit?.start_at || r.recorded_at).slice(0, 10);
  const days = [...new Set(all.map(dayOf))].filter(Boolean).sort().reverse();
  if (visitDay && !days.includes(visitDay)) {
    mount(main, backLink('#/visit', '訪問・通所の記録'), h('p.err', { role: 'alert' }, '選択した日の記録が見つかりません。'));
    return;
  }
  const st = { day: visitDay || days[0], keys: NOTE_ITEMS.filter((i) => i.on).map((i) => i.key), style: 'polite', text: '', checked: false, touched: false };
  const body = h('div.block');
  const site = (app.site()?.name || '').replace('（架空）', '');
  const list = () => all.filter((r) => dayOf(r) === st.day);
  const make = () => { st.text = familyNote({ resident: res, residents: app.residentsHere(), records: list(), siteName: site, keys: st.keys, style: st.style, staffName: app.me()?.display_name.split(' ')[0] }); st.checked = false; st.touched = false; };

  async function regenerate(patch) {
    if (st.touched) {
      const ok = await modal('連絡文を作り直しますか？',
        h('p', {}, '手で修正した内容は消えます。残す場合は「編集を続ける」を選んでください。'),
        [{ label: '編集を続ける', value: false }, { label: '作り直す', value: true, kind: 'primary' }]);
      if (!ok || !body.isConnected) return;
    }
    Object.assign(st, patch);
    make();
    draw();
  }
  function change(field, el) {
    const value = el.value;
    el.value = st[field];
    regenerate({ [field]: value });
  }
  function edit(e) {
    st.text = e.target.value;
    st.touched = true;
    st.checked = false;
    const box = body.querySelector('.scan-confirm input');
    box.checked = false;
    box.disabled = !st.text.trim();
    body.querySelectorAll('.row-actions button').forEach(button => { button.disabled = true; });
  }

  async function deliver(how) {
    if (!st.checked || !st.text.trim()) return;
    if (how === 'copy') { if (!await copyText(st.text)) return toast('コピーできませんでした。文章を長押しして選んでください。', 'error'); toast('コピーしました。連絡帳アプリなどに貼り付けてください'); }
    if (how === 'share') { try { await navigator.share({ text: st.text }); } catch (e) { if (e.name !== 'AbortError') toast('共有できませんでした。コピーを使ってください。', 'error'); return; } }
    if (how === 'print') printSheet(`連絡文_${st.day}`, h('div.sheet.letter', {}, h('p', { style: { whiteSpace: 'pre-wrap' } }, st.text)));
    await audit('family_note', { resident_id: rid, day: st.day, how }, app.session.staff_id);
  }
  function draw() {
    if (!days.length) { mount(body, h('div.card', {}, h('p', {}, '確定した申し送りがまだありません。先に記録を保存してください。'), h('a.btn.primary', { href: '#/visit' }, '記録する'))); return; }
    const has = (k) => list().some((r) => r.items?.[k]);
    const cautions = noteCautions(list(), st.keys);
    mount(body,
      h('section.card', {}, h('div.note-controls', {},
        h('label.field', {}, h('span', {}, 'いつの記録から'), h('select', { onchange: e => change('day', e.target) }, days.map((d) => h('option', { value: d, selected: d === st.day }, d.replace(/-/g, '/'))))),
        h('label.field', {}, h('span', {}, '文章の形'), h('select', { onchange: e => change('style', e.target) }, [['polite', 'ていねいな手紙の形'], ['short', '連絡帳の短い形']].map(([k, l]) => h('option', { value: k, selected: st.style === k }, l))))),
        h('div.field', {}, h('span', {}, '伝える項目'), h('div.chips', {}, NOTE_ITEMS.map((i) => h('button.chip-btn', { type: 'button', disabled: !has(i.key), class: st.keys.includes(i.key) && has(i.key) ? 'on' : '', 'aria-pressed': String(st.keys.includes(i.key)), onclick: () => regenerate({ keys: st.keys.includes(i.key) ? st.keys.filter(k => k !== i.key) : [...st.keys, i.key] }) }, i.head)))),
        cautions.map((c) => h('p.caution', {}, icon('info', 18), h('span', {}, h('b', {}, `${c.head}：`), c.hold)))),
      h('section.card', {}, h('h2', {}, '連絡文の下書き'),
        h('textarea.note-text', { rows: 12, 'aria-label': '連絡文', value: st.text, oninput: edit }),
        h('details.src', {}, h('summary', {}, 'もとの記録と見比べる'), list().map((r) => h('p', {}, `${app.staffName(r.staff_id)}：${(r.confirmed_text || '').replace(/\n/g, '／')}`))),
        h('label.scan-confirm', {}, h('input', { type: 'checkbox', checked: st.checked, disabled: !st.text.trim(), onchange: (e) => { st.checked = e.target.checked && !!st.text.trim(); draw(); } }), 'もとの記録と見比べ、ご家族に伝えてよい内容だと確かめました。'),
        h('div.row-actions', {},
          h('button.btn.primary', { type: 'button', disabled: !st.checked, onclick: () => deliver('copy') }, icon('copy', 18), 'コピー'),
          navigator.share ? h('button.btn.ghost', { type: 'button', disabled: !st.checked, onclick: () => deliver('share') }, icon('mail', 18), '共有') : null,
          h('button.btn.ghost', { type: 'button', disabled: !st.checked, onclick: () => deliver('print') }, icon('print', 18), '印刷'))));
  }
  if (days.length) make();
  mount(main, backLink('#/visit', '訪問・通所の記録'),
    h('section.res-head.card', {}, face(res, 56), h('div', {}, h('h1', {}, `${res.display_name}さん`), h('p', {}, 'ご家族への連絡文。アプリからは送りません。'))), body);
  draw();
  guide('family_intro');
  return () => stopGuide();
}
