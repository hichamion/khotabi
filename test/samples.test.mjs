import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSystemPrompt, buildFirstUserMessage, pickTitleSamples } from '../lib/khutba.js';

test('لا يطلب دعاءً طويلاً في آخر الخطبة، ويبقي الصلاة على النبي مختصرة', () => {
  const sys = buildSystemPrompt('');
  assert.doesNotMatch(sys, /دعاء جامع/);
  assert.match(sys, /بشكل مختصر/);
});

test('الخطب ذات العنوان القريب تدخل الطلب مع تعليمة الاستلهام', () => {
  const titleSamples = pickTitleSamples([{ title: 'الصدق في القول والعمل', body: 'نص الخطبة المرجعية' }]);
  const msg = buildFirstUserMessage({ topic: 'الصدق', dateDMY: '11-12-2026', titleSamples });
  assert.match(msg, /خطب بعنوان قريب/);
  assert.match(msg, /نص الخطبة المرجعية/);
  assert.match(msg, /ولا تنقل جملاً كاملة/);
});

test('بلا خطب بعنوان قريب لا يُضاف شيء', () => {
  assert.equal(pickTitleSamples([]), '');
  assert.doesNotMatch(buildFirstUserMessage({ topic: 'x', dateDMY: '1' }), /خطب بعنوان قريب/);
});
