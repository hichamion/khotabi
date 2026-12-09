// يولّد Prompt.gs من نفس موجّه النظام المستعمل في التطبيق، حتى لا ينفصل النصان.
// التشغيل: node apps-script/build.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { buildSystemPrompt } from '../lib/khutba.js';

const here = dirname(fileURLToPath(import.meta.url));
const prompt = buildSystemPrompt('');
const out = `// ملف مولّد من lib/khutba.js بواسطة build.mjs. لا تعدّله يدوياً.
const SYSTEM_PROMPT = ${JSON.stringify(prompt)};
`;
writeFileSync(join(here, 'Prompt.gs'), out, 'utf8');
console.log('Prompt.gs written:', prompt.length, 'chars');
