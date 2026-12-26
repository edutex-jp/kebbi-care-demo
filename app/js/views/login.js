import { intro } from '../ui/intro.js';
import { h, mount, icon } from '../ui/dom.js';
import { app, setSession } from '../app.js';
import { sha256, audit } from '../store.js';
import { DEMO_PIN } from '../core/demo.js';
import { say, unlockAudio } from '../adapters/concierge.js';
import { voicePicker } from '../ui/voice-picker.js';
import { installBanner } from '../ui/install.js';
import { startDemo } from '../ui/demo-start.js';
import { openMovie } from '../ui/movie.js';

export function loginView(main) {
  let siteId = app.data.sites[0]?.site_id;
  let staffId = null;
  let pin = '';
  let submitting = false;

  const pinDots = h('div.pin-dots', { 'aria-live': 'polite' });
  const staffWrap = h('div.staff-pick');
  const err = h('p.err', { role: 'alert' });

  const drawDots = () => mount(pinDots, [0, 1, 2, 3].map((i) => h('span', { class: i < pin.length ? 'on' : '' })));
  const drawStaff = () => mount(staffWrap, app.data.staff.filter((s) => s.site_id === siteId || s.admin).map((s) =>
    h('button.staff-btn', { type: 'button', class: s.staff_id === staffId ? 'on' : '', 'aria-pressed': String(s.staff_id === staffId), onclick: () => { staffId = s.staff_id; pin = ''; err.textContent = ''; drawStaff(); drawDots(); pinDots.parentElement.scrollIntoView({ block: 'nearest' }); } },
      h('span.face', { style: { background: `hsl(${(s.staff_id.charCodeAt(3) * 47) % 360} 45% 88%)` } }, s.display_name.slice(0, 1)),
      h('span', {}, h('b', {}, s.display_name), h('small', {}, s.role)))));

  const submit = async () => {
    const s = app.data.staff.find((x) => x.staff_id === staffId);
    if (!s) { err.textContent = '職員を選んでください。'; return; }
    if (submitting) return;
    submitting = true;
    const submittedPin = pin;
    const submittedSite = siteId;
    const hash = await sha256(`kcm:${submittedPin}`);
    if (!main.isConnected || s.staff_id !== staffId || submittedSite !== siteId || submittedPin !== pin) { submitting = false; return; }
    if (hash !== s.pin_hash) { submitting = false; err.textContent = 'PINが違います。'; pin = ''; drawDots(); return; }
    setSession({ staff_id: s.staff_id, site_id: s.admin ? siteId : s.site_id, admin: !!s.admin, at: new Date().toISOString() });
    try { await audit('login', {}, s.staff_id); }
    catch { /* 保存領域が使えない端末でもログイン自体は通す（監査記録は次回保存時に再試行） */ }
    if (!main.isConnected) return;
    app.justLoggedIn = true;
    const next = app.afterLogin && app.afterLogin !== '/login' ? app.afterLogin : '/home';
    app.afterLogin = null;
    app.go(next);
  };
  const press = (d) => {
    err.textContent = '';
    if (d === 'del') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += d;
    drawDots();
    if (pin.length === 4) submit();
  };

  const movie = intro();
  mount(main,
    h('section.login', {},
      h('div.login-hero', {},
        movie.frame,
        h('div.hero-copy', {},
          h('p.kicker', {}, 'ケアの記録と引き継ぎ'),
          h('h1', {}, '話すだけで、', h('br'), 'ケアが次の人へつながる。'),
          h('p', {}, '職員の申し送りから、', 'Kebbiと行う健康チェックまで。架空のデータで体験でき、記録はこの端末に残ります。'),
          h('details.credit', {}, h('summary', {}, '写真・音声の出典'), '写真：PoCで使用したKebbi（実写）・NUWA Robotics公式写真・実証協力先の提供画像から作成／イラストは提供されたKebbi 3の写真をもとに作成／自己紹介はKebbi Studioの音源、それ以外の定型案内は同音源をもとにした合成音声／デモの職員音声：Style-Bert-VITS2・JVNVコーパス（CC BY-SA 4.0）'))),
      h('div.login-card.card', {},
        h('div.card-head', {}, h('h2', {}, '職員ログイン'),
          h('button.btn.ghost.small', { type: 'button', onclick: () => { unlockAudio(); say('login_welcome'); } }, icon('speaker', 18), '音声案内を聞く')),
        h('div.demo-start', {}, h('button.btn.primary.big', { type: 'button', onclick: startDemo }, icon('play', 22), 'ログインせずに体験する'),
          h('button.btn', { type: 'button', onclick: openMovie }, icon('play', 18), '動画で見る（30秒）'),
          h('div.demo-links', {}, h('a.link', { href: '#/about' }, '導入をお考えの方へ'), h('a.link', { href: '#/contact' }, '導入を相談する'), h('a.link', { href: '#/mode' }, '実証モードへ'))),
        h('p.demo-note', {}, icon('info', 16), h('span', {}, '職員を選んで、', h('b', {}, 'デモ用PIN ' + DEMO_PIN), ' を入力してください。実在の方の記録や測定ファイルは入れないでください。')),
        voicePicker(),
        h('label.field', {}, h('span', {}, '施設'),
          h('select', { onchange: (e) => { siteId = e.target.value; staffId = null; pin = ''; err.textContent = ''; drawDots(); drawStaff(); } }, app.data.sites.map((s) => h('option', { value: s.site_id }, s.name)))),
        h('div.field', {}, h('span', {}, '職員'), staffWrap),
        h('div.field', {}, h('span', {}, 'PIN（デモ用 ' + DEMO_PIN + '）'), pinDots,
          h('div.keypad', {}, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].map((k) =>
            h('button', { type: 'button', class: k.length > 1 ? 'fn' : '', 'aria-label': k === 'del' ? '1文字消す' : k === 'ok' ? 'ログイン' : k, onclick: () => (k === 'ok' ? submit() : press(k)) }, k === 'del' ? icon('back', 22) : k === 'ok' ? icon('check', 22) : k)))),
        err,
        installBanner({ dismissible: false }))));
  drawStaff();
  drawDots();
  // パソコンではキーボードの数字でもPINを入れられる
  const typed = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || document.querySelector('.modal-wrap') || e.target.closest?.('input, select, textarea')) return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', typed);
  return () => { document.removeEventListener('keydown', typed); movie.dispose(); };
}
