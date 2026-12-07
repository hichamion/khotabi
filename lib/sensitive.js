// فحص الكلمات الحساسة في الخطبة المولّدة. هذا تنبيه للمراجعة، وليس منعاً.
// القائمة قابلة للتعديل من تبويب «ملف الخطيب»، بصيغة: كلمة | سبب (سطر لكل كلمة).
import { normalizeAr } from './khutba.js';

export const DEFAULT_SENSITIVE_TEXT = `حكومة | السياسة والأنظمة
الحزب | السياسة والأنظمة
الانتخابات | السياسة والأنظمة
الرئيس | السياسة والأنظمة
الشرطة | الدولة والمؤسسات
الدولة | الدولة والمؤسسات
الهجرة | الهجرة واللجوء
لاجئ | الهجرة واللجوء
ترحيل | الهجرة واللجوء
الجنسية | الهجرة واللجوء
المثلية | موضوع حساس
الشذوذ | موضوع حساس
الإجهاض | موضوع حساس
الشيعة | الطوائف والمذاهب
الرافضة | الطوائف والمذاهب
النصيرية | الطوائف والمذاهب
الحرب | النزاعات الجارية
غزة | النزاعات الجارية
فلسطين | النزاعات الجارية
أوكرانيا | النزاعات الجارية
إسرائيل | النزاعات الجارية
التكفير | المسائل الخلافية
التبديع | المسائل الخلافية
الإخوان | الجماعات والتنظيمات
السلفية | الجماعات والتنظيمات`;

// يحوّل نص القائمة إلى مصفوفة {term, reason}. الأسطر الفارغة وغير الصالحة تُتجاهل.
export function parseSensitive(text = '') {
  return String(text)
    .split('\n')
    .map((line) => {
      const [term = '', reason = ''] = line.split('|').map((s) => s.trim());
      return { term, reason: reason || 'للمراجعة' };
    })
    .filter((x) => x.term)
    .map((x) => ({ ...x, norm: normalizeAr(x.term) }));
}

// يبحث عن كل كلمة في نص الخطبة بعد التطبيع، ويعيد الأماكن مع مقتطف قصير.
export function scanSensitive(body, list) {
  const norm = normalizeAr(body);
  const hits = [];
  for (const item of list) {
    if (!item.norm) continue;
    let from = 0;
    const snippets = [];
    let count = 0;
    while (true) {
      const at = norm.indexOf(item.norm, from);
      if (at === -1) break;
      count++;
      if (snippets.length < 2) {
        const start = Math.max(0, at - 35);
        const end = Math.min(norm.length, at + item.norm.length + 35);
        snippets.push(`${start > 0 ? '…' : ''}${norm.slice(start, end)}${end < norm.length ? '…' : ''}`);
      }
      from = at + item.norm.length;
    }
    if (count) hits.push({ term: item.term, reason: item.reason, count, snippets });
  }
  return hits;
}
