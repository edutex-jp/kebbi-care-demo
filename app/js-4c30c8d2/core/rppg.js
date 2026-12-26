// rPPG（カメラ映像から脈拍を推定）の端末内リファレンス実装。
// POS法（Wang et al., 2017）＋周波数解析。Qbit rPPG解析APIが使えない時の予備・デモ用。
// 結果は「参考値」であり、診断には使わない。

/** 不等間隔サンプル [{t(ms), r, g, b}] を fs Hz の等間隔に線形補間。 */
export function resample(samples, fs = 30) {
  if (samples.length < 2) return { r: [], g: [], b: [], fs };
  const t0 = samples[0].t;
  const t1 = samples[samples.length - 1].t;
  const n = Math.floor(((t1 - t0) / 1000) * fs);
  const out = { r: [], g: [], b: [], fs };
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + (i * 1000) / fs;
    while (j < samples.length - 2 && samples[j + 1].t < t) j++;
    const a = samples[j];
    const c = samples[j + 1];
    const w = c.t === a.t ? 0 : (t - a.t) / (c.t - a.t);
    out.r.push(a.r + (c.r - a.r) * w);
    out.g.push(a.g + (c.g - a.g) * w);
    out.b.push(a.b + (c.b - a.b) * w);
  }
  return out;
}

/** POS法で脈波信号を作る。 */
export function pos(rgb) {
  const N = rgb.g.length;
  const L = Math.max(8, Math.round(1.6 * rgb.fs));
  const h = new Array(N).fill(0);
  for (let n = 0; n + L <= N; n++) {
    let mr = 0, mg = 0, mb = 0;
    for (let k = n; k < n + L; k++) { mr += rgb.r[k]; mg += rgb.g[k]; mb += rgb.b[k]; }
    mr /= L; mg /= L; mb /= L;
    const s1 = [], s2 = [];
    for (let k = n; k < n + L; k++) {
      const cr = rgb.r[k] / (mr || 1), cg = rgb.g[k] / (mg || 1), cb = rgb.b[k] / (mb || 1);
      s1.push(cg - cb);
      s2.push(-2 * cr + cg + cb);
    }
    const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length) || 1e-9; };
    const alpha = sd(s1) / sd(s2);
    const p = s1.map((v, i) => v + alpha * s2[i]);
    const pm = p.reduce((x, y) => x + y, 0) / L;
    for (let i = 0; i < L; i++) h[n + i] += p[i] - pm;
  }
  return h;
}

/** 0.7〜3.0Hz（42〜180回/分）でパワーが最大の周波数を探す。 */
export function dominantRate(signal, fs, lo = 0.7, hi = 3.0) {
  const N = signal.length;
  if (N < fs * 5) return { bpm: null, quality: 0 };
  const mean = signal.reduce((a, b) => a + b, 0) / N;
  const x = signal.map((v, i) => (v - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))));
  let best = { f: 0, p: 0 };
  let total = 0;
  const powers = [];
  for (let f = lo; f <= hi + 1e-9; f += 0.01) {
    let re = 0, im = 0;
    const w = (2 * Math.PI * f) / fs;
    for (let i = 0; i < N; i++) { re += x[i] * Math.cos(w * i); im -= x[i] * Math.sin(w * i); }
    const p = re * re + im * im;
    powers.push([f, p]);
    total += p;
    if (p > best.p) best = { f, p };
  }
  // 品質：ピーク±0.1Hzのパワーが帯域全体に占める割合
  const near = powers.filter(([f]) => Math.abs(f - best.f) <= 0.1).reduce((a, [, p]) => a + p, 0);
  const quality = total ? near / total : 0;
  return { bpm: Math.round(best.f * 60), quality: Math.round(quality * 100) / 100 };
}

// デモ向けの信号棄却条件。品質はスペクトル集中度であり、医学的な精度ではない。
const retry = (message, quality = 0) => ({ bpm: null, level: '低', quality, message });
export function signalIssue(samples) {
  if (!Array.isArray(samples) || samples.length < 2 || samples.length > 12000) return '測定時間が足りません。';
  let jumps = 0, dark = 0, flat = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i], prev = samples[i - 1];
    if (!s || !Number.isFinite(s.t) || [s.r, s.g, s.b].some(n => !Number.isFinite(n) || n < 0 || n > 255))
      return '映像を読み取れません。';
    if (prev && (s.t <= prev.t || s.t - prev.t > 500)) return '映像が途切れました。';
    if (prev && Math.abs(s.g - prev.g) > 5) jumps++;
    if (s.contrast != null && s.contrast < 2) flat++;
    if (s.g < 25 || s.g > 235 || s.r > 249 || s.b < 8) dark++;
  }
  const seconds = (samples.at(-1).t - samples[0].t) / 1000;
  if (seconds < 8 || seconds > 65 || samples.length / seconds < 10) return '映像の長さかフレーム数が足りません。';
  if (dark / samples.length > .1) return '顔が明るく均一に映るように、照明を調整してください。';
  if (flat / samples.length > .2) return '映像が単色に近いため測れません。顔を枠に合わせてください。';
  if (jumps / samples.length > .03) return '動きや明るさの変化が大きすぎます。';
  return '';
}

export function estimatePulse(samples, fs = 30) {
  const issue = signalIssue(samples);
  if (issue) return retry(issue);
  const rgb = resample(samples, fs);
  const sig = pos(rgb);
  const rms = Math.sqrt(sig.reduce((sum, x) => sum + x * x, 0) / sig.length);
  const weak = '信号が不安定です。顔を枠に合わせ、明るい場所で動かずに測り直してください。';
  if (rms < .001 || !Number.isFinite(rms)) return retry(weak);
  const result = dominantRate(sig, fs);
  if (!result.bpm || result.quality < .35) return retry(weak, result.quality);
  const half = Math.floor(sig.length / 2);
  if (half >= fs * 5) {
    for (const part of [sig.slice(0, half), sig.slice(half)]) {
      const sub = dominantRate(part, fs);
      if (sub.quality < .25 || Math.abs(result.bpm - sub.bpm) > 8) return retry(weak, result.quality);
    }
  }
  return { ...result, level: result.quality >= .55 ? '良' : '可', seconds: Math.round(rgb.g.length / fs), message: '' };
}
