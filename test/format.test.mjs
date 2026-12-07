import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFormatted, plainText, runsOf, COLORS, BODY_SIZE, SMALL_SIZE } from '../lib/format.js';

test('markers are removed from the plain text', () => {
  const p = parseFormatted('قبل [[b]]غامق[[/]] و[[size:22]]كبير[[/]] بعد');
  assert.equal(p.plain, 'قبل غامق و كبير بعد'.replace(' و ', ' و'));
  assert.ok(!p.plain.includes('[['));
});

test('verses are blue, bold, and body-sized', () => {
  const text = 'قال تعالى ﴿وَمِنْ آيَاتِهِ أَنْ خَلَقَ﴾ والحمد';
  const p = parseFormatted(text);
  const start = p.plain.indexOf('﴿');
  const c = p.chars[start + 3];
  assert.equal(c.color, COLORS.blue);
  assert.equal(c.bold, true);
  assert.equal(c.size, BODY_SIZE);
});

test('hadiths between guillemets are dark green and bold', () => {
  const p = parseFormatted('قال «إن الأعمال بالنيات» ثم سكت');
  const i = p.plain.indexOf('إن');
  assert.equal(p.chars[i].color, COLORS.green);
  assert.equal(p.chars[i].bold, true);
});

test('takhrij and surah references are small and thin', () => {
  const p = parseFormatted('نص [السورة: البقرة] ونص (متفق عليه) انتهى');
  const i = p.plain.indexOf('السورة');
  assert.equal(p.chars[i].size, SMALL_SIZE);
  assert.equal(p.chars[i].thin, true);
  const j = p.plain.indexOf('متفق');
  assert.equal(p.chars[j].size, SMALL_SIZE);
});

test('explicit markers override the automatic rules', () => {
  const p = parseFormatted('[[color:red]]﴿آية﴾[[/]]');
  const i = p.plain.indexOf('آية');
  assert.equal(p.chars[i].color, COLORS.red);
});

test('alignment marker sets paragraph alignment and default applies otherwise', () => {
  const p = parseFormatted('أول\n[[align:center]]وسط[[/]]\nآخر', { align: 'right' });
  const aligns = p.paragraphs.map((x) => x.align);
  assert.deepEqual(aligns, ['right', 'center', 'right']);
});

test('runsOf groups consecutive characters with the same style', () => {
  const runs = runsOf(parseFormatted('[[b]]غامق[[/]]عادي'));
  assert.equal(runs.length, 2);
  assert.equal(runs[0].bold, true);
  assert.equal(runs[1].bold, false);
});

test('plainText of unformatted text is unchanged', () => {
  assert.equal(plainText('خطبة بسيطة\nسطر ثانٍ'), 'خطبة بسيطة\nسطر ثانٍ');
});

import { toHtml } from '../lib/format.js';

test('toHtml escapes text and styles verses blue and bold', () => {
  const html = toHtml('<b>x</b> ﴿آية﴾', {});
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'));
  assert.ok(html.includes('color:#1d4ed8'));
  assert.ok(html.includes('font-weight:700'));
});
