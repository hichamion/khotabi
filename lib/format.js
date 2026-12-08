// تنسيق نص الخطبة: علامات بسيطة يكتبها الخطيب داخل النص، وقواعد تلقائية للآيات والأحاديث.
//
// العلامات (تُحذف من النص الظاهر وتُطبّق على ما بينها):
//   [[b]]...[[/]]            تغليظ (خط عريض)
//   [[size:22]]...[[/]]      حجم الخط بالنقاط
//   [[color:blue]]...[[/]]   اللون: blue, green, red, black, gray
//   [[align:center]]...[[/]] المحاذاة: right, center, left, justify
//
// القواعد التلقائية (تُطبّق قبل العلامات، فتقدر العلامات أن تغيّرها):
//   الآيات بين ﴿ ﴾: أزرق، عريض، بحجم الخطبة.
//   الأحاديث بين « »: أخضر غامق، عريض، بحجم الخطبة.
//   [السورة: الآية] وعبارات التخريج مثل (متفق عليه) و(رواه مسلم): حجم 11، خط رفيع.

export const BODY_SIZE = 18;
export const SMALL_SIZE = 11;

export const COLORS = {
  blue: '#1d4ed8',
  green: '#14532d',
  red: '#b91c1c',
  black: '#000000',
  gray: '#6b7280',
};

const TAG = /\[\[(\/|b|size:\d+|color:[a-z]+|align:[a-z]+)\]\]/g;

const AUTO = [
  { re: /﴿[^﴾]*﴾/g, style: { bold: true, color: COLORS.blue, size: BODY_SIZE } },
  { re: /«[^»]*»/g, style: { bold: true, color: COLORS.green, size: BODY_SIZE } },
  { re: /\[[^\]\n]*\]/g, style: { bold: false, size: SMALL_SIZE, thin: true } },
  { re: /\((?:متفق عليه|رواه [^)\n]*|أخرجه [^)\n]*|حسّنه [^)\n]*|حسنه [^)\n]*|صححه [^)\n]*|صحّحه [^)\n]*)\)/g, style: { bold: false, size: SMALL_SIZE, thin: true } },
];

// يحوّل النص إلى نص ظاهر خالٍ من العلامات، ومصفوفة صفات لكل حرف.
export function parseFormatted(text = '', page = {}) {
  const src = String(text);
  const chars = [];
  let plain = '';
  const stack = [];
  let last = 0;
  TAG.lastIndex = 0;
  let m;
  const pushPlain = (segment) => {
    for (const ch of segment) {
      plain += ch;
      chars.push(attrsFrom(stack, page));
    }
  };
  while ((m = TAG.exec(src)) !== null) {
    pushPlain(src.slice(last, m.index));
    last = m.index + m[0].length;
    const tag = m[1];
    if (tag === '/') stack.pop();
    else if (tag === 'b') stack.push({ bold: true });
    else if (tag.startsWith('size:')) stack.push({ size: Number(tag.slice(5)) });
    else if (tag.startsWith('color:')) {
      const name = tag.slice(6);
      if (COLORS[name]) stack.push({ color: COLORS[name] });
    } else if (tag.startsWith('align:')) {
      const a = tag.slice(6);
      if (['right', 'center', 'left', 'justify'].includes(a)) stack.push({ align: a });
    }
  }
  pushPlain(src.slice(last));

  // القواعد التلقائية: تُضاف أولاً لكل حرف، ثم تغلبها العلامات الصريحة.
  for (const rule of AUTO) {
    rule.re.lastIndex = 0;
    let r;
    while ((r = rule.re.exec(plain)) !== null) {
      for (let i = r.index; i < r.index + r[0].length; i++) {
        chars[i] = { ...chars[i], ...rule.style, auto: true, ...explicitOver(chars[i]) };
      }
      if (r[0].length === 0) rule.re.lastIndex++;
    }
  }

  return { plain, chars, paragraphs: paragraphsOf(plain, chars, page) };
}

// الصفات الصريحة التي وُضعت بالعلامات لا تُلغيها القاعدة التلقائية (تُعاد هنا لتغليب الصريح).
function explicitOver(attrs) {
  return attrs?.explicit || {};
}

function attrsFrom(stack, page) {
  const out = { bold: false, size: page.size || BODY_SIZE, color: null, align: null, explicit: {} };
  for (const s of stack) {
    Object.assign(out, s);
    Object.assign(out.explicit, s);
  }
  return out;
}

function paragraphsOf(plain, chars, page) {
  const paragraphs = [];
  let start = 0;
  for (let i = 0; i <= plain.length; i++) {
    if (i === plain.length || plain[i] === '\n') {
      if (i > start || i < plain.length) {
        const align = (chars[start] && chars[start].align) || page.align || 'right';
        paragraphs.push({ start, end: i, align, text: plain.slice(start, i) });
      }
      start = i + 1;
    }
  }
  return paragraphs;
}

// النص الظاهر فقط، بلا علامات التنسيق.
export function plainText(text = '') {
  return parseFormatted(text).plain;
}

// يجمع الحروف المتتابعة ذات الصفات نفسها في مقاطع، لإرسالها إلى المعاينة أو Docs.
export function runsOf(parsed) {
  const runs = [];
  let cur = null;
  parsed.chars.forEach((c, i) => {
    const key = `${c.bold}|${c.size}|${c.color}`;
    if (cur && cur.key === key) {
      cur.end = i + 1;
    } else {
      cur = { key, start: i, end: i + 1, bold: !!c.bold, size: c.size || BODY_SIZE, color: c.color || null, thin: !!c.thin };
      runs.push(cur);
    }
  });
  return runs;
}

// HTML للمعاينة وتصدير Word والطباعة: الفقرات والمقاطع بصفاتها، والنص مُهرّب.
export function toHtml(text = '', page = {}) {
  const parsed = parseFormatted(text, page);
  const runs = runsOf(parsed);
  const esc = (s) => s.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  // السطر الفارغ بين الفقرات لا يُعرض فقرة فارغة في المعاينة
  return parsed.paragraphs.filter((p) => /\S/.test(p.text)).map((p) => {
    const segs = runs
      .filter((r) => r.end > p.start && r.start < p.end)
      .map((r) => ({ ...r, start: Math.max(r.start, p.start), end: Math.min(r.end, p.end) }))
      .filter((r) => r.end > r.start);
    const inner = segs.length
      ? segs.map((r) => {
        const css = [
          `font-size:${r.size}pt`,
          `font-weight:${r.bold ? 700 : (r.thin ? 300 : 400)}`,
          r.color ? `color:${r.color}` : '',
        ].filter(Boolean).join(';');
        return `<span style="${css}">${esc(parsed.plain.slice(r.start, r.end))}</span>`;
      }).join('')
      : '&nbsp;';
    return `<p style="text-align:${p.align};margin:0 0 .4em;direction:rtl">${inner}</p>`;
  }).join('');
}
