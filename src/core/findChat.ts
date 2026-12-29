/** 「查找聊天记录」的算法（不碰页面，能单独测）：输入的是楼层号还是文字、哪几楼里有这个词、列表里显示哪一段。 */

export type Query = { floor: number } | { word: string } | null;

/** 只有数字、又有这一楼：去那一楼；别的都当文字找。len = 一共几楼（从 #0 开始） */
export function parseQuery(raw: string, len: number): Query {
  const q = raw.normalize('NFKC').trim();
  if (!q) return null;
  const n = /^#?(\d+)$/.exec(q)?.[1];
  if (n !== undefined && Number(n) < len) return { floor: Number(n) };
  return { word: noMarks(raw) || raw.trim() };
}

/** 去掉 Markdown 记号和换行。下划线只有在词的外面才是记号：user_id 里的是字 */
const noMarks = (s: string): string => s
  .replace(/[*`]/g, '').replace(/(^|[^\p{L}\p{N}_])_+|_+(?=[^\p{L}\p{N}_]|$)/gu, '$1')
  .replace(/\s+/g, ' ').trim();
/** 夹在句子里的标签：去掉后前后的字连着 */
const INLINE = /<\/?(?:a|b|i|u|s|q|em|strong|span|font|small|big|mark|del|ins|sub|sup|code)\b[^<>]*>/gi;
/** 去掉标签、Markdown 记号和换行，留下看得到的字 */
export const plain = (s: string): string => noMarks(s
  .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi, ' ')
  .replace(INLINE, '').replace(/<\/?\p{L}[^<>]*>/gu, ' '));

/** 变小写，长度不变：个别字母（İ）变小写后会多出一个字符，位置就对不上了 */
export function fold(s: string): string {
  const low = s.toLowerCase();
  return low.length === s.length ? low : [...s].map((c) => { const x = c.toLowerCase(); return x.length === c.length ? x : c; }).join('');
}

/** 这个词在哪几处，最多 max 处 */
export function spots(text: string, word: string, max: number): number[] {
  const s = fold(text), w = fold(word), out: number[] = [];
  if (w) for (let i = s.indexOf(w); i >= 0 && out.length < max; i = s.indexOf(w, i + w.length)) out.push(i);
  return out;
}

export interface Piece { before: string; hit: string; after: string }

/** 这段字（plain 处理过的）里有没有这个词；有就返回它前后的一段，列表里用 */
export function pieceOf(s: string, word: string): Piece | null {
  const i = spots(s, word, 1)[0];
  if (i === undefined) return null;
  const from = i > 20 ? i - 16 : 0, end = i + word.length;
  return { before: (from ? '…' : '') + s.slice(from, i), hit: s.slice(i, end), after: s.slice(end, end + 120) };
}

export interface Range { a: number; b: number }
/** 一次多画几楼 */
const MORE = 5;
/** 正在看的那一楼前后各留几楼，再远的不画 */
const KEEP = 30;

/** 刚打开时画哪几楼：没指定就是最新的几楼 */
export const firstRange = (at: number | null, len: number): Range =>
  at === null ? { a: Math.max(0, len - 8), b: len - 1 } : { a: Math.max(0, at - 3), b: Math.min(len - 1, at + 6) };
export const growUp = (r: Range): Range => ({ ...r, a: Math.max(0, r.a - MORE) });
export const growDown = (r: Range, len: number): Range => ({ ...r, b: Math.min(len - 1, r.b + MORE) });
/** seen = 屏幕最上面是第几楼 */
export function trim(r: Range, seen: number): Range {
  const a = Math.max(r.a, seen - KEEP), b = Math.min(r.b, seen + KEEP);
  return a === r.a && b === r.b ? r : { a, b };
}
