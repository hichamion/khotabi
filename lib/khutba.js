// منطق الخطب الهشامية: التحقق من الطول والهيكل، وبناء الطلبات، وتنظيف النص.
// ملف بلا اعتماديات حتى يعمل في المتصفح وفي Node للاختبار.

import { STYLE_GUIDE } from './style-guide.js';
import { effectiveRules } from './rules.js';
import { plainText } from './format.js';

export const MIN_CHARS = 5000;
export const MAX_CHARS = 5150;
export const MAX_ATTEMPTS = 4;

export const FIRST_CLOSE = 'أقول قولي هذا، وأستغفر الله العظيم لي ولكم ولسائر المسلمين من كل ذنب وخطيئة، فاستغفروه إنه هو الغفور الرحيم.';
export const FINAL_VERSE_TEXT = 'سبحان ربك رب العزة عما يصفون وسلام على المرسلين والحمد لله رب العالمين';

export const MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5 (موصى به)' },
  { id: 'claude-opus-5-5', label: 'Opus 5.5 (أعلى جودة)' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5 (أسرع وأقل كلفة)' },
];

// أساليب بناء متنوعة حتى لا تتشابه الخطب في القالب.
export const STRUCTURES = [
  'افتتح الخطبة الأولى بقصة قصيرة أو مشهد من حياة الناس، ثم اربطها بآية، ثم قسّم المحاور بعناوين "أولاً/ثانياً/ثالثاً".',
  'افتتح الخطبة الأولى بسؤال مباشر يطرحه الخطيب على الحاضرين، ثم أجب عنه بالنص الشرعي، ثم انتقل إلى التطبيق الواقعي في حياة المسلم في الغربة وأوروبا.',
  'افتتح الخطبة الأولى بتفسير آية أو آيتين تفسيراً متدرجاً، واستخرج منهما معاني عملية، واجعل الحديث الشريف شاهداً لكل معنى.',
  'افتتح الخطبة الأولى بمقارنة بين حال كان عليه السلف وحال نعيشه اليوم، ثم عالج الفجوة بين الحالين بنقاط واضحة وتطبيقات عملية.',
];

// يحذف الرموز التي لا تظهر في نص الخطبة (النجمات وعلامات العناوين) ويوحّد الأسطر.
export function stripMarkup(raw) {
  return String(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/\*/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// عدّ الأحرف بالنقاط الرمزية (code points) حتى لا يُحسب الحرف المركّب حرفين.
export function countChars(text) {
  return [...plainText(text)].length;
}

// تطبيع للمقارنة فقط: إزالة التشكيل والتطويل والترقيم، وتوحيد الألف والتاء المربوطة والياء.
export function normalizeAr(s) {
  return String(s)
    .replace(/[ؐ-ًؚ-ٰٟـ]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[.,،:؛!?؟"'«»“”‘’()\-\[\]{}…*﴿﴾]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// يفحص الخطبة المولّدة: الطول، والترويسة، والعناوين، وصيغة النداء، والختم.
export function checkKhutba(text) {
  const norm = normalizeAr(plainText(text));
  const chars = countChars(text);
  const problems = [];

  if (chars < MIN_CHARS || chars > MAX_CHARS) {
    problems.push({ key: 'length', chars });
  }
  if (!/\d{2}-\d{2}-\d{4}/.test(text)) problems.push({ key: 'date' });
  if (!norm.includes('اعداد والقاء') || !norm.includes('هشام اجحيلل')) {
    problems.push({ key: 'author' });
  }
  if (!/الخطبه الاولي/.test(norm)) problems.push({ key: 'first' });
  if (!/الخطبه الثانيه/.test(norm)) problems.push({ key: 'second' });

  // مقدمة الخطبة الأولى (خطبة الحاجة): كلام مسجوع بحمد الله، قبل «أمَّا بعدُ»
  const first = norm.indexOf(normalizeAr('الخطبة الأولى'));
  const after = first >= 0 ? norm.indexOf(normalizeAr('أما بعد'), first) : -1;
  const intro = after > first ? norm.slice(first + normalizeAr('الخطبة الأولى').length, after) : '';
  if (!intro.includes('حمد') || intro.replace(/\s/g, '').length < 120) problems.push({ key: 'intro' });

  if (!norm.includes(normalizeAr(FIRST_CLOSE))) {
    problems.push({ key: 'istighfar' });
  }
  if (!norm.includes(normalizeAr(FINAL_VERSE_TEXT))) {
    problems.push({ key: 'finalVerse' });
  }

  return { ok: problems.length === 0, chars, problems };
}

// رسالة تصحيح تُرسل للنموذج عند فشل الفحص، بالأرقام الفعلية.
export function feedbackFor(check) {
  const lines = ['الخطبة التي كتبتها لا تطابق الشروط بعد الفحص. أعد كتابة الخطبة كاملة مع تصحيح ما يلي:'];
  for (const p of check.problems) {
    switch (p.key) {
      case 'length': {
        const diff = p.chars < MIN_CHARS ? `ينقصها نحو ${MIN_CHARS - p.chars} حرفاً` : `تزيد نحو ${p.chars - MAX_CHARS} حرفاً`;
        lines.push(`- عدد الأحرف ${p.chars}، والمطلوب بين ${MIN_CHARS} و${MAX_CHARS} حرفاً (${diff}). عدّل المحاور والأمثلة لا الهيكل.`);
        break;
      }
      case 'date': lines.push('- الترويسة يجب أن تتضمن التاريخ بصيغة DD-MM-YYYY.'); break;
      case 'author': lines.push('- الترويسة يجب أن تتضمن: "إعداد وإلقاء : الإمام هشام اجحيلل".'); break;
      case 'first': lines.push('- يجب وجود عنوان "الخطبة الأولى".'); break;
      case 'second': lines.push('- يجب وجود عنوان "الخطبة الثانية".'); break;
      case 'intro': lines.push('- مقدمة الخطبة الأولى (خطبة الحاجة) قبل «أمَّا بعدُ» يجب أن تكون بحمد الله وكلام مسجوع غير متكلف، في فقرتين أو أكثر بسجعين مختلفين، وفيها براعة استهلال تُشير إلى مقصد الخطبة وعنوانها.'); break;
      case 'istighfar': lines.push('- ختام الخطبة الأولى يجب أن يكون بالعبارة: "أقول قولي هذا، وأستغفر الله العظيم لي ولكم ولسائر المسلمين من كل ذنب وخطيئة، فاستغفروه إنه هو الغفور الرحيم."'); break;
      case 'finalVerse': lines.push('- ختم الخطبة الثانية يجب أن يكون بالآية: ﴿سُبْحَانَ رَبِّكَ رَبِّ الْعِزَّةِ عَمَّا يَصِفُونَ * وَسَلَامٌ عَلَى الْمُرْسَلِينَ * وَالْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ﴾.'); break;
    }
  }
  lines.push('أخرج النص نفسه بلا شرح ولا تعليق قبله أو بعده، وبلا رموز تنسيق (لا نجوم ولا علامات #).');
  return lines.join('\n');
}

// يحوّل التاريخ من YYYY-MM-DD إلى DD-MM-YYYY.
export function formatDateDMY(isoDate) {
  const [y, m, d] = String(isoDate).split('-');
  return `${d}-${m}-${y}`;
}

// أقرب جمعة قادمة (أو اليوم إن كان جمعة) بصيغة YYYY-MM-DD بالتوقيت المحلي.
export function nextFridayISO(from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const delta = (5 - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + delta);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function buildSystemPrompt(rules = '') {
  const rulesBlock = `قواعد الحياد والحساسية (يجب الالتزام بها كاملة في كل خطبة، وهي أعلى من أي توجيه آخر في الطلب):\n${effectiveRules(rules)}`;
  return `أنت تكتب خطب الجمعة بأسلوب الإمام هشام اجحيلل. تكتب بالعربية الفصحى الواضحة الميسّرة، وتُخاطب المصلين مباشرة كما يفعل الخطيب على المنبر.

قواعد لا تُخالف:
1. الترويسة أولاً: عنوان الخطبة، ثم "خطبة الجمعة"، ثم التاريخ بصيغة DD-MM-YYYY، ثم السطر "إعداد وإلقاء : الإمام هشام اجحيلل"، ثم خط فاصل من الشرطات.
2. الخطبة الأولى: حمد وثناء وشهادتان ووصية بالتقوى، ثم الموضوع بمحاور بارزة (أولاً، ثانياً، ...)، ثم تُختم بالعبارة الحرفية: "أقول قولي هذا، وأستغفر الله العظيم لي ولكم ولسائر المسلمين من كل ذنب وخطيئة، فاستغفروه إنه هو الغفور الرحيم."
3. الخطبة الثانية: حمد وشهادتان، ثم 3 إلى 4 نقاط عملية مرقمة (1. 2. 3.)، ثم الصلاة على النبي ﷺ بقوله تعالى: ﴿إِنَّ اللَّهَ وَمَلَائِكَتَهُ يُصَلُّونَ عَلَى النَّبِيِّ يَا أَيُّهَا الَّذِينَ آمَنُوا صَلُّوا عَلَيْهِ وَسَلِّمُوا تَسْلِيمًا﴾، ثم دعاء جامع مبارك على شكل نقاط، كل دعاء في سطر مستقل يبدأ بـ "اللهم" أو "ربنا"، ثم تُختم بالآية حرفياً: ﴿سُبْحَانَ رَبِّكَ رَبِّ الْعِزَّةِ عَمَّا يَصِفُونَ * وَسَلَامٌ عَلَى الْمُرْسَلِينَ * وَالْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ﴾.
4. المقدمة (خطبة الحاجة) في أول الخطبة الأولى قبل «أمَّا بعدُ»: كلام مسجوع غير متكلف، يبدأ بحمد الله والثناء عليه، ويتكرر فيه السجع بأكثر من قافية، ليس كله على سجع واحد، وفيه براعة استهلال تُشير إلى مقصد الخطبة وعنوانها دون أن تذكره حرفياً. ثم "أمَّا بعدُ" مع النداء الذي تختاره، وتتنوع بين الخطب فلا تكون كل مقدمة على نسق واحد.
5. الطول: مجموع أحرف الخطبة كاملة (الترويسة والمسافات والفواصل والعناوين) بين 5000 و5150 حرفاً. قدّر الطول وأنت تكتب، فالخطبة الأولى نحو ثلثي النص والثانية الثلث تقريباً.
6. الأحاديث والآيات: لا تنسب حديثاً إلا إن كنت متيقناً من صحته ومصدره، واذكر المخرّج بعده بين قوسين مثل (متفق عليه) أو (رواه مسلم). لا تختلق آية ولا حديثاً ولا قولاً لعالم.
7. الواقع: اربط الموضوع بحياة الناس اليوم، وبخاصة الأسرة والشباب والجالية المسلمة في الغربة وأوروبا، دون مبالغة ولا ذكر لأحداث بعينها لا تعرفها يقيناً.
8. النص للقراءة على المنبر: لا تكتب رموز تنسيق (لا ** ولا # ولا جداول). العناوين أسطر قصيرة مستقلة، والنقاط المرقمة تُكتب "1." و"2." في بداية السطر.

أسلوب الكتابة (مهم جداً حتى لا تبدو الخطبة مكتوبة بالآلة):
- تنوّع في الافتتاح والانتقالات، ولا تكرر عبارة بعينها أكثر من مرة في الخطبة.
- تجنب العبارات المحفوظة الممجوجة مثل: "في خضم"، "لا يخفى علينا"، "في عالم يموج"، "رحلة الحياة"، "نسيج"، "جوهر الأمر"، "تتجلى"، "وفي ختام المطاف"، "دعونا نتأمل". وتجنب الشرطات الطويلة (—) والتقطيع الزائد للجمل.
- اجعل الفقرات متوسطة الطول، مع جمل قصيرة مؤثرة بين الفقرات.
- استعمل مخاطبة حية: "عباد الله"، "أيها المسلمون"، "أيها الأحبة"، "أيها الآباء"، "فلنتق الله"، وأسئلة يطرحها الخطيب على نفسه والحاضرين.
- اجمع بين التأصيل والتطبيق: آية أو حديث ثم شرح بلغة قريبة ثم مثال من الواقع.

${rulesBlock}

${STYLE_GUIDE}`;
}

export function buildFirstUserMessage({ topic, dateDMY, notes, structureIndex, styleMode = 'auto', samples = '', profile = '' }) {
  const structure = STRUCTURES[structureIndex % STRUCTURES.length];
  const parts = [
    'اكتب خطبة جمعة كاملة وفق القواعد.',
    '',
    `عنوان الخطبة: ${topic}`,
    `تاريخ الخطبة: ${dateDMY}`,
    `توجيه الأسلوب: ${STYLE_FOCUS[styleMode] || STYLE_FOCUS.auto}`,
    'مقدمة الخطبة الأولى: اكتبها مسجوعة بأسلوب غير متكلف، بسجعين مختلفين على الأقل، مع براعة استهلال تُشير إلى مقصد الخطبة وعنوانها.',
    notes?.trim() ? `توجيهات إضافية من الخطيب: ${notes.trim()}` : 'لا توجد توجيهات إضافية.',
    '',
    `أسلوب البناء لهذه الخطبة: ${structure}`,
  ];
  if (profile) parts.push('', 'ملف الخطيب:', profile);
  if (samples) {
    parts.push('', 'نماذج من خطب الإمام للاستلهام في النبرة والتراكيب فقط (لا تنقل منها جملاً حرفياً):', '', samples);
  }
  parts.push('', 'أخرج نص الخطبة فقط.');
  return parts.join('\n');
}

export function buildRetryMessage(check) {
  return feedbackFor(check);
}

export const COUNT_PREFIX = 'عدد الأحرف الإجمالي للخطبة:';

// يزيل سطر العدد إن وُجد، ثم يضيفه في آخر النص.
export function withCountLine(body) {
  const clean = String(body).replace(/\s*عدد الأحرف الإجمالي للخطبة:.*$/s, '').trimEnd();
  return `${clean}\n\n${COUNT_PREFIX} ${countChars(clean)}`;
}

// رسالة ضبط الطول لخطبة موجودة. تُستعمل في زر "ضبط الطول".
export function buildAdjustMessage(body) {
  const chars = countChars(body);
  const direction = chars < MIN_CHARS
    ? `أضف نحو ${Math.round((MIN_CHARS + MAX_CHARS) / 2) - chars} حرفاً عبر إثراء الشرح والتطبيق في المحاور، دون حشو.`
    : `احذف نحو ${chars - Math.round((MIN_CHARS + MAX_CHARS) / 2)} حرفاً من الاستطرادات في الخطبة الأولى، دون المساس بالترويسة والعناوين والآيات والخواتيم.`;
  return `هذه خطبة جمعة طولها ${chars} حرفاً، والمطلوب أن يكون طولها بين ${MIN_CHARS} و${MAX_CHARS} حرفاً.
${direction}
حافظ على الأسلوب الهشامي وعلى كل الضوابط السابقة، وأعد الخطبة كاملة بنصها فقط دون شرح.

${body}`;
}

// يختار نماذج الأسلوب من الخطب المرجعية: خطبتان من سبتمبر 2025 فما بعد، وواحدة من الأرشيف للتنويع.
export function pickStyleSamples(refs, maxChars = 6000) {
  const recent = refs.filter((r) => r.era === 'sep2025');
  const older = refs.filter((r) => r.era !== 'sep2025');
  const shuffle = (arr) => [...arr].sort(() => Math.random() - 0.5);
  const picked = [...shuffle(recent).slice(0, 2)];
  if (older.length) picked.push(shuffle(older)[0]);
  if (picked.length < 3 && recent.length > 2) picked.push(shuffle(recent)[2]);
  if (!picked.length) return '';
  return picked
    .map((r, i) => `--- نموذج ${i + 1} (${r.era === 'sep2025' ? 'سبتمبر 2025 فما بعد: المرجع الأساسي' : 'من الأرشيف: للتنويع'}) ---\n${String(r.body ?? r.text).slice(0, maxChars)}`)
    .join('\n\n');
}

// أسئلة التعريف بأسلوب الخطيب. تُعرض في تبويب «ملف الخطيب».
export const PROFILE_FIELDS = [
  { key: 'congregation', label: 'عدد المصلين المعتاد', type: 'select', options: ['أقل من 50', 'من 50 إلى 200', 'من 200 إلى 500', 'أكثر من 500'] },
  { key: 'audience', label: 'الفئة التي تخاطبها أكثر', type: 'select', options: ['الشباب', 'الأسر والآباء', 'النساء', 'عموم المصلين', 'خليط من الجميع'] },
  { key: 'region', label: 'مكان الخطبة', type: 'select', options: ['أوروبا', 'المغرب العربي', 'المشرق العربي', 'الخليج', 'أخرى'] },
  { key: 'context', label: 'الواقع الذي تخاطبه', type: 'select', options: ['الغربة والجالية', 'الواقع المحلي', 'أحوال الأمة', 'خليط'] },
  { key: 'tone', label: 'نبرة الخطاب', type: 'choice', options: ['علمي تأصيلي', 'وعظي مؤثر', 'اجتماعي معالج', 'تربوي تحفيزي', 'قصصي سردي', 'روحاني تأملي', 'موجز مكثّف', 'حواري تفاعلي', 'إصلاحي جريء', 'دعوي ليّن', 'فقهي تفصيلي', 'حماسي تعبوي'] },
  { key: 'register', label: 'مستوى اللغة', type: 'select', options: ['فصحى مبسطة', 'فصحى رصينة', 'فصحى مع شيء من العامية في المواعظ'] },
  { key: 'evidence', label: 'الأدلة التي تكثر منها', type: 'select', options: ['آيات وأحاديث أولاً', 'آيات وأحاديث مع أقوال السلف', 'قصص وعبر مع النصوص'] },
  { key: 'opening', label: 'طريقة الافتتاح المفضلة', type: 'select', options: ['سؤال يلامس الواقع', 'قصة قصيرة', 'آية تفتح الموضوع', 'حدث أو واقع معيش'] },
  { key: 'points', label: 'عدد النقاط في الخطبة الثانية', type: 'select', options: ['ثلاث نقاط', 'أربع نقاط', 'حسب الموضوع'] },
  { key: 'phrases', label: 'عبارات أو أسلوب تكرره في خطبك', type: 'textarea', placeholder: 'مثال: «يا عباد الله» و«تأملوا معي»' },
  { key: 'avoid', label: 'ما تتجنبه في الخطب', type: 'textarea', placeholder: 'مثال: الأرقام الكثيرة، والجدل السياسي' },
];

// يحوّل ملف الخطيب إلى نص يُضاف إلى الطلب. الحقول الفارغة تُتجاهل.
export function profileToText(profile = {}) {
  const lines = PROFILE_FIELDS
    .map((f) => [f.label, String(profile[f.key] ?? '').trim()])
    .filter(([, v]) => v)
    .map(([label, v]) => `- ${label}: ${v}`);
  if (!lines.length) return '';
  return [
    ...lines,
    '(هذا الملف يوجّه النبرة والبناء والمفردات فقط، ولا يغيّر القواعد الشرعية والشكلية في التعليمات.)',
  ].join('\n');
}

export const STYLE_FOCUS = {
  auto: 'تنويع حر يستلهم من النماذج المرفقة دون قالب واحد متكرر.',
  realistic: 'ركّز على الواقع المعاش للجالية المسلمة في أوروبا والغربة والأسرة والعمل.',
  spiritual: 'نبرة إيمانية رقائقية تلامس القلوب، مع استحضار الآخرة ومراقبة الله.',
  quranic: 'تأصيل قرآني تحليلي ينطلق من تدبر الآيات ويربطها بالواقع.',
  educational: 'أسلوب تربوي أسري حواري قريب من الشباب والآباء والأبناء.',
  narrative: 'أسلوب قصصي: ابدأ بقصة أو موقف واقعي قصير يلخّص الموضوع، ثم استخلص منه العبرة.',
  contemplative: 'أسلوب تأملي: وقفات هادئة تتأمل في الآيات وفي النفس، بلغة رقيقة تدعو إلى المحاسبة.',
  preachy: 'أسلوب وعظي: خطاب مباشر يحثّ على العمل ويحذّر من التقصير، بعبارات قوية مختصرة.',
  practical: 'أسلوب عملي تطبيقي: خطوات واضحة وأمثلة يستطيع المصلّون تطبيقها هذا الأسبوع.',
  historical: 'أسلوب سيري تاريخي: يستلهم من سيرة النبي ﷺ أو الصحابة أو تاريخ الأمة ليقرر المعنى.',
};

// يعيد بناء الترويسة من عنوان الخطبة الفعلي وتاريخها، ويترك ما بعد "الخطبة الأولى" كما هو.
// الترتيب: سطر "خطبة جمعة بعنوان :"، ثم العنوان، ثم التاريخ، ثم سطر الإعداد، ثم خط من الشرطات.
export const HEADER_DASHES = '-'.repeat(64);
export const HEADER_LEAD = 'خطبة جمعة بعنوان :';
export function withHeader(text, { title, dateDMY }) {
  const lines = String(text).split('\n');
  const at = lines.findIndex((l) => l.replace(/\[\[[^\]]*\]\]/g, '').trim() === 'الخطبة الأولى');
  if (at < 0) return text;
  const head = [
    HEADER_LEAD,
    title.trim(),
    dateDMY,
    'إعداد وإلقاء : هشام اجحيلل',
    HEADER_DASHES,
  ];
  return [...head, '', ...lines.slice(at)].join('\n');
}
