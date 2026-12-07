import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOPIC_GROUPS, isUsedTopic, syncSuggestions, replaceSuggestion, normalizeTopic, shuffle } from '../lib/topics.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('normalizeTopic removes diacritics and unifies letters', () => {
  assert.equal(normalizeTopic('أَهَمِّيَّةُ الصَّلاةِ'), 'اهميه الصلاه');
});

test('a topic already preached is detected as used', () => {
  assert.equal(isUsedTopic('حضور القلب في الصلاة', ['أهمية الصلاة']), true);
  assert.equal(isUsedTopic('الحسد', ['الحسد']), true);
  assert.equal(isUsedTopic('الصيام: مدرسة التقوى', ['الصبر والتحصين']), false);
});

test('shuffle keeps every item', () => {
  assert.deepEqual(shuffle([1, 2, 3, 4], seq([0.9, 0.1, 0.5])).sort(), [1, 2, 3, 4]);
});

test('each group shows at most perGroup, no used or hidden topics', () => {
  const used = ['الحسد'];
  const hidden = ['الصبر على البلاء وحسن الظن بالله'];
  const s = syncSuggestions({}, { used, hidden, perGroup: 4, rand: seq([0.3, 0.7, 0.2]) });
  for (const g of TOPIC_GROUPS) {
    assert.ok(s[g.group].length <= 4);
    assert.ok(s[g.group].every((t) => !hidden.includes(t) && !isUsedTopic(t, used)));
    assert.equal(new Set(s[g.group]).size, s[g.group].length);
  }
});

test('the count shown is the number of suggestions, not the pool size', () => {
  const s = syncSuggestions({}, { perGroup: 2, rand: seq([0.5]) });
  assert.ok(Object.values(s).every((list) => list.length === 2));
});

test('deleting a suggestion hides it for good and brings another from the same group', () => {
  const first = syncSuggestions({}, { perGroup: 4, rand: seq([0.1, 0.8, 0.4]) });
  const group = TOPIC_GROUPS[0].group;
  const victim = first[group][0];
  const { hidden, suggestions } = replaceSuggestion(first, group, victim, { perGroup: 4, rand: seq([0.6]) });
  assert.ok(hidden.includes(victim));
  assert.ok(!suggestions[group].includes(victim));
  assert.equal(suggestions[group].length, 4);
});

test('a group is never left empty: it refills from deleted topics when fresh ones run out', () => {
  const group = TOPIC_GROUPS[0].group;
  const all = TOPIC_GROUPS[0].items;
  const hidden = all.slice(0, all.length - 1);
  const s = syncSuggestions({}, { hidden, perGroup: 4, rand: seq([0.2]) });
  assert.equal(s[group].length, 4);
  assert.ok(s[group].includes(all[all.length - 1]), 'the one fresh topic is shown first');
});

test('a group shows fresh topics before any deleted one', () => {
  const group = TOPIC_GROUPS[0].group;
  const all = TOPIC_GROUPS[0].items;
  const hidden = all.slice(0, 3);
  const s = syncSuggestions({}, { hidden, perGroup: 4, rand: seq([0.3]) });
  assert.equal(s[group].filter((t) => hidden.includes(t)).length, 0);
});

import { parseTopicList, mergeGroups } from '../lib/topics.js';

test('parseTopicList reads a JSON array even with extra text around it', () => {
  const raw = 'إليك الاقتراحات:\n["الصدق في الحديث وعاقبة الكذب", "قيمة الوقت في حياة المسلم", "ش"]\nشكراً';
  assert.deepEqual(parseTopicList(raw), ['الصدق في الحديث وعاقبة الكذب', 'قيمة الوقت في حياة المسلم']);
});

test('parseTopicList returns nothing for malformed output', () => {
  assert.deepEqual(parseTopicList('لا توجد مواضيع'), []);
  assert.deepEqual(parseTopicList('[غير صالح'), []);
});

test('mergeGroups adds generated topics without duplicates', () => {
  const g = TOPIC_GROUPS[0];
  const merged = mergeGroups({ [g.group]: [g.items[0], 'موضوع جديد مولّد'] });
  const items = merged.find((x) => x.group === g.group).items;
  assert.equal(items.filter((t) => t === g.items[0]).length, 1);
  assert.ok(items.includes('موضوع جديد مولّد'));
});
