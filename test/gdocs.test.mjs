import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDocRequests } from '../lib/gdocs.js';
import { parseFormatted, BODY_SIZE, SMALL_SIZE } from '../lib/format.js';

const SAMPLE = [
  'خطبة الجمعة',
  '[[b]]إعداد وإلقاء :[[/]]',
  'الإمام هشام اجحيلل',
  '----------',
  'الخطبة الأولى',
  'قال الله تعالى: ﴿وَمِنْ آيَاتِهِ﴾ والحمد لله (متفق عليه).',
  'الخطبة الثانية',
  'اللهم اجعلنا من المتقين.',
].join('\n');

test('inserted text has no formatting markers', () => {
  const insert = buildDocRequests(SAMPLE, { existingEndIndex: 1 })
    .find((r) => r.insertText).insertText.text;
  assert.ok(!insert.includes('[['));
  assert.ok(insert.endsWith('\n'));
  assert.ok(insert.includes('قال الله تعالى: ﴿وَمِنْ آيَاتِهِ﴾ والحمد لله (متفق عليه).'));
});

test('verse runs are blue, bold and body-sized in the requests', () => {
  const reqs = buildDocRequests(SAMPLE, { existingEndIndex: 1 });
  const insert = reqs.find((r) => r.insertText).insertText.text;
  const verse = reqs.find((r) => r.updateTextStyle?.textStyle?.foregroundColor &&
    insert.slice(r.updateTextStyle.range.startIndex - 1, r.updateTextStyle.range.endIndex - 1) === '﴿وَمِنْ آيَاتِهِ﴾');
  assert.ok(verse, 'verse run found');
  assert.equal(verse.updateTextStyle.textStyle.bold, true);
  assert.equal(verse.updateTextStyle.textStyle.fontSize.magnitude, BODY_SIZE);
});

test('takhrij is small (11pt) and not bold', () => {
  const reqs = buildDocRequests(SAMPLE, { existingEndIndex: 1 });
  const insert = reqs.find((r) => r.insertText).insertText.text;
  const tk = reqs.find((r) => r.updateTextStyle?.textStyle?.fontSize?.magnitude === SMALL_SIZE);
  assert.ok(tk);
  assert.equal(insert.slice(tk.updateTextStyle.range.startIndex - 1, tk.updateTextStyle.range.endIndex - 1), '(متفق عليه)');
  assert.equal(tk.updateTextStyle.textStyle.bold, false);
});

test('whole inserted range gets the body size first', () => {
  const reqs = buildDocRequests(SAMPLE, { existingEndIndex: 1 });
  const insert = reqs.find((r) => r.insertText).insertText.text;
  const whole = reqs.find((r) => r.updateTextStyle);
  assert.equal(whole.updateTextStyle.range.endIndex, 1 + insert.length);
  assert.equal(whole.updateTextStyle.textStyle.fontSize.magnitude, BODY_SIZE);
});

test('deletes old content only when the template has content', () => {
  const withOld = buildDocRequests(SAMPLE, { existingEndIndex: 500 });
  assert.equal(withOld[0].deleteContentRange.range.endIndex, 499);
  const empty = buildDocRequests(SAMPLE, { existingEndIndex: 1 });
  assert.ok(!empty.some((r) => r.deleteContentRange));
});

test('every paragraph is right-to-left and headings are styled', () => {
  const reqs = buildDocRequests(SAMPLE, { existingEndIndex: 1 });
  const parsed = parseFormatted(SAMPLE);
  const rtl = reqs.filter((r) => r.updateParagraphStyle?.paragraphStyle?.direction === 'RIGHT_TO_LEFT');
  assert.equal(rtl.length, parsed.paragraphs.length);
  const headings = reqs.filter((r) => r.updateParagraphStyle?.paragraphStyle?.namedStyleType === 'HEADING_2');
  assert.equal(headings.length, 2);
});

test('landscape page swaps width and height; two columns add a section style', () => {
  const reqs = buildDocRequests(SAMPLE, { existingEndIndex: 1, page: { orientation: 'landscape', columns: 2 } });
  const size = reqs.find((r) => r.updateDocumentStyle).updateDocumentStyle.documentStyle.pageSize;
  assert.equal(size.width.magnitude, 842);
  assert.equal(size.height.magnitude, 595);
  assert.ok(reqs.some((r) => r.updateSectionStyle?.sectionStyle?.columnProperties?.length === 2));
});

test('portrait with one column has no section style', () => {
  const reqs = buildDocRequests(SAMPLE, { existingEndIndex: 1, page: { orientation: 'portrait', columns: 1 } });
  assert.ok(!reqs.some((r) => r.updateSectionStyle));
});
