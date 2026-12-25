import { vitalPanel } from '../ui/vital-panel.js';
import { residentVitals } from '../core/vital-series.js';
import { lifeScanDetails } from '../core/life-scan.js';
import { jstStamp } from '../core/csv.js';
import { h, mount, icon, fmt, toast } from '../ui/dom.js';
import { app } from '../app.js';
import { reviewHealth } from '../store.js';
import { face, itemsGrid, backLink } from './shared.js';
import { questionById } from '../core/questions.js';
import { CATEGORIES } from '../core/categories.js';
import { playAudio } from '../adapters/recorder.js';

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
  const lastHandoff = recs.find((r) => r.type === 'handover');
  const counts = Object.fromEntries(CATEGORIES.map((c) => [c.key, recs.filter((r) => r.items?.[c.key]).length]));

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
    vitalPanel(res, vit),
    vit.length ? h('details.card', {}, h('summary', {}, 'バイタル履歴（参考値）'),
      vit.slice(0, 30).map(v => h('p', {}, h('b', {}, jstStamp(v.measured_at).slice(0, 16) + '　' + v.pulse_bpm + ' 回/分'),
        h('br'), v.engine === 'life-scan-ez' ? 'Life Scan EZ　' + lifeScanDetails(v) : (v.demo ? 'デモ' : v.engine === 'local-pos' ? '端末内 rPPG' : '外部解析') + '　信号品質 ' + (v.level || '—')))) : null,
    h('section.grid-2', {},
      h('div.card', {}, h('h2', {}, '最新の申し送り（8区分）'), lastHandoff ? [h('p.muted', {}, `${fmt.dt(lastHandoff.recorded_at)}・${app.staffName(lastHandoff.staff_id)}`), itemsGrid(lastHandoff.items, lastHandoff.flags)] : h('p.muted', {}, 'なし')),
      healthCard),
    h('section.card', {}, h('h2', {}, '項目ごとの記録数（全期間）'),
      h('div.bars', {}, CATEGORIES.map((c) => h('div.bar-row', {}, h('span', {}, c.label), h('div.bar', {}, h('span', { style: { width: `${Math.min(100, counts[c.key] * 8)}%` } })), h('b', {}, String(counts[c.key])))))),
    h('section.card', {}, h('h2', {}, 'ケアの経過'),
      h('ul.timeline.full', {}, recs.slice(0, 40).map((r) => h('li', {},
        h('span.tl-dot', { class: r.type }),
        h('div', {},
          h('b', {}, `${fmt.dt(r.recorded_at)}　${r.type === 'handover' ? `申し送り（${app.staffName(r.staff_id)}）` : '健康チェック'}`),
          r.type === 'handover'
            ? h('details', {}, h('summary', {}, (r.confirmed_text || r.ai_summary || '').split('\n').join('　')), h('p.muted', {}, `原文：${r.source_text || '—'}`), h('p.muted', {}, `受取：${(r.playbacks || []).map((p) => `${app.staffName(p.staff_id)} ${fmt.dt(p.played_at)}`).join('、') || '記録なし'}`))
            : h('details', {}, h('summary', {}, (r.answers || []).map((a) => `${a.id}：${a.answer}`).join('　')), (r.answers || []).map((a) => h('p.muted', {}, `${a.id} ${questionById(a.id)?.theme || ''}：${a.summary}`)), r.health_result ? h('p.muted', {}, r.health_result) : null)))))));
}
