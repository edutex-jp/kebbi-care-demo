// オフラインでも画面が開けるよう、アプリ本体だけをキャッシュする（記録データはIndexedDB）。
const CACHE = 'kcm-v54-modes';
// 音声は中身が変わった時だけ取り直す（画面だけの更新で、数MBを毎回取り直さない）。末尾は音声ファイルの指紋で、tests/release.test.js が照合する。
const VOICE = 'kcm-voice-0148fb0633';
// 顔を読み取る部品（約8MB）は、初めて使う時に取り、版が変わるまで取り直さない。
const FACE = 'kcm-face-1.7.15';
const ASSETS = [
  './', './index.html', './css-165fb554/app.css', './css-165fb554/pilot.css', './manifest.webmanifest',
  './assets/icon.svg', './assets/icon-192.png', './assets/icon-512.png', './assets/icons/maskable-192.png', './assets/icons/maskable-512.png',
  './assets/icons/apple-touch-icon.png', './assets/icons/favicon-32.png', './assets/img/qr-app.png', './assets/img/kebbi-guide.webp', './assets/voice/cues-165fb554.json',
  './assets/video/intro-poster.jpg', './assets/video/world-poster.webp',
  './js-165fb554/adapters/ai.js', './js-165fb554/adapters/answer-voice.js', './js-165fb554/adapters/concierge.js', './js-165fb554/adapters/gateway.js', './js-165fb554/adapters/output.js',
  './js-165fb554/adapters/recorder.js', './js-165fb554/adapters/speech.js', './js-165fb554/adapters/vitals.js', './js-165fb554/adapters/voice-profile.js', './js-165fb554/app.js',
  './js-165fb554/backend/crypto.js', './js-165fb554/backend/llm.js', './js-165fb554/backend/local-repo.js', './js-165fb554/backend/mock-medllm.js', './js-165fb554/backend/service.js',
  './js-165fb554/backend/trial-seed.js', './js-165fb554/core/ai-guard.js', './js-165fb554/core/answers.js', './js-165fb554/core/care-export.js', './js-165fb554/core/categories.js',
  './js-165fb554/core/csv.js', './js-165fb554/core/day-care.js', './js-165fb554/core/demo.js', './js-165fb554/core/face-match.js', './js-165fb554/core/family-note.js',
  './js-165fb554/core/health-draft.js', './js-165fb554/core/important.js', './js-165fb554/core/inquiry.js', './js-165fb554/core/kasan.js', './js-165fb554/core/language.js',
  './js-165fb554/core/life-scan.js', './js-165fb554/core/mask.js', './js-165fb554/core/minutes.js', './js-165fb554/core/names.js', './js-165fb554/core/notes.js',
  './js-165fb554/core/ops.js', './js-165fb554/core/plans.js', './js-165fb554/core/privacy.js', './js-165fb554/core/questions.js', './js-165fb554/core/roster-sheet.js',
  './js-165fb554/core/rppg.js', './js-165fb554/core/stt-merge.js', './js-165fb554/core/summarizer.js', './js-165fb554/core/visit.js', './js-165fb554/core/vital-series.js', './js-165fb554/core/xlsx-read.js',
  './js-165fb554/main.js', './js-165fb554/mode.js', './js-165fb554/pilot/ai.js', './js-165fb554/pilot/api.js', './js-165fb554/pilot/face.js',
  './js-165fb554/pilot/families.js', './js-165fb554/pilot/features.js', './js-165fb554/pilot/session.js', './js-165fb554/pilot/sync.js', './js-165fb554/pilot/trial-info.js',
  './js-165fb554/pilot/trial.js', './js-165fb554/pilot/ui.js', './js-165fb554/pilot/views/connect.js', './js-165fb554/pilot/views/home.js', './js-165fb554/pilot/views/login.js', './js-165fb554/pilot/views/master.js',
  './js-165fb554/pilot/views/mode.js', './js-165fb554/pilot/views/register.js', './js-165fb554/pilot/views/roster.js', './js-165fb554/settings.js', './js-165fb554/store.js',
  './js-165fb554/ui/avatar.js', './js-165fb554/ui/charts.js', './js-165fb554/ui/demo-start.js', './js-165fb554/ui/dictate.js', './js-165fb554/ui/dom.js',
  './js-165fb554/ui/illust.js', './js-165fb554/ui/install.js', './js-165fb554/ui/intro.js', './js-165fb554/ui/movie.js', './js-165fb554/ui/print.js',
  './js-165fb554/ui/tour.js', './js-165fb554/ui/vital-check.js', './js-165fb554/ui/vital-panel.js', './js-165fb554/ui/voice-picker.js', './js-165fb554/ui/wake-lock.js',
  './js-165fb554/version.js', './js-165fb554/views/about.js', './js-165fb554/views/admin.js', './js-165fb554/views/board.js', './js-165fb554/views/caresoft.js',
  './js-165fb554/views/daycare.js', './js-165fb554/views/family.js', './js-165fb554/views/handoff.js', './js-165fb554/views/home.js', './js-165fb554/views/important.js',
  './js-165fb554/views/inquiry.js', './js-165fb554/views/kaizen.js', './js-165fb554/views/kasan.js', './js-165fb554/views/language.js', './js-165fb554/views/login.js', './js-165fb554/views/people.js',
  './js-165fb554/views/receive.js', './js-165fb554/views/resident.js', './js-165fb554/views/shared.js', './js-165fb554/views/tablet.js', './js-165fb554/views/trust.js',
  './js-165fb554/views/visit.js',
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
  const list = await (await (await caches.open(CACHE)).match(urlFor('./assets/voice/cues-165fb554.json')))?.json();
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
