// 翻译检查：node scripts/i18n.mjs [文件…]
// - 代码里 t('…') 用到、en.json 里还没有英文的句子
// - en.json 里有、代码里已经不用的句子（中文改过、旧英文对不上）
// - 还没包 t() 的中文字符串（注释和 console 不算）；给了文件就只看这些文件
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const src = join(root, 'src');
const en = JSON.parse(readFileSync(join(src, 'i18n', 'en.json'), 'utf8'));

const walk = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
});
const files = walk(src);
const only = process.argv.slice(2).map((f) => join(root, f));

// 只有中文标点的句子也要翻译，比如「（{n} Token）」
const CJK = /[一-鿿\u3001-\u303f\uff01-\uff60]/;
const unescape = (s) => s.replace(/\\(.)/g, (_, c) => ({ n: '\n', t: '\t' })[c] ?? c);
// t('…') 和 L('…')（存起来、显示时再翻译的名字）里的原句
const T_CALL = /\b[tL]\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;

const used = new Set();
const loose = [];
for (const f of files) {
  // 去掉注释（行号不变）。'image/*' 这种字符串里的 /* 不是注释
  const text = readFileSync(f, 'utf8')
    .replace(/(?<![\w'\"`])\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  for (const m of text.matchAll(T_CALL)) used.add(unescape(m[2]));
  if (only.length && !only.includes(f)) continue;
  // 再去掉 console 行和 t('…') 里的原句，剩下的带中文的字符串或 JSX 文字就是还没包的
  const code = text
    .replace(/^.*console\.(log|warn|error|info|debug)\(.*$/gm, '')
    .replace(T_CALL, 't()');
  code.split('\n').forEach((line, i) => {
    if (!CJK.test(line)) return;
    loose.push(`${relative(root, f)}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}

const missing = [...used].filter((k) => CJK.test(k) && !en[k]);
const orphan = Object.keys(en).filter((k) => !used.has(k));
console.log(`t() 句子 ${used.size}，en.json ${Object.keys(en).length}`);
console.log(`\n还没有英文的 ${missing.length} 句：`); missing.forEach((k) => console.log(`  ${k}`));
console.log(`\nen.json 里不再用到的 ${orphan.length} 句：`); orphan.forEach((k) => console.log(`  ${k}`));
console.log(`\n还没包 t() 的中文 ${loose.length} 行：`); loose.forEach((l) => console.log(`  ${l}`));
