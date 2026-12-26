import { vitalPanel } from '../ui/vital-panel.js';
import { residentVitals } from '../core/vital-series.js';
import { lifeScanDetails } from '../core/life-scan.js';
import { jstStamp } from '../core/csv.js';
import { h, mount, icon, fmt, toast } from '../ui/dom.js';
import { app } from '../app.js';
import { reviewHealth } from '../store.js';
import { face, itemsGrid, backLink, toggleStar, isRoutine } from './shared.js';
import { noteId } from '../core/notes.js';
import { saveNotes } from '../store.js';
import { questionById } from '../core/questions.js';
import { CATEGORIES } from '../core/categories.js';
import { playAudio } from '../adapters/recorder.js';
import { isPilot } from '../mode.js';
import { languageCard } from './language.js';
import { residentMaster, fixBox, rawText } from './people.js';
import { aiHealth, aiOn, aiName } from '../pilot/ai.js';
import { outbox, saveDraft, loadDraft } from '../store.js';

/** 利用者ごとの経過（管理アプリの「利用者別の詳細画面」に相当）。 */
export function residentDetailView(main, rid, healthId) {
  const res = app.resident(rid);
  if (!res) return app.go('/admin/residents');
  const recs = app.data.records.filter((r) => r.site_id === res.site_id && r.resident_id === rid);
  const vit = residentVitals(app.data.vitals, res).reverse();
  const lastHealth = recs.find(r => r.type === 'health' && (!healthId || encodeURIComponent(r.id) === healthId));
  if (healthId && !lastHealth) {
    mount(main, backLink('#/admin/health', '健康チェック'), h('p.err', { role: 'alert' }, '選択した回答が見つかりません。一覧から選び直してください。'));
    return;
  }
  const lastHandoff = recs.find((r) => r.type === 'handover' && !isRoutine(r)) || recs.find((r) => r.type === 'handover');
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.key, recs.filter((r) => r.items?.[c.key]).length]));

  // 実証モード：回答の要点（AIの案）。診断や受診の判断は書かせず、要フォローの印も変えない
  const pointsBox = (r) => {
    if (!isPilot) return null;
    if (!r.ai_health) return aiOn() ? h('button.btn.ghost.small', { type: 'button', onclick: async (e) => {
      const b = e.currentTarget;
      b.disabled = true; b.textContent = `${aiName()}が読んでいます…`;
      const ai = await aiHealth(r.answers, app.residentsHere(), app.data.staff);
      if (!b.isConnected) return;
      if (!ai) { b.textContent = '要点を作れませんでした'; toast('伏せきれない語があるか、AIの返事を確認できませんでした。回答はそのまま残っています。', 'error'); return; }
      await outbox.push('ai', app.session.staff_id, { id: r.id, ai });
      r.ai_health = ai;
      residentDetailView(main, rid, healthId);
    } }, icon('sparkle', 18), 'AIで要点をまとめる') : null;
    return h('div.k-ai.done', {}, icon('sparkle', 22), h('div', {}, h('b', {}, 'AIがまとめた要点（案）'),
      h('ul.plain', {}, r.ai_health.points.map((p) => h('li', {}, `${questionById(p.id)?.theme || p.id}：${p.summary}`, p.follow ? h('span.pill.warn', {}, '要フォロー') : null))),
      h('p.muted', {}, `${r.ai_health.model}。回答から抜き出しただけの文です。必ず回答と見比べてください。`),
      h('button.btn.small', { type: 'button', onclick: async () => {
        const d = await loadDraft('handoff', app.session);
        const line = `${res.display_name.split(' ')[0]}さんは、健康チェックで「${r.ai_health.summary.replace(/。$/, '')}」と話していました。`;
        await saveDraft('handoff', app.session, { elapsed: 0, audioSec: 0, results: [], unassigned: [], saved: [], engine: 'manual', ...(d || {}), finalText: `${d?.finalText || ''}${line}`, parts: undefined });
        toast('申し送りの下書きに入れました');
        app.go('/phone/handoff');
      } }, icon('mic', 18), 'この内容を申し送りに入れる')));
  };
  // 呼び名：下の名前や、ふだんの呼び方で話しても、この方の記録に分けられるようにする
  const nickCard = () => {
    const mine = app.data.notes?.aliases.get(rid)?.names || [], fixed = (res.aliases || []).filter((n) => !mine.includes(n));
    const input = h('input', { type: 'text', maxlength: 20, placeholder: '例：はなちゃん', 'aria-label': '呼び名', onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) add(); } });
    const put = async (names, message) => { try { await saveNotes([{ id: noteId.alias(rid), kind: 'alias', site_id: res.site_id, resident_id: rid, names, by: app.session.staff_id }]); await app.refresh(); toast(message); residentDetailView(main, rid, healthId); } catch (e) { toast(e.message, 'error'); } };
    const add = () => { const v = input.value.normalize('NFKC').trim(); if (!v) return; if ([...mine, ...fixed].includes(v)) return toast('もう登録しています。'); const same = app.residentsHere().find((x) => x.resident_id !== rid && (x.aliases || []).includes(v)); if (same) return toast(`${same.display_name}さんの呼び名と同じです。別の呼び名にしてください。`, 'error'); put([...mine, v], '呼び名を登録しました'); };
    const given = res.display_name.split(/\s+/)[1];
    return h('div.card', {}, h('h2', {}, '呼び名'), h('p', {}, `申し送りで話した名前から、この方だと分かるようにします。${given ? `「${given}さん」は、登録しなくても分かります。` : ''}`),
      h('div.nick-list', {}, fixed.map((n) => h('span.chip-btn.fixed', {}, n)), mine.map((n) => h('button.chip-btn.on', { type: 'button', 'aria-label': `${n}を外す`, onclick: () => put(mine.filter((x) => x !== n), '呼び名を外しました') }, n, icon('x', 14)))),
      h('div.manual-row', {}, input, h('button.btn.primary', { type: 'button', onclick: add }, '足す')));
  };
  const reviewBox = (r) => {
    if (r.review) return h('p.review-done', {}, icon('shield', 16), `確認済み：${app.staffName(r.review.staff_id)}（${fmt.dt(r.review.at)}）${r.review.memo ? `「${r.review.memo}」` : ''}`);
    const memo = h('input', { type: 'text', maxlength: 500, placeholder: '確認メモ（例：本人に再確認した）' });
    return h('div.review-box', {}, memo, h('button.btn.primary', { onclick: async e => {
      const button = e.currentTarget;
      button.disabled = true;
      try {
        await reviewHealth(r, app.session.staff_id, memo.value);
        await app.refresh();
        if (!main.isConnected) return;
        toast('確認済みにしました');
        residentDetailView(main, rid, healthId);
      } catch (err) {
        button.disabled = false;
        toast(err.message || '確認を保存できませんでした。', 'error');
      }
    } }, icon('check', 18), '確認済みにする'));
  };

  const healthCard = h('div.card', {}, h('h2', {}, healthId ? '選択した健康チェック' : '最新の健康チェック'), lastHealth ? [
        h('p.muted', {}, jstStamp(lastHealth.recorded_at).slice(0, 16) + '（日本時間）', lastHealth.follow ? h('span.pill.warn', {}, '要フォロー') : null),
        h('table.mini', {}, h('tbody', {}, lastHealth.answers.map((a) => h('tr', { class: a.follow ? 'warn' : '' }, h('th', {}, a.id), h('td', {}, h('div', {}, a.answer), h('small', {}, a.summary), a.audio_id ? h('button.btn.ghost.small', { type: 'button', onclick: () => playAudio(a.audio_id).catch((e) => toast(e.message, 'error')) }, icon('play', 16), '録音を聞く') : null))))),
        lastHealth.health_result ? h('p', {}, icon('pulse', 16), lastHealth.health_result) : null,
        pointsBox(lastHealth),
        reviewBox(lastHealth),
      ] : h('p.muted', {}, 'なし'));
  if (healthId) {
    mount(main, backLink('#/admin/health', '健康チェックの回答一覧'),
      h('section.res-head.card', {}, face(res, 64), h('h1', {}, res.display_name)), healthCard);
    return;
  }
  mount(main,
    backLink('#/admin/residents', '利用者一覧'),
    h('section.res-head.card', {},
      face(res, 80),
      h('div', {}, h('h1', {}, res.display_name), h('p', {}, `${res.care_level}・利用者ID ${res.resident_id}・${app.data.sites.find((s) => s.site_id === res.site_id)?.name || ''}`))),
    residentMaster(res),
    vitalPanel(res, vit),
    vit.length ? h('details.card', {}, h('summary', {}, 'バイタル履歴（参考値）'),
      vit.slice(0, 30).map(v => h('p', {}, h('b', {}, jstStamp(v.measured_at).slice(0, 16) + '　' + v.pulse_bpm + ' 回/分'),
        h('br'), v.engine === 'life-scan-ez' ? 'Life Scan EZ　' + lifeScanDetails(v) : (v.demo ? 'デモ' : v.engine === 'local-pos' ? '端末内 rPPG' : '外部解析') + '　信号品質 ' + (v.level || '—')))) : null,
    h('section.grid-2', {},
      h('div.card', {}, h('h2', {}, '最新の申し送り（8区分）'), lastHandoff ? [h('p.muted', {}, `${fmt.dt(lastHandoff.recorded_at)}・${app.staffName(lastHandoff.staff_id)}`), itemsGrid(lastHandoff.items, lastHandoff.flags, { record: lastHandoff, onStar: async (cat, on) => { try { await toggleStar(lastHandoff, cat, on); if (main.isConnected) residentDetailView(main, rid, healthId); } catch { toast('印を保存できませんでした。', 'error'); } } })] : h('p.muted', {}, 'なし')),
      healthCard),
    nickCard(),
    isPilot ? languageCard(lastHandoff?.items, app.data.terms) : null,
    h('section.card', {}, h('h2', {}, '項目ごとの記録数（全期間）'),
      h('div.bars', {}, CATEGORIES.map((c) => h('div.bar-row', {}, h('span', {}, c.label), h('div.bar', {}, h('span', { style: { width: `${Math.min(100, counts[c.key] * 8)}%` } })), h('b', {}, String(counts[c.key])))))),
    h('section.card', {}, h('h2', {}, 'ケアの経過'),
      h('ul.timeline.full', {}, recs.slice(0, 40).map((r) => h('li', {},
        h('span.tl-dot', { class: r.type }),
        h('div', {},
          h('div.m-line', {}, h('b', {}, `${fmt.dt(r.recorded_at)}　${r.type === 'handover' ? '申し送り' : '健康チェック'}`), r.type === 'handover' && r.staff_id ? h('a', { href: `#/staff/${r.staff_id}` }, app.staffName(r.staff_id)) : null),
          r.type === 'handover' ? fixBox(r, () => { if (main.isConnected) residentDetailView(main, rid, healthId); }) : null,
          r.type === 'handover'
            ? h('details', {}, h('summary', {}, (r.confirmed_text || r.ai_summary || '').split('\n').join('　')), h('p.muted', {}, `原文：${rawText(r)}`), h('p.muted', {}, `受取：${(r.playbacks || []).map((p) => `${app.staffName(p.staff_id)} ${fmt.dt(p.played_at)}`).join('、') || '記録なし'}`))
            : h('details', {}, h('summary', {}, (r.answers || []).map((a) => `${a.id}：${a.answer}`).join('　')), (r.answers || []).map((a) => h('p.muted', {}, `${a.id} ${questionById(a.id)?.theme || ''}：${a.summary}`)), r.health_result ? h('p.muted', {}, r.health_result) : null)))))));
}
