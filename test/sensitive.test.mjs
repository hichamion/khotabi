import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SENSITIVE_TEXT, parseSensitive, scanSensitive } from '../lib/sensitive.js';

test('parseSensitive reads term and reason, skipping empty lines', () => {
  const list = parseSensitive('حكومة | السياسة\n\n  | بلا كلمة\nالهجرة');
  assert.deepEqual(list.map((x) => [x.term, x.reason]), [['حكومة', 'السياسة'], ['الهجرة', 'للمراجعة']]);
});

test('scanSensitive finds words even with tashkeel and counts occurrences', () => {
  const list = parseSensitive('حكومة | السياسة');
  const hits = scanSensitive('إن الحُكُومَةَ ... ثم الحكومة تقرر.', list);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].count, 2);
  assert.equal(hits[0].reason, 'السياسة');
  assert.ok(hits[0].snippets.length >= 1);
});

test('scanSensitive returns nothing for clean text', () => {
  assert.deepEqual(scanSensitive('خطبة عن الصبر والتوكل على الله', parseSensitive(DEFAULT_SENSITIVE_TEXT)), []);
});

test('default list is parseable and non-empty', () => {
  const list = parseSensitive(DEFAULT_SENSITIVE_TEXT);
  assert.ok(list.length >= 20);
  assert.ok(list.every((x) => x.term && x.reason));
});
