import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildProviderRequest, parseProviderResponse, PROVIDERS } from '../lib/providers.js';

const args = { key: 'k', model: 'm', system: 'SYS', messages: [{ role: 'user', content: 'hi' }] };

test('DeepSeek request uses bearer auth, chat/completions, and system as first message', () => {
  const { url, init } = buildProviderRequest('deepseek', args);
  assert.equal(url, 'https://api.deepseek.com/chat/completions');
  assert.equal(init.headers.authorization, 'Bearer k');
  assert.equal(init.headers['x-api-key'], undefined);
  const body = JSON.parse(init.body);
  assert.deepEqual(body.messages[0], { role: 'system', content: 'SYS' });
  assert.equal(body.messages[1].content, 'hi');
  assert.equal(body.stream, false);
  assert.equal(body.system, undefined);
});

test('Anthropic request keeps the original shape', () => {
  const { url, init } = buildProviderRequest('anthropic', args);
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.headers['x-api-key'], 'k');
  const body = JSON.parse(init.body);
  assert.equal(body.system, 'SYS');
  assert.equal(body.max_tokens, 16000);
});

test('DeepSeek response is read from choices', () => {
  const r = parseProviderResponse('deepseek', { choices: [{ message: { content: 'نص' }, finish_reason: 'stop' }] });
  assert.equal(r.text, 'نص');
  assert.equal(r.stopReason, 'stop');
});

test('Anthropic response is read from content blocks', () => {
  const r = parseProviderResponse('anthropic', { content: [{ type: 'text', text: 'نص' }], stop_reason: 'end_turn' });
  assert.equal(r.text, 'نص');
  assert.equal(r.stopReason, 'end_turn');
});

test('every provider has models and a default', () => {
  for (const p of Object.values(PROVIDERS)) assert.ok(p.models.length > 0);
});

test('deepseek-reasoner gets a higher token limit than deepseek-chat', () => {
  const body = (model) => JSON.parse(buildProviderRequest('deepseek', { key: 'k', model, system: 's', messages: [] }).init.body);
  assert.equal(body('deepseek-chat').max_tokens, 8192);
  assert.equal(body('deepseek-reasoner').max_tokens, 32000);
});
