import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeZip, readZip, fillDocumentXml, fillDocx } from '../lib/docx.js';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const TEMPLATE = `<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body><w:p><w:r><w:t>OLD TEXT</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134"/><w:docGrid w:linePitch="360"/></w:sectPr></w:body></w:document>`;
const TEXT = 'خطبة الجمعة\nقال الله تعالى: ﴿وَمِنْ آيَاتِهِ﴾ (متفق عليه) & "اختبار"';

test('zip round-trips stored names and bytes', async () => {
  const files = new Map([['a.txt', new TextEncoder().encode('مرحبا'.repeat(40))], ['dir/b.bin', new Uint8Array([0, 1, 2, 255])]]);
  const back = await readZip(await writeZip(files));
  assert.deepEqual([...back.keys()], ['a.txt', 'dir/b.bin']);
  assert.equal(new TextDecoder().decode(back.get('a.txt')), 'مرحبا'.repeat(40));
  assert.deepEqual([...back.get('dir/b.bin')], [0, 1, 2, 255]);
});

test('template body is replaced, old text removed, section kept', () => {
  const out = fillDocumentXml(TEMPLATE, TEXT, { orientation: 'portrait', columns: 1 });
  assert.ok(!out.includes('OLD TEXT'));
  assert.ok(out.includes('خطبة الجمعة'));
  assert.ok(out.includes('w:pgMar w:top="1134"'));
  assert.ok(out.includes('<w:docGrid'));
});

test('verses are blue and bold, references are 11pt, body is 18pt', () => {
  const out = fillDocumentXml(TEMPLATE, TEXT, { orientation: 'portrait', columns: 1 });
  assert.ok(out.includes('<w:color w:val="1D4ED8"/>'));
  assert.ok(out.includes('<w:sz w:val="36"/>'));
  assert.ok(out.includes('<w:sz w:val="22"/>'));
});

test('special characters are escaped', () => {
  const out = fillDocumentXml(TEMPLATE, TEXT, {});
  assert.ok(out.includes('&amp;'));
  assert.ok(out.includes('&quot;اختبار&quot;') || out.includes('&quot;'));
  assert.ok(!out.includes('& '));
});

test('landscape and two columns are written to the section', () => {
  const out = fillDocumentXml(TEMPLATE, TEXT, { orientation: 'landscape', columns: 2 });
  assert.ok(out.includes('w:w="16838" w:h="11906" w:orient="landscape"'));
  assert.ok(out.includes('<w:cols w:num="2"'));
});

test('fillDocx produces a readable docx with the new body', async () => {
  const src = await writeZip(new Map([['word/document.xml', new TextEncoder().encode(TEMPLATE)], ['word/styles.xml', new TextEncoder().encode('<s/>')]]));
  const out = await readZip(await fillDocx(src, TEXT, {}));
  const doc = new TextDecoder().decode(out.get('word/document.xml'));
  assert.ok(doc.includes('خطبة الجمعة'));
  assert.ok(out.has('word/styles.xml'));
});

test('header and heading lines take the template colors and fonts, body does not', () => {
  const tpl = `<w:body><w:p><w:pPr><w:bidi/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Rakkas"/><w:color w:val="ff9900"/><w:sz w:val="34"/></w:rPr><w:t>خطبة الجمعة</w:t></w:r></w:p><w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:rPr><w:color w:val="ff00ff"/></w:rPr><w:t>الخطبة الثانية</w:t></w:r></w:p><w:p><w:r><w:rPr><w:rFonts w:ascii="Lemonada"/></w:rPr><w:t>نص قديم</w:t></w:r></w:p><w:sectPr></w:sectPr></w:body>`;
  const xml = `<w:document xmlns:w="${W}">${tpl}</w:document>`;
  const out = fillDocumentXml(xml, 'خطبة الجمعة\nنص الخطبة الأولى\nالخطبة الثانية', {});
  assert.ok(out.includes('<w:color w:val="ff9900"/>'), 'header color kept');
  assert.ok(out.includes('<w:rFonts w:ascii="Rakkas"/>'), 'header font kept');
  assert.ok(out.includes('<w:color w:val="ff00ff"/>'), 'heading color kept');
  assert.ok(!out.includes('Lemonada'), 'template body font not copied into body text');
  assert.ok(!out.includes('نص قديم'));
});

test('leading image paragraphs from the template are kept', () => {
  const withImage = TEMPLATE.replace('<w:body>', '<w:body><w:p><w:r><w:drawing><wp:inline/></w:drawing></w:r></w:p>')
    .replace('<w:t>OLD TEXT</w:t>', '<w:rPr><w:rFonts w:ascii="Amiri" w:cs="Amiri"/></w:rPr><w:t>OLD TEXT</w:t>');
  const out = fillDocumentXml(withImage, TEXT, {});
  assert.ok(out.includes('<w:drawing>'), 'image kept');
  assert.ok(!out.includes('w:cs="Amiri"'), 'a font of an unrelated paragraph is not copied');
  assert.ok(!out.includes('OLD TEXT'));
});
