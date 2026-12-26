// つなぎ先：Googleドライブ・医療LLM・音声の文字起こし・登録した端末。今どこにつながっているかを、そのまま見せる。
import { h, mount, icon, toast, modal, fmt } from '../../ui/dom.js';

import { api, messageOf, localService } from '../api.js';
import { features } from '../features.js';
import { updateNow } from './drive-card.js';
import { adminGate } from '../ui.js';
import { adminOpen, closeSession } from '../session.js';
import { setFeatures } from '../features.js';
import { syncState, syncNow } from '../sync.js';

const why = (code) => messageOf(code) || { llm_check: '先に接続テストを行ってください。' }[code] || code;
export async function connectView(body) {
  if (!adminOpen()) return adminGate(body, 'つなぎ先と端末');
  let s;
  async function load() {
    try { s = await api('/v1/admin/status', { timeout: 60000 }); setFeatures(s.features); } catch (e) { if (e.code === 'elevate') return adminGate(body, 'つなぎ先と端末'); mount(body, h('div.card', {}, h('p.err', {}, e.message), h('button.btn', { type: 'button', onclick: load }, 'もう一度確かめる'))); return; }
    if (body.isConnected) draw();
  }
  const state = (ok, on, off) => h('span.pill', { class: ok ? 'ok' : 'warn' }, icon(ok ? 'check' : 'info', 16), ok ? on : off);
  const step = (done, text) => h('li', { class: done ? 'done' : '' }, icon(done ? 'check' : 'dot', 20), h('span', {}, text));

  function drive() {
    const d = s.drive, g = d.kind === 'google';
    return h('section.card', {}, h('div.card-head', {}, h('h2', {}, icon('db', 24), 'Googleドライブ'), state(d.ok && g, 'つながっています', g ? 'つながりません' : '練習用の保存先です')),
      d.ok ? h('p', {}, `${d.name}　／　職員 ${d.staff}人・利用者 ${d.residents}人・拠点 ${d.sites}か所`) : h('p.err', {}, d.error),
      g && d.ok && !d.shared ? h('p.caution', {}, icon('info', 18), 'フォルダが「共有ドライブ」の外にあります。サービスアカウントでは、録音や写真を新しく保存できません。') : null,
      d.links?.length ? h('div.k-smalls', {}, d.links.map((l) => h('a.k-small', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, icon('next', 20), h('span', {}, l.label)))) : null,
      h('div.row-actions', {}, h('button.btn.small', { type: 'button', onclick: async (e) => { e.currentTarget.disabled = true; if (features.link?.on) { await updateNow(); return load(); } const ok = await syncNow(); toast(ok ? '記録をそろえました' : syncState.message, ok ? 'ok' : 'error'); load(); } }, icon('sync', 18), 'いま同期する'),
        g ? h('button.btn.ghost.small', { type: 'button', onclick: async (e) => { e.currentTarget.disabled = true; try { await api('/v1/admin/setup', { method: 'POST', json: {}, timeout: 90000 }); toast('フォルダと表を用意しました'); } catch (x) { toast(x.message, 'error'); } load(); } }, 'フォルダと表を用意する') : null),
      syncState.failed.length ? h('div.k-warns', {}, h('b', {}, `ドライブが受け付けなかった記録が${syncState.failed.length}件あります`), h('ul', {}, syncState.failed.slice(0, 10).map((f) => h('li', {}, `${fmt.dt(f.at)}　${f.rejected}`)))) : null);
  }
  function llm() {
    const l = s.llm, real = l.mode === 'real', result = h('div', { 'aria-live': 'polite' });
    const test = async (mode, btn) => {
      btn.disabled = true;
      mount(result, h('p', {}, h('span.k-spin'), '架空の申し送りを送って、返事を確かめています（本物は1分ほどかかることがあります）'));
      try {
        const r = await api('/v1/admin/llm-test', { method: 'POST', json: { mode }, timeout: 100000 });
        mount(result, h('div.k-result', { class: r.ok ? 'ok' : 'bad' }, h('b', {}, r.ok ? '正しい形で返ってきました' : r.error ? why(r.error) : `返事に抜けがあります：${r.missing.join('・')}`),
          r.model ? h('p', {}, `${r.model}　${(r.ms / 1000).toFixed(1)}秒　入力${r.input}・出力${r.output}トークン${r.yen ? `　約${r.yen.toFixed(2)}円` : ''}`) : null));
        if (r.ok && mode === 'real') load();
      } catch (e) { mount(result, h('p.err', {}, e.message)); } finally { btn.disabled = false; }
    };
    const change = async (json, message) => { try { const r = await api('/v1/admin/llm-mode', { method: 'POST', json }); setFeatures(r.features); toast(message); } catch (e) { toast(e.message, 'error'); } load(); };
    const goReal = async () => {
      const boxes = ['さくらインターネットに、自社サービスへの組み込みの承諾を確認した', '施設との契約・説明文書に、外部AIの利用を入れた', '架空の文で精度を評価し、使ってよいと判断した'].map((t) => { const i = h('input', { type: 'checkbox' }); return [i, h('label.check-row', {}, i, h('span', {}, t))]; });
      const ok = await modal('本物のWeblab-MedLLMに切り替えますか？', h('div', {}, h('p', {}, '職員が「AIで仕分ける」を押すと、氏名を伏せた文章が、国内のさくらのAI Engineへ送られます。切り替える前に、次の3つを確かめてください。'), boxes.map((b) => b[1])), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '切り替える', value: true, kind: 'primary' }]);
      if (!ok) return;
      if (!boxes.every((b) => b[0].checked)) return toast('3つとも確かめてから切り替えてください。', 'error');
      change({ mode: 'real', confirm: true }, '本物のWeblab-MedLLMに切り替えました');
    };
    return h('section.card', {}, h('div.card-head', {}, h('h2', {}, icon('sparkle', 24), '医療LLM（申し送り・健康チェックの整理）'), state(real, 'Weblab-MedLLM', l.mode === 'mock' ? '擬似AIで練習中' : '止めています')),
      h('p', {}, real ? '本物につながっています。混雑や障害の時は、別のAIには替えず、端末の中のルールで整理します。' : l.mode === 'mock' ? '本物と同じ形で返事をする代役です。外へは何も送らず、費用もかかりません。' : 'AIは使わず、端末の中のルールだけで整理しています。'),
      h('ol.k-steps', {}, step(l.key, 'さくらのAI Engine のトークンを、サーバーに入れる'), step(!!l.checked?.ok, l.checked ? `接続テスト：${l.checked.ok ? '合格' : '要確認'}（${fmt.dt(l.checked.at)}）` : '接続テストに合格する'), step(real, '本物に切り替える')),
      result,
      h('div.row-actions', {}, h('button.btn', { type: 'button', disabled: !l.key || s.features.trial, onclick: (e) => test('real', e.currentTarget) }, icon('plug', 20), '本物の接続テスト'),
        real ? h('button.btn.ghost', { type: 'button', onclick: () => change({ mode: 'mock' }, '擬似AIに戻しました') }, '擬似AIに戻す') : h('button.btn.primary', { type: 'button', disabled: !l.key || !l.checked?.ok || s.features.trial, onclick: goReal }, icon('check', 20), '本物に切り替える'),
        h('button.btn.ghost', { type: 'button', onclick: (e) => test('mock', e.currentTarget) }, '擬似AIを試す'),
        l.mode !== 'off' ? h('button.btn.ghost', { type: 'button', onclick: () => change({ mode: 'off' }, 'AIを止めました。端末の中で整理します') }, 'AIを止める') : h('button.btn.ghost', { type: 'button', onclick: () => change({ mode: 'mock' }, '擬似AIを使います') }, '擬似AIを使う')),
      s.features.trial ? h('p.muted', {}, '練習用の画面では、本物にはつながりません。AWSの中継サーバーにつないだ後に、この画面から切り替えられます。') : null,
      real ? h('label.check-row', {}, h('input', { type: 'checkbox', checked: l.confirm !== false, onchange: (e) => change({ mode: 'real', confirm: e.target.checked }, e.target.checked ? '送る前に毎回確かめます' : '確かめる画面を省きます') }), h('span', {}, h('b', {}, '送る前に、毎回文章を確かめる'), h('br'), '伏せ字の残りがないことを職員が見てから送ります。評価が終わるまでは入れておいてください。')) : null,
      l.mode === 'mock' ? h('label.check-row', {}, h('input', { type: 'checkbox', checked: !!l.faults, onchange: (e) => change({ mode: 'mock', faults: e.target.checked }, e.target.checked ? 'AIの間違いを混ぜます' : '間違いを混ぜるのをやめました') }), h('span', {}, h('b', {}, 'AIの間違いをわざと混ぜる（職員の練習）'), h('br'), '数字の変更・項目の抜け・余計な判断を混ぜ、黄色の警告に気づけるかを試せます。')) : null,
      h('p.muted', {}, `今月の利用額：約${l.yen.toFixed(1)}円　上限 ${l.limit.toLocaleString()}円（この拠点）　モデル：${l.model}`),
      s.logs.length ? h('details', {}, h('summary', {}, 'AIの利用記録（本文は残しません）'), h('div.table-wrap', {}, h('table.records', {}, h('thead', {}, h('tr', {}, ['日時', '内容', 'AI', '結果', '時間', 'トークン'].map((t) => h('th', {}, t)))), h('tbody', {}, s.logs.map((r) => h('tr', {}, h('td', {}, fmt.dt(r.at)), h('td', {}, r.kind === 'health' ? '健康チェック' : '申し送り'), h('td', {}, r.mode === 'real' ? '本物' : '擬似'), h('td', {}, r.result === 'ok' ? '成功' : why(r.result)), h('td', {}, `${(r.ms / 1000).toFixed(1)}秒`), h('td', {}, `${r.input}／${r.output}`))))))) : null);
  }
  function stt() {
    const t = s.stt;
    return h('section.card', {}, h('div.card-head', {}, h('h2', {}, icon('mic', 24), '話した声を文字にする'), state(t.on, '国内のAPIで文字にします', s.features.stt === 'browser' ? '練習：端末の音声認識' : '録音と文字入力')),
      h('p', {}, 'さくらのAI Engine には、同じトークンで使える国内の文字起こし（whisper-large-v3-turbo）があります。声には氏名も含まれるため、施設の了解を得てから入れてください。'),
      s.features.stt === 'browser' ? h('p.caution', {}, icon('info', 18), 'いまは端末のブラウザの音声認識です。声が提供元のサーバーへ送られる場合があるため、実在の方のことは話さないでください。') : null,
      h('div.row-actions', {}, h('button.btn', { type: 'button', class: t.on ? 'ghost' : 'primary', disabled: !t.key, onclick: async () => { if (!t.on && !await modal('声の文字起こしを始めますか？', h('p', {}, '録音した声（氏名を含みます）が、国内のさくらのAI Engineへ送られます。施設との契約と説明が済んでいることを確かめてください。'), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '始める', value: true, kind: 'primary' }])) return; try { const r = await api('/v1/admin/stt-mode', { method: 'POST', json: { on: !t.on } }); setFeatures(r.features); } catch (e) { toast(e.message, 'error'); } load(); } }, t.on ? '文字起こしを止める' : '文字起こしを始める')),
      t.key ? null : h('p.muted', {}, 'トークンがサーバーに入ると、押せるようになります。'));
  }
  function devices() {
    const add = async () => {
      const name = h('input', { type: 'text', maxlength: 40, placeholder: '例：2階タブレット、田中さんのスマホ' });
      if (!await modal('端末を足す', h('label.field', {}, h('span', {}, '端末の呼び名'), name), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '登録番号を出す', value: true, kind: 'primary' }])) return;
      try {
        const r = await api('/v1/admin/device-code', { method: 'POST', json: { label: name.value.trim() } });
        const code = `${r.code.slice(0, 4)}-${r.code.slice(4)}`;
        await modal('この番号を、足したい端末に入れてください', h('div.k-code-show', {}, h('b', {}, code), h('p', {}, '1回だけ使えます。24時間で切れます。'), h('ol.k-howto', {}, h('li', {}, '足したい端末で ', h('b', {}, location.host), ' を開く'), h('li', {}, '「実証モード」→「施設の名簿で使う方は、こちら」を押す'), h('li', {}, 'この番号を入れて「接続する」を押す'))), [{ label: '閉じる', value: null, kind: 'primary' }]);
      } catch (e) { toast(e.message, 'error'); }
      load();
    };
    return h('section.card', {}, h('div.card-head', {}, h('h2', {}, icon('phone', 24), '登録した端末'), h('button.btn.primary.small', { type: 'button', onclick: add }, '端末を足す')),
      h('p', {}, '施設の名簿と記録は、番号を入れてつないだ端末にだけ届きます。職員には、管理コードではなく、ここで出す登録番号を渡してください。なくした端末は、すぐに止めてください（次に開いた時に、中の名簿と記録が消えます）。'),
      h('ul.k-roster', {}, s.devices.map((d) => h('li', {}, h('div.k-who', {}, h('b', {}, d.label), h('small', {}, `${fmt.dt(d.at)} に登録`)), d.here ? h('span.pill.ok', {}, 'この端末') : null, h('div.k-row-btns', {}, h('button.btn.ghost.small', { type: 'button', onclick: async () => { if (!await modal(`「${d.label}」を止めますか？`, h('p', {}, d.here ? 'いま使っているこの端末です。止めると、もう一度登録するまで使えません。' : 'この端末からは、すぐに使えなくなります。'), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '止める', value: true, kind: 'danger' }])) return; try { await api('/v1/admin/device-revoke', { method: 'POST', json: { id: d.id } }); toast('端末を止めました'); } catch (e) { toast(e.message, 'error'); } load(); } }, '止める'))))));
  }
  function trial() {
    if (!s.features.trial) return null;
    return h('section.card', {}, h('h2', {}, '練習のデータ'), h('p', {}, '練習で入れた記録・名簿・顔写真を消して、最初の状態に戻します。この端末の中だけの操作です。'), h('button.btn.danger', { type: 'button', onclick: async () => { if (!await modal('練習のデータを消しますか？', h('p', {}, '撮ったお顔の写真も消えます。'), [{ label: 'やめる', value: false, kind: 'ghost' }, { label: '消す', value: true, kind: 'danger' }])) return; await closeSession({ send: false }); await (await localService()).reset(); try { localStorage.removeItem('kcp.device'); } catch { /* noop */ } location.reload(); } }, '最初の状態に戻す'));
  }
  const draw = () => mount(body, h('div.k-connect', {}, drive(), llm(), stt(), devices(), trial()));
  mount(body, h('div.card.thinking', {}, h('div.spinner'), h('p', {}, 'つなぎ先を確かめています…')));
  await load();
}

