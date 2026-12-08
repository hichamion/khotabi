import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topicHints, HINT_KINDS } from '../lib/hints.js';

test('الصدق يبدأ باقتراحات خاصة به', () => {
  const h = topicHints('الصدق في القول والعمل', 'الأخلاق والتعايش');
  assert.equal(h[0].kind, 'ayah');
  assert.match(h[0].text, /الصادقين/);
  assert.equal(h.length, 8);
});

test('موضوع بلا محور معروف لا يعطي اقتراحات', () => {
  assert.deepEqual(topicHints('موضوع غير موجود', ''), []);
});

test('كل اقتراح له نوع معروف ونص', () => {
  for (const group of ['الشباب', 'الأسرة والتربية', 'القرآن الكريم']) {
    for (const h of topicHints('x', group)) {
      assert.ok(HINT_KINDS[h.kind]);
      assert.ok(h.text.length > 10);
    }
  }
});
