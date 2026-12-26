// 顔の照合（128個の数値どうしの距離）。端末で作った数値と、登録写真から作った数値を比べる。
// 0に近いほど似ている。一般的な目安は0.6だが、1人を大勢の中から探すため、厳しめの値と「2位との差」を使う。
export const FACE_LIMIT = 0.48;
export const FACE_MARGIN = 0.05;
export const validDescriptor = (d) => Array.isArray(d) && d.length === 128 && d.every((v) => Number.isFinite(v) && Math.abs(v) < 2) && d.some((v) => v !== 0);
export function distance(a, b) {
  let s = 0;
  for (let i = 0; i < 128; i++) s += (a[i] - b[i]) ** 2;
  return Math.sqrt(s);
}
/** people: [{ id, descriptors:[[128]] }]。戻り値 { ok, id, distance, reason } */
export function findFace(descriptor, people, { limit = FACE_LIMIT, margin = FACE_MARGIN } = {}) {
  const ranked = people.filter((p) => p.descriptors?.length).map((p) => ({ id: p.id, distance: Math.min(...p.descriptors.map((d) => distance(descriptor, d))) })).sort((a, b) => a.distance - b.distance);
  if (!ranked.length) return { ok: false, reason: 'no_photo' };
  const [best, second] = ranked;
  if (best.distance > limit) return { ok: false, reason: 'no_match', distance: best.distance };
  if (second && second.distance - best.distance < margin) return { ok: false, reason: 'similar', distance: best.distance };
  return { ok: true, id: best.id, distance: best.distance };
}
