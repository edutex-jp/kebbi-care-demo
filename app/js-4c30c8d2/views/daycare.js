// 通所の記録：1日の流れに合わせて、まとめて入れる。
//  みんなでしたこと … 時間 → 内容 → 参加した人 → 気になること
//  食事・薬・口腔ケア … 食事の種類 → 人ごとに押すだけ
//  入浴 … 入り方 → 今日の対象者 → 体調の確認（必要なら看護師）→ できたか
import { h, mount, icon, toast, fmt } from '../ui/dom.js';
import { app } from '../app.js';
import { uid, saveHandoffs, saveDraft, loadDraft, clearDraft } from '../store.js';
import { toLocalInput, fromLocalInput } from '../core/visit.js';
import { MEALS, GROUPS, BATHS, PORTIONS, MEDICINE, ORAL, BATH_STATE, mealName, bathName, groupName, mealItems, mealTasks, mealFilled, groupItems, bathItems, bathCautions, dayRecord } from '../core/day-care.js';
import { ruleOf } from '../core/notes.js';
import { dictate } from '../ui/dictate.js';
import { guide, stop as stopGuide } from '../adapters/concierge.js';
import { face, importantIn } from './shared.js';

const TYPES = [['group', 'users', 'みんなでしたこと', '機能訓練・レクリエーションなど'], ['meal', 'meal', '食事・薬・口腔ケア', '1人ずつ、押すだけ'], ['bath', 'drop', '入浴', '対象者と、できたかどうか']];
const minutesAgo = (n) => new Date(Date.now() - n * 60e3).toISOString();
const chips = (list, value, onpick, label) => h('div.chips', { role: 'group', 'aria-label': label }, list.map(([k, l]) => h('button.chip-btn', { type: 'button', class: k === value ? 'on' : '', 'aria-pressed': String(k === value), onclick: () => onpick(k) }, k === value ? icon('check', 16) : null, l)));

export function dayCareView(main, table) {
  const session = { ...app.session }, here = app.residentsHere(), site = session.site_id;
  const hour = new Date().getHours();
  const fresh = () => ({ type: '', start_at: '', end_at: '', kind: '', detail: '', common: '', meal: hour < 10 ? 'breakfast' : hour < 15 ? 'lunch' : hour < 17 ? 'snack' : 'dinner', bath: 'single', people: {} });
  let v = fresh(), disposed = false, saving = false, timer = null, dirty = false, voices = [];
  const body = h('div.day-body'), list = h('section.card');
  const stopVoices = () => { voices.forEach((x) => x.stop()); voices = []; };
  const keep = () => { dirty = true; clearTimeout(timer); timer = setTimeout(() => saveDraft('visit-day', session, v).catch(() => {}), 400); };
  const set = (patch) => { Object.assign(v, patch); keep(); draw(); };
  const person = (id) => (v.people[id] ||= {});
  const setP = (id, patch) => { Object.assign(person(id), patch); keep(); };
  const said = (area) => { const d = dictate(area); voices.push(d); return d.el; };

  const hm = (iso) => (iso ? new Date(iso).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) : '—');
  // 時間は、いまの時刻から先に入れておく。違う時だけ開いて直す
  const time = (n) => {
    const line = h('b', {}, `${hm(v.start_at)}〜${hm(v.end_at)}`);
    return h('details.card.day-time', {}, h('summary', {}, h('h2', {}, `${n}　時間`), line, h('span.link', {}, '変える')), h('div.visit-times', {}, [['start_at', '開始'], ['end_at', '終了']].map(([k, l]) => h('label.field', {}, h('span', {}, l), h('input', { type: 'datetime-local', value: toLocalInput(v[k]), 'aria-label': `${l}の時刻`, onchange: (e) => { v[k] = fromLocalInput(e.target.value); keep(); line.textContent = `${hm(v.start_at)}〜${hm(v.end_at)}`; } })))));
  };
  const noteBox = (id, label) => {
    const area = h('textarea', { rows: 2, value: person(id).note || '', placeholder: '気になることがあれば', 'aria-label': label, oninput: (e) => setP(id, { note: e.target.value }) });
    return h('div.day-note', {}, area, said(area));
  };

  // ------------------------------------------------------------ 入口
  function menu() {
    mount(body, h('nav.care-picks.three', { 'aria-label': '通所の記録' }, TYPES.map(([k, ic, t, s]) => h('button.care-pick', { type: 'button', class: k, onclick: () => { v = { ...v, type: k, start_at: v.start_at || minutesAgo(k === 'bath' ? 20 : 40), end_at: v.end_at || new Date().toISOString() }; keep(); draw(); window.scrollTo(0, 0); } }, h('span.care-ic', {}, icon(ic, 40)), h('b', {}, t), h('span', {}, s)))),
      h('p', {}, h('a.link', { href: '#/visit/one' }, '1人分をまとめて書く（送迎・そのほか）')));
  }

  // ------------------------------------------------------------ みんなでしたこと
  function group() {
    const joined = here.filter((r) => person(r.resident_id).on);
    const area = h('textarea', { rows: 2, value: v.common, placeholder: '例：天気がよく、みなさん声を出して歌われました', 'aria-label': '全体の様子', oninput: (e) => { v.common = e.target.value; keep(); } });
    return [time(1),
      h('section.card', {}, h('h2', {}, '2　したこと'), chips(GROUPS, v.kind, (k) => set({ kind: k }), 'したこと'), h('label.field', {}, h('span', {}, 'くわしく（なくてもよい）'), h('input', { type: 'text', maxlength: 60, value: v.detail, placeholder: '例：棒体操、歌の会', oninput: (e) => { v.detail = e.target.value; keep(); } }))),
      h('section.card', {}, h('div.card-head', {}, h('h2', {}, `3　参加した人（${joined.length}人）`), h('button.btn.ghost.small', { type: 'button', onclick: () => { const all = joined.length < here.length; here.forEach((r) => { person(r.resident_id).on = all; }); set({}); } }, joined.length < here.length ? '全員を選ぶ' : '全員を外す')),
        h('div.visit-people', {}, here.map((r) => { const on = !!person(r.resident_id).on; return h('button.person-chip', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), onclick: () => { person(r.resident_id).on = !on; set({}); } }, face(r, 34), r.display_name); }))),
      h('section.card', {}, h('h2', {}, '4　気になること'), h('label.field', {}, h('span', {}, '全体の様子'), area), said(area),
        joined.length ? h('details', { open: joined.some((r) => person(r.resident_id).note) }, h('summary', {}, '1人ずつ書く'), joined.map((r) => h('div.day-person', {}, h('b', {}, r.display_name), noteBox(r.resident_id, `${r.display_name}さんの気になること`)))) : null)];
  }

  // ------------------------------------------------------------ 食事・薬・口腔ケア
  function meal() {
    const pick = (r, key, options, label) => { const p = person(r.resident_id); return h('div.day-pick', { role: 'group', 'aria-label': `${r.display_name}さんの${label}` }, h('span', {}, label), h('div', {}, options.map(([k, l]) => h('button', { type: 'button', class: p[key] === k ? 'on' : '', 'aria-pressed': String(p[key] === k), onclick: (e) => {
      const next = p[key] === k ? null : k;
      setP(r.resident_id, { [key]: next });
      e.currentTarget.parentElement.querySelectorAll('button').forEach((b, i) => { const on = options[i][0] === next; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      count();
    } }, l)))); };
    const wari = PORTIONS.map((n) => [n, n === 10 ? '全量' : n === 0 ? '0' : `${n}割`]);
    const water = [0, 100, 150, 200, 300].map((n) => [n || null, n ? `${n}` : 'なし']).slice(1);
    return [h('section.card', {}, h('h2', {}, '1　食事'), chips(MEALS, v.meal, (k) => set({ meal: k }), '食事の種類')), time(2),
      h('section.card', {}, h('div.card-head', {}, h('h2', {}, '3　1人ずつ'), h('button.btn.ghost.small', { type: 'button', onclick: () => { here.forEach((r) => { const p = person(r.resident_id); if (!mealFilled(p)) Object.assign(p, { main: 10, side: 10, medicine: null, oral: 'done' }); }); set({}); } }, '残りは全量・口腔ケア済み')),
        h('p.muted', {}, '食べた方だけ押してください。押していない方は、保存しません。'),
        here.map((r) => h('div.day-person', {}, h('div.day-name', {}, face(r, 40), h('b', {}, r.display_name)),
          h('div.day-picks', {}, pick(r, 'main', wari, '主食'), pick(r, 'side', wari, '副食'), pick(r, 'water', water, '水分ml'), pick(r, 'medicine', MEDICINE, '薬'), pick(r, 'oral', ORAL, '口腔ケア')),
          h('details', { open: !!person(r.resident_id).note }, h('summary', {}, '気になること'), noteBox(r.resident_id, `${r.display_name}さんの気になること`)))))];
  }

  // ------------------------------------------------------------ 入浴
  const rule = ruleOf(app.data.notes, site);
  /** きょうの申し送りにある熱などの「重要」と、健康チェックの要フォロー。 */
  const today = (id) => { const since = Date.now() - 24 * 3600e3; return app.data.records.filter((r) => r.resident_id === id && r.site_id === site && new Date(r.recorded_at) > since).flatMap((r) => (r.type === 'health' ? (r.follow ? ['健康チェックが要フォロー'] : []) : importantIn(r).filter((m) => /体温|発熱|転倒|ずり落ち|意識|受診/.test(m.reason)).map((m) => m.reason))); };
  const nurses = app.data.staff.filter((s) => s.site_id === site && /看護/.test(s.role || ''));
  function bath() {
    const chosen = here.filter((r) => person(r.resident_id).on);
    const field = (r, key, label, step, ph) => { const p = person(r.resident_id); return h('label', {}, h('span', {}, label), h('input', { type: 'number', inputmode: 'decimal', step, placeholder: ph, value: p.vital?.[key] ?? '', onchange: (e) => { p.vital = { ...p.vital, [key]: e.target.value }; p.nurse = null; keep(); setTimeout(draw, 0); } })); };
    return [h('section.card', {}, h('h2', {}, '1　入り方'), chips(BATHS, v.bath, (k) => set({ bath: k }), '入り方')), time(2),
      h('section.card', {}, h('h2', {}, `3　今日の対象者（${chosen.length}人）`), h('div.visit-people', {}, here.map((r) => { const on = !!person(r.resident_id).on; return h('button.person-chip', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), onclick: () => { person(r.resident_id).on = !on; set({}); } }, face(r, 34), r.display_name); }))),
      chosen.length ? h('section.card', {}, h('h2', {}, '4　体調と、できたか'), chosen.map((r) => {
        const p = person(r.resident_id), why = bathCautions(p, rule, today(r.resident_id)), wait = why.length && !p.nurse;
        return h('div.day-person', { class: wait ? 'wait' : '' }, h('div.day-name', {}, face(r, 40), h('b', {}, r.display_name)),
          h('div.day-vitals', {}, field(r, 'temp', '体温', '0.1', '36.5'), field(r, 'high', '血圧 上', '1', '130'), field(r, 'low', '血圧 下', '1', '75'), field(r, 'pulse', '脈拍', '1', '70')),
          why.length ? h('div.day-caution', {}, h('p', {}, icon('info', 20), h('span', {}, h('b', {}, p.nurse ? '看護師が確認しました' : '看護師の確認がいります'), `　${why.join('、')}`)),
            p.nurse ? h('button.btn.ghost.small', { type: 'button', onclick: () => { p.nurse = null; p.state = null; set({}); } }, `${app.staffName(p.nurse.by)}　${fmt.dt(p.nurse.at)}（取り消す）`)
              : nurses.length ? h('div.row-actions', {}, nurses.map((n) => h('button.btn.small', { type: 'button', onclick: () => { p.nurse = { by: n.staff_id, at: new Date().toISOString() }; set({}); } }, icon('check', 18), `${n.display_name}さんが確認した`))) : h('p.muted', {}, '名簿に看護師がいません。名簿の職種に「看護師」と入れると、ここで選べます。'))
            : h('button.link-btn', { type: 'button', onclick: () => { p.ask = true; set({}); } }, '看護師に確かめてもらう'),
          h('div.day-pick.big', { role: 'group', 'aria-label': `${r.display_name}さんの入浴` }, h('div', {}, BATH_STATE.map(([k, l]) => h('button', { type: 'button', disabled: k === 'done' && wait, class: p.state === k ? 'on' : '', 'aria-pressed': String(p.state === k), onclick: () => { p.state = p.state === k ? null : k; set({}); } }, l)))),
          h('details', { open: !!p.note }, h('summary', {}, '気になること'), noteBox(r.resident_id, `${r.display_name}さんの気になること`)));
      })) : null];
  }

  // ------------------------------------------------------------ 保存
  const ready = () => here.filter((r) => { const p = v.people[r.resident_id] || {}; return v.type === 'group' ? p.on && v.kind : v.type === 'meal' ? mealFilled(p) : p.on && p.state; });
  let counter = null;
  const count = () => { if (counter) { const n = ready().length; counter.textContent = n ? `${n}人分を保存する` : '入れた人から保存できます'; counter.closest('button').disabled = !n; } };
  function draw() {
    if (disposed) return;
    stopVoices();
    counter = null;
    if (!v.type) return menu();
    counter = h('span', {});
    const y = window.scrollY;
    mount(body, h('button.back.as-link', { type: 'button', onclick: () => { stopVoices(); v.type = ''; keep(); draw(); } }, icon('back', 18), 'ほかの記録を選ぶ'), h('h2.day-title', {}, TYPES.find(([k]) => k === v.type)[2]),
      { group, meal, bath }[v.type](), h('div.visit-save', {}, h('button.btn.primary.big', { type: 'button', onclick: save }, icon('check', 22), counter), h('small.muted', {}, '途中の内容は、この端末に自動で残ります。')));
    count();
    window.scrollTo(0, y);
  }
  async function save() {
    if (saving) return;
    stopVoices();
    const people = ready();
    if (!v.start_at || !v.end_at || Date.parse(v.end_at) < Date.parse(v.start_at)) return toast('開始と終了の時刻を確かめてください。', 'error');
    if (Date.parse(v.start_at) > Date.now() + 60000 || Date.parse(v.end_at) > Date.now() + 60000) return toast('これから先の時刻が入っています。', 'error');
    if (!people.length) return;
    const at = new Date().toISOString(), base = { site_id: site, staff_id: session.staff_id, at, start_at: v.start_at, end_at: v.end_at };
    const common = v.common.trim();
    const recs = people.map((r) => {
      const p = v.people[r.resident_id], text = String(p.note || '').trim();
      const make = (items, tasks, day, said = text) => dayRecord({ ...base, id: uid('HO'), resident_id: r.resident_id, items, tasks, day, text: said });
      if (v.type === 'meal') { const rec = make(mealItems(v.meal, p), mealTasks(p), { kind: 'meal', label: mealName(v.meal) }); if (p.medicine === 'missed') rec.visit.routine = false; return rec; }
      if (v.type === 'group') { const rec = make(groupItems(v.kind, [v.detail.trim(), common].filter(Boolean).join('。'), p), [v.kind === 'training' || v.kind === 'exercise' ? 'training' : 'activity'], { kind: 'group', label: [groupName(v.kind), v.detail.trim()].filter(Boolean).join(' ') }); return rec; }
      const why = bathCautions(p, rule, today(r.resident_id));
      const rec = make(bathItems(v.bath, p, p.nurse ? app.staffName(p.nurse.by) : ''), p.state === 'done' ? ['bath', 'vital'].filter((t) => t !== 'vital' || p.vital?.temp || p.vital?.high) : [], { kind: 'bath', label: `${bathName(v.bath)}（${BATH_STATE.find(([k]) => k === p.state)[1]}）`, ...(p.nurse ? { nurse: p.nurse } : {}), ...(why.length ? { caution: why } : {}) });
      if (p.state === 'stop' || why.length) rec.visit.routine = false;
      return rec;
    });
    saving = true;
    try { await saveHandoffs(recs, null, 0, session.staff_id); }
    catch { saving = false; return toast('保存できませんでした。端末の空き容量を確かめて、もう一度お試しください。', 'error'); }
    saving = false; dirty = false; clearTimeout(timer);
    await clearDraft('visit-day', session).catch(() => {});
    await app.refresh();
    if (disposed) return;
    const tell = recs.filter((r) => !r.visit.routine).length;
    toast(`${recs.length}人分を保存しました`);
    v = fresh();
    mount(body, h('section.card.saved', {}, h('h2', {}, `${recs.length}人分の記録を保存しました`), h('p', {}, tell ? `気になることがある${tell}人分は、申し送りとして次の職員に届きます。` : '伝えることがないため、申し送りの未受取には数えません。経過とサービスの記録に残ります。'),
      h('div.row-actions', {}, h('button.btn.primary', { type: 'button', onclick: () => { draw(); window.scrollTo(0, 0); } }, '続けて記録する'), h('a.btn.ghost', { href: '#/home' }, 'ホームへ'))));
    window.scrollTo(0, 0);
    guide('visit_saved');
    table(list);
  }

  mount(main, h('section.page-head.simple', {}, h('a.back', { href: '#/visit' }, icon('back', 18), '種類を選び直す'), h('h1', {}, '通所の記録')), body, list);
  draw();
  table(list);
  loadDraft('visit-day', session).then((d) => {
    if (!d?.type || disposed || dirty) return;
    const { parts, at, ...rest } = d;
    v = { ...fresh(), ...rest };
    draw();
    body.prepend(h('div.card.draft-bar', { role: 'status' }, h('span', {}, icon('edit', 18), `保存前の下書き（${fmt.dt(at)}）を開きました。`), h('button.btn.ghost.small', { type: 'button', onclick: () => { clearTimeout(timer); dirty = false; v = fresh(); clearDraft('visit-day', session).catch(() => {}); draw(); } }, icon('x', 16), '消して新しく始める')));
  }).catch(() => {});
  guide('visit_intro');
  return () => { stopVoices(); clearTimeout(timer); if (dirty) saveDraft('visit-day', session, v).catch(() => {}); disposed = true; stopGuide(); };
}
