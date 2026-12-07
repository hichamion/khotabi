// إنشاء خطبة مباشرة في حساب Google عبر Docs API.
// الدوال الخالصة هنا (buildDocRequests) قابلة للاختبار بدون اتصال.
// إنشاء المستند عبر Drive API فقط: تصدير القالب .docx، تعبئته، ورفعه محوّلاً إلى Google Docs.
import { parseFormatted, runsOf, BODY_SIZE, COLORS } from './format.js';
import { fillDocx } from './docx.js';

const DRIVE = 'https://www.googleapis.com/drive/v3';
export const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/documents https://www.googleapis.com/auth/drive';
const HEADINGS = new Set(['الخطبة الأولى', 'الخطبة الثانية']);

// A4 بالنقاط
const PAGE = { portrait: [595, 842], landscape: [842, 595] };
const ALIGN = { right: 'START', left: 'END', center: 'CENTER', justify: 'JUSTIFIED' };

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return { red: ((n >> 16) & 255) / 255, green: ((n >> 8) & 255) / 255, blue: (n & 255) / 255 };
}

// (غير مستعمل حالياً: بقي للاختبارات. الإنشاء يمر عبر docx.js.) يبني طلبات Docs API batchUpdate.
// page: { orientation: 'portrait'|'landscape', columns: 1|2, align: 'right'|'center'|'left'|'justify' }
export function buildDocRequests(text, { existingEndIndex, style = {}, page = {} } = {}) {
  const startIndex = 1;
  const parsed = parseFormatted(text, { align: page.align || 'right' });
  const insert = parsed.plain + '\n';
  const endText = startIndex + insert.length;
  const requests = [];

  if (existingEndIndex && existingEndIndex - 1 > startIndex) {
    requests.push({ deleteContentRange: { range: { startIndex, endIndex: existingEndIndex - 1 } } });
  }
  requests.push({ insertText: { location: { index: startIndex }, text: insert } });

  // الخط الأساسي للمستند كله
  const base = { fontSize: { magnitude: BODY_SIZE, unit: 'PT' } };
  const baseFields = ['fontSize'];
  if (style.fontFamily) { base.weightedFontFamily = { fontFamily: style.fontFamily }; baseFields.push('weightedFontFamily'); }
  requests.push({ updateTextStyle: { range: { startIndex, endIndex: endText }, textStyle: base, fields: baseFields.join(',') } });

  // مقاطع النص: الغامق والحجم واللون
  for (const run of runsOf(parsed)) {
    const ts = { bold: run.bold, fontSize: { magnitude: run.size, unit: 'PT' } };
    const fields = ['bold', 'fontSize'];
    if (run.color) { ts.foregroundColor = { color: { rgbColor: hexToRgb(run.color) } }; fields.push('foregroundColor'); }
    requests.push({ updateTextStyle: { range: { startIndex: startIndex + run.start, endIndex: startIndex + run.end }, textStyle: ts, fields: fields.join(',') } });
  }

  // الفقرات: الاتجاه والمحاذاة، والعناوين
  for (const p of parsed.paragraphs) {
    const range = { startIndex: startIndex + p.start, endIndex: startIndex + p.end + 1 };
    requests.push({ updateParagraphStyle: { range, paragraphStyle: { direction: 'RIGHT_TO_LEFT', alignment: ALIGN[p.align] || 'START' }, fields: 'direction,alignment' } });
    if (HEADINGS.has(p.text.trim())) {
      requests.push({ updateParagraphStyle: { range, paragraphStyle: { namedStyleType: 'HEADING_2' }, fields: 'namedStyleType' } });
    }
  }

  // اتجاه الصفحة
  const [w, h] = PAGE[page.orientation === 'landscape' ? 'landscape' : 'portrait'];
  requests.push({ updateDocumentStyle: {
    documentStyle: { pageSize: { width: { magnitude: w, unit: 'PT' }, height: { magnitude: h, unit: 'PT' } } },
    fields: 'pageSize',
  } });

  // عمودان للنص
  if (Number(page.columns) === 2) {
    requests.push({ updateSectionStyle: {
      range: { startIndex, endIndex: endText },
      sectionStyle: { columnProperties: [{ paddingEnd: { magnitude: 18, unit: 'PT' } }, {}] },
      fields: 'columnProperties',
    } });
  }

  return requests;
}

// الدالة الرئيسية: تصدّر القالب كملف .docx من درايف، وتستبدل محتواه بالخطبة،
// ثم ترفعه من جديد وتطلب من درايف تحويله إلى Google Docs. لا تحتاج Docs API، فقط Drive API.
export async function createKhutbaDoc({ token, templateId, title, text, page = {}, folderId = '', headerImage }) {
  const templateBytes = await exportTemplateDocx(token, templateId);
  const docx = await fillDocx(templateBytes, text, page, { headerImage });
  const docId = await uploadAsGoogleDoc(token, title, docx, folderId);
  return { docId, url: `https://docs.google.com/document/d/${docId}/edit` };
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export async function exportTemplateDocx(token, templateId) {
  const res = await fetch(`${DRIVE}/files/${encodeURIComponent(templateId)}/export?mimeType=${encodeURIComponent(DOCX_MIME)}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`تعذّر تصدير القالب من درايف (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
}

// رفع متعدد الأجزاء: البيانات الوصفية (الاسم ونوع Google Docs) ثم ملف .docx
export async function uploadAsGoogleDoc(token, name, docxBytes, folderId = '') {
  const boundary = `khutba${Date.now().toString(36)}`;
  const enc = new TextEncoder();
  const metaObj = { name, mimeType: 'application/vnd.google-apps.document' };
  if (folderId) metaObj.parents = [folderId]; // المجلد الذي تُحفظ فيه الخطبة
  const meta = JSON.stringify(metaObj);
  const head = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${DOCX_MIME}\r\n\r\n`);
  const tail = enc.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + docxBytes.length + tail.length);
  body.set(head, 0);
  body.set(docxBytes, head.length);
  body.set(tail, head.length + docxBytes.length);
  const res = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,parents', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json())?.error?.message || ''; } catch { /* ignore */ }
    throw new Error(`تعذّر رفع الخطبة إلى درايف (${res.status})${msg ? ': ' + msg : ''}`);
  }
  const created = await res.json();
  // تحقّق من المكان الفعلي: لا نعرض النجاح إذا لم يقع الملف في المجلد المطلوب
  if (folderId && !(created.parents || []).includes(folderId)) {
    throw new Error('تم إنشاء الملف لكنه لم يُحفظ في المجلد المطلوب. تحقّق من معرّف المجلد في الإعدادات.');
  }
  return created.id;
}

export { COLORS };

// معلومات للعرض فقط: الحساب الذي أُنشئت به الخطبة واسم المجلد الذي حُفظت فيه.
// أي خطأ هنا لا يوقف شيئاً، فتُعاد قيم فارغة.
export async function describeSave(token, folderId) {
  const headers = { authorization: `Bearer ${token}` };
  const info = { account: '', folder: '' };
  try {
    const about = await fetch(`${DRIVE}/about?fields=user(emailAddress)`, { headers }).then((r) => r.json());
    info.account = about?.user?.emailAddress || '';
  } catch { /* ignore */ }
  if (folderId) {
    try {
      const res = await fetch(`${DRIVE}/files/${encodeURIComponent(folderId)}?fields=name,trashed`, { headers });
      const data = await res.json();
      info.folder = res.ok && !data.trashed ? data.name : `غير متاح (${res.status})`;
    } catch { info.folder = 'غير متاح'; }
  } else {
    info.folder = 'جذر My Drive';
  }
  return info;
}
