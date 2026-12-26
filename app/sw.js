// オフラインでも画面が開けるよう、アプリ本体だけをキャッシュする（記録データはIndexedDB）。
const CACHE = 'kcm-v53-modes';
// 音声は中身が変わった時だけ取り直す（画面だけの更新で、数MBを毎回取り直さない）。末尾は音声ファイルの指紋で、tests/release.test.js が照合する。
const VOICE = 'kcm-voice-0148fb0633';
// 顔を読み取る部品（約8MB）は、初めて使う時に取り、版が変わるまで取り直さない。
const FACE = 'kcm-face-1.7.15';
const ASSETS = [
  './', './index.html', './css-b05df61b/app.css', './css-b05df61b/pilot.css', './manifest.webmanifest',
  './assets/icon.svg', './assets/icon-192.png', './assets/icon-512.png', './assets/icons/maskable-192.png', './assets/icons/maskable-512.png',
  './assets/icons/apple-touch-icon.png', './assets/icons/favicon-32.png', './assets/img/qr-app.png', './assets/img/kebbi-guide.webp', './assets/voice/cues-b05df61b.json',
  './assets/video/intro-poster.jpg', './assets/video/world-poster.webp',
  './js-b05df61b/adapters/ai.js', './js-b05df61b/adapters/answer-voice.js', './js-b05df61b/adapters/concierge.js', './js-b05df61b/adapters/gateway.js', './js-b05df61b/adapters/output.js',
  './js-b05df61b/adapters/recorder.js', './js-b05df61b/adapters/speech.js', './js-b05df61b/adapters/vitals.js', './js-b05df61b/adapters/voice-profile.js', './js-b05df61b/app.js',
  './js-b05df61b/backend/crypto.js', './js-b05df61b/backend/llm.js', './js-b05df61b/backend/local-repo.js', './js-b05df61b/backend/mock-medllm.js', './js-b05df61b/backend/service.js',
  './js-b05df61b/backend/trial-seed.js', './js-b05df61b/core/ai-guard.js', './js-b05df61b/core/answers.js', './js-b05df61b/core/care-export.js', './js-b05df61b/core/categories.js',
  './js-b05df61b/core/csv.js', './js-b05df61b/core/day-care.js', './js-b05df61b/core/demo.js', './js-b05df61b/core/face-match.js', './js-b05df61b/core/family-note.js',
  './js-b05df61b/core/health-draft.js', './js-b05df61b/core/important.js', './js-b05df61b/core/inquiry.js', './js-b05df61b/core/kasan.js', './js-b05df61b/core/language.js',
  './js-b05df61b/core/life-scan.js', './js-b05df61b/core/mask.js', './js-b05df61b/core/minutes.js', './js-b05df61b/core/names.js', './js-b05df61b/core/notes.js',
  './js-b05df61b/core/ops.js', './js-b05df61b/core/plans.js', './js-b05df61b/core/privacy.js', './js-b05df61b/core/questions.js', './js-b05df61b/core/roster-sheet.js',
  './js-b05df61b/core/rppg.js', './js-b05df61b/core/stt-merge.js', './js-b05df61b/core/summarizer.js', './js-b05df61b/core/visit.js', './js-b05df61b/core/vital-series.js',
  './js-b05df61b/main.js', './js-b05df61b/mode.js', './js-b05df61b/pilot/ai.js', './js-b05df61b/pilot/api.js', './js-b05df61b/pilot/face.js',
  './js-b05df61b/pilot/families.js', './js-b05df61b/pilot/features.js', './js-b05df61b/pilot/session.js', './js-b05df61b/pilot/sync.js', './js-b05df61b/pilot/trial-info.js',
  './js-b05df61b/pilot/trial.js', './js-b05df61b/pilot/ui.js', './js-b05df61b/pilot/views/connect.js', './js-b05df61b/pilot/views/home.js', './js-b05df61b/pilot/views/login.js', './js-b05df61b/pilot/views/master.js',
  './js-b05df61b/pilot/views/mode.js', './js-b05df61b/pilot/views/register.js', './js-b05df61b/pilot/views/roster.js', './js-b05df61b/settings.js', './js-b05df61b/store.js',
  './js-b05df61b/ui/avatar.js', './js-b05df61b/ui/charts.js', './js-b05df61b/ui/demo-start.js', './js-b05df61b/ui/dictate.js', './js-b05df61b/ui/dom.js',
  './js-b05df61b/ui/illust.js', './js-b05df61b/ui/install.js', './js-b05df61b/ui/intro.js', './js-b05df61b/ui/movie.js', './js-b05df61b/ui/print.js',
  './js-b05df61b/ui/tour.js', './js-b05df61b/ui/vital-check.js', './js-b05df61b/ui/vital-panel.js', './js-b05df61b/ui/voice-picker.js', './js-b05df61b/ui/wake-lock.js',
  './js-b05df61b/version.js', './js-b05df61b/views/about.js', './js-b05df61b/views/admin.js', './js-b05df61b/views/board.js', './js-b05df61b/views/caresoft.js',
  './js-b05df61b/views/daycare.js', './js-b05df61b/views/family.js', './js-b05df61b/views/handoff.js', './js-b05df61b/views/home.js', './js-b05df61b/views/important.js',
  './js-b05df61b/views/inquiry.js', './js-b05df61b/views/kaizen.js', './js-b05df61b/views/kasan.js', './js-b05df61b/views/language.js', './js-b05df61b/views/login.js', './js-b05df61b/views/people.js',
  './js-b05df61b/views/receive.js', './js-b05df61b/views/resident.js', './js-b05df61b/views/shared.js', './js-b05df61b/views/tablet.js', './js-b05df61b/views/trust.js',
  './js-b05df61b/views/visit.js',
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
  const list = await (await (await caches.open(CACHE)).match(urlFor('./assets/voice/cues-b05df61b.json')))?.json();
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
