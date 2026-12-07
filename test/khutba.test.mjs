import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  countChars, stripMarkup, checkKhutba, feedbackFor, formatDateDMY,
  nextFridayISO, buildFirstUserMessage, STRUCTURES, MIN_CHARS, MAX_CHARS,
} from '../lib/khutba.js';

const FIRST_CLOSE = 'أقول قولي هذا، وأستغفر الله العظيم لي ولكم ولسائر المسلمين من كل ذنب وخطيئة، فاستغفروه إنه هو الغفور الرحيم.';
const FINAL_VERSE = '﴿سُبْحَانَ رَبِّكَ رَبِّ الْعِزَّةِ عَمَّا يَصِفُونَ * وَسَلَامٌ عَلَى الْمُرْسَلِينَ * وَالْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ﴾';

const head = [
  'خطبة الجمعة',
  'حق الجار في زمن الانشغال',
  '04-12-2026',
  'إعداد وإلقاء : الإمام هشام اجحيلل',
  '-'.repeat(20),
  'الخطبة الأولى',
  'الحمد لله الذي هدانا للإسلام ومنّ علينا بنعمة الإيمان، فله الحمد كما ينبغي لجلال وجهه وعظيم سلطانه، ونستعينه ونستغفره، ونعوذ به من شرور أنفسنا وسيئات أعمالنا، وأشهد أن لا إله إلا الله وحده لا شريك له، وأشهد أن محمداً عبده ورسوله.',
  'أما بعد، فيا أيها المسلمون: أوصيكم ونفسي بتقوى الله.',
].join('\n');

const second = [
  'الخطبة الثانية',
  'أما بعد، فيا أيها الناس: اتقوا الله.',
  '1. نحسن الجوار.',
  '2. نعود المريض.',
  '3. نكرم الضيف.',
  'اللهم أصلح أحوالنا.',
  FINAL_VERSE,
].join('\n');

// خطبة كاملة الهيكل بطول محدد: الحشو يُضبط داخل الخطبة الأولى فيبقى الختم في مكانه.
function buildKhutba(targetChars) {
  const wrap = (filler) => [head, filler, FIRST_CLOSE, second].join('\n\n');
  const base = countChars(wrap(''));
  return wrap('ا'.repeat(targetChars - base));
}

test('countChars counts code points, not UTF-16 units', () => {
  assert.equal(countChars('ﷺ'), 1);
  assert.equal(countChars('abc'), 3);
  assert.equal(countChars('الحمد'), 5);
});

test('stripMarkup removes asterisks and heading marks', () => {
  const out = stripMarkup('## **الخطبة الأولى**\n\n\n\nنص *مائل*');
  assert.equal(out, 'الخطبة الأولى\n\nنص مائل');
});

test('formatDateDMY converts ISO date to DD-MM-YYYY', () => {
  assert.equal(formatDateDMY('2026-12-04'), '04-12-2026');
});

test('nextFridayISO returns a Friday on or after the given day', () => {
  const thursday = new Date(2026, 11, 3); // 3 Dec 2026
  const iso = nextFridayISO(thursday);
  assert.equal(iso, '2026-12-04');
  const [y, m, d] = iso.split('-').map(Number);
  assert.equal(new Date(y, m - 1, d).getDay(), 5);
  const friday = new Date(2026, 11, 4);
  assert.equal(nextFridayISO(friday), '2026-12-04');
});

test('a well-formed khutba of 5000 characters passes', () => {
  const text = buildKhutba(MIN_CHARS);
  const check = checkKhutba(text);
  assert.equal(check.chars, MIN_CHARS);
  assert.deepEqual(check.problems, []);
  assert.equal(check.ok, true);
});

test('a khutba of 5150 characters passes and 5151 fails on length', () => {
  const ok = checkKhutba(buildKhutba(MAX_CHARS));
  assert.equal(ok.ok, true);
  const tooLong = checkKhutba(buildKhutba(MAX_CHARS) + 'ا');
  assert.equal(tooLong.ok, false);
  assert.ok(tooLong.problems.some((p) => p.key === 'length'));
});

test('a khutba of 4999 characters fails on length and feedback states the gap', () => {
  const short = buildKhutba(MIN_CHARS - 1);
  const check = checkKhutba(short);
  assert.ok(check.problems.some((p) => p.key === 'length'));
  const msg = feedbackFor(check);
  assert.match(msg, /ينقصها نحو 1 حرفاً/);
});

test('a missing introduction before "أما بعد" is detected', () => {
  const bad = buildKhutba(MIN_CHARS).replace(/الحمد لله[^\n]*\n/, '');
  const check = checkKhutba(bad);
  assert.ok(check.problems.some((p) => p.key === 'intro'));
});

test('the opening formula itself is no longer a condition', () => {
  const ok = buildKhutba(MIN_CHARS).replace('أما بعد، فيا أيها المسلمون:', 'أما بعد، أيها المسلمون:');
  const check = checkKhutba(ok);
  assert.ok(!check.problems.some((p) => p.key === 'opening'));
});

test('missing final verse is detected', () => {
  const bad = buildKhutba(MIN_CHARS).replace(FINAL_VERSE, 'الحمد لله');
  const check = checkKhutba(bad);
  assert.ok(check.problems.some((p) => p.key === 'finalVerse'));
});

test('tashkeel variations in the istighfar formula are tolerated', () => {
  const tashkeel = FIRST_CLOSE.replace('أقول', 'أَقُولُ').replace('أستغفر', 'أَسْتَغْفِرُ');
  const text = buildKhutba(MIN_CHARS).replace(FIRST_CLOSE, tashkeel);
  const check = checkKhutba(text);
  assert.ok(!check.problems.some((p) => p.key === 'istighfar'));
});

test('first user message contains title, date and a structure hint', () => {
  const msg = buildFirstUserMessage({ topic: 'الصبر', dateDMY: '11-12-2026', notes: '', structureIndex: 1 });
  assert.match(msg, /عنوان الخطبة: الصبر/);
  assert.match(msg, /تاريخ الخطبة: 11-12-2026/);
  assert.ok(msg.includes(STRUCTURES[1]));
});

import { withCountLine, buildAdjustMessage, pickStyleSamples, COUNT_PREFIX } from '../lib/khutba.js';

test('withCountLine appends the count once, replacing any old line', () => {
  const body = 'نص تجريبي';
  const once = withCountLine(body);
  assert.equal(once, `نص تجريبي\n\n${COUNT_PREFIX} 9`);
  assert.equal(withCountLine(once), once);
});

test('buildAdjustMessage tells the model to add when short and cut when long', () => {
  const short = buildAdjustMessage('ا'.repeat(4800));
  assert.match(short, /أضف نحو/);
  const long = buildAdjustMessage('ا'.repeat(5300));
  assert.match(long, /احذف نحو/);
});

test('pickStyleSamples uses only Sep-2025 references when there are no older ones', () => {
  const refs = [1, 2, 3].map((i) => ({ era: 'sep2025', body: `خطبة ${i}` + 'ا'.repeat(200) }));
  const out = pickStyleSamples(refs);
  assert.match(out, /المرجع الأساسي/);
  assert.equal((out.match(/--- نموذج/g) || []).length, 3);
});

test('pickStyleSamples returns empty string with no references', () => {
  assert.equal(pickStyleSamples([]), '');
});

test('withHeader rebuilds the header from the real title and date', async () => {
  const { withHeader } = await import('../lib/khutba.js');
  const raw = 'خطبة جمعة بعنوان:\nعنوان قديم\n01-01-2020\n\nالخطبة الأولى\n\nنص';
  const out = withHeader(raw, { title: 'الاعتزاز بالدين', dateDMY: '11-12-2026' });
  const lines = out.split('\n');
  assert.equal(lines[0], 'خطبة جمعة بعنوان :');
  assert.equal(lines[1], 'الاعتزاز بالدين');
  assert.equal(lines[2], '11-12-2026');
  assert.equal(lines[3], 'إعداد وإلقاء : هشام اجحيلل');
  assert.ok(/^-+$/.test(lines[4]));
  assert.ok(out.includes('الخطبة الأولى\n\nنص'));
  assert.ok(!out.includes('عنوان قديم'));
  assert.ok(!out.includes('01-01-2020'));
});

test('withHeader leaves text without the first part heading unchanged', async () => {
  const { withHeader } = await import('../lib/khutba.js');
  assert.equal(withHeader('نص بلا عنوان أجزاء', { title: 'x', dateDMY: '01-01-2026' }), 'نص بلا عنوان أجزاء');
});
