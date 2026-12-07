import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileToText, buildFirstUserMessage, PROFILE_FIELDS } from '../lib/khutba.js';

test('profileToText returns empty string for an empty profile', () => {
  assert.equal(profileToText({}), '');
  assert.equal(profileToText({ audience: '   ' }), '');
});

test('profileToText lists only filled fields with their labels', () => {
  const text = profileToText({ audience: 'الشباب', region: 'أوروبا', avoid: '' });
  assert.ok(text.includes('- الفئة التي تخاطبها أكثر: الشباب'));
  assert.ok(text.includes('- مكان الخطبة: أوروبا'));
  assert.ok(!text.includes('ما تتجنبه'));
});

test('profileToText ends with the rule that profile never overrides the rules', () => {
  const text = profileToText({ tone: 'تأملية إيمانية' });
  assert.ok(text.includes('لا يغيّر القواعد الشرعية والشكلية'));
});

test('every profile field has a unique key and a label', () => {
  const keys = PROFILE_FIELDS.map((f) => f.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(PROFILE_FIELDS.every((f) => f.label));
});

test('buildFirstUserMessage includes the profile block only when provided', () => {
  const base = { topic: 'الصبر', dateDMY: '11-12-2026', notes: '', structureIndex: 0 };
  assert.ok(!buildFirstUserMessage(base).includes('ملف الخطيب:'));
  const withProfile = buildFirstUserMessage({ ...base, profile: '- النبرة المفضلة: وعظية رقيقة' });
  assert.ok(withProfile.includes('ملف الخطيب:'));
  assert.ok(withProfile.includes('وعظية رقيقة'));
});
