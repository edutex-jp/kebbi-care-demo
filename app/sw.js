// オフラインでも画面が開けるよう、アプリ本体だけをキャッシュする（記録データはIndexedDB）。
const CACHE = 'kcm-v55-modes';
// 音声は中身が変わった時だけ取り直す（画面だけの更新で、数MBを毎回取り直さない）。末尾は音声ファイルの指紋で、tests/release.test.js が照合する。
const VOICE = 'kcm-voice-0148fb0633';
// 顔を読み取る部品（約8MB）は、初めて使う時に取り、版が変わるまで取り直さない。
const FACE = 'kcm-face-1.7.15';
const ASSETS = [
  './', './index.html', './css-e0a483e1/app.css', './css-e0a483e1/pilot.css', './manifest.webmanifest',
  './assets/icon.svg', './assets/icon-192.png', './assets/icon-512.png', './assets/icons/maskable-192.png', './assets/icons/maskable-512.png',
  './assets/icons/apple-touch-icon.png', './assets/icons/favicon-32.png', './assets/img/qr-app.png', './assets/img/kebbi-guide.webp', './assets/voice/cues-e0a483e1.json',
  './assets/video/intro-poster.jpg', './assets/video/world-poster.webp',
  './js-e0a483e1/adapters/ai.js', './js-e0a483e1/adapters/answer-voice.js', './js-e0a483e1/adapters/concierge.js', './js-e0a483e1/adapters/gateway.js', './js-e0a483e1/adapters/output.js',
  './js-e0a483e1/adapters/recorder.js', './js-e0a483e1/adapters/speech.js', './js-e0a483e1/adapters/vitals.js', './js-e0a483e1/adapters/voice-profile.js', './js-e0a483e1/app.js',
  './js-e0a483e1/backend/crypto.js', './js-e0a483e1/backend/llm.js', './js-e0a483e1/backend/local-repo.js', './js-e0a483e1/backend/mock-medllm.js', './js-e0a483e1/backend/service.js',
  './js-e0a483e1/backend/trial-seed.js', './js-e0a483e1/core/ai-guard.js', './js-e0a483e1/core/answers.js', './js-e0a483e1/core/care-export.js', './js-e0a483e1/core/categories.js',
  './js-e0a483e1/core/csv.js', './js-e0a483e1/core/day-care.js', './js-e0a483e1/core/demo.js', './js-e0a483e1/core/face-match.js', './js-e0a483e1/core/family-note.js',
  './js-e0a483e1/core/health-draft.js', './js-e0a483e1/core/important.js', './js-e0a483e1/core/inquiry.js', './js-e0a483e1/core/kasan.js', './js-e0a483e1/core/language.js',
  './js-e0a483e1/core/life-scan.js', './js-e0a483e1/core/mask.js', './js-e0a483e1/core/minutes.js', './js-e0a483e1/core/names.js', './js-e0a483e1/core/notes.js',
  './js-e0a483e1/core/ops.js', './js-e0a483e1/core/plans.js', './js-e0a483e1/core/privacy.js', './js-e0a483e1/core/questions.js', './js-e0a483e1/core/roster-sheet.js',
  './js-e0a483e1/core/rppg.js', './js-e0a483e1/core/stt-merge.js', './js-e0a483e1/core/summarizer.js', './js-e0a483e1/core/visit.js', './js-e0a483e1/core/vital-series.js', './js-e0a483e1/core/xlsx-read.js',
  './js-e0a483e1/main.js', './js-e0a483e1/mode.js', './js-e0a483e1/pilot/ai.js', './js-e0a483e1/pilot/api.js', './js-e0a483e1/pilot/face.js',
  './js-e0a483e1/pilot/families.js', './js-e0a483e1/pilot/features.js', './js-e0a483e1/pilot/session.js', './js-e0a483e1/pilot/sync.js', './js-e0a483e1/pilot/trial-info.js',
  './js-e0a483e1/pilot/local.js', './js-e0a483e1/pilot/ui.js', './js-e0a483e1/pilot/views/connect.js', './js-e0a483e1/pilot/views/drive-card.js', './js-e0a483e1/pilot/views/home.js', './js-e0a483e1/pilot/views/link.js', './js-e0a483e1/pilot/views/login.js', './js-e0a483e1/pilot/views/master.js',
  './js-e0a483e1/pilot/views/mode.js', './js-e0a483e1/pilot/views/register.js', './js-e0a483e1/pilot/views/roster.js', './js-e0a483e1/settings.js', './js-e0a483e1/store.js',
  './js-e0a483e1/ui/avatar.js', './js-e0a483e1/ui/charts.js', './js-e0a483e1/ui/demo-start.js', './js-e0a483e1/ui/dictate.js', './js-e0a483e1/ui/dom.js',
  './js-e0a483e1/ui/illust.js', './js-e0a483e1/ui/install.js', './js-e0a483e1/ui/intro.js', './js-e0a483e1/ui/movie.js', './js-e0a483e1/ui/print.js',
  './js-e0a483e1/ui/tour.js', './js-e0a483e1/ui/vital-check.js', './js-e0a483e1/ui/vital-panel.js', './js-e0a483e1/ui/voice-picker.js', './js-e0a483e1/ui/wake-lock.js',
  './js-e0a483e1/version.js', './js-e0a483e1/views/about.js', './js-e0a483e1/views/admin.js', './js-e0a483e1/views/board.js', './js-e0a483e1/views/caresoft.js',
  './js-e0a483e1/views/daycare.js', './js-e0a483e1/views/family.js', './js-e0a483e1/views/handoff.js', './js-e0a483e1/views/home.js', './js-e0a483e1/views/important.js',
  './js-e0a483e1/views/inquiry.js', './js-e0a483e1/views/kaizen.js', './js-e0a483e1/views/kasan.js', './js-e0a483e1/views/language.js', './js-e0a483e1/views/login.js', './js-e0a483e1/views/people.js',
  './js-e0a483e1/views/receive.js', './js-e0a483e1/views/resident.js', './js-e0a483e1/views/shared.js', './js-e0a483e1/views/tablet.js', './js-e0a483e1/views/trust.js',
  './js-e0a483e1/views/visit.js',
];
// このアプリの静的資産だけを扱う。更新時は旧キャッシュの部分取得を混在させない。
const urlFor = path => new URL(path, self.registration.scope).href;
const shell = new Set(ASSETS.map(urlFor));
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(ASSETS.map(path => new Request(urlFor(path), { cache: 'reload' })));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (/^kcm-(v\d+|voice|face)-/.test(key) && ![CACHE, VOICE, FACE].includes(key)) await caches.delete(key);
  }
  await self.clients.claim();
})()));

async function media(request) {
  const cache = await caches.open(/\.mp3$/.test(new URL(request.url).pathname) ? VOICE : CACHE);
  const url = request.url;
  let response = await cache.match(url);
  if (!response) {
    // 既知の小容量素材のみ、全体を取得してからSafariのRange要求に応答。
    response = await fetch(url, { cache: 'no-cache' });
    if (response.status !== 200 || !/^(audio|video)\//.test(response.headers.get('Content-Type') || '')) return response;
    try { await cache.put(url, response.clone()); } catch { /* 容量不足でもオンライン再生 */ }
  }
  const range = request.headers.get('Range');
  if (!range) return response;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match || !(match[1] || match[2])) return fetch(request);
  const blob = await response.blob();
  const from = match[1] ? Number(match[1]) : Math.max(0, blob.size - Number(match[2]));
  const to = match[1] && match[2] ? Math.min(blob.size - 1, Number(match[2])) : blob.size - 1;
  if (from > to) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + blob.size } });
  return new Response(blob.slice(from, to + 1), { status: 206, headers: {
    'Content-Type': blob.type, 'Accept-Ranges': 'bytes', 'Content-Length': String(to - from + 1),
    'Content-Range': 'bytes ' + from + '-' + to + '/' + blob.size,
  } });
}
// 電波の弱い所でも Kebbi の声のまま使えるよう、手の空いた時に案内の音声をまとめて取っておく（画面側から頼まれた時だけ）。
async function warmVoice() {
  const cache = await caches.open(VOICE);
  const list = await (await (await caches.open(CACHE)).match(urlFor('./assets/voice/cues-e0a483e1.json')))?.json();
  const urls = Object.keys(list?.cues || {}).map(key => urlFor('./assets/voice/announcer-kebbi/' + key + '.mp3'));
  for (let i = 0; i < urls.length; i += 3) {
    await Promise.all(urls.slice(i, i + 3).map(async url => {
      if (await cache.match(url)) return;
      const r = await fetch(url);
      if (r.status === 200 && /^audio\//.test(r.headers.get('Content-Type') || '')) await cache.put(url, r);
    }));
  }
}
self.addEventListener('message', e => { if (e.data === 'warm-voice') e.waitUntil(warmVoice().catch(() => {})); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  const path = req.url.slice(self.registration.scope.length);
  if (/^assets\/(video\/intro\.mp4|voice\/(announcer-kebbi\/\w+|demo_handoff_\w+)\.mp3)$/.test(path)) {
    e.respondWith(media(req).catch(() => new Response(null, { status: 503 })));
  } else if (/^vendor\/face-api\/[\w.-]+$/.test(path)) {
    e.respondWith(caches.open(FACE).then(async cache => (await cache.match(req)) || fetch(req).then(r => { if (r.status === 200) cache.put(req, r.clone()).catch(() => {}); return r; })));
  } else if (shell.has(req.url)) {
    e.respondWith(caches.open(CACHE).then(async cache => (await cache.match(req)) || fetch(req)));
  } else if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(async () => (await caches.open(CACHE)).match(urlFor('./index.html'))));
  }
});
