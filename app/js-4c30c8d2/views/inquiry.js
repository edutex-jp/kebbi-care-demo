// 導入のご相談・アンケート：ログインなしで開ける。答えは画面の中だけに持ち、送信を押した時だけ Googleフォームへ送る。
// 届いた回答は、Googleフォーム側の設定（tools/google-form）で担当者へメールされる。
import { h, mount, icon } from '../ui/dom.js';
import { app } from '../app.js';
import { GROUPS, QUESTIONS, OTHER, INQUIRY_TO, FORM, normalize, validate, answerText, toFormEntries, mailtoUrl } from '../core/inquiry.js';

let raw = {}; // 画面を移っても残し、端末には保存しない（実在の方の連絡先のため）
let step = 0;

export function inquiryView(main) {
  const body = h('div');
  let errors = {};
  let disposed = false;

  const set = (id, v) => { raw[id] = v; if (errors[id]) { delete errors[id]; const e = body.querySelector(`#err-${id}`); if (e) e.textContent = ''; body.querySelector(`[data-q="${id}"]`)?.classList.remove('bad'); } };
  const goto = (n) => { step = n; errors = {}; draw(); window.scrollTo(0, 0); body.querySelector('h2')?.focus({ preventScroll: true }); };

  function choices(q) {
    const many = q.type === 'many';
    const list = q.other ? [...q.options, OTHER] : q.options;
    const extra = q.other ? h('input.q-other', { type: 'text', maxlength: 200, value: raw[`${q.id}_other`] || '', placeholder: '内容を書いてください', 'aria-label': `${q.label}：その他の内容`, oninput: (e) => { raw[`${q.id}_other`] = e.target.value; } }) : null;
    const isOn = (o) => (many ? (raw[q.id] || []).includes(o) : raw[q.id] === o);
    const syncOther = () => { if (extra) { extra.hidden = !isOn(OTHER); if (extra.hidden) raw[`${q.id}_other`] = extra.value = ''; } };
    const wrap = h('div.q-options', { class: q.consent ? 'consent' : '' }, list.map((o) => h('label.q-option', {},
      h('input', { type: many ? 'checkbox' : 'radio', name: `q-${q.id}`, value: o, checked: isOn(o),
        // 任意の設問なので、選んだものをもう一度押すと取り消せる
        onclick: (e) => { if (!many && raw[q.id] === o) { e.target.checked = false; set(q.id, ''); syncOther(); } },
        onchange: (e) => {
          if (many) set(q.id, e.target.checked ? [...(raw[q.id] || []), o] : (raw[q.id] || []).filter((x) => x !== o));
          else if (e.target.checked) set(q.id, o);
          syncOther();
          if (o === OTHER && e.target.checked) extra.focus();
        } }), h('span', {}, o))), extra);
    syncOther();
    return wrap;
  }
  function field(q) {
    const mark = q.required ? h('em.must', {}, '必須') : null;
    const err = h('p.err.q-err', { id: `err-${q.id}`, role: 'alert' }, errors[q.id] || '');
    const help = q.help ? h('p.q-help', { id: `help-${q.id}` }, q.help) : null;
    const cls = { class: errors[q.id] ? 'bad' : '', 'data-q': q.id };
    if (['one', 'many'].includes(q.type)) return h('fieldset.q', cls, h('legend', {}, q.label, mark), help, choices(q), err);
    const common = { id: `q-${q.id}`, value: raw[q.id] || '', maxlength: q.max, 'aria-describedby': `${help ? `help-${q.id} ` : ''}err-${q.id}`, 'aria-required': q.required ? 'true' : null, oninput: (e) => set(q.id, e.target.value) };
    const input = q.type === 'long' ? h('textarea', { ...common, rows: 5 })
      : q.type === 'select' ? h('select', { id: common.id, onchange: (e) => set(q.id, e.target.value) }, h('option', { value: '' }, '選んでください'), q.options.map((o) => h('option', { value: o, selected: raw[q.id] === o }, o)))
        : h('input', { ...common, type: q.type, autocomplete: q.auto, inputmode: q.type === 'tel' ? 'tel' : q.type === 'email' ? 'email' : null });
    return h('div.q', cls, h('label', { for: common.id }, q.label, mark), help, input, err);
  }

  function check(ids) {
    const all = validate(collect());
    errors = Object.fromEntries(Object.entries(all).filter(([id]) => ids.includes(id)));
    const first = QUESTIONS.find((q) => errors[q.id]);
    if (!first) return true;
    // 別の画面にある項目の時は、その画面へ戻す
    const at = GROUPS.findIndex((g) => g.id === first.group);
    const keep = errors;
    if (at !== step) { step = at; }
    errors = keep;
    draw();
    const el = body.querySelector(`[data-q="${first.id}"]`);
    el?.querySelector('input, select, textarea')?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center' });
    return false;
  }
  const collect = () => normalize(raw);
  const idsOf = (g) => QUESTIONS.filter((q) => q.group === g).map((q) => q.id);

  function draw() {
    const g = GROUPS[step];
    const last = step === GROUPS.length - 1;
    main.querySelector('.inquiry')?.classList.toggle('going', step > 0);
    mount(body,
      h('ol.q-steps', { 'aria-label': '進み具合' }, GROUPS.map((x, i) => h('li', { class: i < step ? 'done' : i === step ? 'now' : '', 'aria-current': i === step ? 'step' : null }, h('span', {}, i < step ? icon('check', 16) : String(i + 1)), x.title))),
      h('form.card.q-form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); if (!last) { if (check(idsOf(g.id))) goto(step + 1); } else if (check(QUESTIONS.map((q) => q.id))) send(); } },
        h('h2', { tabindex: '-1' }, g.title), h('p.muted', {}, g.note),
        QUESTIONS.filter((q) => q.group === g.id).map(field),
        h('div.q-nav', {},
          step ? h('button.btn', { type: 'button', onclick: () => goto(step - 1) }, icon('back', 18), '戻る') : null,
          h('button.btn.primary.big', { type: 'submit' }, last ? [icon('mail', 20), '送信する'] : ['次へ', icon('next', 18)])),
        step === 0 ? h('button.link.q-skip', { type: 'button', onclick: () => { if (check(idsOf(g.id))) goto(2); } }, '施設の状況は書かずに、相談だけ送る') : null));
  }

  /** 送信：画面の中の枠に、Googleフォームの受付画面をそのまま出す（届いたかどうかを、アプリの推測で書かない）。 */
  function send() {
    main.querySelector('.inquiry')?.classList.add('going');
    const answers = collect();
    const mail = h('a.btn', { href: mailtoUrl(answers) }, icon('mail', 18), 'メールソフトで送る');
    if (navigator.onLine === false) {
      mount(body, h('section.card', { role: 'alert' }, h('h2', { tabindex: '-1' }, 'つながっていないため、まだ送っていません'), h('p', {}, '電波のある所で、もう一度「送信する」を押してください。入力した内容は残っています。'), h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: () => goto(2) }, '入力に戻る'), mail)));
      return;
    }
    const name = `gform-${Date.now()}`;
    const state = h('p.q-state', { role: 'status' }, h('span.spinner.small'), '送信しています…');
    const frame = h('iframe.q-frame', { name, title: 'Googleフォームの受付結果', src: 'about:blank' });
    const form = h('form', { method: 'post', action: `${FORM.base}/formResponse?embedded=true`, target: name, 'accept-charset': 'UTF-8', hidden: true },
      toFormEntries(answers, FORM.entries).map(([k, v]) => h('input', { type: 'hidden', name: k, value: v })), h('input', { type: 'hidden', name: 'fvv', value: '1' }), h('input', { type: 'hidden', name: 'pageHistory', value: '0' }));
    const again = h('div.row-actions', {}, h('button.btn', { type: 'button', onclick: () => goto(2) }, icon('back', 18), '入力に戻る'), mail);
    let sent = false;
    const slow = setTimeout(() => { if (!disposed) mount(state, '時間がかかっています。下の枠に「送信を受け付けました」と出ない時は、メールソフトで送ってください。'); }, 15000);
    frame.addEventListener('load', () => {
      if (!sent || disposed) return;
      clearTimeout(slow);
      mount(state, '下の枠に「送信を受け付けました」と出ていれば完了です。赤い字の案内が出ている時は、入力に戻って直してください。');
    });
    mount(body, h('section.card.q-done', {}, h('h2', { tabindex: '-1' }, '送信の結果'), state, frame, form,
      h('details', {}, h('summary', {}, '送った内容を見る'), h('dl.q-list', {}, QUESTIONS.filter((q) => answers[q.id] && !q.consent).map((q) => [h('dt', {}, q.label.replace(/（複数選べます）/, '')), h('dd', {}, answerText(answers[q.id]))]))),
      h('p.muted', {}, `枠に受付の表示が出ない時は、同じ内容をメールで送れます（宛先 ${INQUIRY_TO}）。`), again,
      h('a.link', { href: app.session ? '#/home' : '#/about' }, app.session ? 'ホームへ戻る' : '導入のご案内へ戻る')));
    window.scrollTo(0, 0);
    body.querySelector('h2').focus({ preventScroll: true });
    sent = true;
    form.submit();
  }

  mount(main, h('div.about.inquiry', {},
    h('a.back', { href: '#/about' }, icon('back', 18), '導入のご案内へ'),
    h('header.about-hero', {}, h('p.kicker', {}, '導入のご相談・アンケート'), h('h1', {}, '施設に合う始め方を、', h('br'), '一緒に考えます。'),
      h('p', {}, '2〜3分で終わります。回答は担当者（Edutex株式会社）に届き、ご記入のメールアドレスへご連絡します。')),
    h('p.demo-note', {}, icon('shield', 16), h('span', {}, 'ここに書いた内容は、「送信する」を押すまで端末の外に出ません。デモの記録（架空）は送りません。')),
    body,
    h('p.muted.q-direct', {}, 'うまく動かない時は、', h('a.link', { href: `${FORM.base}/viewform`, target: '_blank', rel: 'noopener noreferrer' }, 'Googleフォームを直接開く'), 'こともできます。')));
  draw();
  return () => { disposed = true; };
}
