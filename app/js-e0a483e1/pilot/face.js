// 顔の読み取り（この端末の中だけで行う）。カメラの映像は保存も送信もしない。
// 送るのは、顔から作った128個の数値だけ。登録写真と比べるのは中継サーバー。
//  部品：@vladmandic/face-api 1.7.15（MIT）。vendor/face-api/ に同梱し、外部からは読み込まない。
import { distance } from '../core/face-match.js';

const BASE = 'vendor/face-api';
let loading = null;
export function loadFace() {
  loading ||= (async () => {
    const f = await import('../../vendor/face-api/face-api.esm.js');
    // GPU が使えない端末では、遅くても動く方に切り替える
    try { await f.tf.setBackend('webgl'); await f.tf.ready(); } catch { await f.tf.setBackend('cpu'); await f.tf.ready(); }
    await Promise.all([f.nets.tinyFaceDetector.loadFromUri(BASE), f.nets.faceLandmark68Net.loadFromUri(BASE), f.nets.faceRecognitionNet.loadFromUri(BASE)]);
    return f;
  })().catch((e) => { loading = null; throw Object.assign(new Error('顔を読み取る部品を開けませんでした。電波のよい所で、もう一度お試しください。'), { cause: e }); });
  return loading;
}
const options = (f, size) => new f.TinyFaceDetectorOptions({ inputSize: size, scoreThreshold: 0.45 });

// 顔の部品の標準の位置（dlib の 68点モデルの平均。眉・下唇は表情で動くため使わない）。
// 照合の部品はこの位置にそろえた顔で学習しているので、傾きと大きさをそろえてから読ませる。
const MEAN_X = [0.490127, 0.490127, 0.490127, 0.490127, 0.36688, 0.426036, 0.490127, 0.554217, 0.613373, 0.121737, 0.187122, 0.265825, 0.334606, 0.260918, 0.182743, 0.645647, 0.714428, 0.793132, 0.858516, 0.79751, 0.719335, 0.254149, 0.340985, 0.428858, 0.490127, 0.551395, 0.639268, 0.726104, 0, 0, 0, 0, 0, 0.290379, 0.428096, 0.490127, 0.552157, 0.689874];
const MEAN_Y = [0.203352, 0.307009, 0.409805, 0.515625, 0.587326, 0.609345, 0.628106, 0.609345, 0.587326, 0.216423, 0.178758, 0.179852, 0.231733, 0.245099, 0.244077, 0.231733, 0.179852, 0.178758, 0.216423, 0.244077, 0.245099, 0.780233, 0.745405, 0.727388, 0.742578, 0.727388, 0.745405, 0.780233, 0, 0, 0, 0, 0, 0.784792, 0.778746, 0.785343, 0.778746, 0.784792];
const CHIP = 150;
/** 68点の位置から、回転・拡大・移動（a, b, tx, ty）を最小二乗で求める。 */
export function chipTransform(points) {
  let n = 0, mx = 0, my = 0, ux = 0, uy = 0;
  const pair = [];
  for (let i = 27; i < 65; i++) {
    if (i >= 55 && i <= 59) continue;
    const u = ((MEAN_X[i - 27] + 0.25) / 1.5) * CHIP, v = ((MEAN_Y[i - 27] + 0.25) / 1.5) * CHIP, { x, y } = points[i];
    pair.push([x, y, u, v]); n++; mx += x; my += y; ux += u; uy += v;
  }
  mx /= n; my /= n; ux /= n; uy /= n;
  let p = 0, q = 0, d = 0;
  for (const [x, y, u, v] of pair) { const X = x - mx, Y = y - my, U = u - ux, V = v - uy; p += X * U + Y * V; q += X * V - Y * U; d += X * X + Y * Y; }
  const a = p / d, b = q / d;
  return { a, b, tx: ux - a * mx + b * my, ty: uy - b * mx - a * my };
}
function chip(source, points, mirror = false) {
  const c = document.createElement('canvas');
  c.width = c.height = CHIP;
  const g = c.getContext('2d'), { a, b, tx, ty } = chipTransform(points);
  g.imageSmoothingQuality = 'high';
  if (mirror) g.setTransform(-a, b, b, a, CHIP - tx, ty); else g.setTransform(a, b, -b, a, tx, ty);
  g.drawImage(source, 0, 0);
  return c;
}

/** 顔の向き。正面が0、端末から見て右を向くとマイナス、左を向くとプラス（-0.5〜0.5）。 */
export function faceTurn(points) {
  const left = points[2].x, right = points[14].x, nose = points[30].x;
  return right > left ? (nose - left) / (right - left) - 0.5 : 0;
}
const average = (list) => { const n = list[0].map((_, i) => list.reduce((s, d) => s + d[i], 0) / list.length); const len = Math.hypot(...n) || 1; const base = Math.hypot(...list[0]) || 1; return n.map((v) => (v / len) * base); };

/** 登録写真から数値を作る。写っている顔が1人でない時は理由を返す。 */
export async function describePhoto(source) {
  const f = await loadFace();
  const bmp = source instanceof Blob ? await createImageBitmap(source, { imageOrientation: 'from-image' }).catch(() => null) : source;
  if (!bmp) return { error: '写真を開けません（JPEGかPNGにしてください）' };
  const w = bmp.width || bmp.videoWidth, h0 = bmp.height || bmp.videoHeight, k = Math.min(1, 900 / Math.max(w, h0));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * k); canvas.height = Math.round(h0 * k);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  for (const size of [416, 608, 320]) {
    const all = await f.detectAllFaces(canvas, options(f, size)).withFaceLandmarks();
    const big = all.filter((d) => d.detection.box.width >= 60).sort((a, b) => b.detection.box.area - a.detection.box.area);
    if (!big.length) continue;
    if (big.length > 1 && big[1].detection.box.area > big[0].detection.box.area * 0.35) return { error: '2人以上写っています' };
    if (Math.abs(faceTurn(big[0].landmarks.positions)) > 0.2) return { error: '横を向いています。正面の写真にしてください' };
    return { descriptor: await describe(f, canvas, big[0]) };
  }
  return { error: '顔が見つかりません。明るい正面の写真にしてください' };
}

/**
 * カメラの前の人を読み取る。正面 → 横 → 正面 の動きで、写真や画面をかざしただけの入り方を減らす。
 * onStep: 'find' | 'near' | 'far' | 'many' | 'hold' | 'turn-left' | 'turn-right' | 'front' | 'done'
 */
export async function scanFace(video, { signal, onStep = () => {}, gentle = false, seconds = 40 } = {}) {
  const f = await loadFace();
  // 端末の持ち方で「正面」は人ごとに少しずれる。はじめに見た正面を基準にして、そこからの動きを見る
  const need = gentle ? 0.06 : 0.085;
  let base = 0, turns = [];
  const again = () => { phase = 'front1'; front = []; after = []; turns = []; };
  const want = Math.random() < 0.5 ? -1 : 1;
  const end = Date.now() + seconds * 1000;
  let phase = 'front1', front = [], after = [], misses = 0;
  const check = () => { if (signal?.aborted) throw new DOMException('中断', 'AbortError'); if (Date.now() > end) throw Object.assign(new Error('時間内に読み取れませんでした。'), { code: 'timeout' }); };
  const step = (s) => onStep(s);
  step('find');
  for (;;) {
    check();
    const found = await f.detectAllFaces(video, options(f, 320)).withFaceLandmarks();
    check();
    const main = found.sort((a, b) => b.detection.box.area - a.detection.box.area)[0];
    if (!main) {
      // 顔が見えなくなったら、別の人に入れ替わったかもしれないので最初からやり直す
      if (++misses > 4 && phase !== 'front1') again();
      step(phase === 'turn' && misses < 5 ? (want < 0 ? 'turn-right' : 'turn-left') : 'find');
      await new Promise((r) => setTimeout(r, 120));
      continue;
    }
    misses = 0;
    if (found.length > 1 && found[1].detection.box.area > main.detection.box.area * 0.3) { again(); step('many'); await new Promise((r) => setTimeout(r, 200)); continue; }
    const ratio = main.detection.box.width / video.videoWidth;
    if (ratio < 0.16) { step('near'); await new Promise((r) => setTimeout(r, 150)); continue; }
    if (ratio > 0.85) { step('far'); await new Promise((r) => setTimeout(r, 150)); continue; }
    const turn = faceTurn(main.landmarks.positions);
    if (phase === 'front1') {
      step('hold');
      const mean = turns.length ? turns.reduce((a, b) => a + b, 0) / turns.length : turn;
      if (Math.abs(turn) > 0.2 || Math.abs(turn - mean) > 0.05) { front = []; turns = []; } // 動いている間は数えない
      if (Math.abs(turn) <= 0.2) { front.push(await describe(f, video, main)); turns.push(turn); }
      // 古いタブレットは1回の読み取りに1秒近くかかるため、正面2回・戻り2回の計4回を平均する
      if (front.length >= 2) { base = turns.reduce((a, b) => a + b, 0) / turns.length; phase = 'turn'; step(want < 0 ? 'turn-right' : 'turn-left'); }
    } else if (phase === 'turn') {
      step(want < 0 ? 'turn-right' : 'turn-left');
      // 高齢の方には向きを問わず、少し動かしてもらうだけにする
      if (gentle ? Math.abs(turn - base) > need : (turn - base) * want > need) {
        if (distance(await describe(f, video, main), average(front)) > 0.62) { again(); continue; }
        phase = 'front2'; step('front');
      }
    } else {
      step('front');
      if (Math.abs(turn - base) < 0.045) after.push(await describe(f, video, main));
      if (after.length >= 2) {
        if (distance(average(after), average(front)) > 0.45) { again(); continue; }
        step('done');
        return { descriptor: average([...front, ...after]), live: true };
      }
    }
    await new Promise((r) => setTimeout(r, 30));
  }
}
// 左右を返した顔の数値と平均して、光の向きや顔の傾きによる違いを減らす
async function describe(f, source, found) {
  const pts = found.landmarks.positions;
  const [d1, d2] = await f.computeFaceDescriptor([chip(source, pts), chip(source, pts, true)]);
  return average([Array.from(d1), Array.from(d2)]);
}

/** カメラの今の映像を、登録用の写真（JPEG）にする。 */
export async function takePhoto(video) {
  const c = document.createElement('canvas');
  const k = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
  c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k);
  c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
}
