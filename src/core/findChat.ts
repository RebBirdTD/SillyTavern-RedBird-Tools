/** 「查找聊天记录」的算法（不碰页面，能单独测）：输入的是楼层号还是文字、哪几楼里有这个词、列表里显示哪一段。 */

export type Query = { floor: number } | { word: string } | null;

/** 只有数字、又有这一楼：去那一楼；别的都当文字找。len = 一共几楼（从 #0 开始） */
export function parseQuery(raw: string, len: number): Query {
  const q = raw.normalize('NFKC').trim();
  if (!q) return null;
  const n = /^#?(\d+)$/.exec(q)?.[1];
  if (n !== undefined && Number(n) < len) return { floor: Number(n) };
  return { word: raw.trim() };
}

/** 去掉标签、Markdown 记号和换行，留下看得到的字 */
export const plain = (s: string): string => s
  .replace(/<(style|script)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi, ' ')
  .replace(/<\/?\p{L}[^<>]*>/gu, ' ')
  .replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();

export interface Piece { before: string; hit: string; after: string }

/** 这段字里有没有这个词；有就返回它前后的一段，列表里用 */
export function pieceOf(text: string, word: string): Piece | null {
  const w = word.toLowerCase();
  // 先用原文筛一遍：几千楼里大多数没有，不用一楼楼去标签
  if (!w || !text.toLowerCase().includes(w)) return null;
  const s = plain(text), i = s.toLowerCase().indexOf(w);
  if (i < 0) return null; // 只在标签里有，屏幕上看不到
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
