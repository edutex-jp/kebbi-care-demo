// オフラインでも画面が開けるよう、アプリ本体だけをキャッシュする（記録データはIndexedDB）。
const CACHE = 'kcm-v50-modes';
// 音声は中身が変わった時だけ取り直す（画面だけの更新で、数MBを毎回取り直さない）。末尾は音声ファイルの指紋で、tests/release.test.js が照合する。
const VOICE = 'kcm-voice-0148fb0633';
// 顔を読み取る部品（約8MB）は、初めて使う時に取り、版が変わるまで取り直さない。
const FACE = 'kcm-face-1.7.15';
const ASSETS = [
  './', './index.html', './css/app.css', './css/pilot.css', './manifest.webmanifest',
  './assets/icon.svg', './assets/icon-192.png', './assets/icon-512.png', './assets/icons/maskable-192.png', './assets/icons/maskable-512.png',
  './assets/icons/apple-touch-icon.png', './assets/icons/favicon-32.png', './assets/img/qr-app.png', './assets/img/kebbi-guide.webp', './assets/voice/cues.json',
  './assets/video/intro-poster.jpg', './assets/video/world-poster.webp',
  './js/adapters/ai.js', './js/adapters/answer-voice.js', './js/adapters/concierge.js', './js/adapters/gateway.js', './js/adapters/output.js',
  './js/adapters/recorder.js', './js/adapters/speech.js', './js/adapters/vitals.js', './js/adapters/voice-profile.js', './js/app.js',
  './js/backend/crypto.js', './js/backend/llm.js', './js/backend/local-repo.js', './js/backend/mock-medllm.js', './js/backend/service.js',
  './js/backend/trial-seed.js', './js/core/ai-guard.js', './js/core/answers.js', './js/core/care-export.js', './js/core/categories.js',
  './js/core/csv.js', './js/core/day-care.js', './js/core/demo.js', './js/core/face-match.js', './js/core/family-note.js',
  './js/core/health-draft.js', './js/core/important.js', './js/core/inquiry.js', './js/core/kasan.js', './js/core/language.js',
  './js/core/life-scan.js', './js/core/mask.js', './js/core/minutes.js', './js/core/names.js', './js/core/notes.js',
  './js/core/ops.js', './js/core/plans.js', './js/core/privacy.js', './js/core/questions.js', './js/core/roster-sheet.js',
  './js/core/rppg.js', './js/core/stt-merge.js', './js/core/summarizer.js', './js/core/visit.js', './js/core/vital-series.js',
  './js/main.js', './js/mode.js', './js/pilot/ai.js', './js/pilot/api.js', './js/pilot/face.js',
  './js/pilot/families.js', './js/pilot/features.js', './js/pilot/session.js', './js/pilot/sync.js', './js/pilot/trial-info.js',
  './js/pilot/trial.js', './js/pilot/ui.js', './js/pilot/views/connect.js', './js/pilot/views/home.js', './js/pilot/views/login.js',
  './js/pilot/views/mode.js', './js/pilot/views/register.js', './js/pilot/views/roster.js', './js/settings.js', './js/store.js',
  './js/ui/avatar.js', './js/ui/charts.js', './js/ui/demo-start.js', './js/ui/dictate.js', './js/ui/dom.js',
  './js/ui/illust.js', './js/ui/install.js', './js/ui/intro.js', './js/ui/movie.js', './js/ui/print.js',
  './js/ui/tour.js', './js/ui/vital-check.js', './js/ui/vital-panel.js', './js/ui/voice-picker.js', './js/ui/wake-lock.js',
  './js/version.js', './js/views/about.js', './js/views/admin.js', './js/views/board.js', './js/views/caresoft.js',
  './js/views/daycare.js', './js/views/family.js', './js/views/handoff.js', './js/views/home.js', './js/views/important.js',
  './js/views/inquiry.js', './js/views/kaizen.js', './js/views/kasan.js', './js/views/language.js', './js/views/login.js',
  './js/views/receive.js', './js/views/resident.js', './js/views/shared.js', './js/views/tablet.js', './js/views/trust.js',
  './js/views/visit.js',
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
  const list = await (await (await caches.open(CACHE)).match(urlFor('./assets/voice/cues.json')))?.json();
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
