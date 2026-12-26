// 名簿と顔写真：Googleドライブの名簿を見る・足す・直す。顔写真を撮って、お顔でのログインに使えるようにする。
import { h, mount, icon, toast, modal } from '../../ui/dom.js';
import { app } from '../../app.js';
import { api } from '../api.js';
import { adminGate, errorLine } from '../ui.js';
import { adminOpen } from '../session.js';
import { refreshMasters } from '../sync.js';
import { features } from '../features.js';
import { openCamera, closeCamera } from '../../adapters/vitals.js';
import { guide, say } from '../../adapters/concierge.js';

const FACE = { ready: ['ok', 'お顔で入れます'], waiting: ['blue', '読み込み待ち'], failed: ['warn', '写真を撮り直す'], none: ['', '写真なし'], consent: ['warn', '同意の確認待ち'], trying: ['', '確認中は撮りません'] };

export async function rosterView(body) {
  if (!adminOpen()) return adminGate(body, '名簿・顔写真');
  let list = [], roles = [], warnings = [], tab = 'staff', q = '', busy = false;
  const alive = () => body.isConnected;
  const progress = h('p.muted', { role: 'status' });

  async function load(reload = false) {
    mount(body, h('div.card.thinking', {}, h('div.spinner'), h('p', {}, 'ドライブの名簿を読んでいます…')));
    try { const r = await api(reload ? '/v1/admin/reload' : '/v1/admin/people', { method: reload ? 'POST' : 'GET', ...(reload ? { json: {} } : {}), timeout: 60000 }); list = r.people; roles = r.roles || []; warnings = r.warnings; if (reload) { await refreshMasters(); await app.refresh(); } }
    catch (e) { if (alive()) { if (e.code === 'elevate') return adminGate(body, '名簿・顔写真'); mount(body, h('div.card', {}, h('p.err', {}, e.message), h('button.btn', { type: 'button', onclick: () => load() }, 'もう一度読む'))); } return; }
    if (!alive()) return;
    draw();
    // ドライブに写真を入れただけの方も、ここで自動的に使えるようにする
    if (list.some((p) => p.face === 'waiting')) readFaces();
  }
  async function readFaces() {
    if (busy) return;
    busy = true;
    const waiting = list.filter((p) => p.face === 'waiting');
    const { describePhoto } = await import('../face.js');
    let n = 0;
    for (const p of waiting) {
      if (!alive()) { busy = false; return; }
      progress.textContent = `お顔の写真を読んでいます（${++n}／${waiting.length}）`;
      try {
        const f = await api(`/v1/admin/photo?kind=${p.kind}&id=${encodeURIComponent(p.id)}`, { expect: 'bytes', timeout: 60000 });
        const out = await describePhoto(new Blob([f.bytes], { type: f.mime }));
        await api('/v1/admin/templates', { method: 'POST', json: { items: [{ kind: p.kind, id: p.id, version: f.version || p.photo.version, descriptor: out.descriptor || null }] } });
        p.face = out.descriptor ? 'ready' : 'failed';
        p.why = out.error;
      } catch (e) { p.why = e.message; }
      if (alive()) draw();
    }
    progress.textContent = '';
    busy = false;
  }

  function draw() {
    const rows = list.filter((p) => p.kind === tab && (!q || `${p.id}${p.name}${p.reading}`.includes(q)));
    const count = (k) => list.filter((p) => p.kind === k).length;
    mount(body,
      h('div.card', {},
        h('div.card-head', {}, h('h2', {}, '名簿・顔写真'), h('div.row-actions', {}, h('button.btn.ghost.small', { type: 'button', onclick: () => load(true) }, icon('sync', 18), 'ドライブから読み直す'), h('button.btn.primary.small', { type: 'button', onclick: () => edit(null) }, icon('users', 18), tab === 'staff' ? '職員を足す' : '利用者を足す'))),
        h('p', {}, features.drive === 'google' ? 'ここで足した方は、Googleドライブの名簿にも入ります。ドライブの名簿を直した時は「読み直す」を押してください。シートをまるごと入れる時は「マスター情報」を使います。' : '練習用の名簿です。ご自身のお顔を撮って登録すると、次のログインで「お顔で入る」を試せます。'),
        progress,
        warnings.length ? h('details.k-warns', {}, h('summary', {}, icon('info', 18), `名簿に、確かめてほしい所が${warnings.length}つあります`), h('ul', {}, warnings.map((w) => h('li', {}, w)))) : null,
        h('div.k-kinds', { role: 'group', 'aria-label': '表示する名簿' }, [['staff', '職員'], ['resident', '利用者']].map(([k, l]) => h('button', { type: 'button', class: k === tab ? 'on' : '', 'aria-pressed': String(k === tab), onclick: () => { tab = k; draw(); } }, `${l}（${count(k)}人）`))),
        h('label.k-search', {}, icon('search', 18), h('input', { type: 'search', value: q, placeholder: 'お名前・番号でさがす', onchange: (e) => { q = e.target.value.trim(); draw(); } })),
        h('ul.k-roster', {}, rows.map((p) => { const [cls, label] = FACE[p.face]; return h('li', { class: p.active ? '' : 'off' },
          h('div.k-who', {}, h('b', {}, p.name), h('small', {}, `${p.id}　ログイン番号 ${p.pin}${p.role ? `　${p.role}` : ''}${p.active ? '' : '　（利用期間の外）'}`), p.why ? h('small.k-why', {}, p.why) : null),
          h('span.pill', { class: cls }, label),
          h('div.k-row-btns', {}, h('button.btn.small', { type: 'button', disabled: ['consent', 'trying'].includes(p.face), onclick: () => shoot(p) }, icon('camera', 18), p.photo ? '撮り直す' : 'お顔を撮る'), h('button.btn.ghost.small', { type: 'button', onclick: () => edit(p) }, icon('edit', 18), '直す'), p.photo ? h('button.btn.ghost.small', { type: 'button', onclick: () => remove(p) }, '写真を消す') : null)); })),
        rows.length ? null : h('p.muted', {}, '当てはまる方がいません。')),
      h('div.card.k-privacy', {}, h('h3', {}, 'お顔の写真について'), h('ul.plain', {}, ['ご本人（利用者はご本人かご家族）に、ログインのために使うことを説明し、了解を得てから撮ってください。', '写真から作った数値も、個人情報として扱います。使わなくなった方の写真は「写真を消す」で消してください。', 'マスクや眼鏡で合わない時があります。その時は番号で入れます。'].map((t) => h('li', {}, t)))));
  }

  async function edit(p) {
    const kind = p?.kind || tab, staff = kind === 'staff';
    const f = { id: h('input', { type: 'text', value: p?.id || '', disabled: !!p, maxlength: 5, placeholder: staff ? 'S0012' : 'U012', autocapitalize: 'characters' }), name: h('input', { type: 'text', value: p?.name || '', maxlength: 40, placeholder: '山田 花子' }), extra: h('input', { type: 'text', value: (staff ? p?.job : p?.reading) || '', maxlength: 40, placeholder: staff ? '介護' : 'やまだ' }) };
    const duty = staff && roles.length ? h('select', {}, h('option', { value: '' }, '選んでください'), roles.map((r) => h('option', { value: r, selected: r === p?.duty }, r))) : null;
    const err = errorLine();
    const form = h('div', {}, h('label.field', {}, h('span', {}, staff ? '職員番号（英字1つ＋数字4桁）' : '利用者番号（英字1つ＋数字3桁）'), f.id), h('label.field', {}, h('span', {}, 'お名前（姓と名の間を空ける）'), f.name), h('label.field', {}, h('span', {}, staff ? '職種' : 'Kebbiが呼ぶ名前（ひらがな）'), f.extra), duty ? h('label.field', {}, h('span', {}, '役割（権限の表にあるもの）'), duty) : null, err);
    const ok = await modal(p ? `${p.name}さんを直す` : staff ? '職員を足す' : '利用者を足す', form, [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '名簿に保存する', value: true, kind: 'primary' }]);
    if (!ok || !alive()) return;
    try { await api('/v1/admin/people', { method: 'POST', json: { kind, id: f.id.value, name: f.name.value, [staff ? 'role' : 'reading']: f.extra.value, ...(duty?.value ? { duty: duty.value } : {}), update: !!p }, timeout: 60000 }); await refreshMasters(); await app.refresh(); toast('名簿に保存しました'); load(); }
    catch (e) { toast(e.message, 'error'); }
  }
  async function remove(p) {
    if (!await modal(`${p.name}さんのお顔の写真を消しますか？`, h('p', {}, 'ドライブの写真をごみ箱に移し、照合用の数値も消します。番号でのログインは、これまでどおり使えます。'), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '消す', value: true, kind: 'danger' }])) return;
    try { await api(`/v1/admin/photo?kind=${p.kind}&id=${encodeURIComponent(p.id)}`, { method: 'DELETE', timeout: 60000 }); toast('写真を消しました'); load(); } catch (e) { toast(e.message, 'error'); }
  }
  async function shoot(p) {
    const ctrl = new AbortController();
    const video = h('video.k-video', { playsinline: true, muted: true });
    const status = h('p.k-status', { role: 'status' }, 'カメラを準備しています…');
    const err = errorLine();
    const back = () => { ctrl.abort(); closeCamera(video); if (alive()) draw(); };
    const snap = h('button.btn.primary.big', { type: 'button', disabled: true, onclick: take }, icon('camera', 24), '撮る');
    mount(body, h('div.card.k-shoot', {}, h('h2', {}, `${p.name}さんのお顔`), h('label.check-row', {}, h('input', { type: 'checkbox', onchange: (e) => { snap.disabled = !e.target.checked; } }), h('span', {}, 'ログインに使うことを、ご本人（またはご家族）に説明し、了解を得ました')), h('div.k-cam', {}, video, h('span.k-ring')), status, err, h('div.k-two', {}, h('button.btn.ghost.big', { type: 'button', onclick: back }, 'やめる'), snap)));
    try { await openCamera(video, ctrl.signal); status.textContent = '正面を向いて、枠にお顔を合わせてください'; guide('photo_take'); } catch (e) { if (!ctrl.signal.aborted) err.textContent = e.name === 'NotAllowedError' ? 'カメラを許可してください。' : e.message; }
    async function take() {
      snap.disabled = true; err.textContent = ''; status.textContent = 'お顔を確かめています…';
      try {
        const { takePhoto, describePhoto } = await import('../face.js');
        const blob = await takePhoto(video);
        const out = await describePhoto(blob);
        if (!out.descriptor) { err.textContent = `${out.error}。もう一度撮ってください。`; status.textContent = ''; snap.disabled = false; return; }
        const saved = await api(`/v1/admin/photo?kind=${p.kind}&id=${encodeURIComponent(p.id)}`, { method: 'PUT', body: blob, headers: { 'content-type': 'image/jpeg' }, timeout: 60000 });
        await api('/v1/admin/templates', { method: 'POST', json: { items: [{ kind: p.kind, id: p.id, version: saved.version, descriptor: out.descriptor }] } });
        ctrl.abort(); closeCamera(video);
        say('photo_ok').catch(() => {});
        toast(`${p.name}さんのお顔を登録しました`);
        if (alive()) load();
      } catch (e) { err.textContent = e.message; status.textContent = ''; snap.disabled = false; }
    }
  }
  guide('roster_intro');
  await load();
}
