import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summaryRange, evaluateSummary, buildSummaryRetry, buildSummaryUserMessage } from '../lib/summary.js';

test('summary range is 40 to 50 percent of the khutba length', () => {
  assert.deepEqual(summaryRange(5000), { min: 2000, max: 2500 });
  assert.deepEqual(summaryRange(5150), { min: 2060, max: 2575 });
});

test('evaluateSummary accepts a summary inside the range and rejects outside it', () => {
  const inside = 'ا'.repeat(2200);
  assert.equal(evaluateSummary(inside, 5000).ok, true);
  assert.equal(evaluateSummary('ا'.repeat(2600), 5000).ok, false);
  assert.equal(evaluateSummary('ا'.repeat(1900), 5000).ok, false);
});

test('retry message says whether to expand or shorten', () => {
  assert.ok(buildSummaryRetry(1500, 2000, 2500).includes('قصير'));
  assert.ok(buildSummaryRetry(3000, 2000, 2500).includes('طويل'));
});

test('user message states the exact allowed range', () => {
  const msg = buildSummaryUserMessage('نص', 5000);
  assert.ok(msg.includes('بين 2000 و2500'));
});
