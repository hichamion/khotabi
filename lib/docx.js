// ملفات .docx بلا مكتبات خارجية: قراءة وكتابة ZIP، وتعبئة نص القالب داخل word/document.xml.
// يعتمد على CompressionStream/DecompressionStream المتوفرين في المتصفحات الحديثة وNode 18+.
import { parseFormatted, runsOf } from './format.js';

const enc = new TextEncoder();
const dec = new TextDecoder();

// ---------- ZIP ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function transform(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

const inflateRaw = (bytes) => transform(bytes, new DecompressionStream('deflate-raw'));
const deflateRaw = (bytes) => transform(bytes, new CompressionStream('deflate-raw'));

// يقرأ ملف ZIP ويعيد Map: اسم الملف -> محتواه
export async function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('الملف ليس ZIP صالحاً.');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('بنية ZIP غير متوقعة.');
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(start, start + compSize);
    files.set(name, method === 8 ? await inflateRaw(raw) : new Uint8Array(raw));
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// يكتب ZIP بضغط deflate. الملفات بترتيب الإدخال.
export async function writeZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBytes = enc.encode(name);
    const comp = await deflateRaw(data);
    const crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true);
    head.setUint16(4, 20, true);
    head.setUint16(6, 0x0800, true); // أسماء بترميز UTF-8
    head.setUint16(8, 8, true);
    head.setUint16(10, 0, true);
    head.setUint16(12, 0x21, true);
    head.setUint32(14, crc, true);
    head.setUint32(18, comp.length, true);
    head.setUint32(22, data.length, true);
    head.setUint16(26, nameBytes.length, true);
    head.setUint16(28, 0, true);
    parts.push(new Uint8Array(head.buffer), nameBytes, comp);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 8, true);
    cd.setUint16(12, 0, true);
    cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, comp.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + comp.length;
  }
  const cdSize = central.reduce((n, a) => n + a.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.size, true);
  end.setUint16(10, files.size, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const total = all.reduce((n, a) => n + a.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const a of all) { out.set(a, at); at += a.length; }
  return out;
}

// ---------- تعبئة word/document.xml ----------
const esc = (s) => s.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[m]));
const JC = { right: null, center: 'center', left: 'left', justify: 'both' };

// تنسيق أسطر الترويسة بالترتيب: السطر الأحمر، العنوان (كوفي أزرق غامق أكبر)، التاريخ، الإعداد، الشرطات
const HEADER_STYLES = [
  { color: 'B91C1C', bold: true, size: 20 },
  { font: 'Reem Kufi', color: '1E3A8A', bold: true, size: 28 },
  { color: '000000', bold: false, size: 18 },
  { color: '000000', bold: false, size: 16 },
  { color: '000000', bold: false, size: 12 },
];

// فقرات WordprocessingML من النص المنسّق: الآيات والأحاديث والتخريج بصفاتها
export function paragraphsXml(text, page = {}) {
  const parsed = parseFormatted(text, { align: page.align || 'right' });
  const runs = runsOf(parsed);
  // السطر الفارغ بين الفقرات لا يصبح فقرة فارغة؛ المسافة بين الفقرات تأتي من spacing
  const items = parsed.paragraphs.filter((p) => /\S/.test(p.text));
  const firstPart = items.findIndex((p) => p.text.trim() === 'الخطبة الأولى');
  return items.map((p, i) => {
    // أسطر الترويسة قبل "الخطبة الأولى": تنسيق ثابت (الألوان والخط والحجم) في وسط السطر
    if (firstPart > 0 && i < firstPart && i < HEADER_STYLES.length) {
      const hs = HEADER_STYLES[i];
      const rpr = [
        hs.font ? `<w:rFonts w:ascii="${hs.font}" w:hAnsi="${hs.font}" w:cs="${hs.font}"/>` : '',
        hs.bold ? '<w:b/><w:bCs/>' : '',
        `<w:color w:val="${hs.color}"/>`,
        `<w:sz w:val="${hs.size * 2}"/><w:szCs w:val="${hs.size * 2}"/>`,
        '<w:rtl/>',
      ].join('');
      return `<w:p><w:pPr><w:bidi/><w:spacing w:after="60" w:line="360" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${esc(p.text)}</w:t></w:r></w:p>`;
    }
    const jc = JC[p.align] ?? null;
    // أسطر الترويسة والعناوين تأخذ تنسيق الفقرة المقابلة في القالب (ألوان وخطوط ومحاذاة)
    const tpl = page.styleFor ? page.styleFor(p.text) : null;
    let ppr = `<w:pPr><w:bidi/><w:spacing w:after="120" w:line="360" w:lineRule="auto"/>${jc ? `<w:jc w:val="${jc}"/>` : ''}</w:pPr>`;
    if (tpl?.pPr) ppr = `<w:pPr>${tpl.pPr}</w:pPr>`;
    const segs = runs
      .filter((r) => r.end > p.start && r.start < p.end)
      .map((r) => ({ ...r, start: Math.max(r.start, p.start), end: Math.min(r.end, p.end) }))
      .filter((r) => r.end > r.start);
    const body = segs.map((r) => {
      const half = Math.round(r.size * 2);
      const rpr = tpl?.rPr
        ? tpl.rPr
        : [
          r.bold ? '<w:b/><w:bCs/>' : '',
          r.color ? `<w:color w:val="${r.color.slice(1).toUpperCase()}"/>` : '',
          `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`,
          '<w:rtl/>',
        ].join('');
      return `<w:r><w:rPr>${rpr}</w:rPr><w:t xml:space="preserve">${esc(parsed.plain.slice(r.start, r.end))}</w:t></w:r>`;
    }).join('');
    return `<w:p>${ppr}${body}</w:p>`;
  }).join('');
}

// يضبط الصفحة (عمودية/أفقية) وعدد الأعمدة في آخر sectPr
export function applyPageXml(sectPr, page = {}) {
  let s = sectPr;
  // الاتجاه وعدد الأعمدة يُغيَّران فقط إن اختارهما المستخدم، وإلا يبقى ما في القالب
  if (page.orientation === 'portrait' || page.orientation === 'landscape') {
    const landscape = page.orientation === 'landscape';
    const w = landscape ? 16838 : 11906; // A4 بالتويبات
    const h = landscape ? 11906 : 16838;
    s = s.replace(/<w:pgSz[^>]*\/>/, '');
    const pgSz = `<w:pgSz w:w="${w}" w:h="${h}"${landscape ? ' w:orient="landscape"' : ' w:orient="portrait"'}/>`;
    s = s.replace(/(<w:sectPr[^>]*>)/, `$1${pgSz}`);
  }
  if (page.columns === 1 || page.columns === 2) {
    const cols = page.columns === 2 ? '<w:cols w:num="2" w:space="720"/>' : '<w:cols w:space="720"/>';
    s = s.replace(/<w:cols[^>]*\/>|<w:cols[^>]*>[\s\S]*?<\/w:cols>/, '');
    s = s.includes('<w:docGrid') ? s.replace(/(<w:docGrid)/, `${cols}$1`) : s.replace(/<\/w:sectPr>/, `${cols}</w:sectPr>`);
  }
  return s;
}

// الفقرات العليا في القالب التي تحوي صورة أو رسماً (مثل الشعار) تبقى كما هي قبل النص،
// لأن استبدال الجسم كله كان يحذفها.
function leadingDrawings(inner) {
  const paras = inner.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
  const keep = [];
  for (const p of paras) {
    // النص المرئي فقط: المسافات والمحارف غير المرئية لا تُعد نصاً
    const visible = (p.match(/<w:t[ >][^<]*/g) || []).map((t) => t.replace(/^<w:t[^>]*>/, '')).join('')
      .replace(/[\s\u200B-\u200F\uFEFF\u00A0]/g, '');
    if (visible) break;
    if (/<w:drawing|<w:pict/.test(p)) keep.push(p);
  }
  return keep.join('');
}

const strip = (x) => String(x).replace(/[\u064B-\u0652\u0670]/g, '').replace(/\s+/g, ' ').trim();
const DATE = /\d{2}-\d{2}-\d{4}/;

// فقرات القالب ذات النص: نصها ومحاذاتها وخطوطها وألوانها
function templateParagraphs(inner) {
  const paras = inner.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || [];
  return paras.map((p) => {
    const text = (p.match(/<w:t[ >][^<]*/g) || []).map((t) => t.replace(/^<w:t[^>]*>/, '')).join('').trim();
    const pPr = (p.match(/<w:pPr>([\s\S]*?)<\/w:pPr>/) || [])[1] || '';
    const runs = p.match(/<w:r[ >][\s\S]*?<\/w:r>/g) || [];
    const textRun = runs.find((r) => /<w:t[ >][^<]*\S/.test(r));
    const rPr = textRun ? ((textRun.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/) || [])[1] || '') : '';
    const style = (p.match(/<w:pStyle w:val="([^"]+)"/) || [])[1] || '';
    return { text, pPr: pPr.replace(/<w:pStyle[^>]*\/>/, ''), rPr, style, raw: p };
  }).filter((x) => x.text);
}

// يحدد تنسيق القالب لكل فقرة من الترويسة والعناوين، بحسب نصها
export function templateStyler(inner) {
  const tpl = templateParagraphs(inner);
  const find = (pred) => tpl.find(pred);
  let titleDone = false;
  let seenHeader = false;
  return (text) => {
    const t = strip(text);
    if (!t) return null;
    let hit = null;
    if (/^-+$/.test(t)) hit = find((x) => /^-+$/.test(strip(x.text)));
    else if (DATE.test(t)) hit = find((x) => DATE.test(x.text));
    else if (t === 'خطبة الجمعة') { seenHeader = true; hit = find((x) => strip(x.text) === t); }
    else if (t.startsWith('إعداد وإلقاء')) hit = find((x) => strip(x.text).startsWith('إعداد وإلقاء'));
    else if (t === 'الإمام هشام اجحيلل') hit = find((x) => strip(x.text) === t);
    else if (t === 'الخطبة الأولى') hit = find((x) => strip(x.text) === t);
    else if (t === 'الخطبة الثانية') hit = find((x) => x.style === 'Heading2');
    else if (!titleDone && !seenHeader) {
      titleDone = true;
      hit = find((x) => x.style === 'Heading3' && !DATE.test(x.text));
    }
    if (!hit) return null;
    const rPr = hit.rPr.includes('<w:rtl') ? hit.rPr : `${hit.rPr}<w:rtl/>`;
    return { pPr: hit.pPr, rPr };
  };
}

// يستبدل نص الجسم بنص الخطبة، ويحفظ الصور العليا وإعدادات القسم من القالب
export function fillDocumentXml(xml, text, page = {}) {
  const bodyStart = xml.indexOf('<w:body>');
  const bodyEnd = xml.lastIndexOf('</w:body>');
  if (bodyStart < 0 || bodyEnd < 0) throw new Error('ملف القالب لا يحتوي على جسم مستند.');
  const inner = xml.slice(bodyStart + '<w:body>'.length, bodyEnd);
  const match = inner.match(/<w:sectPr[\s\S]*<\/w:sectPr>/);
  const sect = applyPageXml(match ? match[0] : '<w:sectPr></w:sectPr>', page);
  const head = leadingDrawings(inner);
  const styleFor = templateStyler(inner);
  return `${xml.slice(0, bodyStart)}<w:body>${head}${paragraphsXml(text, { ...page, styleFor })}${sect}${xml.slice(bodyEnd)}`;
}

// يأخذ ملف .docx للقالب ويعيد .docx جديداً بنص الخطبة
// أبعاد صورة PNG من ترويستها (IHDR)، بلا مكتبات
export function pngSize(bytes) {
  const b = bytes;
  const sig = [0x89, 0x50, 0x4e, 0x47];
  if (!sig.every((v, i) => b[i] === v)) throw new Error('الصورة ليست PNG.');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}

// يستبدل صورة الترويسة في القالب بصورة جديدة، ويعدّل ارتفاعها لتبقى بنسبتها الأصلية،
// ويجعلها خلف النص حتى تظهر أسطر الترويسة فوقها.
function replaceHeaderImage(files, xml, image) {
  const embed = xml.match(/<a:blip [^>]*r:embed="(rId\d+)"/);
  if (!embed) return xml;
  const rels = dec.decode(files.get('word/_rels/document.xml.rels') || new Uint8Array());
  const rel = rels.match(new RegExp(`<Relationship [^>]*Id="${embed[1]}"[^>]*Target="([^"]+)"`));
  if (!rel) return xml;
  const { width, height } = pngSize(image);
  files.set(`word/${rel[1]}`, image);
  const cx0 = (xml.match(/<wp:extent cx="(\d+)"/) || [])[1];
  if (cx0) {
    const cx = Number(cx0);
    const cy = Math.round((cx * height) / width);
    xml = xml.replace(/(<(?:wp:extent|a:ext) cx=")(\d+)(" cy=")(\d+)(")/g,
      (m, a, x, b2, y, c) => (x === cx0 ? `${a}${x}${b2}${cy}${c}` : m));
  }
  return xml.replace(/behindDoc="0"/g, 'behindDoc="1"');
}

export async function fillDocx(templateBytes, text, page = {}, opts = {}) {
  const files = await readZip(templateBytes);
  const doc = files.get('word/document.xml');
  if (!doc) throw new Error('القالب ليس ملف Word صالحاً.');
  let xml = fillDocumentXml(dec.decode(doc), text, page);
  if (opts.headerImage) xml = replaceHeaderImage(files, xml, opts.headerImage);
  files.set('word/document.xml', enc.encode(xml));
  return writeZip(files);
}
