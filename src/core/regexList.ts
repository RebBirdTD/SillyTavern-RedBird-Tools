/** 正则列表的纯计算：编号、搬家、试一试。读写在 st/regexStore.ts。 */
import { parseRegex } from './regexText';

export interface RegexLike { id?: unknown; [k: string]: unknown }

/** 没有编号的、和前面重复的，补一个新编号（酒馆画它自己的列表时也这样补没有编号的）。直接改在原对象上，下次保存时一起存进去。 */
export function ensureIds<T extends RegexLike>(list: T[], newId: () => string): T[] {
  const seen = new Set<string>();
  for (const s of list) {
    if (s.id === undefined || s.id === null || s.id === '' || seen.has(String(s.id))) s.id = newId();
    seen.add(String(s.id));
  }
  return list;
}

/**
 * 把几条放进另一个列表的最后。那边已经有同一个编号的（复制出来的卡，正则编号都一样），放进去的换一个新编号，
 * 不能盖掉原来那条。ids：原来的编号 → 放进去以后的编号。
 */
export function insertUnique<T extends RegexLike>(target: T[], incoming: T[], newId: () => string): { list: T[]; ids: Map<string, string> } {
  const taken = new Set(target.map((s) => String(s.id)));
  const ids = new Map<string, string>();
  const added = incoming.map((s) => {
    const was = String(s.id);
    const id = taken.has(was) ? newId() : was;
    taken.add(id);
    ids.set(was, id);
    return { ...s, id };
  });
  return { list: [...target, ...added], ids };
}

/** 按原来的位置放回去。一模一样的已经在了就不重复放；编号被另一条占了的，换个新编号放回去，不能不放。 */
export function putBack<T extends RegexLike>(list: T[], gone: { s: T; index: number }[], newId: () => string): T[] {
  const next = [...list];
  for (const g of [...gone].sort((a, b) => a.index - b.index)) {
    const same = next.find((x) => String(x.id) === String(g.s.id));
    if (same && JSON.stringify(same) === JSON.stringify(g.s)) continue;
    next.splice(Math.min(g.index, next.length), 0, same ? { ...g.s, id: newId() } : g.s);
  }
  return next;
}

const escaped = (s: string): string => s.replace(/[\n\r\t\v\f\0.^$*+?{}[\]\\/|()]/g, (c) => ({ '\n': '\\n', '\r': '\\r', '\t': '\\t', '\v': '\\v', '\f': '\\f', '\0': '\\0' })[c] ?? `\\${c}`);

export interface RegexHit { /** 在原文里的位置 */ at: number; from: string; to: string }

/** author：这条消息是谁发的。酒馆显示消息时，「去掉的文字」里的 {{char}} 按它换 */
export interface RegexNames { user: string; char: string; author?: string }
const fillNames = (s: string, names: RegexNames, f: (v: string) => string = (v) => v): string => s.replace(/{{(user|char)}}/gi, (_, k: string) => f(k.toLowerCase() === 'user' ? names.user : names.char));
/** 真正拿去查找的写法：先换名字再编译，和酒馆一样。写法对不对也要按换好以后的看 */
export function findSource(script: RegexLike, names: RegexNames): string {
  const src = String(script.findRegex ?? '');
  const mode = Number(script.substituteRegex ?? 0);
  return mode === 1 ? fillNames(src, names) : mode === 2 ? fillNames(src, names, escaped) : src;
}

/**
 * 试一试：和酒馆 runRegexScript 一样地替换，但宏只换 {{user}} 和 {{char}}，别的原样留着。
 * 酒馆的宏里有会改聊天变量的（{{setvar}}），不能为了看一眼结果就真的运行。
 */
export function previewRegex(script: RegexLike, text: string, names: RegexNames, hits?: RegexHit[]): string {
  const fill = (s: string): string => fillNames(s, names);
  const re = parseRegex(findSource(script, names));
  if (!re || !text) return text;
  const trims = (Array.isArray(script.trimStrings) ? script.trimStrings : []).map((x) => fillNames(String(x), { ...names, char: names.author ?? names.char })).filter(Boolean);
  return text.replace(re, (...args: unknown[]) => {
    const groups = args[args.length - 1];
    const out = String(script.replaceString ?? '').replace(/{{match}}/gi, '$0').replace(/\$(\d+)|\$<([^>]+)>/g, (_, num?: string, name?: string) => {
      const hit = num ? args[Number(num)] : groups && typeof groups === 'object' ? (groups as Record<string, unknown>)[name ?? ''] : '';
      return typeof hit === 'string' ? trims.reduce((s, x) => s.replaceAll(x, ''), hit) : '';
    });
    const to = fill(out);
    // 参数是：整段、各个括号、位置、原文，有名字的括号时最后再多一个对象
    hits?.push({ at: Number(args[args.length - (typeof groups === 'object' ? 3 : 2)]), from: String(args[0]), to });
    return to;
  });
}
