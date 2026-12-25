// Generated release lists only reviewed, immutable exercise files under this folder.
const root=self.registration.scope;
const prefix='kc-exercise:'+root+':';
const version=prefix+'a9641c8a4adaca8d0d8d3d1e';
const files={
  "app.js": "sha256-/lAIL1lcB32KdeQx7XtsB2APLF3X2DZiJk46BxyfDEA=",
  "assets/icon-192.png": "sha256-orlBrgfSGe2fABHO53uFrNgeNLRjG/Y5KsomwYYm/hs=",
  "assets/icon-512.png": "sha256-DDNo+UWKKltEbffFpB48OFqSIMZiSEHjW08AibLT1GM=",
  "assets/icons/apple-touch-icon.png": "sha256-bpRQKksEyrnc0SusbnGGiE723qMUyKXK8YjE4/RPw8w=",
  "assets/icons/favicon-32.png": "sha256-CX9Uqc1qd3PBvz1iPMm2AZc7l+BSX6uekvJfv0XZuOQ=",
  "assets/icons/maskable-192.png": "sha256-XERFID16BMiNKwpvMgXZ95b4CtpZYLre1M6frnUm79w=",
  "assets/icons/maskable-512.png": "sha256-Sl0QrIjUnbk+wAn7ppNlBnKOWCbCx3jN+LzgwnfTb3c=",
  "environment.js": "sha256-stowCH9/QCMEGc2No6XWVYROp2UeL/ooe83plyYCJpM=",
  "index.html": "sha256-4e2aQjWEgo/+9S3+bRKCUfiT1Aw19OToRV9jCgSgLtQ=",
  "install.js": "sha256-IA2CmxsqRkXJyLVaUTEKL+9aU60gTsT6F5r2e2Ak/lI=",
  "js/core/ai-guard.js": "sha256-Q0jpgt2yBxC+J5KsAkLZQ1M6+8pOjOCs1AlwLBO+yl4=",
  "js/core/answers.js": "sha256-gVDKPh4PpL0qFbBIIhxQrtzIg8vMH9J5Eday+z5aSvs=",
  "js/core/categories.js": "sha256-jqeX3ZEmdAbcu/32bhpzKnwPlBm2JRR6x03kIpT64x4=",
  "js/core/language.js": "sha256-8e5LryGvA08oETxTGcxvUo57QSveHBI+24NLytpUOF4=",
  "js/core/mask.js": "sha256-CUH0qQvBa9Pvn2N5DkpzGZyL603wkjkg/Is0Dor0Xz8=",
  "js/core/questions.js": "sha256-oBfPzG4oErbCetl/8rzTQzLJtUF3eNw/rxIuzmdfquw=",
  "js/core/summarizer.js": "sha256-Aj1fAPxkshnPRV01VTlDvYuRoSxNFWgCtPZ7jyIJc8U=",
  "manifest.webmanifest": "sha256-LjwTDSgT7ulQoUIZzGX5eKALfcc6TjB7GzkRNPjzccg=",
  "pilot.css": "sha256-D3+4oJSj2FX4bc+4TB64Wr1PyQkNfw0x2nXDK+q6va0=",
  "pilot/example.js": "sha256-7hr+/qssDe2gf2DDValjUSGsDU5CsvMa9maiJQv9Zv0=",
  "pilot/training.js": "sha256-4gHzIhfiVkC6Ou2l1Ahp1iPZ18vKlR2w0/22C9Do2ks=",
  "pilot/workflow.js": "sha256-1qwtcRrD8BBQTHwWnzX6vLPakbJXWmhzS0Yu8ZPLhEA=",
  "sample-roster.js": "sha256-Egp4ZaG5BJDIBffhkj1wu0tCQSRO9TSGIfvEQo4ywsE=",
  "shift.css": "sha256-+YNOOQDevl+LFhr4wJnBNHLRd1UiGZogshUIgr1pFaQ=",
  "shift.js": "sha256-BSC4f5twLdeqnZlk3hxqvMKpcviigFxaqPwT7teWrEM="
};
const urls=new Map(Object.keys(files).map(path=>[new URL(path,root).href,path]));
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(version).then(cache=>cache.addAll(Array.from(urls,([url,path])=>
    new Request(url,{mode:'same-origin',credentials:'omit',redirect:'error',cache:'reload',integrity:files[path]})))));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys
    .filter(key=>key.startsWith(prefix)&&key!==version)
    .map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  const request=event.request;
  if(request.method!=='GET'||request.headers.has('range'))return;
  const url=new URL(request.url);
  url.hash='';
  const key=url.href===root?new URL('index.html',root).href:url.href;
  if(!urls.has(key))return;
  // Never cache a runtime response. No parameters, records, external URLs or POSTs.
  event.respondWith(caches.open(version).then(cache=>cache.match(key))
    .then(cached=>cached||fetch(request)));
});
