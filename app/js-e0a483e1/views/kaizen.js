// 困りごと・話し合い：困りごとを集める → 課題を決める → 小グループで話し合う → 計画 → 結果 → レポート。
// ISO の「計画・実行・確認・改善」と、厚生労働省の改善活動の手順に沿って残す。まとめるのは人で、AIは使わない。
import { h, mount, icon, toast, fmt, modal } from '../ui/dom.js';
import { app } from '../app.js';
import { uid, saveNotes, audit } from '../store.js';
import { THEMES, STAGES, stageName, themeOf } from '../core/minutes.js';
import { printSheet } from '../ui/print.js';
import { dictate } from '../ui/dictate.js';
import { guide, stop as stopGuide } from '../adapters/concierge.js';
import { jstStamp } from '../core/csv.js';

const site = () => app.session.site_id;
const me = () => app.session.staff_id;
const topics = () => (app.data.notes?.topics || []).filter((t) => t.site_id === site());
const voicesOf = (id, step) => (app.data.notes?.voices.get(id) || []).filter((v) => v.site_id === site() && (!step || v.step === step));
const save = async (rows, message) => { try { await saveNotes(rows); await app.refresh(); if (message) toast(message); return true; } catch (e) { toast(e.message || '保存できませんでした。', 'error'); return false; } };
const who = (v) => (v.hide ? '名前なし' : app.staffName(v.by));

// ---------------------------------------------------------------- 一覧
export function kaizenView(main, quiet = false) {
  const redraw = () => kaizenView(main, true);
  const inbox = voicesOf('inbox', 'trouble');
  const used = new Set(topics().flatMap((t) => t.troubles || []));
  const open = inbox.filter((v) => !used.has(v.id)).reverse();
  const picked = new Set();
  const area = h('textarea', { rows: 3, maxlength: 2000, 'aria-label': '困っていること', placeholder: '例：夕方の記録に時間がかかり、残業になることが多い' });
  const hide = h('input', { type: 'checkbox' });
  const talk = dictate(area, '話して入れる');
  const groups = THEMES.map(([k, l]) => [k, l, open.filter((v) => themeOf(v.text)[0] === k)]).filter(([, , vs]) => vs.length);
  const makeBtn = h('button.btn.primary.big', { type: 'button', disabled: true, onclick: async () => {
    const chosen = open.filter((v) => picked.has(v.id));
    const title = h('input', { type: 'text', maxlength: 200, value: `${themeOf(chosen[0].text)[1]}の困りごとを減らす`, 'aria-label': '課題の題名' });
    if (!await modal('課題にする', h('div', {}, h('p', {}, `選んだ${chosen.length}件の困りごとから、何をよくするかを1つ決めます。`), h('label.field', {}, h('span', {}, '題名'), title)), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: 'この課題で始める', value: true, kind: 'primary' }])) return;
    const id = uid('TP');
    if (await save([{ id, kind: 'topic', site_id: site(), title: title.value.trim(), stage: 'issue', troubles: chosen.map((v) => v.id), started: jstStamp(new Date().toISOString()).slice(0, 10), by: me() }], '課題を作りました')) app.go(`/kaizen/${id}`);
  } }, icon('check', 22), '選んだ困りごとを課題にする');
  mount(main,
    h('section.page-head.simple', {}, h('h1', {}, '困りごと・話し合い'), h('p', {}, '困っていることを集め、みんなで話し合い、結果をレポートに残します。委員会の記録にも使えます。')),
    h('section.card', {}, h('h2', {}, '困っていることを入れる'), area, talk.el,
      h('label.check', {}, hide, '名前を出さない'),
      h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: async () => {
        talk.stop();
        if (!area.value.trim()) return toast('困っていることを入れてください。', 'error');
        if (await save([{ id: uid('VC'), kind: 'voice', site_id: site(), topic: 'inbox', step: 'trouble', text: area.value.trim(), hide: hide.checked, by: me() }], '入れました。ありがとうございます')) redraw();
      } }, icon('check', 20), '入れる')),
      h('p.muted', {}, '利用者の名前は書かないでください。「名前を出さない」を選んでも、操作の記録には残ります。')),
    h('section.card', {}, h('h2', {}, `集まった困りごと（${open.length}件）`), open.length ? [h('p.muted', {}, '似た言葉でまとめています。同じ課題にしたいものを選んでください。'),
      groups.map(([, l, vs]) => h('div.kz-group', {}, h('h3', {}, `${l}（${vs.length}）`), vs.map((v) => h('label.check-row', {}, h('input', { type: 'checkbox', onchange: (e) => { e.target.checked ? picked.add(v.id) : picked.delete(v.id); makeBtn.disabled = !picked.size; } }), h('span', {}, v.text, h('small', {}, `　${who(v)}・${fmt.dt(v.at)}`)))))), makeBtn] : h('p.muted', {}, 'まだありません。')),
    h('section', {}, h('h2.list-head', {}, '取り組んでいる課題'), topics().length ? topics().map((t) => h('a.card.kz-topic', { href: `#/kaizen/${t.id}` }, h('div', {}, h('b', {}, t.title), h('small', {}, `${t.started || ''}に開始　意見${voicesOf(t.id, 'opinion').length}件`)), h('span.pill', { class: t.stage === 'closed' ? 'ok' : 'blue' }, stageName(t.stage)), icon('next', 20, 'chev'))) : h('p.muted', {}, 'まだありません。')));
  if (!quiet) guide('kaizen_intro');
  return () => { talk.stop(); stopGuide(); };
}

// ---------------------------------------------------------------- 1つの課題
export function topicView(main, id) {
  const t = topics().find((x) => x.id === id);
  if (!t) return app.go('/kaizen');
  let open = [];
  const redraw = () => { open.forEach((x) => x.stop()); topicView(main, id); };
  const inbox = voicesOf('inbox');
  const troubles = (t.troubles || []).map((x) => inbox.find((v) => v.id === x)).filter(Boolean);
  const change = (patch, message) => save([{ ...t, ...patch, by: me() }], message).then((ok) => ok && main.isConnected && redraw());
  const at = STAGES.findIndex(([k]) => k === t.stage);
  const field = (key, label, hint, rows = 2) => { const el = h('textarea', { rows, maxlength: 3000, value: t[key] || '', placeholder: hint, 'data-key': key, 'aria-label': label }); const d = dictate(el); open.push(d); return h('div.field', {}, h('span', {}, label), el, d.el); };
  const small = (key, label, type = 'text', hint = '') => h('label.field', {}, h('span', {}, label), h('input', { type, maxlength: 100, value: t[key] || '', placeholder: hint, 'data-key': key }));
  const values = (box) => Object.fromEntries([...box.querySelectorAll('[data-key]')].map((el) => [el.dataset.key, el.value.trim()]));
  const nextBtn = (box, stage, label, need) => h('button.btn.primary', { type: 'button', onclick: () => { const v = values(box()); if (need && !v[need]) return toast('入力してから進んでください。', 'error'); change({ ...v, ...(STAGES.findIndex(([k]) => k === stage) > at ? { stage } : {}) }, '保存しました'); } }, icon('check', 18), label);
  const step = (n, key, title, ...body) => { const i = STAGES.findIndex(([k]) => k === key); return h('details.card.kz-step', { open: i === at, class: i < at ? 'done' : i === at ? 'now' : '' }, h('summary', {}, h('span.kz-n', {}, i < at ? icon('check', 20) : String(n)), title), body); };

  // 話し合い・結果の意見
  const voiceForm = (stepKey, place, withGroup) => {
    const area = h('textarea', { rows: 3, maxlength: 5000, placeholder: place, 'aria-label': '意見' }), d = dictate(area, '話し合いを声で入れる');
    open.push(d);
    const group = h('input', { type: 'text', maxlength: 30, placeholder: '例：1階チーム', 'aria-label': 'グループの名前' }), people = h('input', { type: 'text', maxlength: 100, placeholder: '例：介護3名、看護師1名', 'aria-label': '参加した人' });
    return h('div.kz-form', {}, withGroup ? h('div.grid-2.tight', {}, h('label.field', {}, h('span', {}, 'グループ'), group), h('label.field', {}, h('span', {}, '参加した人（職種と人数）'), people)) : null, area, d.el,
      h('button.btn', { type: 'button', onclick: async () => { d.stop(); if (!area.value.trim()) return toast('内容を入れてください。', 'error'); if (await save([{ id: uid('VC'), kind: 'voice', site_id: site(), topic: id, step: stepKey, group: group.value.trim(), people: people.value.trim(), text: area.value.trim(), by: me() }], '入れました')) redraw(); } }, icon('check', 18), withGroup ? 'この話し合いを記録する' : 'この意見を入れる'));
  };
  const voiceList = (stepKey) => { const vs = voicesOf(id, stepKey), byGroup = [...new Set(vs.map((v) => v.group || ''))]; return byGroup.map((g) => h('div.kz-group', {}, g ? h('h3', {}, g) : null, vs.filter((v) => (v.group || '') === g).map((v) => h('div.kz-voice', {}, h('p', {}, v.text), h('small', {}, `${v.people ? `${v.people}　` : ''}${app.staffName(v.by)}・${fmt.dt(v.at)}`), v.by === me() ? h('button.link-btn', { type: 'button', onclick: async () => { if (await save([{ ...v, gone: true }], '取り消しました')) redraw(); } }, '取り消す') : null)))); };

  const sheet = () => h('div.sheet', {}, h('h2', {}, '改善活動の記録'), h('p', {}, `${app.site()?.name || ''}　作成 ${jstStamp(new Date().toISOString()).slice(0, 10)}`),
    h('table.sheet-table', {}, h('tbody', {}, [['課題', t.title], ['困っていたこと', troubles.map((v) => `・${v.text}`).join('\n')], ['課題の中身', t.issue], ['めざす姿・目標', t.goal],
      ['話し合い', [...new Set(voicesOf(id, 'opinion').map((v) => v.group || ''))].map((g) => [g ? `【${g}】` : '', ...voicesOf(id, 'opinion').filter((v) => (v.group || '') === g).map((v) => `・${v.text}`)].filter(Boolean).join('\n')).join('\n')],
      ['計画', [t.plan, t.owner ? `担当：${t.owner}` : '', t.due ? `期限：${t.due}` : ''].filter(Boolean).join('\n')], ['やったこと', t.done], ['結果への意見', voicesOf(id, 'result').map((v) => `・${v.text}`).join('\n')], ['結果', [{ better: 'よくなった', same: '変わらない', worse: 'わるくなった' }[t.judge], t.result].filter(Boolean).join('\n')], ['次にすること', t.next]]
      .map(([a, b]) => h('tr', {}, h('th', {}, a), h('td', { style: { whiteSpace: 'pre-wrap' } }, b || '（未記入）'))))),
    h('p.sheet-note', {}, '計画（P）→ 実行（D）→ 確認（C）→ 改善（A）の順に残しています。職員が書いた内容をそのまま載せています。'));
  const box = (name) => () => main.querySelector(`[data-box="${name}"]`);

  mount(main,
    h('a.back', { href: '#/kaizen' }, icon('back', 18), '困りごと・話し合い'),
    h('section.page-head.simple', {}, h('h1', {}, t.title), h('p', {}, `いま：${stageName(t.stage)}`)),
    h('ol.kz-line', { 'aria-label': '進み具合' }, STAGES.slice(0, 5).map(([k, l], i) => h('li', { class: i < at ? 'done' : i === at ? 'now' : '' }, l))),
    step(1, 'issue', '課題を決める', h('div', { 'data-box': 'issue' }, troubles.length ? h('div.kz-group', {}, h('h3', {}, 'もとの困りごと'), troubles.map((v) => h('p', {}, `・${v.text}`))) : null,
      field('issue', '何が問題か', '例：夕方17〜18時に記録が集中し、1人あたり30分ほど残っている'), field('goal', 'めざす姿・目標', '例：2か月で、記録による残業を半分にする'), nextBtn(box('issue'), 'talk', '決めて、話し合いへ', 'issue'))),
    step(2, 'talk', '小グループで話し合う', h('p', {}, 'グループごとに、別の端末から入れられます。入れた意見は、ここに集まります。'), voiceForm('opinion', '例：入浴の記録は、その場で押すだけにしたい。夕方は1人が記録に専念する', true), voiceList('opinion'), voicesOf(id, 'opinion').length ? h('div', { 'data-box': 'talk' }, nextBtn(box('talk'), 'plan', '意見がそろった。計画へ')) : null),
    step(3, 'plan', '計画を立てる', h('div', { 'data-box': 'plan' }, field('plan', 'すること', '例：入浴と食事の記録を、その場でタブレットに入れる', 3), h('div.grid-2.tight', {}, small('owner', '担当', 'text', '例：1階リーダー'), small('due', 'いつまで', 'date')), nextBtn(box('plan'), 'do', '計画を決めて、始める', 'plan'))),
    step(4, 'do', 'やってみる', h('div', { 'data-box': 'do' }, field('done', 'やったこと', '例：1月から1階で開始。2週目に手順を1つ減らした'), nextBtn(box('do'), 'review', '終わった。結果をまとめる', 'done')), h('h3', {}, 'やってみてどうだったか（みんなの意見）'), voiceForm('result', '例：残業は減ったが、入浴の日は手が足りない', false), voiceList('result')),
    step(5, 'review', '結果をまとめる', h('div', { 'data-box': 'review' },
      h('label.field', {}, h('span', {}, 'どうなったか'), h('select', { 'data-key': 'judge' }, [['', '選んでください'], ['better', 'よくなった'], ['same', '変わらない'], ['worse', 'わるくなった']].map(([v, l]) => h('option', { value: v, selected: (t.judge || '') === v }, l)))),
      field('result', '数字や気づいたこと', '例：記録による残業が、月12時間から5時間になった'), field('next', '次にすること', '例：2階にも広げる。入浴の日の分担を次の課題にする'), nextBtn(box('review'), 'closed', 'まとめて終わる', 'result'))),
    h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: () => printSheet(`改善活動の記録_${t.title}`, sheet()) }, icon('print', 18), 'レポートを印刷・PDF'),
      h('button.btn.ghost', { type: 'button', onclick: async () => { if (!await modal('この課題を消しますか？', h('p', {}, '一覧から消えます。困りごとは一覧に戻ります。'), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '消す', value: true, kind: 'danger' }])) return; if (await save([{ ...t, gone: true, by: me() }], '消しました')) { await audit('kaizen_delete', {}, me()); app.go('/kaizen'); } } }, 'この課題を消す')));
  return () => { open.forEach((x) => x.stop()); open = []; stopGuide(); };
}
/** 委員会の記録に入れる、取り組み中の課題の一覧。 */
export const kaizenFacts = () => topics().filter((t) => t.stage !== 'closed').slice(0, 8).map((t) => `・${t.title}（${stageName(t.stage)}${t.due ? `、期限${t.due}` : ''}）`).join('\n');
