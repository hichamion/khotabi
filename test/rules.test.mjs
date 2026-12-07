import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_RULES, effectiveRules } from '../lib/rules.js';
import { buildSystemPrompt } from '../lib/khutba.js';

test('effectiveRules falls back to the default when custom rules are empty', () => {
  assert.equal(effectiveRules(''), DEFAULT_RULES);
  assert.equal(effectiveRules('   '), DEFAULT_RULES);
  assert.equal(effectiveRules('قاعدة مخصصة'), 'قاعدة مخصصة');
});

test('the default rules cover politics, state law, unity, and biased duas', () => {
  for (const word of ['السياسة', 'القانون', 'جماعة', 'الدعاء', 'التشهير']) {
    assert.ok(DEFAULT_RULES.includes(word), `missing rule about ${word}`);
  }
});

test('buildSystemPrompt injects the rules before the style guide', () => {
  const prompt = buildSystemPrompt('قاعدة تجريبية فريدة');
  assert.ok(prompt.includes('قاعدة تجريبية فريدة'));
  assert.ok(prompt.indexOf('قواعد الحياد') < prompt.indexOf('قاعدة تجريبية فريدة'));
});

test('buildSystemPrompt uses the default rules when none are given', () => {
  assert.ok(buildSystemPrompt().includes(DEFAULT_RULES));
});
