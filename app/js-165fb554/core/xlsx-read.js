// Excel（.xlsx）の表を、この端末の中だけで読む。値だけを取り出し、書式・図・マクロは読まない。
const MAX = 40 * 1024 * 1024; // 広げた後の大きさの上限（壊れたファイルや、わざと大きくしたファイルを断る）
const bad = (m) => Object.assign(new Error(m), { status: 400, code: 'book' });
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (_, x, d, n) => (n ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n] : String.fromCodePoint(x ? parseInt(x, 16) : +d)));
const attr = (tag, name) => { const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag); return m ? decode(m[1]) : ''; };

async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw bad('Excelのファイルとして読めませんでした。');
  const files = new Map();
  let at = v.getUint32(end + 16, true), total = 0;
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw bad('Excelのファイルが壊れています。');
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), full = v.getUint32(at + 24, true), nameLen = v.getUint16(at + 28, true), head = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen));
    if ((total += full) > MAX) throw bad('Excelのファイルが大きすぎます。');
    files.set(name, async () => {
      const from = head + 30 + v.getUint16(head + 26, true) + v.getUint16(head + 28, true), data = bytes.subarray(from, from + size);
      if (method === 0) return new TextDecoder().decode(data);
      if (method !== 8) throw bad('このExcelの形式には対応していません。');
      const out = [];
      let got = 0;
      const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) break; if ((got += value.length) > MAX) throw bad('Excelのファイルが大きすぎます。'); out.push(value); }
      return new Blob(out).text();
    });
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}
// ふりがな（rPh）は値に含めない
const words = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => decode(m[1] || '')).join('');
const column = (ref) => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** { シート名: [[値, …], …] }。式は、Excelが最後に計算した値を使う。日付は表計算の数値のまま返す。 */
export async function readXlsx(input) {
  const files = await unzip(input instanceof Uint8Array ? input : new Uint8Array(input));
  const get = async (name) => (files.has(name) ? files.get(name)() : '');
  const book = await get('xl/workbook.xml');
  if (!book) throw bad('Excelのファイル（.xlsx）を選んでください。');
  const rels = new Map([...(await get('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\b([^>]*)>/g)].map((m) => [attr(m[1], 'Id'), attr(m[1], 'Target')]));
  const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => words(m[1] || ''));
  const out = {};
  for (const [, tag] of book.matchAll(/<sheet\b([^>]*)>/g)) {
    const target = rels.get(attr(tag, 'r:id')) || '';
    const xml = await get(target.startsWith('/') ? target.slice(1) : `xl/${target}`);
    const rows = [];
    let last = 0;
    for (const [, rowTag, body = ''] of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const no = Number(attr(rowTag, 'r')) || last + 1;
      last = no;
      if (no > 5000) break;
      const row = [];
      for (const [, cellTag, inner = ''] of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const type = attr(cellTag, 't'), value = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        const i = attr(cellTag, 'r') ? column(attr(cellTag, 'r')) : row.length;
        if (i > 200) continue;
        row[i] = type === 'inlineStr' ? words(inner) : value === undefined ? '' : type === 's' ? shared[+value] ?? '' : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : decode(value);
      }
      rows[no - 1] = Array.from(row, (x) => x ?? '');
    }
    out[attr(tag, 'name')] = Array.from(rows, (r) => r || []);
  }
  return out;
}
