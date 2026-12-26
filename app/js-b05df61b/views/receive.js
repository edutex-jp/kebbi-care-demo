import { h, mount, icon, toast, fmt } from '../ui/dom.js';
import { ILLUST } from '../ui/illust.js';
import { app } from '../app.js';
import { updateReceipt } from '../store.js';
import { speak, stopSpeaking } from '../adapters/speech.js';
import { CATEGORIES } from '../core/categories.js';
import { face, itemsGrid, unreadFor, backLink, threeTabs, importantIn, importantUnread, toggleStar, isRoutine } from './shared.js';
import { guide, stop as stopGuide } from '../adapters/concierge.js';
import { playAudio, stopAudio } from '../adapters/recorder.js';
import { serviceLabel, taskLabels } from '../core/visit.js';
import { jstStamp } from '../core/csv.js';
import { tourDone } from '../ui/tour.js';
import { fixBox, rawText, seesRaw } from './people.js';

const speechFor = (r) => {
  const res = app.resident(r.resident_id);
  // 名前は登録された読みがなで読む（同じ漢字でも読みが違う方がいるため）
  const family = res ? String(res.speech_name || res.display_name).split(/\s+/)[0] : '';
  const head = `${family}さんの申し送りです。`;
  const confirmed = String(r.confirmed_text || '').split('\n').map((s) => s.trim()).filter(Boolean);
  if (confirmed.length) return head + confirmed.map((s) => /[。！？]$/.test(s) ? s : s + '。').join('');
  const items = CATEGORIES.filter((c) => r.items?.[c.key]);
  if (items.length) return head + items.map((c) => `${c.short}は、${String(r.items[c.key]).replace(/。$/, '')}です。`).join('');
  return head + String(r.ai_summary || r.source_text || '内容は記録されていません。');
};

const myReceipt = (r) => (r.playbacks || []).find((p) => p.staff_id === app.session.staff_id);

// 受け取りは「受け取りました」ボタン（またはまとめて聞く）で明示的に記録する。表示しただけでは記録しない。
const markPlayed = (r, mode) => updateReceipt(r, app.session.staff_id, mode);
const unmarkPlayed = r => updateReceipt(r, app.session.staff_id, null);
const saveError = () => toast('受取記録を更新できませんでした。画面を開き直して確認してください。', 'error');

export function receiveView(main, justMarked = [], quiet = false) {
  const range = app.receiveHours;
  const period = range === 36 ? '36時間' : `${range / 24}日間`;
  const unread = unreadFor(app.session.staff_id, range);
  // 表示範囲より前の未受取（範囲を広げれば数に入る）。「未受取なし」と矛盾して見えないよう明示する。
  const olderUnread = app.data.records.filter((r) => r.type === 'handover' && r.site_id === app.session.site_id && Date.now() - new Date(r.recorded_at) >= range * 3600e3 && r.staff_id !== app.session.staff_id && !isRoutine(r) && !(r.playbacks || []).some((p) => p.staff_id === app.session.staff_id));
  const importantLeft = importantUnread(app.session.staff_id, range);
  const byRes = {};
  app.data.records.filter((r) => r.type === 'handover' && r.site_id === app.session.site_id && !isRoutine(r)).forEach((r) => (byRes[r.resident_id] = byRes[r.resident_id] || []).push(r));
  let playingAll = false;
  let generation = 0;

  const playAll = async (btn) => {
    if (playingAll) { playingAll = false; stopSpeaking(); btn.disabled = true; return; }
    const current = ++generation;
    playingAll = true;
    btn.textContent = '止める';
    const marked = [];
    for (const r of unread) {
      if (!playingAll || !main.isConnected || current !== generation) break;
      const ok = await speak(speechFor(r));
      if (generation !== current || !main.isConnected) return;
      if (!playingAll) break;
      if (!ok) { toast('読み上げが完了していない記録は未受取のままです。', 'error'); break; }
      try { if (await markPlayed(r, 'app-all')) { marked.push(r); tourDone('receive'); } }
      catch { saveError(); break; }
    }
    playingAll = false;
    await app.refresh().catch(saveError);
    if (main.isConnected && current === generation) receiveView(main, marked, true);
  };

  // 並び順：受け取っていない重要 → 未受取 → 受け取り済み。受け取ると、下に移る
  const ordered = () => app.residentsHere().map((res) => {
    const list = byRes[res.resident_id] || [];
    const imp = importantLeft.filter((r) => r.resident_id === res.resident_id);
    const n = unread.filter((r) => r.resident_id === res.resident_id).length;
    return { res, latest: list[0], n, imp, older: olderUnread.filter((r) => r.resident_id === res.resident_id).length, rank: imp.length ? 0 : n ? 1 : list.length ? 2 : 3 };
  }).sort((a, b) => a.rank - b.rank || (b.latest?.recorded_at || '').localeCompare(a.latest?.recorded_at || ''));

  mount(main,
    threeTabs('all'),
    h('section.page-head', {},
      h('div.page-ill', { html: ILLUST.receive }),
      h('div', {},
        h('h1', {}, '申し送りを受け取る'),
        h('p', {}, '利用者を選んで内容を確かめ、「受け取りました」を押します。押し間違えたら取り消せます。'),
        unread.length && !app.can('play') ? h('p.muted', {}, `直近${period}の未受取が${unread.length}件あります。お名前を押して確かめてください。`) : unread.length ? h('button.btn.primary', { onclick: (e) => playAll(e.currentTarget) }, icon('speaker', 18), `直近${period}の未受取をまとめて聞く`) : h('p.ok-note', {}, icon('check', 16), `直近${period}の未受取はありません${olderUnread.length ? `（${period}より前の未受取 ${olderUnread.length}件は範囲を広げると表示されます）` : ''}`),
        unread.length && app.can('play') ? h('p.muted.small-note', {}, 'まとめて聞くと、最後まで聞いた分が受け取り済みになります。') : null,
        h('div.toolbar.receive-tools', {}, h('label', {}, '未受取の範囲 ', h('select', { onchange: (e) => { app.receiveHours = Number(e.target.value); generation++; playingAll = false; stopSpeaking(); receiveView(main, [], true); } }, [[36, '直近36時間'], [96, 'お休み明け（4日）'], [240, '長いお休み明け（10日）']].map(([v, l]) => h('option', { value: v, selected: v === range }, l)))),
          h('a.btn.ghost.small', { href: '#/board' }, icon('print', 16), '一覧表・印刷')))),
    justMarked.length ? h('section.card.undo-bar', { role: 'status' },
      h('span', {}, icon('check', 18), `${justMarked.length}件を受け取り済みにしました`),
      h('button.btn.ghost', { type: 'button', onclick: async () => {
        try {
          for (const r of justMarked) { if (!main.isConnected) return; await unmarkPlayed(r); }
          await app.refresh();
        } catch { saveError(); return; }
        if (!main.isConnected) return;
        toast(`${justMarked.length}件の受け取りを取り消しました`);
        receiveView(main);
      } }, icon('back', 18), 'まとめて取り消す')) : null,
    h('h2.list-head', {}, `利用者ごとの最新申し送り`, h('small.muted', {}, `　未受取は直近${period}で数えています${olderUnread.length ? `／${period}より前の未受取 ${olderUnread.length}件` : ''}`)),
    h('section.res-list', {}, ordered().map(({ res, latest, n, imp, older }) => {
      const lead = imp[0] ? importantIn(imp[0])[0] : null;
      return h('a.res-row.card', { href: `#/phone/receive/${res.resident_id}`, class: imp.length ? 'important' : n ? '' : 'read' },
        face(res, 52),
        h('div.res-row-main', {},
          h('b', {}, res.display_name, h('small', {}, ` ${res.care_level || ''}`)),
          lead ? h('span.res-imp', {}, `${lead.reason}：${imp[0].items[lead.key]}`) : null,
          h('span', {}, latest ? (latest.confirmed_text || latest.ai_summary || '').split('\n').slice(0, 2).join('　') : '申し送りなし'),
          latest ? h('small', {}, `${fmt.ago(latest.recorded_at)}・${app.staffName(latest.staff_id)}${n ? `・直近${period}の未受取${n}件` : older ? `・${period}より前の未受取${older}件` : '・受け取り済み'}`) : null),
        h('span.res-end', {}, imp.length ? h('span.star.on', { role: 'img', 'aria-label': '重要' }, '★') : null,
          n ? h('span.count', { 'aria-label': `未受取${n}件` }, String(n)) : icon('next', 20, 'chev')));
    })));
  if (!quiet && !justMarked.length) guide(unread.length ? 'receive_intro' : ['receive_intro', 'receive_none']);
  return () => { generation++; playingAll = false; stopSpeaking(); stopGuide(); };
}

export async function receiveDetailView(main, rid, opts = {}) {
  const res = app.resident(rid);
  if (!res) return app.go('/phone/receive');
  const all = app.data.records.filter(r => r.site_id === res.site_id && r.type === 'handover' && r.resident_id === rid);
  // 受取後もカードが入れ替わらず、取り消せるよう、選択期間内の記録はすべて表示する。
  const since = Date.now() - app.receiveHours * 3600e3;
  const limit = Math.max(opts.limit || 6, all.filter(r => Date.parse(r.recorded_at) > since).length);
  const onlyImportant = !!opts.important;
  const importants = all.filter((r) => importantIn(r).length);
  // 重要で未受取のもの → 未受取 → 受け取り済み。それぞれの中は新しい順
  const rank = (r) => { const got = r.staff_id === app.session.staff_id || !!myReceipt(r); return got ? 2 : importantIn(r).length ? 0 : 1; };
  const list = (onlyImportant ? importants.slice(0, 20) : all.slice(0, limit)).map((r, i) => [r, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
  const latest = list[0];
  const heard = new Map();
  async function setReceipt(r, undo = false) {
    stopSpeaking();
    stopAudio();
    try {
      if (undo) await unmarkPlayed(r); else { await markPlayed(r, heard.get(r.id) || 'app'); tourDone('receive'); }
      await app.refresh();
      if (!main.isConnected) return;
      toast(undo ? '受け取りを取り消しました' : '受け取りました。押し間違えたら「取り消す」を押してください');
      receiveDetailView(main, rid, { quiet: true, limit, important: onlyImportant });
    } catch { saveError(); }
  }

  // 受け取りボタン：押すまで「受け取り済み」にしない。押した後は取り消せる。
  function receipt(r, first) {
    if (r.staff_id === app.session.staff_id) return h('p.receipt.mine', {}, icon('info', 18), 'ご自身が記録した申し送りです');
    const mine = myReceipt(r);
    if (mine) {
      return h('div.receipt.done', {},
        h('span', {}, icon('check', 18), `受け取り済み（${fmt.dt(mine.played_at)}）`),
        h('button.btn.ghost', { type: 'button', onclick: () => setReceipt(r, true) }, icon('back', 18), '取り消す'));
    }
    return h('div.receipt', {},
      h(first ? 'button.btn.primary.big' : 'button.btn.ghost', { type: 'button', onclick: () => setReceipt(r) }, icon('check', first ? 22 : 18), '受け取りました'),
      h('small.muted', {}, '内容を確かめてから押してください'));
  }

  const card = (r, first) => h('article.card.handoff-card', { class: [first ? 'latest' : '', importantIn(r).length ? 'important' : ''].filter(Boolean).join(' ') },
    h('header', {}, h('b', {}, fmt.dt(r.recorded_at)), h('span', {}, `記録：${app.staffName(r.staff_id)}`),
      (r.playbacks || []).length ? h('span.pill.ok', {}, `受取 ${r.playbacks.length}人`) : h('span.pill.warn', {}, '受取の記録なし')),
    r.visit ? h('p.visit-line', {}, icon('home', 16), `${serviceLabel(r.visit.service)}　${jstStamp(r.visit.start_at).slice(5, 16).replace('-', '/')}〜${jstStamp(r.visit.end_at).slice(11, 16)}（${r.visit.minutes}分）　${taskLabels(r.visit.service, r.visit.tasks).join('・')}`) : null,
    itemsGrid(r.items, r.flags, { record: r, onStar: async (cat, on) => { try { await toggleStar(r, cat, on); if (!main.isConnected) return; toast(on ? '重要の印を付けました' : '重要の印を外しました'); receiveDetailView(main, rid, { quiet: true, limit, important: onlyImportant }); } catch { toast('印を保存できませんでした。', 'error'); } } }),
    h('details.src', {}, h('summary', {}, '原文を見る'), h('p', {}, rawText(r)), r.confirmed_text && r.confirmed_text !== r.ai_summary ? h('p.muted', {}, '※職員が確認時に修正しています') : null),
    r.audio_id && seesRaw(r) ? voicePlayer(r) : null,
    fixBox(r, () => { if (main.isConnected) receiveDetailView(main, rid, { quiet: true, limit, important: onlyImportant }); }),
    !app.can('play') ? null : h('div.row-actions', {}, h('button.btn.ghost', { onclick: async () => { stopGuide(); stopAudio(); if (await speak(speechFor(r))) heard.set(r.id, 'app'); else toast('読み上げできませんでした。音量と、端末の読み上げ設定を確認してください。', 'error'); } }, icon('speaker', 18), '要点を読み上げる')),
    receipt(r, first));

  // 職員が録音した声そのものを聞く（申し送りの「聞く」体験）。聞き終えても受け取りは自動にしない。
  function voicePlayer(r) {
    const bar = h('span', { style: { width: '0%' } });
    const time = h('small', {}, `0:00 / ${fmt.sec(r.audio_seconds || 0)}`);
    let playing = false;
    const btn = h('button.btn.ghost.small.voice-btn', { type: 'button', onclick: async () => {
      if (playing) { stopAudio(); return; }
      stopSpeaking();
      playing = true;
      btn.lastChild.textContent = '止める';
      try {
        await playAudio(r.audio_id, {
          onTime: (t, total) => { bar.style.width = `${Math.min(100, (t / (total || 1)) * 100)}%`; time.textContent = `${fmt.sec(t)} / ${fmt.sec(total || 0)}`; },
          onEnd: () => heard.set(r.id, 'voice'),
        });
      } catch (e) { toast(e.message, 'error'); }
      finally { playing = false; btn.lastChild.textContent = '聞く'; }
    } }, icon('play', 18), h('span', {}, '聞く'));
    return h('details.src.voice-src', {}, h('summary', {}, '職員の声で聞く'),
      h('div.voice-main', {}, btn, h('div.pb-bar', {}, bar), time),
      h('p.muted', {}, `${app.staffName(r.staff_id)}さんが録音した申し送り（${r.demo ? 'デモの合成音声' : '原音'}）。複数の利用者の話が入っています。`));
  }

  mount(main,
    backLink('#/phone/receive', '受け取り一覧'),
    h('section.res-head.card', {},
      face(res, 72),
      h('div', {}, h('h1', {}, res.display_name), h('p', {}, `${res.care_level}・利用者ID ${res.resident_id}`)),
      h('a.btn.ghost', { href: `#/resident/${rid}` }, icon('list', 18), '経過を見る')),
    importants.length || onlyImportant ? h('div.k-switch', { role: 'group', 'aria-label': '表示' }, [[false, 'すべて'], [true, `重要だけ（${importants.length}）`]].map(([v, l]) => h('button', { type: 'button', class: v === onlyImportant ? 'on' : '', 'aria-pressed': String(v === onlyImportant), onclick: () => { stopSpeaking(); stopAudio(); receiveDetailView(main, rid, { quiet: true, limit, important: v }); } }, l))) : null,
    list.length ? null : h('p.muted', {}, onlyImportant ? '重要の印が付いた申し送りはありません。' : '申し送りはまだありません。'),
    list.map((r, i) => card(r, i === 0)),
    !onlyImportant && list.length < all.length ? h('button.btn.ghost', { type: 'button', onclick: () => {
      stopSpeaking(); stopAudio();
      receiveDetailView(main, rid, { quiet: true, limit: limit + 12 });
    } }, '以前の申し送りを表示') : null);
  if (latest && !opts.quiet) guide(latest.audio_id ? [`name_${rid}`, 'receive_detail'] : [`name_${rid}`]);
  return () => { stopSpeaking(); stopAudio(); stopGuide(); };
}
