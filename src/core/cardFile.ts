/**
 * 读角色卡文件里的内容（纯函数，可单测）：PNG 卡把卡的数据以 base64 JSON 存在 tEXt 块里
 * （v2 叫 "chara"，v3 叫 "ccv3"）；JSON 卡就是同样的数据去掉了图片。
 * 用来在导入前认出「PNG 和 JSON 是同一张卡」「这本世界书是不是卡里自带的那本」。
 */

/** 和酒馆（Node 的 Buffer）一样宽松：认 URL 安全的 - 和 _，跳过空白和其他杂字符，缺的 = 补上。 */
function base64Json(b64: string): unknown {
  let s = b64.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  if (s.length % 4 === 1) s = s.slice(0, -1);
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  // 不用 Uint8Array.from(bin, …)：它会先排出一个同样多项的数组，几十 MB 的卡要多占几百 MB
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

const bytesOf = async (b: Blob): Promise<Uint8Array> => new Uint8Array(await b.arrayBuffer());
/** 一次读多少。图片部分读过就丢：几十 MB 的卡整张放进内存，手机上可能撑爆 */
const WINDOW = 1024 * 1024;

/** PNG 文件里的 tEXt 块：关键字 → 文字。一小段一小段地读；不是 PNG 时是空的。 */
export async function pngFileText(file: Blob): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  let from = 0;
  let buf = await bytesOf(file.slice(0, WINDOW));
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buf.length < 8 || sig.some((b, i) => buf[i] !== b)) return out;
  for (let p = 8; p + 12 <= file.size;) {
    if (p + 8 > from + buf.length) { from = p; buf = await bytesOf(file.slice(p, p + WINDOW)); }
    const at = p - from;
    const len = new DataView(buf.buffer, buf.byteOffset + at, 4).getUint32(0);
    const type = String.fromCharCode(...buf.subarray(at + 4, at + 8));
    const start = p + 8;
    const end = start + len;
    if (end + 4 > file.size) break;
    if (type === 'tEXt') {
      const b = end <= from + buf.length ? buf.subarray(start - from, end - from) : await bytesOf(file.slice(start, end));
      const z = b.indexOf(0) < 0 ? b.length : b.indexOf(0);
      // 和酒馆一样：关键字不分大小写（有的工具写成 "Chara"）
      const key = new TextDecoder('latin1').decode(b.subarray(0, z)).toLowerCase();
      // 整段一起解：几十万字的卡一个字一个字拼，会临时占掉几十 MB 内存
      out[key] = new TextDecoder('latin1').decode(b.subarray(z + 1));
    }
    if (type === 'IEND') break;
    p = end + 4;
  }
  return out;
}

/** The card JSON inside a PNG card, or null. Prefers v3 ("ccv3") over v2 ("chara"). */
export async function cardFromPng(file: Blob): Promise<unknown | null> {
  const t = await pngFileText(file);
  for (const key of ['ccv3', 'chara']) {
    if (!t[key]) continue;
    try { return base64Json(t[key]); } catch { /* try the next one */ }
  }
  return null;
}

/**
 * 去掉版本后缀的卡名，用来认「某某」和「某某 v2」「某某（重制版）」「某某 1.5」。
 * 只在去掉后缀后完全一样时才算像：「小明」和「小明的妹妹」是两张卡。整个名字都是后缀时返回空。
 */
export function cardBaseName(name: string): string {
  const s = name.normalize('NFKC').toLowerCase()
    .replace(/[([{【〔《「][^)\]}】〕》」]*[)\]}】〕》」]/g, ' ')
    .replace(/(?:ver(?:sion)?|v)[\s.]*\d+(?:\.\d+)*[a-z]?(?![a-z])/g, ' ')
    .replace(/第?[\d一二三四五六七八九十]+(?:\.\d+)*版/g, ' ')
    .replace(/(?:最新|更新|重制|修复|修正|最终|正式|完整|完全|测试|新|旧)版/g, ' ')
    .replace(/[\s._-]+\d+(?:\.\d+)*\s*$/, ' ');
  return s.replace(/[^\p{L}\p{N}]+/gu, '');
}

/** 酒馆存卡时会改掉的文件名（中间也有 .png、点开头、点或空格结尾、特殊符号、太长）：更新会存到别的卡上。 */
export const safeCardFile = (file: string): boolean =>
  file.endsWith('.png') && file.indexOf('.png') === file.length - 4 && file.length > 4 && new TextEncoder().encode(file).length <= 250
  // eslint-disable-next-line no-control-regex
  && !/[/?<>\\:*|"\u0000-\u001f\u0080-\u009f]|^\.|[. ]\.png$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(file);

export const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export interface CardSummary {
  name: string;
  /** Name of the lorebook built into the card ('' if none). */
  bookName: string;
  bookEntries: number;
  /** 卡里自带世界书每条的「指纹」（备注 + 关键词），用来和单独的世界书文件比内容。 */
  bookPrints?: string[];
  regexCount: number;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});

export function summarizeCard(j: unknown): CardSummary | null {
  const o = obj(j);
  const d = obj(o.data);
  const name = String(d.name ?? o.name ?? o.char_name ?? '').trim();
  if (!name) return null;
  const book = obj(d.character_book ?? o.character_book);
  const entries = book.entries;
  const bookEntries = Array.isArray(entries) ? entries.length : entries && typeof entries === 'object' ? Object.keys(entries).length : 0;
  const rx = obj(d.extensions ?? o.extensions).regex_scripts;
  return { name, bookName: String(book.name ?? '').trim(), bookEntries, bookPrints: entryPrints(entries), regexCount: Array.isArray(rx) ? rx.length : 0 };
}

/**
 * 每条的指纹：备注 + 关键词，去掉空白和标点后小写。卡里的书（keys / comment）和世界书文件（key / comment）字段名不一样，都认。
 */
export function entryPrints(entries: unknown): string[] {
  const list = Array.isArray(entries) ? entries : entries && typeof entries === 'object' ? Object.values(entries as Obj) : [];
  return list.map((e) => {
    const x = obj(e);
    const keys = x.keys ?? x.key;
    const k = Array.isArray(keys) ? keys.map(String).join('|') : String(keys ?? '');
    return norm(`${String(x.comment ?? x.name ?? '')}#${k}`);
  }).filter((f) => f !== '#');
}

/** Fingerprints of a standalone worldbook file. */
export function worldEntryPrints(j: unknown): string[] {
  return entryPrints(obj(j).entries);
}

/** Entry count of a standalone worldbook file. */
export function worldEntryCount(j: unknown): number {
  const e = obj(j).entries;
  return Array.isArray(e) ? e.length : e && typeof e === 'object' ? Object.keys(e).length : 0;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s_\-—·.，,。()（）[\]【】《》]+/g, '');

/**
 * Is this worldbook file probably the same book the card already carries?
 * - Same name: yes.
 * - Different name: about the same number of entries AND most entries the same (by comment + keys).
 *   Only comparing counts treated a small extra book（卡里 3 条、附加的 2 条）as the card's own.
 *   Without fingerprints on either side, the counts must match exactly.
 */
export function looksLikeCardBook(card: CardSummary, worldName: string, worldEntries: number, worldPrints?: string[]): boolean {
  if (!card.bookEntries) return false;
  if (card.bookName && norm(card.bookName) === norm(worldName)) return true;
  const diff = Math.abs(card.bookEntries - worldEntries);
  if (diff > Math.max(1, Math.round(card.bookEntries * 0.05))) return false;
  const a = card.bookPrints;
  if (!a?.length || !worldPrints?.length) return diff === 0 && card.bookEntries >= 3;
  const mine = new Set(a);
  const same = worldPrints.filter((f) => mine.has(f)).length;
  return same / Math.max(a.length, worldPrints.length) >= 0.6;
}
