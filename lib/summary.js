// ملخص الخطبة: نص يذكر ما قاله الخطيب، ويكون طوله بين 40% و50% من طول الخطبة الأصلية.
// مثال: خطبة 5000 حرف يكون ملخصها بين 2000 و2500 حرف.
import { countChars, stripMarkup } from './khutba.js';

export const SUMMARY_MIN_RATIO = 0.4;
export const SUMMARY_MAX_RATIO = 0.5;
export const SUMMARY_MAX_ATTEMPTS = 3;

export function summaryRange(sourceChars) {
  return {
    min: Math.ceil(sourceChars * SUMMARY_MIN_RATIO),
    max: Math.floor(sourceChars * SUMMARY_MAX_RATIO),
  };
}

export function buildSummarySystemPrompt() {
  return `أنت تكتب ملخصاً لخطبة جمعة ألقاها الإمام هشام اجحيلل، لمن لم يحضرها.

الملخص يذكر ما قاله الخطيب بوضوح وترتيب:
- كيف بدأ الخطبة (الافتتاح وما أورده فيه).
- المحاور الأساسية بالترتيب، وما ركّز عليه في كل محور.
- الآيات والأحاديث التي استدل بها، مع ذكر السورة والآية أو مصدر الحديث كما وردت في الخطبة.
- النصائح العملية التي دعا إليها.
- الدعاء الختامي وما دعا به، باختصار.

قواعد الكتابة:
- اكتب بالعربية الفصحى الواضحة، وبصيغة الغائب مثل "ذكر الإمام..." و"دعا الإمام إلى...".
- لا تزد شيئاً لم يرد في الخطبة، ولا تفسّر ما لم يذكره الخطيب.
- لا تستعمل رموز التنسيق (لا ** ولا # ولا جداول)، واكتب كل محور فقرة مستقلة، ويمكن أن تبدأ الفقرة بعنوان قصير في سطر منفصل.
- أخرج نص الملخص فقط، دون مقدمة أو تعليق.`;
}

export function buildSummaryUserMessage(body, sourceChars) {
  const { min, max } = summaryRange(sourceChars);
  return `طول الخطبة الأصلية ${sourceChars} حرفاً.
المطلوب: ملخص يكون طوله بين ${min} و${max} حرف، لا أقل ولا أكثر. اكتب بقدر يكفي لتغطية كل المحاور، دون تكرار ولا حشو.

نص الخطبة:
${body}`;
}

export function buildSummaryRetry(chars, min, max) {
  const direction = chars < min
    ? `الملخص قصير (${chars} حرفاً). أضف تفاصيل من الخطبة نفسها حتى يصير بين ${min} و${max} حرفاً.`
    : `الملخص طويل (${chars} حرفاً). اختصر حتى يصير بين ${min} و${max} حرفاً، وأبقِ على المحاور والآيات والأحاديث.`;
  return `${direction}\nأعد كتابة الملخص كاملاً بنصه فقط.`;
}

export function cleanSummary(raw) {
  return stripMarkup(raw).trim();
}

// يختار الأقرب إلى المدى المطلوب من المحاولات، ويعيد الحالة.
export function evaluateSummary(text, sourceChars) {
  const chars = countChars(text);
  const { min, max } = summaryRange(sourceChars);
  const ok = chars >= min && chars <= max;
  const distance = ok ? 0 : Math.min(Math.abs(chars - min), Math.abs(chars - max));
  return { chars, min, max, ok, distance };
}
